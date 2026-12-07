import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addMonths, periodBounds } from "../src/domain/calendar.js";
import { currentPeriod, setupTestApp, workerId } from "./helpers.js";

let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  t = await setupTestApp();
});
beforeEach(() => t.reset());
afterAll(() => t.close());

interface Line {
  workerName: string;
  description: string;
  amountMinor: number;
  amountEurMinor: number;
  payoutReference: string | null;
}

const createRun = async (currency: string, period = currentPeriod()) =>
  t.as("admin").post("/runs", { period, currency });

/** Walks a run through submit and approve. */
const approve = async (runId: number) => {
  expect((await t.as("admin").post(`/runs/${runId}/submit`)).status).toBe(200);
  expect((await t.as("approver").post(`/runs/${runId}/approve`)).status).toBe(200);
};

describe("creating a run", () => {
  it("calculates lines and locks the exchange rate", async () => {
    const res = await createRun("GBP");
    expect(res.status).toBe(201);
    expect(res.body.run).toMatchObject({
      currency: "GBP",
      status: "draft",
      fxRate: "0.846000",
      lineCount: 2,
    });
    const lines = res.body.lines as Line[];
    const oliver = lines.find((l) => l.workerName === "Oliver Bennett")!;
    expect(oliver).toMatchObject({
      description: "Monthly gross salary",
      amountMinor: 395000,
      amountEurMinor: 466903,
    });
    const sophie = lines.find((l) => l.workerName === "Sophie Clarke")!;
    expect(sophie.amountMinor).toBe(624000); // 120 h x 52.00 GBP
    expect(res.body.run.totalMinor).toBe(395000 + 624000);
  });

  it("prorates a leaver and warns about contractors without an approved invoice", async () => {
    const res = await createRun("EUR");
    const lines = res.body.lines as Line[];
    const { days } = periodBounds(currentPeriod());
    const jonas = lines.find((l) => l.workerName === "Jonas Becker")!;
    expect(jonas.description).toBe(`Gross salary, 15/${days} days`);
    expect(lines.map((l) => l.workerName)).not.toContain("Ana Kowalska");
    expect(res.body.issues).toEqual([
      expect.objectContaining({
        workerName: "Ana Kowalska",
        code: "no_approved_invoice",
        severity: "warning",
      }),
    ]);
  });

  it("keeps the stored rate when the reference rate changes later", async () => {
    const run = await createRun("PLN");
    expect((await t.as("admin").put("/fx-rates/PLN", { perEur: "4.500000" })).status).toBe(204);
    const after = await t.as("admin").get(`/runs/${run.body.run.id}`);
    expect(after.body.run.fxRate).toBe("4.270000");
    const rates = await t.as("admin").get("/fx-rates");
    expect(rates.body.rates.find((r: { currency: string }) => r.currency === "PLN").perEur).toBe("4.500000");
  });

  it("refuses a duplicate run, an empty run and a missing rate", async () => {
    await createRun("USD");
    const duplicate = await createRun("USD");
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toMatch(/already exists/);
    expect((await createRun("USD", "2001-01")).status).toBe(422);
    await t.db.query("DELETE FROM fx_rates WHERE currency = 'BRL'");
    expect((await createRun("BRL")).status).toBe(422);
    expect((await createRun("JPY")).status).toBe(400);
  });

  it("picks up a newly approved invoice on recalculate", async () => {
    const run = await createRun("EUR");
    const [pending] = (await t.as("admin").get("/invoices?status=submitted")).body.invoices;
    await t.as("admin").post(`/invoices/${pending.id}/approve`);
    const res = await t.as("admin").post(`/runs/${run.body.run.id}/recalculate`);
    expect(res.status).toBe(200);
    const ana = (res.body.lines as Line[]).find((l) => l.workerName === "Ana Kowalska")!;
    expect(ana.amountMinor).toBe(748800); // 156 h x 48.00 EUR
    expect(res.body.issues).toEqual([]);
  });
});

describe("approval step", () => {
  it("blocks submission while a worker has blocking issues", async () => {
    const run = await createRun("PLN");
    const res = await t.as("admin").post(`/runs/${run.body.run.id}/submit`);
    expect(res.status).toBe(422);
    expect(res.body.issues).toEqual([
      expect.objectContaining({ workerName: "Katarzyna Nowak", code: "missing_document" }),
    ]);

    await t
      .as("admin")
      .post(`/workers/${await workerId(t.db, "Katarzyna Nowak")}/documents`, { kind: "pesel" });
    expect((await t.as("admin").post(`/runs/${run.body.run.id}/submit`)).status).toBe(200);
  });

  it("needs a finance approver, who can also send the run back", async () => {
    const run = await createRun("GBP");
    const id = run.body.run.id;
    await t.as("admin").post(`/runs/${id}/submit`);
    expect((await t.as("admin").post(`/runs/${id}/approve`)).status).toBe(403);
    expect((await t.as("approver").post(`/runs/${id}/reject`, { reason: "x" })).status).toBe(400);

    const rejected = await t
      .as("approver")
      .post(`/runs/${id}/reject`, { reason: "Sophie's hours look high" });
    expect(rejected.body.run.status).toBe("draft");
    const audit = await t.as("admin").get(`/audit?entity=payroll_run&entityId=${id}`);
    expect(audit.body.events[0]).toMatchObject({
      action: "run.rejected",
      actorName: "Daniel Weiss",
      details: { reason: "Sophie's hours look high" },
    });
  });

  it("only moves forward from the right status", async () => {
    const run = await createRun("GBP");
    const id = run.body.run.id;
    expect((await t.as("approver").post(`/runs/${id}/approve`)).status).toBe(409);
    await approve(id);
    expect((await t.as("admin").post(`/runs/${id}/submit`)).status).toBe(409);
    expect((await t.as("admin").post(`/runs/${id}/recalculate`)).status).toBe(409);
    expect((await t.as("admin").post(`/runs/9999/submit`)).status).toBe(404);
    expect((await t.as("admin").get(`/runs/9999`)).status).toBe(404);
  });

  it("enforces the four-eyes rule inside the database too", async () => {
    const run = await createRun("GBP");
    const id = run.body.run.id;
    await t.as("admin").post(`/runs/${id}/submit`);
    const [{ submittedBy }] = await t.db.query<{ submittedBy: number }>(
      `SELECT submitted_by AS "submittedBy" FROM payroll_runs WHERE id = $1`,
      [id],
    );
    await expect(
      t.db.query("UPDATE payroll_runs SET approved_by = $2 WHERE id = $1", [id, submittedBy]),
    ).rejects.toThrow();
  });
});

describe("payout", () => {
  it("pays an approved run once, and replays the same Idempotency-Key", async () => {
    const run = await createRun("GBP");
    const id = run.body.run.id;
    expect(
      (await t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": "pay-gbp-1" })).status,
    ).toBe(409);
    await approve(id);

    expect((await t.as("admin").post(`/runs/${id}/payout`)).status).toBe(400); // no key
    const paid = await t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": "pay-gbp-1" });
    expect(paid.status).toBe(200);
    expect(paid.headers["idempotent-replayed"]).toBe("false");
    expect(paid.body.run.status).toBe("paid");
    expect((paid.body.lines as Line[]).every((l) => l.payoutReference?.startsWith("PAY-"))).toBe(true);

    const replay = await t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": "pay-gbp-1" });
    expect(replay.status).toBe(200);
    expect(replay.headers["idempotent-replayed"]).toBe("true");

    const otherKey = await t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": "pay-gbp-2" });
    expect(otherKey.status).toBe(409);

    const [{ count }] = await t.db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM payouts p JOIN payroll_lines l ON l.id = p.line_id WHERE l.run_id = $1",
      [id],
    );
    expect(count).toBe(2);
    const sophieInvoices = await t.as("admin").get("/invoices?status=paid");
    expect(sophieInvoices.body.invoices.some((i: { period: string }) => i.period === currentPeriod())).toBe(
      true,
    );
  });

  it("writes the whole story to the append-only audit log", async () => {
    const run = await createRun("GBP");
    const id = run.body.run.id;
    await approve(id);
    await t.as("admin").post(`/runs/${id}/payout`, {}, { "Idempotency-Key": "audit-test-key" });
    const audit = await t.as("approver").get(`/audit?entity=payroll_run&entityId=${id}`);
    expect(audit.body.events.map((e: { action: string }) => e.action)).toEqual([
      "run.paid",
      "run.approved",
      "run.submitted",
      "run.created",
    ]);
    expect(audit.body.events[0].details).toMatchObject({ payouts: 2, total: "10190.00 GBP" });
    await expect(t.db.query("UPDATE audit_events SET action = 'x'")).rejects.toThrow(/append-only/);
    await expect(t.db.query("DELETE FROM audit_events")).rejects.toThrow(/append-only/);
  });
});

describe("reads", () => {
  it("lists runs with totals, newest period first", async () => {
    const res = await t.as("approver").get("/runs");
    expect(res.status).toBe(200);
    expect(res.body.runs).toHaveLength(12);
    expect(res.body.runs[0].period).toBe(addMonths(currentPeriod(), -1));
    expect(res.body.runs.every((r: { status: string }) => r.status === "paid")).toBe(true);
  });

  it("builds the dashboard with a running total", async () => {
    const res = await t.as("admin").get("/dashboard");
    expect(res.body.counts).toMatchObject({ workers: 10, countries: 6, pendingInvoices: 1 });
    const months = res.body.monthlyCost as { totalEurMinor: number; cumulativeEurMinor: number }[];
    expect(months).toHaveLength(3);
    expect(months[2].cumulativeEurMinor).toBe(months.reduce((sum, m) => sum + m.totalEurMinor, 0));
    expect(res.body.lastPaidByCurrency).toHaveLength(4);
  });

  it("pages through the audit log with a cursor", async () => {
    const first = await t.as("admin").get("/audit?limit=5");
    expect(first.body.events).toHaveLength(5);
    const second = await t.as("admin").get(`/audit?limit=5&before=${first.body.nextCursor}`);
    expect(second.body.events[0].id).toBeLessThan(first.body.events[4].id);
  });

  it("does not let anyone change the EUR base rate", async () => {
    expect((await t.as("admin").put("/fx-rates/EUR", { perEur: "2" })).status).toBe(422);
    expect((await t.as("admin").put("/fx-rates/PLN", { perEur: "-1" })).status).toBe(400);
  });

  it("resets the demo data", async () => {
    await createRun("GBP");
    expect((await t.as("admin").post("/demo/reset")).status).toBe(204);
    expect((await t.as("admin").get("/runs")).body.runs).toHaveLength(12);
  });
});
