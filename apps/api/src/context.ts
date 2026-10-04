import type { Context } from "hono";
import type { Blobs } from "./blobs";
import type { Config } from "./config";
import type { Random } from "./crypto";
import type { Db } from "./db";
import type { GameRules } from "./game";
import type { RateLimiter } from "./limits";
import type { Mailer } from "./mail";
import type { Metrics } from "./metrics";

/** What the app is built from. Everything platform-specific comes in through here. */
export interface Deps {
  db: Db;
  blobs: Blobs;
  game: GameRules;
  /** Null switches email sign-in off. */
  mailer: Mailer | null;
  config: Config;
  now?: () => number;
  random?: Random;
  /** For OAuth token exchanges (tests pass a mock). */
  fetch?: typeof fetch;
  /** Defaults to counters in the database. */
  limiter?: RateLimiter;
  /** The client's address, when the platform knows it (Node's socket, Workers' cf-connecting-ip). */
  clientIp?: (c: Context) => string | undefined;
  log?: (line: string) => void;
  /** Requests and counters in memory until the next flush (share one between the app and housekeeping). */
  metrics?: Metrics;
  /** When this server started (for the insights page's uptime). */
  startedAt?: number;
  /** What it runs on ("node v24.1.0"), for the insights page. */
  runtime?: string;
}

/** Deps with every default filled in, as the routes see them. */
export type Ctx = Required<Omit<Deps, "clientIp">> & Pick<Deps, "clientIp">;

/** A row of `players`. */
export interface PlayerRow {
  id: string;
  name: string;
  name_lc: string;
  role: "player" | "admin";
  banned: number;
  created_at: number;
}

export type AppEnv = {
  Variables: {
    ctx: Ctx;
    /** The signed-in player (null without a valid bearer token). */
    player: PlayerRow | null;
    /** The hash of the bearer token in use. */
    tokenHash: string | null;
  };
};
