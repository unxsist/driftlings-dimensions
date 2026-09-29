import { Dir, Mat, PHASE_A, PHASE_B, PHASE_BOTH, type Pos } from "@lr/sim";
import { toast } from "../app/controller";
import type { EditorView } from "./editorView";
import {
  MATERIALS, addHazard, boxCarve, boxHeight, cancelPending, entityAt, entityKind, entFacing, entranceLift, getMat, idx, inBounds, layer, level,
  material, nextPair, padDir, pending, phaseBrush, pushUndo, redo, removeEntityAt, setBoxCarve, setCamSnap, setHover, setLayer,
  setLinkDraft, setMaterial, setPending, setPhaseBrush, setTool, setViewPhase, setVoxel, setVoxelPhase, tool, touch, undo, viewPhase,
  type Tool,
} from "./store";

export const TOOL_COLORS: Record<Tool, string> = {
  place: "#6fc39a", erase: "#e0685a", paint: "#e8b04a", box: "#6fa8e0", eyedrop: "#ffffff", phase: "#9d8ae0", entity: "#f2c35b",
};

const key = (p: readonly number[]) => `${p[0]},${p[1]},${p[2]}`;
const add = (a: Pos, b: Pos): Pos => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

interface Stroke {
  tool: Tool;
  planeY: number;
  start: Pos;
  end: Pos;
  last: string;
  undone: boolean;
  /** Rectangle drags: box fill and water/lava. */
  rect: boolean;
}

/**
 * Pointer & keyboard handling for the editor canvas overlay: camera (right-drag orbit,
 * wheel zoom, middle/shift-drag pan) and the editing tools.
 */
export class EditorInput {
  private view: EditorView;
  private el: HTMLElement;
  private drag: { mode: "orbit" | "pan" | "tool"; x: number; y: number } | null = null;
  private stroke: Stroke | null = null;
  private off: (() => void)[] = [];

  constructor(view: EditorView, el: HTMLElement) {
    this.view = view;
    this.el = el;
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      el.addEventListener(t, f as EventListener, o);
      this.off.push(() => el.removeEventListener(t, f as EventListener));
    };
    on("contextmenu", (e) => e.preventDefault());
    on("pointerdown", (e) => this.down(e));
    on("pointermove", (e) => this.move(e));
    on("pointerup", (e) => this.up(e));
    on("pointercancel", (e) => this.up(e));
    on("pointerleave", () => {
      if (!this.drag) {
        setHover(null);
        this.view.setHover(null);
      }
    });
    on("wheel", (e) => {
      e.preventDefault();
      this.view.rig.zoom(e.deltaY);
    }, { passive: false });
    const kd = (e: KeyboardEvent) => this.key(e);
    window.addEventListener("keydown", kd);
    this.off.push(() => window.removeEventListener("keydown", kd));
  }

  dispose() {
    this.off.forEach((f) => f());
  }

  private setMouse(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    this.view.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  // ─── Targets ──────────────────────────────────────────────────────────────

  /** The cell a tool acts on right now, plus whether it's an entity cell (for erase). */
  target(t: Tool = tool()): { cell: Pos; entity: boolean } | null {
    const v = this.view;
    const adjacent = t === "place" || t === "entity" || (t === "box" && !boxCarve());
    if (adjacent) {
      const h = v.pick(false);
      if (h) {
        const c = add(h.cell, h.normal);
        return inBounds(...c) ? { cell: c, entity: false } : null;
      }
      const p = v.planeCell(layer());
      return p ? { cell: p, entity: false } : null;
    }
    const h = v.pick(t === "erase");
    return h ? { cell: h.cell, entity: h.entity } : null;
  }

  private entityCell(c: Pos): Pos {
    if (entityKind() !== "entrance") return c;
    return [c[0], Math.min(level.size[1] - 1, c[1] + entranceLift()), c[2]];
  }

  refreshHover() {
    const s = this.stroke;
    const t = tool();
    if (s?.rect) {
      const top = s.tool === "box" && !boxCarve() ? s.start[1] + boxHeight() - 1 : s.tool === "box" ? s.start[1] - boxHeight() + 1 : s.start[1];
      this.view.setHover(s.start, [s.end[0], top, s.end[2]], TOOL_COLORS[s.tool]);
      const w = Math.abs(s.end[0] - s.start[0]) + 1, d = Math.abs(s.end[2] - s.start[2]) + 1;
      setHover({ cell: s.end, what: `${w} × ${d}${s.tool === "box" ? ` × ${boxHeight()}` : ""}` });
      return;
    }
    const tg = this.target();
    if (!tg) {
      this.view.setHover(null);
      setHover(null);
      return;
    }
    let cell = tg.cell;
    if (t === "entity") cell = this.entityCell(cell);
    let color = TOOL_COLORS[t];
    if (t === "box" && boxCarve()) color = TOOL_COLORS.erase;
    if (t === "box") this.view.setHover(cell, boxCarve() ? [cell[0], cell[1] - boxHeight() + 1, cell[2]] : [cell[0], cell[1] + boxHeight() - 1, cell[2]], color);
    else this.view.setHover(cell, null, color);
    const ent = entityAt(cell);
    const m = getMat(...cell);
    const matName = MATERIALS.find((x) => x.id === m)?.name;
    const ph = m ? level.phase[idx(...cell)] : PHASE_BOTH;
    const phName = ph === PHASE_A ? " (world A)" : ph === PHASE_B ? " (world B)" : "";
    setHover({ cell, what: ent ?? (matName ? matName + phName : "air") });
  }

  // ─── Pointer ──────────────────────────────────────────────────────────────

  private down(e: PointerEvent) {
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointer */
    }
    this.setMouse(e);
    if (e.button === 2) {
      this.drag = { mode: "orbit", x: e.clientX, y: e.clientY };
      this.view.rig.free = true;
      this.view.rig.orbiting = true;
      return;
    }
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      e.preventDefault();
      this.drag = { mode: "pan", x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;
    this.drag = { mode: "tool", x: e.clientX, y: e.clientY };
    this.begin();
  }

  private move(e: PointerEvent) {
    this.setMouse(e);
    const d = this.drag;
    if (d) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      if (d.mode === "orbit") {
        this.view.rig.orbitBy(dx, dy);
        return;
      }
      if (d.mode === "pan") {
        this.view.rig.pan(dx, dy);
        return;
      }
      this.continue();
    }
    this.refreshHover();
  }

  private up(e: PointerEvent) {
    const d = this.drag;
    this.drag = null;
    try {
      this.el.releasePointerCapture(e.pointerId);
    } catch {
      /* not captured */
    }
    if (d?.mode === "orbit") {
      this.view.rig.orbiting = false;
      this.view.rig.endOrbit();
    }
    if (d?.mode === "tool") this.end();
    this.refreshHover();
  }

  // ─── Strokes ──────────────────────────────────────────────────────────────

  private undoOnce(s: Stroke) {
    if (s.undone) return;
    s.undone = true;
    pushUndo();
  }

  private begin() {
    const t = tool();
    const tg = this.target(t);
    if (!tg) return;
    const kind = entityKind();
    const rect = t === "box" || (t === "entity" && (kind === "water" || kind === "lava"));
    const s: Stroke = { tool: t, planeY: tg.cell[1], start: tg.cell, end: tg.cell, last: "", undone: false, rect };
    this.stroke = s;
    if (rect) {
      this.refreshHover();
      return;
    }
    if (t === "eyedrop") {
      const m = getMat(...tg.cell);
      if (m !== Mat.AIR) {
        setMaterial(m);
        setPhaseBrush(level.phase[idx(...tg.cell)]!);
        setTool("place");
        toast(`Picked ${MATERIALS.find((x) => x.id === m)?.name ?? "material"}`, "info", 1200);
      }
      this.stroke = null;
      return;
    }
    if (t === "entity") {
      this.placeEntity(tg.cell);
      this.stroke = null;
      return;
    }
    this.apply(s, tg.cell, tg.entity);
  }

  private continue() {
    const s = this.stroke;
    if (!s) return;
    if (s.rect) {
      const p = this.view.planeCell(s.planeY, true);
      if (p) s.end = p;
      return;
    }
    if (s.tool === "place") {
      // Painting blocks stays on the row you started on, so strokes don't climb towards the camera.
      const p = this.view.planeCell(s.planeY, true);
      if (p) this.apply(s, p, false);
      return;
    }
    const tg = this.target(s.tool);
    if (tg) this.apply(s, tg.cell, tg.entity);
  }

  private end() {
    const s = this.stroke;
    this.stroke = null;
    if (!s?.rect) return;
    const x0 = Math.min(s.start[0], s.end[0]), x1 = Math.max(s.start[0], s.end[0]);
    const z0 = Math.min(s.start[2], s.end[2]), z1 = Math.max(s.start[2], s.end[2]);
    if (s.tool === "box") {
      const h = boxHeight();
      const [y0, y1] = boxCarve() ? [s.start[1] - h + 1, s.start[1]] : [s.start[1], s.start[1] + h - 1];
      pushUndo();
      let n = 0;
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++)
          for (let x = x0; x <= x1; x++) if (setVoxel(x, y, z, boxCarve() ? Mat.AIR : material(), phaseBrush())) n++;
      if (n) touch({ terrain: true });
      return;
    }
    // Water / lava pool.
    pushUndo();
    addHazard({ kind: entityKind() as "water" | "lava", pos: [x0, s.start[1], z0], size: [x1 - x0 + 1, 1, z1 - z0 + 1] });
    touch({ entities: true });
  }

  private apply(s: Stroke, c: Pos, entity: boolean) {
    const k = key(c);
    if (k === s.last) return;
    s.last = k;
    const [x, y, z] = c;
    switch (s.tool) {
      case "place":
        if (getMat(x, y, z) !== Mat.AIR && getMat(x, y, z) === material()) return;
        this.undoOnce(s);
        if (setVoxel(x, y, z, material(), phaseBrush())) touch({ terrain: true });
        break;
      case "erase":
        this.undoOnce(s);
        if (entity) {
          if (removeEntityAt(c)) touch({ entities: true });
        } else if (setVoxel(x, y, z, Mat.AIR)) touch({ terrain: true });
        break;
      case "paint": {
        const m = getMat(x, y, z);
        if (m === Mat.AIR || m === material()) return;
        this.undoOnce(s);
        if (setVoxel(x, y, z, material(), level.phase[idx(x, y, z)]!)) touch({ terrain: true });
        break;
      }
      case "phase":
        if (getMat(x, y, z) === Mat.AIR || level.phase[idx(x, y, z)] === phaseBrush()) return;
        this.undoOnce(s);
        if (setVoxelPhase(x, y, z, phaseBrush())) touch({ terrain: true });
        break;
    }
  }

  private placeEntity(c0: Pos) {
    const kind = entityKind();
    const c = this.entityCell(c0);
    const pend = pending();
    const hz = level.hazards ?? [];
    switch (kind) {
      case "entrance": {
        if (level.entrances.length >= 8) return void toast("At most 8 entrances", "info", 1800);
        pushUndo();
        removeEntityAt(c);
        level.entrances = [...level.entrances, { pos: c, facing: entFacing() }];
        break;
      }
      case "exit":
      case "secret": {
        if (level.exits.length >= 8) return void toast("At most 8 exits", "info", 1800);
        pushUndo();
        removeEntityAt(c);
        level.exits = [...level.exits, kind === "secret" ? { pos: c, secret: true } : { pos: c }];
        break;
      }
      case "gem":
      case "golden":
      case "phaseGate":
      case "gravityPad": {
        pushUndo();
        removeEntityAt(c);
        const k = kind === "gem" ? "collectible" : kind;
        addHazard(kind === "gravityPad" ? { kind: "gravityPad", pos: c, dir: padDir() } : { kind: k, pos: c });
        break;
      }
      case "teleporter": {
        if (pend?.kind === "teleporter") {
          if (key(pend.from) === key(c)) return;
          pushUndo();
          addHazard({ kind: "teleporter", pos: c, pair: pend.pair, receiver: true });
          setPending(null);
          this.view.setMarker(null);
          toast("Teleporter pair linked ✿", "info", 1500);
        } else {
          pushUndo();
          removeEntityAt(c);
          const pair = nextPair();
          addHazard({ kind: "teleporter", pos: c, pair });
          setPending({ kind: "teleporter", pair, from: c });
          this.view.setMarker(c);
        }
        break;
      }
      case "link": {
        if (pend?.kind === "link") {
          if (key(pend.from) === key(c)) return;
          const dx = c[0] - pend.from[0], dz = c[2] - pend.from[2];
          const dir = Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? Dir.PX : Dir.NX) : dz >= 0 ? Dir.PZ : Dir.NZ;
          setLinkDraft({ from: pend.from, to: c, dir, snap: this.view.snap });
          setPending(null);
          this.view.setMarker(null);
        } else {
          setPending({ kind: "link", from: c });
          this.view.setMarker(c);
        }
        return;
      }
      default:
        return;
    }
    void hz;
    touch({ entities: true });
  }

  // ─── Keyboard ─────────────────────────────────────────────────────────────

  private key(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && k === "z") {
      e.preventDefault();
      if (e.shiftKey ? redo() : undo()) this.afterHistory();
      return;
    }
    if (mod && k === "y") {
      e.preventDefault();
      if (redo()) this.afterHistory();
      return;
    }
    if (mod) return;
    const tools: Record<string, Tool> = { b: "place", x: "erase", p: "paint", r: "box", i: "eyedrop", h: "phase", n: "entity" };
    if (tools[k]) {
      pickTool(tools[k]!, this);
      return;
    }
    const mat = MATERIALS.find((m) => m.key === k);
    if (mat) {
      setMaterial(mat.id);
      if (tool() !== "place" && tool() !== "paint" && tool() !== "box") setTool("place");
      this.refreshHover();
      return;
    }
    switch (k) {
      case "tab":
        e.preventDefault();
        setViewPhase(1 - viewPhase());
        this.view.setViewPhase(viewPhase());
        break;
      case "q":
      case "e":
        this.view.snapTo(this.view.snap + (k === "q" ? -1 : 1));
        setCamSnap(this.view.snap);
        break;
      case "[":
      case "pagedown":
        setLayer(Math.max(0, layer() - 1));
        this.refreshHover();
        break;
      case "]":
      case "pageup":
        setLayer(Math.min(level.size[1] - 1, layer() + 1));
        this.refreshHover();
        break;
      case "c":
        setBoxCarve(!boxCarve());
        break;
      case "escape":
        cancelPending();
        this.view.setMarker(null);
        break;
      case "arrowleft":
        this.view.rig.pan(40, 0);
        break;
      case "arrowright":
        this.view.rig.pan(-40, 0);
        break;
      case "arrowup":
        this.view.rig.pan(0, 40);
        break;
      case "arrowdown":
        this.view.rig.pan(0, -40);
        break;
    }
  }

  afterHistory() {
    this.view.setMarker(null);
    this.refreshHover();
  }
}

export function pickTool(t: Tool, input?: EditorInput | null) {
  setTool(t);
  if (t !== "entity") cancelPending();
  input?.refreshHover();
}
