import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { ApiStatus, ErrorNote } from "../components/Feedback";
import { useAuth } from "../lib/auth";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, homePath } from "../lib/demo";

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (user) return <Navigate to={homePath(user)} replace />;

  const signIn = async (loginEmail: string, loginPassword: string) => {
    setBusy(loginEmail);
    setError(null);
    try {
      const signedIn = await login(loginEmail, loginPassword);
      navigate(homePath(signedIn));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void signIn(email, password);
  };

  return (
    <div className="login-page">
      <section className="login-hero">
        <span className="brand-mark large">GP</span>
        <h1>Global Payroll Lite</h1>
        <p>
          Pay employees and contractors in six countries and six currencies. Country rule checks, an approval
          step before every payout and a full audit log.
        </p>
        <ul className="hero-points">
          <li>Exchange rate locked and stored with each payroll run</li>
          <li>Notice periods and required documents checked per country</li>
          <li>Four-eyes approval and idempotent payouts</li>
        </ul>
        <ApiStatus />
      </section>

      <section className="login-card" aria-label="Log in">
        <h2>Try the demo</h2>
        <p className="muted">One click logs you in. Every demo password is {DEMO_PASSWORD}.</p>
        <div className="demo-accounts">
          {DEMO_ACCOUNTS.map((account) => (
            <button
              key={account.email}
              className="demo-account"
              onClick={() => void signIn(account.email, DEMO_PASSWORD)}
              disabled={busy !== null}
            >
              <span className="demo-role">Log in as {account.label}</span>
              <span className="demo-name">{busy === account.email ? "Logging in…" : account.name}</span>
              <span className="demo-sees">{account.sees}</span>
            </button>
          ))}
        </div>

        <form onSubmit={onSubmit} className="stack">
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <button className="btn" type="submit" disabled={busy !== null}>
            Log in
          </button>
        </form>
        <ErrorNote error={error} />
      </section>
    </div>
  );
}
