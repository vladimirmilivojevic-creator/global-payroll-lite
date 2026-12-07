import { useState } from "react";
import { Link } from "react-router";
import { ErrorNote, Loading } from "../components/Feedback";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../lib/auth";
import { flag, formatDateTime, formatMoney } from "../lib/format";
import { useInvoiceDecision, useInvoices } from "../lib/hooks";
import type { InvoiceStatus } from "../lib/types";

const FILTERS: (InvoiceStatus | undefined)[] = ["submitted", "approved", "paid", "rejected", undefined];

export function InvoicesPage() {
  const { user } = useAuth();
  const [status, setStatus] = useState<InvoiceStatus | undefined>("submitted");
  const invoices = useInvoices(status);
  const decide = useInvoiceDecision();
  const canReview = user?.role === "payroll_admin";

  return (
    <div className="page">
      <h1>Contractor invoices</h1>
      <p className="muted">
        Contractors submit one invoice per month. Only approved invoices are included in a payroll run.
      </p>
      <div className="tabs" role="tablist">
        {FILTERS.map((value) => (
          <button
            key={value ?? "all"}
            role="tab"
            aria-selected={status === value}
            className={status === value ? "tab active" : "tab"}
            onClick={() => setStatus(value)}
          >
            {value ? (value === "submitted" ? "To review" : value[0].toUpperCase() + value.slice(1)) : "All"}
          </button>
        ))}
      </div>
      <ErrorNote error={decide.error} />
      {invoices.isPending && <Loading />}
      <ErrorNote error={invoices.error} />
      {invoices.data && (
        <div className="card table-card">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Contractor</th>
                <th>Period</th>
                <th>Description</th>
                <th className="num">Amount</th>
                <th>Submitted</th>
                <th>Status</th>
                {canReview && <th />}
              </tr>
            </thead>
            <tbody>
              {invoices.data.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted">
                    Nothing here.
                  </td>
                </tr>
              )}
              {invoices.data.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.id}</td>
                  <td>
                    {invoice.countryCode && flag(invoice.countryCode)}{" "}
                    <Link to={`/workers/${invoice.workerId}`}>{invoice.workerName}</Link>
                  </td>
                  <td>{invoice.period}</td>
                  <td>{invoice.description}</td>
                  <td className="num">{formatMoney(invoice.amountMinor, invoice.currency)}</td>
                  <td className="muted small">{formatDateTime(invoice.submittedAt)}</td>
                  <td>
                    <StatusBadge status={invoice.status} />
                  </td>
                  {canReview && (
                    <td className="row-actions">
                      {invoice.status === "submitted" && (
                        <>
                          <button
                            className="btn btn-small"
                            disabled={decide.isPending}
                            onClick={() => decide.mutate({ id: invoice.id, decision: "approve" })}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-small btn-ghost"
                            disabled={decide.isPending}
                            onClick={() => decide.mutate({ id: invoice.id, decision: "reject" })}
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
