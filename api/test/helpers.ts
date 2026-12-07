import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { today } from "../src/domain/calendar.js";
import { createPgDb, createPgliteDb, type Db } from "../src/db.js";
import { migrate } from "../src/migrations.js";
import { DEMO_PASSWORD, DEMO_USERS, resetDemoData } from "../src/seed.js";

export type DemoUser = keyof typeof DEMO_USERS;

/**
 * A fresh app on a fresh, seeded database.
 * Locally: in-memory PGlite (real Postgres in WebAssembly, no Docker needed).
 * In CI: the PostgreSQL service container from DATABASE_URL.
 */
export async function setupTestApp() {
  const config = loadConfig({ ...process.env, NODE_ENV: "test", BCRYPT_ROUNDS: "4" });
  const db: Db = config.DATABASE_URL ? createPgDb(config.DATABASE_URL) : await createPgliteDb();
  await migrate(db);
  await resetDemoData(db, 4);
  const app = createApp(db, config);

  const tokens = new Map<DemoUser, string>();
  const tokenFor = async (who: DemoUser): Promise<string> => {
    const cached = tokens.get(who);
    if (cached) return cached;
    const res = await request(app)
      .post("/auth/login")
      .send({ email: DEMO_USERS[who].email, password: DEMO_PASSWORD })
      .expect(200);
    tokens.set(who, res.body.token);
    return res.body.token;
  };

  /** Shorthand: `await as("admin").get("/workers")` sends the request with that user's token. */
  const as = (who: DemoUser) => {
    const auth = async () => ({ Authorization: `Bearer ${await tokenFor(who)}` });
    return {
      get: async (path: string) =>
        request(app)
          .get(path)
          .set(await auth()),
      post: async (path: string, body?: object, headers: Record<string, string> = {}) =>
        request(app)
          .post(path)
          .set({ ...(await auth()), ...headers })
          .send(body),
      put: async (path: string, body?: object) =>
        request(app)
          .put(path)
          .set(await auth())
          .send(body),
      patch: async (path: string, body?: object) =>
        request(app)
          .patch(path)
          .set(await auth())
          .send(body),
    };
  };

  return {
    app,
    db,
    as,
    reset: () => resetDemoData(db, 4),
    close: () => db.close(),
  };
}

export const currentPeriod = () => today().slice(0, 7);

export async function workerId(db: Db, fullName: string): Promise<number> {
  const [row] = await db.query<{ id: number }>("SELECT id FROM workers WHERE full_name = $1", [fullName]);
  return row.id;
}
