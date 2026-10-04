// The community hub's server, stood in for by the capture page itself (Playwright routes), so the
// trailer's "Share them" shot needs no API running. The islands, authors and plays are the project's
// own sample community (scripts/seed-community.mjs); the thumbnails are the trailer's own renders
// of those levels (made by thumbs(), from stills in <out>/survey and <out>/scout).
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const PEOPLE = { bramble: "Bramble Weaver", juniper: "Juniper Moss", pip: "Pip Lanternfoot", clover: "Clover Drift", wren: "Wren Thistle", sorrel: "Sorrel Puddlejump" };
const ISLANDS = [
  { file: "first-steps", code: "BUTTERCP", title: "Buttercup Landing", by: "bramble", world: "meadow", likes: 5, plays: 5, clears: 5, featured: true },
  { file: "temple-of-winds", code: "SKYTMPLE", title: "Whistling Sky Temple", by: "pip", world: "cloud", likes: 5, plays: 5, clears: 3, featured: true },
  { file: "updraft-steps", code: "KITESTEP", title: "Breezy Kite Steps", by: "juniper", world: "cloud", likes: 5, plays: 5, clears: 4 },
  { file: "glimmer-mine", code: "GLOWGALL", title: "Glowstone Galleries", by: "bramble", world: "crystal", likes: 4, plays: 5, clears: 1 },
  { file: "mind-the-gap", code: "HOPHOLLW", title: "Hop Across the Hollow", by: "juniper", world: "meadow", likes: 3, plays: 5, clears: 4 },
  { file: "geode-deeps", code: "AMETHYST", title: "Amethyst Underhill", by: "juniper", world: "crystal", likes: 3, plays: 5, clears: 1 },
  { file: "lantern-glade", code: "TOADLAMP", title: "Toadstool Lanterns", by: "pip", world: "mushroom", likes: 2, plays: 5, clears: 3 },
  { file: "brookside-stroll", code: "WILLOWBK", title: "Willow Brook Wander", by: "pip", world: "meadow", likes: 2, plays: 5, clears: 2 },
  { file: "three-hollows", code: "MOSSDELL", title: "Three Mossy Dells", by: "bramble", world: "meadow", likes: 1, plays: 2, clears: 2 },
  { file: "moonlit-spires", code: "MOONSHRM", title: "Moonshroom Spires", by: "bramble", world: "mushroom", likes: 0, plays: 0, clears: 0 },
];

/** Thumbnails (16:9 JPEG) from the trailer's stills of each level, into <out>/thumbs. */
export function thumbs(out) {
  const dir = join(out, "thumbs");
  mkdirSync(dir, { recursive: true });
  const from = { "mind-the-gap": join(out, "scout", "c1-windmill-b.png") };
  for (const i of ISLANDS) {
    const src = from[i.file] ?? join(out, "survey", `${i.file}.png`);
    const dst = join(dir, `${i.file}.jpg`);
    if (!existsSync(src) || existsSync(dst)) continue;
    execFileSync("magick", [src, "-resize", "800x450^", "-gravity", "center", "-extent", "800x450", "-quality", "88", dst]);
  }
  return dir;
}

const day = 86400000;
const card = (i, k) => ({
  code: i.code, title: i.title, author: { id: `p-${i.by}`, name: PEOPLE[i.by] }, world: i.world, likes: i.likes, plays: i.plays, clears: i.clears,
  clearRate: i.plays >= 5 ? i.clears / i.plays : null, difficulty: i.plays >= 5 ? (i.clears / i.plays > 0.7 ? "gentle" : i.clears / i.plays > 0.35 ? "tricky" : "tough") : null,
  thumb: `/api/thumbs/${i.file}`, featured: !!i.featured, publishedAt: Date.now() - (k + 1) * day * 1.7,
});
const board = (key, rows) => ({ levelKey: key, total: rows.length, top: rows.map((r, k) => ({ rank: k + 1, playerId: `p-${r[0]}`, name: PEOPLE[r[0]], score: r[1], ticks: r[2], saved: r[3] })) });

/** Answer the hub's API calls on this page. */
export async function routeHub(page, thumbDir) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/health") return json({ ok: true, simVersion: "4", rules: "pathsim", time: Date.now() });
    if (p.startsWith("/api/thumbs/")) {
      const f = join(thumbDir, `${p.slice("/api/thumbs/".length)}.jpg`);
      return existsSync(f) ? route.fulfill({ status: 200, contentType: "image/jpeg", body: readFileSync(f) }) : route.fulfill({ status: 404 });
    }
    if (p === "/api/levels") {
      const tab = url.searchParams.get("tab") ?? "new";
      let list = ISLANDS.map(card);
      if (tab === "featured") list = list.filter((c) => c.featured);
      if (tab === "top") list = [...list].sort((a, b) => b.likes - a.likes);
      if (tab === "mine") list = [];
      return json({ levels: list, next: null });
    }
    if (p.startsWith("/api/leaderboard/")) {
      const key = decodeURIComponent(p.slice("/api/leaderboard/".length));
      return json(board(key, [["clover", 16840, 3120, 14], ["wren", 15910, 3400, 14], ["sorrel", 15220, 3610, 13], ["juniper", 14400, 3900, 13], ["pip", 13260, 4210, 12], ["bramble", 12980, 4400, 12]]));
    }
    if (p === "/api/standings") {
      return json({ levels: [], worlds: ["meadow", "crystal", "cloud", "mushroom", "cove"].map((w) => ({ world: w, levels: w === "meadow" ? 10 : 4, players: 6 })), overall: { levels: 26, players: 6 } });
    }
    if (p.startsWith("/api/standings/")) {
      const scope = p.includes("/world/") ? `world:${p.split("/").pop()}` : "overall";
      const rows = [["clover", 61, 288400, 23], ["wren", 57, 271200, 22], ["juniper", 52, 249900, 20], ["sorrel", 47, 230100, 19], ["pip", 41, 199800, 17], ["bramble", 38, 187300, 16]];
      return json({ scope, levels: 26, maxStars: 78, total: rows.length, top: rows.map((r, k) => ({ rank: k + 1, playerId: `p-${r[0]}`, name: PEOPLE[r[0]], stars: r[1], score: r[2], levels: r[3] })) });
    }
    if (p === "/api/auth/providers") return json({ providers: [] });
    return json({ error: "not_found", message: "Not here in the trailer." }, 404);
  });
}
