import { describe, expect, it } from "vitest";
import type { LevelCard } from "@driftlings/net";
import { setup, type Harness } from "./helpers";

const codes = (r: { json: { levels: LevelCard[] } }) => r.json.levels.map((l) => l.code);
const HOUR = 3_600_000;

async function world(h: Harness) {
  const author = await h.anon("10.6.0.1");
  const { code } = await h.publish(author.token, undefined, "10.6.0.1");
  const admin = await h.anon("10.6.0.2");
  await h.makeAdmin(admin.player.id);
  const report = (token: string, reason = "rude", note?: string) => h.call("POST", `/api/levels/${code}/report`, { token, body: { reason, note } });
  return { author, code, admin, report };
}

/** A player whose account is a day old and has cleared three campaign levels' worth. */
async function established(h: Harness, ip: string) {
  const p = await h.anon(ip);
  for (const [k, file] of ["first-steps", "mind-the-gap"].entries()) {
    expect((await h.call("POST", "/api/runs", { token: p.token, body: h.campaignRun(file, 3000 + k, 8) })).status).toBe(200);
  }
  return p;
}

describe("reports", () => {
  it("takes one report per player, never from the author", async () => {
    const h = await setup();
    const { author, report } = await world(h);
    const a = await h.anon();
    const r = await report(a.token, "spam", "Same as another island.");
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ reported: true, hidden: false });
    expect((await report(a.token)).json.error).toBe("already_reported");
    expect((await report(author.token)).status).toBe(400);
    expect((await report(a.token, "because")).status).toBe(400);
  });

  it("hides a level after three reports; the author still sees it, with its status", async () => {
    const h = await setup();
    const { author, code, report } = await world(h);
    for (let k = 0; k < 2; k++) expect((await report((await h.anon(`10.6.1.${k}`)).token)).json.hidden).toBe(false);
    expect((await report((await h.anon("10.6.1.9")).token)).json.hidden).toBe(true);

    expect(codes(await h.call("GET", "/api/levels"))).toEqual([]);
    expect((await h.call("GET", `/api/levels/${code}`)).status).toBe(404);
    expect((await h.call("GET", `/l/${code}`)).status).toBe(404);
    const own = await h.call("GET", `/api/levels/${code}`, { token: author.token });
    expect(own.json.level.status).toBe("hidden");
    const mine = await h.call("GET", "/api/levels?tab=mine", { token: author.token });
    expect(mine.json.levels[0]).toMatchObject({ code, status: "hidden" });
    expect(await h.db.all("SELECT action, actor_id, note FROM mod_actions")).toEqual([{ action: "auto_hide", actor_id: null, note: "3 reports" }]);
  });

  it("hides at once on a report from an established player", async () => {
    const h = await setup();
    const { code, report } = await world(h);
    const fresh = await established(h, "10.6.2.1");
    // A day old, but only two clears: not yet.
    h.clock.t += 25 * HOUR;
    expect((await report(fresh.token)).json.hidden).toBe(false);

    const vet = await established(h, "10.6.2.2");
    const third = await h.publish((await h.anon("10.6.2.3")).token, undefined, "10.6.2.3");
    await h.call("POST", `/api/levels/${third.code}/play`, { token: vet.token, body: { cleared: true } });
    // Three clears, but the account is brand new.
    expect((await report(vet.token)).json.hidden).toBe(false);
    await h.db.run("DELETE FROM reports");
    h.clock.t += 25 * HOUR;
    expect((await report(vet.token)).json.hidden).toBe(true);
    expect((await h.call("GET", `/api/levels/${code}`)).status).toBe(404);
  });

  it("a level a moderator has reviewed needs three reports, whoever sends them", async () => {
    const h = await setup();
    const { code, admin, report } = await world(h);
    await h.call("POST", `/api/mod/levels/${code}`, { token: admin.token, body: { action: "review" } });
    const vets = [];
    for (let k = 0; k < 3; k++) {
      const v = await established(h, `10.6.3.${k}`);
      const other = await h.publish((await h.anon(`10.6.4.${k}`)).token, undefined, `10.6.4.${k}`);
      await h.call("POST", `/api/levels/${other.code}/play`, { token: v.token, body: { cleared: true } });
      vets.push(v);
    }
    h.clock.t += 25 * HOUR;
    expect((await report(vets[0]!.token)).json.hidden).toBe(false);
    expect((await report(vets[1]!.token)).json.hidden).toBe(false);
    expect((await report(vets[2]!.token)).json.hidden).toBe(true);
  });
});

describe("moderation", () => {
  it("is for admins only", async () => {
    const h = await setup();
    const { author, code } = await world(h);
    for (const [method, path] of [["GET", "/api/mod/queue"], ["POST", `/api/mod/levels/${code}`], ["POST", `/api/mod/players/${author.player.id}`], ["GET", "/api/mod/actions"], ["POST", "/api/mod/recompute"]] as const) {
      const r = await h.call(method, path, { token: author.token, body: method === "POST" ? { action: "ban" } : undefined });
      expect(r.status, path).toBe(403);
      expect((await h.call(method, path)).status).toBe(401);
    }
  });

  it("queues hidden and reported levels with their reports, and restores them", async () => {
    const h = await setup();
    const { code, admin, report } = await world(h);
    const reporter = await h.anon();
    await report(reporter.token, "broken", "The bridge goes nowhere.");
    const q = await h.call("GET", "/api/mod/queue", { token: admin.token });
    expect(q.json.levels).toHaveLength(1);
    expect(q.json.levels[0]).toMatchObject({ code, status: "live", reviewed: false });
    expect(q.json.levels[0].reports).toMatchObject([{ reason: "broken", note: "The bridge goes nowhere.", reporter: { id: reporter.player.id }, status: "open" }]);

    await h.db.run("UPDATE levels SET status = 'hidden'");
    expect((await h.call("POST", `/api/mod/levels/${code}`, { token: admin.token, body: { action: "restore", note: "looks fine" } })).json).toEqual({ ok: true });
    expect(await h.db.get("SELECT status, reviewed FROM levels")).toEqual({ status: "live", reviewed: 1 });
    expect(await h.db.get("SELECT status FROM reports")).toEqual({ status: "dismissed" });
    expect((await h.call("GET", "/api/mod/queue", { token: admin.token })).json.levels).toEqual([]);
    expect(codes(await h.call("GET", "/api/levels"))).toEqual([code]);
  });

  it("removes, features and unfeatures, and logs every action", async () => {
    const h = await setup();
    const { code, admin } = await world(h);
    const act = (action: string) => h.call("POST", `/api/mod/levels/${code}`, { token: admin.token, body: { action } });
    expect((await act("explode")).status).toBe(400);
    await act("feature");
    expect(codes(await h.call("GET", "/api/levels?tab=featured"))).toEqual([code]);
    await act("unfeature");
    expect(codes(await h.call("GET", "/api/levels?tab=featured"))).toEqual([]);
    await act("remove");
    expect((await h.call("GET", `/api/levels/${code}`)).status).toBe(404);
    expect((await h.call("GET", `/api/levels/${code}`, { token: admin.token })).json.level.status).toBe("removed");
    const log = await h.call("GET", "/api/mod/actions", { token: admin.token });
    expect(log.json.actions.map((a: { action: string }) => a.action)).toEqual(["remove", "unfeature", "feature"]);
    expect(log.json.actions[0]).toMatchObject({ actor: { id: admin.player.id, name: admin.player.name }, target: code });
    expect((await h.call("POST", "/api/mod/levels/ZZZZZZZZ", { token: admin.token, body: { action: "review" } })).status).toBe(404);
  });

  it("bans and unbans players", async () => {
    const h = await setup();
    const { author, code, admin } = await world(h);
    await h.call("POST", "/api/runs", { token: author.token, body: h.campaignRun("first-steps", 2000, 8) });
    const ban = (action: string, id = author.player.id) => h.call("POST", `/api/mod/players/${id}`, { token: admin.token, body: { action } });
    expect((await ban("ban")).json).toEqual({ ok: true });

    // Their levels and scores vanish; they can't post.
    expect(codes(await h.call("GET", "/api/levels"))).toEqual([]);
    expect((await h.call("GET", `/api/levels/${code}`)).status).toBe(404);
    expect((await h.call("GET", "/api/leaderboard/c:first-steps")).json.total).toBe(0);
    expect((await h.call("POST", "/api/levels", { token: author.token, body: h.publishBody() })).json.error).toBe("banned");
    expect((await h.call("POST", `/api/levels/${code}/like`, { token: author.token })).json.error).toBe("banned");
    // They can still look around.
    expect((await h.call("GET", "/api/me", { token: author.token })).json.player.banned).toBe(true);

    await ban("unban");
    expect(codes(await h.call("GET", "/api/levels"))).toEqual([code]);
    expect((await h.call("GET", "/api/leaderboard/c:first-steps")).json.total).toBe(1);
    expect((await ban("ban", admin.player.id)).status).toBe(400);
    expect((await ban("ban", "NOBODY")).status).toBe(404);
    expect((await ban("smite")).status).toBe(400);
    const log = await h.db.all("SELECT action, target_kind, target FROM mod_actions ORDER BY id");
    expect(log).toEqual([
      { action: "ban", target_kind: "player", target: author.player.id },
      { action: "unban", target_kind: "player", target: author.player.id },
    ]);
  });
});
