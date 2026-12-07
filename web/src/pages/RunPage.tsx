import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ErrorNote, Loading } from "../components/Feedback";
import { IssueList } from "../components/IssueList";
import { RunStepper, StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../lib/auth";
import {
  flag,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPeriod,
  formatRate,
  humanize,
} from "../lib/format";
import { useAuditLog, useRun, useRunAction, type RunAction } from "../lib/hooks";
import type { RunDetail, User } from "../lib/types";

export function RunPage() {
  const id = Number(useParams().id);
  const detail = useRun(id);
  const { user } = useAuth();

  if (detail.isPending) return <Loading />;
  if (detail.isError) return <ErrorNote error={detail.error} />;
  const { run, lines, issues } = detail.data;

  return (
    <div className="page">
      <Link to="/runs" className="back">
        ← Payroll runs
      </Link>
      <div className="page-head">
        <h1>
          {run.currency} payroll · {formatPeriod(run.period)}
        </h1>
        <StatusBadge status={run.status} />
      </div>
      <RunStepper status={run.status} />

      <div className="kpis">
        <div className="kpi">
          <span className="kpi-value">{formatMoney(run.totalMinor, run.currency)}</span>
          <span className="kpi-label">Total to pay ({run.lineCount} people)</span>
        </div>
        <div className="kpi">
          <span className="kpi-value">{formatMoney(run.totalEurMinor, "EUR")}</span>
          <span className="kpi-label">EUR equivalent</span>
        </div>
        <div className="kpi">
          <span className="kpi-value">
            1 EUR = {formatRate(run.fxRate)} {run.currency}
          </span>
          <span className="kpi-label">Rate locked for this run · as of {formatDate(run.fxRateAsOf)}</span>
        </div>
      </div>

      {user && <RunActions detail={detail.data} user={user} />}

      {(run.status === "draft" || run.status === "pending_approval") && (
        <section className="card">
          <h2>Country rule checks</h2>
          <IssueList issues={issues} />
        </section>
      )}

      <section className="card table-card">
        <h2>Lines</h2>
        <table>
          <thead>
            <tr>
              <th>Worker</th>
              <th>Type</th>
              <th>Description</th>
              <th className="num">Amount</th>
              <th className="num">EUR</th>
              <th>Payout</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <td>
                  {flag(line.countryCode)} <Link to={`/workers/${line.workerId}`}>{line.workerName}</Link>
                </td>
                <td>{humanize(line.contractType)}</td>
                <td>{line.description}</td>
                <td className="num">{formatMoney(line.amountMinor, run.currency)}</td>
                <td className="num">{formatMoney(line.amountEurMinor, "EUR")}</td>
                <td className="mono small">{line.payoutReference ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <RunHistory runId={run.id} />
    </div>
  );
}

/** The buttons a user sees depend on their role and the run's status. */
function RunActions({ detail, user }: { detail: RunDetail; user: User }) {
  const { run, issues } = detail;
  const action = useRunAction(run.id);
  const [reason, setReason] = useState("");
  // One key per payout attempt: a double click or retry reuses it, so the API pays only once.
  const [payoutKey] = useState(() => crypto.randomUUID());
  const blocking = issues.some((issue) => issue.severity === "blocking");
  const perform = (name: RunAction, extra: { reason?: string; idempotencyKey?: string } = {}) =>
    action.mutate({ action: name, ...extra });

  const isAdmin = user.role === "payroll_admin";
  const isApprover = user.role === "finance_approver";
  let content: ReactNode;

  if (run.status === "draft" && isAdmin) {
    content = (
      <>
        <button className="btn" onClick={() => perform("submit")} disabled={action.isPending || blocking}>
          Submit for approval
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => perform("recalculate")}
          disabled={action.isPending}
        >
          Recalculate
        </button>
        {blocking && <span className="muted">Fix the blocking issues below first.</span>}
      </>
    );
  } else if (run.status === "pending_approval" && isApprover) {
    content = (
      <>
        <button className="btn" onClick={() => perform("approve")} disabled={action.isPending}>
          Approve run
        </button>
        <input
          aria-label="Reason for sending back"
          placeholder="Reason for sending back"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <button
          className="btn btn-ghost"
          onClick={() => perform("reject", { reason })}
          disabled={action.isPending || reason.trim().length < 3}
        >
          Send back
        </button>
      </>
    );
  } else if (run.status === "approved" && isAdmin) {
    content = (
      <button
        className="btn btn-success"
        onClick={() => perform("payout", { idempotencyKey: payoutKey })}
        disabled={action.isPending}
      >
        {action.isPending ? "Paying out…" : `Pay out ${formatMoney(run.totalMinor, run.currency)}`}
      </button>
    );
  } else {
    content = <span className="muted">{waitingFor(run.status, user)}</span>;
  }

  return (
    <section className="card actions-card">
      <div className="actions">{content}</div>
      <p className="muted small">
        Created by {run.createdByName}
        {run.submittedByName && ` · submitted by ${run.submittedByName}`}
        {run.approvedByName && ` · approved by ${run.approvedByName}`}
        {run.paidAt && ` · paid ${formatDateTime(run.paidAt)}`}
      </p>
      <ErrorNote error={action.error} />
    </section>
  );
}

function waitingFor(status: string, user: User): string {
  if (status === "paid") return "This run is paid. Payout references are listed per line.";
  if (status === "pending_approval") return "Waiting for a finance approver (four-eyes rule).";
  if (status === "approved") return "Approved. The payroll admin can now pay it out.";
  return user.role === "finance_approver" ? "The payroll admin is still preparing this run." : "";
}

function RunHistory({ runId }: { runId: number }) {
  const audit = useAuditLog("payroll_run", runId);
  const events = audit.data?.pages.flatMap((page) => page.events) ?? [];
  return (
    <section className="card">
      <h2>History</h2>
      <ol className="timeline">
        {events.map((event) => (
          <li key={event.id}>
            <span className="timeline-action">{humanize(event.action.replace("run.", ""))}</span>
            <span>{event.actorName ?? "System"}</span>
            <span className="muted small">{formatDateTime(event.at)}</span>
            {typeof event.details.reason === "string" && (
              <span className="muted">“{event.details.reason}”</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
