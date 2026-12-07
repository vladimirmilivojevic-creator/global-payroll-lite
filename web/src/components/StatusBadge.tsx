import { humanize } from "../lib/format";

const TONES: Record<string, string> = {
  draft: "neutral",
  pending_approval: "warning",
  submitted: "warning",
  ending: "warning",
  approved: "info",
  paid: "success",
  active: "success",
  rejected: "danger",
  ended: "neutral",
};

/** A coloured pill for run, invoice and contract statuses. */
export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${TONES[status] ?? "neutral"}`}>{humanize(status)}</span>;
}

const RUN_STEPS = ["draft", "pending_approval", "approved", "paid"] as const;

/** Draft -> Pending approval -> Approved -> Paid, with the current step highlighted. */
export function RunStepper({ status }: { status: string }) {
  const current = RUN_STEPS.indexOf(status as (typeof RUN_STEPS)[number]);
  return (
    <ol className="stepper" aria-label="Run progress">
      {RUN_STEPS.map((step, index) => (
        <li
          key={step}
          className={index < current ? "done" : index === current ? "current" : ""}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="step-dot">{index < current ? "✓" : index + 1}</span>
          {humanize(step)}
        </li>
      ))}
    </ol>
  );
}
