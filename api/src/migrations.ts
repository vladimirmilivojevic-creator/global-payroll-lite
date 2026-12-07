import type { Db } from "./db.js";

/**
 * Plain SQL migrations, applied in order and recorded in schema_migrations.
 * They live in a TypeScript file so the serverless bundle always contains them.
 */
const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "001_initial_schema",
    sql: `
CREATE TABLE workers (
  id           serial PRIMARY KEY,
  full_name    text NOT NULL,
  email        text NOT NULL UNIQUE,
  country_code char(2) NOT NULL,
  worker_type  text NOT NULL CHECK (worker_type IN ('employee', 'contractor')),
  job_title    text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  full_name     text NOT NULL,
  role          text NOT NULL CHECK (role IN ('payroll_admin', 'finance_approver', 'contractor')),
  password_hash text NOT NULL,
  worker_id     integer REFERENCES workers (id),
  CHECK ((role = 'contractor') = (worker_id IS NOT NULL))
);

CREATE TABLE contracts (
  id                 serial PRIMARY KEY,
  worker_id          integer NOT NULL REFERENCES workers (id),
  contract_type      text NOT NULL CHECK (contract_type IN ('employment', 'fixed_rate', 'pay_as_you_go')),
  currency           char(3) NOT NULL,
  rate_minor         bigint NOT NULL CHECK (rate_minor > 0),
  start_date         date NOT NULL,
  end_date           date,
  notice_period_days integer NOT NULL CHECK (notice_period_days BETWEEN 0 AND 365),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX contracts_worker_idx ON contracts (worker_id, start_date DESC);
CREATE INDEX contracts_currency_idx ON contracts (currency);

CREATE TABLE worker_documents (
  worker_id   integer NOT NULL REFERENCES workers (id),
  kind        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (worker_id, kind)
);

CREATE TABLE invoices (
  id           serial PRIMARY KEY,
  contract_id  integer NOT NULL REFERENCES contracts (id),
  period       char(7) NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  description  text NOT NULL,
  hours        numeric(6, 2),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency     char(3) NOT NULL,
  status       text NOT NULL DEFAULT 'submitted'
               CHECK (status IN ('submitted', 'approved', 'rejected', 'paid')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by  integer REFERENCES users (id),
  reviewed_at  timestamptz
);
-- One live invoice per contract and month; after a rejection the contractor can submit again.
CREATE UNIQUE INDEX invoices_one_per_period ON invoices (contract_id, period) WHERE status <> 'rejected';
CREATE INDEX invoices_status_idx ON invoices (status);

CREATE TABLE fx_rates (
  currency   char(3) PRIMARY KEY,
  per_eur    numeric(18, 6) NOT NULL CHECK (per_eur > 0),
  as_of      date NOT NULL,
  updated_by integer REFERENCES users (id)
);

CREATE TABLE payroll_runs (
  id            serial PRIMARY KEY,
  period        char(7) NOT NULL,
  currency      char(3) NOT NULL,
  fx_rate       numeric(18, 6) NOT NULL CHECK (fx_rate > 0),
  fx_rate_as_of date NOT NULL,
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'pending_approval', 'approved', 'paid')),
  created_by    integer NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  submitted_by  integer REFERENCES users (id),
  submitted_at  timestamptz,
  approved_by   integer REFERENCES users (id),
  approved_at   timestamptz,
  payout_key    text UNIQUE,
  paid_at       timestamptz,
  UNIQUE (period, currency),
  -- Four-eyes rule, enforced by the database as well as by the API.
  CHECK (approved_by IS NULL OR approved_by <> submitted_by)
);

CREATE TABLE payroll_lines (
  id               serial PRIMARY KEY,
  run_id           integer NOT NULL REFERENCES payroll_runs (id) ON DELETE CASCADE,
  contract_id      integer NOT NULL REFERENCES contracts (id),
  worker_id        integer NOT NULL REFERENCES workers (id),
  invoice_id       integer REFERENCES invoices (id),
  description      text NOT NULL,
  amount_minor     bigint NOT NULL CHECK (amount_minor > 0),
  amount_eur_minor bigint NOT NULL CHECK (amount_eur_minor >= 0),
  UNIQUE (run_id, contract_id)
);

-- One payout per line: even a buggy caller cannot pay the same line twice.
CREATE TABLE payouts (
  id           serial PRIMARY KEY,
  line_id      integer NOT NULL UNIQUE REFERENCES payroll_lines (id),
  reference    text NOT NULL UNIQUE,
  amount_minor bigint NOT NULL,
  currency     char(3) NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id        bigserial PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  actor_id  integer REFERENCES users (id),
  action    text NOT NULL,
  entity    text NOT NULL,
  entity_id integer NOT NULL,
  details   jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_events_entity_idx ON audit_events (entity, entity_id);

-- The audit log is append-only: UPDATE and DELETE fail inside the database.
CREATE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;
CREATE TRIGGER audit_events_no_change BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();
`,
  },
];

/** Safe to call on every cold start: an advisory lock stops two instances migrating at once. */
export async function migrate(db: Db): Promise<string[]> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(4201)");
    await tx.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const rows = await tx.query<{ id: string }>("SELECT id FROM schema_migrations");
    const applied = new Set(rows.map((row) => row.id));
    const newlyApplied: string[] = [];
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.id)) continue;
      await tx.exec(migration.sql);
      await tx.query("INSERT INTO schema_migrations (id) VALUES ($1)", [migration.id]);
      newlyApplied.push(migration.id);
    }
    return newlyApplied;
  });
}
