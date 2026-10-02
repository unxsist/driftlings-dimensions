import type { LevelSpec } from "@driftlings/levels3";

/** What's picked in the editor: a point, a path, a bend, a prop, a meadow, a brook, a beacon, a treasure. */
export type Sel =
  | { kind: "node"; name: string }
  | { kind: "edge"; index: number }
  | { kind: "via"; edge: number; k: number }
  | { kind: "prop"; index: number }
  | { kind: "land"; index: number }
  | { kind: "brook"; index: number; k?: number }
  | { kind: "beacon"; name: string }
  | { kind: "treasure"; index: number }
  | null;

export const sameSel = (a: Sel, b: Sel) => JSON.stringify(a) === JSON.stringify(b);

/** How a change came: live (mid-drag, no undo point yet), a commit, or an undo/redo/load. */
export type ChangeWhy = "live" | "commit" | "history" | "load";

/**
 * The level being made: its spec is the single source of truth. Every edit goes through here, so
 * there's one place for undo and redo (whole snapshots: a spec is small), and everyone who shows
 * the level hears of each change.
 *
 *   doc.edit((s) => …)                  one change, one undo step
 *   doc.begin(); doc.live((s) => …)…; doc.end()   a drag: live changes, one undo step at its end
 */
export class Doc {
  spec: LevelSpec;
  sel: Sel = null;
  /** Points picked together (Shape: raise or lower them as one). */
  multi = new Set<string>();
  /** Goes up with every change (anyone caching by spec can compare). */
  version = 0;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private gesture: string | null = null;
  private changeListeners = new Set<(why: ChangeWhy) => void>();
  private selListeners = new Set<() => void>();

  constructor(spec: LevelSpec) {
    this.spec = spec;
  }

  onChange(f: (why: ChangeWhy) => void): () => void {
    this.changeListeners.add(f);
    return () => this.changeListeners.delete(f);
  }
  onSelect(f: () => void): () => void {
    this.selListeners.add(f);
    return () => this.selListeners.delete(f);
  }

  private emit(why: ChangeWhy) {
    this.version++;
    for (const f of this.changeListeners) f(why);
  }

  select(s: Sel) {
    if (sameSel(s, this.sel)) return;
    this.sel = s;
    for (const f of this.selListeners) f();
  }

  /** Something about the selection changed without it moving (refresh panels). */
  touchSel() {
    for (const f of this.selListeners) f();
  }

  /** One change, one undo step (nothing happens if `f` changes nothing). */
  edit(f: (s: LevelSpec) => void) {
    if (this.gesture !== null) {
      this.live(f);
      return;
    }
    const before = JSON.stringify(this.spec);
    f(this.spec);
    if (JSON.stringify(this.spec) === before) return;
    this.push(before);
    this.emit("commit");
  }

  /** A gesture starts (a drag): live changes follow, and its end makes one undo step. */
  begin() {
    if (this.gesture === null) this.gesture = JSON.stringify(this.spec);
  }
  get dragging() {
    return this.gesture !== null;
  }
  live(f: (s: LevelSpec) => void) {
    if (this.gesture === null) this.begin();
    f(this.spec);
    this.emit("live");
  }
  /** The gesture ends: one undo step if it changed anything. */
  end() {
    const before = this.gesture;
    this.gesture = null;
    if (before === null) return;
    if (JSON.stringify(this.spec) === before) {
      // Still tell everyone the drag is over (the island waits for it).
      this.emit("commit");
      return;
    }
    this.push(before);
    this.emit("commit");
  }
  /** The gesture is called off: back to how it was. */
  cancel() {
    const before = this.gesture;
    this.gesture = null;
    if (before === null) return;
    this.spec = JSON.parse(before);
    this.emit("history");
  }

  private push(before: string) {
    this.undoStack.push(before);
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (this.gesture !== null) this.cancel();
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(JSON.stringify(this.spec));
    this.spec = JSON.parse(s);
    this.fixSel();
    this.emit("history");
  }
  redo() {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(JSON.stringify(this.spec));
    this.spec = JSON.parse(s);
    this.fixSel();
    this.emit("history");
  }

  /** Start over on another level (a draft opened, a new island): no history. */
  load(spec: LevelSpec) {
    this.gesture = null;
    this.spec = spec;
    this.undoStack = [];
    this.redoStack = [];
    this.multi.clear();
    this.sel = null;
    this.emit("load");
    for (const f of this.selListeners) f();
  }

  /** After undo/redo the selection may point at nothing: drop it then. */
  private fixSel() {
    const s = this.sel, sp = this.spec;
    const ok =
      !s ||
      (s.kind === "node" && !!sp.nodes[s.name]) ||
      (s.kind === "edge" && s.index < sp.edges.length) ||
      (s.kind === "via" && (sp.edges[s.edge]?.via?.length ?? 0) > s.k) ||
      (s.kind === "prop" && s.index < (sp.props?.length ?? 0)) ||
      (s.kind === "land" && s.index < (sp.lands?.length ?? 0)) ||
      (s.kind === "brook" && s.index < (sp.brooks?.length ?? 0)) ||
      (s.kind === "beacon" && !!sp.beacons?.[s.name]) ||
      (s.kind === "treasure" && s.index < (sp.collectibles?.length ?? 0));
    for (const n of [...this.multi]) if (!sp.nodes[n]) this.multi.delete(n);
    if (!ok) this.sel = null;
    for (const f of this.selListeners) f();
  }
}
