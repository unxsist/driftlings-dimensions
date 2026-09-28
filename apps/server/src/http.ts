import type { Context } from "hono";
import type { ErrorBody } from "@lr/net/types";

/** Throw from a handler; `app.onError` turns it into a JSON `ErrorBody`. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 501 | 503,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
  body(): ErrorBody {
    return { error: this.code, message: this.message, ...this.extra };
  }
}

export const bad = (message: string, code = "bad_request") => new HttpError(400, code, message);

export async function readJson(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw bad("Request body must be valid JSON", "invalid_json");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("Request body must be a JSON object", "invalid_json");
  return body as Record<string, unknown>;
}

export function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string" || typeof v === "number") return new Date(v).toISOString();
  return new Date(0).toISOString();
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isInt(v: unknown, min = -Infinity, max = Infinity): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

const B64_RE = /^[A-Za-z0-9+/_-]*={0,2}$/;

/** Decode standard or url-safe base64; throws a 400 on malformed input. */
export function decodeBase64(s: unknown, maxBytes: number, field = "inputs"): Uint8Array {
  if (typeof s !== "string" || !B64_RE.test(s)) throw bad(`${field} must be a base64 string`);
  if (s.length > Math.ceil((maxBytes * 4) / 3) + 4) throw new HttpError(413, "too_large", `${field} is too large`);
  return new Uint8Array(Buffer.from(s, "base64"));
}

export const toBase64 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64");
