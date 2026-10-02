import { Vector3 } from "three/webgpu";
import { BASE_Y } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { fmtH } from "../editor";
import { nodePos, viaHeight } from "../geometry";
import { TOOL_ART } from "../icons";
import { snapH } from "../ops";
import { el, note, pill, section, toggle } from "../ui/widgets";
import { tapWord } from "../../ui/kit";
import type { Hit } from "../overlay";
import { nodeInspector, setViaH, viaInspector } from "./inspect";
import type { MenuItem, Ptr, Tool } from "./tool";

/** Above a point, how high its knob stands (the overlay draws it there too). */
const KNOB = 1.5, VIA_KNOB = 1.1;

/**
 * Shape: heights. Every point and bend has a knob on a stalk: drag it up or down (half a step at
 * a time) and the paths around it re-tint as you go; the bubble says how high it is and how that
 * compares with its neighbour. Pick several points ("pick several", or Shift) to lift them
 * together. Bends without a height of their own follow a smooth blend: "Smooth" puts one back.
 */
export class ShapeTool implements Tool {
  readonly id = "shape" as const;
  readonly name = "Shape";
  readonly art = TOOL_ART.shape!;
  readonly felt = "sky" as const;
  readonly show = { knobs: true, pucks: true, lands: false, paths: 1 };
  private lifting: { hit: Hit; base: Vector3; from: number; start: Record<string, number> } | null = null;
  private several = false;

  constructor(private ed: Editor) {}

  help() {
    return this.lifting ? "Drag up or down: half a step at a time · the paths re-tint as you go" : `Drag a knob up or down to lift a point · ${tapWord()} to pick · ${tapWord()} several to lift them together`;
  }

  hover(p: Ptr): Hit | null {
    return this.ed.handleAt(p, ["knob", "viaKnob", "node"]);
  }

  grab(p: Ptr): boolean {
    const ed = this.ed;
    const h = ed.handleAt(p, ["knob", "viaKnob"]);
    if (!h) return false;
    const s = ed.spec;
    if (h.kind === "knob") {
      const pos = nodePos(s, h.name)!;
      if (!ed.multi.has(h.name)) {
        ed.multi.clear();
        ed.doc.select({ kind: "node", name: h.name });
      }
      const start: Record<string, number> = {};
      for (const n of ed.multi.size ? ed.multi : [h.name]) if (s.nodes[n]) start[n] = s.nodes[n]!.h;
      this.lifting = { hit: h, base: new Vector3(pos[0], pos[1], pos[2]), from: s.nodes[h.name]!.h, start };
    } else if (h.kind === "viaKnob") {
      const v = s.edges[h.edge]!.via![h.k]!;
      const vh = viaHeight(s, h.edge, h.k).h;
      ed.doc.select({ kind: "via", edge: h.edge, k: h.k });
      this.lifting = { hit: h, base: new Vector3(v[0], BASE_Y + vh, v[1]), from: vh, start: {} };
    } else return false;
    ed.doc.begin();
    this.bubble();
    return true;
  }

  drag(p: Ptr) {
    const ed = this.ed, L = this.lifting;
    if (!L) return;
    const off = (L.hit.kind === "knob" ? KNOB : VIA_KNOB) * ed.overlay.s;
    const hit = ed.pick.upright(p.x, p.y, L.base.clone().setY(L.base.y + off));
    if (!hit) return;
    const h = Math.max(-20, Math.min(40, snapH(hit.y - off - BASE_Y)));
    const d = h - L.from;
    ed.doc.live((s) => {
      if (L.hit.kind === "knob") for (const [n, h0] of Object.entries(L.start)) s.nodes[n]!.h = Math.max(-20, Math.min(40, h0 + d));
      else if (L.hit.kind === "viaKnob") setViaH(s, L.hit.edge, L.hit.k, h);
    });
    ed.tierAt = [L.base.x, BASE_Y + h, L.base.z];
    this.bubble();
  }

  release() {
    this.lifting = null;
    this.ed.tierAt = null;
    this.ed.bubbles = [];
    this.ed.relabel();
  }

  /** "h 4.5 · +2 from fork": how high, and against the nearest neighbour along a path. */
  private bubble() {
    const ed = this.ed, L = this.lifting, s = ed.spec;
    if (!L) return;
    let h: number, txt: string;
    if (L.hit.kind === "knob") {
      const name = L.hit.name;
      h = s.nodes[name]!.h;
      const nb = s.edges.flatMap((e) => (e.from === name ? [e.to] : e.to === name ? [e.from] : [])).filter((n) => s.nodes[n] && !s.nodes[n]!.void);
      const pos = nodePos(s, name)!;
      nb.sort((a, b) => dist(s.nodes[a]!.at, pos) - dist(s.nodes[b]!.at, pos));
      const other = nb[0];
      const diff = other ? h - s.nodes[other]!.h : 0;
      txt = `h ${fmtH(h)}${other ? ` · ${diff === 0 ? "level with" : `${diff > 0 ? "+" : "−"}${fmtH(Math.abs(diff))} from`} ${other}` : ""}`;
    } else if (L.hit.kind === "viaKnob") {
      h = viaHeight(s, L.hit.edge, L.hit.k).h;
      txt = `bend h ${fmtH(snapH(h))}`;
    } else return;
    ed.bubbles = [{ key: "lift", at: new Vector3(L.base.x, BASE_Y + h, L.base.z), html: `<span class="in bubble">${txt}</span>`, cls: "", dy: 96 }];
    ed.relabel();
  }

  tap(p: Ptr) {
    const ed = this.ed;
    const h = ed.handleAt(p, ["knob", "viaKnob", "node"]);
    if (h && (h.kind === "knob" || h.kind === "node")) {
      if (this.several || p.shift) {
        if (ed.multi.has(h.name)) ed.multi.delete(h.name);
        else ed.multi.add(h.name);
        if (ed.sel?.kind === "node" && !ed.multi.has(ed.sel.name) && ed.multi.size === 1) ed.multi.add(ed.sel.name);
        ed.doc.select({ kind: "node", name: h.name });
        ed.doc.touchSel();
      } else {
        ed.multi.clear();
        ed.doc.select({ kind: "node", name: h.name });
      }
      return;
    }
    if (h?.kind === "viaKnob") {
      ed.doc.select({ kind: "via", edge: h.edge, k: h.k });
      return;
    }
    ed.multi.clear();
    ed.doc.select(null);
  }

  /** Lift or lower the picked points together. */
  private lift(d: number) {
    const ed = this.ed;
    const names = ed.multi.size ? [...ed.multi] : ed.sel?.kind === "node" ? [ed.sel.name] : [];
    if (!names.length) return;
    ed.doc.edit((s) => {
      for (const n of names) if (s.nodes[n] && !s.nodes[n]!.void) s.nodes[n]!.h = Math.max(-20, Math.min(40, s.nodes[n]!.h + d));
    });
  }

  private all(d: number) {
    this.ed.doc.edit((s) => {
      for (const n of Object.values(s.nodes)) n.h = Math.max(-20, Math.min(40, n.h + d));
    });
  }

  cancel() {
    if (!this.ed.multi.size) return false;
    this.ed.multi.clear();
    this.ed.doc.touchSel();
    return true;
  }

  menu(p: Ptr): MenuItem[] | null {
    const ed = this.ed;
    const h = ed.handleAt(p, ["knob", "node", "viaKnob"]);
    if (h?.kind === "viaKnob") return [{ label: "Smooth (automatic height)", run: () => ed.doc.edit((s) => setViaH(s, h.edge, h.k, undefined)) }];
    if (h && (h.kind === "knob" || h.kind === "node")) {
      ed.doc.select({ kind: "node", name: h.name });
      return [
        { label: "Up half a step", run: () => this.lift(0.5) },
        { label: "Down half a step", run: () => this.lift(-0.5) },
      ];
    }
    return null;
  }

  panel(box: HTMLElement) {
    const ed = this.ed, sel = ed.sel;
    box.append(section("", toggle({ label: "Pick several", sub: `${tapWord(true)} points to add them; lift them together`, on: this.several, onChange: (on) => {
      this.several = on;
      if (!on) ed.multi.clear();
      ed.onRefresh("tool");
    } })));
    if (ed.multi.size > 1) {
      box.append(section(`${ed.multi.size} points picked`,
        note([...ed.multi].join(", ")),
        el("div", { class: "ce-actions" },
          pill("Up ½", () => this.lift(0.5), { color: "sky" }),
          pill("Down ½", () => this.lift(-0.5), { color: "stone" }),
          pill("Up 1", () => this.lift(1), { color: "sky" }),
          pill("Down 1", () => this.lift(-1), { color: "stone" })),
      ));
      return;
    }
    if (sel?.kind === "node") return nodeInspector(ed, box, sel.name);
    if (sel?.kind === "via") return viaInspector(ed, box, sel.edge, sel.k);
    const hs = [...new Set(Object.values(ed.spec.nodes).filter((n) => !n.void).map((n) => n.h))].sort((a, b) => a - b);
    box.append(section("Heights",
      note("Each point has a knob on a stalk: drag it up to raise the land there, down to lower it. Paths turn <b style='color:#c79a10'>butter</b> where they get steep and <b style='color:#d9566a'>rose</b> where they're too steep to walk."),
      note("Tiers a step or more apart become cliffs. Join them with a <b>climb</b>, a <b>drop</b> or a <b>lift</b> (Links).", "dim"),
      hs.length ? note(`The tiers in this level: ${hs.map(fmtH).join(" · ")}`, "dim") : null,
      el("div", { class: "ce-actions" },
        pill("Lift everything ½", () => this.all(0.5), { color: "sky", title: "Every point up half a step" }),
        pill("Lower everything ½", () => this.all(-0.5), { color: "stone", title: "Every point down half a step" })),
    ));
  }
}

const dist = (a: [number, number], p: number[]) => Math.hypot(a[0] - p[0]!, a[1] - p[2]!);
