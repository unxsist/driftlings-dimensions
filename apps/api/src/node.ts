import { serve, type HttpBindings } from "@hono/node-server";
import { contextOf, createApp } from "./app";
import { loadConfig } from "./config";
import type { GameRules } from "./game";
import { migrate } from "./db";
import { blobsDir, dbPath, loadGameRules, openDb, readEnv, readMigrations } from "./adapters/nodeEnv";
import { fsBlobs } from "./adapters/fsBlobs";
import { consoleMailer, resendMailer, type Mailer } from "./mail";
import { maintain } from "./maintenance";

/**
 * The local server: `pnpm dev:api`. SQLite in apps/api/data/driftlings.sqlite, thumbnails in
 * apps/api/data/blobs, settings from apps/api/.env (see .env.example). Without a mail provider,
 * magic links are printed here.
 */
const env = readEnv();
const config = loadConfig(env);
const db = openDb(env);
const applied = await migrate(db, readMigrations());
let game: GameRules;
try {
  game = await loadGameRules(env);
} catch (e) {
  console.error(`\n${(e as Error).message}\n`);
  process.exit(1);
}

let mailer: Mailer | null = null;
if (env.RESEND_API_KEY) mailer = resendMailer(env.RESEND_API_KEY, env.MAIL_FROM || "Driftlings <onboarding@resend.dev>");
else if (env.MAIL !== "off") mailer = consoleMailer();

const deps = {
  db,
  blobs: fsBlobs(blobsDir(env)),
  game,
  mailer,
  config,
  clientIp: (c: { env: unknown }) => (c.env as HttpBindings | undefined)?.incoming?.socket?.remoteAddress,
};
const app = createApp(deps);
const port = Number(env.PORT || 8787);
const hostname = env.HOST || "127.0.0.1";

serve({ fetch: app.fetch, port, hostname }, () => {
  const on = (b: boolean) => (b ? "on" : "off");
  console.log(
    [
      `Driftlings API on http://${hostname}:${port}`,
      `  database   ${dbPath(env)}${applied.length ? ` (applied ${applied.join(", ")})` : ""}`,
      `  rules      ${game.label} (sim ${game.simVersion})${game.label === "fake" ? "  ← stand-in: never expose this publicly" : ""}`,
      `  sign-in    email ${on(!!mailer)}${mailer ? ` (${mailer.label})` : ""}, google ${on(!!config.google)}, discord ${on(!!config.discord)}`,
      `  links to   ${config.publicUrl}  (the game at ${config.appUrl})`,
    ].join("\n"),
  );
});

// Hot scores and expired rows, now and every few minutes.
const ctx = contextOf(deps);
const every = Math.max(1, Number(env.HOT_INTERVAL_MIN || 10)) * 60_000;
const tidy = () => maintain(ctx).catch((e) => console.error("maintenance:", e));
void tidy();
setInterval(tidy, every).unref();
