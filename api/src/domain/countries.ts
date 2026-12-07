/**
 * Country rules used by the compliance checks.
 * These are simplified demo values for a portfolio project, not legal or payroll advice.
 */

export const CURRENCIES = ["EUR", "USD", "GBP", "PLN", "RSD", "BRL"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const BASE_CURRENCY: Currency = "EUR";

export const COUNTRY_CODES = ["AT", "DE", "PL", "RS", "GB", "BR"] as const;
export type CountryCode = (typeof COUNTRY_CODES)[number];

export type WorkerType = "employee" | "contractor";

export interface CountryRules {
  code: CountryCode;
  name: string;
  /** Employees are paid in the local currency of their country of employment. */
  currency: Currency;
  /** Minimum notice an employer must give an employee, in calendar days. */
  minNoticeDays: number;
  /** Extra documents an employee needs in this country (on top of the base list). */
  employeeDocuments: string[];
}

export const COUNTRIES: Record<CountryCode, CountryRules> = {
  AT: {
    code: "AT",
    name: "Austria",
    currency: "EUR",
    minNoticeDays: 42,
    employeeDocuments: ["social_security_number"],
  },
  DE: { code: "DE", name: "Germany", currency: "EUR", minNoticeDays: 28, employeeDocuments: ["tax_id"] },
  PL: { code: "PL", name: "Poland", currency: "PLN", minNoticeDays: 14, employeeDocuments: ["pesel"] },
  RS: { code: "RS", name: "Serbia", currency: "RSD", minNoticeDays: 15, employeeDocuments: ["jmbg"] },
  GB: {
    code: "GB",
    name: "United Kingdom",
    currency: "GBP",
    minNoticeDays: 7,
    employeeDocuments: ["right_to_work"],
  },
  BR: { code: "BR", name: "Brazil", currency: "BRL", minNoticeDays: 30, employeeDocuments: ["cpf"] },
};

export const BASE_DOCUMENTS: Record<WorkerType, string[]> = {
  employee: ["signed_contract", "id_document", "bank_details"],
  contractor: ["signed_contract", "bank_details", "tax_residency_certificate"],
};

export const DOCUMENT_LABELS: Record<string, string> = {
  signed_contract: "Signed contract",
  id_document: "ID document",
  bank_details: "Bank details",
  tax_residency_certificate: "Tax residency certificate",
  social_security_number: "Social security number (e-card)",
  tax_id: "Tax ID (Steuer-ID)",
  pesel: "PESEL number",
  jmbg: "JMBG personal number",
  right_to_work: "Right-to-work check",
  cpf: "CPF tax number",
};

export function requiredDocuments(country: CountryCode, workerType: WorkerType): string[] {
  const extra = workerType === "employee" ? COUNTRIES[country].employeeDocuments : [];
  return [...BASE_DOCUMENTS[workerType], ...extra];
}
