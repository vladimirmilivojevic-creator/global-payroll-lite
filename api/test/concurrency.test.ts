import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { currentPeriod, setupTestApp } from "./helpers.js";

/**
 * Real concurrency needs real connections, so this file runs only against PostgreSQL (CI).
 * PGlite is a single connection and would run the requests one by one anyway.
 */
const hasPostgres = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasPostgres)("parallel payouts on PostgreSQL", () => {
  let t: Awaited<ReturnType<typeof setupTestApp>>;
  beforeAll(async () => {
    t = await setupTestApp();
  });
  afterAll(() => t.close());

  const approvedRun = async (currency: string) => {
    const run = await t.as("admin").post("/runs", { period: currentPeriod(), currency });
    const id = run.body.run.id as number;
    await t.as("admin").post(`/runs/${id}/submit`);
    await t.as("approver").post(`/runs/${id}/approve`);
    return id;
  };

  const payoutCount = async (runId: number) => {
    const [{ count }] = await t.db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM payouts p JOIN payroll_lines l ON l.id = p.line_id WHERE l.run_id = $1",
      [runId],
    );
    return count;
  };

  it("pays exactly once when ten different requests race", async () => {
    const id = await approvedRun("GBP");
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": `race-key-${i}` }),
      ),
    );
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409, 409, 409, 409, 409, 409, 409, 409]);
    expect(await payoutCount(id)).toBe(2);
  });

  it("returns the same result to every retry with the same key", async () => {
    const id = await approvedRun("USD");
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": "retry-key-1" }),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(responses.filter((r) => r.headers["idempotent-replayed"] === "false")).toHaveLength(1);
    expect(await payoutCount(id)).toBe(1);
  });
});
