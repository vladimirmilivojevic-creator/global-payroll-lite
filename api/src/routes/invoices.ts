import { Router } from "express";
import { audit } from "../audit.js";
import { currentUser, requireRole } from "../auth.js";
import { activeDaysInPeriod } from "../domain/calendar.js";
import { hoursTimesRate } from "../domain/money.js";
import type { Db } from "../db.js";
import { HttpError, notFound } from "../errors.js";
import { idParams, invoiceQuery, submitInvoiceBody } from "../schemas.js";

const INVOICE_COLUMNS = `i.id, i.period, i.description, i.hours, i.amount_minor AS "amountMinor", i.currency,
  i.status, i.submitted_at AS "submittedAt", i.reviewed_at AS "reviewedAt",
  c.id AS "contractId", c.contract_type AS "contractType",
  w.id AS "workerId", w.full_name AS "workerName", w.country_code AS "countryCode"`;

export function invoicesRouter(db: Db): Router {
  const router = Router();

  /** Staff see every invoice; a contractor sees only their own. */
  router.get("/invoices", async (req, res) => {
    const { status } = invoiceQuery.parse(req.query);
    const user = currentUser(res);
    const ownWorker = user.role === "contractor" ? user.workerId : null;
    const invoices = await db.query(
      `SELECT ${INVOICE_COLUMNS}
       FROM invoices i
       JOIN contracts c ON c.id = i.contract_id
       JOIN workers w ON w.id = c.worker_id
       WHERE ($1::text IS NULL OR i.status = $1) AND ($2::int IS NULL OR w.id = $2)
       ORDER BY i.submitted_at DESC, i.id DESC`,
      [status ?? null, ownWorker],
    );
    res.json({ invoices });
  });

  router.post("/invoices", requireRole("contractor"), async (req, res) => {
    const body = submitInvoiceBody.parse(req.body);
    const user = currentUser(res);
    const [contract] = await db.query<{
      workerId: number;
      contractType: string;
      currency: string;
      rateMinor: number;
      startDate: string;
      endDate: string | null;
    }>(
      `SELECT worker_id AS "workerId", contract_type AS "contractType", currency, rate_minor AS "rateMinor",
              start_date AS "startDate", end_date AS "endDate"
       FROM contracts WHERE id = $1`,
      [body.contractId],
    );
    if (!contract || contract.workerId !== user.workerId) throw notFound("Contract");
    if (contract.contractType === "employment")
      throw new HttpError(422, "Employees are paid through payroll, not invoices");
    if (activeDaysInPeriod(body.period, contract.startDate, contract.endDate) === 0) {
      throw new HttpError(422, `The contract is not active in ${body.period}`);
    }

    // The amount always comes from the contract, never from the client.
    let amountMinor = contract.rateMinor;
    if (contract.contractType === "pay_as_you_go") {
      if (body.hours === undefined)
        throw new HttpError(422, "Hours are required for a pay-as-you-go contract");
      amountMinor = hoursTimesRate(body.hours, contract.rateMinor);
    }

    const id = await db.transaction(async (tx) => {
      const [existing] = await tx.query<{ id: number }>(
        "SELECT id FROM invoices WHERE contract_id = $1 AND period = $2 AND status <> 'rejected'",
        [body.contractId, body.period],
      );
      if (existing) throw new HttpError(409, `You already have invoice #${existing.id} for ${body.period}`);
      const [invoice] = await tx.query<{ id: number }>(
        `INSERT INTO invoices (contract_id, period, description, hours, amount_minor, currency)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [body.contractId, body.period, body.description, body.hours ?? null, amountMinor, contract.currency],
      );
      await audit(tx, user.id, "invoice.submitted", "invoice", invoice.id, {
        period: body.period,
        amountMinor,
        currency: contract.currency,
      });
      return invoice.id;
    });
    res.status(201).json({ id, amountMinor, currency: contract.currency });
  });

  /** Compare-and-set: the UPDATE only matches a submitted invoice, so two reviewers cannot both win. */
  for (const decision of ["approve", "reject"] as const) {
    router.post(`/invoices/:id/${decision}`, requireRole("payroll_admin"), async (req, res) => {
      const { id } = idParams.parse(req.params);
      const status = decision === "approve" ? "approved" : "rejected";
      const actor = currentUser(res).id;
      await db.transaction(async (tx) => {
        const updated = await tx.query(
          `UPDATE invoices SET status = $2, reviewed_by = $3, reviewed_at = now()
           WHERE id = $1 AND status = 'submitted' RETURNING id`,
          [id, status, actor],
        );
        if (updated.length === 0) {
          const [invoice] = await tx.query<{ status: string }>("SELECT status FROM invoices WHERE id = $1", [
            id,
          ]);
          if (!invoice) throw notFound("Invoice");
          throw new HttpError(409, `Invoice is already ${invoice.status}`);
        }
        await audit(tx, actor, `invoice.${status}`, "invoice", id);
      });
      res.status(204).end();
    });
  }

  return router;
}
