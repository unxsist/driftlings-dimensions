import type {
  AnonResponse, Identity, MeResponse, OAuthStartResponse, Player, Provider, ProvidersResponse, RedeemResponse,
} from "@driftlings/net";
import { api, getToken, isApiError, setToken, type CallOptions, type Method } from "./client";

/**
 * This device's community account. Players start anonymous: the first thing that needs an
 * account (a like, a run, a publish) quietly makes one (`POST /api/auth/anon`). Linking an email,
 * Google or Discord later keeps it across devices; the server folds the anonymous player into
 * the linked one. Sign-ins come back to the game as `#auth=<code>` (or `#auth_error=<why>`),
 * which `handleAuthRedirect()` redeems.
 */

export interface AccountState {
  /** Null until this device has an account (or after signing out). */
  player: Player | null;
  /** The sign-ins linked to it (empty for an anonymous player). */
  identities: Identity[];
}

/** Something worth telling the player about, alongside a state change. */
export type AccountNotice =
  | { kind: "linked"; merged: boolean }
  | { kind: "signed-out" }
  | { kind: "auth-error"; code: string };

type Listener = (state: AccountState, notice?: AccountNotice) => void;

let state: AccountState = { player: null, identities: [] };
const listeners = new Set<Listener>();
let pending: Promise<Player> | null = null;
let providersCache: Promise<ProvidersResponse> | null = null;

function set(next: AccountState, notice?: AccountNotice) {
  state = next;
  for (const l of listeners) l(state, notice);
}

/** The account as last seen (no request). */
export const account = (): AccountState => state;

/** Called on every change (and with a notice for sign-ins, sign-outs and failed links). */
export function onAccount(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget the token and the player (the server no longer knows it). */
function dropToken() {
  setToken(null);
  if (state.player) set({ player: null, identities: [] });
}

/** This device's player, making an anonymous one the first time it's needed. */
export function ensureAccount(): Promise<Player> {
  if (state.player && getToken()) return Promise.resolve(state.player);
  pending ??= (async () => {
    try {
      if (getToken()) {
        try {
          return (await loadMe()).player;
        } catch (e) {
          if (!isApiError(e, "unauthorized")) throw e;
          dropToken();
        }
      }
      const a = await api<AnonResponse>("POST", "/api/auth/anon", undefined, { anonymous: true });
      setToken(a.token);
      set({ player: a.player, identities: [] });
      return a.player;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

async function loadMe(): Promise<MeResponse> {
  const r = await api<MeResponse>("GET", "/api/me");
  set({ player: r.player, identities: r.identities });
  return r;
}

/**
 * A call that needs an account: makes one first if needed. If the server has forgotten the
 * token (401), it's dropped, a fresh anonymous account is made, and the call is tried once more.
 */
export async function authed<T>(method: Method, path: string, body?: unknown, opts?: CallOptions): Promise<T> {
  await ensureAccount();
  try {
    return await api<T>(method, path, body, opts);
  } catch (e) {
    if (!isApiError(e, "unauthorized")) throw e;
    dropToken();
    await ensureAccount();
    return api<T>(method, path, body, opts);
  }
}

/**
 * A call that's better with an account but doesn't need one (browsing: it adds "you liked
 * this" and "your best"). A stale token is dropped and the call made again without it.
 */
export async function maybeAuthed<T>(method: Method, path: string, body?: unknown, opts?: CallOptions): Promise<T> {
  try {
    return await api<T>(method, path, body, opts);
  } catch (e) {
    if (!isApiError(e, "unauthorized") || !getToken()) throw e;
    dropToken();
    return api<T>(method, path, body, { ...opts, anonymous: true });
  }
}

/** The player and their linked sign-ins, fresh from the server (makes an account if needed). */
export async function me(): Promise<MeResponse> {
  const r = await authed<MeResponse>("GET", "/api/me");
  set({ player: r.player, identities: r.identities });
  return r;
}

/** The player's account if this device already has one, without making one. */
export async function meIfAny(): Promise<MeResponse | null> {
  if (!getToken()) return null;
  try {
    return await loadMe();
  } catch (e) {
    if (isApiError(e, "unauthorized")) {
      dropToken();
      return null;
    }
    throw e;
  }
}

/** A new cozy name. Throws ApiError bad_name, name_taken, profanity or rate_limited. */
export async function rename(name: string): Promise<MeResponse> {
  const r = await authed<MeResponse>("PATCH", "/api/me", { name });
  set({ player: r.player, identities: r.identities });
  return r;
}

/** Which sign-ins this server offers (asked once per page). */
export function providers(): Promise<ProvidersResponse> {
  providersCache ??= api<ProvidersResponse>("GET", "/api/auth/providers", undefined, { anonymous: true }).catch((e) => {
    providersCache = null;
    throw e;
  });
  return providersCache;
}

/** Where a sign-in should come back to: this page, as it is now (without its hash). */
const here = () => (typeof location !== "undefined" ? `${location.pathname}${location.search}` : "/");

/** Send a magic link to `email`; opening it links that address to this device's player. */
export async function startEmail(email: string, redirect = here()): Promise<void> {
  await authed("POST", "/api/auth/email/start", { email, redirect });
}

/** Off to Google or Discord to sign in; they send the player back here with `#auth=<code>`. */
export async function startOAuth(provider: Exclude<Provider, "email">, redirect = here()): Promise<void> {
  const r = await authed<OAuthStartResponse>("POST", `/api/auth/oauth/${provider}`, { redirect });
  location.assign(r.url);
}

/** Sign this device out (it becomes a fresh anonymous player the next time it needs one). */
export async function logout(): Promise<void> {
  try {
    if (getToken()) await api("POST", "/api/auth/logout");
  } catch {
    /* gone already, or offline: forgetting the token is what matters */
  } finally {
    setToken(null);
    set({ player: null, identities: [] }, { kind: "signed-out" });
  }
}

interface Where {
  location: { hash: string; pathname: string; search: string };
  history: { replaceState(data: unknown, unused: string, url?: string): void };
}

/**
 * Finish a sign-in that came back to this page: redeem `#auth=<code>` for a session, or report
 * `#auth_error=<why>`. Cleans the hash either way. Returns the notice (or null if there was none).
 */
export async function handleAuthRedirect(where: Where | undefined = typeof window !== "undefined" ? window : undefined): Promise<AccountNotice | null> {
  if (!where) return null;
  const hash = new URLSearchParams(where.location.hash.replace(/^#/, ""));
  const code = hash.get("auth");
  const error = hash.get("auth_error");
  if (!code && !error) return null;
  hash.delete("auth");
  hash.delete("auth_error");
  const rest = hash.toString();
  where.history.replaceState(null, "", `${where.location.pathname}${where.location.search}${rest ? `#${rest}` : ""}`);
  let notice: AccountNotice;
  if (!code) notice = { kind: "auth-error", code: error ?? "unknown" };
  else {
    try {
      const r = await api<RedeemResponse>("POST", "/api/auth/redeem", { code }, { anonymous: true });
      setToken(r.token);
      state = { player: r.player, identities: [] };
      try {
        await loadMe();
      } catch {
        /* the identities can wait */
      }
      notice = { kind: "linked", merged: r.merged };
    } catch (e) {
      notice = { kind: "auth-error", code: isApiError(e) ? e.code : "offline" };
    }
  }
  set(state, notice);
  return notice;
}

/** For tests: forget everything this module remembers. */
export function resetAccount(): void {
  state = { player: null, identities: [] };
  pending = null;
  providersCache = null;
  listeners.clear();
}
