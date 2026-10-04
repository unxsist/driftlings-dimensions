import { LIMITS, type EventBatch, type StatBrowser, type StatDevice, type StatEvent, type StatPage, type StatPreset, type StatRenderer, type StatScreen } from "@driftlings/net";
import { SAVE_PREFIX } from "../ui/saves";
import { onSettings, settings } from "../ui/settings";
import { apiUrl, store } from "./client";

/**
 * Anonymous play statistics: which pages and levels get played, where players get stuck, what
 * they play on and how smoothly, so the game can get better. On unless the player switches it off
 * (Settings → Account), and always off when the browser asks not to be tracked (Do Not Track,
 * Global Privacy Control).
 *
 * - No cookies, no account, no address: an install is a random id in localStorage, sent only with
 *   these events and forgotten (with the session) the moment statistics are switched off.
 * - Never in the game's way: an event is a push onto a small queue; the queue goes as one beacon
 *   when the page is hidden or closed, and every minute while it's open. Offline it waits (at
 *   most a hundred events); a send that fails is dropped, never retried.
 * - Pages call `startTelemetry(page)` once; the 3D pages count their frames (`countFrame`, from
 *   the frame gate) for an fps sample every half minute.
 */

const KEYS = {
  install: `${SAVE_PREFIX}tm.install`,
  session: `${SAVE_PREFIX}tm.session`,
} as const;
/** A session ends after this long without an event. */
const SESSION_IDLE_MS = 30 * 60_000;
const FLUSH_MS = 60_000;
const FPS_EVERY_MS = 30_000;

interface SessionState {
  id: string;
  /** The last event's time. */
  last: number;
  /** The device and settings have been sent this session. */
  env?: boolean;
}

let page: StatPage | null = null;
let queue: StatEvent[] = [];
let shownAt = 0;
let left = false;
let renderer: StatRenderer | null = null;
let frames = 0;
let framesSince = 0;
let started = false;
/** Things to say as the page goes away for good (a level left mid-run). */
const pageHideHooks: (() => void)[] = [];

/** Run `f` as the page goes away for good (before the last batch is sent). */
export function beforePageHide(f: () => void): void {
  pageHideHooks.push(f);
}

/** The browser asks not to be tracked (Do Not Track or Global Privacy Control). */
export function browserSaysNo(): boolean {
  if (typeof navigator === "undefined") return true;
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const w = typeof window !== "undefined" ? (window as unknown as { doNotTrack?: string }) : {};
  return n.globalPrivacyControl === true || n.doNotTrack === "1" || n.doNotTrack === "yes" || w.doNotTrack === "1" || n.msDoNotTrack === "1";
}

/** Statistics are being shared: the player's setting, unless the browser says no. */
export function sharing(): boolean {
  return settings().privacy.shareStats && !browserSaysNo();
}

const randomId = (): string => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

function installId(): string {
  let id = store.get(KEYS.install);
  if (!id || !/^[A-Za-z0-9_-]{16,40}$/.test(id)) {
    id = randomId();
    store.set(KEYS.install, id);
  }
  return id;
}

function readSession(): SessionState | null {
  try {
    const s = JSON.parse(store.get(KEYS.session) ?? "null") as SessionState | null;
    return s && typeof s.id === "string" && typeof s.last === "number" ? s : null;
  } catch {
    return null;
  }
}

/** This session (a new one after half an hour of nothing, which says so with a `session` event). */
function session(now: number): SessionState {
  let s = readSession();
  if (!s || now - s.last > SESSION_IDLE_MS) {
    s = { id: randomId(), last: now };
    queue.push({ k: "session", t: now });
  }
  return s;
}

/** Note an event (a no-op while statistics are off). */
export function track(e: StatEvent): void {
  try {
    if (!started || !sharing()) return;
    const s = session(e.t);
    s.last = Math.max(s.last, e.t);
    store.set(KEYS.session, JSON.stringify(s));
    queue.push(e);
    // Keep it small: the oldest fps samples go first, then the oldest of anything.
    while (queue.length > LIMITS.eventsPerBatch) {
      const k = queue.findIndex((x) => x.k === "fps");
      queue.splice(k >= 0 ? k : 0, 1);
    }
  } catch {
    /* statistics never get in the game's way */
  }
}

function device(): StatDevice {
  const coarse = matchMedia("(pointer: coarse)").matches;
  if (!coarse) return "desktop";
  return Math.min(screen.width, screen.height) >= 600 ? "tablet" : "touch";
}

function browser(): StatBrowser {
  const ua = navigator.userAgent;
  if (/SamsungBrowser/.test(ua)) return "samsung";
  if (/Edg(e|A|iOS)?\//.test(ua)) return "edge";
  if (/OPR\/|Opera/.test(ua)) return "opera";
  if (/Firefox|FxiOS/.test(ua)) return "firefox";
  if (/Chrome|CriOS|Chromium/.test(ua)) return "chrome";
  if (/Safari/.test(ua)) return "safari";
  return "other";
}

function screenBucket(): StatScreen {
  const w = innerWidth;
  return w < 768 ? "0" : w < 1024 ? "768" : w < 1366 ? "1024" : w < 1920 ? "1366" : w < 2560 ? "1920" : "2560";
}

/** The device and settings, once a session (as soon as the renderer is known, or as a page without one is left). */
function sendEnv(r: StatRenderer) {
  const s = readSession();
  if (s?.env || !sharing()) return;
  const lang = settings().gameplay.language;
  track({ k: "env", t: Date.now(), device: device(), browser: browser(), renderer: r, preset: settings().graphics.preset as StatPreset, lang: /^[a-z]{2}$/.test(lang) ? lang : "other", screen: screenBucket() });
  const now = readSession();
  if (now) store.set(KEYS.session, JSON.stringify({ ...now, env: true }));
}

/** The page's renderer is known (the frame gate calls this once). */
export function telemetryRenderer(webgpu: boolean): void {
  renderer = webgpu ? "webgpu" : "webgl";
  if (started) sendEnv(renderer);
}

/** A frame was drawn (the frame gate calls this; it only counts). */
export function countFrame(): void {
  frames++;
}

/** Send what's queued: one beacon (or a keep-alive request), never retried. */
export function flushTelemetry(): void {
  try {
    if (!queue.length || !sharing()) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const s = readSession();
    if (!s) return;
    const body: EventBatch = { v: 1, install: installId(), session: s.id, at: Date.now(), events: queue };
    queue = [];
    const json = JSON.stringify(body);
    const url = apiUrl("/api/events");
    let sent = false;
    try {
      sent = typeof navigator.sendBeacon === "function" && navigator.sendBeacon(url, new Blob([json], { type: "text/plain;charset=UTF-8" }));
    } catch {
      sent = false;
    }
    if (!sent) void fetch(url, { method: "POST", body: json, keepalive: true, headers: { "content-type": "text/plain;charset=UTF-8" } }).catch(() => {});
  } catch {
    queue = [];
  }
}

/** Forget everything: the queue, the session and the install id (statistics were switched off). */
function forget() {
  queue = [];
  store.set(KEYS.install, null);
  store.set(KEYS.session, null);
}

function leave() {
  if (left || !page) return;
  left = true;
  track({ k: "leave", t: Date.now(), page, secs: Math.round((Date.now() - shownAt) / 1000) });
  if (!renderer) sendEnv("none");
  flushTelemetry();
}

/** The fps over the last half minute, when the page was in view the whole time and past its loading screen. */
function sampleFps() {
  const now = performance.now();
  const secs = (now - framesSince) / 1000;
  const n = frames;
  frames = 0;
  framesSince = now;
  const loading = document.getElementById("loading");
  if (!page || !renderer || document.hidden || (loading && !loading.classList.contains("gone")) || secs < 5 || n === 0) return;
  track({ k: "fps", t: Date.now(), fps: Math.round(n / secs), preset: settings().graphics.preset as StatPreset, page });
}

/**
 * Start statistics on this page (once): a page view, a new session if it's been a while, and
 * the timers. Does nothing that costs while statistics are off.
 */
export function startTelemetry(p: StatPage): void {
  if (started || typeof window === "undefined") return;
  started = true;
  page = p;
  shownAt = Date.now();
  framesSince = performance.now();
  try {
    if (!sharing()) forget();
    track({ k: "page", t: Date.now(), page: p });
    if (renderer) sendEnv(renderer);
    setInterval(() => {
      if (queue.length) flushTelemetry();
    }, FLUSH_MS);
    setInterval(sampleFps, FPS_EVERY_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) leave();
      else {
        // Back in view: a new stretch on the page (and, after a long while away, a new session).
        left = false;
        shownAt = Date.now();
        frames = 0;
        framesSince = performance.now();
        const s = readSession();
        if (!s || Date.now() - s.last > SESSION_IDLE_MS) track({ k: "page", t: Date.now(), page: p });
      }
    });
    addEventListener("pagehide", () => {
      for (const f of pageHideHooks) {
        try {
          f();
        } catch {
          /* never in the way */
        }
      }
      leave();
      // Anything said after the page was hidden (it usually is a moment before it goes).
      flushTelemetry();
    });
    let was = settings().privacy.shareStats;
    onSettings((st) => {
      const now = st.privacy.shareStats;
      if (now === was) return;
      was = now;
      if (!now) forget();
      else {
        // Switched back on: a fresh install id, from here on.
        track({ k: "page", t: Date.now(), page: p });
        if (renderer) sendEnv(renderer);
      }
    });
  } catch {
    /* statistics never get in the game's way */
  }
}

/** For tests: start afresh. */
export function resetTelemetry(): void {
  page = null;
  queue = [];
  started = false;
  renderer = null;
  left = false;
  frames = 0;
}

/** For tests: what's waiting to be sent. */
export const queuedEvents = (): readonly StatEvent[] => queue;
