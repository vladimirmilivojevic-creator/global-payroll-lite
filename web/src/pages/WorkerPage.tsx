import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ErrorNote, Loading } from "../components/Feedback";
import { IssueList } from "../components/IssueList";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../lib/auth";
import { flag, formatDate, formatMoney, humanize, rateLabel } from "../lib/format";
import { useChangeNotice, useMarkDocument, useMeta, useTerminateContract, useWorker } from "../lib/hooks";
import type { WorkerDetail } from "../lib/types";

export function WorkerPage() {
  const id = Number(useParams().id);
  const worker = useWorker(id);
  const meta = useMeta();
  const { user } = useAuth();
  const isAdmin = user?.role === "payroll_admin";

  if (worker.isPending) return <Loading />;
  if (worker.isError) return <ErrorNote error={worker.error} />;
  const { worker: w, contracts, requiredDocuments, invoices } = worker.data;
  const country = meta.data?.countries.find((c) => c.code === w.countryCode);

  return (
    <div className="page">
      <Link to="/workers" className="back">
        ← Workers
      </Link>
      <div className="page-head">
        <div>
          <h1>{w.fullName}</h1>
          <p className="muted">
            {w.jobTitle} · {humanize(w.workerType)} in {flag(w.countryCode)} {country?.name ?? w.countryCode}{" "}
            · {w.email}
          </p>
        </div>
        <StatusBadge status={w.contractStatus} />
      </div>

      <section className="card">
        <h2>Country rule checks</h2>
        <IssueList issues={w.issues} linkWorkers={false} />
      </section>

      <div className="grid-2">
        <section className="card">
          <h2>Contract</h2>
          {contracts.map((c) => (
            <dl key={c.id} className="facts">
              <dt>Type</dt>
              <dd>{humanize(c.contractType)}</dd>
              <dt>Rate</dt>
              <dd>{rateLabel(c.contractType, c.rateMinor, c.currency)}</dd>
              <dt>Start</dt>
              <dd>{formatDate(c.startDate)}</dd>
              <dt>End</dt>
              <dd>{c.endDate ? formatDate(c.endDate) : "Open-ended"}</dd>
              <dt>Notice period</dt>
              <dd>
                {c.noticePeriodDays} days
                {country && w.workerType === "employee" && (
                  <span className="muted small">
                    {" "}
                    (minimum in {country.name}: {country.minNoticeDays})
                  </span>
                )}
              </dd>
            </dl>
          ))}
          {isAdmin && <ContractActions detail={worker.data} />}
        </section>

        <section className="card">
          <h2>Required documents</h2>
          <DocumentChecklist
            workerId={w.id}
            required={requiredDocuments}
            received={w.documents}
            labels={meta.data?.documentLabels ?? {}}
            canEdit={isAdmin}
          />
        </section>
      </div>

      {invoices.length > 0 && (
        <section className="card table-card">
          <h2>Invoices</h2>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Period</th>
                <th>Description</th>
                <th className="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.id}</td>
                  <td>{invoice.period}</td>
                  <td>{invoice.description}</td>
                  <td className="num">{formatMoney(invoice.amountMinor, invoice.currency)}</td>
                  <td>
                    <StatusBadge status={invoice.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function DocumentChecklist(props: {
  workerId: number;
  required: string[];
  received: string[];
  labels: Record<string, string>;
  canEdit: boolean;
}) {
  const mark = useMarkDocument(props.workerId);
  return (
    <>
      <ul className="checklist">
        {props.required.map((kind) => {
          const done = props.received.includes(kind);
          return (
            <li key={kind} className={done ? "done" : "missing"}>
              <span>
                {done ? "✓" : "✗"} {props.labels[kind] ?? kind}
              </span>
              {!done && props.canEdit && (
                <button className="btn btn-link" onClick={() => mark.mutate(kind)} disabled={mark.isPending}>
                  Mark as received
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorNote error={mark.error} />
    </>
  );
}

function ContractActions({ detail }: { detail: WorkerDetail }) {
  const { worker, termination } = detail;
  const changeNotice = useChangeNotice();
  const terminate = useTerminateContract();
  const [notice, setNotice] = useState(worker.noticePeriodDays);
  const [endDate, setEndDate] = useState(termination.earliestEndDate);

  const onNotice = (event: FormEvent) => {
    event.preventDefault();
    changeNotice.mutate({ contractId: worker.contractId, noticePeriodDays: notice });
  };
  const onTerminate = (event: FormEvent) => {
    event.preventDefault();
    terminate.mutate({ contractId: worker.contractId, endDate });
  };

  return (
    <div className="contract-actions">
      <form onSubmit={onNotice} className="inline-form" aria-label="Change notice period">
        <label>
          Notice period (days)
          <input type="number" min={0} value={notice} onChange={(e) => setNotice(Number(e.target.value))} />
        </label>
        <button className="btn btn-secondary" type="submit" disabled={changeNotice.isPending}>
          Save notice
        </button>
      </form>
      <ErrorNote error={changeNotice.error} />

      {worker.endDate === null && (
        <>
          <form onSubmit={onTerminate} className="inline-form" aria-label="End contract">
            <label>
              End date
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
            <button className="btn btn-danger" type="submit" disabled={terminate.isPending}>
              End contract
            </button>
          </form>
          <p className="muted small">
            Required notice: {termination.requiredNoticeDays} days, so the earliest end date is{" "}
            {formatDate(termination.earliestEndDate)}.
          </p>
          <ErrorNote error={terminate.error} />
        </>
      )}
    </div>
  );
}
