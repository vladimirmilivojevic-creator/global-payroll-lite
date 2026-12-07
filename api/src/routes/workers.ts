import { Router } from "express";
import { audit } from "../audit.js";
import { currentUser, requireRole } from "../auth.js";
import { today } from "../domain/calendar.js";
import { requiredDocuments, type CountryCode, type WorkerType } from "../domain/countries.js";
import { toMinor } from "../domain/money.js";
import { earliestEndDate, requiredNoticeDays, validateNewContract } from "../domain/rules.js";
import type { Db } from "../db.js";
import { HttpError, notFound } from "../errors.js";
import { createWorkerBody, documentBody, idParams, noticeBody, terminateBody } from "../schemas.js";
import { contractStatus, loadWorkers } from "../services/workers.js";

const staff = requireRole("payroll_admin", "finance_approver");
const admin = requireRole("payroll_admin");

export function workersRouter(db: Db): Router {
  const router = Router();

  router.get("/workers", staff, async (_req, res) => {
    res.json({ workers: await loadWorkers(db) });
  });

  router.get("/workers/:id", async (req, res) => {
    const { id } = idParams.parse(req.params);
    const user = currentUser(res);
    // Contractors may open only their own record.
    if (user.role === "contractor" && user.workerId !== id) throw notFound("Worker");
    const [worker] = await loadWorkers(db, id);
    if (!worker) throw notFound("Worker");

    const contracts = await db.query<{ endDate: string | null } & Record<string, unknown>>(
      `SELECT id, contract_type AS "contractType", currency, rate_minor AS "rateMinor",
              start_date AS "startDate", end_date AS "endDate", notice_period_days AS "noticePeriodDays"
       FROM contracts WHERE worker_id = $1 ORDER BY start_date DESC`,
      [id],
    );
    const invoices = await db.query(
      `SELECT i.id, i.period, i.description, i.hours, i.amount_minor AS "amountMinor", i.currency, i.status,
              i.submitted_at AS "submittedAt"
       FROM invoices i JOIN contracts c ON c.id = i.contract_id
       WHERE c.worker_id = $1 ORDER BY i.period DESC, i.id DESC`,
      [id],
    );
    const notice = requiredNoticeDays(worker.countryCode, worker.workerType, worker.noticePeriodDays);
    res.json({
      worker,
      contracts: contracts.map((c) => ({ ...c, status: contractStatus(c.endDate) })),
      requiredDocuments: requiredDocuments(worker.countryCode, worker.workerType),
      invoices,
      termination: { requiredNoticeDays: notice, earliestEndDate: earliestEndDate(today(), notice) },
    });
  });

  router.post("/workers", admin, async (req, res) => {
    const body = createWorkerBody.parse(req.body);
    const errors = validateNewContract({
      countryCode: body.countryCode,
      workerType: body.workerType,
      ...body.contract,
    });
    if (errors.length > 0) throw new HttpError(422, errors[0], { errors });

    const workerId = await db.transaction(async (tx) => {
      const [worker] = await tx.query<{ id: number }>(
        `INSERT INTO workers (full_name, email, country_code, worker_type, job_title)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [body.fullName, body.email, body.countryCode, body.workerType, body.jobTitle],
      );
      const c = body.contract;
      const [contract] = await tx.query<{ id: number }>(
        `INSERT INTO contracts (worker_id, contract_type, currency, rate_minor, start_date, notice_period_days)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [worker.id, c.contractType, c.currency, toMinor(c.rate), c.startDate, c.noticePeriodDays],
      );
      const actor = currentUser(res).id;
      await audit(tx, actor, "worker.created", "worker", worker.id, {
        name: body.fullName,
        country: body.countryCode,
      });
      await audit(tx, actor, "contract.created", "contract", contract.id, { ...c, workerId: worker.id });
      return worker.id;
    });
    res.status(201).json({ id: workerId });
  });

  router.post("/workers/:id/documents", admin, async (req, res) => {
    const { id } = idParams.parse(req.params);
    const { kind } = documentBody.parse(req.body);
    const [worker] = await db.query<{ countryCode: CountryCode; workerType: WorkerType }>(
      `SELECT country_code AS "countryCode", worker_type AS "workerType" FROM workers WHERE id = $1`,
      [id],
    );
    if (!worker) throw notFound("Worker");
    if (!requiredDocuments(worker.countryCode, worker.workerType).includes(kind)) {
      throw new HttpError(422, `"${kind}" is not a required document for this worker`);
    }
    await db.transaction(async (tx) => {
      const inserted = await tx.query(
        `INSERT INTO worker_documents (worker_id, kind) VALUES ($1, $2)
         ON CONFLICT (worker_id, kind) DO NOTHING RETURNING kind`,
        [id, kind],
      );
      if (inserted.length > 0)
        await audit(tx, currentUser(res).id, "document.received", "worker", id, { kind });
    });
    res.status(204).end();
  });

  router.patch("/contracts/:id", admin, async (req, res) => {
    const { id } = idParams.parse(req.params);
    const { noticePeriodDays } = noticeBody.parse(req.body);
    await db.transaction(async (tx) => {
      const [contract] = await tx.query<{
        noticePeriodDays: number;
        countryCode: CountryCode;
        workerType: WorkerType;
        currency: string;
        contractType: string;
      }>(
        `SELECT c.notice_period_days AS "noticePeriodDays", c.currency, c.contract_type AS "contractType",
                w.country_code AS "countryCode", w.worker_type AS "workerType"
         FROM contracts c JOIN workers w ON w.id = c.worker_id WHERE c.id = $1 FOR UPDATE OF c`,
        [id],
      );
      if (!contract) throw notFound("Contract");
      const errors = validateNewContract({ ...contract, noticePeriodDays }).filter((e) =>
        e.startsWith("Notice"),
      );
      if (errors.length > 0) throw new HttpError(422, errors[0], { errors });
      await tx.query("UPDATE contracts SET notice_period_days = $2 WHERE id = $1", [id, noticePeriodDays]);
      await audit(tx, currentUser(res).id, "contract.notice_changed", "contract", id, {
        from: contract.noticePeriodDays,
        to: noticePeriodDays,
      });
    });
    res.status(204).end();
  });

  router.post("/contracts/:id/terminate", admin, async (req, res) => {
    const { id } = idParams.parse(req.params);
    const { endDate } = terminateBody.parse(req.body);
    await db.transaction(async (tx) => {
      const [contract] = await tx.query<{
        startDate: string;
        endDate: string | null;
        noticePeriodDays: number;
        countryCode: CountryCode;
        workerType: WorkerType;
      }>(
        `SELECT c.start_date AS "startDate", c.end_date AS "endDate", c.notice_period_days AS "noticePeriodDays",
                w.country_code AS "countryCode", w.worker_type AS "workerType"
         FROM contracts c JOIN workers w ON w.id = c.worker_id WHERE c.id = $1 FOR UPDATE OF c`,
        [id],
      );
      if (!contract) throw notFound("Contract");
      if (contract.endDate !== null) throw new HttpError(409, `Contract already ends on ${contract.endDate}`);
      const notice = requiredNoticeDays(contract.countryCode, contract.workerType, contract.noticePeriodDays);
      const earliest = earliestEndDate(today(), notice);
      if (endDate < earliest) {
        throw new HttpError(
          422,
          `The notice period is ${notice} days, so the earliest end date is ${earliest}`,
          {
            earliestEndDate: earliest,
          },
        );
      }
      await tx.query("UPDATE contracts SET end_date = $2 WHERE id = $1", [id, endDate]);
      await audit(tx, currentUser(res).id, "contract.terminated", "contract", id, {
        endDate,
        noticeDays: notice,
      });
    });
    res.status(204).end();
  });

  return router;
}
