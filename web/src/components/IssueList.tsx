import { Link } from "react-router";
import type { Issue } from "../lib/types";

/** Compliance issues: blocking ones stop the run, warnings only inform. */
export function IssueList({ issues, linkWorkers = true }: { issues: Issue[]; linkWorkers?: boolean }) {
  if (issues.length === 0) {
    return <p className="all-clear">✓ All country rule checks passed</p>;
  }
  const blocking = issues.filter((issue) => issue.severity === "blocking").length;
  return (
    <div className="issues">
      <p className="issues-summary">
        {blocking > 0 ? `${blocking} blocking issue${blocking > 1 ? "s" : ""}` : "No blocking issues"}
        {issues.length > blocking &&
          `, ${issues.length - blocking} warning${issues.length - blocking > 1 ? "s" : ""}`}
      </p>
      <ul>
        {issues.map((issue) => (
          <li
            key={`${issue.workerId}-${issue.code}-${issue.message}`}
            className={`issue issue-${issue.severity}`}
          >
            <span className="issue-tag">{issue.severity === "blocking" ? "Blocking" : "Warning"}</span>
            {linkWorkers ? (
              <Link to={`/workers/${issue.workerId}`}>{issue.workerName}</Link>
            ) : (
              issue.workerName
            )}
            <span className="issue-message">{issue.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
