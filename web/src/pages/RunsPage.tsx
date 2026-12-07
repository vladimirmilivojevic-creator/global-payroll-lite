import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ErrorNote, Loading } from "../components/Feedback";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../lib/auth";
import { currentPeriod, formatMoney, formatPeriod, formatRate } from "../lib/format";
import { useCreateRun, useMeta, useRuns } from "../lib/hooks";

export function RunsPage() {
  const { user } = useAuth();
  const runs = useRuns();

  return (
    <div className="page">
      <h1>Payroll runs</h1>
      <p className="muted">
        One run pays everybody in one currency for one month. The exchange rate to EUR is locked when the run
        is created and stored with it.
      </p>
      {user?.role === "payroll_admin" && <NewRunForm />}
      {runs.isPending && <Loading />}
      <ErrorNote error={runs.error} />
      {runs.data && (
        <div className="card table-card">
          <table>
            <thead>
              <tr>
                <th>Run</th>
                <th>Period</th>
                <th>Currency</th>
                <th className="num">People</th>
                <th className="num">Total</th>
                <th className="num">Locked rate</th>
                <th className="num">EUR</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {runs.data.map((run) => (
                <tr key={run.id}>
                  <td>
                    <Link to={`/runs/${run.id}`}>#{run.id}</Link>
                  </td>
                  <td>{formatPeriod(run.period)}</td>
                  <td>{run.currency}</td>
                  <td className="num">{run.lineCount}</td>
                  <td className="num">{formatMoney(run.totalMinor, run.currency)}</td>
                  <td className="num">{formatRate(run.fxRate)}</td>
                  <td className="num">{formatMoney(run.totalEurMinor, "EUR")}</td>
                  <td>
                    <StatusBadge status={run.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NewRunForm() {
  const meta = useMeta();
  const create = useCreateRun();
  const navigate = useNavigate();
  const [period, setPeriod] = useState(currentPeriod());
  const [currency, setCurrency] = useState("EUR");

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({ period, currency }, { onSuccess: (detail) => navigate(`/runs/${detail.run.id}`) });
  };

  return (
    <form className="card inline-form" onSubmit={onSubmit} aria-label="New payroll run">
      <label>
        Month
        <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} required />
      </label>
      <label>
        Currency
        <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {meta.data?.currencies.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <button className="btn" type="submit" disabled={create.isPending}>
        {create.isPending ? "Calculating…" : "Create run"}
      </button>
      <ErrorNote error={create.error} />
    </form>
  );
}
