import type { PropSpec } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { edgePoints, nearestOn } from "../geometry";
import { TOOL_ART } from "../icons";
import { edgeName, round } from "../ops";
import { CATALOG, SHELVES, catalogEntry, partName, shelfName, type CatalogPart, type Shelf } from "../../world/kitCatalog";
import { chips, el, note, pill, section, slider } from "../ui/widgets";
import { num, t } from "../../i18n";
import type { Hit } from "../overlay";
import type { MenuItem, Ptr, Tool } from "./tool";

/** Pictures of the parts (rendered once, ui/thumbs.ts), by "kit/part". */
export const partThumbs = new Map<string, string>();

type Armed = { kind: "part"; part: CatalogPart } | { kind: "treasure" } | { kind: "lantern" } | null;

/**
 * Dress: the world's kit parts, by shelf (trees, rocks, flowers, buildings, creatures, lights…).
 * Pick one and it follows the pointer as a ghost; tap to set it down (as many as you like). Pick
 * a placed prop to move it (drag), turn and size it (the gold ring's knob with a mouse, sliders on
 * touch), copy or remove it. Treasures snap onto paths; lantern posts go on points.
 */
export class DressTool implements Tool {
  readonly id = "dress" as const;
  get name() {
    return t("create.tool.dress");
  }
  readonly art = TOOL_ART.dress!;
  readonly felt = "pink" as const;
  /** Points show while placing lantern posts (they go on points). */
  get show() {
    return this.armed?.kind === "lantern" ? { treasures: true, pucks: true, paths: 0.8 } : this.armed?.kind === "treasure" ? { treasures: true, paths: 1 } : { treasures: true, paths: 0.45 };
  }
  shelf: Shelf | "special" = "trees";
  armed: Armed = null;
  private rot = 0;
  private scale = 1;
  private moving: number | null = null;
  private turning: { i: number; r0: number; s0: number } | null = null;
  private treasureMove: number | null = null;

  constructor(private ed: Editor) {}

  help() {
    if (this.armed?.kind === "part") {
      const name = partName(this.armed.part);
      return t("dress.helpPart", { name, lname: name.toLowerCase() });
    }
    if (this.armed?.kind === "treasure") return t("dress.helpTreasure");
    if (this.armed?.kind === "lantern") return t("dress.helpLantern");
    return t("dress.help");
  }

  leave() {
    this.ed.props.hideGhost();
  }

  enter() {
    // Start on a shelf this world has.
    const shelves = this.shelves();
    if (!shelves.includes(this.shelf as Shelf) && this.shelf !== "special") this.shelf = shelves[0] ?? "special";
  }

  private shelves(): Shelf[] {
    const parts = CATALOG[this.ed.spec.world];
    return SHELVES.filter((id) => parts.some((p) => p.shelf === id));
  }

  hover(p: Ptr): Hit | null {
    const ed = this.ed;
    if (this.armed?.kind === "part") {
      const g = ed.groundUnder(p);
      if (g && g.onIsland) ed.props.ghost(this.ghostSpec([g.p.x, g.p.z]));
      else ed.props.hideGhost();
      return null;
    }
    if (this.armed?.kind === "treasure") {
      const e = ed.edgeAt(p);
      return e ? { kind: "edge", index: e.index, at: e.at } : null;
    }
    if (this.armed?.kind === "lantern") return ed.handleAt(p, ["node"]);
    const h = ed.handleAt(p, ["propRing", "treasure"]);
    if (h) return h;
    const i = ed.propAt(p);
    return i !== null ? { kind: "prop", index: i } : null;
  }

  private ghostSpec(at: [number, number]): PropSpec {
    const part = (this.armed as { part: CatalogPart }).part;
    return { kit: `props_${part.kit}`, part: part.part, at: [round(at[0]), round(at[1])], ...(part.lift ? { y: part.lift } : {}), rot: Math.round(this.rot), scale: Math.round(this.scale * 100) / 100 };
  }

  grab(p: Ptr): boolean {
    const ed = this.ed;
    if (this.armed) return false;
    const h = ed.handleAt(p, ["propRing", "treasure"]);
    if (h?.kind === "propRing") {
      const pr = ed.spec.props![h.index]!;
      const g = ed.pick.plane(p.x, p.y, ed.groundAt(pr.at[0], pr.at[1]));
      if (!g) return false;
      this.turning = { i: h.index, r0: Math.max(0.3, Math.hypot(g.p.x - pr.at[0], g.p.z - pr.at[1])), s0: pr.scale ?? 1 };
      ed.doc.begin();
      return true;
    }
    if (h?.kind === "treasure") {
      this.treasureMove = h.index;
      ed.doc.select({ kind: "treasure", index: h.index });
      ed.doc.begin();
      return true;
    }
    const i = ed.propAt(p);
    if (i === null) return false;
    ed.doc.select({ kind: "prop", index: i });
    this.moving = i;
    ed.doc.begin();
    return true;
  }

  drag(p: Ptr) {
    const ed = this.ed;
    if (this.turning) {
      const T = this.turning, pr = ed.spec.props![T.i]!;
      const g = ed.pick.plane(p.x, p.y, ed.groundAt(pr.at[0], pr.at[1]));
      if (!g) return;
      const dx = g.p.x - pr.at[0], dz = g.p.z - pr.at[1];
      const rot = (((-Math.atan2(dz, dx) * 180) / Math.PI) % 360 + 360) % 360;
      const sc = Math.max(0.2, Math.min(5, (T.s0 * Math.hypot(dx, dz)) / T.r0));
      ed.doc.live((s) => {
        const q = s.props![T.i]!;
        q.rot = Math.round(rot);
        q.scale = Math.round(sc * 100) / 100;
      });
      ed.bubbles = [{ key: "turn", at: ed.props.sphere(T.i, ed.spec.props)!.center, html: `<span class="in bubble">${Math.round(rot)}° · ×${sc.toFixed(2)}</span>`, cls: "", dy: 60 }];
      return;
    }
    if (this.treasureMove !== null) {
      const i = this.treasureMove;
      const e = ed.edgeAt(p);
      if (e) ed.doc.live((s) => {
        const pts = edgePoints(s, s.edges[e.index]!);
        s.collectibles![i] = { edge: edgeName(s.edges[e.index]!), at: Math.round(nearestOn(pts, e.at[0], e.at[2]).t * 1000) / 1000 };
      });
      return;
    }
    if (this.moving !== null) {
      const i = this.moving, pr = ed.spec.props![i]!;
      const g = ed.groundUnder(p, ed.groundAt(pr.at[0], pr.at[1]));
      if (g) ed.doc.live((s) => (s.props![i]!.at = [round(g.p.x), round(g.p.z)]));
    }
  }

  release() {
    this.moving = null;
    this.turning = null;
    this.treasureMove = null;
    this.ed.bubbles = [];
  }

  tap(p: Ptr) {
    const ed = this.ed, a = this.armed;
    if (a?.kind === "part") {
      const g = ed.groundUnder(p);
      if (!g || !g.onIsland) return ed.onToast(t("dress.onGround"), "warn");
      const spec = this.ghostSpec([g.p.x, g.p.z]);
      let index = 0;
      ed.doc.edit((s) => {
        (s.props ??= []).push(spec);
        index = s.props.length - 1;
      });
      // A little variety for the next one.
      this.rot = (this.rot + 47) % 360;
      void index;
      return;
    }
    if (a?.kind === "treasure") {
      const e = ed.edgeAt(p) ?? this.nearPath(p);
      if (!e) return ed.onToast(t("dress.onPath"), "warn");
      ed.doc.edit((s) => {
        const pts = edgePoints(s, s.edges[e.index]!);
        (s.collectibles ??= []).push({ edge: edgeName(s.edges[e.index]!), at: Math.round(nearestOn(pts, e.at[0], e.at[2]).t * 1000) / 1000 });
      });
      ed.onToast(t("dress.treasureToast"), "ok");
      return;
    }
    if (a?.kind === "lantern") {
      const h = ed.handleAt(p, ["node"]);
      if (h?.kind !== "node") return;
      ed.doc.edit((s) => {
        const n = s.nodes[h.name]!;
        if (n.lantern) delete n.lantern;
        else n.lantern = true;
      });
      return;
    }
    const tr = ed.handleAt(p, ["treasure"]);
    if (tr?.kind === "treasure") return ed.doc.select({ kind: "treasure", index: tr.index });
    const i = ed.propAt(p);
    ed.doc.select(i !== null ? { kind: "prop", index: i } : null);
  }

  /** The path nearest the ground under the pointer, if one is within a couple of steps. */
  private nearPath(p: Ptr): { index: number; at: [number, number, number] } | null {
    const ed = this.ed, g = ed.groundUnder(p);
    if (!g) return null;
    let best: { index: number; at: [number, number, number] } | null = null, bd = 2.5;
    ed.spec.edges.forEach((e, k) => {
      const n = nearestOn(edgePoints(ed.spec, e), g.p.x, g.p.z);
      if (n.d < bd) {
        bd = n.d;
        best = { index: k, at: n.p };
      }
    });
    return best;
  }

  cancel(): boolean {
    if (!this.armed) return false;
    this.armed = null;
    this.ed.props.hideGhost();
    this.ed.onRefresh("tool");
    return true;
  }

  remove(): boolean {
    const ed = this.ed, sel = ed.sel;
    if (sel?.kind === "prop") ed.doc.edit((s) => {
      s.props!.splice(sel.index, 1);
      if (!s.props!.length) delete s.props;
    });
    else if (sel?.kind === "treasure") ed.doc.edit((s) => {
      s.collectibles!.splice(sel.index, 1);
      if (!s.collectibles!.length) delete s.collectibles;
    });
    else return false;
    ed.doc.select(null);
    return true;
  }

  private duplicate(i: number) {
    const ed = this.ed;
    let index = 0;
    ed.doc.edit((s) => {
      const src = s.props![i]!;
      s.props!.push({ ...src, at: [round(src.at[0] + 1.6), round(src.at[1] + 1.2)] });
      index = s.props!.length - 1;
    });
    ed.doc.select({ kind: "prop", index });
  }

  menu(p: Ptr): MenuItem[] | null {
    const ed = this.ed;
    const i = ed.propAt(p);
    if (i === null) return null;
    ed.doc.select({ kind: "prop", index: i });
    return [
      { label: t("dress.quarter"), run: () => ed.doc.edit((s) => (s.props![i]!.rot = ((s.props![i]!.rot ?? 0) + 90) % 360)) },
      { label: t("dress.copyIt"), run: () => this.duplicate(i) },
      { label: t("create.delete"), danger: true, run: () => this.remove() },
    ];
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec, sel = ed.sel;
    if (sel?.kind === "prop" && s.props?.[sel.index]) {
      const i = sel.index, pr = s.props[i]!;
      const info = catalogEntry(pr.kit, pr.part);
      box.append(section(info ? partName(info) : pr.part,
        slider({ label: t("dress.turn"), value: pr.rot ?? 0, min: 0, max: 359, step: 1, format: (v) => `${Math.round(v)}°`, onInput: (v) => ed.doc.live((sp) => (sp.props![i]!.rot = Math.round(v))), onChange: () => ed.doc.end() }),
        slider({ label: t("dress.size"), value: pr.scale ?? 1, min: 0.3, max: 3, step: 0.05, format: (v) => `×${num(v, 2)}`, onInput: (v) => ed.doc.live((sp) => (sp.props![i]!.scale = Math.round(v * 100) / 100)), onChange: () => ed.doc.end() }),
        slider({ label: t("dress.lift"), value: pr.y ?? 0, min: -1, max: 8, step: 0.1, format: (v) => (v ? t("dress.up", { v: num(v, 1) }) : t("dress.onTheGround")), onInput: (v) => ed.doc.live((sp) => {
          const q = sp.props![i]!;
          if (Math.abs(v) < 0.05) delete q.y;
          else q.y = Math.round(v * 10) / 10;
        }), onChange: () => ed.doc.end() }),
        el("div", { class: "ce-actions" },
          pill(t("create.copy"), () => this.duplicate(i), { color: "sky" }),
          pill(t("create.delete"), () => this.remove(), { color: "rose" }),
          pill(t("create.done"), () => ed.doc.select(null), { color: "stone" })),
      ));
      return;
    }
    if (sel?.kind === "treasure") {
      box.append(section(t("dress.aTreasure"), note(t("dress.treasureNote")),
        el("div", { class: "ce-actions" }, pill(t("create.delete"), () => this.remove(), { color: "rose" }))));
      return;
    }
    const shelves = this.shelves();
    box.append(section("", chips({
      cls: "ce-shelves",
      options: [...shelves.map((id) => ({ id: id as Shelf | "special", label: shelfName(id) })), { id: "special", label: t("dress.special"), color: "gold" }],
      value: this.shelf,
      onPick: (id) => {
        this.shelf = id;
        ed.onRefresh("tool");
      },
    })));
    const grid = el("div", { class: "ce-parts" });
    const card = (label: string, img: string, on: boolean, pick: () => void, title = "") => {
      const b = el("button", { class: `ce-part ${on ? "on" : ""}`, type: "button", title });
      b.innerHTML = `<span class="pic">${img}</span><span class="nm">${label}</span>`;
      b.onclick = pick;
      return b;
    };
    if (this.shelf === "special") {
      grid.append(
        card(t("dress.treasure"), TOOL_ART.treasure!, this.armed?.kind === "treasure", () => this.arm(this.armed?.kind === "treasure" ? null : { kind: "treasure" }), t("dress.treasureTitle")),
        card(t("dress.lanternPost"), TOOL_ART.lantern!, this.armed?.kind === "lantern", () => this.arm(this.armed?.kind === "lantern" ? null : { kind: "lantern" }), t("dress.lanternTitle")),
      );
    } else {
      for (const part of CATALOG[s.world].filter((p) => p.shelf === this.shelf)) {
        const key = `${part.kit}/${part.part}`;
        const thumb = partThumbs.get(key);
        const on = this.armed?.kind === "part" && this.armed.part === part;
        grid.append(card(partName(part), thumb ? `<img src="${thumb}" alt="">` : TOOL_ART.dress!, on, () => this.arm(on ? null : { kind: "part", part })));
      }
    }
    box.append(section(this.armed ? t("dress.placing") : t("dress.pick"), grid));
    if (this.armed?.kind === "part") {
      box.append(section("",
        slider({ label: t("dress.turn"), value: this.rot, min: 0, max: 359, step: 1, format: (v) => `${Math.round(v)}°`, onChange: (v) => (this.rot = v), onInput: (v) => (this.rot = v) }),
        slider({ label: t("dress.size"), value: this.scale, min: 0.3, max: 3, step: 0.05, format: (v) => `×${num(v, 2)}`, onChange: (v) => (this.scale = v), onInput: (v) => (this.scale = v) }),
        el("div", { class: "ce-actions" }, pill(t("dress.donePlacing"), () => this.cancel(), { color: "stone" })),
      ));
    }
    const auto = s.decor?.auto ?? "full";
    box.append(section(t("dress.scenery"), chips({
      options: [{ id: "full", label: t("dress.plenty") }, { id: "light", label: t("dress.aLittle") }, { id: "none", label: t("dress.none") }],
      value: auto,
      onPick: (id) => ed.doc.edit((sp) => {
        sp.decor ??= {};
        if (id === "full") delete sp.decor.auto;
        else sp.decor.auto = id;
        if (!Object.keys(sp.decor).length) delete sp.decor;
      }),
    }), note(`${t("dress.byHand", { n: s.props?.length ?? 0 })} · ${t("dress.treasures", { n: s.collectibles?.length ?? 0 })}`, "dim")));
  }

  private arm(a: Armed) {
    this.armed = a;
    // Upright tablets: tuck the drawer away so the island is there to place it on.
    if (a && this.ed.ui?.upright) this.ed.ui.drawer(false);
    if (a?.kind === "part") this.scale = a.part.scale ?? 1;
    else this.ed.props.hideGhost();
    this.ed.doc.select(null);
    this.ed.overlay.rebuild();
    this.ed.relabel();
    this.ed.onRefresh("tool");
  }
}
