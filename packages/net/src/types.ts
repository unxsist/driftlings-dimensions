/**
 * Shared request/response types for the Driftlings backend.
 * Imported by both the browser SDK (`@lr/net`) and the server (`@lr/server`).
 * Only type imports from `@lr/sim`, so this adds no runtime dependency.
 */
import type { LevelJSON, ScoreBreakdown, SimMod } from "@lr/sim";

export type { LevelJSON, ScoreBreakdown, SimMod };

// ─── Shared constants (server enforces these) ───────────────────────────────

/** Rewinds are clamped to 0..MAX_REWINDS by the server. */
export const MAX_REWINDS = 20;
export const OAUTH_PROVIDERS = ["github", "google", "discord"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const UGC_LIMITS = {
  maxX: 64,
  maxY: 48,
  maxZ: 64,
  maxLemmings: 100,
  /** Max serialized request size for POST /api/levels, in bytes. */
  maxPayloadBytes: 512 * 1024,
  nameMin: 3,
  nameMax: 40,
} as const;

// ─── Errors ─────────────────────────────────────────────────────────────────

export interface ErrorBody {
  error: string;
  message: string;
  [extra: string]: unknown;
}

// ─── Players & auth ─────────────────────────────────────────────────────────

export interface PlayerPublic {
  id: string;
  name: string;
}

export interface PlayerSelf extends PlayerPublic {
  createdAt: string;
  oauthProvider: OAuthProvider | null;
}

export interface AuthResponse {
  player: PlayerSelf;
  token: string;
}

export interface Achievement {
  id: string;
  unlockedAt: string;
}

export interface MeResponse {
  player: PlayerSelf;
  achievements: Achievement[];
  following: PlayerPublic[];
}

export interface RenameRequest {
  name: string;
}

export interface RenameResponse {
  player: PlayerSelf;
}

// ─── Runs ───────────────────────────────────────────────────────────────────

export interface SubmitRunRequest {
  levelId: string;
  simVersion: number;
  /** base64 of `encodeInputs(inputs)`. */
  inputs: string;
  ticks: number;
  rewinds: number;
  /** Equipped perk ids. The score multiplier / sim mods / gem value are derived server-side. Unknown ids are ignored. */
  perks: string[];
  /** Skill-tree sim modifiers. Unknown values are ignored. */
  mods: string[];
  claimedScore: number;
  /** Day number when submitting a daily challenge (must match `levelId` = `daily-<day>`). */
  daily?: number;
}

export interface SubmitRunResponse {
  runId: string;
  levelId: string;
  score: number;
  stars: 0 | 1 | 2 | 3;
  saved: number;
  timeTicks: number;
  passed: boolean;
  breakdown: ScoreBreakdown;
  /** True when this run counted for the daily board (first submitted attempt of the day). */
  dailyOfficial: boolean;
  /** True when this beat the player's previous best score on this level. */
  personalBest: boolean;
  /** Current global rank (by score) on this level after the submission. */
  rank: number | null;
}

/** 409 body when `claimedScore` differs from the server re-simulation. */
export interface ScoreMismatchBody extends ErrorBody {
  error: "score_mismatch";
  serverScore: number;
  breakdown: ScoreBreakdown;
}

// ─── Leaderboards ───────────────────────────────────────────────────────────

export type LeaderboardType = "score" | "time" | "saved";
export type LeaderboardScope = "global" | "friends" | "daily";

export interface LeaderboardEntry {
  rank: number;
  player: PlayerPublic;
  runId: string;
  score: number;
  saved: number;
  timeTicks: number;
  stars: number;
  createdAt: string;
}

export interface LeaderboardResponse {
  levelId: string;
  type: LeaderboardType;
  scope: LeaderboardScope;
  entries: LeaderboardEntry[];
  /** The caller's rank and best run (null when unauthenticated or no qualifying run). */
  me: LeaderboardEntry | null;
}

export interface GlobalLeaderboardEntry {
  rank: number;
  player: PlayerPublic;
  total: number;
  levels: number;
}

export interface GlobalLeaderboardResponse {
  entries: GlobalLeaderboardEntry[];
  me: GlobalLeaderboardEntry | null;
}

export interface LeaderboardQuery {
  type?: LeaderboardType;
  scope?: LeaderboardScope;
  limit?: number;
}

// ─── Replays ────────────────────────────────────────────────────────────────

export interface ReplayResponse {
  runId: string;
  levelId: string;
  simVersion: number;
  inputs: string;
  ticks: number;
  rewinds: number;
  perks: string[];
  mods: SimMod[];
  /** Derived from `perks` by the server (informational). */
  perkMult: number;
  player: PlayerPublic;
  score: number;
  saved: number;
  timeTicks: number;
  stars: number;
  createdAt: string;
}

// ─── Daily ──────────────────────────────────────────────────────────────────

export interface MutatorInfo {
  id: string;
  name: string;
  desc: string;
}

export interface DailyResponse {
  day: number;
  levelId: string;
  name: string;
  mutators: MutatorInfo[];
  /** ISO time when the next daily starts (UTC midnight). */
  endsAt: string;
  /** Present when authenticated: whether the official attempt was already used. */
  attempted?: boolean;
}

// ─── Friends ────────────────────────────────────────────────────────────────

export interface FollowResponse {
  following: boolean;
}

export interface PlayerSearchResult extends PlayerPublic {
  following: boolean;
}

export interface PlayerSearchResponse {
  players: PlayerSearchResult[];
}

// ─── User levels (UGC) ──────────────────────────────────────────────────────

export interface PublishLevelRequest {
  name: string;
  level: LevelJSON;
  /**
   * The author's clearing replay, recorded WITHOUT perks or skill-tree mods (vanilla rules),
   * so every player can clear it. Publishing requires saved >= saveQuota on re-sim.
   */
  replay: { inputs: string; ticks: number };
}

export type LevelSort = "new" | "top" | "featured";

export interface UserLevelSummary {
  /** `ugc-<n>`; usable directly as a `levelId` for runs and leaderboards. */
  id: string;
  name: string;
  author: PlayerPublic;
  likes: number;
  plays: number;
  featured: boolean;
  createdAt: string;
  likedByMe?: boolean;
}

export interface UserLevelDetail extends UserLevelSummary {
  level: LevelJSON;
  /** The author's verified clear, playable as a ghost. */
  replay: { simVersion: number; inputs: string; ticks: number };
}

export interface LevelListResponse {
  levels: UserLevelSummary[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface PublishLevelResponse {
  level: UserLevelSummary;
}

export interface LikeResponse {
  liked: boolean;
  likes: number;
}

export interface PlayResponse {
  plays: number;
}

// ─── Achievements ───────────────────────────────────────────────────────────

export interface AchievementsRequest {
  ids: string[];
}

export interface AchievementsResponse {
  /** Ids newly unlocked by this call. */
  added: string[];
  achievements: Achievement[];
}

// ─── Misc ───────────────────────────────────────────────────────────────────

export interface HealthResponse {
  ok: true;
  simVersion: number;
  db: "pglite" | "postgres";
  time: string;
}
