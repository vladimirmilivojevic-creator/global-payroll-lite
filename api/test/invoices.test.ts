import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addMonths } from "../src/domain/calendar.js";
import { currentPeriod, setupTestApp } from "./helpers.js";

let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  t = await setupTestApp();
});
beforeEach(() => t.reset());
afterAll(() => t.close());

const anaContractId = async () => {
  const res = await t.as("contractor").get("/portal");
  return res.body.contracts[0].id as number;
};

describe("contractor invoices", () => {
  it("shows a contractor only their own invoices", async () => {
    const res = await t.as("contractor").get("/invoices");
    expect(res.status).toBe(200);
    const names = new Set(res.body.invoices.map((i: { workerName: string }) => i.workerName));
    expect([...names]).toEqual(["Ana Kowalska"]);
    expect(res.body.invoices).toHaveLength(4); // three paid months + the current one
  });

  it("filters by status for staff", async () => {
    const res = await t.as("admin").get("/invoices?status=submitted");
    expect(res.body.invoices).toHaveLength(1);
    expect(res.body.invoices[0]).toMatchObject({ workerName: "Ana Kowalska", period: currentPeriod() });
    expect((await t.as("admin").get("/invoices?status=nope")).status).toBe(400);
  });

  it("computes the amount from hours and the contract rate", async () => {
    const period = addMonths(currentPeriod(), 1);
    const res = await t.as("contractor").post("/invoices", {
      contractId: await anaContractId(),
      period,
      description: "Checkout redesign",
      hours: 37.25,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amountMinor: 178800, currency: "EUR" });
  });

  it("allows one live invoice per month", async () => {
    const res = await t.as("contractor").post("/invoices", {
      contractId: await anaContractId(),
      period: currentPeriod(),
      description: "Second try",
      hours: 10,
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("already have invoice");
  });

  it("checks hours, contract ownership and the contract period", async () => {
    const contractId = await anaContractId();
    const next = addMonths(currentPeriod(), 1);
    const noHours = await t
      .as("contractor")
      .post("/invoices", { contractId, period: next, description: "Work" });
    expect(noHours.status).toBe(422);
    const notMine = await t
      .as("contractor")
      .post("/invoices", { contractId: 1, period: next, description: "Work", hours: 1 });
    expect(notMine.status).toBe(404);
    const tooEarly = await t.as("contractor").post("/invoices", {
      contractId,
      period: "2001-01",
      description: "Work",
      hours: 1,
    });
    expect(tooEarly.status).toBe(422);
    const badHours = await t
      .as("contractor")
      .post("/invoices", { contractId, period: next, description: "Work", hours: 1.1 });
    expect(badHours.status).toBe(400);
  });

  it("lets a contractor submit again after a rejection", async () => {
    const [pending] = (await t.as("admin").get("/invoices?status=submitted")).body.invoices;
    expect((await t.as("admin").post(`/invoices/${pending.id}/reject`)).status).toBe(204);
    const again = await t.as("contractor").post("/invoices", {
      contractId: await anaContractId(),
      period: currentPeriod(),
      description: "Corrected hours",
      hours: 150,
    });
    expect(again.status).toBe(201);
  });
});

describe("invoice review", () => {
  it("approves once; a second decision gets 409", async () => {
    const [pending] = (await t.as("admin").get("/invoices?status=submitted")).body.invoices;
    expect((await t.as("admin").post(`/invoices/${pending.id}/approve`)).status).toBe(204);
    const second = await t.as("admin").post(`/invoices/${pending.id}/reject`);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("Invoice is already approved");
    expect((await t.as("admin").post(`/invoices/9999/approve`)).status).toBe(404);
  });

  it("is reserved for the payroll admin", async () => {
    const [pending] = (await t.as("admin").get("/invoices?status=submitted")).body.invoices;
    expect((await t.as("contractor").post(`/invoices/${pending.id}/approve`)).status).toBe(403);
    expect((await t.as("approver").post(`/invoices/${pending.id}/approve`)).status).toBe(403);
  });
});

describe("contractor portal", () => {
  it("lists the contractor's contract and payouts", async () => {
    const res = await t.as("contractor").get("/portal");
    expect(res.status).toBe(200);
    expect(res.body.contracts[0]).toMatchObject({
      contractType: "pay_as_you_go",
      rateMinor: 4800,
      status: "active",
    });
    expect(res.body.payouts).toHaveLength(3);
    expect(res.body.payouts[0].reference).toMatch(/^PAY-\d{4}-\d{2}-EUR-\d+$/);
  });
});
