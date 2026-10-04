import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventBatch } from "@driftlings/net";

/**
 * Play statistics in the game: what's queued, what a beacon carries, and that nothing is sent
 * (and the install id is forgotten) when the player switches statistics off or the browser asks
 * not to be tracked. A small stand-in for the browser: storage, a beacon, a document.
 */
const g = globalThis as unknown as Record<string, unknown>;
let beacons: { url: string; body: EventBatch; type: string }[];
let storage: Map<string, string>;
let listeners: Record<string, (() => void)[]>;
let nav: Record<string, unknown>;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  beacons = [];
  storage = new Map();
  listeners = {};
  g.localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  };
  nav = {
    userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    onLine: true,
    sendBeacon: (url: string, blob: Blob) => {
      void blob.text().then((t) => beacons.push({ url, body: JSON.parse(t), type: blob.type }));
      return true;
    },
  };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  g.window = globalThis;
  g.document = { hidden: false, addEventListener: (k: string, f: () => void) => (listeners[k] ??= []).push(f), getElementById: () => null };
  g.addEventListener = (k: string, f: () => void) => (listeners[k] ??= []).push(f);
  g.matchMedia = () => ({ matches: false });
  g.screen = { width: 1440, height: 900 };
  g.innerWidth = 1440;
});

afterEach(() => {
  vi.useRealTimers();
});

const load = () => import("./telemetry");
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("play statistics", () => {
  it("queues a session and a page view, and sends them as one text/plain beacon", async () => {
    const tm = await load();
    tm.startTelemetry("galaxy");
    tm.telemetryRenderer(true);
    expect(tm.queuedEvents().map((e) => e.k)).toEqual(["session", "page", "env"]);
    tm.flushTelemetry();
    await settle();
    expect(beacons).toHaveLength(1);
    const b = beacons[0]!;
    expect(b.url).toBe("/api/events");
    expect(b.type.toLowerCase()).toBe("text/plain;charset=utf-8");
    expect(b.body).toMatchObject({ v: 1, events: [{ k: "session" }, { k: "page", page: "galaxy" }, { k: "env", device: "desktop", browser: "safari", renderer: "webgpu", screen: "1366" }] });
    expect(b.body.install).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(b.body.session).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(tm.queuedEvents()).toHaveLength(0);
    // The device goes once a session, not with every page.
    tm.telemetryRenderer(true);
    expect(tm.queuedEvents()).toHaveLength(0);
  });

  it("sends what's left as the page goes, a level left mid-run included", async () => {
    const tm = await load();
    tm.startTelemetry("play");
    tm.beforePageHide(() => tm.track({ k: "quit", t: Date.now(), level: "c:first-steps", secs: 42 }));
    for (const f of listeners.pagehide ?? []) f();
    await settle();
    expect(beacons.flatMap((b) => b.body.events.map((e) => e.k))).toEqual(["session", "page", "quit", "leave", "env"]);
  });

  it("sends nothing, and keeps no id, while the browser asks not to be tracked", async () => {
    nav.doNotTrack = "1";
    storage.set("driftlings.tm.install", "old-install-id-0000000");
    const tm = await load();
    expect(tm.sharing()).toBe(false);
    tm.startTelemetry("menu");
    tm.track({ k: "start", t: Date.now(), level: "c:first-steps" });
    tm.flushTelemetry();
    await settle();
    expect(beacons).toEqual([]);
    expect(storage.has("driftlings.tm.install")).toBe(false);
    delete nav.doNotTrack;
    nav.globalPrivacyControl = true;
    expect(tm.browserSaysNo()).toBe(true);
  });

  it("forgets the install id and the queue when statistics are switched off", async () => {
    const tm = await load();
    const { updateSettings } = await import("../ui/settings");
    tm.startTelemetry("hub");
    tm.flushTelemetry();
    await settle();
    expect(storage.has("driftlings.tm.install")).toBe(true);
    tm.track({ k: "page", t: Date.now(), page: "hub" });
    updateSettings((s) => (s.privacy.shareStats = false));
    expect(storage.has("driftlings.tm.install")).toBe(false);
    expect(storage.has("driftlings.tm.session")).toBe(false);
    expect(tm.queuedEvents()).toHaveLength(0);
    tm.track({ k: "page", t: Date.now(), page: "hub" });
    expect(tm.queuedEvents()).toHaveLength(0);
    // Back on: a new id, from here on.
    const before = beacons[0]!.body.install;
    updateSettings((s) => (s.privacy.shareStats = true));
    tm.flushTelemetry();
    await settle();
    expect(beacons.at(-1)!.body.install).not.toBe(before);
  });

  it("keeps the queue small and waits while offline (never retrying a send)", async () => {
    const tm = await load();
    tm.startTelemetry("play");
    for (let k = 0; k < 150; k++) tm.track({ k: "fps", t: Date.now(), fps: 60, preset: "high", page: "play" });
    expect(tm.queuedEvents()).toHaveLength(100);
    expect(tm.queuedEvents()[0]!.k).toBe("session");
    nav.onLine = false;
    tm.flushTelemetry();
    await settle();
    expect(beacons).toHaveLength(0);
    expect(tm.queuedEvents()).toHaveLength(100);
    nav.onLine = true;
    nav.sendBeacon = () => false;
    const fetchMock = vi.fn(() => Promise.reject(new Error("no network")));
    g.fetch = fetchMock;
    tm.flushTelemetry();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(tm.queuedEvents()).toHaveLength(0);
  });
});
