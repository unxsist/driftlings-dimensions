// The page side of scripts/clip-audit.mjs (and its probes): `install` runs in the play page.
/**
 * Everything that runs in the page: an index of the terrain's triangles by column (so a vertical
 * line finds every surface it crosses in a few dozen triangle tests), the per-frame measurement
 * (hooked in after the Driftlings are posed), and freezing a moment for a close-up.
 */
export function install() {
  const v = window.__v2, S = v.session.debug, T = v.terrain, D = S.driftlings;
  const V3 = v.rig.camera.position.constructor;
  const NAMES = { 0: "ARRIVE", 1: "WALK", 2: "GUIDE", 3: "BUILD", 4: "BASH", 5: "DIG", 6: "FALL", 7: "FLOAT", 8: "LIFT", 9: "CLIMB", 10: "EXITING", 11: "SAVED", 12: "DEAD", 13: "BOUNCE", 14: "RIDE", 15: "GLIDE", 16: "SOAR", 17: "WARP", 20: "WAIT", 21: "WASH", 22: "PADDLE" };
  const AIR = new Set([6, 7, 8, 9, 13, 15, 16]);
  /** States whose feet should be on the ground (or a plank, or a cart's floor). */
  const GROUNDED = new Set([1, 2, 3, 4, 5, 20]);
  const WATER = new Set([21, 22]);
  // ─── The terrain's triangles, by column ───────────────────────────────────
  const B = 0.5, inv = 1 / B;
  const key = (bx, bz) => bx * 65536 + bz;
  const chunks = new Map(), grid = new Map();
  function drop(ci) {
    const c = chunks.get(ci);
    if (!c) return;
    for (const k of c.cells.keys()) grid.get(k)?.delete(ci);
    chunks.delete(ci);
  }
  function index(ci, mesh) {
    drop(ci);
    const g = mesh.geometry, P = g.getAttribute("position").array, N = g.getAttribute("normal").array, I = g.index.array;
    const cells = new Map();
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const x0 = Math.floor(Math.min(P[a], P[b], P[c]) * inv), x1 = Math.floor(Math.max(P[a], P[b], P[c]) * inv);
      const z0 = Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) * inv), z1 = Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) * inv);
      for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
        const k = key(bx, bz);
        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push(t);
      }
    }
    for (const k of cells.keys()) {
      let s = grid.get(k);
      if (!s) grid.set(k, (s = new Set()));
      s.add(ci);
    }
    chunks.set(ci, { mesh, P, N, I, cells });
  }
  function sync() {
    const M = T.meshes;
    for (const [ci, m] of M) if (chunks.get(ci)?.mesh !== m) index(ci, m);
    for (const ci of [...chunks.keys()]) if (!M.has(ci)) drop(ci);
  }
  /** Every terrain surface the vertical line at (x, z) crosses: sorted [y, up?] pairs. */
  function column(x, z) {
    const k = key(Math.floor(x * inv), Math.floor(z * inv));
    const set = grid.get(k), hits = [];
    if (set) for (const ci of set) {
      const c = chunks.get(ci), tris = c.cells.get(k);
      if (!tris) continue;
      const { P, N, I } = c;
      for (const t of tris) {
        const a = I[t] * 3, b = I[t + 1] * 3, cc = I[t + 2] * 3;
        const ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[cc], cz = P[cc + 2];
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-12) continue;
        const w1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, w2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w3 = 1 - w1 - w2;
        if (w1 < -1e-7 || w2 < -1e-7 || w3 < -1e-7) continue;
        hits.push({ y: w1 * P[a + 1] + w2 * P[b + 1] + w3 * P[cc + 1], up: w1 * N[a + 1] + w2 * N[b + 1] + w3 * N[cc + 1] > 0 });
      }
    }
    hits.sort((p, q) => p.y - q.y);
    const outH = [];
    for (const h of hits) if (!outH.length || Math.abs(outH[outH.length - 1].y - h.y) > 1e-4 || outH[outH.length - 1].up !== h.up) outH.push(h);
    return outH;
  }
  /** How deep (vertically) a point is inside solid ground at this column, or 0 in the open. */
  function depthIn(col, y) {
    for (const c of col) if (c.y > y) return c.up ? c.y - y : 0;
    return 0;
  }
  /** Feet against the floor: + floating over it, − sunk under it (null: no floor near). */
  function feetGap(col, y) {
    for (const c of col) if (c.y > y) {
      if (c.up && c.y - y < 0.9) return -(c.y - y);
      break;
    }
    let best = null;
    for (const c of col) if (c.y <= y && c.up) best = c;
    return best && y - best.y < 1.0 ? y - best.y : null;
  }
  // Props walked on: builders' planks, crumbling bridges' boards.
  const ray = new v.rig.ray.constructor();
  // (Whatever the game marks as walked on: planks, crumbling boards, spirit glass.)
  const props = () => {
    const out = [...S.planks.group.children, ...S.links.crumbles.flatMap((c) => c.planks.map((p) => p.m))];
    S.links.group.traverse((o) => o.userData?.deck && !out.includes(o) && out.push(o));
    return out;
  };
  /** Feet against a deck: under the sole's heel, middle and toe (boards have gaps), the highest. */
  function propGap(p, yaw) {
    let top = -Infinity;
    const list = props();
    for (const f of [-0.12, 0, 0.12]) {
      ray.set(new V3(p.x + Math.sin(yaw) * f, p.y + 0.7, p.z + Math.cos(yaw) * f), new V3(0, -1, 0));
      ray.far = 1.8;
      const hit = ray.intersectObjects(list, true)[0];
      if (hit) top = Math.max(top, hit.point.y);
    }
    return top > -Infinity ? p.y - top : null;
  }
  // Nodes where a link starts: walkers near one are tagged (WALK@tunnel …).
  const lv = S.level, Q = 1024;
  const linkAt = lv.nodes.map(() => []);
  const LINKS = ["tunnel", "dig", "blast", "climb", "bridge", "lift", "updraft", "bounce", "drop", "crumble", "spirit", "gate", "door", "rune", "tide", "lagoon", "cart", "gust"];
  lv.edges.forEach((E) => {
    if (!LINKS.includes(E.kind)) return;
    linkAt[E.a].push(E.kind);
    if (!E.oneWay) linkAt[E.b].push(E.kind);
  });
  const nodeAt = lv.nodes.map((n) => [n.pos[0] / Q, n.pos[1] / Q, n.pos[2] / Q]);
  function nearLink(p) {
    let best = null, bd = 2.6;
    nodeAt.forEach((n, k) => {
      if (!linkAt[k].length || Math.abs(n[1] - p.y) > 1.6) return;
      const d = Math.hypot(n[0] - p.x, n[2] - p.z);
      if (d < bd) [best, bd] = [linkAt[k][0], d];
    });
    return best;
  }

  const stats = {};
  let mode = "solve", lastAir = new Int32Array(0), frames = 0;
  const cat = (c) => (stats[c] ??= { n: 0, feetN: 0, over3: 0, over10: 0, float: null, sink: null, bodyN: 0, body: null, bodyAny: 0, bodyHalf: 0, water: null, wall: null, wallN: 0, wallOff: 0 });
  const rec = (val, i, p, alpha, extra) => ({ v: +val.toFixed(4), mode, tick: S.sim.tick, id: i, alpha: +alpha.toFixed(3), at: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], ...extra });
  const fwd = new V3(), side = new V3(), pt = new V3();
  function measure(alpha) {
    frames++;
    sync();
    const L = S.sim.lem, n = S.sim.stats.spawned;
    if (lastAir.length !== L.n) lastAir = new Int32Array(L.n).fill(-999);
    const tick = S.sim.tick;
    for (let i = 0; i < n; i++) {
      const a = D.actors[i];
      if (!a || !a.shown) continue;
      const st = L.state[i];
      if (AIR.has(st)) lastAir[i] = tick;
      if (st === 0 || st === 10 || st === 11 || st === 12) continue;
      const E = lv.edges[L.edge[i]], kind = E.kind;
      const p = a.root.position;
      let c = NAMES[st] ?? `S${st}`;
      if (st === 1) {
        if (tick - lastAir[i] < 20) c = "LAND";
        else if (kind !== "walk") c = `WALK:${kind}`;
        else {
          const near = nearLink(p);
          if (near) c = `WALK@${near}`;
        }
      } else if (st === 6 || st === 7) c = `${c}:${kind}`;
      // Drawn falling where the ground fell away under it (a digger breaking into the cave below):
      // a fall, so its feet aren't on anything (its body is still measured).
      const dropping = a.dropping === true;
      if (dropping) c = `FALL:${NAMES[st] ?? st}`;
      const s = cat(c);
      s.n++;
      const scale = a.root.scale.y;
      if (st === 17 && scale < 0.95) continue;
      // Feet.
      const col0 = column(p.x, p.z);
      if (GROUNDED.has(st) && !dropping) {
        let gap = feetGap(col0, p.y);
        if (kind === "bridge" || kind === "crumble" || kind === "spirit" || st === 3) {
          const pg = propGap(p, a.yaw);
          if (pg !== null && (gap === null || Math.abs(pg) < Math.abs(gap))) gap = pg;
        }
        if (gap !== null) {
          s.feetN++;
          if (Math.abs(gap) > 0.03) s.over3++;
          if (Math.abs(gap) > 0.1) s.over10++;
          if (gap > 0 && (!s.float || gap > s.float.v)) s.float = rec(gap, i, p, alpha);
          if (gap < 0 && (!s.sink || -gap > s.sink.v)) s.sink = rec(-gap, i, p, alpha);
        }
      }
      if (WATER.has(st) && S.links.tides) {
        const b = S.view.waterOf?.[L.edge[i]];
        const w = b >= 0 ? S.links.tides.levelOf(b) : NaN;
        if (Number.isFinite(w)) {
          const d = p.y - w;
          if (!s.water || Math.abs(d) > Math.abs(s.water.v)) s.water = rec(d, i, p, alpha);
        }
      }
      // A climber's chest against the face: how far ahead of it the rock is (about 0.3 is hands on
      // it), while it's on the face (not walking over the ground to its foot or on from its top).
      const onFace = st === 9 && !(Math.abs(feetGap(col0, p.y) ?? 9) < 0.06);
      if (onFace) {
        fwd.set(Math.sin(a.yaw), 0, Math.cos(a.yaw));
        let gap = null;
        for (let d = -0.4; d <= 2.0; d += 0.04) {
          pt.copy(p).addScaledVector(fwd, d);
          if (depthIn(column(pt.x, pt.z), p.y + 0.5) > 0) {
            gap = d;
            break;
          }
        }
        if (gap !== null) {
          s.wallN++;
          if (Math.abs(gap - 0.3) > 0.15) s.wallOff++;
          if (!s.wall || Math.abs(gap - 0.3) > Math.abs(s.wall.v - 0.3)) s.wall = rec(gap, i, p, alpha);
        }
      }
      // Body: three heights at the middle, front, back and both sides, and the top of the head.
      const yaw = a.yaw;
      fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
      side.set(fwd.z, 0, -fwd.x);
      let inside = 0, total = 0, deep = 0;
      const offs = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.18], [0, -0.18]];
      for (const [f, sd] of offs) {
        pt.copy(p).addScaledVector(fwd, f * scale).addScaledVector(side, sd * scale);
        const col = f === 0 && sd === 0 ? col0 : column(pt.x, pt.z);
        const hs = f === 0 && sd === 0 ? [0.15, 0.5, 0.85, 1.02] : [0.15, 0.5, 0.85];
        for (const h of hs) {
          const d = depthIn(col, p.y + h * scale);
          total++;
          if (d > 0.005) {
            inside++;
            deep = Math.max(deep, d);
          }
        }
      }
      s.bodyN++;
      const frac = inside / total;
      if (frac > 0) s.bodyAny++;
      if (frac >= 0.5) s.bodyHalf++;
      if (frac > 0 && (!s.body || frac > s.body.v || (frac === s.body.v && deep > s.body.deep))) s.body = rec(frac, i, p, alpha, { deep: +deep.toFixed(3) });
    }
  }
  const update = D.update.bind(D);
  D.update = (sim, alpha, now, dt, sp) => {
    update(sim, alpha, now, dt, sp);
    if (window.__clip.on) measure(alpha);
  };
  function run(m, sp, cap) {
    mode = m;
    lastAir.fill(-999);
    window.__clip.on = false;
    if (m === "solve") S.solve();
    else S.start();
    S.speed = sp;
    S.paused = false;
    window.__clip.cap = cap;
    window.__clip.on = true;
  }
  /** Step the level's run (solution or idle) to `tick` by hand and hold it there, `alpha` of the way on. */
  async function freeze(m, tick, id, alpha, yawOff = 1.1, zoom = 0.93) {
    window.__clip.on = false;
    if (m === "solve") S.solve();
    else S.start();
    S.paused = true;
    const brushes = [];
    while (S.sim.tick < tick && !S.sim.finished) {
      const q = S.autoQueue;
      if (q) while (q.length && q[0].tick <= S.sim.tick) S.send(q.shift());
      D.beforeStep(S.view);
      for (const e of S.sim.step()) S.events.terrainFor(e, brushes, true);
      S.view.sync();
    }
    // (The island as the session lays it: the slabs under its paths first, then what was carved.)
    await T.reload(S.fieldBytes.slice(), [...(S.floorBrushes ?? []), ...brushes]);
    D.reset();
    S.paused = false;
    S.speed = 1e-6;
    S.acc = alpha / 60;
    let p = null;
    for (let k = 0; k < 20 && !p; k++) {
      await new Promise((r) => setTimeout(r, 60));
      p = D.positionOf(id);
    }
    if (!p) return null;
    const focus = p.clone().setY(p.y + 0.35);
    v.rig.focusOn(focus);
    v.rig.target.copy(focus);
    v.rig.zoom = v.rig.zoomGoal = zoom;
    v.rig.pitchBias = 0.06;
    v.rig.pitchBiasGoal = null;
    // The first of a few angles round it with no rock between the camera and the Driftling.
    const cam = v.rig.camera.position, look = new V3(), probe = new v.rig.ray.constructor();
    let best = yawOff, bestHits = Infinity;
    for (const off of [yawOff, -yawOff, yawOff + 0.8, -yawOff - 0.8, yawOff * 0.4, -yawOff * 0.4, 2.8, -2.8]) {
      v.rig.yaw = D.actors[id].yaw + off;
      v.rig.update(0);
      look.copy(cam).sub(focus);
      const len = look.length();
      probe.set(focus, look.normalize());
      probe.far = len;
      const hits = probe.intersectObjects(T.chunks, false).length;
      if (hits < bestHits) [best, bestHits] = [off, hits];
      if (!hits) break;
    }
    v.rig.yaw = D.actors[id].yaw + best;
    return [p.x, p.y, p.z];
  }
  /** Where a world point lands on screen (pixels). */
  function screenOf(p) {
    const q = new V3(...p).project(v.rig.camera);
    return [(q.x * 0.5 + 0.5) * innerWidth, (-q.y * 0.5 + 0.5) * innerHeight];
  }
  window.__clip = { on: false, cap: 0, stats, run, freeze, screenOf, frames: () => frames, sync, column };
  sync();
  return { chunks: chunks.size, tris: [...chunks.values()].reduce((s, c) => s + c.I.length / 3, 0) };
}

