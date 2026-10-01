-- The community backend's first schema. Times are milliseconds since the epoch.

-- Players: everyone starts anonymous (a device token); identities link providers later.
CREATE TABLE players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_lc TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  banned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Bearer sessions: only the SHA-256 of the token is kept.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX sessions_player ON sessions (player_id);

-- Linked sign-ins: email (subject = the address), google and discord (subject = their user id).
CREATE TABLE identities (
  provider TEXT NOT NULL CHECK (provider IN ('email', 'google', 'discord')),
  subject TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  email TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_player ON identities (player_id);

CREATE TABLE magic_links (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  player_id TEXT REFERENCES players(id) ON DELETE CASCADE,
  redirect TEXT NOT NULL DEFAULT '/',
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

-- OAuth round trips in flight (state and the PKCE verifier).
CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  player_id TEXT REFERENCES players(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  verifier TEXT NOT NULL,
  redirect TEXT NOT NULL DEFAULT '/',
  expires_at INTEGER NOT NULL
);

-- One-time codes handed back in `#auth=<code>`, swapped for a session by /api/auth/redeem.
CREATE TABLE auth_codes (
  code_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  merged INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

-- Community levels. `code` is 8 Crockford base32 characters; `compiled` is the path level the
-- server verifies runs against, `fingerprint` its pathsim fingerprint under `sim_version`.
CREATE TABLE levels (
  code TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES players(id),
  title TEXT NOT NULL,
  title_lc TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  world TEXT NOT NULL,
  spec TEXT NOT NULL,
  compiled TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  sim_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'hidden', 'removed')),
  reviewed INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  featured_at INTEGER,
  likes INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  clears INTEGER NOT NULL DEFAULT 0,
  hot REAL NOT NULL DEFAULT 0,
  author_replay TEXT NOT NULL,
  author_score INTEGER NOT NULL,
  thumb_key TEXT,
  ip_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER NOT NULL
);
CREATE INDEX levels_new ON levels (status, published_at);
CREATE INDEX levels_top ON levels (status, likes);
CREATE INDEX levels_hot ON levels (status, hot);
CREATE INDEX levels_featured ON levels (featured, featured_at);
CREATE INDEX levels_author ON levels (author_id);

-- Search over title, blurb and author name, kept in step by triggers.
CREATE VIRTUAL TABLE levels_fts USING fts5 (
  code UNINDEXED,
  title,
  about,
  author,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER levels_fts_insert AFTER INSERT ON levels BEGIN
  INSERT INTO levels_fts (code, title, about, author)
  VALUES (new.code, new.title, new.about, (SELECT name FROM players WHERE id = new.author_id));
END;

CREATE TRIGGER levels_fts_update AFTER UPDATE OF title, about, author_id ON levels BEGIN
  DELETE FROM levels_fts WHERE code = old.code;
  INSERT INTO levels_fts (code, title, about, author)
  VALUES (new.code, new.title, new.about, (SELECT name FROM players WHERE id = new.author_id));
END;

CREATE TRIGGER levels_fts_delete AFTER DELETE ON levels BEGIN
  DELETE FROM levels_fts WHERE code = old.code;
END;

CREATE TRIGGER levels_fts_author AFTER UPDATE OF name ON players BEGIN
  UPDATE levels_fts SET author = new.name WHERE code IN (SELECT code FROM levels WHERE author_id = new.id);
END;

CREATE TABLE likes (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  level_code TEXT NOT NULL REFERENCES levels(code) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, level_code)
);
CREATE INDEX likes_level ON likes (level_code);

-- Who has played a community level (and cleared it): one row per player and level.
CREATE TABLE plays (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  level_code TEXT NOT NULL REFERENCES levels(code) ON DELETE CASCADE,
  cleared INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, level_code)
);
CREATE INDEX plays_level ON plays (level_code, cleared);

-- Each player's best verified clear per level: `c:<campaign file>` or `u:<code>`. Rows for an
-- older fingerprint (the level or the sim changed) drop off the board and are replaced.
CREATE TABLE best_scores (
  level_key TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  ticks INTEGER NOT NULL,
  saved INTEGER NOT NULL,
  replay TEXT NOT NULL,
  sim_version TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (level_key, player_id)
);
CREATE INDEX best_scores_board ON best_scores (level_key, fingerprint, score DESC, ticks ASC, created_at ASC);
CREATE INDEX best_scores_player ON best_scores (player_id);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level_code TEXT NOT NULL REFERENCES levels(code) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
  created_at INTEGER NOT NULL,
  UNIQUE (level_code, reporter_id)
);
CREATE INDEX reports_open ON reports (status, level_code);
CREATE INDEX reports_reporter ON reports (reporter_id);

-- Every moderation step (and every automatic hide), for the record.
CREATE TABLE mod_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT REFERENCES players(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('level', 'player')),
  target TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX mod_actions_time ON mod_actions (created_at);

-- Runs whose claimed result the server couldn't reproduce (bugs, old clients, or cheats).
CREATE TABLE run_mismatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id TEXT REFERENCES players(id) ON DELETE SET NULL,
  level_key TEXT NOT NULL,
  claimed TEXT NOT NULL,
  actual TEXT NOT NULL,
  sim_version TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  replay TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Fixed-window counters for rate limits and daily quotas: `day` is the window's index.
CREATE TABLE quotas (
  key TEXT NOT NULL,
  day INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (key, day)
);
CREATE INDEX quotas_expiry ON quotas (expires_at);
