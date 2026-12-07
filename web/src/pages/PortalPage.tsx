import { useState, type FormEvent } from "react";
import { ErrorNote, Loading } from "../components/Feedback";
import { StatusBadge } from "../components/StatusBadge";
import {
  currentPeriod,
  flag,
  formatDate,
  formatMoney,
  formatPeriod,
  humanize,
  rateLabel,
} from "../lib/format";
import { useInvoices, usePortal, useSubmitInvoice } from "../lib/hooks";
import type { Portal } from "../lib/types";

/** What a contractor sees: their contract, a form to invoice the month, invoices and payouts. */
export function PortalPage() {
  const portal = usePortal();
  const invoices = useInvoices();

  if (portal.isPending) return <Loading />;
  if (portal.isError) return <ErrorNote error={portal.error} />;
  const contract = portal.data.contracts[0];

  return (
    <div className="page">
      <h1>Hi {contract?.workerName.split(" ")[0] ?? "there"}</h1>
      {contract && (
        <section className="card">
          <h2>Your contract</h2>
          <dl className="facts">
            <dt>Role</dt>
            <dd>
              {contract.jobTitle} · {flag(contract.countryCode)} {contract.countryCode}
            </dd>
            <dt>Type</dt>
            <dd>{humanize(contract.contractType)}</dd>
            <dt>Rate</dt>
            <dd>{rateLabel(contract.contractType, contract.rateMinor, contract.currency)}</dd>
            <dt>Since</dt>
            <dd>{formatDate(contract.startDate)}</dd>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={contract.status} />
            </dd>
          </dl>
        </section>
      )}

      {contract && contract.status !== "ended" && <InvoiceForm contract={contract} />}

      <div className="grid-2">
        <section className="card table-card">
          <h2>Your invoices</h2>
          <table>
            <tbody>
              {invoices.data?.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{formatPeriod(invoice.period)}</td>
                  <td className="num">{formatMoney(invoice.amountMinor, invoice.currency)}</td>
                  <td>
                    <StatusBadge status={invoice.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card table-card">
          <h2>Payouts</h2>
          <table>
            <tbody>
              {portal.data.payouts.map((payout) => (
                <tr key={payout.id}>
                  <td>{formatPeriod(payout.period)}</td>
                  <td className="num">{formatMoney(payout.amountMinor, payout.currency)}</td>
                  <td className="mono small">{payout.reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

function InvoiceForm({ contract }: { contract: Portal["contracts"][number] }) {
  const submit = useSubmitInvoice();
  const [period, setPeriod] = useState(currentPeriod());
  const [description, setDescription] = useState("");
  const [hours, setHours] = useState("");
  const hourly = contract.contractType === "pay_as_you_go";

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit.mutate(
      { contractId: contract.id, period, description, hours: hourly ? Number(hours) : undefined },
      {
        onSuccess: () => {
          setDescription("");
          setHours("");
        },
      },
    );
  };

  return (
    <form className="card inline-form" onSubmit={onSubmit} aria-label="Submit invoice">
      <label>
        Month
        <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} required />
      </label>
      <label className="grow">
        What did you work on?
        <input value={description} onChange={(e) => setDescription(e.target.value)} required minLength={3} />
      </label>
      {hourly && (
        <label>
          Hours
          <input
            type="number"
            step="0.25"
            min="0.25"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            required
          />
        </label>
      )}
      <button className="btn" type="submit" disabled={submit.isPending}>
        Submit invoice
      </button>
      {submit.data && (
        <span className="ok">
          Invoice #{submit.data.id} sent: {formatMoney(submit.data.amountMinor, submit.data.currency)}
        </span>
      )}
      <ErrorNote error={submit.error} />
    </form>
  );
}
