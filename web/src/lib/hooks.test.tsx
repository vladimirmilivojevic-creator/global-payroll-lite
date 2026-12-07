import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { mockApi, newQueryClient } from "../test/utils";
import { ApiError, TOKEN_KEY } from "./api";
import { useAuditLog, useRunAction, useRuns } from "./hooks";

function wrapper() {
  const client = newQueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe("query hooks", () => {
  it("loads runs and sends the bearer token", async () => {
    localStorage.setItem(TOKEN_KEY, "abc");
    const fetchMock = mockApi({ "GET /runs": { runs: [{ id: 7, period: "2026-12", currency: "EUR" }] } });
    const { result } = renderHook(() => useRuns(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].id).toBe(7);
    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer abc");
  });

  it("turns an error response into an ApiError", async () => {
    mockApi({});
    const { result } = renderHook(() => useRuns(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect((result.current.error as ApiError).status).toBe(404);
  });

  it("follows the audit cursor to older pages", async () => {
    mockApi({
      "GET /audit?limit=25&entity=payroll_run&entityId=3": { events: [{ id: 50 }], nextCursor: 50 },
      "GET /audit?limit=25&entity=payroll_run&entityId=3&before=50": {
        events: [{ id: 49 }],
        nextCursor: null,
      },
    });
    const { result } = renderHook(() => useAuditLog("payroll_run", 3), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await result.current.fetchNextPage();
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe("useRunAction", () => {
  it("sends the Idempotency-Key header with a payout", async () => {
    const fetchMock = mockApi({
      "POST /runs/3/payout": { run: { id: 3, status: "paid" }, lines: [], issues: [] },
    });
    const { result } = renderHook(() => useRunAction(3), { wrapper: wrapper() });
    const detail = await result.current.mutateAsync({ action: "payout", idempotencyKey: "key-123456" });
    expect(detail.run.status).toBe("paid");
    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBe("key-123456");
  });

  it("sends the reason when an approver sends a run back", async () => {
    const fetchMock = mockApi({
      "POST /runs/3/reject": { run: { id: 3, status: "draft" }, lines: [], issues: [] },
    });
    const { result } = renderHook(() => useRunAction(3), { wrapper: wrapper() });
    await result.current.mutateAsync({ action: "reject", reason: "Hours look high" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ reason: "Hours look high" });
  });
});
