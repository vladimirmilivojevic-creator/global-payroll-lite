import { useState } from "react";
import { Link } from "react-router";
import { ErrorNote, Loading } from "../components/Feedback";
import { useAuth } from "../lib/auth";
import { flag, formatDate, formatMoney, formatPeriod, formatRate } from "../lib/format";
import { useDashboard, useFxRates, useMeta, useUpdateFxRate } from "../lib/hooks";
import type { FxRate } from "../lib/types";

export function DashboardPage() {
  const dashboard = useDashboard();
  const meta = useMeta();
  if (dashboard.isPending) return <Loading />;
  if (dashboard.isError) return <ErrorNote error={dashboard.error} />;
  const { counts, monthlyCost, lastPaidByCurrency, headcount } = dashboard.data;
  const maxMonth = Math.max(...monthlyCost.map((m) => m.totalEurMinor), 1);
  const countryName = (code: string) => meta.data?.countries.find((c) => c.code === code)?.name ?? code;

  return (
    <div className="page">
      <h1>Dashboard</h1>

      <div className="kpis">
        <Kpi label="Workers" value={counts.workers} hint={`in ${counts.countries} countries`} />
        <Kpi label="Invoices to review" value={counts.pendingInvoices} to="/invoices" />
        <Kpi label="Runs awaiting approval" value={counts.runsAwaitingApproval} to="/runs" />
        <Kpi label="Runs ready to pay" value={counts.runsReadyToPay} to="/runs" />
      </div>

      <div className="callout">
        <strong>Try the main flow:</strong> approve Ana's invoice in <Link to="/invoices">Invoices</Link>,
        create this month's EUR run in <Link to="/runs">Payroll runs</Link> and submit it. Then log in as the
        finance approver to approve it, and back as admin to pay it out. The PLN and RSD runs are blocked by
        country rules until you fix the worker.
      </div>

      <div className="grid-2">
        <section className="card">
          <h2>Paid payroll cost per month (EUR)</h2>
          <div className="bars" role="list">
            {monthlyCost.map((month) => (
              <div className="bar-row" role="listitem" key={month.period}>
                <span className="bar-label">{formatPeriod(month.period)}</span>
                <span className="bar-track">
                  <span
                    className="bar-fill"
                    style={{ width: `${(month.totalEurMinor / maxMonth) * 100}%` }}
                  />
                </span>
                <span className="bar-value">{formatMoney(month.totalEurMinor, "EUR")}</span>
              </div>
            ))}
          </div>
          {monthlyCost.length > 0 && (
            <p className="muted small">
              Running total: {formatMoney(monthlyCost[monthlyCost.length - 1].cumulativeEurMinor, "EUR")}{" "}
              (window function in SQL)
            </p>
          )}
        </section>

        <section className="card">
          <h2>
            Last paid month by currency
            {lastPaidByCurrency[0] && <small> · {formatPeriod(lastPaidByCurrency[0].period)}</small>}
          </h2>
          <table>
            <thead>
              <tr>
                <th>Currency</th>
                <th className="num">Paid</th>
                <th className="num">Rate</th>
                <th className="num">EUR</th>
              </tr>
            </thead>
            <tbody>
              {lastPaidByCurrency.map((row) => (
                <tr key={row.currency}>
                  <td>{row.currency}</td>
                  <td className="num">{formatMoney(row.totalMinor, row.currency)}</td>
                  <td className="num">{formatRate(row.fxRate)}</td>
                  <td className="num">{formatMoney(row.totalEurMinor, "EUR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Team by country</h2>
          <ul className="headcount">
            {Object.entries(Object.groupBy(headcount, (row) => row.countryCode)).map(([code, rows]) => (
              <li key={code}>
                <span>
                  {flag(code)} {countryName(code)}
                </span>
                <span className="muted">
                  {rows?.map((r) => `${r.count} ${r.workerType}${r.count > 1 ? "s" : ""}`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <FxRatesCard />
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, to }: { label: string; value: number; hint?: string; to?: string }) {
  const body = (
    <>
      <span className="kpi-value">{value}</span>
      <span className="kpi-label">{label}</span>
      {hint && <span className="muted small">{hint}</span>}
    </>
  );
  return to ? (
    <Link className="kpi" to={to}>
      {body}
    </Link>
  ) : (
    <div className="kpi">{body}</div>
  );
}

function FxRatesCard() {
  const { user } = useAuth();
  const rates = useFxRates();
  return (
    <section className="card">
      <h2>Reference exchange rates</h2>
      <p className="muted small">
        Demo snapshot, 1 EUR = rate. A new run copies today's rate; changing it here never changes an existing
        run.
      </p>
      {rates.isPending && <Loading />}
      <ErrorNote error={rates.error} />
      <table>
        <tbody>
          {rates.data?.map((rate) => (
            <FxRateRow
              key={rate.currency}
              rate={rate}
              editable={user?.role === "payroll_admin" && rate.currency !== "EUR"}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FxRateRow({ rate, editable }: { rate: FxRate; editable: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const update = useUpdateFxRate();
  const save = () =>
    update.mutate(
      { currency: rate.currency, perEur: draft ?? rate.perEur },
      { onSuccess: () => setDraft(null) },
    );
  return (
    <tr>
      <td>{rate.currency}</td>
      <td className="num">
        {draft === null ? (
          formatRate(rate.perEur)
        ) : (
          <input
            aria-label={`${rate.currency} rate`}
            className="input-small"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        )}
      </td>
      <td className="muted small">{formatDate(rate.asOf)}</td>
      <td className="num">
        {editable &&
          (draft === null ? (
            <button className="btn btn-link" onClick={() => setDraft(rate.perEur)}>
              Edit
            </button>
          ) : (
            <button className="btn btn-link" onClick={save} disabled={update.isPending}>
              Save
            </button>
          ))}
        {update.error && <ErrorNote error={update.error} />}
      </td>
    </tr>
  );
}
