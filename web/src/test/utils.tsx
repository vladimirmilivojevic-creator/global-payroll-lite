import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { TOKEN_KEY, USER_KEY } from "../lib/api";
import { AuthProvider } from "../lib/auth";
import type { User } from "../lib/types";

export const ADMIN: User = { id: 1, name: "Maja Huber", role: "payroll_admin", workerId: null };
export const APPROVER: User = { id: 2, name: "Daniel Weiss", role: "finance_approver", workerId: null };

export function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

/** Renders with the same providers as the app; `user` simulates an existing login. */
export function renderWithProviders(ui: ReactNode, options: { route?: string; user?: User } = {}) {
  if (options.user) {
    localStorage.setItem(TOKEN_KEY, "test-token");
    localStorage.setItem(USER_KEY, JSON.stringify(options.user));
  }
  const queryClient = newQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[options.route ?? "/"]}>{ui}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

type Handler = unknown | ((init: RequestInit) => unknown);

/** Replaces fetch: keys are "METHOD /path", values are JSON bodies (or functions returning them). */
export function mockApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const key = `${init.method ?? "GET"} ${url.pathname}${url.search}`;
    if (!(key in routes))
      return new Response(JSON.stringify({ error: `No mock for ${key}` }), { status: 404 });
    const handler = routes[key];
    const body = typeof handler === "function" ? (handler as (i: RequestInit) => unknown)(init) : handler;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
