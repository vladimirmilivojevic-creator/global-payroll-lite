import pg from "pg";

/**
 * A tiny database interface with two implementations:
 * - node-postgres (`pg`) for real PostgreSQL (Neon in production, a container in CI);
 * - PGlite, Postgres compiled to WebAssembly, for local development and fast tests.
 * Both speak real Postgres SQL, so there is one set of queries and no ORM in between.
 */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs one or more statements without parameters (used for migrations). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Runs `fn` inside BEGIN/COMMIT; any thrown error rolls everything back. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Postgres type ids. BIGINT amounts fit easily into a JS number (2^53), DATE stays a
// plain "YYYY-MM-DD" string (no time zone shifts) and NUMERIC stays an exact string.
const INT8 = 20;
const DATE = 1082;
const NUMERIC = 1700;

export function createPgDb(connectionString: string): Db {
  pg.types.setTypeParser(INT8, (value) => Number(value));
  pg.types.setTypeParser(DATE, (value) => value);
  const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });

  const wrap = (client: pg.Pool | pg.PoolClient): Queryable => ({
    async query<T>(sql: string, params?: unknown[]) {
      return (await client.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await client.query(sql);
    },
  });

  return {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pglite = new PGlite({
    dataDir: dataDir || undefined,
    parsers: { [INT8]: Number, [DATE]: (v: string) => v, [NUMERIC]: (v: string) => v },
  });

  type Runner = Pick<typeof pglite, "query" | "exec">;
  const wrap = (runner: Runner): Queryable => ({
    async query<T>(sql: string, params?: unknown[]) {
      return (await runner.query<T>(sql, params)).rows;
    },
    async exec(sql: string) {
      await runner.exec(sql);
    },
  });

  return {
    ...wrap(pglite),
    transaction: (fn) => pglite.transaction((tx) => fn(wrap(tx))),
    close: () => pglite.close(),
  };
}

/** Creates the real database on first use, so importing the app never opens a connection. */
export function lazyDb(create: () => Promise<Db>): Db {
  let instance: Promise<Db> | undefined;
  const get = () => (instance ??= create());
  return {
    query: async (sql, params) => (await get()).query(sql, params),
    exec: async (sql) => (await get()).exec(sql),
    transaction: async (fn) => (await get()).transaction(fn),
    close: async () => {
      if (instance) await (await instance).close();
    },
  };
}

export function dbFromConfig(config: { DATABASE_URL?: string; PGLITE_DIR?: string }): Db {
  return lazyDb(async () =>
    config.DATABASE_URL ? createPgDb(config.DATABASE_URL) : createPgliteDb(config.PGLITE_DIR),
  );
}

/** Postgres error code for a unique constraint violation. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}
