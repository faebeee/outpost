/**
 * The one fetch every generated function goes through (orval mutator).
 * Same origin, relative to the site root (core serves the web app and the
 * API on one port). Non-2xx answers throw ApiError with core's message.
 * A client outside the browser (the TUI) sets a base URL and its session
 * cookie with configureApi().
 */

export interface ApiTransport {
  /** put before every path, e.g. "http://127.0.0.1:8080"; "" in the browser (same origin) */
  baseUrl: string;
  /** headers for every request and Socket.IO connection (outside the browser: the session cookie) */
  headers: () => Record<string, string>;
  /** sees every answer (outside the browser: picks up Set-Cookie) */
  onResponse?: (res: Response) => void;
}

const transport: ApiTransport = { baseUrl: "", headers: () => ({}) };

/** Outside the browser: where core is and what every request carries. */
export function configureApi(options: Partial<ApiTransport>): void {
  Object.assign(transport, options);
}

export function apiTransport(): Readonly<ApiTransport> {
  return transport;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The module behind this domain is not running (503) or not installed (404 with module). */
  get moduleDown(): boolean {
    return this.status === 503;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  for (const [k, v] of Object.entries(transport.headers())) headers.set(k, v);
  headers.set("Accept", "application/json");
  const method = (options.method ?? "GET").toUpperCase();
  // CSRF guard core asks for on state-changing calls; the session cookie
  // goes along by itself (same origin)
  if (method !== "GET" && method !== "HEAD") headers.set("X-Pi-Monitor", "1");

  const res = await fetch(transport.baseUrl + url, { ...options, headers });
  transport.onResponse?.(res);
  const text = res.status === 204 ? "" : await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) {
    const m = (body as { message?: unknown } | undefined)?.message;
    const message = Array.isArray(m) ? m.join(", ") : typeof m === "string" ? m : `HTTP ${res.status}`;
    throw new ApiError(res.status, message, body);
  }
  return body as T;
}

export default apiFetch;

/** Error type of every generated hook (orval reads this export). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export type ErrorType<E> = ApiError;
