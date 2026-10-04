// The trailer's shots: where each one is (a page and level), what happens in it (the sim's own
// solution, cued moments, title cards), and how the camera moves (keys for window.__cinema.track,
// see apps/game/src/v2/cinema/cinema.ts). render.mjs renders them; edit.mjs cuts them together.
//
// Camera keys: { at (s), target [x,y,z], yaw, pitch (rad), dist, fov (deg), zoom, focusY, band, tilt, lift }.
// The rig puts the camera at target + dist·(sin yaw·cos pitch, sin pitch, cos yaw·cos pitch).

/** Progress for the galaxy and the menu: the first worlds done, so shrines glow and threads run on. */
const PROGRESS = {};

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
    tod: [0.16, 0.18],
    keys: [
      { at: 0, target: T(30.0, 15.9, 21.0), yaw: -1.0, pitch: 0.1, dist: 9.5, fov: 38, zoom: 0.85, focusY: 0.6, band: 0.22, tilt: 0.6 },
      { at: 5, target: T(30.0, 15.85, 21.0), yaw: -0.5, pitch: 0.09, dist: 8.6, fov: 38, zoom: 0.85, focusY: 0.6, band: 0.22, tilt: 0.6 },
    ],
    ease: "linear",
  }),
  menu({
    name: "a3-portal",
    secs: 4.5,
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
      { at: 4.5, target: T(33.3, 17.3, 18.85), yaw: -1.17, pitch: -0.13, dist: 7.0, fov: 38, zoom: 0.85, focusY: 0.45, band: 0.3, tilt: 0.45 },
    ],
  }),

  // ─── Act 2: they set off (a skill for each obstacle) ───────────────────────
  level("mind-the-gap", {
    name: "b1-builder",
    query: "&tod=0.36",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(520)),
    keys: [
      { at: 0, target: T(19.0, 14.6, 24), yaw: 0.3, pitch: 0.24, dist: 6.6, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
      { at: 3.4, target: T(19.7, 14.5, 24), yaw: 0.12, pitch: 0.22, dist: 5.9, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
    ],
  }),
  level("glimmer-mine", {
    name: "b2-basher",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(1140)),
    keys: [
      { at: 0, target: T(27.0, 17.7, 22.4), yaw: -1.25, pitch: 0.2, dist: 7.5, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
      { at: 3.4, target: T(27.8, 17.7, 22.4), yaw: -1.05, pitch: 0.17, dist: 6.6, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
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
      { at: 0, target: T(14.4, 17.2, 33.7), yaw: 0.45, pitch: 0.06, dist: 9, fov: 38, zoom: 0.8, focusY: 0.5, band: 0.24 },
      { at: 3.4, target: T(14.4, 19.9, 33.7), yaw: 0.3, pitch: 0.02, dist: 9, fov: 38, zoom: 0.8, focusY: 0.5, band: 0.24 },
    ],
  }),
  level("first-steps", {
    name: "b5-guide",
    secs: 3.4,
    setup: (h) => h.run("__v2.solve()").then(() => h.untilTick(590)),
    keys: [
      { at: 0, target: T(19.0, 14.6, 22), yaw: -0.2, pitch: 0.3, dist: 7, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
      { at: 3.4, target: T(19.2, 14.6, 22.2), yaw: -0.4, pitch: 0.27, dist: 6.2, fov: 38, zoom: 0.8, focusY: 0.55, band: 0.18 },
    ],
  }),
];

export { PROGRESS, FIRE, PORTAL };
