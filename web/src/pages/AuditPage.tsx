import { useState } from "react";
import { ErrorNote, Loading } from "../components/Feedback";
import { formatDateTime, ROLE_LABELS } from "../lib/format";
import { useAuditLog } from "../lib/hooks";

const ENTITIES = ["payroll_run", "invoice", "worker", "contract", "fx_rate"];

export function AuditPage() {
  const [entity, setEntity] = useState<string | undefined>();
  const audit = useAuditLog(entity);
  const events = audit.data?.pages.flatMap((page) => page.events) ?? [];

  return (
    <div className="page">
      <h1>Audit log</h1>
      <p className="muted">
        Every change is written in the same database transaction as the change itself. The table is
        append-only: a trigger rejects UPDATE and DELETE.
      </p>
      <label className="inline-label">
        Show
        <select value={entity ?? ""} onChange={(e) => setEntity(e.target.value || undefined)}>
          <option value="">All events</option>
          {ENTITIES.map((value) => (
            <option key={value} value={value}>
              {value.replace("_", " ")}
            </option>
          ))}
        </select>
      </label>
      {audit.isPending && <Loading />}
      <ErrorNote error={audit.error} />
      <div className="card table-card">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
              <th>Record</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td className="muted small">{formatDateTime(event.at)}</td>
                <td>
                  {event.actorName ?? "System"}
                  {event.actorRole && <div className="muted small">{ROLE_LABELS[event.actorRole]}</div>}
                </td>
                <td className="mono">{event.action}</td>
                <td>
                  {event.entity.replace("_", " ")} #{event.entityId}
                </td>
                <td className="mono small details">
                  {Object.keys(event.details).length > 0 ? JSON.stringify(event.details) : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {audit.hasNextPage && (
        <button
          className="btn btn-secondary"
          onClick={() => audit.fetchNextPage()}
          disabled={audit.isFetchingNextPage}
        >
          {audit.isFetchingNextPage ? "Loading…" : "Load older events"}
        </button>
      )}
    </div>
  );
}
