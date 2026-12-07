import { Router } from "express";
import { audit } from "../audit.js";
import { currentUser, requireRole } from "../auth.js";
import type { Config } from "../config.js";
import { today } from "../domain/calendar.js";
import {
  BASE_CURRENCY,
  BASE_DOCUMENTS,
  COUNTRIES,
  CURRENCIES,
  DOCUMENT_LABELS,
} from "../domain/countries.js";
import type { Db } from "../db.js";
import { HttpError } from "../errors.js";
import { auditQuery, fxRateBody, fxRateParams } from "../schemas.js";
import { resetDemoData } from "../seed.js";

const staff = requireRole("payroll_admin", "finance_approver");
const admin = requireRole("payroll_admin");

/** Public reference data the UI needs before login: countries, currencies, document names. */
export function metaRouter(config: Config): Router {
  const router = Router();
  router.get("/meta", (_req, res) => {
    res.json({
      company: { name: "Alpine Robotics GmbH", city: "Innsbruck", baseCurrency: BASE_CURRENCY },
      countries: Object.values(COUNTRIES),
      currencies: CURRENCIES,
      baseDocuments: BASE_DOCUMENTS,
      documentLabels: DOCUMENT_LABELS,
      demoMode: config.DEMO_MODE,
    });
  });
  return router;
}

/** Exchange rates, dashboard numbers, audit log and the demo reset (login required). */
export function adminRouter(db: Db, config: Config): Router {
  const router = Router();

  router.get("/fx-rates", staff, async (_req, res) => {
    const rates = await db.query(
      `SELECT f.currency, f.per_eur AS "perEur", f.as_of AS "asOf", u.full_name AS "updatedByName"
       FROM fx_rates f LEFT JOIN users u ON u.id = f.updated_by ORDER BY f.currency`,
    );
    res.json({ rates });
  });

  /** Changing a rate affects new runs only; existing runs keep the rate stored with them. */
  router.put("/fx-rates/:currency", admin, async (req, res) => {
    const { currency } = fxRateParams.parse(req.params);
    const { perEur } = fxRateBody.parse(req.body);
    if (currency === BASE_CURRENCY)
      throw new HttpError(422, "EUR is the base currency, its rate is always 1");
    const actor = currentUser(res).id;
    await db.transaction(async (tx) => {
      const [old] = await tx.query<{ perEur: string }>(
        `SELECT per_eur AS "perEur" FROM fx_rates WHERE currency = $1 FOR UPDATE`,
        [currency],
      );
      await tx.query(
        `INSERT INTO fx_rates (currency, per_eur, as_of, updated_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (currency) DO UPDATE SET per_eur = EXCLUDED.per_eur, as_of = EXCLUDED.as_of,
           updated_by = EXCLUDED.updated_by`,
        [currency, perEur, today(), actor],
      );
      await audit(tx, actor, "fx_rate.updated", "fx_rate", CURRENCIES.indexOf(currency) + 1, {
        currency,
        from: old?.perEur ?? null,
        to: perEur,
      });
    });
    res.status(204).end();
  });

  router.get("/dashboard", staff, async (_req, res) => {
    const [counts] = await db.query(
      `SELECT (SELECT count(*) FROM workers)::int AS "workers",
              (SELECT count(DISTINCT country_code) FROM workers)::int AS "countries",
              (SELECT count(*) FROM invoices WHERE status = 'submitted')::int AS "pendingInvoices",
              (SELECT count(*) FROM payroll_runs WHERE status = 'pending_approval')::int AS "runsAwaitingApproval",
              (SELECT count(*) FROM payroll_runs WHERE status = 'approved')::int AS "runsReadyToPay"`,
    );
    const headcount = await db.query(
      `SELECT country_code AS "countryCode", worker_type AS "workerType", count(*)::int AS count
       FROM workers GROUP BY country_code, worker_type ORDER BY country_code, worker_type`,
    );
    // Paid cost per month in EUR, with a running total from a window function.
    const monthlyCost = await db.query(
      `SELECT r.period,
              sum(l.amount_eur_minor)::bigint AS "totalEurMinor",
              (sum(sum(l.amount_eur_minor)) OVER (ORDER BY r.period))::bigint AS "cumulativeEurMinor"
       FROM payroll_runs r JOIN payroll_lines l ON l.run_id = r.id
       WHERE r.status = 'paid'
       GROUP BY r.period ORDER BY r.period`,
    );
    const lastPaidByCurrency = await db.query(
      `SELECT r.period, r.currency, r.fx_rate AS "fxRate",
              sum(l.amount_minor)::bigint AS "totalMinor", sum(l.amount_eur_minor)::bigint AS "totalEurMinor"
       FROM payroll_runs r JOIN payroll_lines l ON l.run_id = r.id
       WHERE r.status = 'paid' AND r.period = (SELECT max(period) FROM payroll_runs WHERE status = 'paid')
       GROUP BY r.id ORDER BY "totalEurMinor" DESC`,
    );
    res.json({ counts, headcount, monthlyCost, lastPaidByCurrency });
  });

  router.get("/audit", staff, async (req, res) => {
    const q = auditQuery.parse(req.query);
    const events = await db.query<{ id: number }>(
      `SELECT a.id, a.at, a.action, a.entity, a.entity_id AS "entityId", a.details,
              u.full_name AS "actorName", u.role AS "actorRole"
       FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
       WHERE ($1::text IS NULL OR a.entity = $1)
         AND ($2::int IS NULL OR a.entity_id = $2)
         AND ($3::bigint IS NULL OR a.id < $3)
       ORDER BY a.id DESC
       LIMIT $4`,
      [q.entity ?? null, q.entityId ?? null, q.before ?? null, q.limit],
    );
    const nextCursor = events.length === q.limit ? events[events.length - 1].id : null;
    res.json({ events, nextCursor });
  });

  router.post("/demo/reset", admin, async (_req, res) => {
    if (!config.DEMO_MODE) throw new HttpError(404, "Not found");
    await resetDemoData(db, config.BCRYPT_ROUNDS);
    res.status(204).end();
  });

  return router;
}
