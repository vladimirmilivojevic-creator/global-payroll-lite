/** Thin fetch wrapper: adds the JSON headers and the bearer token, and turns errors into ApiError. */

export const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export const TOKEN_KEY = "gpl.token";
export const USER_KEY = "gpl.user";
/** Fired when the API answers 401, so the auth provider can log the user out. */
export const UNAUTHORIZED_EVENT = "gpl:unauthorized";

export interface ApiErrorBody {
  error?: string;
  issues?: { path?: string; message: string; workerName?: string }[];
  errors?: string[];
  earliestEndDate?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body: ApiErrorBody = {},
  ) {
    super(message);
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "Cannot reach the API. It may be waking up, try again in a few seconds.");
  }

  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as ApiErrorBody;
  if (!response.ok) {
    if (response.status === 401 && token) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(response.status, data.error ?? response.statusText, data);
  }
  return data as T;
}
