import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIM_VERSION } from "@driftlings/pathsim";
import type { RunRequest } from "@driftlings/net";
import {
  ApiError, NET_KEYS, OfflineError, QUEUE_CAP, account, api, apiBase, enqueueRun, ensureAccount, flushQueue, handleAuthRedirect,
  leaderboard, listLevels, logout, onAccount, queued, rename, resetAccount, resetStatus, serverStatus, submitRun, toggleLike,
} from "./index";

/* A pretend server: routes are "METHOD /path" → a handler giving [status, body]. */
type Handler = (req: { headers: Record<string, string>; body: unknown; url: URL }) => [number, unknown] | Promise<[number, unknown]>;
let routes: Record<string, Handler>;
let calls: { method: string; path: string; auth: string | null; body: unknown }[];
let down: boolean;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const player = (id: string, name = `Mossy ${id}`) => ({ id, name, role: "player", createdAt: 1, linked: false, banned: false });
const err = (status: number, error: string) => [status, { error, message: error }] as [number, unknown];

/** A server where tokens "t1", "t2", … are handed out by anon and "known" tokens are valid. */
function fakeServer() {
  let n = 0;
  const known = new Set<string>();
  const authOf = (h: Record<string, string>) => h.authorization?.replace(/^Bearer /, "") ?? null;
  routes = {
    "GET /api/health": () => [200, { ok: true, simVersion: String(SIM_VERSION), rules: "pathsim", time: 1 }],
    "POST /api/auth/anon": () => {
      const token = `t${++n}`;
      known.add(token);
      return [201, { token, player: player(token) }];
    },
    "GET /api/me": ({ headers }) => {
      const t = authOf(headers);
      return t && known.has(t) ? [200, { player: player(t), identities: [] }] : err(401, "unauthorized");
    },
    "PATCH /api/me": ({ headers, body }) => {
      const t = authOf(headers);
      return t && known.has(t) ? [200, { player: player(t, (body as { name: string }).name), identities: [] }] : err(401, "unauthorized");
    },
    "POST /api/levels/ABCDEFGH/like": ({ headers }) => {
      const t = authOf(headers);
      return t && known.has(t) ? [200, { liked: true, likes: 1 }] : err(401, "unauthorized");
    },
    "GET /api/levels": ({ headers }) => {
      const t = authOf(headers);
      return t && !known.has(t) ? err(401, "unauthorized") : [200, { levels: [], next: null }];
    },
    "POST /api/runs": ({ headers }) => {
      const t = authOf(headers);
      return t && known.has(t) ? [200, { passed: true, score: 900, improved: true, best: null, rank: 1, total: 1 }] : err(401, "unauthorized");
    },
    "POST /api/auth/logout": () => [200, { ok: true }],
    "POST /api/auth/redeem": ({ body }) => {
      if ((body as { code: string }).code !== "GOOD") return err(400, "bad_link");
      known.add("linked");
      return [200, { token: "linked", player: { ...player("linked"), linked: true }, merged: true }];
    },
  };
  return { known, forget: (t: string) => known.delete(t) };
}

let server: ReturnType<typeof fakeServer>;

beforeEach(() => {
  const mem = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  });
  calls = [];
  down = false;
  server = fakeServer();
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    if (down) throw new TypeError("fetch failed");
    const url = new URL(input, "http://game.test");
    const method = init.method ?? "GET";
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({ method, path: url.pathname, auth: headers.authorization ?? null, body });
    const h = routes[`${method} ${url.pathname}`];
    if (!h) return json(404, { error: "not_found", message: "nothing here" });
    const [status, out] = await h({ headers, body, url });
    return json(status, out);
  });
  resetAccount();
  resetStatus();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("client", () => {
  it("takes its base URL from localStorage first, else the same origin", () => {
    expect(apiBase()).toBe("");
    localStorage.setItem(NET_KEYS.api, "https://api.example/");
    expect(apiBase()).toBe("https://api.example");
  });

  it("turns a network failure into OfflineError and a refusal into a typed ApiError", async () => {
    down = true;
    await expect(api("GET", "/api/health")).rejects.toBeInstanceOf(OfflineError);
    down = false;
    const e = await api("GET", "/api/nope").catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 404, code: "not_found" });
  });

  it("calls a host that answers with HTML (no API there) offline", async () => {
    vi.stubGlobal("fetch", async () => new Response("<!doctype html>", { status: 404, headers: { "content-type": "text/html" } }));
    await expect(api("GET", "/api/health")).rejects.toBeInstanceOf(OfflineError);
    vi.stubGlobal("fetch", async () => new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } }));
    await expect(api("GET", "/api/health")).rejects.toBeInstanceOf(OfflineError);
    vi.stubGlobal("fetch", async () => json(503, { error: "server_error", message: "x" }));
    await expect(api("GET", "/api/health")).rejects.toBeInstanceOf(OfflineError);
  });

  it("reports the server's status, outdated when the sim versions differ", async () => {
    expect(await serverStatus()).toBe("online");
    routes["GET /api/health"] = () => [200, { ok: true, simVersion: "999", rules: "pathsim", time: 1 }];
    expect(await serverStatus()).toBe("online"); // cached
    expect(await serverStatus(true)).toBe("outdated");
    down = true;
    expect(await serverStatus(true)).toBe("offline");
  });
});

describe("account and tokens", () => {
  it("makes an anonymous account once, on first need, and sends its token", async () => {
    expect(localStorage.getItem(NET_KEYS.token)).toBeNull();
    const [a, b] = await Promise.all([ensureAccount(), ensureAccount()]);
    expect(a.id).toBe("t1");
    expect(b.id).toBe("t1");
    expect(calls.filter((c) => c.path === "/api/auth/anon")).toHaveLength(1);
    expect(localStorage.getItem(NET_KEYS.token)).toBe("t1");
    await toggleLike("ABCDEFGH");
    expect(calls.at(-1)!.auth).toBe("Bearer t1");
  });

  it("browses without making an account", async () => {
    await listLevels({ tab: "new" });
    expect(calls.map((c) => c.path)).toEqual(["/api/levels"]);
    expect(calls[0]!.auth).toBeNull();
  });

  it("on a 401 drops the token and makes a fresh anonymous account, once", async () => {
    await ensureAccount();
    server.forget("t1");
    const r = await rename("Moss Wanderer");
    expect(r.player.name).toBe("Moss Wanderer");
    expect(localStorage.getItem(NET_KEYS.token)).toBe("t2");
    expect(account().player?.id).toBe("t2");
    expect(calls.filter((c) => c.path === "/api/auth/anon")).toHaveLength(2);
  });

  it("does not loop when the server keeps refusing", async () => {
    routes["POST /api/levels/ABCDEFGH/like"] = () => err(401, "unauthorized");
    await expect(toggleLike("ABCDEFGH")).rejects.toMatchObject({ code: "unauthorized" });
    expect(calls.filter((c) => c.path === "/api/levels/ABCDEFGH/like")).toHaveLength(2);
  });

  it("a stale token on a read is dropped and the read made anonymously", async () => {
    localStorage.setItem(NET_KEYS.token, "stale");
    const r = await listLevels({ tab: "top" });
    expect(r.levels).toEqual([]);
    expect(localStorage.getItem(NET_KEYS.token)).toBeNull();
    expect(calls.map((c) => c.auth)).toEqual(["Bearer stale", null]);
  });

  it("logout forgets the token and tells listeners", async () => {
    await ensureAccount();
    const seen: string[] = [];
    onAccount((_, n) => n && seen.push(n.kind));
    await logout();
    expect(localStorage.getItem(NET_KEYS.token)).toBeNull();
    expect(account().player).toBeNull();
    expect(seen).toEqual(["signed-out"]);
  });
});

describe("sign-in redirects", () => {
  const where = (hash: string) => {
    const w = { location: { hash, pathname: "/community.html", search: "?tab=top" }, history: { replaceState: vi.fn() } };
    return w;
  };

  it("redeems #auth=<code>, stores the token, cleans the hash and tells listeners", async () => {
    localStorage.setItem(NET_KEYS.token, "t-old");
    const notices: unknown[] = [];
    onAccount((s, n) => notices.push({ id: s.player?.id, n }));
    const w = where("#auth=GOOD");
    const n = await handleAuthRedirect(w);
    expect(n).toEqual({ kind: "linked", merged: true });
    expect(localStorage.getItem(NET_KEYS.token)).toBe("linked");
    expect(w.history.replaceState).toHaveBeenCalledWith(null, "", "/community.html?tab=top");
    expect(account().player?.id).toBe("linked");
    expect(notices.at(-1)).toEqual({ id: "linked", n: { kind: "linked", merged: true } });
    // The redeem goes without the old token.
    expect(calls.find((c) => c.path === "/api/auth/redeem")!.auth).toBeNull();
  });

  it("reports a bad code and #auth_error, keeping the old token", async () => {
    localStorage.setItem(NET_KEYS.token, "t-old");
    expect(await handleAuthRedirect(where("#auth=BAD"))).toEqual({ kind: "auth-error", code: "bad_link" });
    expect(await handleAuthRedirect(where("#auth_error=cancelled"))).toEqual({ kind: "auth-error", code: "cancelled" });
    expect(localStorage.getItem(NET_KEYS.token)).toBe("t-old");
  });

  it("leaves other hashes alone", async () => {
    const w = where("#tab=new");
    expect(await handleAuthRedirect(w)).toBeNull();
    expect(w.history.replaceState).not.toHaveBeenCalled();
  });
});

describe("runs and the offline queue", () => {
  const run = (score = 900): RunRequest => ({ levelKey: "c:first-steps", replay: "1;1;10;", claimed: { saved: 5, score, ticks: 10 }, simVersion: String(SIM_VERSION), fingerprint: "f" });
  const played = { levelKey: "c:first-steps" as const, inputs: [], seed: 1, ticks: 10, saved: 5, score: 900, fingerprint: "f" };

  it("submits a run with its encoded replay and returns the rank", async () => {
    const r = await submitRun(played);
    expect(r).toMatchObject({ queued: false, rank: 1, total: 1 });
    const sent = calls.find((c) => c.path === "/api/runs")!.body as RunRequest;
    expect(sent.replay).toBe(`${SIM_VERSION};1;10;`);
    expect(sent.claimed).toEqual({ saved: 5, score: 900, ticks: 10 });
  });

  it("queues a run while offline and sends it when the server is back", async () => {
    down = true;
    expect(await submitRun(played)).toEqual({ queued: true });
    expect(queued()).toHaveLength(1);
    down = false;
    const out = await flushQueue();
    expect(out.sent).toHaveLength(1);
    expect(out.left).toBe(0);
    expect(localStorage.getItem(NET_KEYS.queue)).toBeNull();
  });

  it("stops flushing when the server goes away again, keeping the rest", async () => {
    enqueueRun(run(1));
    enqueueRun(run(2));
    down = true;
    const out = await flushQueue();
    expect(out.sent).toHaveLength(0);
    expect(out.left).toBe(2);
  });

  it("drops runs the server will never take, and keeps ones worth retrying", async () => {
    enqueueRun(run(1));
    enqueueRun(run(2));
    enqueueRun(run(3));
    enqueueRun(run(4));
    routes["POST /api/runs"] = ({ body }) => {
      const s = (body as RunRequest).claimed.score;
      if (s === 1) return err(409, "score_mismatch");
      if (s === 2) return err(409, "sim_outdated");
      if (s === 3) return err(500, "server_error");
      return [200, { passed: true, score: 4, improved: true, best: null, rank: 3, total: 3 }];
    };
    const out = await flushQueue();
    expect(out.dropped.map((d) => d.code)).toEqual(["score_mismatch", "sim_outdated"]);
    expect(out.sent).toHaveLength(1);
    expect(queued().map((q) => q.run.claimed.score)).toEqual([3]);
    expect(queued()[0]!.tries).toBe(1);
    for (let k = 0; k < 4; k++) await flushQueue();
    expect(queued()).toHaveLength(0);
  });

  it("caps the queue, dropping the oldest", () => {
    for (let k = 0; k < QUEUE_CAP + 5; k++) enqueueRun(run(k), 1000 + k);
    const q = queued();
    expect(q).toHaveLength(QUEUE_CAP);
    expect(q[0]!.run.claimed.score).toBe(5);
  });

  it("asks for a board around the player", async () => {
    routes["GET /api/leaderboard/c:first-steps"] = ({ url }) => [200, { levelKey: "c:first-steps", total: 0, top: [], around: url.searchParams.get("around") ? [] : undefined }];
    const b = await leaderboard("c:first-steps", { around: "me", limit: 10 });
    expect(b.around).toEqual([]);
    expect(calls.at(-1)!.path).toBe("/api/leaderboard/c:first-steps");
  });
});
