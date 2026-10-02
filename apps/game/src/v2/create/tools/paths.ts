import { BASE_Y } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { edgePoints, nearestOn, nodePos, type V3 } from "../geometry";
import { TOOL_ART } from "../icons";
import { addEdge, addNode, addVia, deleteEdges, deleteNode, deleteVia, keepOnMap, round, snapH, splitEdge } from "../ops";
import { el, note, pill, section } from "../ui/widgets";
import { tapWord } from "../../ui/kit";
import type { Hit } from "../overlay";
import { edgeInspector, nodeInspector, setRole, viaInspector } from "./inspect";
import type { MenuItem, Ptr, Tool } from "./tool";

/** Where a path being drawn starts: an existing point, a new point, or a new fork on a path. */
type Start = { kind: "node"; name: string } | { kind: "new"; at: [number, number]; h: number } | { kind: "split"; edge: number; at: [number, number]; h: number };

/**
 * Paths: draw and shape the ways the Driftlings walk.
 *   tap a point (or the ground, or a selected path) to start; tap to bend; tap a point or a path
 *   to join (a path splits into a fork); tap your last bend again (or "End here") to end at a
 *   new point. Drag points and bends to move them. Long-press or right-click for more.
 */
export class PathsTool implements Tool {
  readonly id = "paths" as const;
  readonly name = "Paths";
  readonly art = TOOL_ART.paths!;
  readonly felt = "sage" as const;
  readonly show = { pucks: true, beads: true, treasures: true, brooks: true, paths: 1 };
  private start: Start | null = null;
  private bends: [number, number][] = [];
  private cursor: V3 | null = null;
  private moving: Hit | null = null;
  private lastTap = { x: -99, y: -99, t: 0 };

  constructor(private ed: Editor) {}

  get drawing() {
    return !!this.start;
  }

  help() {
    const t = tapWord(true), t2 = tapWord();
    if (this.start) return `${t} to bend · ${t2} a point or a path to join · ${t2} the last bend again to end there · Esc stops`;
    return `${t} a point or the ground to start a path · drag points and bends to move them · ${t2} a path twice to branch off it`;
  }

  leave() {
    this.cancel();
  }

  private startY(): number {
    const st = this.start, s = this.ed.spec;
    if (!st) return BASE_Y;
    if (st.kind === "node") return nodePos(s, st.name)?.[1] ?? BASE_Y;
    return BASE_Y + st.h;
  }

  private startPos(): V3 | null {
    const st = this.start;
    if (!st) return null;
    if (st.kind === "node") return nodePos(this.ed.spec, st.name);
    return [st.at[0], BASE_Y + st.h, st.at[1]];
  }

  /** The draft line, as the overlay draws it. */
  private redraft() {
    const ed = this.ed, p0 = this.startPos();
    if (!p0) {
      ed.draft = null;
      return;
    }
    const pts: V3[] = [p0, ...this.bends.map(([x, z]) => [x, Math.max(ed.groundAt(x, z), this.startY() - 6), z] as V3)];
    if (this.cursor) pts.push(this.cursor);
    ed.draft = { pts, color: "#fff2d6" };
  }

  hover(p: Ptr): Hit | null {
    const ed = this.ed;
    const h = ed.handleAt(p, ["node", "via"]);
    if (this.start) {
      const g = ed.groundUnder(p, this.startY());
      const e = h ? null : ed.edgeAt(p);
      this.cursor = h?.kind === "node" ? nodePos(ed.spec, h.name) : e ? e.at : g ? [g.p.x, g.onIsland ? g.p.y : this.startY(), g.p.z] : null;
      this.redraft();
      if (!h && e) return { kind: "edge", index: e.index, at: e.at };
      return h;
    }
    if (h) return h;
    const e = ed.edgeAt(p);
    return e ? { kind: "edge", index: e.index, at: e.at } : null;
  }

  grab(p: Ptr): boolean {
    const ed = this.ed;
    const h = ed.handleAt(p, ["node", "via"]);
    if (!h || this.start) return false;
    this.moving = h;
    ed.doc.begin();
    if (h.kind === "node") ed.doc.select({ kind: "node", name: h.name });
    if (h.kind === "via") ed.doc.select({ kind: "via", edge: h.edge, k: h.k });
    return true;
  }

  drag(p: Ptr) {
    const ed = this.ed, m = this.moving;
    if (!m) return;
    if (m.kind === "node") {
      const y = nodePos(ed.spec, m.name)?.[1] ?? BASE_Y;
      const g = ed.pick.plane(p.x, p.y, y);
      if (g) ed.doc.live((s) => (s.nodes[m.name]!.at = [round(g.p.x), round(g.p.z)]));
    } else if (m.kind === "via") {
      const v = ed.spec.edges[m.edge]?.via?.[m.k];
      if (!v) return;
      const g = ed.pick.plane(p.x, p.y, ed.groundAt(v[0], v[1]));
      if (g) ed.doc.live((s) => {
        const w = s.edges[m.edge]!.via![m.k]!;
        s.edges[m.edge]!.via![m.k] = w.length === 3 ? [round(g.p.x), round(g.p.z), w[2]!] : [round(g.p.x), round(g.p.z)];
      });
    }
  }

  release() {
    if (!this.moving) return;
    this.moving = null;
    const [dx, dz] = (() => {
      let d: [number, number] = [0, 0];
      this.ed.doc.live((s) => (d = keepOnMap(s)));
      return d;
    })();
    if (dx || dz) this.ed.world.rig.goal.x += dx, this.ed.world.rig.goal.z += dz;
  }

  tap(p: Ptr) {
    const ed = this.ed, s = ed.spec;
    const dbl = performance.now() - this.lastTap.t < 380 && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 24;
    this.lastTap = { x: p.x, y: p.y, t: performance.now() };
    const h = ed.handleAt(p, ["node", "via"]);
    if (this.start) {
      // Join a point: the path is done.
      if (h?.kind === "node") {
        if (this.start.kind === "node" && this.start.name === h.name && !this.bends.length) return void this.cancel();
        this.commit({ kind: "node", name: h.name });
        return;
      }
      // Join a path: it splits there into a fork.
      const e = ed.edgeAt(p);
      if (e) {
        this.commit({ kind: "split", edge: e.index, at: [e.at[0], e.at[2]], h: e.at[1] - BASE_Y });
        return;
      }
      const g = ed.groundUnder(p, this.startY());
      if (!g) return;
      const last = this.bends[this.bends.length - 1];
      // The last bend again (or a double tap): end here, at a new point.
      if (dbl || (last && Math.hypot(last[0] - g.p.x, last[1] - g.p.z) < (p.touch ? 1.4 : 0.9))) {
        this.finish();
        return;
      }
      this.bends.push([round(g.p.x), round(g.p.z)]);
      this.cursor = [g.p.x, g.p.y, g.p.z];
      this.redraft();
      ed.overlay.rebuild();
      ed.onRefresh("tool");
      return;
    }
    if (h?.kind === "node") {
      ed.doc.select({ kind: "node", name: h.name });
      this.start = { kind: "node", name: h.name };
      this.bends = [];
      this.redraft();
      ed.overlay.rebuild();
      ed.onRefresh("tool");
      return;
    }
    if (h?.kind === "via") {
      ed.doc.select({ kind: "via", edge: h.edge, k: h.k });
      return;
    }
    const e = ed.edgeAt(p);
    if (e) {
      // A path tapped once is picked; tapped again, a branch starts from there.
      if (ed.sel?.kind === "edge" && ed.sel.index === e.index) {
        this.start = { kind: "split", edge: e.index, at: [e.at[0], e.at[2]], h: Math.round((e.at[1] - BASE_Y) * 10) / 10 };
        this.bends = [];
        this.redraft();
        ed.overlay.rebuild();
        ed.onRefresh("tool");
      } else ed.doc.select({ kind: "edge", index: e.index });
      return;
    }
    const g = ed.groundUnder(p, BASE_Y);
    if (!g) return;
    ed.doc.select(null);
    this.start = { kind: "new", at: [round(g.p.x), round(g.p.z)], h: g.onIsland ? snapH(g.p.y - BASE_Y) : 0 };
    this.bends = [];
    this.redraft();
    ed.overlay.rebuild();
    ed.onRefresh("tool");
  }

  /** End the path at a new point where the last bend is. */
  finish(): boolean {
    if (!this.start) return false;
    const last = this.bends.pop();
    if (!last) {
      this.cancel();
      return true;
    }
    const y = this.ed.groundAt(last[0], last[1]);
    const onIsland = this.ed.island.onIsland(last[0], last[1]);
    this.commit({ kind: "new", at: last, h: onIsland ? snapH(y - BASE_Y) : this.startY() - BASE_Y });
    return true;
  }

  private commit(end: Start) {
    const ed = this.ed, start = this.start!;
    const bends = this.bends;
    let made = "";
    let shift: [number, number] = [0, 0];
    ed.doc.edit((s) => {
      const resolve = (st: Start, other?: string): string => {
        if (st.kind === "node") return st.name;
        if (st.kind === "new") return addNode(s, st.at, st.h);
        // Splitting a path changes the edge list; a split later in the same edit counts from there.
        return splitEdge(s, st.edge, st.at[0], st.at[1], st.h) ?? other ?? "";
      };
      let a: string, b: string;
      if (start.kind === "split" && end.kind === "split" && end.edge > start.edge) {
        // The second split's edge moved up one when the first was split in two.
        a = resolve(start);
        b = resolve({ ...end, edge: end.edge + 1 });
      } else if (end.kind === "split" && start.kind === "split" && end.edge === start.edge) {
        a = resolve(start);
        // Same path: it's in two halves now; join whichever half the end lies on.
        const halves = [start.edge, start.edge + 1].filter((k) => s.edges[k]);
        const near = halves.map((k) => ({ k, d: nearestOn(edgePoints(s, s.edges[k]!), end.at[0], end.at[1]).d })).sort((x, y) => x.d - y.d)[0];
        b = resolve({ ...end, edge: near?.k ?? end.edge });
      } else {
        a = resolve(start);
        b = resolve(end);
      }
      if (a === b) return;
      const k = addEdge(s, a, b, bends);
      made = String(k);
      shift = keepOnMap(s);
    });
    if (shift[0] || shift[1]) {
      ed.world.rig.goal.x += shift[0];
      ed.world.rig.goal.z += shift[1];
    }
    const endName = end.kind === "node" ? end.name : null;
    this.start = null;
    this.bends = [];
    this.cursor = null;
    ed.draft = null;
    if (made) {
      ed.doc.select({ kind: "edge", index: Number(made) });
      if (!endName) ed.onToast("A new path. Drag its points to move them; give it heights with Shape.", "ok");
    }
    ed.overlay.rebuild();
    ed.onRefresh("tool");
  }

  cancel(): boolean {
    if (!this.start) return false;
    this.start = null;
    this.bends = [];
    this.cursor = null;
    this.ed.draft = null;
    this.ed.overlay.rebuild();
    this.ed.onRefresh("tool");
    return true;
  }

  remove(): boolean {
    const ed = this.ed, sel = ed.sel;
    if (!sel) return false;
    if (sel.kind === "node") ed.doc.edit((s) => deleteNode(s, sel.name));
    else if (sel.kind === "edge") ed.doc.edit((s) => deleteEdges(s, [sel.index]));
    else if (sel.kind === "via") ed.doc.edit((s) => deleteVia(s, sel.edge, sel.k));
    else return false;
    ed.doc.select(null);
    return true;
  }

  menu(p: Ptr): MenuItem[] | null {
    const ed = this.ed;
    const h = ed.handleAt(p, ["node", "via"]);
    if (h?.kind === "node") {
      ed.doc.select({ kind: "node", name: h.name });
      return [
        { label: "Make it the way in", run: () => setRole(ed, h.name, "entrance") },
        { label: "Make it home", run: () => setRole(ed, h.name, "exit") },
        { label: "Draw a path from here", run: () => this.tap(p) },
        { label: "Delete point", danger: true, run: () => this.remove() },
      ];
    }
    // Near a bend: its own lines first, then the path's (a bend sits on a path).
    const bend: MenuItem[] = [];
    if (h?.kind === "via") {
      ed.doc.select({ kind: "via", edge: h.edge, k: h.k });
      bend.push({ label: "Delete bend", danger: true, run: () => ed.doc.edit((s) => deleteVia(s, h.edge, h.k)) });
      const v = ed.spec.edges[h.edge]?.via?.[h.k];
      if (v && v[2] !== undefined) bend.push({ label: "Smooth this bend's height", run: () => ed.doc.edit((s) => (s.edges[h.edge]!.via![h.k] = [v[0], v[1]])) });
    }
    const e = ed.edgeAt(p);
    if (!e) return bend.length ? bend : null;
    {
      if (!bend.length) ed.doc.select({ kind: "edge", index: e.index });
      return [
        ...bend,
        { label: "Split here (a new point)", run: () => ed.doc.edit((s) => splitEdge(s, e.index, e.at[0], e.at[2], Math.round((e.at[1] - BASE_Y) * 10) / 10)) },
        { label: "Add a bend here", run: () => ed.doc.edit((s) => addVia(s, e.index, e.at[0], e.at[2])) },
        { label: "Branch off from here", run: () => {
          this.start = { kind: "split", edge: e.index, at: [e.at[0], e.at[2]], h: Math.round((e.at[1] - BASE_Y) * 10) / 10 };
          this.bends = [];
          this.redraft();
          ed.overlay.rebuild();
        } },
        { label: "Change what it is…", run: () => {
          ed.setTool("links");
          ed.doc.select({ kind: "edge", index: e.index });
        } },
        { label: "Delete path", danger: true, run: () => {
          ed.doc.edit((s) => deleteEdges(s, [e.index]));
          ed.doc.select(null);
        } },
      ];
    }
  }

  panel(box: HTMLElement) {
    const ed = this.ed, sel = ed.sel;
    if (this.start) {
      box.append(section("Drawing a path",
        note(`${tapWord(true)} the ground to bend it, a point to join it, or a path to make a fork. ${this.bends.length ? `${this.bends.length} bend${this.bends.length > 1 ? "s" : ""} so far.` : ""}`),
        el("div", { class: "ce-actions" },
          pill("End here", () => this.finish(), { color: "moss", title: "End at a new point on the last bend (Enter)" }),
          pill("Stop", () => this.cancel(), { color: "stone", title: "Stop drawing (Esc)" })),
      ));
      return;
    }
    if (sel?.kind === "node") return nodeInspector(ed, box, sel.name);
    if (sel?.kind === "edge") {
      edgeInspector(ed, box, sel.index);
      const e = ed.spec.edges[sel.index];
      if (e) box.append(el("div", { class: "ce-actions" }, pill("Add a bend in the middle", () => ed.doc.edit((s) => {
        const pts = edgePoints(s, s.edges[sel.index]!);
        const m = pts[Math.floor(pts.length / 2)]!;
        addVia(s, sel.index, m[0], m[2]);
      }))));
      return;
    }
    if (sel?.kind === "via") return viaInspector(ed, box, sel.edge, sel.k);
    box.append(section("Paths",
      note("Driftlings walk only on paths. Draw them from the <b>way in</b> (the portal) to <b>home</b> (the lantern tree); the island grows around them."),
      note(`${tapWord(true)} anywhere to start a path, then ${tapWord()} to bend it. ${tapWord(true)} a point or another path to join up: a path you join in the middle becomes a fork.`),
      note("Paths can rise and fall gently. A rose-red stretch is too steep to walk: lift its ends with <b>Shape</b>, or make it a climb or a drop with <b>Links</b>.", "dim"),
    ));
  }

  /** Where along a path a tap fell (for tools that place things on paths). */
  static along(ed: Editor, k: number, x: number, z: number) {
    return nearestOn(edgePoints(ed.spec, ed.spec.edges[k]!), x, z);
  }
}
