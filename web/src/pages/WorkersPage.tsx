import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ErrorNote, Loading } from "../components/Feedback";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../lib/auth";
import { flag, humanize, rateLabel } from "../lib/format";
import { useCreateWorker, useMeta, useWorkers, type NewWorker } from "../lib/hooks";

export function WorkersPage() {
  const { user } = useAuth();
  const workers = useWorkers();
  const [filter, setFilter] = useState<"all" | "employee" | "contractor">("all");
  const [adding, setAdding] = useState(false);

  if (workers.isPending) return <Loading />;
  if (workers.isError) return <ErrorNote error={workers.error} />;
  const shown = workers.data.filter((w) => filter === "all" || w.workerType === filter);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Workers</h1>
        {user?.role === "payroll_admin" && (
          <button className="btn" onClick={() => setAdding((v) => !v)}>
            {adding ? "Close" : "Add worker"}
          </button>
        )}
      </div>
      {adding && <AddWorkerForm onDone={() => setAdding(false)} />}

      <div className="tabs" role="tablist">
        {(["all", "employee", "contractor"] as const).map((value) => (
          <button
            key={value}
            role="tab"
            aria-selected={filter === value}
            className={filter === value ? "tab active" : "tab"}
            onClick={() => setFilter(value)}
          >
            {value === "all" ? "All" : `${humanize(value)}s`}
          </button>
        ))}
      </div>

      <div className="card table-card">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Country</th>
              <th>Type</th>
              <th>Contract</th>
              <th>Status</th>
              <th>Payroll ready</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id}>
                <td>
                  <Link to={`/workers/${w.id}`}>{w.fullName}</Link>
                  <div className="muted small">{w.jobTitle}</div>
                </td>
                <td>
                  {flag(w.countryCode)} {w.countryCode}
                </td>
                <td>{humanize(w.workerType)}</td>
                <td>
                  {humanize(w.contractType)}
                  <div className="muted small">{rateLabel(w.contractType, w.rateMinor, w.currency)}</div>
                </td>
                <td>
                  <StatusBadge status={w.contractStatus} />
                </td>
                <td>
                  {w.issues.length === 0 ? (
                    <span className="ok">✓ Ready</span>
                  ) : (
                    <span className="bad" title={w.issues.map((i) => i.message).join("\n")}>
                      {w.issues.length} issue{w.issues.length > 1 ? "s" : ""}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AddWorkerForm({ onDone }: { onDone: () => void }) {
  const meta = useMeta();
  const create = useCreateWorker();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    countryCode: "AT",
    workerType: "employee" as NewWorker["workerType"],
    jobTitle: "",
    contractType: "employment",
    currency: "EUR",
    rate: "",
    startDate: new Date().toISOString().slice(0, 10),
    noticePeriodDays: 42,
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const country = meta.data?.countries.find((c) => c.code === form.countryCode);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const { contractType, currency, rate, startDate, noticePeriodDays, ...worker } = form;
    create.mutate(
      { ...worker, contract: { contractType, currency, rate, startDate, noticePeriodDays } },
      {
        onSuccess: (res) => {
          onDone();
          navigate(`/workers/${res.id}`);
        },
      },
    );
  };

  return (
    <form className="card form-grid" onSubmit={onSubmit} aria-label="Add worker">
      <label>
        Full name
        <input value={form.fullName} onChange={(e) => set({ fullName: e.target.value })} required />
      </label>
      <label>
        Email
        <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} required />
      </label>
      <label>
        Job title
        <input value={form.jobTitle} onChange={(e) => set({ jobTitle: e.target.value })} required />
      </label>
      <label>
        Country
        <select value={form.countryCode} onChange={(e) => set({ countryCode: e.target.value })}>
          {meta.data?.countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Type
        <select
          value={form.workerType}
          onChange={(e) => {
            const workerType = e.target.value as NewWorker["workerType"];
            set({ workerType, contractType: workerType === "employee" ? "employment" : "fixed_rate" });
          }}
        >
          <option value="employee">Employee</option>
          <option value="contractor">Contractor</option>
        </select>
      </label>
      <label>
        Contract
        <select value={form.contractType} onChange={(e) => set({ contractType: e.target.value })}>
          {form.workerType === "employee" ? (
            <option value="employment">Employment (monthly salary)</option>
          ) : (
            <>
              <option value="fixed_rate">Fixed rate (monthly)</option>
              <option value="pay_as_you_go">Pay as you go (hourly)</option>
            </>
          )}
        </select>
      </label>
      <label>
        Currency
        <select value={form.currency} onChange={(e) => set({ currency: e.target.value })}>
          {meta.data?.currencies.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Rate
        <input
          inputMode="decimal"
          placeholder="5100.00"
          value={form.rate}
          onChange={(e) => set({ rate: e.target.value })}
          required
        />
      </label>
      <label>
        Start date
        <input
          type="date"
          value={form.startDate}
          onChange={(e) => set({ startDate: e.target.value })}
          required
        />
      </label>
      <label>
        Notice period (days)
        <input
          type="number"
          min={0}
          value={form.noticePeriodDays}
          onChange={(e) => set({ noticePeriodDays: Number(e.target.value) })}
        />
      </label>
      {country && form.workerType === "employee" && (
        <p className="muted small form-hint">
          {country.name}: employees are paid in {country.currency} with at least {country.minNoticeDays} days
          notice.
        </p>
      )}
      <div className="form-actions">
        <button className="btn" type="submit" disabled={create.isPending}>
          {create.isPending ? "Saving…" : "Create worker"}
        </button>
      </div>
      <ErrorNote error={create.error} />
    </form>
  );
}
