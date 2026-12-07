import { describe, expect, it } from "vitest";
import { flag, formatDate, formatMoney, formatPeriod, formatRate, humanize, rateLabel } from "./format";

describe("format helpers", () => {
  it("formats minor units as money with the currency code", () => {
    expect(formatMoney(420050, "EUR")).toBe("EUR 4,200.50");
    expect(formatMoney(43000000, "RSD")).toBe("RSD 430,000.00");
  });

  it("formats periods, dates and rates", () => {
    expect(formatPeriod("2026-12")).toBe("December 2026");
    expect(formatDate("2027-01-18")).toBe("18 Jan 2027");
    expect(formatDate(null)).toBe("—");
    expect(formatRate("4.270000")).toBe("4.2700");
  });

  it("builds flag emoji and readable labels", () => {
    expect(flag("AT")).toBe("🇦🇹");
    expect(humanize("pending_approval")).toBe("Pending approval");
    expect(rateLabel("pay_as_you_go", 4800, "EUR")).toBe("EUR 48.00 / hour");
    expect(rateLabel("employment", 560000, "EUR")).toBe("EUR 5,600.00 / month");
  });
});
