/// <reference types="node" />
import { vi } from "vitest";
import type { AnonResponse, PublishResponse } from "@driftlings/net";
import { contextOf, createApp } from "../src/app";
import { memoryBlobs } from "../src/blobs";
import { loadConfig, type Env } from "../src/config";
import { migrate } from "../src/db";
import { readMigrations } from "../src/adapters/nodeEnv";
import { sqliteDb } from "../src/adapters/sqlite";
import { fakeGame, fakeReplay, fakeScore, fakeSpec, type FakeLevel } from "../src/fakeGame";
import type { GameRules } from "../src/game";
import { memoryMailer } from "../src/mail";
import { metricsCollector } from "../src/metrics";

export { fakeReplay, fakeSpec };

/** 1 October 2026, noon UTC: the tests' clock starts here. */
export const T0 = Date.UTC(2026, 9, 1, 12);

export interface Call {
  token?: string;
  body?: unknown;
  raw?: BodyInit;
  headers?: Record<string, string>;
  ip?: string;
}

/** A fresh app on an in-memory database with the fake game rules, a test clock and a mail sink. */
export async function setup(o: { env?: Env; game?: GameRules; mail?: boolean } = {}) {
  const db = sqliteDb(":memory:");
  await migrate(db, readMigrations());
  const clock = { t: T0 };
  const mailer = memoryMailer();
  const blobs = memoryBlobs();
  const game = o.game ?? fakeGame();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const config = loadConfig({
    PUBLIC_URL: "http://api.test",
    APP_URL: "http://game.test",
    ORIGINS: "http://game.test",
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-secret",
    DISCORD_CLIENT_ID: "d-id",
    DISCORD_CLIENT_SECRET: "d-secret",
    ...o.env,
  });
  let ip = "10.0.0.1";
  const deps = {
    db, blobs, game, config, fetch,
    mailer: o.mail === false ? null : mailer,
    now: () => clock.t,
    log: () => undefined,
    clientIp: () => ip,
    metrics: metricsCollector(),
    startedAt: T0,
    runtime: "test",
  };
  const app = createApp(deps);
  /** What the routes see (for housekeeping such as `maintain()`). */
  const ctx = contextOf(deps);

  /** Make a request; JSON bodies are parsed. */
  async function call(method: string, path: string, c: Call = {}) {
    const headers: Record<string, string> = { ...c.headers };
    if (c.token) headers.authorization = `Bearer ${c.token}`;
    let body: BodyInit | undefined = c.raw;
    if (c.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(c.body);
    }
    const prev = ip;
    if (c.ip) ip = c.ip;
    const res = await app.request(path, { method, headers, body });
    ip = prev;
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  /** A new anonymous player. */
  async function anon(ipAddr?: string): Promise<AnonResponse> {
    const r = await call("POST", "/api/auth/anon", { ip: ipAddr });
    if (r.status !== 201) throw new Error(`anon: ${r.status} ${r.text}`);
    return r.json;
  }

  async function makeAdmin(id: string) {
    await db.run("UPDATE players SET role = 'admin' WHERE id = ?", id);
  }

  /** The claimed result the fake verifier gives for a run. */
  function claim(level: FakeLevel, ticks: number, saved: number) {
    return { saved: Math.min(saved, level.driftlings), score: fakeScore(level, ticks, Math.min(saved, level.driftlings)), ticks };
  }

  /** A run on a campaign level (fake rules), body ready to post. */
  function campaignRun(file: string, ticks: number, saved: number, over: Record<string, unknown> = {}) {
    const prepared = game.campaignLevel(file)!;
    return {
      levelKey: `c:${file}`,
      replay: fakeReplay({ ticks, saved }),
      claimed: claim(prepared.level as FakeLevel, ticks, saved),
      simVersion: game.simVersion,
      fingerprint: prepared.fingerprint,
      ...over,
    };
  }

  /** A publish request body for a spec, cleared with `saved` Driftlings in `ticks`. */
  function publishBody(spec: Record<string, unknown> = fakeSpec(), ticks = 2000, saved = 8, over: Record<string, unknown> = {}) {
    const level = game.compile(spec).level as FakeLevel;
    return { spec, replay: fakeReplay({ ticks, saved }), claimed: claim(level, ticks, saved), simVersion: game.simVersion, ...over };
  }

  async function publish(token: string, spec?: Record<string, unknown>, ip?: string): Promise<PublishResponse> {
    const r = await call("POST", "/api/levels", { token, body: publishBody(spec), ip });
    if (r.status !== 201) throw new Error(`publish: ${r.status} ${r.text}`);
    return r.json;
  }

  /** A community level's run, body ready to post. */
  async function levelRun(code: string, ticks: number, saved: number) {
    const row = (await db.get<{ compiled: string; fingerprint: string }>("SELECT compiled, fingerprint FROM levels WHERE code = ?", code))!;
    return { levelKey: `u:${code}`, replay: fakeReplay({ ticks, saved }), claimed: claim(JSON.parse(row.compiled), ticks, saved), simVersion: game.simVersion, fingerprint: row.fingerprint };
  }

  return {
    app, ctx, db, blobs, mailer, game, fetch, config, clock, call, anon, makeAdmin, campaignRun, publishBody, publish, levelRun,
    setIp: (v: string) => (ip = v),
  };
}

export type Harness = Awaited<ReturnType<typeof setup>>;
