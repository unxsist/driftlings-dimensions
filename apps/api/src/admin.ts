import { migrate } from "./db";
import { openDb, readEnv, readMigrations } from "./adapters/nodeEnv";

/**
 * Make a player a moderator: `pnpm --filter @driftlings/api admin <player name or id>`.
 * `--revoke` turns them back into a player. Works on the local database (DB_PATH).
 */
const args = process.argv.slice(2);
const revoke = args.includes("--revoke");
const who = args.filter((a) => a !== "--revoke").join(" ").trim();
if (!who) {
  console.error("usage: pnpm --filter @driftlings/api admin <player name or id> [--revoke]");
  process.exit(2);
}
const db = openDb(readEnv());
await migrate(db, readMigrations());
const player = await db.get<{ id: string; name: string; role: string }>("SELECT id, name, role FROM players WHERE name_lc = ? OR id = ?", who.toLowerCase(), who);
if (!player) {
  console.error(`No player called "${who}". Names are as shown in the game's settings (Account).`);
  process.exit(1);
}
const role = revoke ? "player" : "admin";
await db.batch([
  { sql: "UPDATE players SET role = ? WHERE id = ?", params: [role, player.id] },
  { sql: "INSERT INTO mod_actions (actor_id, action, target_kind, target, note, created_at) VALUES (NULL, ?, 'player', ?, 'admin script', ?)", params: [revoke ? "revoke_admin" : "make_admin", player.id, Date.now()] },
]);
console.log(`${player.name} (${player.id}) is now ${role === "admin" ? "a moderator" : "a player"}.`);
db.close();
