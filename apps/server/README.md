# @lr/server

Backend for Driftlings: Bun + Hono + Drizzle on Postgres (PGlite by default).
Every submitted run is re-simulated server-side with `@lr/sim`'s `runReplay` in a Bun Worker pool.
Only the server-computed score is stored.

## Run

```bash
pnpm install                  # from the repo root
pnpm dev:server               # = bun --watch src/index.ts, on http://localhost:8787
bun src/index.ts              # or: pnpm --filter @lr/server start
bun test                      # in apps/server (uses in-memory PGlite)
npx tsc --noEmit -p apps/server
```

**PGlite (default):** zero setup. Data is persisted to `apps/server/data/pglite/` (gitignored).
Delete that folder to reset.

**Postgres:** set `DATABASE_URL=postgres://user:pass@host:5432/db`. The postgres-js driver is used.

Tables are created on startup with an idempotent `CREATE TABLE IF NOT EXISTS` bootstrap
(`BOOTSTRAP_SQL` in `src/db/schema.ts`, kept in sync with the Drizzle tables in the same file).

## Env vars

| Var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Listen port |
| `DATABASE_URL` | unset | Use Postgres instead of PGlite |
| `PGLITE_DIR` | `apps/server/data/pglite` | PGlite data dir (`memory://` for ephemeral) |
| `CLIENT_ORIGIN` | unset | Extra CORS origins, comma separated (`http://localhost:5173` is always allowed) |
| `PUBLIC_URL` | `http://localhost:$PORT` | Public server URL, used for OAuth `redirect_uri` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | unset | GitHub OAuth (501 when missing) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | unset | Google OAuth |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | unset | Discord OAuth |
| `VERIFY_WORKERS` | 2-4 (CPU based) | Replay verification worker count |
| `VERIFY_TIMEOUT_MS` | `5000` | Max wall time per re-simulation |
| `TRUST_PROXY` | unset | `1` to trust `X-Forwarded-For` for per-IP rate limits |

## Endpoints

Auth is `Authorization: Bearer <token>`. Errors are `{error, message, ...}` JSON.
The shared request/response types live in `packages/net/src/types.ts`.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | – | `{ok, simVersion, db, time}` |
| POST | `/api/auth/anon` | – | Creates a player ("Brave Tumbler #4821") and returns `{player, token}` |
| GET | `/api/auth/:provider/start?token=&redirect=` | query/header | github, google or discord. Redirects to the provider (501 if not configured) |
| GET | `/api/auth/:provider/callback` | – | Links the provider to the anon player, or logs into an existing linked account. Redirects to `redirect#lr_token=…` |
| GET | `/api/me` | required | Player, achievements and following list |
| PATCH | `/api/me` | required | `{name}`: 3-24 chars, profanity filter |
| POST | `/api/runs` | required | `{levelId, simVersion, inputs(base64), ticks, rewinds, perks, mods, claimedScore, daily?}`. Re-simulated; returns 409 `{serverScore}` on a mismatch |
| GET | `/api/replays/:runId` | – | Inputs, ticks, perks and mods for ghost playback |
| GET | `/api/leaderboards/global?limit=` | optional | Sum of best campaign scores per player |
| GET | `/api/leaderboards/:levelId?type=score\|time\|saved&scope=global\|friends\|daily&limit=50` | optional (friends: required) | Best run per player, ranked, plus `me` |
| GET | `/api/daily` | optional | `{day, levelId, name, mutators, endsAt, attempted?}` |
| POST/DELETE | `/api/follow/:playerId` | required | Follow or unfollow |
| GET | `/api/players/search?q=` | optional | Name search (up to 20 results), with a `following` flag |
| POST | `/api/levels` | required | `{name, level: LevelJSON, replay: {inputs, ticks}}`. Needs a verified vanilla clear (saved >= quota) |
| GET | `/api/levels?sort=new\|top\|featured&page=` | optional | 20 per page |
| GET | `/api/levels/:id` | optional | `ugc-<n>` or `<n>`. Full LevelJSON plus the author's replay |
| POST | `/api/levels/:id/like` | required | Toggle |
| POST | `/api/levels/:id/play` | required | Increments plays (throttled per player) |
| POST | `/api/achievements` | required | `{ids: string[]}`, idempotent; returns `{added, achievements}` |

Level ids for runs and leaderboards are campaign ids (`meadow-3`), `daily-<day>` or `ugc-<n>`.

## Anti-cheat notes

- Guards run before the sim: at most 32 KB and 4000 decoded inputs, ticks no greater than the level time limit, every input validated (skill, lemming index, snap). Each re-sim has a worker timeout (the worker is killed and respawned).
- `perks` are filtered to known perk ids (max 3), and `runReplay` derives the multiplier, sim mods and gem value from them. `mods` are filtered to `SIM_MODS`, and `rewinds` is clamped to 0-20.
- Daily: only the first submitted attempt on the day itself is `daily_official` (enforced by a partial unique index). Later attempts, and runs for past days, are practice.
- UGC publishing re-simulates the author's replay with no perks and no mods. The level JSON is validated field by field (max 64x48x64, ≤100 lemmings, 512 KB body) and stored sanitized.
- Rate limits are in-memory token buckets (per player, and per IP for anon signups). They are single-process only.
