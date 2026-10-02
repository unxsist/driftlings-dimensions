import type { ApiErrorBody, ApiErrorCode } from "@driftlings/net";
import { SAVE_PREFIX } from "../ui/saves";

/**
 * The bottom of the community client: one `api()` call that knows where the server is, carries
 * this device's token, and turns every failure into one of two errors:
 * - `OfflineError`: no server answered (no network, a timeout, a gateway error, or a host
 *   without the API, such as the live site before a server exists).
 * - `ApiError`: the server answered with one of its error codes (`packages/net`).
 */

/** localStorage keys the net client keeps. */
export const NET_KEYS = {
  /** An API base URL that overrides the build's (handy for pointing at another server). */
  api: `${SAVE_PREFIX}net.api`,
  /** This device's bearer token. */
  token: `${SAVE_PREFIX}net.token`,
  /** Runs waiting for the server (queue.ts). */
  queue: `${SAVE_PREFIX}net.queue`,
} as const;

/** How long a request may take before we call the server out of reach. */
export const TIMEOUT_MS = 10_000;

/** No server answered: the community is out of reach for now. */
export class OfflineError extends Error {
  constructor(message = "The community island is out of reach right now.", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OfflineError";
  }
}

/** The server answered with an error (`code` is one of `packages/net`'s `ApiErrorCode`s). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly data: ApiErrorBody;
  constructor(status: number, data: ApiErrorBody) {
    super(data.message || data.error);
    this.name = "ApiError";
    this.status = status;
    this.code = data.error;
    this.data = data;
  }
}

/** localStorage that never throws (private windows, blocked storage, tests without a DOM). */
export const store = {
  get(key: string): string | null {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) globalThis.localStorage?.removeItem(key);
      else globalThis.localStorage?.setItem(key, value);
    } catch {
      /* storage is full or blocked: the session just won't persist */
    }
  },
};

/** Where the API lives: the localStorage override, then the build's `VITE_API_URL`, then this site. */
export function apiBase(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const raw = store.get(NET_KEYS.api) || env?.VITE_API_URL || "";
  return raw.trim().replace(/\/+$/, "");
}

/** A full URL for an API path (thumbnails, share links that point at the API). */
export const apiUrl = (path: string): string => `${apiBase()}${path}`;

export const getToken = (): string | null => store.get(NET_KEYS.token);
export const setToken = (token: string | null): void => store.set(NET_KEYS.token, token);

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface CallOptions {
  /** A raw body (a thumbnail) instead of JSON, with its content type. */
  raw?: Blob | ArrayBuffer | Uint8Array;
  type?: string;
  /** Leave the token off (anonymous reads after a stale token). */
  anonymous?: boolean;
  timeout?: number;
  signal?: AbortSignal;
}

const GATEWAY = new Set([502, 503, 504]);

/**
 * Call the API. JSON in and out; the token goes along when there is one.
 * Throws `OfflineError` when no API answered, `ApiError` when it refused.
 */
export async function api<T>(method: Method, path: string, body?: unknown, opts: CallOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  const token = opts.anonymous ? null : getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (opts.raw !== undefined) {
    payload = opts.raw as BodyInit;
    headers["content-type"] = opts.type ?? "application/octet-stream";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["content-type"] = "application/json";
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeout ?? TIMEOUT_MS);
  const outer = opts.signal;
  const onAbort = () => ctl.abort();
  outer?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { method, headers, body: payload, signal: ctl.signal });
  } catch (e) {
    // The caller gave up: that's theirs to handle, not "offline".
    if (outer?.aborted) throw e;
    throw new OfflineError(undefined, { cause: e });
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onAbort);
  }

  const json = (res.headers.get("content-type") ?? "").includes("application/json");
  let data: unknown = null;
  if (json) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }
  if (res.ok && json) return data as T;
  if (res.ok && res.status === 204) return undefined as T;
  // A gateway in the way, or a host that isn't the API (a static site answering with HTML).
  if (GATEWAY.has(res.status) || !isErrorBody(data)) throw new OfflineError(`No community server answered (${res.status}).`);
  throw new ApiError(res.status, data);
}

function isErrorBody(x: unknown): x is ApiErrorBody {
  return !!x && typeof x === "object" && typeof (x as ApiErrorBody).error === "string";
}

/** True for an `ApiError` with one of these codes. */
export const isApiError = (e: unknown, ...codes: ApiErrorCode[]): e is ApiError =>
  e instanceof ApiError && (codes.length === 0 || codes.includes(e.code));
