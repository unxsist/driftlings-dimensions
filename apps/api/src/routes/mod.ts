import { Hono } from "hono";
import type { ModActionsResponse, ModLevelAction, ModPlayerAction, ModQueueResponse, ModResponse, RecomputeResponse, ReportView } from "@driftlings/net";
import type { AppEnv } from "../context";
import { sql, type Stmt } from "../db";
import { needAdmin } from "../guards";
import { badRequest, notFound, readJson, str } from "../http";
import { LEVEL_SELECT, cardOf, codeParam, levelByCode, recomputeHot, type LevelWithAuthor } from "../levelStore";
import { forgetStandings } from "../standings";

/** Moderation, for admins: the queue, level and player actions, the log. */
export const mod = new Hono<AppEnv>();

const SMALL = 4 * 1024;
const LEVEL_ACTIONS: readonly ModLevelAction[] = ["restore", "remove", "feature", "unfeature", "review"];
const PLAYER_ACTIONS: readonly ModPlayerAction[] = ["ban", "unban"];

const logAction = (actor: string, action: string, kind: "level" | "player", target: string, note: string, at: number) =>
  sql("INSERT INTO mod_actions (actor_id, action, target_kind, target, note, created_at) VALUES (?, ?, ?, ?, ?, ?)", actor, action, kind, target, note, at);

mod.get("/api/mod/queue", async (c) => {
  const ctx = c.get("ctx");
  needAdmin(c);
  const rows = await ctx.db.all<LevelWithAuthor>(
    `${LEVEL_SELECT} WHERE l.status = 'hidden' OR l.code IN (SELECT level_code FROM reports WHERE status = 'open')
     ORDER BY l.updated_at DESC LIMIT 100`,
  );
  const out: ModQueueResponse = { levels: [] };
  for (const r of rows) {
    const reports = await ctx.db.all<{ id: number; reason: string; note: string; reporter_id: string; name: string; status: string; created_at: number }>(
      `SELECT r.*, p.name FROM reports r JOIN players p ON p.id = r.reporter_id WHERE r.level_code = ? ORDER BY r.created_at DESC LIMIT 50`,
      r.code,
    );
    out.levels.push({
      ...cardOf(r, true),
      about: r.about,
      status: r.status,
      reviewed: r.reviewed === 1,
      reports: reports.map((x): ReportView => ({
        id: x.id, reason: x.reason as ReportView["reason"], note: x.note, reporter: { id: x.reporter_id, name: x.name },
        status: x.status as ReportView["status"], createdAt: x.created_at,
      })),
    });
  }
  return c.json(out);
});

mod.post("/api/mod/levels/:code", async (c) => {
  const ctx = c.get("ctx");
  const admin = needAdmin(c);
  const body = await readJson(c.req.raw, SMALL);
  const action = str(body, "action", { max: 20 }) as ModLevelAction;
  if (!LEVEL_ACTIONS.includes(action)) badRequest(`action is one of ${LEVEL_ACTIONS.join(", ")}.`);
  const note = str(body, "note", { max: 500, optional: true });
  const row = (await levelByCode(ctx, codeParam(c.req.param("code")))) ?? notFound("That level");
  const now = ctx.now();
  const code = row.code;
  const steps: Record<ModLevelAction, Stmt[]> = {
    // Back to live, and a moderator has now looked at it: from here it takes 3 reports to hide.
    restore: [
      sql("UPDATE levels SET status = 'live', reviewed = 1, updated_at = ? WHERE code = ?", now, code),
      sql("UPDATE reports SET status = 'dismissed' WHERE level_code = ? AND status = 'open'", code),
    ],
    remove: [
      sql("UPDATE levels SET status = 'removed', featured = 0, updated_at = ? WHERE code = ?", now, code),
      sql("UPDATE reports SET status = 'actioned' WHERE level_code = ? AND status = 'open'", code),
    ],
    feature: [sql("UPDATE levels SET featured = 1, featured_at = ?, updated_at = ? WHERE code = ?", now, now, code)],
    unfeature: [sql("UPDATE levels SET featured = 0, featured_at = NULL, updated_at = ? WHERE code = ?", now, code)],
    review: [sql("UPDATE levels SET reviewed = 1, updated_at = ? WHERE code = ?", now, code)],
  };
  await ctx.db.batch([...steps[action], logAction(admin.id, action, "level", code, note, now)]);
  if (action === "remove" && row.status !== "removed") ctx.metrics.count("remove", "", now);
  const out: ModResponse = { ok: true };
  return c.json(out);
});

mod.post("/api/mod/players/:id", async (c) => {
  const ctx = c.get("ctx");
  const admin = needAdmin(c);
  const body = await readJson(c.req.raw, SMALL);
  const action = str(body, "action", { max: 20 }) as ModPlayerAction;
  if (!PLAYER_ACTIONS.includes(action)) badRequest(`action is one of ${PLAYER_ACTIONS.join(", ")}.`);
  const note = str(body, "note", { max: 500, optional: true });
  const id = c.req.param("id");
  if (id === admin.id) badRequest("You can't ban yourself.");
  const target = await ctx.db.get<{ id: string }>("SELECT id FROM players WHERE id = ?", id);
  if (!target) notFound("That player");
  const now = ctx.now();
  await ctx.db.batch([sql("UPDATE players SET banned = ? WHERE id = ?", action === "ban" ? 1 : 0, id), logAction(admin.id, action, "player", id, note, now)]);
  forgetStandings(ctx);
  const out: ModResponse = { ok: true };
  return c.json(out);
});

mod.get("/api/mod/actions", async (c) => {
  const ctx = c.get("ctx");
  needAdmin(c);
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
  const rows = await ctx.db.all<{ id: number; actor_id: string | null; name: string | null; action: string; target: string; note: string; created_at: number }>(
    "SELECT m.*, p.name FROM mod_actions m LEFT JOIN players p ON p.id = m.actor_id ORDER BY m.id DESC LIMIT ?",
    limit,
  );
  const out: ModActionsResponse = {
    actions: rows.map((r) => ({ id: r.id, actor: r.actor_id && r.name ? { id: r.actor_id, name: r.name } : null, action: r.action, target: r.target, note: r.note, at: r.created_at })),
  };
  return c.json(out);
});

mod.post("/api/mod/recompute", async (c) => {
  needAdmin(c);
  const out: RecomputeResponse = { updated: await recomputeHot(c.get("ctx")) };
  return c.json(out);
});
