/**
 * Money is stored as integer minor units (cents) and exchange rates as decimal strings.
 * All arithmetic uses BigInt and rounds half up exactly once, so totals never drift
 * the way floating point numbers do.
 */

const RATE_DECIMALS = 6;

/** "4200.5" -> 420050. Input is already validated by Zod (max two decimals). */
export function toMinor(amount: string): number {
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** 420050 -> "4200.50" (used in audit details and seed data). */
export function fromMinor(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Integer division that rounds half away from zero (amounts here are never negative). */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

/** "4.27" -> 4270000n when scaled to 6 decimals. */
export function decimalToScaled(value: string, decimals = RATE_DECIMALS): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(decimals, "0").slice(0, decimals));
}

/**
 * Converts a local amount to EUR. Rates are quoted like the ECB does: 1 EUR = `perEur` units.
 * Example: 1,580,000 PLN minor units at 4.27 -> 370,023 EUR minor units (3,700.23 EUR).
 */
export function toEurMinor(amountMinor: number, perEur: string): number {
  const scale = 10n ** BigInt(RATE_DECIMALS);
  return Number(divRoundHalfUp(BigInt(amountMinor) * scale, decimalToScaled(perEur)));
}

/** Hours are accepted in quarter steps; 37.25 h at 48.00/h -> 178800 minor units. */
export function hoursTimesRate(hours: number, rateMinor: number): number {
  const centiHours = BigInt(Math.round(hours * 100));
  return Number(divRoundHalfUp(centiHours * BigInt(rateMinor), 100n));
}

/** Share of a monthly amount for `activeDays` out of `daysInMonth` (calendar-day proration). */
export function prorate(monthlyMinor: number, activeDays: number, daysInMonth: number): number {
  if (activeDays >= daysInMonth) return monthlyMinor;
  return Number(divRoundHalfUp(BigInt(monthlyMinor) * BigInt(activeDays), BigInt(daysInMonth)));
}
