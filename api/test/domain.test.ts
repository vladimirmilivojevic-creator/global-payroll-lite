import { describe, expect, it } from "vitest";
import {
  activeDaysInPeriod,
  addDays,
  addMonths,
  daysBetweenInclusive,
  periodBounds,
} from "../src/domain/calendar.js";
import { requiredDocuments } from "../src/domain/countries.js";
import {
  decimalToScaled,
  divRoundHalfUp,
  fromMinor,
  hoursTimesRate,
  prorate,
  toEurMinor,
  toMinor,
} from "../src/domain/money.js";
import {
  checkWorker,
  earliestEndDate,
  requiredNoticeDays,
  validateNewContract,
  type WorkerSnapshot,
} from "../src/domain/rules.js";

describe("money", () => {
  it("parses and formats minor units without floating point", () => {
    expect(toMinor("4200")).toBe(420000);
    expect(toMinor("4200.5")).toBe(420050);
    expect(toMinor("0.07")).toBe(7);
    expect(fromMinor(420050)).toBe("4200.50");
    expect(fromMinor(7)).toBe("0.07");
    expect(fromMinor(-150)).toBe("-1.50");
  });

  it("rounds half up exactly once", () => {
    expect(divRoundHalfUp(5n, 2n)).toBe(3n);
    expect(divRoundHalfUp(4n, 3n)).toBe(1n);
    expect(decimalToScaled("4.27")).toBe(4_270_000n);
    expect(decimalToScaled("117.123456789")).toBe(117_123_456n);
  });

  it("converts local amounts to EUR with the stored rate", () => {
    expect(toEurMinor(1_580_000, "4.270000")).toBe(370_023); // 15,800.00 PLN -> 3,700.23 EUR
    expect(toEurMinor(395_000, "0.846000")).toBe(466_903); // 3,950.00 GBP -> 4,669.03 EUR
    expect(toEurMinor(560_000, "1.000000")).toBe(560_000);
    // The classic float trap: 0.1 + 0.2. In minor units the sum is exact.
    expect(toEurMinor(10 + 20, "1")).toBe(30);
  });

  it("multiplies hours by an hourly rate", () => {
    expect(hoursTimesRate(156, 4800)).toBe(748_800);
    expect(hoursTimesRate(37.25, 4800)).toBe(178_800);
    expect(hoursTimesRate(0.25, 5201)).toBe(1300); // 1300.25 rounds down
    expect(hoursTimesRate(0.5, 5201)).toBe(2601); // 2600.5 rounds up
  });

  it("prorates a monthly salary by calendar days", () => {
    expect(prorate(490_000, 31, 31)).toBe(490_000);
    expect(prorate(490_000, 15, 31)).toBe(237_097);
    expect(prorate(490_000, 0, 31)).toBe(0);
  });
});

describe("calendar", () => {
  it("knows month lengths, including leap years", () => {
    expect(periodBounds("2026-12")).toEqual({ start: "2026-12-01", end: "2026-12-31", days: 31 });
    expect(periodBounds("2028-02").days).toBe(29);
    expect(periodBounds("2027-02").days).toBe(28);
  });

  it("adds days and months across year boundaries", () => {
    expect(addDays("2026-12-07", 42)).toBe("2027-01-18");
    expect(addMonths("2026-01", -2)).toBe("2025-11");
    expect(addMonths("2026-11", 3)).toBe("2027-02");
    expect(daysBetweenInclusive("2026-12-01", "2026-12-15")).toBe(15);
  });

  it("counts the days a contract is active in a month", () => {
    expect(activeDaysInPeriod("2026-12", "2026-06-01", null)).toBe(31);
    expect(activeDaysInPeriod("2026-12", "2026-06-01", "2026-12-15")).toBe(15);
    expect(activeDaysInPeriod("2026-12", "2026-12-10", null)).toBe(22);
    expect(activeDaysInPeriod("2026-12", "2027-01-01", null)).toBe(0);
    expect(activeDaysInPeriod("2026-12", "2026-01-01", "2026-11-30")).toBe(0);
  });
});

describe("compliance rules", () => {
  const employee = (overrides: Partial<WorkerSnapshot> = {}): WorkerSnapshot => ({
    id: 1,
    fullName: "Lena Gruber",
    countryCode: "AT",
    workerType: "employee",
    documents: requiredDocuments("AT", "employee"),
    contract: { currency: "EUR", noticePeriodDays: 42 },
    ...overrides,
  });

  it("passes a complete Austrian employee", () => {
    expect(checkWorker(employee())).toEqual([]);
  });

  it("blocks a missing country-specific document", () => {
    const issues = checkWorker(employee({ documents: ["signed_contract", "id_document", "bank_details"] }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "missing_document", severity: "blocking" });
    expect(issues[0].message).toContain("Social security number");
  });

  it("blocks a notice period below the country minimum", () => {
    const [issue] = checkWorker(employee({ contract: { currency: "EUR", noticePeriodDays: 14 } }));
    expect(issue.code).toBe("notice_below_minimum");
    expect(issue.message).toBe("Notice period of 14 days is below the Austria minimum of 42 days");
  });

  it("blocks an employee paid in a foreign currency", () => {
    const [issue] = checkWorker(employee({ contract: { currency: "USD", noticePeriodDays: 42 } }));
    expect(issue.code).toBe("currency_mismatch");
  });

  it("does not apply employee rules to contractors", () => {
    const contractor = employee({
      workerType: "contractor",
      documents: requiredDocuments("AT", "contractor"),
      contract: { currency: "USD", noticePeriodDays: 0 },
    });
    expect(checkWorker(contractor)).toEqual([]);
  });

  it("validates new contracts", () => {
    const base = { countryCode: "PL" as const, currency: "PLN", noticePeriodDays: 30 };
    expect(validateNewContract({ ...base, workerType: "employee", contractType: "employment" })).toEqual([]);
    expect(validateNewContract({ ...base, workerType: "employee", contractType: "fixed_rate" })).toContain(
      "Employees need an employment contract",
    );
    expect(
      validateNewContract({ ...base, workerType: "contractor", contractType: "employment" }),
    ).toHaveLength(1);
    expect(
      validateNewContract({
        ...base,
        workerType: "employee",
        contractType: "employment",
        noticePeriodDays: 7,
      }),
    ).toEqual(["Notice period must be at least 14 days in Poland"]);
  });

  it("uses the longer of contract and statutory notice for employees", () => {
    expect(requiredNoticeDays("AT", "employee", 14)).toBe(42);
    expect(requiredNoticeDays("AT", "employee", 90)).toBe(90);
    expect(requiredNoticeDays("AT", "contractor", 14)).toBe(14);
    expect(earliestEndDate("2026-12-07", 42)).toBe("2027-01-18");
  });
});
