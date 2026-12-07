import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { TOKEN_KEY } from "../lib/api";
import type { RunDetail } from "../lib/types";
import { ADMIN, APPROVER, mockApi, renderWithProviders } from "../test/utils";
import { LoginPage } from "./LoginPage";
import { RunPage } from "./RunPage";

describe("LoginPage", () => {
  it("logs in with one click on a demo account", async () => {
    const fetchMock = mockApi({
      "GET /health": { status: "ok" },
      "POST /auth/login": { token: "jwt-token", user: ADMIN },
    });
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<p>Dashboard page</p>} />
      </Routes>,
      { route: "/login" },
    );

    expect(await screen.findByText("API online")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Log in as Payroll admin/ }));

    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("jwt-token");
    const loginCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/auth/login"));
    expect(JSON.parse(String(loginCall?.[1]?.body))).toEqual({
      email: "maja.huber@alpine-robotics.example",
      password: "demo1234",
    });
  });
});

const runDetail = (status: RunDetail["run"]["status"], blocking = false): RunDetail => ({
  run: {
    id: 3,
    period: "2026-12",
    currency: "PLN",
    fxRate: "4.270000",
    fxRateAsOf: "2026-12-07",
    status,
    createdAt: "2026-12-07T10:00:00Z",
    submittedAt: null,
    approvedAt: null,
    paidAt: null,
    createdByName: "Maja Huber",
    submittedByName: status === "draft" ? null : "Maja Huber",
    approvedByName: null,
    submittedBy: status === "draft" ? null : 1,
    lineCount: 1,
    totalMinor: 1580000,
    totalEurMinor: 370023,
  },
  lines: [
    {
      id: 1,
      workerId: 9,
      workerName: "Katarzyna Nowak",
      countryCode: "PL",
      workerType: "employee",
      contractType: "employment",
      invoiceId: null,
      description: "Monthly gross salary",
      amountMinor: 1580000,
      amountEurMinor: 370023,
      payoutReference: null,
    },
  ],
  issues: blocking
    ? [
        {
          workerId: 9,
          workerName: "Katarzyna Nowak",
          severity: "blocking",
          code: "missing_document",
          message: "Missing document: PESEL number",
        },
      ]
    : [],
});

const renderRun = (detail: RunDetail, user = ADMIN) => {
  mockApi({
    "GET /runs/3": detail,
    "GET /audit?limit=25&entity=payroll_run&entityId=3": { events: [], nextCursor: null },
  });
  renderWithProviders(
    <Routes>
      <Route path="/runs/:id" element={<RunPage />} />
    </Routes>,
    { route: "/runs/3", user },
  );
};

describe("RunPage", () => {
  it("shows the locked rate and totals in both currencies", async () => {
    renderRun(runDetail("draft"));
    expect(await screen.findByText("1 EUR = 4.2700 PLN")).toBeInTheDocument();
    // Testing Library normalises the non-breaking space from Intl to a normal space.
    expect(screen.getAllByText("PLN 15,800.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("EUR 3,700.23").length).toBeGreaterThan(0);
  });

  it("disables submit while a blocking issue is open", async () => {
    renderRun(runDetail("draft", true));
    const submit = await screen.findByRole("button", { name: "Submit for approval" });
    expect(submit).toBeDisabled();
    expect(screen.getByText("Missing document: PESEL number")).toBeInTheDocument();
  });

  it("gives the approver approve and send-back buttons", async () => {
    renderRun(runDetail("pending_approval"), APPROVER);
    expect(await screen.findByRole("button", { name: "Approve run" })).toBeEnabled();
    const sendBack = screen.getByRole("button", { name: "Send back" });
    expect(sendBack).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Reason for sending back"), "Check the hours");
    expect(sendBack).toBeEnabled();
  });

  it("offers the payout only to the admin once approved", async () => {
    renderRun(runDetail("approved"));
    expect(await screen.findByRole("button", { name: "Pay out PLN 15,800.00" })).toBeInTheDocument();
  });

  it("tells the approver to wait while the admin prepares the run", async () => {
    renderRun(runDetail("draft"), APPROVER);
    await waitFor(() => expect(screen.getByText(/still preparing this run/)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
  });
});
