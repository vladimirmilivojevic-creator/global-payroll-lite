import type { Queryable } from "./db.js";

export type AuditEntity = "payroll_run" | "invoice" | "worker" | "contract" | "fx_rate" | "demo";

/**
 * Writes one audit event. Always called with the same transaction as the change itself,
 * so a change without its audit event (or the other way round) can never be committed.
 */
export async function audit(
  tx: Queryable,
  actorId: number | null,
  action: string,
  entity: AuditEntity,
  entityId: number,
  details: Record<string, unknown> = {},
): Promise<void> {
  await tx.query(
    "INSERT INTO audit_events (actor_id, action, entity, entity_id, details) VALUES ($1, $2, $3, $4, $5)",
    [actorId, action, entity, entityId, JSON.stringify(details)],
  );
}
