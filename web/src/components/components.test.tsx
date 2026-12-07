import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import type { Issue } from "../lib/types";
import { ErrorNote } from "./Feedback";
import { IssueList } from "./IssueList";
import { RunStepper, StatusBadge } from "./StatusBadge";

const issue = (overrides: Partial<Issue>): Issue => ({
  workerId: 9,
  workerName: "Katarzyna Nowak",
  severity: "blocking",
  code: "missing_document",
  message: "Missing document: PESEL number",
  ...overrides,
});

describe("StatusBadge and RunStepper", () => {
  it("shows a readable status with a tone", () => {
    render(<StatusBadge status="pending_approval" />);
    const badge = screen.getByText("Pending approval");
    expect(badge).toHaveClass("badge", "badge-warning");
  });

  it("marks finished steps and the current step", () => {
    render(<RunStepper status="approved" />);
    const steps = screen.getAllByRole("listitem");
    expect(steps.map((s) => s.className)).toEqual(["done", "done", "current", ""]);
    expect(screen.getByText("Approved").closest("li")).toHaveAttribute("aria-current", "step");
  });
});

describe("IssueList", () => {
  it("says so when every check passes", () => {
    render(<IssueList issues={[]} />);
    expect(screen.getByText(/All country rule checks passed/)).toBeInTheDocument();
  });

  it("counts blocking issues and warnings and links to the worker", () => {
    render(
      <MemoryRouter>
        <IssueList
          issues={[
            issue({}),
            issue({
              workerId: 3,
              workerName: "Ana Kowalska",
              severity: "warning",
              code: "no_approved_invoice",
              message: "No approved invoice",
            }),
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("1 blocking issue, 1 warning")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Katarzyna Nowak" })).toHaveAttribute("href", "/workers/9");
    expect(screen.getByText("Missing document: PESEL number")).toBeInTheDocument();
  });
});

describe("ErrorNote", () => {
  it("shows the API message and the issues behind it", () => {
    const error = new ApiError(422, "Fix 1 blocking issue(s) before you submit this run", {
      issues: [
        {
          workerName: "Marko Petrovic",
          message: "Notice period of 8 days is below the Serbia minimum of 15 days",
        },
      ],
    });
    render(<ErrorNote error={error} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Fix 1 blocking issue(s)");
    expect(screen.getByText(/Marko Petrovic: Notice period of 8 days/)).toBeInTheDocument();
  });

  it("renders nothing without an error", () => {
    const { container } = render(<ErrorNote error={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
