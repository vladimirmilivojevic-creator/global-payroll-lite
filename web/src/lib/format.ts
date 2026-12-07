/** Display helpers. Money stays in integer minor units everywhere else; only here it becomes text. */

const moneyFormats = new Map<string, Intl.NumberFormat>();

export function formatMoney(minor: number, currency: string): string {
  let format = moneyFormats.get(currency);
  if (!format) {
    // Always two decimals: every amount in this app is stored in hundredths, even RSD.
    format = new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      currencyDisplay: "code",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    moneyFormats.set(currency, format);
  }
  // Intl prints "EUR 1,234.50" with a non-breaking space; keep it on one line in tables.
  return format.format(minor / 100);
}

/** "2026-12" -> "December 2026" */
export function formatPeriod(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "2026-12-07" -> "7 Dec 2026" */
export function formatDate(date: string | null): string {
  if (!date) return "—";
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "4.270000" -> "4.2700" */
export function formatRate(rate: string): string {
  return Number(rate).toFixed(4);
}

/** "AT" -> the Austrian flag emoji, built from regional indicator letters. */
export function flag(countryCode: string): string {
  return String.fromCodePoint(...[...countryCode.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

export function humanize(value: string): string {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7);
}

export const ROLE_LABELS = {
  payroll_admin: "Payroll admin",
  finance_approver: "Finance approver",
  contractor: "Contractor",
} as const;

export function rateLabel(contractType: string, rateMinor: number, currency: string): string {
  const unit = contractType === "pay_as_you_go" ? "/ hour" : "/ month";
  return `${formatMoney(rateMinor, currency)} ${unit}`;
}
