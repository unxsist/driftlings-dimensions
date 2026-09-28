import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { LevelJSON } from "@lr/sim";

/** bytea as Uint8Array. PGlite returns Uint8Array, postgres-js returns Buffer (a Uint8Array subclass). */
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength),
  fromDriver: (v) => (v instanceof Uint8Array ? v : new Uint8Array(v as ArrayLike<number>)),
});

const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

export const players = pgTable(
  "players",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    anonTokenHash: text("anon_token_hash"),
    oauthProvider: text("oauth_provider"),
    oauthId: text("oauth_id"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("players_anon_token_hash_idx").on(t.anonTokenHash),
    uniqueIndex("players_oauth_idx").on(t.oauthProvider, t.oauthId),
    index("players_name_idx").on(t.name),
  ],
);

/** Bearer tokens (sha256 hashed). Anon tokens also live here so OAuth logins can mint more sessions. */
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_player_idx").on(t.playerId)],
);

export const follows = pgTable(
  "follows",
  {
    follower: uuid("follower")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    followee: uuid("followee")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.follower, t.followee] }), index("follows_followee_idx").on(t.followee)],
);

export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    levelId: text("level_id").notNull(),
    simVersion: integer("sim_version").notNull(),
    inputs: bytea("inputs").notNull(),
    /** Ticks as submitted by the client (end of run). */
    ticks: integer("ticks").notNull(),
    saved: integer("saved").notNull(),
    score: integer("score").notNull(),
    /** Server-simulated end tick. */
    timeTicks: integer("time_ticks").notNull(),
    stars: integer("stars").notNull(),
    passed: boolean("passed").notNull().default(false),
    rewinds: integer("rewinds").notNull().default(0),
    /** Derived by the server from `perks`. */
    perkMult: doublePrecision("perk_mult").notNull().default(1),
    perks: text("perks").array().notNull().default(sql`'{}'::text[]`),
    mods: text("mods").array().notNull().default(sql`'{}'::text[]`),
    verified: boolean("verified").notNull().default(true),
    dailyDay: integer("daily_day"),
    dailyOfficial: boolean("daily_official").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("runs_level_score_idx").on(t.levelId, t.score),
    index("runs_player_level_idx").on(t.playerId, t.levelId),
    uniqueIndex("runs_daily_official_idx").on(t.playerId, t.dailyDay).where(sql`daily_official`),
  ],
);

export const userLevels = pgTable(
  "user_levels",
  {
    id: serial("id").primaryKey(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    levelJson: jsonb("level_json").$type<LevelJSON>().notNull(),
    simVersion: integer("sim_version").notNull(),
    verifiedReplay: bytea("verified_replay").notNull(),
    replayTicks: integer("replay_ticks").notNull(),
    likes: integer("likes").notNull().default(0),
    featured: boolean("featured").notNull().default(false),
    plays: integer("plays").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("user_levels_created_idx").on(t.createdAt), index("user_levels_likes_idx").on(t.likes)],
);

export const levelLikes = pgTable(
  "level_likes",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    levelId: integer("level_id")
      .notNull()
      .references(() => userLevels.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.levelId] })],
);

export const achievements = pgTable(
  "achievements",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    achievementId: text("achievement_id").notNull(),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.achievementId] })],
);

/**
 * Idempotent bootstrap DDL, kept in sync with the Drizzle tables above by hand.
 * Run statement by statement on startup (works on both PGlite and postgres-js).
 */
export const BOOTSTRAP_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS players (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    anon_token_hash text,
    oauth_provider text,
    oauth_id text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS players_anon_token_hash_idx ON players (anon_token_hash)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS players_oauth_idx ON players (oauth_provider, oauth_id)`,
  `CREATE INDEX IF NOT EXISTS players_name_idx ON players (name)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_player_idx ON sessions (player_id)`,
  `CREATE TABLE IF NOT EXISTS follows (
    follower uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    followee uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (follower, followee)
  )`,
  `CREATE INDEX IF NOT EXISTS follows_followee_idx ON follows (followee)`,
  `CREATE TABLE IF NOT EXISTS runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    level_id text NOT NULL,
    sim_version integer NOT NULL,
    inputs bytea NOT NULL,
    ticks integer NOT NULL,
    saved integer NOT NULL,
    score integer NOT NULL,
    time_ticks integer NOT NULL,
    stars integer NOT NULL,
    passed boolean NOT NULL DEFAULT false,
    rewinds integer NOT NULL DEFAULT 0,
    perk_mult double precision NOT NULL DEFAULT 1,
    perks text[] NOT NULL DEFAULT '{}'::text[],
    mods text[] NOT NULL DEFAULT '{}'::text[],
    verified boolean NOT NULL DEFAULT true,
    daily_day integer,
    daily_official boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS runs_level_score_idx ON runs (level_id, score)`,
  `CREATE INDEX IF NOT EXISTS runs_player_level_idx ON runs (player_id, level_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS runs_daily_official_idx ON runs (player_id, daily_day) WHERE daily_official`,
  `CREATE TABLE IF NOT EXISTS user_levels (
    id serial PRIMARY KEY,
    author_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name text NOT NULL,
    level_json jsonb NOT NULL,
    sim_version integer NOT NULL,
    verified_replay bytea NOT NULL,
    replay_ticks integer NOT NULL,
    likes integer NOT NULL DEFAULT 0,
    featured boolean NOT NULL DEFAULT false,
    plays integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS user_levels_created_idx ON user_levels (created_at)`,
  `CREATE INDEX IF NOT EXISTS user_levels_likes_idx ON user_levels (likes)`,
  `CREATE TABLE IF NOT EXISTS level_likes (
    player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    level_id integer NOT NULL REFERENCES user_levels(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, level_id)
  )`,
  `CREATE TABLE IF NOT EXISTS achievements (
    player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    achievement_id text NOT NULL,
    unlocked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, achievement_id)
  )`,
];
