-- Owner insights: anonymous play statistics from the game (POST /api/events), counters the server
-- keeps of what happens on it, and request metrics. Additive only: new tables and indexes, and
-- the new counters filled in once from what the existing tables already know. Nothing existing
-- is altered. Times are milliseconds since the epoch; `day`, `hour` and `minute` count whole UTC
-- days, hours and minutes since the epoch.

-- An install is a random id the game keeps in localStorage (never an account, never an address).
-- Forgotten 90 days after it was last seen.
CREATE TABLE IF NOT EXISTS tm_installs (
  install TEXT PRIMARY KEY,
  first_at INTEGER NOT NULL,
  first_day INTEGER NOT NULL,
  last_day INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tm_installs_first ON tm_installs (first_day);
CREATE INDEX IF NOT EXISTS tm_installs_first_at ON tm_installs (first_at);
CREATE INDEX IF NOT EXISTS tm_installs_last ON tm_installs (last_day);

-- One row per play session (30 idle minutes end one), with its device and settings. Kept 90 days.
CREATE TABLE IF NOT EXISTS tm_sessions (
  session TEXT PRIMARY KEY,
  install TEXT NOT NULL,
  day INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  pages INTEGER NOT NULL DEFAULT 0,
  device TEXT,
  browser TEXT,
  renderer TEXT,
  preset TEXT,
  lang TEXT,
  screen TEXT
);
CREATE INDEX IF NOT EXISTS tm_sessions_day ON tm_sessions (day, install);
CREATE INDEX IF NOT EXISTS tm_sessions_install ON tm_sessions (install, day);
CREATE INDEX IF NOT EXISTS tm_sessions_started ON tm_sessions (started_at, install);
CREATE INDEX IF NOT EXISTS tm_sessions_last ON tm_sessions (last_at, install);

-- The raw events, kept 90 days (the daily roll-ups in stat_daily stay).
CREATE TABLE IF NOT EXISTS tm_events (
  id INTEGER PRIMARY KEY,
  day INTEGER NOT NULL,
  at INTEGER NOT NULL,
  session TEXT NOT NULL,
  kind TEXT NOT NULL,
  page TEXT,
  level TEXT,
  passed INTEGER,
  stars INTEGER,
  secs INTEGER,
  fps INTEGER,
  preset TEXT
);
CREATE INDEX IF NOT EXISTS tm_events_day ON tm_events (day);
CREATE INDEX IF NOT EXISTS tm_events_kind ON tm_events (kind, at, level);

-- How far each install got on each campaign level: when it first started it, first cleared it,
-- and first cleared it with 3 stars (the funnel). Forgotten with the install.
CREATE TABLE IF NOT EXISTS tm_progress (
  install TEXT NOT NULL,
  level TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  three_at INTEGER,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (install, level)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tm_progress_level ON tm_progress (level, started_at);
CREATE INDEX IF NOT EXISTS tm_progress_last ON tm_progress (last_at);

-- Counts by hour: play statistics (page views, level starts, fps buckets, device mix…) and what
-- the server counts itself (runs, plays, likes, reports…). Kept 90 days; stat_daily keeps the days.
CREATE TABLE IF NOT EXISTS stat_hourly (
  metric TEXT NOT NULL,
  hour INTEGER NOT NULL,
  k TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (metric, hour, k)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS stat_hourly_hour ON stat_hourly (hour);

-- Daily roll-ups (maintenance), kept for good: the hourly counts summed, and the numbers only
-- the raw rows can give (actives, new installs, medians, return rates).
CREATE TABLE IF NOT EXISTS stat_daily (
  metric TEXT NOT NULL,
  day INTEGER NOT NULL,
  k TEXT NOT NULL DEFAULT '',
  n REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (metric, day, k)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS stat_daily_day ON stat_daily (day);

-- Requests per route and minute: counts, refusals (4xx), errors (5xx), total milliseconds, and
-- latency buckets (under 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000 ms, and over).
-- Kept two days; api_hours keeps the hours for a year or so.
CREATE TABLE IF NOT EXISTS api_minutes (
  minute INTEGER NOT NULL,
  route TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  n4 INTEGER NOT NULL DEFAULT 0,
  n5 INTEGER NOT NULL DEFAULT 0,
  ms REAL NOT NULL DEFAULT 0,
  h0 INTEGER NOT NULL DEFAULT 0, h1 INTEGER NOT NULL DEFAULT 0, h2 INTEGER NOT NULL DEFAULT 0, h3 INTEGER NOT NULL DEFAULT 0,
  h4 INTEGER NOT NULL DEFAULT 0, h5 INTEGER NOT NULL DEFAULT 0, h6 INTEGER NOT NULL DEFAULT 0, h7 INTEGER NOT NULL DEFAULT 0,
  h8 INTEGER NOT NULL DEFAULT 0, h9 INTEGER NOT NULL DEFAULT 0, h10 INTEGER NOT NULL DEFAULT 0, h11 INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (minute, route)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS api_hours (
  hour INTEGER NOT NULL,
  route TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  n4 INTEGER NOT NULL DEFAULT 0,
  n5 INTEGER NOT NULL DEFAULT 0,
  ms REAL NOT NULL DEFAULT 0,
  h0 INTEGER NOT NULL DEFAULT 0, h1 INTEGER NOT NULL DEFAULT 0, h2 INTEGER NOT NULL DEFAULT 0, h3 INTEGER NOT NULL DEFAULT 0,
  h4 INTEGER NOT NULL DEFAULT 0, h5 INTEGER NOT NULL DEFAULT 0, h6 INTEGER NOT NULL DEFAULT 0, h7 INTEGER NOT NULL DEFAULT 0,
  h8 INTEGER NOT NULL DEFAULT 0, h9 INTEGER NOT NULL DEFAULT 0, h10 INTEGER NOT NULL DEFAULT 0, h11 INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, route)
) WITHOUT ROWID;

-- Server errors (5xx) as they happened, kept 30 days.
CREATE TABLE IF NOT EXISTS api_errors (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  route TEXT NOT NULL,
  status INTEGER NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS api_errors_at ON api_errors (at);

-- The community's history so far, from the tables that already record it, so the charts start
-- at the beginning rather than at this release. (Runs submitted and verified, and plays, are
-- only counted from now on: nothing kept them before.)
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'player', created_at / 3600000, '', COUNT(*) FROM players GROUP BY created_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'publish', published_at / 3600000, '', COUNT(*) FROM levels GROUP BY published_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'like', created_at / 3600000, '', COUNT(*) FROM likes GROUP BY created_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'report', created_at / 3600000, '', COUNT(*) FROM reports GROUP BY created_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'mismatch', created_at / 3600000, '', COUNT(*) FROM run_mismatches GROUP BY created_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'best', created_at / 3600000, '', COUNT(*) FROM best_scores GROUP BY created_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'hide', created_at / 3600000, '', COUNT(*) FROM mod_actions WHERE action = 'auto_hide' GROUP BY created_at / 3600000;
INSERT OR IGNORE INTO stat_hourly (metric, hour, k, n)
  SELECT 'remove', created_at / 3600000, '', COUNT(*) FROM mod_actions WHERE action IN ('remove', 'delete') GROUP BY created_at / 3600000;
