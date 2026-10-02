import { CircleGeometry, ConeGeometry, CylinderGeometry, Group, OctahedronGeometry, SphereGeometry, TorusGeometry, Vector3, type Scene } from "three/webgpu";
import { BASE_Y, WORLD_KINDS, type LevelSpec } from "@driftlings/levels3";
import { lanesAt, shine, type LightGraph } from "@driftlings/pathsim";
import { Handles, Ribbons, rgba, type Strip } from "./draw";
import { GROUND_KINDS, STEEP, TOO_STEEP, degree, edgePoints, lightPos, nodePos, pointAlong, slopes, viaHeight, type V3 } from "./geometry";
import { KIND } from "./kinds";
import { edgeRef } from "./ops";
import type { Sel } from "./doc";

/** Something on the map the pointer can take hold of (see pick.ts). */
export type Hit =
  | { kind: "node"; name: string }
  | { kind: "knob"; name: string }
  | { kind: "via"; edge: number; k: number }
  | { kind: "viaKnob"; edge: number; k: number }
  | { kind: "edge"; index: number; at: V3 }
  | { kind: "prop"; index: number }
  | { kind: "propRing"; index: number }
  | { kind: "land"; index: number }
  | { kind: "landRim"; index: number }
  | { kind: "landKnob"; index: number }
  | { kind: "brookPt"; index: number; k: number }
  | { kind: "brook"; index: number; at: V3 }
  | { kind: "beacon"; name: string }
  | { kind: "beaconKnob"; name: string }
  | { kind: "treasure"; index: number }
  | { kind: "arrow"; node: string; edge: number };

/** A handle the picker can find: where it is and how big it looks. */
export interface Handle {
  hit: Hit;
  at: Vector3;
  /** Priority among handles under the pointer (higher wins). */
  rank: number;
}

/** What the overlay shows, per tool. */
export interface Show {
  pucks: boolean;
  knobs: boolean;
  beads: boolean;
  lands: boolean;
  brooks: boolean;
  light: boolean;
  arrows: boolean;
  treasures: boolean;
  /** How strongly the paths show (1 full, lower in the scenery tools). */
  paths: number;
}

/** What the overlay reads from the editor. */
export interface OverlayHost {
  readonly spec: LevelSpec;
  readonly sel: Sel;
  readonly multi: ReadonlySet<string>;
  readonly hover: Hit | null;
  readonly show: Show;
  /** The line being drawn (Paths, brooks, light lanes), or null. */
  readonly draft: { pts: V3[]; color: string } | null;
  /** A height being dragged: show the level's tiers there. */
  readonly tierAt: V3 | null;
  /** Footprints from the flow test: x, y, z, fate (1 home, 0 lost). */
  readonly footprints: Float32Array | null;
  /** The light as it stands (compiled), for the lit preview. */
  readonly light: { graph: LightGraph; names: string[]; prisms: Set<string> } | null;
  /** The ground's height at (x, z) (the island as last grown). */
  groundAt(x: number, z: number): number;
  /** The default way at a junction for each arrival (edge indices), worked out as the game does. */
  waysAt(node: string): Map<number, { to: number; own: boolean }>;
  /** Props' sizes on the ground (for the ring gizmo). */
  propRadius(i: number): number;
  /** How much bigger handles must be to keep their size on screen (1 close up, more far out). */
  viewScale(): number;
}

const COL = {
  ok: "#3f8f3a", steep: "#ffb21e", bad: "#f0506e", ink: "#4a2818",
  entrance: "#a57cf2", exit: "#ffbf2a", junction: "#ffc93c", point: "#f9e6c8", void: "#ff8cc0", sw: "#3ecfc6", facet: "#58b2f2",
  sel: "#ffd27a", hot: "#fff4d8", home: "#9df06a", lost: "#ff6a5a", water: "#58b2f2", land: "#8cc860", lit: "#ffc23a", dark: "#9b7cff", gold: "#ffbf2a",
};

/**
 * The instant layer: the level as you shape it, drawn over the island and rebuilt on every
 * change (every pointer move in a drag). Paths are felt ribbons tinted by slope (green fine,
 * butter steep, rose too steep), links in their kind's colour (dashed while closed), points are
 * felt pucks (entrance, home, junctions in their colours), with knobs on stalks to lift them,
 * beads for bends (faded when their height is the automatic blend), and, as each tool needs them,
 * meadow rims, brooks, light lanes, junction arrows, treasures and the flow test's footprints.
 */
export class Overlay {
  readonly group = new Group();
  readonly handles: Handle[] = [];
  /** Handles' size factor in the last rebuild (knobs stand this much higher too). */
  s = 1;
  private paths: Ribbons;
  private extras: Ribbons;
  private pucks: Handles;
  private rings: Handles;
  private knobs: Handles;
  private knobsFaint: Handles;
  private stalks: Handles;
  private beads: Handles;
  private beadsFaint: Handles;
  private tiers: Handles;
  private feet: Handles;
  private gems: Handles;
  private arrows: Handles;
  private acorns: Handles;

  constructor(scene: Scene, private host: OverlayHost) {
    this.group.name = "editor-overlay";
    scene.add(this.group);
    const g = this.group;
    this.extras = new Ribbons(g, 18);
    this.paths = new Ribbons(g, 20);
    this.rings = new Handles(g, new TorusGeometry(0.62, 0.07, 6, 28).rotateX(Math.PI / 2), 64, { order: 32 });
    this.pucks = new Handles(g, new CylinderGeometry(0.46, 0.5, 0.16, 20).translate(0, 0.08, 0), 220, { order: 34 });
    this.stalks = new Handles(g, new CylinderGeometry(0.035, 0.035, 1, 6).translate(0, 0.5, 0), 400, { order: 33 });
    this.knobs = new Handles(g, new SphereGeometry(0.3, 16, 12), 400, { order: 36 });
    this.knobsFaint = new Handles(g, new SphereGeometry(0.26, 14, 10), 400, { opacity: 0.55, order: 36 });
    this.beads = new Handles(g, new SphereGeometry(0.2, 12, 8), 600, { order: 35 });
    this.beadsFaint = new Handles(g, new SphereGeometry(0.17, 10, 8), 600, { opacity: 0.5, order: 35 });
    this.tiers = new Handles(g, new CircleGeometry(1.6, 32).rotateX(-Math.PI / 2), 16, { opacity: 0.35, xray: false, order: 26 });
    this.feet = new Handles(g, new CircleGeometry(0.13, 8).rotateX(-Math.PI / 2), 1600, { opacity: 0.85, xray: false, order: 24 });
    this.gems = new Handles(g, new OctahedronGeometry(0.26).scale(1, 1.6, 1), 64, { order: 36 });
    this.arrows = new Handles(g, new ConeGeometry(0.3, 0.8, 4).rotateY(Math.PI / 4), 200, { order: 37 });
    this.acorns = new Handles(g, new SphereGeometry(0.22, 12, 10), 64, { order: 36 });
  }

  set visible(on: boolean) {
    this.group.visible = on;
  }

  /**
   * Draw one of every handle in the next frame (behind the loading screen), so switching tools
   * never compiles a shader mid-edit. Returns a function that puts the counts back.
   */
  prime(): () => void {
    const all = [this.pucks, this.rings, this.stalks, this.knobs, this.knobsFaint, this.beads, this.beadsFaint, this.tiers, this.feet, this.gems, this.arrows, this.acorns];
    const was = all.map((h) => [h.solid.count, h.solid.visible] as const);
    for (const h of all) {
      h.solid.count = h.xray.count = Math.max(1, h.solid.count);
      h.visible = true;
    }
    return () => all.forEach((h, k) => {
      h.solid.count = h.xray.count = was[k]![0];
      h.solid.visible = was[k]![1];
    });
  }

  /** Rebuild everything from the spec and the editor's state. */
  rebuild() {
    const h = this.host, s = h.spec, show = h.show, sel = h.sel, hover = h.hover;
    this.handles.length = 0;
    const S = (this.s = h.viewScale());
    const W = Math.max(1, S * 0.75);
    for (const x of [this.pucks, this.rings, this.stalks, this.knobs, this.knobsFaint, this.beads, this.beadsFaint, this.gems, this.arrows, this.acorns]) x.k = S;
    this.feet.k = Math.max(1, S * 0.6);
    this.rings.k = Math.max(1, S * 0.75);
    this.pucks.k = Math.max(1, S * 0.85);
    const handle = (hit: Hit, at: V3 | Vector3, rank: number) => this.handles.push({ hit, at: Array.isArray(at) ? new Vector3(at[0], at[1], at[2]) : at.clone(), rank });
    const selNode = sel?.kind === "node" ? sel.name : null;
    const hoverNode = hover && (hover.kind === "node" || hover.kind === "knob") ? hover.name : null;
    const strips: Strip[] = [], extras: Strip[] = [];
    const legal = new Set(WORLD_KINDS[s.world] ?? []);

    // ─── Paths and links ───────────────────────────────────────────────────
    s.edges.forEach((e, k) => {
      const pts = edgePoints(s, e);
      if (pts.length < 2) return;
      const kind = e.kind ?? "walk";
      const on = (sel?.kind === "edge" && sel.index === k) || (sel?.kind === "via" && sel.edge === k);
      const hot = hover?.kind === "edge" && hover.index === k;
      const a = show.paths;
      if (on || hot) strips.push({ pts, width: (on ? 1.5 : 1.2) * W, color: rgba(on ? COL.sel : COL.hot, on ? 1 : 0.7), plain: true, lift: 0.05 });
      if (kind === "walk" || GROUND_KINDS.includes(kind)) {
        const sl = slopes(pts), c = new Float32Array(pts.length * 4);
        const base = kind === "walk" ? null : rgba(KIND[kind].color, a);
        const ok = rgba(COL.ok, a), st = rgba(COL.steep, a), bad = rgba(COL.bad, a);
        for (let i = 0; i < pts.length; i++) {
          const v = sl[i]!;
          const col = v > TOO_STEEP ? bad : v > STEEP ? st : (base ?? ok);
          c.set(col, i * 4);
        }
        strips.push({ pts, width: (kind === "walk" ? 0.78 : 0.86) * W, color: c, dashed: !!KIND[kind].closed });
      } else {
        strips.push({ pts, width: 0.86 * W, color: rgba(KIND[kind].color, legal.has(kind) ? a : a * 0.6), dashed: !!KIND[kind].closed });
      }
      if (show.pucks || show.knobs || show.arrows) {
        // The path itself can be picked anywhere along it (pick.ts measures to its line on screen).
      }
    });

    // ─── Points ────────────────────────────────────────────────────────────
    this.pucks.begin();
    this.rings.begin();
    this.stalks.begin();
    this.knobs.begin();
    this.knobsFaint.begin();
    this.beads.begin();
    this.beadsFaint.begin();
    for (const [name, n] of Object.entries(s.nodes)) {
      const p = nodePos(s, name)!;
      const deg = degree(s, name);
      const col = n.entrance ? COL.entrance : n.exit ? COL.exit : n.void ? COL.void : n.switch ? COL.sw : n.facet ? COL.facet : deg >= 3 ? COL.junction : COL.point;
      const big = n.entrance || n.exit ? 1.25 : 1;
      const k = (name === selNode || h.multi.has(name) ? 1.2 : name === hoverNode ? 1.12 : 1) * big;
      // A point floating over (or sunk into) the island as last grown: a stalk to the ground.
      const gy = h.groundAt(p[0], p[2]);
      if (!n.void && Math.abs(gy - p[1]) > 0.35) this.stalks.add([p[0], Math.min(gy, p[1]), p[2]], [1.3, Math.abs(gy - p[1]), 1.3], COL.ink);
      if (show.pucks || n.entrance || n.exit) {
        this.pucks.add(p, [k, k, k], col);
        if (show.pucks) handle({ kind: "node", name }, p, 2);
      }
      if (name === selNode || h.multi.has(name)) this.rings.add([p[0], p[1] + 0.1, p[2]], k * 1.15, COL.sel);
      if (show.knobs && !n.void) {
        const top: V3 = [p[0], p[1] + 1.5 * S, p[2]];
        this.stalks.add(p, [1, 1.5 * S, 1], COL.ink);
        this.knobs.add(top, name === selNode || h.multi.has(name) ? 1.3 : name === hoverNode ? 1.18 : 1, col);
        handle({ kind: "knob", name }, top, 3);
        if (!show.pucks) handle({ kind: "node", name }, p, 1);
      }
    }
    // Bends: beads on the path (faded while their height is the automatic blend).
    if (show.beads || show.knobs) {
      s.edges.forEach((e, k) => {
        (e.via ?? []).forEach((v, i) => {
          const { h: vh, own } = viaHeight(s, k, i);
          const p: V3 = [v[0], BASE_Y + vh, v[1]];
          const on = sel?.kind === "via" && sel.edge === k && sel.k === i;
          const hot = hover && (hover.kind === "via" || hover.kind === "viaKnob") && hover.edge === k && hover.k === i;
          const sc = on ? 1.35 : hot ? 1.2 : 1;
          if (show.beads) {
            (own ? this.beads : this.beadsFaint).add([p[0], p[1] + 0.12, p[2]], sc, on ? COL.sel : "#fff6e3");
            handle({ kind: "via", edge: k, k: i }, p, 2);
          }
          if (show.knobs) {
            const top: V3 = [p[0], p[1] + 1.1 * S, p[2]];
            this.stalks.add(p, [0.8, 1.1 * S, 0.8], COL.ink);
            (own ? this.knobs : this.knobsFaint).add(top, sc * 0.8, on ? COL.sel : own ? "#fff6e3" : "#f9e6c8");
            handle({ kind: "viaKnob", edge: k, k: i }, top, 3);
          }
        });
      });
    }

    // ─── Tiers: where the level's other heights are, around a height being dragged ──
    this.tiers.begin();
    if (h.tierAt) {
      const hs = [...new Set(Object.values(s.nodes).filter((n) => !n.void).map((n) => n.h))].sort((a, b) => a - b).slice(0, 12);
      for (const v of hs) {
        const y = BASE_Y + v;
        const near = Math.abs(y - h.tierAt[1]) < 0.01;
        this.tiers.add([h.tierAt[0], y + 0.03, h.tierAt[2]], near ? 1.15 : 1, near ? COL.sel : "#f9e6c8");
      }
    }
    this.tiers.end();

    // ─── Meadows and brooks ────────────────────────────────────────────────
    if (show.lands) {
      (s.lands ?? []).forEach((l, i) => {
        const y = BASE_Y + l.h;
        const on = sel?.kind === "land" && sel.index === i;
        const ring: V3[] = [];
        for (let a = 0; a <= 48; a++) {
          const t = (a / 48) * Math.PI * 2;
          ring.push([l.at[0] + Math.cos(t) * l.r, y, l.at[1] + Math.sin(t) * l.r]);
        }
        extras.push({ pts: ring, width: (on ? 0.42 : 0.3) * W, color: rgba(on ? COL.sel : COL.land, 0.95), dashed: !on, lift: 0.15 });
        const c: V3 = [l.at[0], y, l.at[1]];
        this.pucks.add(c, on ? 1 : 0.8, COL.land);
        handle({ kind: "land", index: i }, c, 2);
        const rim: V3 = [l.at[0] + l.r, y + 0.15, l.at[1]];
        this.beads.add(rim, 1.6, on ? COL.sel : COL.land);
        handle({ kind: "landRim", index: i }, rim, 3);
        if (on) {
          const top: V3 = [c[0], y + 1.5 * S, c[2]];
          this.stalks.add(c, [1, 1.5 * S, 1], COL.ink);
          this.knobs.add(top, 1.15, COL.land);
          handle({ kind: "landKnob", index: i }, top, 4);
        }
      });
    }
    if (show.brooks || (s.brooks?.length ?? 0) > 0) {
      (s.brooks ?? []).forEach((b, i) => {
        const pts: V3[] = b.map(([x, z]) => [x, h.groundAt(x, z) + 0.1, z]);
        const on = sel?.kind === "brook" && sel.index === i;
        if (show.brooks || on) extras.push({ pts, width: (on ? 0.9 : 0.7) * W, color: rgba(on ? COL.sel : COL.water, show.brooks ? 0.95 : 0.4), lift: 0.12 });
        if (show.brooks) {
          pts.forEach((p, k) => {
            this.beads.add(p, on && sel.k === k ? 1.5 : 1.2, COL.water);
            handle({ kind: "brookPt", index: i, k }, p, 3);
          });
          handle({ kind: "brook", index: i, at: pts[0]! }, pts[0]!, 0);
        }
      });
    }

    // ─── Light: beacons, lanes (lit or dark), prism spots ───────────────────
    this.gems.begin();
    if (show.light || s.beacons || s.light) {
      const L = h.light;
      const lit = L ? shine(L.graph, lanesAt(L.graph.points.length, L.graph.lanes), (p) => L.prisms.has(L.names[p]!)) : null;
      const isLit = (name: string) => !!(L && lit && lit.points[L.names.indexOf(name)]);
      for (const [name, b] of Object.entries(s.beacons ?? {})) {
        const p: V3 = [b.at[0], BASE_Y + b.h, b.at[1]];
        const on = sel?.kind === "beacon" && sel.name === name;
        const src = s.light?.sources.includes(name);
        this.gems.add(p, on ? 1.35 : 1, isLit(name) ? COL.lit : COL.dark);
        if (src) this.rings.add([p[0], p[1] - 0.2, p[2]], 1.1, COL.lit);
        const gy = h.groundAt(p[0], p[2]);
        this.stalks.add([p[0], gy, p[2]], [0.8, Math.max(0.01, p[1] - gy), 0.8], COL.ink);
        if (show.light) handle({ kind: "beacon", name }, p, 3);
        if (show.light && on) {
          const top: V3 = [p[0], p[1] + 1.2 * S, p[2]];
          this.knobs.add(top, 1, COL.lit);
          handle({ kind: "beaconKnob", name }, top, 4);
        }
      }
      for (const name of s.light?.sources ?? []) if (s.nodes[name]) this.rings.add(nodePos(s, name)!, 1.3, COL.lit);
      (s.light?.lanes ?? []).forEach(([a, b], l) => {
        const pa = lightPos(s, a), pb = lightPos(s, b);
        if (!pa || !pb) return;
        const on = !!(L && lit && L.graph.lanes.findIndex(([x, y]) => (L.names[x] === a && L.names[y] === b) || (L.names[x] === b && L.names[y] === a)) >= 0 &&
          (() => {
            const li = L!.graph.lanes.findIndex(([x, y]) => (L!.names[x] === a && L!.names[y] === b) || (L!.names[x] === b && L!.names[y] === a));
            return lit!.beams[li * 2] || lit!.beams[li * 2 + 1];
          })());
        void l;
        const lift = 0.9;
        extras.push({ pts: [pa, pb], width: (on ? 0.32 : 0.2) * W, color: rgba(on ? COL.lit : COL.dark, show.light ? (on ? 0.95 : 0.6) : 0.35), plain: true, lift });
      });
    }
    this.gems.end();

    // ─── Junction arrows (Ways) ────────────────────────────────────────────
    this.arrows.begin();
    if (show.arrows) {
      for (const name of Object.keys(s.nodes)) {
        if (degree(s, name) < 3) continue;
        const p = nodePos(s, name)!;
        const ways = h.waysAt(name);
        const chosen = new Map<number, boolean>();
        for (const w of ways.values()) chosen.set(w.to, (chosen.get(w.to) ?? false) || w.own);
        s.edges.forEach((e, k) => {
          if (e.from !== name && e.to !== name) return;
          const pts = edgePoints(s, e);
          if (pts.length < 2) return;
          const along = e.from === name ? pointAlong(pts, Math.min(0.5, 1.6 / Math.max(1, pathLen(pts)))) : pointAlong(pts, Math.max(0.5, 1 - 1.6 / Math.max(1, pathLen(pts))));
          const dir = new Vector3(along[0] - p[0], 0, along[2] - p[2]).normalize();
          const at: V3 = [p[0] + dir.x * 1.5 * S, p[1] + 0.45 * S, p[2] + dir.z * 1.5 * S];
          const is = chosen.has(k), own = chosen.get(k);
          const hot = hover?.kind === "arrow" && hover.node === name && hover.edge === k;
          this.arrows.add(at, hot ? 1.35 : is ? 1.15 : 0.9, own ? COL.gold : is ? "#ffe6a8" : "#c9b8a8", 0, dir.clone().setY(0.18).normalize().applyAxisAngle(new Vector3(0, 1, 0), 0));
          handle({ kind: "arrow", node: name, edge: k }, at, 4);
        });
      }
    }
    this.arrows.end();

    // ─── Treasures ─────────────────────────────────────────────────────────
    this.acorns.begin();
    if (show.treasures || (s.collectibles?.length ?? 0) > 0) {
      (s.collectibles ?? []).forEach((c, i) => {
        const k = edgeRef(s, c.edge);
        const e = s.edges[k];
        if (!e) return;
        const p = pointAlong(edgePoints(s, e), c.at);
        const at: V3 = [p[0], p[1] + 0.7 * S, p[2]];
        const on = sel?.kind === "treasure" && sel.index === i;
        this.acorns.add(at, on ? 1.4 : 1, COL.gold);
        if (show.treasures) handle({ kind: "treasure", index: i }, at, 3);
      });
    }
    this.acorns.end();

    // ─── Ring gizmo on the selected prop ───────────────────────────────────
    if (sel?.kind === "prop" && s.props?.[sel.index]) {
      const pr = s.props[sel.index]!;
      const y = h.groundAt(pr.at[0], pr.at[1]) + 0.12;
      const r = Math.max(0.9, h.propRadius(sel.index) * 1.15);
      const ring: V3[] = [];
      for (let a = 0; a <= 48; a++) {
        const t = (a / 48) * Math.PI * 2;
        ring.push([pr.at[0] + Math.cos(t) * r, y, pr.at[1] + Math.sin(t) * r]);
      }
      extras.push({ pts: ring, width: 0.18 * W, color: rgba(COL.sel, 0.95), lift: 0 });
      const rot = ((pr.rot ?? 0) * Math.PI) / 180;
      const knob: V3 = [pr.at[0] + Math.cos(-rot) * r, y + 0.1, pr.at[1] + Math.sin(-rot) * r];
      this.knobs.add(knob, 1, COL.sel);
      handle({ kind: "propRing", index: sel.index }, knob, 5);
    }

    // ─── The line being drawn ──────────────────────────────────────────────
    if (h.draft && h.draft.pts.length >= 2) {
      extras.push({ pts: h.draft.pts, width: 0.5 * W, color: rgba(h.draft.color, 0.95), dashed: true, lift: 0.12 });
      for (const p of h.draft.pts.slice(0, -1)) this.beads.add([p[0], p[1] + 0.15, p[2]], 1.1, h.draft.color);
    }

    // ─── Footprints (the flow test) ────────────────────────────────────────
    this.feet.begin();
    const f = h.footprints;
    // Little footprints, left and right of the way they walked: green for those who got home.
    if (f && show.paths > 0.5) for (let i = 0, n = 0; i + 3 < f.length; i += 4, n++) {
      const side = n % 2 ? 0.16 : -0.16;
      this.feet.add([f[i]! + side, f[i + 1]! + 0.14, f[i + 2]! - side * 0.6], 0.8, f[i + 3]! > 0.5 ? COL.home : COL.lost);
    }
    this.feet.end();

    this.paths.set(strips);
    this.extras.set(extras);
    for (const x of [this.pucks, this.rings, this.stalks, this.knobs, this.knobsFaint, this.beads, this.beadsFaint]) x.end();
  }
}

function pathLen(pts: V3[]) {
  let l = 0;
  for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![2] - pts[k - 1]![2]);
  return l;
}
