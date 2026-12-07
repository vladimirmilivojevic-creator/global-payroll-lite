import { addDays } from "./calendar.js";
import {
  COUNTRIES,
  DOCUMENT_LABELS,
  requiredDocuments,
  type CountryCode,
  type WorkerType,
} from "./countries.js";

/**
 * Pure compliance rules. No database access here, so every rule is a plain function
 * that is unit tested with a few lines of input.
 */

export type Severity = "blocking" | "warning";

export type IssueCode =
  "missing_document" | "notice_below_minimum" | "currency_mismatch" | "no_approved_invoice";

export interface Issue {
  workerId: number;
  workerName: string;
  severity: Severity;
  code: IssueCode;
  message: string;
}

export interface WorkerSnapshot {
  id: number;
  fullName: string;
  countryCode: CountryCode;
  workerType: WorkerType;
  documents: string[];
  contract: { currency: string; noticePeriodDays: number };
}

/** A blocking issue stops a payroll run from being submitted or approved. */
export function checkWorker(worker: WorkerSnapshot): Issue[] {
  const country = COUNTRIES[worker.countryCode];
  const issues: Issue[] = [];
  const issue = (code: IssueCode, message: string): Issue => ({
    workerId: worker.id,
    workerName: worker.fullName,
    severity: "blocking",
    code,
    message,
  });

  for (const doc of requiredDocuments(worker.countryCode, worker.workerType)) {
    if (!worker.documents.includes(doc)) {
      issues.push(issue("missing_document", `Missing document: ${DOCUMENT_LABELS[doc] ?? doc}`));
    }
  }

  if (worker.workerType === "employee") {
    if (worker.contract.noticePeriodDays < country.minNoticeDays) {
      issues.push(
        issue(
          "notice_below_minimum",
          `Notice period of ${worker.contract.noticePeriodDays} days is below the ${country.name} minimum of ${country.minNoticeDays} days`,
        ),
      );
    }
    if (worker.contract.currency !== country.currency) {
      issues.push(
        issue(
          "currency_mismatch",
          `Employees in ${country.name} are paid in ${country.currency}, but the contract uses ${worker.contract.currency}`,
        ),
      );
    }
  }
  return issues;
}

/** Errors for a new contract; an empty list means the contract can be created. */
export function validateNewContract(input: {
  countryCode: CountryCode;
  workerType: WorkerType;
  contractType: string;
  currency: string;
  noticePeriodDays: number;
}): string[] {
  const country = COUNTRIES[input.countryCode];
  const errors: string[] = [];
  const isEmployment = input.contractType === "employment";
  if (input.workerType === "employee" && !isEmployment) {
    errors.push("Employees need an employment contract");
  }
  if (input.workerType === "contractor" && isEmployment) {
    errors.push("Contractors need a fixed_rate or pay_as_you_go contract");
  }
  if (input.workerType === "employee") {
    if (input.noticePeriodDays < country.minNoticeDays) {
      errors.push(`Notice period must be at least ${country.minNoticeDays} days in ${country.name}`);
    }
    if (input.currency !== country.currency) {
      errors.push(`Employees in ${country.name} must be paid in ${country.currency}`);
    }
  }
  return errors;
}

/** Employees get at least the statutory notice; contractors get what their contract says. */
export function requiredNoticeDays(
  countryCode: CountryCode,
  workerType: WorkerType,
  contractNoticeDays: number,
): number {
  if (workerType === "contractor") return contractNoticeDays;
  return Math.max(contractNoticeDays, COUNTRIES[countryCode].minNoticeDays);
}

export function earliestEndDate(fromDate: string, noticeDays: number): string {
  return addDays(fromDate, noticeDays);
}
