/**
 * @lr/net: typed browser client for the Driftlings backend.
 *
 * - Creates an anonymous account on first authenticated use and keeps the token in localStorage.
 * - Network failures reject with `OfflineError`; HTTP errors reject with `ApiError`.
 * - `submitRunQueued()` stores runs that could not be sent and `flushQueue()` retries them.
 *
 * No runtime dependencies beyond `fetch`.
 */
import type {
  AchievementsResponse,
  AuthResponse,
  DailyResponse,
  ErrorBody,
  FollowResponse,
  GlobalLeaderboardResponse,
  HealthResponse,
  LeaderboardQuery,
  LeaderboardResponse,
  LevelListResponse,
  LevelSort,
  LikeResponse,
  MeResponse,
  OAuthProvider,
  PlayerSearchResponse,
  PlayResponse,
  PublishLevelRequest,
  PublishLevelResponse,
  RenameResponse,
  ReplayResponse,
  SubmitRunRequest,
  SubmitRunResponse,
  UserLevelDetail,
} from "./types";

export * from "./types";

// ─── Errors ─────────────────────────────────────────────────────────────────

/** The server could not be reached (network down, DNS, CORS failure, timeout). */
export class OfflineError extends Error {
  override readonly name = "OfflineError";
  readonly offline = true;
  constructor(message = "Server unreachable", options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** The server answered with a non-2xx status. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly status: number;
  readonly code: string;
  readonly body: ErrorBody | null;
  constructor(status: number, body: ErrorBody | null) {
    super(body?.message ?? `HTTP ${status}`);
    this.status = status;
    this.code = body?.error ?? `http_${status}`;
    this.body = body;
  }
}

export function isOfflineError(e: unknown): e is OfflineError {
  return e instanceof OfflineError;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Base64 (standard alphabet, padded) for `Uint8Array`, e.g. the output of `encodeInputs`. */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Minimal storage interface so tests / SSR can inject their own. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): KeyValueStorage | null {
  try {
    const ls = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

/** Every storage access is wrapped: private mode, quota errors and disabled storage never throw. */
class SafeStore {
  private mem = new Map<string, string>();
  constructor(private readonly backing: KeyValueStorage | null) {}
  get(key: string): string | null {
    try {
      const v = this.backing?.getItem(key);
      if (v != null) return v;
    } catch {
      /* ignore */
    }
    return this.mem.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.mem.set(key, value);
    try {
      this.backing?.setItem(key, value);
    } catch {
      /* ignore */
    }
  }
  remove(key: string): void {
    this.mem.delete(key);
    try {
      this.backing?.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

// ─── API ────────────────────────────────────────────────────────────────────

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiOptions {
  /** e.g. "http://localhost:8787" (no trailing /api). */
  baseUrl: string;
  /** Defaults to `globalThis.localStorage` when available. */
  storage?: KeyValueStorage | null;
  /** Storage key prefix, default "lr.". */
  storagePrefix?: string;
  /** Request timeout in ms (default 10000). A timeout counts as offline. */
  timeoutMs?: number;
  /** Custom fetch (tests). */
  fetch?: FetchFn;
  /** Retry the run queue when the browser comes back online (default true in browsers). */
  autoFlush?: boolean;
}

export type SubmitRunInput = Omit<SubmitRunRequest, "inputs"> & { inputs: string | Uint8Array };

export type QueuedSubmitResult = { queued: false; result: SubmitRunResponse } | { queued: true; queueLength: number };

export interface QueuedRun {
  /** Unique per queued item. */
  id: string;
  request: SubmitRunRequest;
  queuedAt: number;
  attempts: number;
}

export interface FlushResult {
  sent: SubmitRunResponse[];
  /** Runs the server rejected permanently (e.g. score mismatch); they are removed from the queue. */
  dropped: { request: SubmitRunRequest; error: ApiError }[];
  remaining: number;
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

interface RequestOpts {
  auth?: "required" | "optional" | "none";
  body?: unknown;
  query?: Record<string, string | number | undefined>;
}

export function createApi(options: ApiOptions) {
  const base = options.baseUrl.replace(/\/+$/, "");
  const prefix = options.storagePrefix ?? "lr.";
  const store = new SafeStore(options.storage === undefined ? defaultStorage() : options.storage);
  const timeoutMs = options.timeoutMs ?? 10_000;
  const doFetch: FetchFn = options.fetch ?? ((input, init) => fetch(input, init));
  const TOKEN_KEY = `${prefix}token`;
  const PLAYER_KEY = `${prefix}player`;
  const QUEUE_KEY = `${prefix}runQueue`;

  let anonPromise: Promise<string> | null = null;

  function getToken(): string | null {
    return store.get(TOKEN_KEY);
  }

  function setSession(res: AuthResponse): void {
    store.set(TOKEN_KEY, res.token);
    store.set(PLAYER_KEY, JSON.stringify(res.player));
  }

  function clearSession(): void {
    store.remove(TOKEN_KEY);
    store.remove(PLAYER_KEY);
  }

  async function raw<T>(method: Method, path: string, token: string | null, opts: RequestOpts): Promise<T> {
    let url = `${base}${path}`;
    if (opts.query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.query)) if (v !== undefined) qs.set(k, String(v));
      const s = qs.toString();
      if (s) url += `?${s}`;
    }
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl?.signal,
      });
    } catch (e) {
      throw new OfflineError(e instanceof Error && e.name === "AbortError" ? "Request timed out" : "Server unreachable", { cause: e });
    } finally {
      if (timer) clearTimeout(timer);
    }
    // Gateways answering for a dead upstream: treat as offline so queued submits retry.
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new OfflineError(`Server unavailable (HTTP ${res.status})`);
    }
    let data: unknown = null;
    const text = await res.text().catch(() => "");
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!res.ok) throw new ApiError(res.status, (data as ErrorBody | null) ?? null);
    return data as T;
  }

  async function ensureToken(): Promise<string> {
    const t = getToken();
    if (t) return t;
    anonPromise ??= raw<AuthResponse>("POST", "/api/auth/anon", null, {})
      .then((res) => {
        setSession(res);
        return res.token;
      })
      .finally(() => {
        anonPromise = null;
      });
    return anonPromise;
  }

  async function request<T>(method: Method, path: string, opts: RequestOpts = {}): Promise<T> {
    const auth = opts.auth ?? "required";
    if (auth === "none") return raw<T>(method, path, null, opts);
    if (auth === "optional") return raw<T>(method, path, getToken(), opts);
    const token = await ensureToken();
    try {
      return await raw<T>(method, path, token, opts);
    } catch (e) {
      // Stale token (e.g. dev database wiped): start a fresh anon account once.
      if (e instanceof ApiError && e.status === 401) {
        clearSession();
        return raw<T>(method, path, await ensureToken(), opts);
      }
      throw e;
    }
  }

  // ─── queue ────────────────────────────────────────────────────────────────

  function readQueue(): QueuedRun[] {
    try {
      const s = store.get(QUEUE_KEY);
      const q = s ? (JSON.parse(s) as unknown) : [];
      return Array.isArray(q) ? (q as QueuedRun[]) : [];
    } catch {
      return [];
    }
  }

  function writeQueue(q: QueuedRun[]): void {
    try {
      if (q.length) store.set(QUEUE_KEY, JSON.stringify(q.slice(-50)));
      else store.remove(QUEUE_KEY);
    } catch {
      /* ignore */
    }
  }

  function toRequest(input: SubmitRunInput): SubmitRunRequest {
    return { ...input, inputs: typeof input.inputs === "string" ? input.inputs : bytesToBase64(input.inputs) };
  }

  let flushing: Promise<FlushResult> | null = null;

  const api = {
    baseUrl: base,

    // ─── session ────────────────────────────────────────────────────────────
    getToken,
    /** Cached player from the last auth response (may be stale). */
    getCachedPlayer(): AuthResponse["player"] | null {
      try {
        const s = store.get(PLAYER_KEY);
        return s ? (JSON.parse(s) as AuthResponse["player"]) : null;
      } catch {
        return null;
      }
    },
    /** Replace the stored session (e.g. after OAuth). */
    setToken(token: string): void {
      store.set(TOKEN_KEY, token);
      store.remove(PLAYER_KEY);
    },
    logout(): void {
      clearSession();
    },
    /** Ensure an account exists (creating an anon one if needed) and return the token. */
    ensureSession: ensureToken,

    health: () => request<HealthResponse>("GET", "/api/health", { auth: "none" }),

    // ─── auth / me ──────────────────────────────────────────────────────────
    async createAnon(): Promise<AuthResponse> {
      const res = await raw<AuthResponse>("POST", "/api/auth/anon", null, {});
      setSession(res);
      return res;
    },
    me: () => request<MeResponse>("GET", "/api/me"),
    async rename(name: string): Promise<RenameResponse> {
      const res = await request<RenameResponse>("PATCH", "/api/me", { body: { name } });
      store.set(PLAYER_KEY, JSON.stringify(res.player));
      return res;
    },
    /**
     * URL to navigate to for OAuth login. The current anon account is linked to the provider.
     * After the flow the server redirects to `redirect#lr_token=...`; call `consumeOAuthRedirect()` on load.
     */
    async oauthUrl(provider: OAuthProvider, redirect: string): Promise<string> {
      const token = await ensureToken();
      const qs = new URLSearchParams({ redirect, token });
      return `${base}/api/auth/${provider}/start?${qs}`;
    },
    /** Reads `#lr_token=` / `#lr_error=` from the URL hash after an OAuth redirect. */
    consumeOAuthRedirect(): { ok: boolean; error?: string } | null {
      try {
        const loc = (globalThis as { location?: Location }).location;
        if (!loc?.hash) return null;
        const params = new URLSearchParams(loc.hash.slice(1));
        const token = params.get("lr_token");
        const error = params.get("lr_error");
        if (!token && !error) return null;
        if (token) api.setToken(token);
        try {
          (globalThis as { history?: History }).history?.replaceState(null, "", loc.pathname + loc.search);
        } catch {
          /* ignore */
        }
        return token ? { ok: true } : { ok: false, error: error ?? "unknown" };
      } catch {
        return null;
      }
    },

    // ─── runs ───────────────────────────────────────────────────────────────
    submitRun: (input: SubmitRunInput) => request<SubmitRunResponse>("POST", "/api/runs", { body: toRequest(input) }),

    /** Submit, or store in the offline queue if the server is unreachable. Other errors still reject. */
    async submitRunQueued(input: SubmitRunInput): Promise<QueuedSubmitResult> {
      const req = toRequest(input);
      try {
        return { queued: false, result: await api.submitRun(req) };
      } catch (e) {
        if (!(e instanceof OfflineError)) throw e;
        const q = readQueue();
        q.push({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, request: req, queuedAt: Date.now(), attempts: 0 });
        writeQueue(q);
        return { queued: true, queueLength: q.length };
      }
    },

    queueLength: () => readQueue().length,

    /** Retry queued submissions in order. Stops at the first offline failure. */
    flushQueue(): Promise<FlushResult> {
      flushing ??= (async () => {
        const result: FlushResult = { sent: [], dropped: [], remaining: 0 };
        const same = (a: QueuedRun, b: QueuedRun) => a.id === b.id;
        // Re-read the queue each iteration: submitRunQueued() may append while we flush.
        for (let item = readQueue()[0]; item; item = readQueue()[0]) {
          const current = item;
          try {
            result.sent.push(await api.submitRun(current.request));
          } catch (e) {
            if (e instanceof OfflineError) break;
            const transient = e instanceof ApiError && (e.status === 429 || e.status >= 500);
            if (transient && current.attempts < 9) {
              writeQueue(readQueue().map((x) => (same(x, current) ? { ...x, attempts: x.attempts + 1 } : x)));
              break;
            }
            result.dropped.push({ request: current.request, error: e instanceof ApiError ? e : new ApiError(0, null) });
          }
          writeQueue(readQueue().filter((x) => !same(x, current)));
        }
        result.remaining = readQueue().length;
        return result;
      })().finally(() => {
        flushing = null;
      });
      return flushing;
    },

    // ─── leaderboards / replays / daily ─────────────────────────────────────
    leaderboard: (levelId: string, query: LeaderboardQuery = {}) =>
      request<LeaderboardResponse>("GET", `/api/leaderboards/${encodeURIComponent(levelId)}`, {
        auth: query.scope === "friends" ? "required" : "optional",
        query: { type: query.type, scope: query.scope, limit: query.limit },
      }),
    globalLeaderboard: (limit?: number) => request<GlobalLeaderboardResponse>("GET", "/api/leaderboards/global", { auth: "optional", query: { limit } }),
    replay: (runId: string) => request<ReplayResponse>("GET", `/api/replays/${encodeURIComponent(runId)}`, { auth: "none" }),
    daily: () => request<DailyResponse>("GET", "/api/daily", { auth: "optional" }),

    // ─── friends ────────────────────────────────────────────────────────────
    follow: (playerId: string) => request<FollowResponse>("POST", `/api/follow/${encodeURIComponent(playerId)}`),
    unfollow: (playerId: string) => request<FollowResponse>("DELETE", `/api/follow/${encodeURIComponent(playerId)}`),
    searchPlayers: (q: string) => request<PlayerSearchResponse>("GET", "/api/players/search", { auth: "optional", query: { q } }),

    // ─── UGC ────────────────────────────────────────────────────────────────
    publishLevel: (req: Omit<PublishLevelRequest, "replay"> & { replay: { inputs: string | Uint8Array; ticks: number } }) =>
      request<PublishLevelResponse>("POST", "/api/levels", {
        body: { ...req, replay: { ...req.replay, inputs: typeof req.replay.inputs === "string" ? req.replay.inputs : bytesToBase64(req.replay.inputs) } },
      }),
    listLevels: (sort: LevelSort = "new", page = 0) => request<LevelListResponse>("GET", "/api/levels", { auth: "optional", query: { sort, page } }),
    getLevel: (id: string) => request<UserLevelDetail>("GET", `/api/levels/${encodeURIComponent(id)}`, { auth: "optional" }),
    likeLevel: (id: string) => request<LikeResponse>("POST", `/api/levels/${encodeURIComponent(id)}/like`),
    playLevel: (id: string) => request<PlayResponse>("POST", `/api/levels/${encodeURIComponent(id)}/play`),

    // ─── achievements ───────────────────────────────────────────────────────
    unlockAchievements: (ids: string[]) => request<AchievementsResponse>("POST", "/api/achievements", { body: { ids } }),
  };

  const autoFlush = options.autoFlush ?? true;
  if (autoFlush) {
    try {
      const w = globalThis as { addEventListener?: (t: string, f: () => void) => void };
      w.addEventListener?.("online", () => {
        void api.flushQueue().catch(() => undefined);
      });
    } catch {
      /* ignore */
    }
  }

  return api;
}

export type Api = ReturnType<typeof createApi>;
