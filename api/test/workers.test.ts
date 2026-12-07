import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, today } from "../src/domain/calendar.js";
import { setupTestApp, workerId } from "./helpers.js";

let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  t = await setupTestApp();
});
beforeEach(() => t.reset());
afterAll(() => t.close());

const newEmployee = {
  fullName: "Eva Steiner",
  email: "eva.steiner@alpine-robotics.example",
  countryCode: "AT",
  workerType: "employee",
  jobTitle: "Backend Engineer",
  contract: {
    contractType: "employment",
    currency: "EUR",
    rate: "5100.00",
    startDate: "2027-01-01",
    noticePeriodDays: 42,
  },
};

describe("workers", () => {
  it("lists workers in six countries with their compliance issues", async () => {
    const res = await t.as("admin").get("/workers");
    expect(res.status).toBe(200);
    const workers = res.body.workers as {
      fullName: string;
      countryCode: string;
      issues: { code: string }[];
    }[];
    expect(workers).toHaveLength(10);
    expect(new Set(workers.map((w) => w.countryCode)).size).toBe(6);
    const issuesOf = (name: string) => workers.find((w) => w.fullName === name)!.issues.map((i) => i.code);
    expect(issuesOf("Katarzyna Nowak")).toEqual(["missing_document"]);
    expect(issuesOf("Marko Petrovic")).toEqual(["notice_below_minimum"]);
    expect(issuesOf("Lena Gruber")).toEqual([]);
  });

  it("shows a worker with contracts, documents, invoices and the earliest end date", async () => {
    const id = await workerId(t.db, "Lena Gruber");
    const res = await t.as("approver").get(`/workers/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.requiredDocuments).toContain("social_security_number");
    expect(res.body.contracts[0]).toMatchObject({
      contractType: "employment",
      currency: "EUR",
      status: "active",
    });
    expect(res.body.termination).toEqual({ requiredNoticeDays: 42, earliestEndDate: addDays(today(), 42) });
  });

  it("lets a contractor open only their own record", async () => {
    expect((await t.as("contractor").get(`/workers/${await workerId(t.db, "Ana Kowalska")}`)).status).toBe(
      200,
    );
    expect((await t.as("contractor").get(`/workers/${await workerId(t.db, "Lena Gruber")}`)).status).toBe(
      404,
    );
  });

  it("returns 404 for an unknown worker and 400 for a bad id", async () => {
    expect((await t.as("admin").get("/workers/9999")).status).toBe(404);
    expect((await t.as("admin").get("/workers/abc")).status).toBe(400);
  });

  it("creates a worker with a contract and writes the audit log", async () => {
    const res = await t.as("admin").post("/workers", newEmployee);
    expect(res.status).toBe(201);
    const detail = await t.as("admin").get(`/workers/${res.body.id}`);
    expect(detail.body.worker).toMatchObject({ fullName: "Eva Steiner", rateMinor: 510000 });
    // A new hire has no documents yet, so they are not ready for payroll.
    expect(detail.body.worker.issues).toHaveLength(4);
    const audit = await t.as("admin").get(`/audit?entity=worker&entityId=${res.body.id}`);
    expect(audit.body.events[0]).toMatchObject({ action: "worker.created", actorName: "Maja Huber" });
  });

  it("rejects a contract that breaks the country rules", async () => {
    const res = await t.as("admin").post("/workers", {
      ...newEmployee,
      contract: { ...newEmployee.contract, noticePeriodDays: 14, currency: "USD" },
    });
    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([
      "Notice period must be at least 42 days in Austria",
      "Employees in Austria must be paid in EUR",
    ]);
  });

  it("rejects an invalid body and a duplicate email", async () => {
    const bad = await t.as("admin").post("/workers", { ...newEmployee, countryCode: "XX" });
    expect(bad.status).toBe(400);
    expect(bad.body.issues[0].path).toBe("countryCode");
    const duplicate = await t
      .as("admin")
      .post("/workers", { ...newEmployee, email: "lena.gruber@alpine-robotics.example" });
    expect(duplicate.status).toBe(409);
  });

  it("clears a missing-document issue once the document is received", async () => {
    const id = await workerId(t.db, "Katarzyna Nowak");
    expect((await t.as("admin").post(`/workers/${id}/documents`, { kind: "pesel" })).status).toBe(204);
    expect((await t.as("admin").post(`/workers/${id}/documents`, { kind: "pesel" })).status).toBe(204); // idempotent
    const detail = await t.as("admin").get(`/workers/${id}`);
    expect(detail.body.worker.issues).toEqual([]);
    const audit = await t.as("admin").get(`/audit?entity=worker&entityId=${id}`);
    expect(
      audit.body.events.filter((e: { action: string }) => e.action === "document.received"),
    ).toHaveLength(1);
  });

  it("accepts only documents the worker actually needs", async () => {
    const id = await workerId(t.db, "Katarzyna Nowak");
    expect((await t.as("admin").post(`/workers/${id}/documents`, { kind: "cpf" })).status).toBe(422);
    expect((await t.as("admin").post(`/workers/9999/documents`, { kind: "pesel" })).status).toBe(404);
  });
});

describe("contracts", () => {
  const contractOf = async (name: string) => {
    const res = await t.as("admin").get(`/workers/${await workerId(t.db, name)}`);
    return res.body.worker.contractId as number;
  };

  it("changes a notice period only to a legal value", async () => {
    const id = await contractOf("Marko Petrovic");
    const tooShort = await t.as("admin").patch(`/contracts/${id}`, { noticePeriodDays: 10 });
    expect(tooShort.status).toBe(422);
    expect(tooShort.body.error).toBe("Notice period must be at least 15 days in Serbia");
    expect((await t.as("admin").patch(`/contracts/${id}`, { noticePeriodDays: 15 })).status).toBe(204);
    expect((await t.as("admin").patch(`/contracts/9999`, { noticePeriodDays: 15 })).status).toBe(404);
  });

  it("terminates a contract no earlier than the notice period allows", async () => {
    const id = await contractOf("Lena Gruber");
    const early = await t.as("admin").post(`/contracts/${id}/terminate`, { endDate: addDays(today(), 10) });
    expect(early.status).toBe(422);
    expect(early.body.earliestEndDate).toBe(addDays(today(), 42));

    const ok = await t.as("admin").post(`/contracts/${id}/terminate`, { endDate: addDays(today(), 42) });
    expect(ok.status).toBe(204);
    const again = await t.as("admin").post(`/contracts/${id}/terminate`, { endDate: addDays(today(), 60) });
    expect(again.status).toBe(409);

    const detail = await t.as("admin").get(`/workers/${await workerId(t.db, "Lena Gruber")}`);
    expect(detail.body.worker.contractStatus).toBe("ending");
    expect((await t.as("admin").post(`/contracts/9999/terminate`, { endDate: "2030-01-01" })).status).toBe(
      404,
    );
  });

  it("lets contractors end with their contractual notice", async () => {
    const id = await contractOf("Ana Kowalska");
    expect(
      (await t.as("admin").post(`/contracts/${id}/terminate`, { endDate: addDays(today(), 14) })).status,
    ).toBe(204);
  });
});
