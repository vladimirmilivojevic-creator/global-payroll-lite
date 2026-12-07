import { Router } from "express";
import { currentUser, requireRole } from "../auth.js";
import type { Db } from "../db.js";
import { contractStatus } from "../services/workers.js";

/** The contractor's own view: contracts and payouts. Every query is filtered by their worker id. */
export function portalRouter(db: Db): Router {
  const router = Router();

  router.get("/portal", requireRole("contractor"), async (_req, res) => {
    const workerId = currentUser(res).workerId;
    const contracts = await db.query<{ endDate: string | null } & Record<string, unknown>>(
      `SELECT c.id, c.contract_type AS "contractType", c.currency, c.rate_minor AS "rateMinor",
              c.start_date AS "startDate", c.end_date AS "endDate", c.notice_period_days AS "noticePeriodDays",
              w.full_name AS "workerName", w.country_code AS "countryCode", w.job_title AS "jobTitle"
       FROM contracts c JOIN workers w ON w.id = c.worker_id
       WHERE c.worker_id = $1 ORDER BY c.start_date DESC`,
      [workerId],
    );
    const payouts = await db.query(
      `SELECT p.id, p.reference, p.amount_minor AS "amountMinor", p.currency, p.created_at AS "paidAt",
              r.period, l.invoice_id AS "invoiceId"
       FROM payouts p
       JOIN payroll_lines l ON l.id = p.line_id
       JOIN payroll_runs r ON r.id = l.run_id
       WHERE l.worker_id = $1
       ORDER BY r.period DESC`,
      [workerId],
    );
    res.json({
      contracts: contracts.map((c) => ({ ...c, status: contractStatus(c.endDate) })),
      payouts,
    });
  });

  return router;
}
