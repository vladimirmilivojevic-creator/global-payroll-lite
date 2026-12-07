import { NavLink, Outlet, useNavigate } from "react-router";
import { useAuth } from "../lib/auth";
import { ROLE_LABELS } from "../lib/format";
import { useMeta, useResetDemo } from "../lib/hooks";

const STAFF_LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/workers", label: "Workers" },
  { to: "/invoices", label: "Invoices" },
  { to: "/runs", label: "Payroll runs" },
  { to: "/audit", label: "Audit log" },
];

const CONTRACTOR_LINKS = [{ to: "/portal", label: "My contract & invoices" }];

export function Layout() {
  const { user, logout } = useAuth();
  const meta = useMeta();
  const reset = useResetDemo();
  const navigate = useNavigate();
  if (!user) return null;

  const links = user.role === "contractor" ? CONTRACTOR_LINKS : STAFF_LINKS;
  const onReset = () => reset.mutate(undefined, { onSuccess: () => navigate("/dashboard") });

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">GP</span>
          <div>
            <strong>Global Payroll Lite</strong>
            <small>{meta.data ? `${meta.data.company.name}` : " "}</small>
          </div>
        </div>
        <nav aria-label="Main">
          {links.map((link) => (
            <NavLink key={link.to} to={link.to}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <p className="sidebar-note">Demo data · rules are simplified examples, not legal advice</p>
      </aside>

      <div className="main">
        <header className="topbar">
          <span className="muted">
            {meta.data && `${meta.data.company.city} · base currency ${meta.data.company.baseCurrency}`}
          </span>
          <div className="topbar-user">
            {user.role === "payroll_admin" && meta.data?.demoMode && (
              <button className="btn btn-ghost" onClick={onReset} disabled={reset.isPending}>
                {reset.isPending ? "Resetting…" : "Reset demo data"}
              </button>
            )}
            <span>
              <strong>{user.name}</strong> <span className="role-chip">{ROLE_LABELS[user.role]}</span>
            </span>
            <button className="btn btn-ghost" onClick={logout}>
              Log out
            </button>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
