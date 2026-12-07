import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { api } from "./api";
import type {
  AuditPage,
  Dashboard,
  FxRate,
  Invoice,
  InvoiceStatus,
  Meta,
  Portal,
  RunDetail,
  RunSummary,
  WorkerDetail,
  WorkerSummary,
} from "./types";

/** All server state lives in TanStack Query. Components call these hooks and never fetch directly. */

export const keys = {
  meta: ["meta"],
  health: ["health"],
  dashboard: ["dashboard"],
  workers: ["workers"],
  worker: (id: number) => ["workers", id],
  invoices: (status?: InvoiceStatus) => ["invoices", status ?? "all"],
  runs: ["runs"],
  run: (id: number) => ["runs", id],
  fxRates: ["fx-rates"],
  audit: (entity?: string, entityId?: number) => ["audit", entity ?? "all", entityId ?? "all"],
  portal: ["portal"],
} as const;

export function useMeta() {
  return useQuery({ queryKey: keys.meta, queryFn: () => api<Meta>("/meta"), staleTime: Infinity });
}

/** Pings /health; while the free-tier database wakes up it retries every few seconds. */
export function useHealth() {
  return useQuery({
    queryKey: keys.health,
    queryFn: () => api<{ status: string }>("/health"),
    retry: 10,
    retryDelay: 3000,
    refetchInterval: 60_000,
  });
}

export function useDashboard() {
  return useQuery({ queryKey: keys.dashboard, queryFn: () => api<Dashboard>("/dashboard") });
}

export function useWorkers() {
  return useQuery({
    queryKey: keys.workers,
    queryFn: () => api<{ workers: WorkerSummary[] }>("/workers").then((r) => r.workers),
  });
}

export function useWorker(id: number) {
  return useQuery({ queryKey: keys.worker(id), queryFn: () => api<WorkerDetail>(`/workers/${id}`) });
}

export function useInvoices(status?: InvoiceStatus) {
  return useQuery({
    queryKey: keys.invoices(status),
    queryFn: () =>
      api<{ invoices: Invoice[] }>(`/invoices${status ? `?status=${status}` : ""}`).then((r) => r.invoices),
  });
}

export function useRuns() {
  return useQuery({
    queryKey: keys.runs,
    queryFn: () => api<{ runs: RunSummary[] }>("/runs").then((r) => r.runs),
  });
}

export function useRun(id: number) {
  return useQuery({ queryKey: keys.run(id), queryFn: () => api<RunDetail>(`/runs/${id}`) });
}

export function useFxRates() {
  return useQuery({
    queryKey: keys.fxRates,
    queryFn: () => api<{ rates: FxRate[] }>("/fx-rates").then((r) => r.rates),
  });
}

export function usePortal() {
  return useQuery({ queryKey: keys.portal, queryFn: () => api<Portal>("/portal") });
}

/** Audit log with keyset pagination: each page asks for events older than the last id seen. */
export function useAuditLog(entity?: string, entityId?: number) {
  return useInfiniteQuery({
    queryKey: keys.audit(entity, entityId),
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "25" });
      if (entity) params.set("entity", entity);
      if (entityId) params.set("entityId", String(entityId));
      if (pageParam) params.set("before", String(pageParam));
      return api<AuditPage>(`/audit?${params}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

// ---------------------------------------------------------------------------------------
// Mutations: after a change, refetch every list it can affect.
// ---------------------------------------------------------------------------------------

function useApiMutation<TVars, TData = unknown>(
  mutationFn: (vars: TVars) => Promise<TData>,
  invalidate: QueryKey[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

const afterRunChange = [keys.runs, keys.dashboard, ["audit"], ["invoices"]];

export function useCreateRun() {
  return useApiMutation(
    (vars: { period: string; currency: string }) => api<RunDetail>("/runs", { method: "POST", body: vars }),
    afterRunChange,
  );
}

export type RunAction = "recalculate" | "submit" | "approve" | "reject" | "payout";

export function useRunAction(runId: number) {
  return useApiMutation(
    ({ action, reason, idempotencyKey }: { action: RunAction; reason?: string; idempotencyKey?: string }) =>
      api<RunDetail>(`/runs/${runId}/${action}`, {
        method: "POST",
        body: reason ? { reason } : {},
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
      }),
    afterRunChange,
  );
}

export function useInvoiceDecision() {
  return useApiMutation(
    ({ id, decision }: { id: number; decision: "approve" | "reject" }) =>
      api(`/invoices/${id}/${decision}`, { method: "POST" }),
    [["invoices"], keys.dashboard, ["audit"], ["workers"]],
  );
}

export function useSubmitInvoice() {
  return useApiMutation(
    (vars: { contractId: number; period: string; description: string; hours?: number }) =>
      api<{ id: number; amountMinor: number; currency: string }>("/invoices", { method: "POST", body: vars }),
    [["invoices"], keys.portal],
  );
}

const afterWorkerChange = [["workers"], ["audit"], ["runs"]];

export function useMarkDocument(workerId: number) {
  return useApiMutation(
    (kind: string) => api(`/workers/${workerId}/documents`, { method: "POST", body: { kind } }),
    afterWorkerChange,
  );
}

export function useChangeNotice() {
  return useApiMutation(
    ({ contractId, noticePeriodDays }: { contractId: number; noticePeriodDays: number }) =>
      api(`/contracts/${contractId}`, { method: "PATCH", body: { noticePeriodDays } }),
    afterWorkerChange,
  );
}

export function useTerminateContract() {
  return useApiMutation(
    ({ contractId, endDate }: { contractId: number; endDate: string }) =>
      api(`/contracts/${contractId}/terminate`, { method: "POST", body: { endDate } }),
    afterWorkerChange,
  );
}

export interface NewWorker {
  fullName: string;
  email: string;
  countryCode: string;
  workerType: "employee" | "contractor";
  jobTitle: string;
  contract: {
    contractType: string;
    currency: string;
    rate: string;
    startDate: string;
    noticePeriodDays: number;
  };
}

export function useCreateWorker() {
  return useApiMutation(
    (body: NewWorker) => api<{ id: number }>("/workers", { method: "POST", body }),
    [["workers"], keys.dashboard, ["audit"]],
  );
}

export function useUpdateFxRate() {
  return useApiMutation(
    ({ currency, perEur }: { currency: string; perEur: string }) =>
      api(`/fx-rates/${currency}`, { method: "PUT", body: { perEur } }),
    [keys.fxRates, ["audit"]],
  );
}

export function useResetDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api("/demo/reset", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
