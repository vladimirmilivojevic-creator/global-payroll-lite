import { Router, type RequestHandler } from "express";
import { currentUser, requireRole } from "../auth.js";
import type { Db, Queryable } from "../db.js";
import { createRunBody, idempotencyKeySchema, idParams, rejectRunBody } from "../schemas.js";
import {
  approveRun,
  createRun,
  getRunDetail,
  listRuns,
  payOutRun,
  recalculateRun,
  rejectRun,
  submitRun,
} from "../services/payroll.js";

const staff = requireRole("payroll_admin", "finance_approver");
const admin = requireRole("payroll_admin");
const approver = requireRole("finance_approver");

type RunAction = (tx: Queryable, actorId: number, runId: number) => Promise<unknown>;

/** Each change is one transaction: the service updates the run and writes its audit event inside it. */
export function runsRouter(db: Db): Router {
  const router = Router();

  router.get("/runs", staff, async (_req, res) => {
    res.json({ runs: await listRuns(db) });
  });

  router.post("/runs", admin, async (req, res) => {
    const { period, currency } = createRunBody.parse(req.body);
    const id = await db.transaction((tx) => createRun(tx, currentUser(res).id, period, currency));
    res.status(201).json(await getRunDetail(db, id));
  });

  router.get("/runs/:id", staff, async (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json(await getRunDetail(db, id));
  });

  const addAction = (path: string, guard: RequestHandler, action: RunAction) => {
    router.post(`/runs/:id/${path}`, guard, async (req, res) => {
      const { id } = idParams.parse(req.params);
      await db.transaction((tx) => action(tx, currentUser(res).id, id));
      res.json(await getRunDetail(db, id));
    });
  };

  addAction("recalculate", admin, recalculateRun);
  addAction("submit", admin, submitRun);
  addAction("approve", approver, approveRun);

  router.post("/runs/:id/reject", approver, async (req, res) => {
    const { id } = idParams.parse(req.params);
    const { reason } = rejectRunBody.parse(req.body);
    await db.transaction((tx) => rejectRun(tx, currentUser(res).id, id, reason));
    res.json(await getRunDetail(db, id));
  });

  /** Requires an Idempotency-Key header, so a double click or a network retry never pays twice. */
  router.post("/runs/:id/payout", admin, async (req, res) => {
    const { id } = idParams.parse(req.params);
    const key = idempotencyKeySchema.parse(req.get("Idempotency-Key"));
    const { replayed } = await db.transaction((tx) => payOutRun(tx, currentUser(res).id, id, key));
    res.setHeader("Idempotent-Replayed", String(replayed));
    res.json(await getRunDetail(db, id));
  });

  return router;
}
