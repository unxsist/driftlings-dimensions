import { TPS, type EdgeKind } from "@driftlings/pathsim";
import { WORLD_KINDS, dryNeeded, perLowTide, sandbarLength, tideCycle } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { TOOL_ART } from "../icons";
import { KIND, POWERED, kindName, kindWhat } from "../kinds";
import { flipEdge, isOneWay, setKind } from "../ops";
import { choose, el, note, pill, section, stepper, toggle } from "../ui/widgets";
import { num, t } from "../../i18n";
import { worldPlain } from "../../play/texts";
import type { Hit } from "../overlay";
import type { MenuItem, Ptr, Tool } from "./tool";

/**
 * Links: what a stretch of path is. Pick a kind from the palette (only what belongs in this
 * level's world), then tap paths to make them that. Each kind says what it does in play. A picked
 * link shows its own settings: turn a one-way link round, how many crossings a crumbling path
 * holds, which switch stone holds a gate open, which light point powers a door, lift or rune, how
 * often a sandbar's tide comes in and how long it stays dry.
 */
export class LinksTool implements Tool {
  readonly id = "links" as const;
  get name() {
    return t("create.tool.links");
  }
  readonly art = TOOL_ART.links!;
  readonly felt = "peach" as const;
  /** Light points show while there's light to power doors, lifts and runes with. */
  get show() {
    const s = this.ed.spec;
    return { pucks: true, paths: 1, light: !!this.picking || !!s.beacons || !!s.light };
  }
  armed: EdgeKind | null = null;
  /** Picking a switch stone (for a gate) or a light point (for power), for this link. */
  private picking: { what: "pad" | "power"; edge: number } | null = null;

  constructor(private ed: Editor) {}

  help() {
    if (this.picking) return this.picking.what === "pad" ? t("links.helpPad") : t("links.helpPower");
    if (!this.armed) return t("links.help");
    const name = kindName(this.armed);
    return t("links.helpArmed", { name, lname: name.toLowerCase() });
  }

  leave() {
    this.picking = null;
  }

  hover(p: Ptr): Hit | null {
    const ed = this.ed;
    if (this.picking) return ed.handleAt(p, this.picking.what === "pad" ? ["node"] : ["node", "beacon"]);
    const e = ed.edgeAt(p);
    return e ? { kind: "edge", index: e.index, at: e.at } : null;
  }

  tap(p: Ptr) {
    const ed = this.ed;
    if (this.picking) {
      const pk = this.picking;
      const h = ed.handleAt(p, pk.what === "pad" ? ["node"] : ["node", "beacon"]);
      if (!h || (h.kind !== "node" && h.kind !== "beacon")) return;
      const name = h.name;
      ed.doc.edit((s) => {
        const e = s.edges[pk.edge]!;
        if (pk.what === "pad") {
          s.nodes[name]!.switch = true;
          e.pad = name;
        } else {
          e.power = name;
          // A path point that powers something must be a light point: it joins the light.
          if (s.nodes[name] && !s.light?.sources.includes(name) && !s.light?.lanes.some((l) => l.includes(name))) ed.onToast(t("links.needsLane", { name }), "warn");
        }
      });
      this.picking = null;
      ed.doc.select({ kind: "edge", index: pk.edge });
      ed.onRefresh("tool");
      return;
    }
    const e = ed.edgeAt(p);
    if (!e) {
      ed.doc.select(null);
      return;
    }
    const cur = ed.spec.edges[e.index]!.kind ?? "walk";
    if (this.armed && this.armed !== cur) {
      const kind = this.armed;
      ed.doc.edit((s) => setKind(s, e.index, kind));
      // A gate needs its switch, a door its power: ask for it straight away.
      if (kind === "gate") this.picking = { what: "pad", edge: e.index };
      if (kind === "door") this.picking = { what: "power", edge: e.index };
      ed.overlay.rebuild();
    }
    ed.doc.select({ kind: "edge", index: e.index });
    ed.onRefresh("tool");
  }

  cancel() {
    if (this.picking) {
      this.picking = null;
      this.ed.onRefresh("tool");
      return true;
    }
    if (this.armed) {
      this.armed = null;
      this.ed.onRefresh("tool");
      return true;
    }
    return false;
  }

  menu(p: Ptr): MenuItem[] | null {
    const ed = this.ed;
    const e = ed.edgeAt(p);
    if (!e) return null;
    ed.doc.select({ kind: "edge", index: e.index });
    const legal = WORLD_KINDS[ed.spec.world];
    return legal.map((k) => ({ label: kindName(k), icon: `<svg viewBox="0 0 24 24">${KIND[k].icon}</svg>`, run: () => ed.doc.edit((s) => setKind(s, e.index, k)) }));
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec;
    const legal = WORLD_KINDS[s.world];
    const pal = el("div", { class: "ce-kinds" });
    for (const k of legal) {
      const info = KIND[k];
      const b = el("button", { class: `ce-kind ${this.armed === k ? "on" : ""}`, type: "button", title: kindWhat(k), style: `--k:${info.color}` });
      b.innerHTML = `<i class="sw"><svg viewBox="0 0 24 24">${info.icon}</svg></i><span class="nm">${kindName(k)}</span><span class="wh">${kindWhat(k)}</span>`;
      b.onclick = () => {
        this.armed = this.armed === k ? null : k;
        this.picking = null;
        // A picked link takes the kind at once.
        const sel = ed.sel;
        if (this.armed && sel?.kind === "edge" && (s.edges[sel.index]?.kind ?? "walk") !== k) {
          ed.doc.edit((sp) => setKind(sp, sel.index, k));
          if (k === "gate") this.picking = { what: "pad", edge: sel.index };
          if (k === "door") this.picking = { what: "power", edge: sel.index };
        }
        ed.onRefresh("tool");
      };
      pal.append(b);
    }
    box.append(section(this.armed ? t("links.painting", { name: kindName(this.armed) }) : t("links.pickKind"), note(t("links.offers", { world: worldPlain(s.world) }), "dim"), pal));
    const sel = ed.sel;
    if (sel?.kind !== "edge" || !s.edges[sel.index]) return;
    const k = sel.index, e = s.edges[k]!, kind = e.kind ?? "walk";
    const lights = [...Object.keys(s.beacons ?? {}), ...Object.keys(s.nodes).filter((n) => s.light?.sources.includes(n) || s.light?.lanes.some((l) => l.includes(n)))];
    const sec = section(t("links.this", { name: kindName(kind) }), note(`${kindWhat(kind)} <span class="dim">${t("links.fromTo", { from: e.from, to: e.to })}</span>`));
    if (this.picking) sec.append(note(this.picking.what === "pad" ? t("links.askPad") : t("links.askPower"), "ce-ask"), el("div", { class: "ce-actions" }, pill(t("create.neverMind"), () => this.cancel(), { color: "stone" })));
    if (isOneWay(kind)) sec.append(el("div", { class: "ce-actions" }, pill(t("create.turnRound"), () => ed.doc.edit((sp) => flipEdge(sp, k)), { title: t("links.turnTitle") })));
    if (kind === "crumble") sec.append(stepper({ label: t("links.crossings"), sub: t("links.crossingsSub"), value: e.crossings ?? 3, min: 1, max: 99, onChange: (v) => ed.doc.edit((sp) => (sp.edges[k]!.crossings = v)) }));
    if (kind === "gate") {
      const pads = Object.keys(s.nodes).filter((n) => s.nodes[n]!.switch);
      sec.append(
        choose({ label: t("create.switchStone"), sub: t("links.switchSub"), value: e.pad ?? "", options: [{ id: "", label: t("links.noneYet") }, ...pads.map((n) => ({ id: n, label: n }))], onChange: (v) => ed.doc.edit((sp) => (v ? (sp.edges[k]!.pad = v) : delete sp.edges[k]!.pad)) }),
        el("div", { class: "ce-actions" }, pill(t("links.pickOnMap"), () => {
          this.picking = { what: "pad", edge: k };
          ed.onRefresh("tool");
        }, { color: "butter" })),
      );
    }
    if (POWERED.includes(kind)) {
      sec.append(
        choose({ label: t("links.poweredBy"), sub: kind === "door" ? t("links.openWhileLit") : t("links.worksWhileLit"), value: e.power ?? "", options: [{ id: "", label: kind === "door" ? t("links.noneYet") : t("links.alwaysOn") }, ...lights.map((n) => ({ id: n, label: n }))], onChange: (v) => ed.doc.edit((sp) => (v ? (sp.edges[k]!.power = v) : delete sp.edges[k]!.power)) }),
        el("div", { class: "ce-actions" }, pill(t("links.pickLight"), () => {
          this.picking = { what: "power", edge: k };
          ed.onRefresh("tool");
        }, { color: "lilac" })),
      );
      if (!lights.length) sec.append(note(t("links.lightFirst"), "dim"));
    }
    if (kind === "tide") this.tideSettings(sec, k);
    if (kind === "lift") sec.append(toggle({ label: t("links.floatStone"), sub: t("links.floatStoneSub"), on: !!e.stone, onChange: (on) => ed.doc.edit((sp) => (on ? (sp.edges[k]!.stone = true) : delete sp.edges[k]!.stone)) }));
    if (kind !== "walk") sec.append(el("div", { class: "ce-actions" }, pill(t("links.plain"), () => ed.doc.edit((sp) => setKind(sp, k, "walk")), { color: "sage" })));
    box.append(sec);
  }

  /**
   * A sandbar's tide: how often the water comes in, and how long the sand stays dry, against how
   * long the slowest Driftling needs to cross it (shown as the usual tide until it's changed).
   */
  private tideSettings(sec: HTMLElement, k: number) {
    const ed = this.ed, s = ed.spec, e = s.edges[k]!;
    const len = sandbarLength(s.nodes[e.from], s.nodes[e.to], e.via);
    const cycle = tideCycle(e.tide, len ?? 0);
    const period = e.tide?.period ?? cycle.period / TPS, dry = e.tide?.dry ?? cycle.dry / TPS;
    const set = (p: number, d: number) => ed.doc.edit((sp) => {
      const phase = e.tide?.phase;
      sp.edges[k]!.tide = { period: p, dry: Math.min(d, p - 0.5), ...(phase !== undefined && phase < p ? { phase } : {}) };
    });
    const secs = (v: number) => t("create.secs", { s: num(Math.round(v * 10) / 10) });
    sec.append(
      stepper({ label: t("links.tide"), sub: t("links.tideSub"), value: period, min: 2, max: 120, format: secs, onChange: (v) => set(v, dry) }),
      stepper({ label: t("links.lowTide"), sub: t("links.lowTideSub"), value: dry, min: 0.5, max: 119.5, step: 0.5, format: secs, onChange: (v) => set(Math.max(period, Math.ceil(v + 0.5)), v) }),
    );
    if (len === null) return;
    const need = dryNeeded(len);
    const file = perLowTide(cycle, len);
    sec.append(cycle.dry >= need
      ? note(t("links.crossIn", { time: secs(Math.ceil((need * 10) / TPS) / 10), n: file }), "dim")
      : note(t("links.tooShort", { time: secs(Math.ceil((need * 10) / TPS) / 10) }), "ce-ask"));
  }
}
