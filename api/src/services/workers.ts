import { today } from "../domain/calendar.js";
import type { CountryCode, WorkerType } from "../domain/countries.js";
import { checkWorker, type Issue } from "../domain/rules.js";
import type { Queryable } from "../db.js";

export type ContractType = "employment" | "fixed_rate" | "pay_as_you_go";
export type ContractStatus = "active" | "ending" | "ended";

export interface WorkerSummary {
  id: number;
  fullName: string;
  email: string;
  countryCode: CountryCode;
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

export function contractStatus(endDate: string | null, on: string = today()): ContractStatus {
  if (endDate === null) return "active";
  return endDate >= on ? "ending" : "ended";
}

/**
 * Workers with their current contract (the one that started last) and compliance issues.
 * DISTINCT ON keeps exactly one contract row per worker.
 */
export async function loadWorkers(tx: Queryable, workerId?: number): Promise<WorkerSummary[]> {
  const rows = await tx.query<Omit<WorkerSummary, "documents" | "issues" | "contractStatus">>(
    `SELECT DISTINCT ON (w.id)
       w.id, w.full_name AS "fullName", w.email, w.country_code AS "countryCode",
       w.worker_type AS "workerType", w.job_title AS "jobTitle",
       c.id AS "contractId", c.contract_type AS "contractType", c.currency,
       c.rate_minor AS "rateMinor", c.start_date AS "startDate", c.end_date AS "endDate",
       c.notice_period_days AS "noticePeriodDays"
     FROM workers w
     JOIN contracts c ON c.worker_id = w.id
     WHERE ($1::int IS NULL OR w.id = $1)
     ORDER BY w.id, c.start_date DESC`,
    [workerId ?? null],
  );
  const documents = await tx.query<{ workerId: number; kind: string }>(
    `SELECT worker_id AS "workerId", kind FROM worker_documents WHERE ($1::int IS NULL OR worker_id = $1)`,
    [workerId ?? null],
  );

  return rows
    .map((row) => {
      const docs = documents.filter((d) => d.workerId === row.id).map((d) => d.kind);
      const status = contractStatus(row.endDate);
      const issues =
        status === "ended"
          ? []
          : checkWorker({
              id: row.id,
              fullName: row.fullName,
              countryCode: row.countryCode,
              workerType: row.workerType,
              documents: docs,
              contract: { currency: row.currency, noticePeriodDays: row.noticePeriodDays },
            });
      return { ...row, contractStatus: status, documents: docs, issues };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}
