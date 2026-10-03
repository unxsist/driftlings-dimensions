import { Vector3 } from "three/webgpu";
import { BASE_Y } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { fmtH } from "../editor";
import type { V3 } from "../geometry";
import { TOOL_ART } from "../icons";
import { round, snapH } from "../ops";
import { chips, el, note, pill, section, slider, stepper } from "../ui/widgets";
import { num, t } from "../../i18n";
import type { Hit } from "../overlay";
import type { MenuItem, Ptr, Tool } from "./tool";

/**
 * Land & Water: meadows (extra land where no path runs: drag out a circle, set how high) and
 * brooks (a line of points: they carve a channel and spill off the island as a waterfall).
 */
export class LandTool implements Tool {
  readonly id = "land" as const;
  get name() {
    return t("create.tool.land");
  }
  readonly art = TOOL_ART.land!;
  readonly felt = "moss" as const;
  readonly show = { lands: true, brooks: true, pucks: false, paths: 0.6 };
  mode: "meadow" | "brook" = "meadow";
  private grabbed: { hit: Hit | { kind: "new"; index: number; at: [number, number] }; base?: Vector3 } | null = null;
  private brook: [number, number][] | null = null;
  private cursor: V3 | null = null;

  constructor(private ed: Editor) {}

  help() {
    if (this.mode === "meadow") return t("land.helpMeadow");
    return this.brook ? t("land.helpLaying") : t("land.helpBrook");
  }

  leave() {
    this.cancel();
  }

  hover(p: Ptr): Hit | null {
    const ed = this.ed;
    if (this.mode === "meadow") return ed.handleAt(p, ["landKnob", "landRim", "land"]);
    if (this.brook) {
      const g = ed.groundUnder(p, BASE_Y);
      this.cursor = g ? [g.p.x, g.p.y, g.p.z] : null;
      this.redraft();
    }
    return ed.handleAt(p, ["brookPt"]);
  }

  private redraft() {
    const ed = this.ed;
    if (!this.brook) {
      ed.draft = null;
      return;
    }
    const pts: V3[] = this.brook.map(([x, z]) => [x, ed.groundAt(x, z) + 0.1, z]);
    if (this.cursor) pts.push(this.cursor);
    ed.draft = { pts, color: "#8fd0ff" };
  }

  grab(p: Ptr): boolean {
    const ed = this.ed;
    if (this.mode === "meadow") {
      const h = ed.handleAt(p, ["landKnob", "landRim", "land"]);
      if (h && (h.kind === "landKnob" || h.kind === "landRim" || h.kind === "land")) {
        ed.doc.select({ kind: "land", index: h.index });
        const l = ed.spec.lands![h.index]!;
        this.grabbed = { hit: h, base: new Vector3(l.at[0], BASE_Y + l.h + 1.5 * ed.overlay.s, l.at[1]) };
        ed.doc.begin();
        return true;
      }
      // Drag on open ground: a new meadow, as big as the drag.
      const g = ed.groundUnder(p, BASE_Y);
      if (!g || !g.onIsland) return false;
      // The meadow is made once the drag moves (a tap on the ground makes nothing).
      this.grabbed = { hit: { kind: "new", index: -1, at: [round(g.p.x), round(g.p.z)] }, base: g.p.clone() };
      ed.doc.begin();
      return true;
    }
    const h = ed.handleAt(p, ["brookPt"]);
    if (h?.kind === "brookPt" && !this.brook) {
      ed.doc.select({ kind: "brook", index: h.index, k: h.k });
      this.grabbed = { hit: h };
      ed.doc.begin();
      return true;
    }
    return false;
  }

  drag(p: Ptr) {
    const ed = this.ed, G = this.grabbed;
    if (!G) return;
    const hit = G.hit;
    if (hit.kind === "new" && hit.index < 0) {
      const h0 = snapH(G.base!.y - BASE_Y);
      ed.doc.live((s) => {
        (s.lands ??= []).push({ at: hit.at, r: 1.5, h: h0 });
        hit.index = s.lands.length - 1;
      });
      ed.doc.select({ kind: "land", index: hit.index });
    }
    if (hit.kind === "new" || hit.kind === "landRim") {
      const l = ed.spec.lands![hit.index]!;
      const g = ed.pick.plane(p.x, p.y, BASE_Y + l.h);
      if (g) ed.doc.live((s) => (s.lands![hit.index]!.r = Math.max(1.5, Math.min(30, round(Math.hypot(g.p.x - l.at[0], g.p.z - l.at[1]))))));
    } else if (hit.kind === "land") {
      const l = ed.spec.lands![hit.index]!;
      const g = ed.pick.plane(p.x, p.y, BASE_Y + l.h);
      if (g) ed.doc.live((s) => (s.lands![hit.index]!.at = [round(g.p.x), round(g.p.z)]));
    } else if (hit.kind === "landKnob" && G.base) {
      const g = ed.pick.upright(p.x, p.y, G.base);
      if (g) {
        const h = Math.max(-20, Math.min(40, snapH(g.y - 1.5 * ed.overlay.s - BASE_Y)));
        ed.doc.live((s) => (s.lands![hit.index]!.h = h));
        const l = ed.spec.lands![hit.index]!;
        ed.tierAt = [l.at[0], BASE_Y + h, l.at[1]];
        ed.bubbles = [{ key: "lift", at: new Vector3(l.at[0], BASE_Y + h, l.at[1]), html: `<span class="in bubble">${t("land.meadowH", { h: fmtH(h) })}</span>`, cls: "", dy: 96 }];
      }
    } else if (hit.kind === "brookPt") {
      const g = ed.groundUnder(p, BASE_Y);
      if (g) ed.doc.live((s) => (s.brooks![hit.index]![hit.k] = [round(g.p.x), round(g.p.z)]));
    }
  }

  release() {
    this.grabbed = null;
    this.ed.tierAt = null;
    this.ed.bubbles = [];
  }

  tap(p: Ptr) {
    const ed = this.ed;
    if (this.mode === "meadow") {
      const h = ed.handleAt(p, ["landKnob", "landRim", "land"]);
      if (h && "index" in h) ed.doc.select({ kind: "land", index: h.index });
      else ed.doc.select(null);
      return;
    }
    if (!this.brook) {
      const h = ed.handleAt(p, ["brookPt"]);
      if (h?.kind === "brookPt") {
        ed.doc.select({ kind: "brook", index: h.index, k: h.k });
        return;
      }
    }
    const g = ed.groundUnder(p, BASE_Y);
    if (!g) return;
    const pt: [number, number] = [round(g.p.x), round(g.p.z)];
    if (!this.brook) {
      this.brook = [pt];
      ed.doc.select(null);
    } else {
      const last = this.brook[this.brook.length - 1]!;
      if (Math.hypot(last[0] - pt[0], last[1] - pt[1]) < (p.touch ? 1.4 : 0.9)) return void this.finish();
      this.brook.push(pt);
    }
    this.redraft();
    ed.overlay.rebuild();
    ed.onRefresh("tool");
  }

  finish(): boolean {
    const ed = this.ed, b = this.brook;
    if (!b) return false;
    this.brook = null;
    this.cursor = null;
    ed.draft = null;
    if (b.length >= 2) {
      let index = 0;
      ed.doc.edit((s) => {
        (s.brooks ??= []).push(b);
        index = s.brooks.length - 1;
      });
      ed.doc.select({ kind: "brook", index });
      ed.onToast(t("land.brookToast"), "ok");
    }
    ed.overlay.rebuild();
    ed.onRefresh("tool");
    return true;
  }

  cancel(): boolean {
    if (!this.brook) return false;
    this.brook = null;
    this.cursor = null;
    this.ed.draft = null;
    this.ed.overlay.rebuild();
    this.ed.onRefresh("tool");
    return true;
  }

  remove(): boolean {
    const ed = this.ed, sel = ed.sel;
    if (sel?.kind === "land") ed.doc.edit((s) => {
      s.lands!.splice(sel.index, 1);
      if (!s.lands!.length) delete s.lands;
    });
    else if (sel?.kind === "brook") ed.doc.edit((s) => {
      if (sel.k !== undefined && s.brooks![sel.index]!.length > 2) s.brooks![sel.index]!.splice(sel.k, 1);
      else s.brooks!.splice(sel.index, 1);
      if (!s.brooks!.length) delete s.brooks;
    });
    else return false;
    ed.doc.select(null);
    return true;
  }

  menu(p: Ptr): MenuItem[] | null {
    const h = this.ed.handleAt(p, ["land", "landRim", "brookPt"]);
    if (!h) return null;
    if (h.kind === "brookPt") this.ed.doc.select({ kind: "brook", index: h.index, k: h.k });
    else if ("index" in h) this.ed.doc.select({ kind: "land", index: h.index });
    return [{ label: h.kind === "brookPt" ? t("land.deleteBrookPoint") : t("land.deleteMeadow"), danger: true, run: () => this.remove() }];
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec, sel = ed.sel;
    box.append(section("", chips({
      options: [{ id: "meadow", label: t("land.meadows"), color: "sage" }, { id: "brook", label: t("land.brooks"), color: "sky" }],
      value: this.mode,
      onPick: (id) => {
        this.cancel();
        this.mode = id;
        ed.doc.select(null);
        ed.onRefresh("tool");
      },
    })));
    if (sel?.kind === "land" && s.lands?.[sel.index]) {
      const l = s.lands[sel.index]!, i = sel.index;
      box.append(section(t("land.aMeadow"),
        slider({ label: t("dress.size"), value: l.r, min: 1.5, max: 30, step: 0.5, format: (v) => t("land.across", { v: num(v) }), onInput: (v) => ed.doc.live((sp) => (sp.lands![i]!.r = v)), onChange: () => ed.doc.end() }),
        stepper({ label: t("create.height"), value: l.h, min: -20, max: 40, step: 0.5, format: fmtH, onChange: (v) => ed.doc.edit((sp) => (sp.lands![i]!.h = v)) }),
        el("div", { class: "ce-actions" }, pill(t("land.deleteMeadow"), () => this.remove(), { color: "rose" })),
      ));
      return;
    }
    if (sel?.kind === "brook" && s.brooks?.[sel.index]) {
      box.append(section(t("land.aBrook"), note(t("land.brookNote", { n: s.brooks[sel.index]!.length })),
        el("div", { class: "ce-actions" }, pill(t("land.deleteBrook"), () => {
          ed.doc.select({ kind: "brook", index: sel.index });
          this.remove();
        }, { color: "rose" }))));
      return;
    }
    if (this.brook) {
      box.append(section(t("land.laying"), note(t("land.layingNote", { n: this.brook.length })),
        el("div", { class: "ce-actions" }, pill(t("land.finish"), () => this.finish(), { color: "moss" }), pill(t("create.stop"), () => this.cancel(), { color: "stone" }))));
      return;
    }
    box.append(section(this.mode === "meadow" ? t("land.meadows") : t("land.brooks"),
      this.mode === "meadow" ? note(t("land.meadowNote")) : note(t("land.brookIntro")),
      note(`${t("land.countMeadows", { n: (s.lands ?? []).length })} · ${t("land.countBrooks", { n: (s.brooks ?? []).length })}`, "dim"),
    ));
  }
}
