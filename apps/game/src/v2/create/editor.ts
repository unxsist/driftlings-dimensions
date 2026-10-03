import { MathUtils, Vector2, Vector3, type WebGPURenderer } from "three/webgpu";
import { PathSim, bakeLight, fingerprint, type LightGraph, type PathLevel, type QVec } from "@driftlings/pathsim";
import { BASE_Y, PROBLEM_TEXT, compile, problemWords, validate, type LevelSpec, type Problem } from "@driftlings/levels3";
import type { World } from "../world/world";
import type { PlayControls } from "../play/controls";
import { disposeObject } from "../world/dispose";
import { stageLevel } from "../path/stage";
import { LinkProps } from "../path/linkProps";
import { landmarksOf } from "../world/village";
import type { HomeTree, StonePortal } from "../world/home3d";
import { settings } from "../ui/settings";
import { Doc, type ChangeWhy, type Sel } from "./doc";
import { Overlay, type Hit, type OverlayHost, type Show } from "./overlay";
import { Picker, type HitKind } from "./pick";
import { Labels, type Label } from "./labels";
import { PropLayer } from "./props";
import { Flow } from "./flow";
import type { FlowResult } from "./flowWorker";
import { IslandGrower, type Grown } from "./island";
import { bounds, degree, edgePoints, lightPos, nodePos, pointAlong, slopes, TOO_STEEP, GROUND_KINDS, type V3 } from "./geometry";
import { keepOnMap, setKind } from "./ops";
import { putIsland, type Island } from "./drafts";
import { KIND } from "./kinds";
import { num, t } from "../i18n";
import type { MenuItem, Ptr, Tool, ToolId } from "./tools/tool";

/** The gameplay key a kept clear holds for: the level's fingerprint, leaving out stars, par and the time limit (they change the score's bands, not the run). */
export function clearKey(level: PathLevel): string {
  return fingerprint({ ...level, stars: [0, 0], parTime: 0, timeLimit: 0 });
}

export interface EditorParts {
  renderer: WebGPURenderer;
  canvas: HTMLCanvasElement;
  world: World;
  controls: PlayControls;
  island: IslandGrower;
  root: HTMLElement;
}

const NO_SHOW: Show = { pucks: false, knobs: false, beads: false, lands: false, brooks: false, light: false, arrows: false, treasures: false, paths: 1 };

/**
 * The editor: the level being made (`doc`), the island it grows, and the three feedback layers.
 *
 *   instant  every change: compile and check on the main thread, redraw the overlay (paths
 *            tinted by slope, points, handles) and the labels;
 *   flow     ~250 ms later: a worker plays it left alone (and the kept clear) → footprints;
 *   island   ~400 ms after a path, land or brook edit settles: the terrain grows again in a
 *            worker and the island is re-dressed (props and weather never wait for that).
 *
 * It routes the pointer to the current tool, turns the camera when a drag grabs nothing, and
 * keeps the draft saved.
 */
export class Editor implements OverlayHost {
  readonly doc: Doc;
  readonly world: World;
  readonly controls: PlayControls;
  readonly island: IslandGrower;
  readonly overlay: Overlay;
  readonly labels: Labels;
  readonly pick: Picker;
  readonly props: PropLayer;
  readonly flow = new Flow();
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGPURenderer;
  readonly root: HTMLElement;
  record: Island;
  tools = {} as Record<ToolId, Tool>;
  /** The screen around the island (ui/shell.ts). */
  ui: { test(): Promise<void>; drawer(open: boolean): void; readonly upright: boolean } | null = null;
  tool!: Tool;
  mode: "edit" | "test" = "edit";

  // ─── What the overlay reads ───────────────────────────────────────────────
  hover: Hit | null = null;
  draft: { pts: V3[]; color: string } | null = null;
  tierAt: V3 | null = null;
  footprints: Float32Array | null = null;
  light: { graph: LightGraph; names: string[]; prisms: Set<string> } | null = null;
  /** Show the light as if a prism stood on every prism spot. */
  prismPreview = false;

  // ─── The level as it stands ───────────────────────────────────────────────
  problems: Problem[] = [];
  /** The compiled level and its clear key, when the level compiles. */
  compiled: { level: PathLevel; key: string } | null = null;
  flowResult: FlowResult | null = null;
  /** Extra labels a tool shows (the height bubble…). */
  bubbles: Label[] = [];

  /** Listeners for the UI (top bar, panel, checklist). */
  onRefresh: (why: ChangeWhy | "select" | "tool" | "flow" | "grow") => void = () => {};
  onMenu: (items: MenuItem[], x: number, y: number) => void = () => {};
  onToast: (text: string, tone?: "ok" | "warn" | "bad") => void = () => {};

  private gesture: { kind: "pending" | "orbit" | "pan" | "tool"; x: number; y: number; moved: number; button: number; touch: boolean; id: number; t: number } | null = null;
  private longPress = 0;
  private spaceDown = false;
  private saveTimer = 0;
  private stage: { entrance: StonePortal; homes: { tree: HomeTree }[]; links: LinkProps | null; sim: PathSim | null } | null = null;
  private stageKey = "";

  constructor(o: EditorParts, record: Island) {
    this.world = o.world;
    this.controls = o.controls;
    this.island = o.island;
    this.canvas = o.canvas;
    this.renderer = o.renderer;
    this.root = o.root;
    this.record = record;
    this.doc = new Doc(record.spec);
    const scene = this.world.scene;
    this.props = new PropLayer(scene, (x, z) => this.island.groundAt(x, z));
    this.props.onLoaded = () => this.syncProps();
    this.overlay = new Overlay(scene, this);
    this.labels = new Labels(o.root, this.world.rig.camera);
    this.pick = new Picker(this.world.rig.camera, {
      handles: () => this.overlay.handles,
      spec: () => this.spec,
      ground: (ndc) => this.world.pickGround(ndc),
      propSphere: (i) => this.props.sphere(i, this.spec.props),
    });
    this.flow.onResult = (r) => {
      this.flowResult = r;
      this.footprints = r.ok ? r.dots : null;
      this.overlay.rebuild();
      this.onRefresh("flow");
    };
    this.doc.onChange((why) => this.changed(why));
    this.doc.onSelect(() => {
      this.overlay.rebuild();
      this.relabel();
      this.onRefresh("select");
    });
    this.listen();
  }

  get spec(): LevelSpec {
    return this.doc.spec;
  }
  get sel(): Sel {
    return this.doc.sel;
  }
  get multi() {
    return this.doc.multi;
  }
  get show(): Show {
    return { ...NO_SHOW, ...this.tool.show };
  }
  get touch() {
    return matchMedia("(pointer: coarse)").matches;
  }

  // ─── Tools ────────────────────────────────────────────────────────────────
  setTool(id: ToolId) {
    if (this.tool?.id === id) return;
    this.tool?.cancel?.();
    this.tool?.leave?.();
    this.tool = this.tools[id];
    this.hover = null;
    this.draft = null;
    this.tool.enter?.();
    this.overlay.rebuild();
    this.relabel();
    this.onRefresh("tool");
  }

  // ─── Changes ──────────────────────────────────────────────────────────────
  /** Compile and check now (the instant layer), redraw, and start the slower layers. */
  private changed(why: ChangeWhy) {
    const s = this.spec;
    this.problems = validate(s);
    this.compiled = null;
    if (!this.problems.some((p) => p.level === "error")) {
      try {
        const level = compile(s).level;
        this.compiled = { level, key: clearKey(level) };
      } catch (e) {
        const error = (e as Error).message.replace(/^[^:]*: /, "");
        this.problems.unshift({ code: "compile", level: "error", msg: "compile", params: { error }, text: problemWords(PROBLEM_TEXT, "compile", { error }) });
      }
    }
    this.light = this.lightPreview();
    this.syncProps();
    this.overlay.rebuild();
    this.relabel();
    this.applyWeather();
    // The flow test follows every change (a drag too); the island waits until it's let go.
    this.flow.request(s, this.record.clear?.replay);
    if (why !== "live") {
      this.island.request(s, why === "load" ? 0 : 400);
      this.saveSoon();
    }
    this.onRefresh(why);
  }

  /** The level's sky on the shell: what it sets, and the world's own for what it doesn't. */
  applyWeather() {
    const shell = this.world.shell, want = this.spec.weather ?? {}, cur = shell.weather as Record<string, number | undefined>;
    let reset = false;
    for (const k of Object.keys(cur)) if ((want as Record<string, number | undefined>)[k] === undefined) {
      if (k === "sunAz") shell.setWeather({ sunAz: (0.3 * 180) / Math.PI });
      delete cur[k];
      reset = true;
    }
    if (reset) shell.setTheme(this.spec.world);
    shell.setWeather(want);
  }

  syncProps() {
    this.props.sync(this.spec.props);
  }

  /** The kept clear still holds for the level as it is. */
  clearValid(): boolean {
    return !!this.record.clear && !!this.compiled && this.record.clear.key === this.compiled.key;
  }

  /** Redo the light preview (prisms shown or not). */
  refreshLight() {
    this.light = this.lightPreview();
    this.overlay.rebuild();
  }

  /** The light, baked straight from the spec (even while the level doesn't compile). */
  private lightPreview(): Editor["light"] {
    const s = this.spec;
    const beacons = s.beacons ?? {};
    const named = new Set<string>([...(s.light?.sources ?? []), ...(s.light?.lanes ?? []).flat()]);
    for (const e of s.edges) if (e.power) named.add(e.power);
    const own = (n: string) => Object.prototype.hasOwnProperty.call(beacons, n);
    const nodeNames = Object.keys(s.nodes);
    const names = [...Object.keys(beacons), ...nodeNames.filter((n) => named.has(n) && !own(n))];
    if (!names.length || !s.light) return null;
    const pts: QVec[] = names.map((n) => {
      const p = lightPos(s, n) ?? [0, 0, 0];
      return [Math.round(p[0] * 1024), Math.round(p[1] * 1024), Math.round(p[2] * 1024)];
    });
    const at = (n: string) => names.indexOf(n);
    const lanes = s.light.lanes.filter(([a, b]) => at(a) >= 0 && at(b) >= 0 && a !== b).map(([a, b]) => [at(a), at(b)] as [number, number]);
    const sources = s.light.sources.map(at).filter((k) => k >= 0);
    const graph = bakeLight(pts, names.map((n) => (own(n) ? -1 : nodeNames.indexOf(n))), lanes, sources);
    const prisms = new Set(this.prismPreview ? nodeNames.filter((n) => s.nodes[n]!.facet) : []);
    return { graph, names, prisms };
  }

  /** Keep the draft (a moment after the last change). */
  saveSoon() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), 600);
  }
  async save() {
    window.clearTimeout(this.saveTimer);
    this.record.spec = structuredClone(this.spec);
    this.record.updated = Date.now();
    await putIsland(this.record);
  }

  // ─── Labels ───────────────────────────────────────────────────────────────
  /** The words on the map, for the level as it is and the current tool. */
  relabel() {
    const s = this.spec, show = this.show, out: Label[] = [];
    const sel = this.sel, hover = this.hover;
    const close = this.world.rig.zoom > 0.22;
    for (const [name, n] of Object.entries(s.nodes)) {
      const p = nodePos(s, name)!;
      const at = new Vector3(p[0], p[1], p[2]);
      const isSel = sel?.kind === "node" && sel.name === name;
      const isHot = hover && (hover.kind === "node" || hover.kind === "knob") && hover.name === name;
      if (n.entrance) out.push({ key: `n:${name}:role`, at, html: `<span class="in role ent">${t("inspect.wayIn")}</span>`, cls: "", dy: show.knobs ? 84 : 26 });
      else if (n.exit) out.push({ key: `n:${name}:role`, at, html: `<span class="in role home">${t("create.home")}</span>`, cls: "", dy: show.knobs ? 74 : 26 });
      else if ((show.pucks || show.knobs) && (close || isSel || isHot || degree(s, name) >= 3)) {
        out.push({ key: `n:${name}`, at, html: `<span class="in name">${name}</span>`, cls: isSel ? "sel" : "", dy: show.knobs ? 74 : 24 });
      }
      if (show.knobs && (isSel || isHot) && !n.void) out.push({ key: `n:${name}:h`, at, html: `<span class="in hbub">${t("shape.h", { h: fmtH(n.h) })}</span>`, cls: "", dy: -14 });
    }
    // Links: their picture where they are (so a level reads at a glance).
    if (show.paths > 0.5) {
      s.edges.forEach((e, k) => {
        const kind = e.kind ?? "walk";
        const pts = edgePoints(s, e);
        if (pts.length < 2) return;
        if (kind !== "walk") {
          const m = pointAlong(pts, 0.5);
          const info = KIND[kind];
          out.push({ key: `e:${k}`, at: new Vector3(m[0], m[1], m[2]), html: `<span class="in kind" style="--k:${info.color}"><svg viewBox="0 0 24 24">${info.icon}</svg></span>`, cls: "", dy: 18 });
        }
        // Too steep to walk: say so where it is, and offer the fix.
        if (GROUND_KINDS.includes(kind) && (show.pucks || show.knobs || show.beads)) {
          const sl = slopes(pts);
          let worst = 0, at = 0;
          sl.forEach((v, i) => v > worst && ((worst = v), (at = i)));
          if (worst > TOO_STEEP) {
            const p = pts[at]!;
            const A = s.nodes[e.from], B = s.nodes[e.to];
            const up = (A?.h ?? 0) < (B?.h ?? 0);
            out.push({
              key: `steep:${k}`, at: new Vector3(p[0], p[1], p[2]), dy: 34, cls: "",
              html: `<span class="in steep">${up ? t("create.steepClimb") : t("create.steepDrop")}</span>`,
              onClick: () => {
                this.doc.edit((sp) => setKind(sp, k, up ? "climb" : "drop"));
                this.doc.select({ kind: "edge", index: k });
                this.onToast(up ? t("create.nowClimb") : t("create.nowDrop"), "ok");
              },
            });
          }
        }
      });
    }
    if (show.light) for (const [name, b] of Object.entries(s.beacons ?? {})) {
      out.push({ key: `b:${name}`, at: new Vector3(b.at[0], BASE_Y + b.h, b.at[1]), html: `<span class="in name light">${name}</span>`, cls: "", dy: 26 });
    }
    out.push(...this.bubbles);
    this.labels.set(out);
  }

  // ─── Picking helpers for the tools ────────────────────────────────────────
  handleAt(p: Ptr, kinds: HitKind[]): Hit | null {
    return this.pick.handle(p.x, p.y, kinds, p.touch);
  }
  edgeAt(p: Ptr, filter?: (k: number) => boolean) {
    return this.pick.edge(p.x, p.y, p.touch, filter);
  }
  propAt(p: Ptr) {
    return this.pick.prop(p.x, p.y);
  }
  /** The ground under the pointer: the island, or the level plane at height y0 over the sky. */
  groundUnder(p: Ptr, y0 = BASE_Y): { p: Vector3; onIsland: boolean } | null {
    const g = this.pick.ground(p.x, p.y, y0);
    if (g && g.onIsland && !this.island.onIsland(g.p.x, g.p.z)) g.onIsland = false;
    return g;
  }
  /** The ground's height at (x, z) on the island as last grown. */
  groundAt(x: number, z: number) {
    return this.island.groundAt(x, z);
  }
  viewScale() {
    const rig = this.world.rig;
    return MathUtils.clamp(rig.camera.position.distanceTo(rig.target) / 24, 1, 3.2);
  }
  propRadius(i: number) {
    return this.props.radius(i, this.spec.props);
  }
  /** The way unguided Driftlings go at a junction, for each way they arrive (as the game decides). */
  waysAt(node: string): Map<number, { to: number; own: boolean }> {
    const s = this.spec, out = new Map<number, { to: number; own: boolean }>();
    const at = s.edges.flatMap((e, k) => (e.from === node || e.to === node ? [k] : []));
    const p = nodePos(s, node)!;
    const dirOf = (k: number, leaving: boolean): [number, number] => {
      const pts = edgePoints(s, s.edges[k]!);
      const e = s.edges[k]!;
      const near = e.from === node ? pts[Math.min(pts.length - 1, 4)]! : pts[Math.max(0, pts.length - 5)]!;
      const dx = near[0] - p[0], dz = near[2] - p[2], l = Math.hypot(dx, dz) || 1;
      return leaving ? [dx / l, dz / l] : [-dx / l, -dz / l];
    };
    const refs = (k: number) => {
      const e = s.edges[k]!;
      const other = e.from === node ? e.to : e.from;
      return [e.name, other, `${e.from}-${e.to}`].filter(Boolean) as string[];
    };
    for (const inc of at) {
      const e = s.edges[inc]!;
      // One-way links that only leave this point aren't a way in.
      if (["drop", "dig", "climb", "lift", "bounce", "cart", "gust", "updraft"].includes(e.kind ?? "walk") && e.from === node) continue;
      const d = (s.defaults ?? []).find((x) => x.node === node && refs(inc).includes(x.from));
      const to = d ? at.find((k) => k !== inc && refs(k).includes(d.to)) : undefined;
      if (to !== undefined) {
        out.set(inc, { to, own: true });
        continue;
      }
      const [ax, az] = dirOf(inc, false);
      let best = -1, bestDot = -Infinity;
      for (const k of at) {
        if (k === inc) continue;
        const ek = s.edges[k]!;
        if (["drop", "dig", "climb", "lift", "bounce", "cart", "gust", "updraft"].includes(ek.kind ?? "walk") && ek.to === node) continue;
        const [ox, oz] = dirOf(k, true);
        const dot = ax * ox + az * oz;
        if (dot > bestDot) {
          bestDot = dot;
          best = k;
        }
      }
      if (best >= 0) out.set(inc, { to: best, own: false });
    }
    return out;
  }

  // ─── Camera ───────────────────────────────────────────────────────────────
  /**
   * Look at the whole island, in the part of the screen the rail and the panel leave free (the
   * island's middle in the middle of that, all of it in view).
   */
  frameIsland(instant = false, wholeScreen = false) {
    const b = bounds(this.spec, 5);
    // The island as grown reaches past its paths: frame all of it.
    const isl = this.island.current?.gen.decor.island;
    if (isl) {
      b.x0 = Math.min(b.x0, isl.cx - isl.rx);
      b.x1 = Math.max(b.x1, isl.cx + isl.rx);
      b.z0 = Math.min(b.z0, isl.cz - isl.rz);
      b.z1 = Math.max(b.z1, isl.cz + isl.rz);
    }
    const rig = this.world.rig;
    const free = wholeScreen ? { cx: innerWidth / 2, cy: innerHeight / 2, w: innerWidth, h: innerHeight } : this.freeArea();
    const span = Math.max(b.x1 - b.x0, b.z1 - b.z0);
    // Solve for the zoom whose distance shows the span across the free width (dist and fov follow the rig).
    let z = 0;
    for (let k = 0; k <= 40; k++) {
      const zz = k / 40;
      const dist = MathUtils.lerp(78, 4.2, Math.pow(zz, 0.7)), fov = MathUtils.lerp(30, 42, zz);
      const visH = 2 * dist * Math.tan(MathUtils.degToRad(fov) / 2);
      const visW = visH * (innerWidth / innerHeight) * (free.w / innerWidth);
      if (Math.min(visW, (visH * free.h) / innerHeight * 1.5) >= span * 1.12) z = zz;
    }
    const dist = MathUtils.lerp(78, 4.2, Math.pow(z, 0.7)), fov = MathUtils.lerp(30, 42, z);
    const perPx = (2 * dist * Math.tan(MathUtils.degToRad(fov) / 2)) / innerHeight;
    // Shift so the island sits in the middle of the free area, not the screen.
    const offX = (innerWidth / 2 - free.cx) * perPx, offY = (innerHeight / 2 - free.cy) * perPx;
    const yaw = rig.yaw;
    const cx = (b.x0 + b.x1) / 2 + Math.cos(yaw) * offX + Math.sin(yaw) * offY * 1.4;
    const cz = (b.z0 + b.z1) / 2 - Math.sin(yaw) * offX + Math.cos(yaw) * offY * 1.4;
    rig.goal.set(cx, b.y, cz);
    rig.zoomGoal = z;
    if (instant) {
      rig.target.copy(rig.goal);
      rig.zoom = z;
    }
  }

  /** The part of the screen not covered by the editor's boards (px). */
  freeArea(): { cx: number; cy: number; w: number; h: number } {
    const r = (sel: string) => this.root.querySelector(sel)?.getBoundingClientRect();
    const rail = r(".ce-rail"), panel = r(".ce-panel"), top = r(".ce-sign"), acts = r(".ce-acts");
    const portrait = this.ui?.upright ?? innerWidth < innerHeight;
    const x0 = !portrait && rail?.width ? rail.right : 0;
    const x1 = !portrait && panel?.width ? panel.left : innerWidth;
    // Upright, the big buttons hang under the island's sign.
    const y0 = Math.max(top?.height ? top.bottom : 0, portrait && acts?.height ? acts.bottom : 0);
    const y1 = portrait && panel?.height ? panel.top : innerHeight;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: Math.max(200, x1 - x0), h: Math.max(200, y1 - y0) };
  }

  /** Bring a spot to the middle of the view (a little closer if far out). */
  flyTo(at: V3, zoom?: number) {
    const rig = this.world.rig;
    this.controls.cam.centreOn(new Vector3(at[0], at[1], at[2]));
    rig.goal.y = at[1];
    if (zoom !== undefined) rig.zoomGoal = zoom;
    else if (rig.zoomGoal < 0.25) rig.zoomGoal = 0.32;
  }
  /** Where a selection is. */
  whereIs(sel: Sel): V3 | null {
    const s = this.spec;
    if (!sel) return null;
    switch (sel.kind) {
      case "node": return nodePos(s, sel.name);
      case "edge": return s.edges[sel.index] ? pointAlong(edgePoints(s, s.edges[sel.index]!), 0.5) : null;
      case "via": {
        const v = s.edges[sel.edge]?.via?.[sel.k];
        return v ? [v[0], this.island.groundAt(v[0], v[1]), v[1]] : null;
      }
      case "prop": {
        const p = s.props?.[sel.index];
        return p ? [p.at[0], this.island.groundAt(p.at[0], p.at[1]), p.at[1]] : null;
      }
      case "land": {
        const l = s.lands?.[sel.index];
        return l ? [l.at[0], BASE_Y + l.h, l.at[1]] : null;
      }
      case "brook": {
        const b = s.brooks?.[sel.index]?.[0];
        return b ? [b[0], this.island.groundAt(b[0], b[1]), b[1]] : null;
      }
      case "beacon": return lightPos(s, sel.name);
      case "treasure": return null;
    }
  }

  private orbit(dx: number, dy: number) {
    const rig = this.world.rig, prefs = settings().controls.camera;
    rig.yaw -= dx * 0.006 * prefs.rotate;
    rig.pitchBias = MathUtils.clamp(rig.pitchBias + dy * 0.004 * prefs.rotate * (prefs.invertY ? -1 : 1), -0.3, 0.75);
  }

  // ─── The pointer ──────────────────────────────────────────────────────────
  private ptr(e: PointerEvent): Ptr {
    return { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" || e.pointerType === "pen", shift: e.shiftKey || e.metaKey || e.ctrlKey, button: e.button };
  }

  private listen() {
    const c = this.canvas;
    this.controls.onGesture = () => {
      // A second finger: whatever one finger was doing stops (a pinch never edits).
      window.clearTimeout(this.longPress);
      if (this.gesture?.kind === "tool") {
        this.tool.release?.(this.lastPtr ?? { x: 0, y: 0, touch: true, shift: false, button: 0 });
        this.doc.end();
      }
      this.gesture = null;
    };
    c.addEventListener("pointerdown", (e) => this.down(e));
    window.addEventListener("pointermove", (e) => this.move(e));
    window.addEventListener("pointerup", (e) => this.up(e));
    window.addEventListener("pointercancel", (e) => this.up(e, true));
    c.addEventListener("pointerleave", () => {
      if (this.mode !== "edit" || this.gesture) return;
      this.setHover(null);
      this.props.hideGhost();
    });
    window.addEventListener("keydown", (e) => this.key(e));
    window.addEventListener("keyup", (e) => {
      if (e.key === " ") this.spaceDown = false;
    });
    addEventListener("blur", () => (this.spaceDown = false));
  }

  private lastPtr: Ptr | null = null;

  private down(e: PointerEvent) {
    if (this.mode !== "edit" || this.controls.twoFinger.active) return;
    const p = this.ptr(e);
    this.lastPtr = p;
    this.canvas.setPointerCapture?.(e.pointerId);
    const g = { x: e.clientX, y: e.clientY, moved: 0, button: e.button, touch: p.touch, id: e.pointerId, t: performance.now() };
    if (e.button === 2) {
      this.gesture = { kind: "orbit", ...g };
      return;
    }
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.gesture = { kind: "pan", ...g };
      return;
    }
    if (e.button !== 0) return;
    // A finger held still opens the menu for what's under it (even a handle it took hold of).
    const hold = () => {
      if (!p.touch) return;
      window.clearTimeout(this.longPress);
      this.longPress = window.setTimeout(() => {
        const g2 = this.gesture;
        if (!g2 || g2.id !== e.pointerId || g2.moved > 10 || (g2.kind !== "pending" && g2.kind !== "tool")) return;
        if (g2.kind === "tool") {
          this.tool.release?.(p);
          this.doc.cancel();
        }
        this.gesture = null;
        this.context(p);
      }, 520);
    };
    if (this.tool.grab?.(p)) {
      this.gesture = { kind: "tool", ...g };
      this.overlay.rebuild();
      this.relabel();
      hold();
      return;
    }
    this.gesture = { kind: "pending", ...g };
    hold();
  }

  private move(e: PointerEvent) {
    if (this.mode !== "edit") return;
    const g = this.gesture;
    const p = this.ptr(e);
    this.lastPtr = p;
    if (g && e.pointerId === g.id) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      g.moved += Math.abs(dx) + Math.abs(dy);
      g.x = e.clientX;
      g.y = e.clientY;
      if (this.controls.twoFinger.active) return;
      const slop = g.touch ? 12 : 5;
      if (g.moved > slop) window.clearTimeout(this.longPress);
      if (g.kind === "pending" && g.moved > slop) g.kind = "orbit";
      if (g.kind === "orbit" && g.moved > slop) this.orbit(dx, dy);
      else if (g.kind === "pan") this.controls.cam.panScreen(dx, dy);
      else if (g.kind === "tool") {
        this.tool.drag?.(p);
      }
      return;
    }
    if (!g && e.target === this.canvas) this.setHover(this.tool.hover?.(p) ?? null);
  }

  private up(e: PointerEvent, cancelled = false) {
    if (this.mode !== "edit") return;
    const g = this.gesture;
    if (!g || e.pointerId !== g.id) return;
    window.clearTimeout(this.longPress);
    this.gesture = null;
    const p = this.ptr(e);
    const slop = g.touch ? 12 : 5;
    if (g.kind === "tool") {
      this.tool.release?.(p);
      this.doc.end();
      // A handle pressed and let go without moving: that's a tap on it.
      if (!cancelled && g.moved <= slop) this.tool.tap?.(p);
      this.overlay.rebuild();
      this.relabel();
      return;
    }
    if (cancelled) return;
    if (g.kind === "pending" && g.moved <= slop) this.tool.tap?.(p);
    else if (g.kind === "orbit" && g.button === 2 && g.moved <= slop) this.context(p);
  }

  /** The context menu for what's under the pointer (long-press, right-click). */
  private context(p: Ptr) {
    const items = this.tool.menu?.(p);
    if (items?.length) this.onMenu(items, p.x, p.y);
  }

  setHover(h: Hit | null) {
    if (JSON.stringify(h) === JSON.stringify(this.hover)) return;
    this.hover = h;
    this.overlay.rebuild();
    this.relabel();
    this.canvas.style.cursor = h ? "pointer" : "default";
  }

  private key(e: KeyboardEvent) {
    if (this.mode !== "edit") return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) this.doc.redo();
      else this.doc.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      this.doc.redo();
      return;
    }
    if (mod) return;
    if (e.key === " ") {
      this.spaceDown = true;
      e.preventDefault();
      return;
    }
    if (e.key === "Escape") {
      if (!this.tool.cancel?.()) this.doc.select(null);
      this.doc.multi.clear();
      this.overlay.rebuild();
      return;
    }
    if (e.key === "Enter") {
      this.tool.finish?.();
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      this.tool.remove?.();
      return;
    }
    if (e.key === "f" || e.key === "F") {
      this.frameIsland();
      return;
    }
    const order: ToolId[] = ["paths", "shape", "links", "ways", "land", "light", "dress", "sky", "rules", "checklist"];
    const n = "1234567890".indexOf(e.key);
    if (n >= 0 && order[n] && this.tools[order[n]!] && this.toolAllowed(order[n]!)) this.setTool(order[n]!);
  }

  /** Light is a Crystal Caverns thing (or for a level that already has light). */
  toolAllowed(id: ToolId): boolean {
    if (id !== "light") return true;
    return this.spec.world === "crystal" || !!this.spec.light || !!this.spec.beacons;
  }

  // ─── The island ───────────────────────────────────────────────────────────
  /** The island grew: dress it, stand the props and the portal and home on it, redraw. */
  async grown(g: Grown) {
    const world = this.world;
    if (world.shell.theme.id !== g.spec.world) world.shell.setTheme(g.spec.world);
    const trails = g.gen.compiled.edges.filter((e) => (e.kind === "walk" || e.kind === "tunnel" || e.kind === "blast") && !e.cave).map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
    await world.redress(g.def, { paths: trails, lanterns: (g.spec.skills.lantern ?? 0) > 0, landmarks: landmarksOf(g.gen.level) });
    world.setGrass(settings().graphics.grass);
    this.props.reground(this.spec.props);
    await this.restage(g);
    this.overlay.rebuild();
    this.relabel();
    this.onRefresh("grow");
  }

  /** The portal, the home and the links' props, where the level as grown has them. */
  async restage(g: Grown) {
    let level: PathLevel = g.gen.level;
    try {
      level = compile(g.spec).level;
    } catch {
      /* half-made: the loose level will do */
    }
    const key = JSON.stringify([level.nodes, level.edges.map((e) => [e.a, e.b, e.kind, e.pts.length, e.pts[0], e.pts[e.pts.length - 1]]), level.collectibles, level.entrance]);
    if (key === this.stageKey && this.stage) return;
    this.stageKey = key;
    this.unstage();
    if (!level.nodes.length || !level.edges.length) return;
    const scene = this.world.scene;
    const { entrance, homes } = await stageLevel(scene, level);
    let links: LinkProps | null = null, sim: PathSim | null = null;
    try {
      links = new LinkProps(level, (x, z) => this.island.groundAt(x, z));
      await links.loadKits();
      scene.add(links.group);
      sim = new PathSim(level, 1);
    } catch (e) {
      console.warn("[create] link props:", (e as Error).message);
    }
    this.stage = { entrance, homes, links, sim };
  }

  unstage() {
    if (!this.stage) return;
    disposeObject(this.stage.entrance.group, ...this.stage.homes.map((h) => h.tree.group), this.stage.links?.group);
    this.stage = null;
    this.stageKey = "";
  }

  // ─── A frame ──────────────────────────────────────────────────────────────
  frame(t: number, dt: number) {
    const world = this.world;
    this.controls.cam.update(dt);
    // Handles keep their size on screen: redraw when the camera has moved in or out enough.
    const vs = this.viewScale();
    if (Math.abs(vs - this.overlay.s) / this.overlay.s > 0.08) {
      this.overlay.rebuild();
      this.relabel();
    }
    world.update(t, dt, [], new Vector2(-9, -9));
    if (this.stage) {
      this.stage.entrance.update(t, dt, world.rig.camera.position);
      for (const h of this.stage.homes) h.tree.update(dt, t);
      if (this.stage.links && this.stage.sim) this.stage.links.update(dt, t, this.stage.sim);
    }
    this.labels.place();
    world.render();
  }
}

/** A height as the editor writes it: whole steps plain, half steps to one place ("4", "4.5", or "4,5"). */
export const fmtH = (h: number) => (Number.isInteger(h) ? num(h) : num(h, 1));

/** Keep a level on the map after an edit that may have pushed it off the corner. */
export function settle(spec: LevelSpec) {
  keepOnMap(spec);
}
