import { audit } from "../audit.js";
import { activeDaysInPeriod, periodBounds } from "../domain/calendar.js";
import { fromMinor, prorate, toEurMinor } from "../domain/money.js";
import type { Issue } from "../domain/rules.js";
import type { Queryable } from "../db.js";
import { HttpError, notFound } from "../errors.js";
import { loadWorkers } from "./workers.js";

/**
 * Payroll run lifecycle:  draft -> pending_approval -> approved -> paid
 * (an approver can send a pending run back to draft).
 *
 * Every function takes the caller's transaction. Each one starts by locking the run row
 * (SELECT ... FOR UPDATE), so two requests for the same run are handled one after the other.
 */

export type RunStatus = "draft" | "pending_approval" | "approved" | "paid";

export interface Run {
  id: number;
  period: string;
  currency: string;
  fxRate: string;
  fxRateAsOf: string;
  status: RunStatus;
  createdBy: number;
  submittedBy: number | null;
  approvedBy: number | null;
  payoutKey: string | null;
}

const RUN_COLUMNS = `id, period, currency, fx_rate AS "fxRate", fx_rate_as_of AS "fxRateAsOf", status,
  created_by AS "createdBy", submitted_by AS "submittedBy", approved_by AS "approvedBy",
  payout_key AS "payoutKey"`;

async function lockRun(tx: Queryable, runId: number): Promise<Run> {
  const [run] = await tx.query<Run>(`SELECT ${RUN_COLUMNS} FROM payroll_runs WHERE id = $1 FOR UPDATE`, [
    runId,
  ]);
  if (!run) throw notFound("Payroll run");
  return run;
}

function expectStatus(run: Run, expected: RunStatus, action: string): void {
  if (run.status !== expected) {
    throw new HttpError(409, `Cannot ${action} a run that is ${run.status.replace("_", " ")}`);
  }
}

// ---------------------------------------------------------------------------------------
// Calculation
// ---------------------------------------------------------------------------------------

interface LineDraft {
  contractId: number;
  workerId: number;
  invoiceId: number | null;
  description: string;
  amountMinor: number;
}

interface EligibleContract {
  contractId: number;
  contractType: string;
  rateMinor: number;
  startDate: string;
  endDate: string | null;
  workerId: number;
  workerName: string;
  invoiceId: number | null;
  invoiceAmountMinor: number | null;
}

/**
 * Who gets paid in `currency` for `period`:
 * - employees: their monthly gross salary, prorated by calendar days if they start or leave mid-month;
 * - contractors: their approved invoice for the month. No approved invoice -> not paid (warning).
 */
export async function calculateLines(
  tx: Queryable,
  period: string,
  currency: string,
): Promise<{ lines: LineDraft[]; warnings: Issue[] }> {
  const { start, end, days } = periodBounds(period);
  const rows = await tx.query<EligibleContract>(
    `SELECT c.id AS "contractId", c.contract_type AS "contractType", c.rate_minor AS "rateMinor",
            c.start_date AS "startDate", c.end_date AS "endDate",
            w.id AS "workerId", w.full_name AS "workerName",
            i.id AS "invoiceId", i.amount_minor AS "invoiceAmountMinor"
     FROM contracts c
     JOIN workers w ON w.id = c.worker_id
     LEFT JOIN invoices i ON i.contract_id = c.id AND i.period = $1 AND i.status = 'approved'
     WHERE c.currency = $2
       AND c.start_date <= $4::date
       AND (c.end_date IS NULL OR c.end_date >= $3::date)
     ORDER BY w.full_name`,
    [period, currency, start, end],
  );

  const lines: LineDraft[] = [];
  const warnings: Issue[] = [];
  for (const row of rows) {
    const base = { contractId: row.contractId, workerId: row.workerId };
    if (row.contractType === "employment") {
      const activeDays = activeDaysInPeriod(period, row.startDate, row.endDate);
      const prorated = activeDays < days;
      lines.push({
        ...base,
        invoiceId: null,
        description: prorated ? `Gross salary, ${activeDays}/${days} days` : "Monthly gross salary",
        amountMinor: prorate(row.rateMinor, activeDays, days),
      });
    } else if (row.invoiceId !== null && row.invoiceAmountMinor !== null) {
      lines.push({
        ...base,
        invoiceId: row.invoiceId,
        description: `Invoice #${row.invoiceId}`,
        amountMinor: row.invoiceAmountMinor,
      });
    } else {
      warnings.push({
        workerId: row.workerId,
        workerName: row.workerName,
        severity: "warning",
        code: "no_approved_invoice",
        message: `No approved invoice for ${period}, so this contractor is not in the run`,
      });
    }
  }
  return { lines, warnings };
}

async function insertLines(tx: Queryable, run: Run): Promise<number> {
  const { lines } = await calculateLines(tx, run.period, run.currency);
  if (lines.length === 0) {
    throw new HttpError(422, `Nobody is due a payment in ${run.currency} for ${run.period}`);
  }
  for (const line of lines) {
    await tx.query(
      `INSERT INTO payroll_lines (run_id, contract_id, worker_id, invoice_id, description, amount_minor, amount_eur_minor)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        run.id,
        line.contractId,
        line.workerId,
        line.invoiceId,
        line.description,
        line.amountMinor,
        toEurMinor(line.amountMinor, run.fxRate),
      ],
    );
  }
  return lines.length;
}

/** Blocking compliance issues for the workers in the run, plus warnings for contractors left out. */
export async function runIssues(tx: Queryable, run: Run): Promise<Issue[]> {
  const lineWorkers = await tx.query<{ workerId: number }>(
    `SELECT worker_id AS "workerId" FROM payroll_lines WHERE run_id = $1`,
    [run.id],
  );
  const inRun = new Set(lineWorkers.map((row) => row.workerId));
  const workers = await loadWorkers(tx);
  const blocking = workers.filter((w) => inRun.has(w.id)).flatMap((w) => w.issues);
  const { warnings } = await calculateLines(tx, run.period, run.currency);
  return [...blocking, ...warnings];
}

async function assertNoBlockingIssues(tx: Queryable, run: Run, action: string): Promise<void> {
  const blocking = (await runIssues(tx, run)).filter((issue) => issue.severity === "blocking");
  if (blocking.length > 0) {
    throw new HttpError(422, `Fix ${blocking.length} blocking issue(s) before you ${action} this run`, {
      issues: blocking,
    });
  }
}

// ---------------------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------------------

/** Creates a draft run. The exchange rate is copied into the run, so later rate changes never alter it. */
export async function createRun(
  tx: Queryable,
  actorId: number,
  period: string,
  currency: string,
): Promise<number> {
  const [rate] = await tx.query<{ perEur: string; asOf: string }>(
    `SELECT per_eur AS "perEur", as_of AS "asOf" FROM fx_rates WHERE currency = $1`,
    [currency],
  );
  if (!rate) throw new HttpError(422, `No exchange rate for ${currency}`);

  const [existing] = await tx.query<{ id: number }>(
    "SELECT id FROM payroll_runs WHERE period = $1 AND currency = $2",
    [period, currency],
  );
  if (existing) throw new HttpError(409, `A ${currency} run for ${period} already exists (#${existing.id})`);

  const [run] = await tx.query<Run>(
    `INSERT INTO payroll_runs (period, currency, fx_rate, fx_rate_as_of, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${RUN_COLUMNS}`,
    [period, currency, rate.perEur, rate.asOf, actorId],
  );
  const lineCount = await insertLines(tx, run);
  await audit(tx, actorId, "run.created", "payroll_run", run.id, {
    period,
    currency,
    fxRate: rate.perEur,
    fxRateAsOf: rate.asOf,
    lineCount,
  });
  return run.id;
}

/** Re-reads approved invoices and contracts for a draft. The locked exchange rate stays the same. */
export async function recalculateRun(tx: Queryable, actorId: number, runId: number): Promise<void> {
  const run = await lockRun(tx, runId);
  expectStatus(run, "draft", "recalculate");
  await tx.query("DELETE FROM payroll_lines WHERE run_id = $1", [runId]);
  const lineCount = await insertLines(tx, run);
  await audit(tx, actorId, "run.recalculated", "payroll_run", runId, { lineCount });
}

export async function submitRun(tx: Queryable, actorId: number, runId: number): Promise<void> {
  const run = await lockRun(tx, runId);
  expectStatus(run, "draft", "submit");
  await assertNoBlockingIssues(tx, run, "submit");
  await tx.query(
    `UPDATE payroll_runs SET status = 'pending_approval', submitted_by = $2, submitted_at = now() WHERE id = $1`,
    [runId, actorId],
  );
  await audit(tx, actorId, "run.submitted", "payroll_run", runId);
}

export async function approveRun(tx: Queryable, actorId: number, runId: number): Promise<void> {
  const run = await lockRun(tx, runId);
  expectStatus(run, "pending_approval", "approve");
  if (run.submittedBy === actorId) {
    throw new HttpError(403, "Four-eyes rule: the person who submitted a run cannot approve it");
  }
  await assertNoBlockingIssues(tx, run, "approve");
  await tx.query(
    `UPDATE payroll_runs SET status = 'approved', approved_by = $2, approved_at = now() WHERE id = $1`,
    [runId, actorId],
  );
  await audit(tx, actorId, "run.approved", "payroll_run", runId);
}

export async function rejectRun(
  tx: Queryable,
  actorId: number,
  runId: number,
  reason: string,
): Promise<void> {
  const run = await lockRun(tx, runId);
  expectStatus(run, "pending_approval", "reject");
  await tx.query(
    `UPDATE payroll_runs SET status = 'draft', submitted_by = NULL, submitted_at = NULL WHERE id = $1`,
    [runId],
  );
  await audit(tx, actorId, "run.rejected", "payroll_run", runId, { reason });
}

/**
 * Pays an approved run. Safe to retry: the same Idempotency-Key returns the earlier result
 * instead of paying twice; a different key on a paid run gets 409.
 * The row lock makes parallel requests wait, so only the first one sees status "approved".
 */
export async function payOutRun(
  tx: Queryable,
  actorId: number,
  runId: number,
  idempotencyKey: string,
): Promise<{ replayed: boolean }> {
  const run = await lockRun(tx, runId);
  if (run.status === "paid") {
    if (run.payoutKey === idempotencyKey) return { replayed: true };
    throw new HttpError(409, "This run has already been paid");
  }
  expectStatus(run, "approved", "pay out");

  const lines = await tx.query<{ id: number; amountMinor: number; amountEurMinor: number }>(
    `SELECT id, amount_minor AS "amountMinor", amount_eur_minor AS "amountEurMinor"
     FROM payroll_lines WHERE run_id = $1 ORDER BY id`,
    [runId],
  );
  for (const line of lines) {
    await tx.query(
      "INSERT INTO payouts (line_id, reference, amount_minor, currency) VALUES ($1, $2, $3, $4)",
      [line.id, `PAY-${run.period}-${run.currency}-${line.id}`, line.amountMinor, run.currency],
    );
  }
  await tx.query(
    `UPDATE invoices SET status = 'paid'
     WHERE id IN (SELECT invoice_id FROM payroll_lines WHERE run_id = $1 AND invoice_id IS NOT NULL)`,
    [runId],
  );
  await tx.query(`UPDATE payroll_runs SET status = 'paid', payout_key = $2, paid_at = now() WHERE id = $1`, [
    runId,
    idempotencyKey,
  ]);

  const total = lines.reduce((sum, line) => sum + line.amountMinor, 0);
  const totalEur = lines.reduce((sum, line) => sum + line.amountEurMinor, 0);
  await audit(tx, actorId, "run.paid", "payroll_run", runId, {
    payouts: lines.length,
    total: `${fromMinor(total)} ${run.currency}`,
    totalEur: `${fromMinor(totalEur)} EUR`,
  });
  return { replayed: false };
}

// ---------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------

const RUN_SUMMARY_SQL = `
  SELECT r.id, r.period, r.currency, r.fx_rate AS "fxRate", r.fx_rate_as_of AS "fxRateAsOf", r.status,
         r.created_at AS "createdAt", r.submitted_at AS "submittedAt", r.approved_at AS "approvedAt",
         r.paid_at AS "paidAt",
         cu.full_name AS "createdByName", su.full_name AS "submittedByName", au.full_name AS "approvedByName",
         r.submitted_by AS "submittedBy",
         count(l.id)::int AS "lineCount",
         coalesce(sum(l.amount_minor), 0)::bigint AS "totalMinor",
         coalesce(sum(l.amount_eur_minor), 0)::bigint AS "totalEurMinor"
  FROM payroll_runs r
  JOIN users cu ON cu.id = r.created_by
  LEFT JOIN users su ON su.id = r.submitted_by
  LEFT JOIN users au ON au.id = r.approved_by
  LEFT JOIN payroll_lines l ON l.run_id = r.id`;

export async function listRuns(tx: Queryable) {
  return tx.query(`${RUN_SUMMARY_SQL} GROUP BY r.id, cu.id, su.id, au.id ORDER BY r.period DESC, r.currency`);
}

export async function getRunDetail(tx: Queryable, runId: number) {
  const [run] = await tx.query<Run & Record<string, unknown>>(
    `${RUN_SUMMARY_SQL} WHERE r.id = $1 GROUP BY r.id, cu.id, su.id, au.id`,
    [runId],
  );
  if (!run) throw notFound("Payroll run");
  const lines = await tx.query(
    `SELECT l.id, l.worker_id AS "workerId", w.full_name AS "workerName", w.country_code AS "countryCode",
            w.worker_type AS "workerType", c.contract_type AS "contractType", l.invoice_id AS "invoiceId",
            l.description, l.amount_minor AS "amountMinor", l.amount_eur_minor AS "amountEurMinor",
            p.reference AS "payoutReference"
     FROM payroll_lines l
     JOIN workers w ON w.id = l.worker_id
     JOIN contracts c ON c.id = l.contract_id
     LEFT JOIN payouts p ON p.line_id = l.id
     WHERE l.run_id = $1
     ORDER BY w.full_name`,
    [runId],
  );
  // Issues matter only while the run can still change; a paid run is history.
  const open = run.status === "draft" || run.status === "pending_approval";
  const issues = open ? await runIssues(tx, { ...run, id: runId }) : [];
  return { run, lines, issues };
}
