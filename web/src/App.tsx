import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { useAuth } from "./lib/auth";
import { homePath } from "./lib/demo";
import type { Role } from "./lib/types";
import { AuditPage } from "./pages/AuditPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InvoicesPage } from "./pages/InvoicesPage";
import { LoginPage } from "./pages/LoginPage";
import { PortalPage } from "./pages/PortalPage";
import { RunPage } from "./pages/RunPage";
import { RunsPage } from "./pages/RunsPage";
import { WorkerPage } from "./pages/WorkerPage";
import { WorkersPage } from "./pages/WorkersPage";

const STAFF: Role[] = ["payroll_admin", "finance_approver"];

/** Sends visitors who are not logged in (or lack the role) to the right place. The API checks again. */
function Guard({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homePath(user)} replace />;
  return children;
}

function Home() {
  const { user } = useAuth();
  return <Navigate to={user ? homePath(user) : "/login"} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <Guard>
            <Layout />
          </Guard>
        }
      >
        <Route index element={<Home />} />
        <Route
          path="dashboard"
          element={
            <Guard roles={STAFF}>
              <DashboardPage />
            </Guard>
          }
        />
        <Route
          path="workers"
          element={
            <Guard roles={STAFF}>
              <WorkersPage />
            </Guard>
          }
        />
        <Route
          path="workers/:id"
          element={
            <Guard roles={STAFF}>
              <WorkerPage />
            </Guard>
          }
        />
        <Route
          path="invoices"
          element={
            <Guard roles={STAFF}>
              <InvoicesPage />
            </Guard>
          }
        />
        <Route
          path="runs"
          element={
            <Guard roles={STAFF}>
              <RunsPage />
            </Guard>
          }
        />
        <Route
          path="runs/:id"
          element={
            <Guard roles={STAFF}>
              <RunPage />
            </Guard>
          }
        />
        <Route
          path="audit"
          element={
            <Guard roles={STAFF}>
              <AuditPage />
            </Guard>
          }
        />
        <Route
          path="portal"
          element={
            <Guard roles={["contractor"]}>
              <PortalPage />
            </Guard>
          }
        />
      </Route>
      <Route path="*" element={<Home />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
