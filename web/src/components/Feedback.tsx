import { ApiError } from "../lib/api";
import { useHealth } from "../lib/hooks";

/** Shows an API error, including the per-field Zod issues or rule errors when there are any. */
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : "Something went wrong";
  const details =
    error instanceof ApiError
      ? [
          ...(error.body.errors ?? []).slice(1),
          ...(error.body.issues ?? []).map((i) =>
            i.workerName ? `${i.workerName}: ${i.message}` : i.message,
          ),
        ]
      : [];
  return (
    <div className="error-note" role="alert">
      <strong>{message}</strong>
      {details.length > 0 && (
        <ul>
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <p className="muted loading">{what}…</p>;
}

/** Free hosting sleeps when idle; this tells the visitor whether the API is up yet. */
export function ApiStatus() {
  const health = useHealth();
  const state = health.isSuccess ? "online" : health.isError ? "offline" : "waking";
  const label = { online: "API online", offline: "API offline", waking: "Waking up the API…" }[state];
  return (
    <span className={`api-status api-${state}`} role="status">
      <span className="dot" /> {label}
    </span>
  );
}
