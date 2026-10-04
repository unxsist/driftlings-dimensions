// The trailer's shots: where each one is (a page and level), what happens in it (the sim's own
// solution, cued moments, title cards), and how the camera moves (keys for window.__cinema.track,
// see apps/game/src/v2/cinema/cinema.ts). render.mjs renders them; edit.mjs cuts them together.
//
// Camera keys: { at (s), target [x,y,z], yaw, pitch (rad), dist, fov (deg), zoom, focusY, band, tilt, lift }.
// The rig puts the camera at target + dist·(sin yaw·cos pitch, sin pitch, cos yaw·cos pitch).

/** Progress for the galaxy and the menu: the first worlds done, so shrines glow and threads run on. */
const DONE = [
  "first-steps", "mind-the-gap", "up-and-over", "brookside-stroll", "three-hollows", "crumbling-crossing", "garden-gate", "wisp-lights",
  "knock-and-dig", "lantern-terraces", "glimmer-mine", "prism-hall", "rune-hollow", "geode-deeps", "updraft-steps", "kite-hill",
];
const PROGRESS = { levels: Object.fromEntries(DONE.map((n) => [n, { stars: 3, score: 12000, saved: 10 }])), last: "kite-hill" };

/** A title island (main menu) shot. */
const menu = (o) => ({ path: "/?cinema", ready: "() => window.__cinema && window.__menu", ...o });
/** A campaign level shot (its own solution plays). */
const level = (name, o) => ({ path: `/play.html?level=${name}&cinema${o.query ?? ""}`, ...o });

const T = (x, y, z) => [x, y, z];

/** The friend by the fire who turns to look at the portal (the title island's west side). */
const LOOKER = 3;
const PORTAL = T(33.44, 17.35, 18.78);
const FIRE = T(29.3, 14.62, 21.5);

export const SHOTS = [
  // ─── Act 1: dawn at the campfire ───────────────────────────────────────────
  menu({
    name: "a1-dawn",
    secs: 6.5,
    tod: [0.05, 0.16],
    keys: [
      { at: 0, target: T(27, 16, 21), yaw: -0.85, pitch: 0.42, dist: 62, fov: 30, zoom: 0.3, focusY: 0.58, band: 0.22, tilt: 0.5 },
      { at: 6.5, target: T(29, 15.2, 21), yaw: -0.62, pitch: 0.3, dist: 26, fov: 32, zoom: 0.5, focusY: 0.6, band: 0.2, tilt: 0.6 },
    ],
  }),
  menu({
    name: "a2-campfire",
    secs: 5,
    cards: [{ at: 0.7, spec: { kind: "line", text: "Every Driftling needs a way home" } }, { at: 3.9, hide: true, fade: 0.7 }],
    tod: [0.16, 0.18],
    keys: [
      { at: 0, target: T(30.0, 15.9, 21.0), yaw: -1.0, pitch: 0.1, dist: 9.5, fov: 38, zoom: 0.85, focusY: 0.6, band: 0.22, tilt: 0.6 },
      { at: 5, target: T(30.0, 15.85, 21.0), yaw: -0.5, pitch: 0.09, dist: 8.6, fov: 38, zoom: 0.85, focusY: 0.6, band: 0.22, tilt: 0.6 },
    ],
    ease: "linear",
  }),
  menu({
    name: "a3-portal",
    secs: 6.4,
    cards: [{ at: 1.9, spec: { kind: "logo", width: 820, y: 0.44 } }],
    tod: [0.18, 0.2],
    // The friend on the west side turns from the fire to the portal, looking round.
    async start(h) {
      await h.run(([k]) => {
        const fr = window.__cinema.friends;
        for (const f of fr.friends) f.next = 1e9;
        const f = fr.friends[k];
        fr.play(f, "idle");
        window.__looker = { f, from: f.root.rotation.y, t0: performance.now() };
      }, [LOOKER]);
    },
    async frame(h, i) {
      await h.run(([i, portal]) => {
        const L = window.__looker, f = L.f;
        const s = (performance.now() - L.t0) / 1000;
        const want = Math.atan2(portal[0] - f.root.position.x, portal[2] - f.root.position.z);
        const u = Math.min(1, Math.max(0, (s - 0.4) / 1.1));
        const e = u * u * (3 - 2 * u);
        f.root.rotation.y = L.from + (want - L.from) * e;
        if (i === 50) window.__cinema.friends.play(f, "idle_look");
      }, [i, PORTAL]);
    },
    keys: [
      { at: 0, target: T(33.2, 16.9, 18.9), yaw: -1.12, pitch: -0.17, dist: 8.6, fov: 38, zoom: 0.85, focusY: 0.5, band: 0.3, tilt: 0.45 },
      { at: 6.4, target: T(33.25, 17.15, 18.88), yaw: -1.13, pitch: -0.15, dist: 7.9, fov: 38, zoom: 0.85, focusY: 0.45, band: 0.3, tilt: 0.45 },
    ],
  }),

  // ─── Act 2: they set off (a skill for each obstacle) ───────────────────────
  level("mind-the-gap", {
    name: "b1-builder",
    query: "&tod=0.36",
    secs: 3.4,
    cards: [{ at: 0.25, spec: { kind: "line", text: "Guide them" } }, { at: 2.3, hide: true, fade: 0.5 }],
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(520)),
    keys: [
      { at: 0, target: T(19.0, 14.6, 24), yaw: 0.3, pitch: 0.24, dist: 6.6, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
      { at: 3.4, target: T(19.7, 14.5, 24), yaw: 0.12, pitch: 0.22, dist: 5.9, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
    ],
  }),
  level("glimmer-mine", {
    name: "b2-basher",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(1470)),
    keys: [
      { at: 0, target: T(35.2, 17.5, 22.5), yaw: 1.55, pitch: 0.34, dist: 8, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.2 },
      { at: 3.4, target: T(35.7, 17.5, 22.5), yaw: 1.3, pitch: 0.3, dist: 7, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.2 },
    ],
  }),
  level("knock-and-dig", {
    name: "b2b-bomber",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(905)),
    keys: [
      { at: 0, target: T(21.6, 20.6, 28.4), yaw: 0.9, pitch: 0.3, dist: 10, fov: 36, zoom: 0.8, focusY: 0.55, band: 0.17 },
      { at: 3.4, target: T(22.0, 20.6, 28.0), yaw: 0.7, pitch: 0.27, dist: 9, fov: 36, zoom: 0.8, focusY: 0.55, band: 0.17 },
    ],
  }),
  level("up-and-over", {
    name: "b3-climber",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(1450)),
    keys: [
      { at: 0, target: T(20.3, 20.0, 19.24), yaw: -0.1, pitch: 0.1, dist: 7.5, fov: 38, zoom: 0.8, focusY: 0.5, band: 0.22 },
      { at: 3.4, target: T(20.3, 21.2, 19.24), yaw: -0.3, pitch: 0.06, dist: 7.0, fov: 38, zoom: 0.8, focusY: 0.5, band: 0.22 },
    ],
  }),
  level("kite-hill", {
    name: "b4-kite",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(760)),
    keys: [
      { at: 0, target: T(14.4, 17.4, 33.7), yaw: 0.5, pitch: 0.06, dist: 7, fov: 38, zoom: 0.85, focusY: 0.5, band: 0.24 },
      { at: 3.4, target: T(14.4, 20.0, 33.7), yaw: 0.32, pitch: 0.02, dist: 7, fov: 38, zoom: 0.85, focusY: 0.5, band: 0.24 },
    ],
  }),
  level("first-steps", {
    name: "b5-guide",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(600)),
    keys: [
      { at: 0, target: T(19.2, 14.6, 22.1), yaw: 1.6, pitch: 0.32, dist: 6.6, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.2 },
      { at: 3.4, target: T(19.3, 14.6, 22.2), yaw: 1.4, pitch: 0.3, dist: 5.8, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.2 },
    ],
  }),

  // ─── Act 3: through every world, the day passing ───────────────────────────
  level("mind-the-gap", {
    name: "c1-windmill",
    query: "&tod=0.42",
    secs: 3.2,
    cards: [{ at: 0.25, spec: { kind: "line", text: "Through every world" } }, { at: 2.4, hide: true, fade: 0.5 }],
    // A rabbit pops out of its burrow in the flowers before the windmill.
    async frame(h, i) {
      if (i === 8) await h.run(() => window.__cinema.cue("rabbit", [32.0, 31.8]));
    },
    keys: [
      { at: 0, target: T(28.2, 15.6, 32.6), yaw: 1.45, pitch: 0.14, dist: 11, fov: 36, zoom: 0.75, focusY: 0.55, band: 0.24 },
      { at: 3.2, target: T(28.4, 15.6, 32.6), yaw: 1.3, pitch: 0.13, dist: 10, fov: 36, zoom: 0.75, focusY: 0.55, band: 0.24 },
    ],
  }),
  level("lantern-terraces", {
    name: "c1-ducks",
    query: "&tod=0.45",
    secs: 2.8,
    keys: [
      { at: 0, target: T(10.3, 17.1, 28.4), yaw: 3.2, pitch: 0.4, dist: 8.2, fov: 36, zoom: 0.8, focusY: 0.6, band: 0.24 },
      { at: 2.8, target: T(10.3, 17.1, 28.6), yaw: 3.0, pitch: 0.36, dist: 7.4, fov: 36, zoom: 0.8, focusY: 0.6, band: 0.24 },
    ],
  }),
  level("prism-hall", {
    name: "c2-prism",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(950)),
    keys: [
      { at: 0, target: T(24.5, 18.2, 24.6), yaw: 0.4, pitch: 0.32, dist: 10.5, fov: 36, zoom: 0.75, focusY: 0.5, band: 0.26 },
      { at: 3.4, target: T(25.2, 18.4, 24.4), yaw: 0.25, pitch: 0.3, dist: 9.5, fov: 36, zoom: 0.75, focusY: 0.5, band: 0.26 },
    ],
  }),
  level("rune-hollow", {
    name: "c2-warp",
    secs: 3,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(880)),
    keys: [
      { at: 0, target: T(21.4, 18.5, 26.1), yaw: -0.15, pitch: 0.36, dist: 8.5, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.24 },
      { at: 3, target: T(21.4, 18.6, 26.1), yaw: -0.35, pitch: 0.33, dist: 7.6, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.24 },
    ],
  }),
  level("windward-spire", {
    name: "c3-whale",
    secs: 4.5,
    // The camera looks out over the island first; the whale is cued, and has risen out of the
    // cloud sea by the time the shot starts.
    async keys(h) {
      const { w, c } = await h.run(() => { const i = window.__v2.gen.decor.island; return { w: window.__v2.world.dressing.critters.where("whale")[0], c: [i.cx, window.__v2.world.center.y, i.cz] }; });
      console.log("  whale at", w);
      // From over the island's rim toward the whale, a little above it.
      const yaw = Math.atan2(c[0] - w[0], c[2] - w[2]);
      return [
        { at: 0, target: T(w[0], w[1] + 1, w[2]), yaw: yaw + 0.16, pitch: 0.14, dist: 29, fov: 34, zoom: 0.4, focusY: 0.45, band: 0.35, tilt: 0.3 },
        { at: 4.5, target: T(w[0], w[1] + 1.4, w[2]), yaw: yaw + 0.06, pitch: 0.12, dist: 26, fov: 34, zoom: 0.4, focusY: 0.45, band: 0.35, tilt: 0.3 },
      ];
    },
    async setup(h) {
      const [cx, cy, cz] = await h.run(() => { const i = window.__v2.gen.decor.island; return [i.cx, window.__v2.world.center.y, i.cz]; });
      await h.run((k) => window.__cinema.cam(k), { target: [cx, cy + 4, cz], yaw: 0.95, pitch: 0.2, dist: 52, fov: 34, zoom: 0.4 });
      await h.step(2);
      console.log("  whale cued:", await h.run(() => window.__cinema.cue("whale")));
      await h.step(36 * 20, 50);
    },
  }),
  level("cove-low-tide", {
    name: "c4-tide",
    query: "&tod=0.17",
    secs: 4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(2150)),
    keys: [
      { at: 0, target: T(28.8, 15.2, 24.5), yaw: 0.6, pitch: 0.48, dist: 11.5, fov: 36, zoom: 0.75, focusY: 0.5, band: 0.26 },
      { at: 4, target: T(28.4, 15.2, 24.6), yaw: 0.42, pitch: 0.44, dist: 10.5, fov: 36, zoom: 0.75, focusY: 0.5, band: 0.26 },
    ],
  }),
  level("moonlit-spires", {
    name: "c5-village",
    secs: 4.5,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(4500)),
    async keys(h) {
      const home = await h.run(() => window.__v2.session.debug.homeAt.toArray());
      return [
        { at: 0, target: T(home[0] - 7, home[1] - 1, home[2] - 1), yaw: 1.05, pitch: 0.3, dist: 20, fov: 36, zoom: 0.6, focusY: 0.52, band: 0.28 },
        { at: 4.5, target: T(home[0] - 5, home[1] - 1, home[2] - 1), yaw: 0.8, pitch: 0.27, dist: 17, fov: 36, zoom: 0.6, focusY: 0.52, band: 0.28 },
      ];
    },
  }),

  // ─── Details between the worlds ────────────────────────────────────────────
  menu({
    name: "d1-felt",
    secs: 2.6,
    tod: [0.17, 0.17],
    async start(h) {
      await h.run(() => { for (const f of window.__cinema.friends.friends) f.next = 1e9; });
    },
    keys: [
      { at: 0, target: T(30.3, 15.4, 22.6), yaw: -2.2, pitch: 0.2, dist: 2.0, fov: 30, zoom: 1, focusY: 0.48, band: 0.12, tilt: 0.9 },
      { at: 2.6, target: T(30.35, 15.42, 22.65), yaw: -2.35, pitch: 0.18, dist: 1.6, fov: 30, zoom: 1, focusY: 0.48, band: 0.12, tilt: 0.9 },
    ],
  }),
  level("mind-the-gap", {
    name: "d2-stitches",
    query: "&tod=0.4",
    settings: { gameplay: { pathHints: "full" } },
    secs: 2.6,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(330)),
    keys: [
      { at: 0, target: T(12.0, 14.2, 23.6), yaw: 0.5, pitch: 0.95, dist: 6, fov: 36, zoom: 0.9, focusY: 0.5, band: 0.2 },
      { at: 2.6, target: T(13.4, 14.2, 23.4), yaw: 0.35, pitch: 0.95, dist: 5.4, fov: 36, zoom: 0.9, focusY: 0.5, band: 0.2 },
    ],
  }),
  menu({
    name: "d3-waterfall",
    path: "/?cinema&tod=0.35",
    secs: 2.6,
    keys: [
      { at: 0, target: T(40, 11, 29), yaw: 0.66, pitch: -0.06, dist: 26, fov: 36, zoom: 0.6, focusY: 0.5, band: 0.3 },
      { at: 2.6, target: T(40, 9.6, 29), yaw: 0.56, pitch: -0.08, dist: 25, fov: 36, zoom: 0.6, focusY: 0.5, band: 0.3 },
    ],
  }),
  level("glowcap-village", {
    name: "d4-spirit",
    secs: 3.2,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(1350)),
    keys: [
      { at: 0, target: T(26.5, 18.5, 27), yaw: 0.5, pitch: 0.28, dist: 7, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.22 },
      { at: 3.2, target: T(27.4, 18.5, 27), yaw: 0.35, pitch: 0.25, dist: 6.2, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.22 },
    ],
  }),
  level("kite-hill", {
    name: "d5-farisles",
    secs: 3,
    async keys(h) {
      const [cx, cy, cz] = await h.run(() => { const i = window.__v2.gen.decor.island; return [i.cx, window.__v2.world.center.y, i.cz]; });
      const at = (a, R, y) => [cx + Math.cos(a) * R, y, cz + Math.sin(a) * R];
      // From the island's rim, out over the far isles in their mist.
      const k = (t, a) => { const tg = at(a, 70, cy - 2), cam = at(a, 22, cy + 3); return { at: t, target: tg, yaw: Math.atan2(cam[0] - tg[0], cam[2] - tg[2]), pitch: Math.atan2(cam[1] - tg[1], Math.hypot(cam[0] - tg[0], cam[2] - tg[2])), dist: Math.hypot(cam[0] - tg[0], cam[1] - tg[1], cam[2] - tg[2]), fov: 34, zoom: 0.4, focusY: 0.5, band: 0.35, tilt: 0.3 }; };
      return [k(0, -0.6), k(3, -0.45)];
    },
  }),

  // ─── Act 4: the galaxy ─────────────────────────────────────────────────────
  {
    name: "g1-galaxy",
    path: "/galaxy.html?cinema",
    ready: "() => window.__cinema && window.__galaxy",
    saves: { "driftlings.progress": PROGRESS },
    secs: 7,
    keys: [
      { at: 0, target: T(-16, 3, 12), yaw: 0.6, pitch: 0.22, dist: 46, fov: 38, zoom: 0.4, focusY: 0.5, band: 0.3, tilt: 0.4 },
      { at: 7, target: T(2, 11, -30), yaw: 0.2, pitch: 0.34, dist: 50, fov: 38, zoom: 0.4, focusY: 0.5, band: 0.3, tilt: 0.4 },
    ],
  },

  // ─── Act 5: home ───────────────────────────────────────────────────────────
  level("glowcap-village", {
    name: "e1-home",
    secs: 4.5,
    cards: [{ at: 0.3, spec: { kind: "line", text: "…and bring them home" } }, { at: 3.3, hide: true, fade: 0.6 }],
    // The release rate turned right up, so the crowd comes home together (the solution still saves everyone).
    setup: (h) => h.run(() => { window.__v2.solve(); window.__v2.send({ tick: 0, kind: "rate", rate: 99 }); }).then(() => h.untilTick(2700)),
    keys: [
      { at: 0, target: T(51.3, 20.5, 29.7), yaw: -1.3, pitch: 0.42, dist: 9, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.26 },
      { at: 4.5, target: T(51.4, 20.5, 29.7), yaw: -1.12, pitch: 0.4, dist: 7.8, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.26 },
    ],
  }),
  level("glowcap-village", {
    name: "e2-finish",
    secs: 6.8,
    settings: { access: { uiScale: 1.3 } },
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(4440)),
    async frame(h, i) {
      // The results card comes back on screen when it appears.
      if (i % 6 === 0) await h.run(() => window.__cinema.show(".card-wrap.results"));
    },
    keys: [
      { at: 0, target: T(51.2, 20.7, 29.6), yaw: -1.1, pitch: 0.45, dist: 10, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.28 },
      { at: 6.8, target: T(51.2, 21.2, 29.6), yaw: -0.98, pitch: 0.47, dist: 12.8, fov: 36, zoom: 0.8, focusY: 0.5, band: 0.28 },
    ],
  }),

  // ─── Act 6: make your own, share them ──────────────────────────────────────
  {
    name: "f1-create",
    path: "/create.html?world=meadow&cinema=ui",
    ready: "() => window.__create && window.__cinema",
    settle: 4000,
    secs: 6.2,
    settings: { access: { uiScale: 1.2 } },
    cards: [{ at: 0.3, spec: { kind: "line", text: "Make your own islands", x: 0.5, drop: 150 } }, { at: 4.9, hide: true, fade: 0.6 }],
    async setup(h) {
      await h.run(() => window.__create.ed.frameIsland(true));
      await h.step(10);
      // A little closer than the editor's whole-island framing.
      await h.run(() => { const r = window.__create.world.rig; r.zoomGoal = r.zoom = r.zoom + 0.06; });
      await h.step(40);
      await h.run(() => window.__create.tool("paths"));
      await h.step(10);
    },
    // A path drawn out across the island: start on the path, then one point after another, the
    // pointer gliding between them (each tap grows the island).
    async frame(h, i) {
      const plan = [
        { f: 0, to: [26.5, 27.5] }, { f: 30, to: [24.5, 24.6] }, { f: 40, tap: true }, { f: 44, tap: true },
        { f: 90, to: [25, 18] }, { f: 96, tap: true }, { f: 150, to: [26.5, 13] }, { f: 156, tap: true }, { f: 200, to: [29.5, 10.5] }, { f: 206, tap: true }, { f: 212, tap: true },
      ];
      const at = async (x, z) => h.run(([x, z]) => window.__create.screen(x, window.__create.ed.groundAt(x, z), z), [x, z]);
      // Where the pointer is between two plan points (eased), on screen now.
      let prev = plan[0], next = null;
      for (const p of plan) if (p.to) (p.f <= i ? (prev = p) : !next && (next = p));
      let x, z;
      if (next) {
        const u = Math.min(1, Math.max(0, (i - prev.f) / (next.f - prev.f)));
        const e = u * u * (3 - 2 * u);
        x = prev.to[0] + (next.to[0] - prev.to[0]) * e;
        z = prev.to[1] + (next.to[1] - prev.to[1]) * e;
      } else [x, z] = prev.to;
      const [sx, sy] = await at(x, z);
      await h.page.mouse.move(sx, sy);
      const tap = plan.find((p) => p.f === i && p.tap);
      if (tap) {
        await h.page.mouse.down();
        await h.page.mouse.up();
      }
      await h.run(([sx, sy, d]) => window.__cinema.pointer(sx, sy, d), [sx, sy, !!tap]);
    },
    keys: null,
  },
  {
    name: "f2-hub",
    path: "/community.html?cinema=ui",
    ready: "() => window.__cinema && document.querySelectorAll('.card:not(.skeleton)').length > 3",
    settle: 3000,
    secs: 6.2,
    settings: { access: { uiScale: 1.25 } },
    route: async (page, out) => {
      const { routeHub, thumbs } = await import("./hubmock.mjs");
      await routeHub(page, thumbs(out));
    },
    // The pointer drifts over the islands, then up to the Leaderboards tab and opens it.
    async frame(h, i) {
      const tab = await h.run(() => { const r = document.querySelector("#tab-boards").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      const path = [[640, 790], [1040, 650], [tab[0], tab[1]]];
      const k = i < 40 ? 0 : i < 140 ? (i - 40) / 100 : i < 215 ? 1 + (i - 140) / 75 : 2;
      const a = path[Math.min(2, Math.floor(k))], b = path[Math.min(2, Math.floor(k) + 1)], u = k % 1, e = u * u * (3 - 2 * u);
      const x = a[0] + (b[0] - a[0]) * e, y = a[1] + (b[1] - a[1]) * e;
      await h.page.mouse.move(x, y);
      const tap = i === 226;
      if (tap) await h.page.mouse.click(x, y);
      await h.run(([x, y, t]) => window.__cinema.pointer(x, y, t), [x, y, tap]);
    },
    cards: [{ at: 0.3, spec: { kind: "line", text: "Share them", drop: 150 } }, { at: 4.9, hide: true, fade: 0.6 }],
    keys: null,
  },
  menu({
    name: "f3-end",
    path: "/?cinema&tod=0.24",
    secs: 7.5,
    cards: [{ at: 0.5, spec: { kind: "end", url: "driftlings.example", line: "Play in your browser", width: 600 } }],
    keys: [
      { at: 0, target: T(28, 21, 20), yaw: -0.82, pitch: 0.34, dist: 58, fov: 32, zoom: 0.35, focusY: 0.7, band: 0.25, tilt: 0.45 },
      { at: 7.5, target: T(28, 21.5, 20), yaw: -0.62, pitch: 0.32, dist: 54, fov: 32, zoom: 0.35, focusY: 0.7, band: 0.25, tilt: 0.45 },
    ],
  }),
];

export { PROGRESS, FIRE, PORTAL };
