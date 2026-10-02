import { Vector3 } from "three/webgpu";
import { BASE_Y } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { fmtH } from "../editor";
import { lightPos, type V3 } from "../geometry";
import { TOOL_ART } from "../icons";
import { deleteBeacon, freshName, round, snapH, toggleLane, toggleSource } from "../ops";
import { chips, el, note, pill, section, stepper, toggle } from "../ui/widgets";
import { tapWord } from "../../ui/kit";
import type { Hit } from "../overlay";
import type { MenuItem, Ptr, Tool } from "./tool";

/**
 * Light (Crystal Caverns): beacons stand free of the paths; lanes join two light points (beacons
 * or path points) that a beam can run along; sources shine on their own; prism spots (path points)
 * split the light every way once a Driftling sets a prism down there. Lit lanes glow gold in the
 * preview, dark ones violet; doors, lifts and runes take their power from a light point (Links).
 */
export class LightTool implements Tool {
  readonly id = "light" as const;
  readonly name = "Light";
  readonly art = TOOL_ART.light!;
  readonly felt = "lilac" as const;
  readonly show = { light: true, pucks: true, paths: 0.8 };
  mode: "beacon" | "lane" = "beacon";
  private laneFrom: string | null = null;
  private lifting: { name: string; base: Vector3 } | null = null;
  private moving: string | null = null;

  constructor(private ed: Editor) {}

  help() {
    if (this.mode === "lane") return this.laneFrom ? `${tapWord(true)} another light point: a lane joins them · ${tapWord()} a lane's ends again to take it away` : `${tapWord(true)} a beacon or a path point to start a lane of light`;
    return `${tapWord(true)} the ground to stand a beacon · drag beacons to move them · ${tapWord()} one to pick it`;
  }

  leave() {
    this.cancel();
  }

  private pointAt(p: Ptr): string | null {
    const h = this.ed.handleAt(p, ["beacon", "node"]);
    return h && (h.kind === "beacon" || h.kind === "node") ? h.name : null;
  }

  hover(p: Ptr): Hit | null {
    const ed = this.ed;
    const h = ed.handleAt(p, ["beaconKnob", "beacon", "node"]);
    if (this.mode === "lane" && this.laneFrom) {
      const a = lightPos(ed.spec, this.laneFrom);
      const name = h && (h.kind === "beacon" || h.kind === "node") ? h.name : null;
      const g = ed.groundUnder(p, BASE_Y);
      const b: V3 | null = name ? lightPos(ed.spec, name) : g ? [g.p.x, g.p.y + 0.9, g.p.z] : null;
      ed.draft = a && b ? { pts: [[a[0], a[1] + 0.9, a[2]], [b[0], b[1] + (name ? 0.9 : 0), b[2]]], color: "#ffd27a" } : null;
    }
    return h;
  }

  grab(p: Ptr): boolean {
    const ed = this.ed;
    const h = ed.handleAt(p, ["beaconKnob", "beacon"]);
    if (!h) return false;
    if (h.kind === "beaconKnob") {
      const b = ed.spec.beacons![h.name]!;
      this.lifting = { name: h.name, base: new Vector3(b.at[0], BASE_Y + b.h + 1.2 * ed.overlay.s, b.at[1]) };
    } else if (h.kind === "beacon" && this.mode === "beacon") {
      this.moving = h.name;
      ed.doc.select({ kind: "beacon", name: h.name });
    } else return false;
    ed.doc.begin();
    return true;
  }

  drag(p: Ptr) {
    const ed = this.ed;
    if (this.lifting) {
      const L = this.lifting;
      const g = ed.pick.upright(p.x, p.y, L.base);
      if (!g) return;
      const h = Math.max(-20, Math.min(40, snapH(g.y - 1.2 * ed.overlay.s - BASE_Y)));
      ed.doc.live((s) => (s.beacons![L.name]!.h = h));
      ed.bubbles = [{ key: "lift", at: new Vector3(L.base.x, BASE_Y + h, L.base.z), html: `<span class="in bubble">beacon h ${fmtH(h)}</span>`, cls: "", dy: 80 }];
    } else if (this.moving) {
      const name = this.moving, b = ed.spec.beacons![name]!;
      const g = ed.groundUnder(p, BASE_Y + b.h);
      if (g) ed.doc.live((s) => (s.beacons![name]!.at = [round(g.p.x), round(g.p.z)]));
    }
  }

  release() {
    this.lifting = null;
    this.moving = null;
    this.ed.bubbles = [];
  }

  tap(p: Ptr) {
    const ed = this.ed;
    const name = this.pointAt(p);
    if (this.mode === "lane") {
      if (!name) {
        this.cancel();
        return;
      }
      if (!this.laneFrom) {
        this.laneFrom = name;
        this.select(name);
        ed.onRefresh("tool");
        return;
      }
      if (name !== this.laneFrom) {
        const a = this.laneFrom;
        ed.doc.edit((s) => toggleLane(s, a, name));
      }
      this.laneFrom = null;
      ed.draft = null;
      this.select(name);
      return;
    }
    if (name) {
      this.select(name);
      return;
    }
    const g = ed.groundUnder(p, BASE_Y);
    if (!g) return;
    const at: [number, number] = [round(g.p.x), round(g.p.z)];
    const h = snapH((g.onIsland ? g.p.y : BASE_Y) - BASE_Y + 1.5);
    let made = "";
    ed.doc.edit((s) => {
      made = freshName(s, "beacon");
      (s.beacons ??= {})[made] = { at, h };
      // The first beacon shines on its own: something to start from.
      if (!s.light?.sources.length) toggleSource(s, made);
    });
    this.select(made);
  }

  private select(name: string) {
    const s = this.ed.spec;
    if (s.beacons?.[name]) this.ed.doc.select({ kind: "beacon", name });
    else if (s.nodes[name]) this.ed.doc.select({ kind: "node", name });
  }

  cancel(): boolean {
    if (!this.laneFrom) return false;
    this.laneFrom = null;
    this.ed.draft = null;
    this.ed.overlay.rebuild();
    this.ed.onRefresh("tool");
    return true;
  }

  remove(): boolean {
    const ed = this.ed, sel = ed.sel;
    if (sel?.kind !== "beacon") return false;
    ed.doc.edit((s) => deleteBeacon(s, sel.name));
    ed.doc.select(null);
    return true;
  }

  menu(p: Ptr): MenuItem[] | null {
    const name = this.pointAt(p);
    if (!name) return null;
    this.select(name);
    const ed = this.ed;
    const items: MenuItem[] = [{ label: ed.spec.light?.sources.includes(name) ? "Stop shining on its own" : "Shine on its own (a source)", run: () => ed.doc.edit((s) => toggleSource(s, name)) }];
    if (ed.spec.beacons?.[name]) items.push({ label: "Delete beacon", danger: true, run: () => this.remove() });
    return items;
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec, sel = ed.sel;
    box.append(section("", chips({
      options: [{ id: "beacon", label: "Beacons", color: "lilac" }, { id: "lane", label: "Lanes of light", color: "butter" }],
      value: this.mode,
      onPick: (id) => {
        this.cancel();
        this.mode = id;
        ed.onRefresh("tool");
      },
    })));
    box.append(section("", toggle({
      label: "Preview with prisms", sub: "as if a prism stood on every prism spot",
      on: ed.prismPreview,
      onChange: (on) => {
        ed.prismPreview = on;
        ed.refreshLight();
        ed.onRefresh("tool");
      },
    })));
    const name = sel?.kind === "beacon" ? sel.name : sel?.kind === "node" ? sel.name : null;
    if (name) {
      const isBeacon = !!s.beacons?.[name];
      const sec = section(isBeacon ? `Beacon “${name}”` : `Point “${name}”`,
        toggle({ label: "Shines on its own", sub: "a light source: beams go out along all its lanes", on: !!s.light?.sources.includes(name), onChange: () => ed.doc.edit((sp) => toggleSource(sp, name)) }),
      );
      if (isBeacon) sec.append(stepper({ label: "Height", value: s.beacons![name]!.h, min: -20, max: 40, step: 0.5, format: fmtH, onChange: (v) => ed.doc.edit((sp) => (sp.beacons![name]!.h = v)) }));
      else sec.append(toggle({ label: "Prism spot", sub: "a prism set down here splits the light every way", on: !!s.nodes[name]?.facet, onChange: (on) => ed.doc.edit((sp) => (on ? (sp.nodes[name]!.facet = true) : delete sp.nodes[name]!.facet)) }));
      const lanes = (s.light?.lanes ?? []).filter((l) => l.includes(name));
      sec.append(note(lanes.length ? `Lanes to: ${lanes.map((l) => (l[0] === name ? l[1] : l[0])).join(", ")}` : "No lanes yet: switch to “Lanes of light” to join it up.", "dim"));
      if (isBeacon) sec.append(el("div", { class: "ce-actions" }, pill("Delete beacon", () => this.remove(), { color: "rose" })));
      box.append(sec);
      return;
    }
    box.append(section("Light",
      note("Beams run along <b>lanes</b> between light points. A point carries light <b>straight on</b> (within about 60°) or stops it; a <b>prism</b> set down at a prism spot splits it every way."),
      note("Lit points power <b>crystal doors</b>, <b>lifts</b> and <b>runes</b> (choose which in Links). Give the level prisms in Rules.", "dim"),
      note(`${Object.keys(s.beacons ?? {}).length} beacons · ${(s.light?.lanes ?? []).length} lanes · ${(s.light?.sources ?? []).length} sources`, "dim"),
    ));
  }
}
