/**
 * The community API's contract: every request and response the game and the server exchange.
 * The server (`apps/api`) and the game's net client (`apps/game/src/v2/net`) both build on these.
 *
 * Conventions:
 * - Every path starts with `/api`, except the share page `/l/:code`.
 * - Auth is a bearer token (`Authorization: Bearer <token>`); no cookies.
 * - Times are milliseconds since the epoch.
 * - Errors come back as `ApiErrorBody` with a matching HTTP status.
 */

/* ------------------------------------------------------------------ limits */

/** Hard limits the server enforces (the client can check them first for friendlier errors). */
export const LIMITS = {
  /** Largest `POST /api/runs` body, in bytes. */
  runBody: 64 * 1024,
  /** Largest `POST /api/levels` body, in bytes. */
  levelBody: 256 * 1024,
  /** Largest thumbnail upload, in bytes (WebP or PNG). */
  thumbBytes: 200 * 1024,
  /** Player names: length after trimming. */
  nameMin: 3,
  nameMax: 24,
  /** Level titles (the spec's `name`) and blurbs (`meta.about`). */
  titleMin: 1,
  titleMax: 48,
  aboutMax: 600,
  hintMax: 240,
  authorMax: 40,
  /** A report's free-text note. */
  reportNoteMax: 500,
  /** Publishes per player per day, and per network address per day. */
  publishPerDay: 5,
  publishPerIpPerDay: 20,
  /** Leaderboard rows per request (`limit`), and the default. */
  leaderboardMax: 100,
  leaderboardDefault: 10,
  /** Rows either side of the player in `around=me`. */
  aroundSpan: 2,
  /** Campaign boards (overall, per world): rows per request (`limit`), and the default. */
  standingsMax: 100,
  standingsDefault: 20,
  /** Level cards per page. */
  pageSize: 24,
  /** Outer caps on a spec's shape (levels3's `validate` and its CAPS hold the real rules). */
  specNodes: 200,
  specEdges: 400,
  specDepth: 10,
  specString: 500,
  specArray: 1000,
  /** Magic links and one-time auth codes. */
  magicLinkMinutes: 15,
  authCodeMinutes: 5,
  /** Play statistics: the largest `POST /api/events` body in bytes, and events per batch. */
  eventBody: 32 * 1024,
  eventsPerBatch: 100,
} as const;

/* ------------------------------------------------------------------ errors */

/**
 * Machine-readable error codes:
 * - bad_request: the body or query isn't the expected shape.
 * - too_large: the body is over its limit (413).
 * - unauthorized: no valid bearer token (401).
 * - forbidden: signed in, but not allowed (403), e.g. not the author, not an admin.
 * - banned: this player is banned from writing (403).
 * - not_found: no such thing, or not visible to you (404).
 * - rate_limited: too many requests; see `retryAfter` (429).
 * - quota: the daily publish quota is used up; see `retryAfter` (429).
 * - sim_outdated: the client's simulation version differs from the server's (409): update the game.
 * - level_mismatch: the client's level fingerprint differs from the server's copy (409).
 * - score_mismatch: the server re-ran the replay and got a different result (409).
 * - bad_replay: the replay doesn't decode, isn't seed 1, or runs past the level's time (400).
 * - run_unfinished: the replay stops before the level is over, or runs on past its end (400).
 * - invalid_level: the level spec has errors; see `problems` (422).
 * - not_cleared: the author's replay doesn't reach the level's quota (422).
 * - profanity: a name, title or text contains words we don't allow (422).
 * - bad_name: a player name breaks the rules (422).
 * - name_taken: another player has that name (409).
 * - already_reported: this player has reported this level already (409).
 * - bad_image: a thumbnail isn't a WebP or PNG (415); too big is too_large (413).
 * - bad_link: a magic link or auth code is unknown, used or expired (400).
 * - provider_unavailable: that sign-in provider isn't configured on this server (404).
 * - provider_failed: the provider refused or failed the exchange (502).
 * - server_error: something went wrong on our side (500).
 */
export type ApiErrorCode =
  | "bad_request" | "too_large" | "unauthorized" | "forbidden" | "banned" | "not_found"
  | "rate_limited" | "quota" | "sim_outdated" | "level_mismatch" | "score_mismatch" | "bad_replay" | "run_unfinished"
  | "invalid_level" | "not_cleared" | "profanity" | "bad_name" | "name_taken" | "already_reported"
  | "bad_image" | "bad_link" | "provider_unavailable" | "provider_failed" | "server_error";

/**
 * What a problem is about, to jump to it in the editor: a node (by name), an edge (by index in
 * `spec.edges`), a placed prop (by index), a beacon (by name), or a field of the spec such as
 * "name" or "meta.about" (the server's own shape and word checks).
 */
export interface ProblemTarget {
  node?: string;
  edge?: number;
  prop?: number;
  beacon?: string;
  field?: string;
}

/** A friendly problem with a level (levels3's `validate`, or the server's shape and word checks). */
export interface Problem {
  /** Stable, for code: "exit-many", "unreachable", "shape", "words", … */
  code: string;
  /** Errors stop a level being published; warnings and notes don't. */
  level: "error" | "warn" | "info";
  /** levels3's message key and what fills it (the game says it in the player's language); absent for the server's own checks. */
  msg?: string;
  params?: Record<string, string | number>;
  /** The problem in English. */
  text: string;
  target?: ProblemTarget;
}

export interface ApiErrorBody {
  error: ApiErrorCode;
  message: string;
  problems?: Problem[];
  /** Seconds until trying again makes sense (rate_limited, quota). */
  retryAfter?: number;
  /** sim_outdated: the server's simulation version. */
  simVersion?: string;
}

/* ------------------------------------------------------------------ players and auth */

export type Provider = "email" | "google" | "discord";
export type Role = "player" | "admin";

export interface Player {
  id: string;
  name: string;
  role: Role;
  createdAt: number;
  /** Signed in with at least one provider (not only this device's anonymous token). */
  linked: boolean;
  /** A moderator has stopped this player posting (runs, levels, likes, reports). */
  banned: boolean;
}

export interface Identity {
  provider: Provider;
  /** The address the provider told us, if any. */
  email: string | null;
}

/** `POST /api/auth/anon` (no body). */
export interface AnonResponse {
  token: string;
  player: Player;
}

/** `GET /api/me`. */
export interface MeResponse {
  player: Player;
  identities: Identity[];
}

/** `PATCH /api/me`. */
export interface RenameRequest {
  name: string;
}
export type RenameResponse = MeResponse;

/** `GET /api/auth/providers`: which sign-in options this server has switched on. */
export interface ProvidersResponse {
  email: boolean;
  google: boolean;
  discord: boolean;
}

/** `POST /api/auth/email/start`. The link arrives by mail and leads back to `redirect#auth=<code>`. */
export interface EmailStartRequest {
  email: string;
  /** A path in the game to come back to (default "/"). */
  redirect?: string;
}
export interface EmailStartResponse {
  sent: true;
}

/** `POST /api/auth/oauth/:provider`: send the player to `url`; they come back at `redirect#auth=<code>`. */
export interface OAuthStartRequest {
  redirect?: string;
}
export interface OAuthStartResponse {
  url: string;
}

/** `POST /api/auth/redeem`: swap the one-time code from `#auth=<code>` for a session. */
export interface RedeemRequest {
  code: string;
}
export interface RedeemResponse {
  token: string;
  player: Player;
  /** This device's anonymous player was folded into the signed-in one. */
  merged: boolean;
}

/** `POST /api/auth/logout`. */
export interface LogoutResponse {
  ok: true;
}

/** `GET /api/health`: the client probes this to decide whether the community is reachable. */
export interface HealthResponse {
  ok: true;
  simVersion: string;
  /** Which simulation rules verify runs ("pathsim", or "fake" on a dev stand-in). */
  rules: string;
  time: number;
}

/* ------------------------------------------------------------------ runs and leaderboards */

/** `c:<campaign file>` (e.g. `c:first-steps`) or `u:<level code>` (e.g. `u:7K3M9QXA`). */
export type LevelKey = `c:${string}` | `u:${string}`;

export interface ClaimedResult {
  saved: number;
  score: number;
  ticks: number;
}

/** `POST /api/runs`. */
export interface RunRequest {
  levelKey: LevelKey;
  /** pathsim's `encodeReplay` string, played with seed 1. */
  replay: string;
  claimed: ClaimedResult;
  /** `String(SIM_VERSION)` from pathsim. */
  simVersion: string;
  /** pathsim's `fingerprint` of the compiled level the run was played on. */
  fingerprint: string;
}

export interface BestScore {
  score: number;
  ticks: number;
  saved: number;
  at: number;
}

export interface RunResponse {
  /** The run reached the quota (only cleared runs are ranked). */
  passed: boolean;
  /** The server's score for this run. */
  score: number;
  /** This run beat the player's previous best. */
  improved: boolean;
  /** The player's best on this level, and its rank (null if they have no cleared run yet). */
  best: BestScore | null;
  rank: number | null;
  /** How many players are on the board. */
  total: number;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  name: string;
  score: number;
  ticks: number;
  saved: number;
}

/** `GET /api/leaderboard/:levelKey?limit=&around=me`. */
export interface LeaderboardResponse {
  levelKey: LevelKey;
  total: number;
  top: LeaderboardEntry[];
  /** The signed-in player's row (when they're on the board). */
  me?: LeaderboardEntry;
  /** With `around=me`: a few rows either side of the player. */
  around?: LeaderboardEntry[];
}

/** `GET /api/replays/:levelKey/:playerId`: a ranked run to watch. */
export interface ReplayResponse {
  levelKey: LevelKey;
  playerId: string;
  name: string;
  replay: string;
  simVersion: string;
  fingerprint: string;
  score: number;
  ticks: number;
  saved: number;
}

/* ------------------------------------------------------------------ community levels */

export type World = "meadow" | "crystal" | "cloud" | "mushroom"
  // Coral Cove.
  | "cove";
export const WORLDS: readonly World[] = ["meadow", "crystal", "cloud", "mushroom",
  "cove",
];

export type LevelStatus = "live" | "hidden" | "removed";
export type LevelTab = "new" | "top" | "hot" | "featured" | "mine";

/** How players fare on a level, from its clear rate (null until enough have tried). */
export type Difficulty = "gentle" | "tricky" | "tough";

export interface LevelCard {
  code: string;
  title: string;
  author: { id: string; name: string };
  world: World;
  likes: number;
  plays: number;
  clears: number;
  /** clears / plays once at least a handful have played, else null. */
  clearRate: number | null;
  difficulty: Difficulty | null;
  /** A path under the API (`/api/thumbs/<key>`), or null. */
  thumb: string | null;
  featured: boolean;
  publishedAt: number;
  /** Only shown to the author and admins (everyone else only ever sees live levels). */
  status?: LevelStatus;
}

/** `GET /api/levels?tab=&q=&world=&cursor=`. */
export interface LevelListResponse {
  levels: LevelCard[];
  /** Pass back as `cursor` for the next page; null at the end. */
  next: string | null;
}

/** `GET /api/levels/:code`. */
export interface LevelDetailResponse {
  level: LevelCard & { about: string; status: LevelStatus; reviewed: boolean };
  /** The level as written (levels3's `LevelSpec`). */
  spec: unknown;
  /** The compiled path level the server verifies against (pathsim's `PathLevel`). */
  compiled: unknown;
  fingerprint: string;
  simVersion: string;
  authorScore: number;
  myLike: boolean;
  myBest: BestScore | null;
}

/** `POST /api/levels`. */
export interface PublishRequest {
  spec: unknown;
  /** The author's clear: it must reach the quota. */
  replay: string;
  claimed: ClaimedResult;
  simVersion: string;
}
export interface PublishResponse {
  code: string;
  /** The share link path (`/l/<code>`). */
  url: string;
  fingerprint: string;
}

/** `PUT /api/levels/:code/thumb` with a raw WebP or PNG body. */
export interface ThumbResponse {
  thumb: string;
}

/** `POST /api/levels/:code/like` toggles the like. */
export interface LikeResponse {
  liked: boolean;
  likes: number;
}

/** `POST /api/levels/:code/play`. */
export interface PlayRequest {
  cleared: boolean;
}
export interface PlayResponse {
  plays: number;
  clears: number;
}

export type ReportReason = "rude" | "spam" | "broken" | "copied" | "other";
export const REPORT_REASONS: readonly ReportReason[] = ["rude", "spam", "broken", "copied", "other"];

/** `POST /api/levels/:code/report`. */
export interface ReportRequest {
  reason: ReportReason;
  note?: string;
}
export interface ReportResponse {
  reported: true;
  /** The level is now hidden until a moderator looks at it. */
  hidden: boolean;
}

/** `DELETE /api/levels/:code`. */
export interface DeleteLevelResponse {
  status: "removed";
}

/* ------------------------------------------------------------------ moderation (admins) */

export type ReportStatus = "open" | "dismissed" | "actioned";

export interface ReportView {
  id: number;
  reason: ReportReason;
  note: string;
  reporter: { id: string; name: string };
  status: ReportStatus;
  createdAt: number;
}

/** `GET /api/mod/queue`: hidden levels, and levels with open reports. */
export interface ModQueueResponse {
  levels: (LevelCard & { about: string; status: LevelStatus; reviewed: boolean; reports: ReportView[] })[];
}

export type ModLevelAction = "restore" | "remove" | "feature" | "unfeature" | "review";
export type ModPlayerAction = "ban" | "unban";

/** `POST /api/mod/levels/:code`. */
export interface ModLevelRequest {
  action: ModLevelAction;
  note?: string;
}
/** `POST /api/mod/players/:id`. */
export interface ModPlayerRequest {
  action: ModPlayerAction;
  note?: string;
}
export interface ModResponse {
  ok: true;
}

export interface ModActionView {
  id: number;
  actor: { id: string; name: string } | null;
  action: string;
  target: string;
  note: string;
  at: number;
}

/** `GET /api/mod/actions`: the moderation log, newest first. */
export interface ModActionsResponse {
  actions: ModActionView[];
}

/** `POST /api/mod/recompute`: refresh every live level's hot score. */
export interface RecomputeResponse {
  updated: number;
}

/* ------------------------------------------------------------------ campaign boards */

/**
 * A campaign board over many levels: every campaign level (`overall`) or one world's. Players
 * rank by stars first (each level counts up to 3, from their best verified run), then by their
 * total best score, then by who got there first. Stars make every level count the same; score
 * alone would favour the big levels, and grinding one level over playing them all.
 */
export type StandingScope = "overall" | `world:${World}`;

export interface StandingEntry {
  rank: number;
  playerId: string;
  name: string;
  /** Stars from the player's best verified runs on the board's levels. */
  stars: number;
  /** The sum of those runs' scores (breaks ties on stars). */
  score: number;
  /** Levels the player has a verified clear on. */
  levels: number;
}

/** `GET /api/standings/overall` and `GET /api/standings/world/:world` (`?limit=&around=me`). */
export interface StandingsResponse {
  scope: StandingScope;
  /** The campaign levels the board counts, and the most stars they hold. */
  levels: number;
  maxStars: number;
  /** Players on the board. */
  total: number;
  top: StandingEntry[];
  /** The signed-in player's row (when they're on the board). */
  me?: StandingEntry;
  /** With `around=me`: a few rows either side of the player. */
  around?: StandingEntry[];
}

/** A campaign level as the boards list it: its world, its English name (the game says it in the player's language), who's on it. */
export interface StandingLevel {
  key: LevelKey;
  world: World;
  name: string;
  /** Players on the level's board. */
  players: number;
  /** The signed-in player's place on it. */
  me?: { rank: number; score: number };
}

/** `GET /api/standings`: every campaign board at a glance, with the signed-in player's places. */
export interface StandingsIndexResponse {
  /** In campaign order. */
  levels: StandingLevel[];
  worlds: { world: World; levels: number; players: number; me?: { rank: number; stars: number } }[];
  overall: { levels: number; players: number; me?: { rank: number; stars: number; score: number } };
}

/* ------------------------------------------------------------------ play statistics */

/**
 * Anonymous play statistics, sent by the game unless the player switched them off (Settings) or
 * their browser asks not to be tracked. No account, no address, no cookies: an install is a
 * random id kept in the game's localStorage, forgotten when statistics are switched off.
 */
export type StatPage = "menu" | "galaxy" | "play" | "create" | "hub";
export const STAT_PAGES: readonly StatPage[] = ["menu", "galaxy", "play", "create", "hub"];
/** desktop: a mouse or trackpad; tablet: a touch screen at least 600 px on its short side; touch: a smaller touch screen. */
export type StatDevice = "desktop" | "tablet" | "touch";
export const STAT_DEVICES: readonly StatDevice[] = ["desktop", "tablet", "touch"];
/** The browser's family (never its version). */
export type StatBrowser = "chrome" | "edge" | "firefox" | "safari" | "samsung" | "opera" | "other";
export const STAT_BROWSERS: readonly StatBrowser[] = ["chrome", "edge", "firefox", "safari", "samsung", "opera", "other"];
export type StatRenderer = "webgpu" | "webgl" | "none";
export const STAT_RENDERERS: readonly StatRenderer[] = ["webgpu", "webgl", "none"];
export type StatPreset = "low" | "medium" | "high" | "ultra" | "custom";
export const STAT_PRESETS: readonly StatPreset[] = ["low", "medium", "high", "ultra", "custom"];
/** The window's width in CSS px, bucketed (each id is its bucket's lower edge). */
export type StatScreen = "0" | "768" | "1024" | "1366" | "1920" | "2560";
export const STAT_SCREENS: readonly StatScreen[] = ["0", "768", "1024", "1366", "1920", "2560"];

/** `t` is the client's clock (ms) when it happened; the server corrects it by the batch's `at`. */
export type StatEvent =
  /** A new session began (nothing for 30 minutes before). */
  | { k: "session"; t: number }
  /** Once per session, once the game knows its renderer (or on a page without one). */
  | { k: "env"; t: number; device: StatDevice; browser: StatBrowser; renderer: StatRenderer; preset: StatPreset; lang: string; screen: StatScreen }
  | { k: "page"; t: number; page: StatPage }
  /** The page was hidden or closed, after `secs` on it. */
  | { k: "leave"; t: number; page: StatPage; secs: number }
  /** A level started (`c:<file>` or `u:<code>`). */
  | { k: "start"; t: number; level: string }
  /** A run ended, after `secs` of game time. */
  | { k: "finish"; t: number; level: string; passed: boolean; stars: number; secs: number }
  /** Left a level mid-run. */
  | { k: "quit"; t: number; level: string; secs: number }
  /** Started the level again (mid-run, or after the end). */
  | { k: "restart"; t: number; level: string; secs: number }
  /** Frames per second over the last half minute or so of a page with a 3D view. */
  | { k: "fps"; t: number; fps: number; preset: StatPreset; page: StatPage };

export type StatKind = StatEvent["k"];

/** `POST /api/events` (any content type: beacons send text/plain). Answers 204. */
export interface EventBatch {
  v: 1;
  /** Random ids: 16 to 40 of A–Z a–z 0–9 _ -. */
  install: string;
  session: string;
  /** The client's clock when it sent the batch. */
  at: number;
  events: StatEvent[];
}

/* ------------------------------------------------------------------ owner insights (admins) */

export type InsightRange = "24h" | "7d" | "30d" | "90d";
export const INSIGHT_RANGES: readonly InsightRange[] = ["24h", "7d", "30d", "90d"];

/** A range's time bins: `t` holds each bin's start (ms); every series has one value per bin. */
export interface InsightBins {
  range: InsightRange;
  from: number;
  to: number;
  /** A bin's length in ms (an hour, a day…). */
  bin: number;
  t: number[];
}

/** `GET /api/insights/players?range=`. */
export interface PlayersInsight extends InsightBins {
  kpi: {
    /** Installs active in the range; the new ones (first seen in it); the rest came back. */
    active: number;
    new: number;
    returning: number;
    sessions: number;
    sessionsPerDay: number;
    /** Seconds, or null without sessions. */
    medianSession: number | null;
    /** Installs active in the last 24 hours, 7 days and 30 days (as of now). */
    dau: number;
    wau: number;
    mau: number;
  };
  series: { active: number[]; new: number[]; returning: number[]; sessions: number[] };
  /** Weekly and monthly actives by day (from the daily roll-ups), when the range is in days. */
  trend: { t: number[]; wau: number[]; mau: number[] } | null;
  /**
   * Day-1 and day-7 return: of the installs first seen on a day, the share seen again exactly one
   * (seven) days later, over the cohorts of the last `days` days (at least 14).
   */
  retention: {
    days: number;
    d1: number | null;
    d7: number | null;
    cohorts: { day: number; size: number; d1: number | null; d7: number | null }[];
  };
}

/** One campaign level in the funnel. */
export interface FunnelLevel {
  key: string;
  world: World;
  name: string;
  /** Installs that first started the level in the range; how many of them cleared it, and with 3 stars. */
  started: number;
  finished: number;
  three: number;
  /** Events in the range. */
  starts: number;
  finishes: number;
  passes: number;
  quits: number;
  restarts: number;
  /** The median game time of a cleared run, in seconds. */
  medianSecs: number | null;
}

/** `GET /api/insights/funnel?range=`. */
export interface FunnelInsight extends InsightBins {
  levels: FunnelLevel[];
  /** Community islands, all together. */
  community: { starts: number; finishes: number; passes: number; quits: number; restarts: number };
}

export type MixDimension = "device" | "browser" | "renderer" | "preset" | "lang" | "screen";
export const MIX_DIMENSIONS: readonly MixDimension[] = ["device", "browser", "renderer", "preset", "lang", "screen"];
/** Frames per second, bucketed: each id is its bucket's lower edge ("lt20" is under 20). */
export type FpsBucket = "lt20" | "20" | "30" | "45" | "55";
export const FPS_BUCKETS: readonly FpsBucket[] = ["lt20", "20", "30", "45", "55"];

/** `GET /api/insights/mix?range=`: who plays on what (sessions), and how smoothly (fps samples). */
export interface MixInsight extends InsightBins {
  sessions: number;
  dims: Record<MixDimension, { k: string; n: number }[]>;
  fps: { preset: string; samples: number; buckets: Record<FpsBucket, number> }[];
}

export type CommunityMetric =
  | "player" | "run" | "verified" | "cleared" | "best" | "mismatch" | "publish" | "play" | "like" | "report" | "hide" | "remove";
export const COMMUNITY_METRICS: readonly CommunityMetric[] = ["player", "run", "verified", "cleared", "best", "mismatch", "publish", "play", "like", "report", "hide", "remove"];

/** `GET /api/insights/community?range=`. */
export interface CommunityInsight extends InsightBins {
  series: Record<CommunityMetric, number[]>;
  totals: Record<CommunityMetric, number>;
  /** As things stand now. */
  now: { players: number; linked: number; islandsLive: number; islandsHidden: number; openReports: number; boardRuns: number };
}

export interface RouteStat {
  route: string;
  n: number;
  n4: number;
  n5: number;
  /** Milliseconds (estimated from latency buckets), or null without requests. */
  p50: number | null;
  p95: number | null;
}

/** `GET /api/insights/health?range=`. */
export interface HealthInsight extends InsightBins {
  series: { n: number[]; n4: number[]; n5: number[]; p50: (number | null)[]; p95: (number | null)[] };
  totals: Omit<RouteStat, "route">;
  routes: RouteStat[];
  db: { bytes: number; freeBytes: number; tables: { name: string; rows: number }[] };
  server: { startedAt: number; uptimeSec: number; simVersion: string; rules: string; version: string; runtime: string };
  /** The latest server errors (5xx), newest first. */
  errors: { at: number; route: string; status: number; code: string; message: string }[];
  /** Refusals (4xx) in the range, by error code. */
  codes: { code: string; n: number }[];
}
