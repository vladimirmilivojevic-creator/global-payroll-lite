/** Response shapes of the Global Payroll Lite API. Amounts are integer minor units (cents). */

export type Role = "payroll_admin" | "finance_approver" | "contractor";
export type WorkerType = "employee" | "contractor";
export type ContractType = "employment" | "fixed_rate" | "pay_as_you_go";
export type ContractStatus = "active" | "ending" | "ended";
export type RunStatus = "draft" | "pending_approval" | "approved" | "paid";
export type InvoiceStatus = "submitted" | "approved" | "rejected" | "paid";

export interface User {
  id: number;
  name: string;
  role: Role;
  workerId: number | null;
}

export interface Issue {
  workerId: number;
  workerName: string;
  severity: "blocking" | "warning";
  code: string;
  message: string;
}

export interface Country {
  code: string;
  name: string;
  currency: string;
  minNoticeDays: number;
  employeeDocuments: string[];
}

export interface Meta {
  company: { name: string; city: string; baseCurrency: string };
  countries: Country[];
  currencies: string[];
  baseDocuments: Record<WorkerType, string[]>;
  documentLabels: Record<string, string>;
  demoMode: boolean;
}

export interface WorkerSummary {
  id: number;
  fullName: string;
  email: string;
  countryCode: string;
  workerType: WorkerType;
  jobTitle: string;
  contractId: number;
  contractType: ContractType;
  currency: string;
  rateMinor: number;
  startDate: string;
  endDate: string | null;
  noticePeriodDays: number;
  contractStatus: ContractStatus;
  documents: string[];
  issues: Issue[];
}

export interface Contract {
  id: number;
  contractType: ContractType;
  currency: string;
  rateMinor: number;
  startDate: string;
  endDate: string | null;
  noticePeriodDays: number;
  status: ContractStatus;
}

export interface Invoice {
  id: number;
  period: string;
  description: string;
  hours: string | null;
  amountMinor: number;
  currency: string;
  status: InvoiceStatus;
  submittedAt: string;
  contractId?: number;
  workerId?: number;
  workerName?: string;
  countryCode?: string;
}

export interface WorkerDetail {
  worker: WorkerSummary;
  contracts: Contract[];
  requiredDocuments: string[];
  invoices: Invoice[];
  termination: { requiredNoticeDays: number; earliestEndDate: string };
}

export interface RunSummary {
  id: number;
  period: string;
  currency: string;
  fxRate: string;
  fxRateAsOf: string;
  status: RunStatus;
  createdAt: string;
  submittedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  createdByName: string;
  submittedByName: string | null;
  approvedByName: string | null;
  submittedBy: number | null;
  lineCount: number;
  totalMinor: number;
  totalEurMinor: number;
}

export interface RunLine {
  id: number;
  workerId: number;
  workerName: string;
  countryCode: string;
  workerType: WorkerType;
  contractType: ContractType;
  invoiceId: number | null;
  description: string;
  amountMinor: number;
  amountEurMinor: number;
  payoutReference: string | null;
}

export interface RunDetail {
  run: RunSummary;
  lines: RunLine[];
  issues: Issue[];
}

export interface FxRate {
  currency: string;
  perEur: string;
  asOf: string;
  updatedByName: string | null;
}

export interface Dashboard {
  counts: {
    workers: number;
    countries: number;
    pendingInvoices: number;
    runsAwaitingApproval: number;
    runsReadyToPay: number;
  };
  headcount: { countryCode: string; workerType: WorkerType; count: number }[];
  monthlyCost: { period: string; totalEurMinor: number; cumulativeEurMinor: number }[];
  lastPaidByCurrency: {
    period: string;
    currency: string;
    fxRate: string;
    totalMinor: number;
    totalEurMinor: number;
  }[];
}

export interface AuditEvent {
  id: number;
  at: string;
  action: string;
  entity: string;
  entityId: number;
  details: Record<string, unknown>;
  actorName: string | null;
  actorRole: Role | null;
}

export interface AuditPage {
  events: AuditEvent[];
  nextCursor: number | null;
}

export interface Portal {
  contracts: (Contract & { workerName: string; countryCode: string; jobTitle: string })[];
  payouts: {
    id: number;
    reference: string;
    amountMinor: number;
    currency: string;
    paidAt: string;
    period: string;
    invoiceId: number | null;
  }[];
}
