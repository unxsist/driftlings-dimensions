import {
  LIMITS, STAT_BROWSERS, STAT_DEVICES, STAT_PAGES, STAT_PRESETS, STAT_RENDERERS, STAT_SCREENS,
  type FpsBucket, type StatPage, type StatPreset,
} from "@driftlings/net";
import { sql, type Param, type Stmt } from "./db";
import { badRequest } from "./http";
import { countStmts } from "./metrics";

/**
 * Anonymous play statistics in (`POST /api/events`): a batch is checked field by field against
 * what the game sends, anything unexpected is dropped, and what's left becomes one batch of
 * statements. Nothing about the sender is kept but the random install and session ids the game
 * made up: no account, no address, no browser string.
 */

const ID = /^[A-Za-z0-9_-]{16,40}$/;
const CODE = /^u:[0-9A-Z]{8}$/;
const LANG = /^[a-z]{2}$/;
/** How old an event may be (a batch kept while offline, sent the next day) and how far ahead. */
const MAX_AGE_MS = 48 * 3_600_000;
const SKEW_MS = 5 * 60_000;

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
export const hourOf = (ms: number) => Math.floor(ms / HOUR_MS);

/** An event as kept: its time on the server's clock, and only the fields its kind has. */
export interface CleanEvent {
  kind: string;
  at: number;
  page?: StatPage;
  level?: string;
  passed?: boolean;
  stars?: number;
  secs?: number;
  fps?: number;
  preset?: StatPreset;
  env?: { device: string; browser: string; renderer: string; preset: string; lang: string; screen: string };
}

export interface CleanBatch {
  install: string;
  session: string;
  events: CleanEvent[];
  /** Events that didn't pass the checks. */
  dropped: number;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : undefined);
const whole = (v: unknown, min: number, max: number): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined);

/** The fps bucket a sample falls in. */
export function fpsBucket(fps: number): FpsBucket {
  return fps < 20 ? "lt20" : fps < 30 ? "20" : fps < 45 ? "30" : fps < 55 ? "45" : "55";
}

/** A level as statistics name it: a campaign level `c:<file>`, a community island `u:<code>`, or nothing. */
function levelOf(v: unknown, campaign: readonly string[]): string | undefined {
  if (typeof v !== "string") return undefined;
  if (v.startsWith("c:")) return campaign.includes(v.slice(2)) ? v : undefined;
  return CODE.test(v) ? v : undefined;
}

/** Check a batch (400 if its envelope is wrong; single events that are wrong are dropped). */
export function readBatch(body: Record<string, unknown>, now: number, campaign: readonly string[]): CleanBatch {
  if (body.v !== 1) badRequest('"v" should be 1.');
  const install = body.install, session = body.session, at = body.at, list = body.events;
  if (typeof install !== "string" || !ID.test(install)) badRequest('"install" should be a random id.');
  if (typeof session !== "string" || !ID.test(session)) badRequest('"session" should be a random id.');
  if (typeof at !== "number" || !Number.isFinite(at)) badRequest('"at" should be the time the batch was sent.');
  if (!Array.isArray(list) || list.length > LIMITS.eventsPerBatch) badRequest(`"events" should be a list of at most ${LIMITS.eventsPerBatch}.`);
  // The client's clock may be off: its events are moved by the difference, and kept within reason.
  const offset = now - (at as number);
  const events: CleanEvent[] = [];
  let dropped = 0;
  for (const raw of list as unknown[]) {
    const e = clean(raw, offset, now, at as number, campaign);
    if (e) events.push(e);
    else dropped++;
  }
  return { install: install as string, session: session as string, events, dropped };
}

function clean(raw: unknown, offset: number, now: number, sentAt: number, campaign: readonly string[]): CleanEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.t !== "number" || !Number.isFinite(o.t) || o.t > sentAt + SKEW_MS || o.t < sentAt - MAX_AGE_MS) return null;
  const at = Math.min(now, Math.max(now - MAX_AGE_MS, Math.round(o.t + offset)));
  switch (o.k) {
    case "session":
      return { kind: "session", at };
    case "env": {
      const device = oneOf(STAT_DEVICES, o.device), browser = oneOf(STAT_BROWSERS, o.browser), renderer = oneOf(STAT_RENDERERS, o.renderer);
      const preset = oneOf(STAT_PRESETS, o.preset), screen = oneOf(STAT_SCREENS, o.screen);
      const lang = typeof o.lang === "string" && LANG.test(o.lang) ? o.lang : "other";
      if (!device || !browser || !renderer || !preset || !screen) return null;
      return { kind: "env", at, env: { device, browser, renderer, preset, lang, screen } };
    }
    case "page": {
      const page = oneOf(STAT_PAGES, o.page);
      return page ? { kind: "page", at, page } : null;
    }
    case "leave": {
      const page = oneOf(STAT_PAGES, o.page), secs = whole(o.secs, 0, 86_400);
      return page && secs !== undefined ? { kind: "leave", at, page, secs } : null;
    }
    case "start": {
      const level = levelOf(o.level, campaign);
      return level ? { kind: "start", at, level } : null;
    }
    case "finish": {
      const level = levelOf(o.level, campaign), stars = whole(o.stars, 0, 3), secs = whole(o.secs, 0, 86_400);
      if (!level || typeof o.passed !== "boolean" || stars === undefined || secs === undefined) return null;
      return { kind: "finish", at, level, passed: o.passed, stars: o.passed ? stars : 0, secs };
    }
    case "quit":
    case "restart": {
      const level = levelOf(o.level, campaign), secs = whole(o.secs, 0, 86_400);
      return level && secs !== undefined ? { kind: o.k, at, level, secs } : null;
    }
    case "fps": {
      const fps = whole(o.fps, 0, 1000), preset = oneOf(STAT_PRESETS, o.preset), page = oneOf(STAT_PAGES, o.page);
      return fps !== undefined && preset && page ? { kind: "fps", at, fps, preset, page } : null;
    }
    default:
      return null;
  }
}

/** Community islands count together; campaign levels each on their own. */
const levelKey = (level: string) => (level.startsWith("u:") ? "community" : level);

/** The statements that keep a checked batch: the install, the session, the events, the funnel and the hourly counts. */
export function batchStmts(b: CleanBatch): Stmt[] {
  if (!b.events.length) return [];
  const ats = b.events.map((e) => e.at);
  const first = Math.min(...ats), last = Math.max(...ats);
  const env = b.events.find((e) => e.env)?.env;
  const pages = b.events.filter((e) => e.kind === "page").length;
  const out: Stmt[] = [
    sql(
      `INSERT INTO tm_installs (install, first_at, first_day, last_day) VALUES (?, ?, ?, ?)
       ON CONFLICT (install) DO UPDATE SET last_day = max(last_day, excluded.last_day)`,
      b.install, first, dayOf(first), dayOf(last),
    ),
    sql(
      `INSERT INTO tm_sessions (session, install, day, started_at, last_at, pages, device, browser, renderer, preset, lang, screen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (session) DO UPDATE SET
         started_at = min(started_at, excluded.started_at), last_at = max(last_at, excluded.last_at), pages = pages + excluded.pages,
         device = coalesce(device, excluded.device), browser = coalesce(browser, excluded.browser), renderer = coalesce(renderer, excluded.renderer),
         preset = coalesce(preset, excluded.preset), lang = coalesce(lang, excluded.lang), screen = coalesce(screen, excluded.screen)
       WHERE install = excluded.install`,
      b.session, b.install, dayOf(first), first, last, pages,
      env?.device ?? null, env?.browser ?? null, env?.renderer ?? null, env?.preset ?? null, env?.lang ?? null, env?.screen ?? null,
    ),
  ];
  const rows: Param[] = [];
  for (const e of b.events) {
    rows.push(dayOf(e.at), e.at, b.session, e.kind, e.page ?? null, e.level ?? null, e.passed === undefined ? null : e.passed ? 1 : 0, e.stars ?? null, e.secs ?? null, e.fps ?? null, e.preset ?? e.env?.preset ?? null);
  }
  out.push(sql(`INSERT INTO tm_events (day, at, session, kind, page, level, passed, stars, secs, fps, preset) VALUES ${b.events.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`, ...rows));

  const counts = new Map<string, number>();
  const count = (metric: string, at: number, k = "") => {
    const key = `${metric}\u0000${hourOf(at)}\u0000${k}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  for (const e of b.events) {
    if (e.kind === "session") count("session", e.at);
    else if (e.kind === "page") count("page", e.at, e.page);
    else if (e.kind === "env" && e.env) for (const [dim, v] of Object.entries(e.env)) count("mix", e.at, `${dim}:${v}`);
    else if (e.kind === "fps") count("fps", e.at, `${e.preset}:${fpsBucket(e.fps!)}`);
    else if (e.level) {
      const k = levelKey(e.level);
      if (e.kind === "start") count("start", e.at, k);
      else if (e.kind === "quit") count("quit", e.at, k);
      else if (e.kind === "restart") count("restart", e.at, k);
      else if (e.kind === "finish") {
        count("finish", e.at, k);
        if (e.passed) count("pass", e.at, k);
        if (e.passed && e.stars === 3) count("three", e.at, k);
      }
    }
    // The funnel: how far this install has come on each campaign level.
    if (e.level?.startsWith("c:") && (e.kind === "start" || (e.kind === "finish" && e.passed))) {
      const cleared = e.kind === "finish";
      out.push(sql(
        `INSERT INTO tm_progress (install, level, started_at, finished_at, three_at, last_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (install, level) DO UPDATE SET
           started_at = min(started_at, excluded.started_at), finished_at = coalesce(finished_at, excluded.finished_at),
           three_at = coalesce(three_at, excluded.three_at), last_at = max(last_at, excluded.last_at)`,
        b.install, e.level, e.at, cleared ? e.at : null, cleared && e.stars === 3 ? e.at : null, e.at,
      ));
    }
  }
  out.push(...countStmts(counts));
  return out;
}
