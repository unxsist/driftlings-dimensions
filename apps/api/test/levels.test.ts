/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSpec } from "@driftlings/levels3";
import type { LevelCard } from "@driftlings/net";
import { guardSpec, wordProblems } from "../src/specGuard";
import { fakeSpec, setup, type Harness } from "./helpers";

const codes = (r: { json: { levels: LevelCard[] } }) => r.json.levels.map((l) => l.code);

/** Publish `n` levels from fresh players and addresses (so no quota gets in the way). */
async function publishMany(h: Harness, n: number, spec: (k: number) => Record<string, unknown> = (k) => fakeSpec({ name: `Island ${k}` })) {
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const ip = `10.3.${k}.1`;
    const p = await h.anon(ip);
    out.push((await h.publish(p.token, spec(k), ip)).code);
    h.clock.t += 1000;
  }
  return out;
}

describe("publishing", () => {
  it("publishes a cleared level and shows it", async () => {
    const h = await setup();
    const a = await h.anon();
    const body = h.publishBody(fakeSpec({ name: "Mossy Hollow", meta: { about: "Bring them home." } }), 2000, 8);
    const r = await h.call("POST", "/api/levels", { token: a.token, body });
    expect(r.status).toBe(201);
    expect(r.json.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(r.json.url).toBe(`/l/${r.json.code}`);

    const detail = await h.call("GET", `/api/levels/${r.json.code.toLowerCase()}`);
    expect(detail.status).toBe(200);
    expect(detail.json).toMatchObject({
      level: { code: r.json.code, title: "Mossy Hollow", about: "Bring them home.", world: "meadow", author: { id: a.player.id, name: a.player.name }, status: "live", likes: 0, plays: 0, clears: 0, clearRate: null, thumb: null },
      spec: body.spec,
      fingerprint: r.json.fingerprint,
      simVersion: "fake-1",
      authorScore: body.claimed.score,
      myLike: false,
      myBest: null,
    });
    expect(detail.json.compiled).toMatchObject({ quota: 5, driftlings: 8 });
    // The author's clear opens the leaderboard.
    const board = await h.call("GET", `/api/leaderboard/u:${r.json.code}`);
    expect(board.json.top).toMatchObject([{ rank: 1, playerId: a.player.id, score: body.claimed.score }]);
    expect(codes(await h.call("GET", "/api/levels"))).toEqual([r.json.code]);
  });

  it("refuses malformed and hostile specs with problems", async () => {
    const h = await setup();
    const a = await h.anon();
    const post = (spec: unknown) => h.call("POST", "/api/levels", { token: a.token, body: { ...h.publishBody(), spec } });
    /** A problem whose target names `target` (a field, or a node). */
    const problemFor = async (spec: unknown, target: string) => {
      const r = await post(spec);
      expect(r.status, target).toBe(422);
      expect(r.json.error).toBe("invalid_level");
      const targets: string[] = r.json.problems.map((p: { target: { field?: string; node?: string } }) => p.target.field ?? p.target.node);
      expect(targets.some((t) => t === target || t.startsWith(`${target}[`)), `${target} in ${targets}`).toBe(true);
    };
    const { name: _n, ...noName } = fakeSpec();
    await problemFor(noName, "name");
    await problemFor(fakeSpec({ world: "lava" }), "world");
    const lava = await post(fakeSpec({ world: "lava" }));
    expect(lava.json.problems.find((p: { target: { field?: string } }) => p.target.field === "world").text).toBe("The world is meadow, crystal, cloud, mushroom or cove.");
    await problemFor(fakeSpec({ quota: 9 }), "quota");
    await problemFor(fakeSpec({ nodes: { "bad name": { at: [0, 0], h: 0 }, b: { at: [1, 1], h: 0 } } }), "bad name");
    await problemFor(JSON.parse('{"__proto__": {"admin": true}}'), "spec");
    await problemFor({ ...fakeSpec(), extra: JSON.parse('{"constructor": {"prototype": {"x": 1}}}') }, "extra");
    let deep: unknown = 1;
    for (let k = 0; k < 20; k++) deep = [deep];
    await problemFor({ ...fakeSpec(), deep }, "deep");
    await problemFor({ ...fakeSpec(), big: "x".repeat(600) }, "big");
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
    expect((await post("not an object")).status).toBe(422);
  });

  it("runs the game's validation and returns its problems", async () => {
    const h = await setup();
    const a = await h.anon();
    const twoHomes = fakeSpec({ nodes: { ...(fakeSpec().nodes as object), home2: { at: [40, 30], h: 0, exit: true } } });
    const r = await h.call("POST", "/api/levels", { token: a.token, body: h.publishBody(twoHomes) });
    expect(r.status).toBe(422);
    expect(r.json.problems).toContainEqual({ code: "one_exit", level: "error", text: "An island needs exactly one home." });
    // Warnings and notes alone don't block.
    expect((await h.call("POST", "/api/levels", { token: a.token, body: h.publishBody(fakeSpec({ hint: undefined })) })).status).toBe(201);
  });

  it("refuses rude words in titles, blurbs and names", async () => {
    const h = await setup();
    const a = await h.anon();
    for (const [spec, target] of [
      [fakeSpec({ name: "Shit Island" }), { field: "name" }],
      [fakeSpec({ meta: { about: "what the fuck" } }), { field: "meta.about" }],
      [fakeSpec({ nodes: { start: { at: [0, 0], h: 0, entrance: true }, bitch: { at: [5, 0], h: 0, exit: true } }, edges: [{ from: "start", to: "bitch" }] }), { node: "bitch" }],
      [fakeSpec({ edges: [{ from: "start", to: "fork" }, { name: "wanker", from: "fork", to: "home" }] }), { edge: 1 }],
    ] as const) {
      const r = await h.call("POST", "/api/levels", { token: a.token, body: h.publishBody(spec) });
      expect(r.status).toBe(422);
      expect(r.json.error).toBe("profanity");
      expect(r.json.problems[0].target).toEqual(target);
    }
  });

  it("needs the author's clear, verified", async () => {
    const h = await setup();
    const a = await h.anon();
    const notCleared = await h.call("POST", "/api/levels", { token: a.token, body: h.publishBody(fakeSpec(), 2000, 4) });
    expect(notCleared.status).toBe(422);
    expect(notCleared.json.error).toBe("not_cleared");
    const body = h.publishBody();
    const lie = await h.call("POST", "/api/levels", { token: a.token, body: { ...body, claimed: { ...body.claimed, saved: 7 } } });
    expect(lie.status).toBe(409);
    expect(lie.json.error).toBe("score_mismatch");
    const outdated = await h.call("POST", "/api/levels", { token: a.token, body: { ...body, simVersion: "fake-0" } });
    expect(outdated.json.error).toBe("sim_outdated");
    const big = await h.call("POST", "/api/levels", { token: a.token, body: { ...body, pad: "x".repeat(260 * 1024) } });
    expect(big.status).toBe(413);
    expect(await h.db.all("SELECT code FROM levels")).toEqual([]);
  });

  it("allows five a day per player and twenty a day per address", async () => {
    const h = await setup();
    const a = await h.anon();
    for (let k = 0; k < 5; k++) await h.publish(a.token);
    const sixth = await h.call("POST", "/api/levels", { token: a.token, body: h.publishBody() });
    expect(sixth.status).toBe(429);
    expect(sixth.json.error).toBe("quota");
    expect(sixth.json.retryAfter).toBeGreaterThan(0);
    // Failed attempts don't use the quota up; tomorrow it's back.
    h.clock.t += 24 * 3_600_000;
    await h.publish(a.token);

    const shared = "10.7.7.7";
    for (let k = 0; k < 20; k++) await h.publish((await h.anon(`10.8.${k}.1`)).token, undefined, shared);
    const r = await h.call("POST", "/api/levels", { token: (await h.anon("10.8.99.1")).token, body: h.publishBody(), ip: shared });
    expect(r.json.error).toBe("quota");
  });

  it("refuses banned players", async () => {
    const h = await setup();
    const a = await h.anon();
    await h.db.run("UPDATE players SET banned = 1");
    const r = await h.call("POST", "/api/levels", { token: a.token, body: h.publishBody() });
    expect(r.status).toBe(403);
    expect(r.json.error).toBe("banned");
  });
});

describe("browsing", () => {
  it("lists new, top, hot and featured", async () => {
    const h = await setup();
    const [l0, l1, l2] = await publishMany(h, 3);
    expect(codes(await h.call("GET", "/api/levels?tab=new"))).toEqual([l2, l1, l0]);

    // Likes for l0 (two) and l1 (one).
    for (const [code, n] of [[l0, 2], [l1, 1]] as const) {
      for (let k = 0; k < n; k++) await h.call("POST", `/api/levels/${code}/like`, { token: (await h.anon(`10.4.${k}.${n}`)).token });
    }
    expect(codes(await h.call("GET", "/api/levels?tab=top"))).toEqual([l0, l1, l2]);

    const admin = await h.anon();
    await h.makeAdmin(admin.player.id);
    h.clock.t += 3_600_000;
    expect((await h.call("POST", "/api/mod/recompute", { token: admin.token })).json).toEqual({ updated: 3 });
    expect(codes(await h.call("GET", "/api/levels?tab=hot"))).toEqual([l0, l1, l2]);

    expect(codes(await h.call("GET", "/api/levels?tab=featured"))).toEqual([]);
    await h.call("POST", `/api/mod/levels/${l2}`, { token: admin.token, body: { action: "feature" } });
    const featured = await h.call("GET", "/api/levels?tab=featured");
    expect(codes(featured)).toEqual([l2]);
    expect(featured.json.levels[0].featured).toBe(true);
    expect((await h.call("GET", "/api/levels?tab=sideways")).status).toBe(400);
  });

  it("searches titles, blurbs and author names, and filters by world", async () => {
    const h = await setup();
    const a = await h.anon();
    await h.call("PATCH", "/api/me", { token: a.token, body: { name: "Bramblewick" } });
    const crystal = await h.publish(a.token, fakeSpec({ name: "Glimmer Hall", world: "crystal", meta: { about: "Shiny prisms everywhere." } }));
    h.clock.t += 1000;
    const meadow = await h.publish(a.token, fakeSpec({ name: "Daisy Steps" }));
    const search = async (q: string) => codes(await h.call("GET", `/api/levels?q=${encodeURIComponent(q)}`));
    expect(await search("glimmer")).toEqual([crystal.code]);
    expect(await search("glim")).toEqual([crystal.code]);
    expect(await search("prisms")).toEqual([crystal.code]);
    expect(await search("bramblewick")).toEqual([meadow.code, crystal.code]);
    expect(await search("daisy bramble")).toEqual([meadow.code]);
    expect(await search('"); DROP TABLE levels; --')).toEqual([]);
    expect(await search(meadow.code.toLowerCase())).toEqual([meadow.code]);
    expect(codes(await h.call("GET", "/api/levels?world=crystal"))).toEqual([crystal.code]);
    const lava = await h.call("GET", "/api/levels?world=lava");
    expect(lava.status).toBe(400);
    expect(lava.json.message).toBe("world is meadow, crystal, cloud, mushroom or cove.");
    // Renames reach the search index.
    await h.call("PATCH", "/api/me", { token: a.token, body: { name: "Thistledown" } });
    expect(await search("bramblewick")).toEqual([]);
    expect(await search("thistledown")).toHaveLength(2);
  });

  it("pages with a cursor", async () => {
    const h = await setup();
    const all = (await publishMany(h, 30)).reverse();
    const first = await h.call("GET", "/api/levels");
    expect(codes(first)).toEqual(all.slice(0, 24));
    expect(first.json.next).toBeTruthy();
    const second = await h.call("GET", `/api/levels?cursor=${first.json.next}`);
    expect(codes(second)).toEqual(all.slice(24));
    expect(second.json.next).toBeNull();
    expect((await h.call("GET", "/api/levels?cursor=bogus")).status).toBe(400);

    // Top pages too, through ties in likes.
    const t1 = await h.call("GET", "/api/levels?tab=top");
    const t2 = await h.call("GET", `/api/levels?tab=top&cursor=${t1.json.next}`);
    expect(new Set([...codes(t1), ...codes(t2)]).size).toBe(30);
  });

  it("shows a difficulty hint once enough have played", async () => {
    const h = await setup();
    const [code] = await publishMany(h, 1);
    for (let k = 0; k < 5; k++) {
      const p = await h.anon(`10.5.${k}.1`);
      await h.call("POST", `/api/levels/${code}/play`, { token: p.token, body: { cleared: k < 1 } });
    }
    const card = (await h.call("GET", "/api/levels")).json.levels[0];
    expect(card).toMatchObject({ plays: 5, clears: 1, clearRate: 0.2, difficulty: "tough" });
  });
});

describe("likes and plays", () => {
  it("toggles a like", async () => {
    const h = await setup();
    const [code] = await publishMany(h, 1);
    const a = await h.anon();
    expect((await h.call("POST", `/api/levels/${code}/like`, { token: a.token })).json).toEqual({ liked: true, likes: 1 });
    expect((await h.call("GET", `/api/levels/${code}`, { token: a.token })).json.myLike).toBe(true);
    expect((await h.call("POST", `/api/levels/${code}/like`, { token: a.token })).json).toEqual({ liked: false, likes: 0 });
    expect((await h.call("POST", `/api/levels/${code}/like`)).status).toBe(401);
    expect((await h.call("POST", "/api/levels/ZZZZZZZZ/like", { token: a.token })).status).toBe(404);
  });

  it("counts plays and clears once per player", async () => {
    const h = await setup();
    const [code] = await publishMany(h, 1);
    const a = await h.anon();
    const b = await h.anon();
    expect((await h.call("POST", `/api/levels/${code}/play`, { token: a.token, body: { cleared: false } })).json).toEqual({ plays: 1, clears: 0 });
    expect((await h.call("POST", `/api/levels/${code}/play`, { token: a.token, body: { cleared: true } })).json).toEqual({ plays: 1, clears: 1 });
    expect((await h.call("POST", `/api/levels/${code}/play`, { token: a.token, body: { cleared: false } })).json).toEqual({ plays: 1, clears: 1 });
    expect((await h.call("POST", `/api/levels/${code}/play`, { token: b.token, body: {} })).json).toEqual({ plays: 2, clears: 1 });
    expect((await h.call("POST", `/api/levels/${code}/play`, { token: b.token, body: { cleared: "yes" } })).status).toBe(400);
  });
});

describe("deleting", () => {
  it("lets the author or a moderator remove a level, nobody else", async () => {
    const h = await setup();
    const author = await h.anon();
    const other = await h.anon();
    const { code } = await h.publish(author.token);
    const second = await h.publish(author.token);
    expect((await h.call("DELETE", `/api/levels/${code}`, { token: other.token })).status).toBe(403);
    expect((await h.call("DELETE", `/api/levels/${code}`, { token: author.token })).json).toEqual({ status: "removed" });
    expect((await h.call("GET", `/api/levels/${code}`)).status).toBe(404);
    expect((await h.call("GET", `/api/levels/${code}`, { token: author.token })).status).toBe(404);
    expect(codes(await h.call("GET", "/api/levels?tab=mine", { token: author.token }))).toEqual([second.code]);

    const admin = await h.anon();
    await h.makeAdmin(admin.player.id);
    expect((await h.call("DELETE", `/api/levels/${second.code}`, { token: admin.token })).status).toBe(200);
    const log = await h.db.all("SELECT action, actor_id FROM mod_actions ORDER BY id");
    expect(log).toEqual([{ action: "delete", actor_id: author.player.id }, { action: "remove", actor_id: admin.player.id }]);
  });
});

describe("thumbnails", () => {
  const png = () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const webp = () => new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 more-bytes-here");

  it("takes a WebP or PNG from the author and serves it immutable", async () => {
    const h = await setup();
    const a = await h.anon();
    const { code } = await h.publish(a.token);
    const put = (token: string, raw: Uint8Array, type = "image/png") => h.call("PUT", `/api/levels/${code}/thumb`, { token, raw: raw as BodyInit, headers: { "content-type": type } });

    const r = await put(a.token, png());
    expect(r.status).toBe(200);
    expect(r.json.thumb).toMatch(new RegExp(`^/api/thumbs/${code.toLowerCase()}-[0-9a-f]{16}\\.png$`));
    const got = await h.app.request(r.json.thumb);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(png());
    expect((await h.call("GET", "/api/levels")).json.levels[0].thumb).toBe(r.json.thumb);

    // Replacing it drops the old picture.
    const w = await put(a.token, webp(), "image/webp");
    expect(w.json.thumb).toMatch(/\.webp$/);
    expect(h.blobs.size()).toBe(1);
    expect((await h.call("GET", r.json.thumb)).status).toBe(404);
  });

  it("refuses other players, other formats and big files", async () => {
    const h = await setup();
    const a = await h.anon();
    const b = await h.anon();
    const { code } = await h.publish(a.token);
    const put = (token: string, raw: Uint8Array) => h.call("PUT", `/api/levels/${code}/thumb`, { token, raw: raw as BodyInit });
    expect((await put(b.token, png())).status).toBe(403);
    const gif = await put(a.token, new TextEncoder().encode("GIF89a........"));
    expect(gif.status).toBe(415);
    expect(gif.json.error).toBe("bad_image");
    const html = await put(a.token, new TextEncoder().encode("<html><script>alert(1)</script>"));
    expect(html.status).toBe(415);
    const big = new Uint8Array(201 * 1024);
    big.set(png());
    expect((await put(a.token, big)).status).toBe(413);
    expect((await h.call("GET", "/api/thumbs/..%2F..%2Fetc%2Fpasswd")).status).toBe(404);
    expect(h.blobs.size()).toBe(0);
  });
});

describe("share page", () => {
  it("unfurls with OpenGraph tags and sends players to the level", async () => {
    const h = await setup();
    const a = await h.anon();
    const { code } = await h.publish(a.token, fakeSpec({ name: `Tom & "Jerry" <b>`, meta: { about: "A <i>tiny</i> isle." } }));
    await h.call("PUT", `/api/levels/${code}/thumb`, { token: a.token, raw: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) as BodyInit });
    const r = await h.call("GET", `/l/${code}`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(r.text).toContain(`<meta property="og:title" content="Tom &amp; &quot;Jerry&quot; &lt;b&gt;, by ${a.player.name}">`);
    expect(r.text).toContain("A &lt;i&gt;tiny&lt;/i&gt; isle.");
    expect(r.text).not.toContain("<b>");
    expect(r.text).toMatch(new RegExp(`<meta property="og:image" content="http://api\\.test/api/thumbs/${code.toLowerCase()}-[0-9a-f]{16}\\.png">`));
    expect(r.text).toContain('name="twitter:card" content="summary_large_image"');
    expect(r.text).toContain(`http://game.test/play.html?ugc=${code}`);
    expect((await h.call("GET", `/l/${code.toLowerCase()}`)).status).toBe(200);
  });

  it("says a missing or hidden island has drifted away", async () => {
    const h = await setup();
    const r = await h.call("GET", "/l/ZZZZZZZZ");
    expect(r.status).toBe(404);
    expect(r.text).toContain("drifted away");
    expect((await h.call("GET", "/l/not-a-code")).status).toBe(404);
  });

  it("speaks the visitor's language (Accept-Language), English for anyone else", async () => {
    const h = await setup();
    const a = await h.anon();
    const { code } = await h.publish(a.token, fakeSpec({ name: "Mossy Hill" }));
    const nl = await h.call("GET", `/l/${code}`, { headers: { "accept-language": "nl-NL,nl;q=0.9,en;q=0.8" } });
    expect(nl.text).toContain('<html lang="nl">');
    expect(nl.text).toContain(`Mossy Hill, door ${a.player.name}`);
    expect(nl.text).toContain("Een Driftlings-eiland");
    expect(nl.headers.get("vary")).toContain("Accept-Language");
    const de = await h.call("GET", `/l/${code}`, { headers: { "accept-language": "es;q=0.9, de;q=0.8" } });
    expect(de.text).toContain(`Mossy Hill, von ${a.player.name}`);
    const fr = await h.call("GET", "/l/ZZZZZZZZ", { headers: { "accept-language": "fr-BE" } });
    expect(fr.text).toContain("partie à la dérive");
    const other = await h.call("GET", `/l/${code}`, { headers: { "accept-language": "ja" } });
    expect(other.text).toContain('<html lang="en">');
    expect(other.text).toContain(`Mossy Hill, by ${a.player.name}`);
  });
});

describe("the app", () => {
  it("reports its health and answers CORS for allowed origins only", async () => {
    const h = await setup();
    expect((await h.call("GET", "/api/health")).json).toMatchObject({ ok: true, simVersion: "fake-1", rules: "fake" });
    const pre = await h.app.request("/api/levels", { method: "OPTIONS", headers: { origin: "http://game.test", "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" } });
    expect(pre.headers.get("access-control-allow-origin")).toBe("http://game.test");
    expect(pre.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
    expect(pre.headers.get("access-control-allow-credentials")).toBeNull();
    const evil = await h.app.request("/api/levels", { method: "OPTIONS", headers: { origin: "http://evil.test", "access-control-request-method": "POST" } });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
    expect((await h.call("GET", "/api/nothing")).json.error).toBe("not_found");
  });
});

describe("the spec guard", () => {
  it("passes every level file the game ships (so exported islands can be shared)", () => {
    const dir = new URL("../../../packages/levels3/levels/", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".level.json5"));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const spec = JSON.parse(JSON.stringify(parseSpec(readFileSync(new URL(f, dir), "utf8"))));
      const g = guardSpec(spec);
      expect(g.problems, f).toEqual([]);
      expect(wordProblems(g.spec), f).toEqual([]);
      expect(g.spec).toEqual(spec);
    }
  });
});
