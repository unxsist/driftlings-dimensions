import { SKILLS, type Skill } from "@driftlings/pathsim";
import { CAPS, type World } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { TOOL_ART } from "../icons";
import { themeOf } from "../../world/theme";
import { disc, kitIcon, type FeltColor } from "../../ui/kit";
import { choose, el, field, note, pill, section, slider, stepper } from "../ui/widgets";
import { setRole } from "./inspect";
import type { Tool } from "./tool";

const SKILL_WORD: Record<Skill, string> = {
  guide: "Guide", builder: "Builder", basher: "Basher", digger: "Digger", floater: "Floater", climber: "Climber", bomber: "Bomber",
  wisp: "Wisp", lantern: "Lantern", prism: "Prism", kite: "Kite",
  raft: "Raft",
};
const SKILL_WHAT: Record<Skill, string> = {
  guide: "Stands at a junction and points the way", builder: "Lays planks over a bridge gap", basher: "Tunnels through a rock wall",
  digger: "Digs down through a soft floor", floater: "Opens an umbrella: safe off high drops, glides gusts", climber: "Climbs up climbing walls",
  bomber: "Goes off: blasts a crumbly wall open", wisp: "Floats up a lift of light", lantern: "Lights spirit glass solid",
  prism: "Sets a prism down on a prism spot: light splits", kite: "Rides updrafts up",
  raft: "Paddles across lagoons, and sandbars at high tide",
};
const SKILL_FELT: Record<Skill, FeltColor> = {
  guide: "cream", builder: "sage", basher: "rose", digger: "sky", floater: "sage", climber: "cream", bomber: "pink", wisp: "slate", lantern: "butter", prism: "lilac", kite: "sky",
  raft: "teal",
};
const WORLDS: { id: World; felt: FeltColor }[] = [
  { id: "meadow", felt: "sage" }, { id: "crystal", felt: "lilac" }, { id: "cloud", felt: "sky" }, { id: "mushroom", felt: "pink" },
  { id: "cove", felt: "teal" },
];

/**
 * Rules: what the level is and asks. Its name and a line about it, its world, how many Driftlings
 * and how many must get home, how fast they come, which skills you get (a badge each, with − and
 * +), par time and the scores for stars (suggested from your kept clear), and which points are
 * the way in and home.
 */
export class RulesTool implements Tool {
  readonly id = "rules" as const;
  readonly name = "Rules";
  readonly art = TOOL_ART.rules!;
  readonly felt = "cream" as const;
  readonly show = { pucks: true, paths: 0.8 };

  constructor(private ed: Editor) {}

  help() {
    return "Name your island, choose its world, how many must get home, and the skills to do it with";
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec;
    box.append(section("The island",
      field({ label: "Name", value: s.name, max: CAPS.name, onChange: (v) => ed.doc.edit((sp) => (sp.name = v.trim() || sp.name)) }),
      field({ label: "About it", value: s.meta?.about ?? "", max: CAPS.about, lines: 3, placeholder: "A line or two for the community hub", onChange: (v) => ed.doc.edit((sp) => {
        sp.meta ??= {};
        sp.meta.about = v;
      }) }),
      field({ label: "A hint (shown when it starts)", value: s.hint ?? "", max: CAPS.hint, lines: 2, onChange: (v) => ed.doc.edit((sp) => (v.trim() ? (sp.hint = v) : delete sp.hint)) }),
    ));
    const worlds = el("div", { class: "ce-worlds" });
    for (const w of WORLDS) {
      const b = el("button", { class: `ce-world sp-disc ${s.world === w.id ? "on" : ""}`, type: "button", style: `--disc:${disc(w.felt)}`, title: themeOf(w.id).name });
      b.innerHTML = `<span>${themeOf(w.id).name.replace(/^The /, "")}</span>`;
      b.onclick = () => {
        if (s.world === w.id) return;
        ed.doc.edit((sp) => (sp.world = w.id));
        ed.onToast(`Off to the ${themeOf(w.id).name.replace(/^The /, "")}: the island regrows in its look.`, "ok");
      };
      worlds.append(b);
    }
    box.append(section("World", worlds));

    box.append(section("Driftlings",
      stepper({ label: "Driftlings", sub: "how many come through the portal", value: s.driftlings, min: 1, max: CAPS.driftlings, onChange: (v) => ed.doc.edit((sp) => {
        sp.driftlings = v;
        sp.quota = Math.min(sp.quota, v);
        if (sp.perfect !== undefined) sp.perfect = Math.min(Math.max(sp.perfect, sp.quota), v);
      }) }),
      stepper({ label: "To bring home", sub: "needed to clear it", value: s.quota, min: 1, max: s.driftlings, onChange: (v) => ed.doc.edit((sp) => (sp.quota = v)) }),
      slider({ label: "They arrive every", value: s.release, min: CAPS.release[0], max: 6, step: 0.1, format: (v) => `${v.toFixed(1)} s`, onInput: (v) => ed.doc.live((sp) => (sp.release = Math.round(v * 10) / 10)), onChange: () => ed.doc.end(), ends: ["in a rush", "one by one"] }),
    ));

    const grid = el("div", { class: "ce-skills" });
    for (const sk of SKILLS) {
      const n = s.skills[sk] ?? 0;
      const card = el("div", { class: `ce-skill ${n ? "" : "zero"}`, title: SKILL_WHAT[sk] });
      const badge = el("button", { class: "patch sp-disc", type: "button", style: `--disc:${disc(SKILL_FELT[sk])}`, "aria-label": `One more ${SKILL_WORD[sk]}` });
      badge.innerHTML = kitIcon(sk);
      badge.onclick = () => this.skill(sk, 1);
      const minus = el("button", { class: "pm", type: "button", "aria-label": `One fewer ${SKILL_WORD[sk]}` }, "−");
      minus.onclick = () => this.skill(sk, -1);
      const plus = el("button", { class: "pm", type: "button", "aria-label": `One more ${SKILL_WORD[sk]}` }, "+");
      plus.onclick = () => this.skill(sk, 1);
      card.append(badge, el("span", { class: "tag sp-tag" }, String(n)), el("div", { class: "row" }, minus, el("span", { class: "nm" }, SKILL_WORD[sk]), plus));
      grid.append(card);
    }
    box.append(section("Skills", note("The skills the player gets, and how many of each.", "dim"), grid));

    const clear = ed.record.clear, valid = ed.clearValid();
    const stars = section("Time and stars",
      slider({ label: "Par time", value: s.par, min: CAPS.par, max: 600, step: 5, format: (v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`, onInput: (v) => ed.doc.live((sp) => (sp.par = v)), onChange: () => ed.doc.end() }),
      stepper({ label: "Score for ★★", value: s.stars[0], min: 0, max: 999999, step: 250, format: (v) => v.toLocaleString(), onChange: (v) => ed.doc.edit((sp) => (sp.stars = [v, Math.max(v, sp.stars[1])])) }),
      stepper({ label: "Score for ★★★", value: s.stars[1], min: 0, max: 999999, step: 250, format: (v) => v.toLocaleString(), onChange: (v) => ed.doc.edit((sp) => (sp.stars = [Math.min(v, sp.stars[0]), v])) }),
    );
    if (clear && valid) {
      const two = Math.round((clear.score * 0.7) / 50) * 50, three = Math.round((clear.score * 0.9) / 50) * 50;
      stars.append(note(`Your clear scored <b>${clear.score.toLocaleString()}</b>: stars at 70% and 90% of it would be ${two.toLocaleString()} and ${three.toLocaleString()}.`),
        el("div", { class: "ce-actions" }, pill("Use these", () => ed.doc.edit((sp) => (sp.stars = [two, three])), { color: "gold" })));
    } else stars.append(note("Keep a clear (test it and win) and the stars are suggested from your score.", "dim"));
    box.append(stars);

    const pts = Object.keys(s.nodes).filter((n) => !s.nodes[n]!.void).map((n) => ({ id: n, label: n }));
    const ent = Object.keys(s.nodes).find((n) => s.nodes[n]!.entrance) ?? "";
    const home = Object.keys(s.nodes).find((n) => s.nodes[n]!.exit) ?? "";
    box.append(section("Way in and home",
      choose({ label: "The way in", sub: "the portal", value: ent, options: [{ id: "", label: "— pick a point —" }, ...pts], onChange: (v) => v && setRole(ed, v, "entrance") }),
      choose({ label: "Home", sub: "the lantern tree", value: home, options: [{ id: "", label: "— pick a point —" }, ...pts], onChange: (v) => v && setRole(ed, v, "exit") }),
    ));
  }

  private skill(sk: Skill, d: number) {
    this.ed.doc.edit((s) => {
      const n = Math.max(0, Math.min(CAPS.skill, (s.skills[sk] ?? 0) + d));
      if (n) s.skills[sk] = n;
      else delete s.skills[sk];
    });
  }
}
