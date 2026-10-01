import type { ApiErrorBody, ApiErrorCode, Problem } from "@driftlings/net";

/** An error the API answers with: a status, a code from `ApiErrorCode`, and a friendly message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly extra: { problems?: Problem[]; retryAfter?: number; simVersion?: string } = {},
  ) {
    super(message);
  }

  body(): ApiErrorBody {
    return { error: this.code, message: this.message, ...this.extra };
  }
}

export const fail = (status: number, code: ApiErrorCode, message: string, extra?: ApiError["extra"]): never => {
  throw new ApiError(status, code, message, extra);
};

export const badRequest = (message: string): never => fail(400, "bad_request", message);
export const notFound = (what = "That"): never => fail(404, "not_found", `${what} isn't here.`);

/** Read a request body as bytes, refusing anything over `max` (whatever Content-Length says). */
export async function readBytes(req: Request, max: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > max) fail(413, "too_large", `That's too big (the limit is ${Math.round(max / 1024)} KB).`);
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      fail(413, "too_large", `That's too big (the limit is ${Math.round(max / 1024)} KB).`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** Read a JSON object body of at most `max` bytes (an empty body reads as `{}`). */
export async function readJson(req: Request, max: number): Promise<Record<string, unknown>> {
  const bytes = await readBytes(req, max);
  if (bytes.length === 0) return {};
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return badRequest("The body isn't JSON.");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) badRequest("The body should be a JSON object.");
  return v as Record<string, unknown>;
}

/* Small field readers: each throws bad_request with a clear message. */

export function str(o: Record<string, unknown>, key: string, opts: { max?: number; optional?: boolean } = {}): string {
  const v = o[key];
  if (v === undefined && opts.optional) return "";
  if (typeof v !== "string") return badRequest(`"${key}" should be text.`);
  if (opts.max !== undefined && v.length > opts.max) badRequest(`"${key}" is too long.`);
  return v;
}

export function int(o: Record<string, unknown>, key: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return badRequest(`"${key}" should be a whole number.`);
  return v;
}

export function bool(o: Record<string, unknown>, key: string): boolean {
  const v = o[key];
  if (typeof v !== "boolean") return badRequest(`"${key}" should be true or false.`);
  return v;
}

export function obj(o: Record<string, unknown>, key: string): Record<string, unknown> {
  const v = o[key];
  if (!v || typeof v !== "object" || Array.isArray(v)) return badRequest(`"${key}" should be an object.`);
  return v as Record<string, unknown>;
}

/** A simulation version as sent by the client (a string, or a number from an older client). */
export function version(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string" && v.length > 0 && v.length <= 64) return v;
  return badRequest(`"${key}" should be the simulation version.`);
}

/** A redirect inside the game: a path like "/play.html?level=3" (never another site). */
export function safeRedirect(raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "/";
  if (typeof raw !== "string" || raw.length > 300 || !/^\/(?![/\\])[^\s#]*$/.test(raw)) return badRequest('"redirect" should be a path in the game, like "/".');
  return raw;
}

/** Escape text for HTML. */
export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
