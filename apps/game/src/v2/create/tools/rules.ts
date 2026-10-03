import { SKILLS, type Skill } from "@driftlings/pathsim";
import { CAPS, type World } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { TOOL_ART } from "../icons";
import { themeOf } from "../../world/theme";
import { disc, kitIcon, skillFeltFor, type FeltColor } from "../../ui/kit";
import { settings } from "../../ui/settings";
import { choose, el, field, note, pill, section, slider, stepper } from "../ui/widgets";
import { setRole } from "./inspect";
import type { Tool } from "./tool";
import { clock, num, pct, t } from "../../i18n";
import { skillName, skillTitle, worldName, worldPlain } from "../../play/texts";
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
  get name() {
    return t("create.tool.rules");
  }
  readonly art = TOOL_ART.rules!;
  readonly felt = "cream" as const;
  readonly show = { pucks: true, paths: 0.8 };

  constructor(private ed: Editor) {}

  help() {
    return t("rules.help");
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec;
    box.append(section(t("rules.island"),
      field({ label: t("create.name"), value: s.name, max: CAPS.name, onChange: (v) => ed.doc.edit((sp) => (sp.name = v.trim() || sp.name)) }),
      field({ label: t("rules.about"), value: s.meta?.about ?? "", max: CAPS.about, lines: 3, placeholder: t("rules.aboutPlaceholder"), onChange: (v) => ed.doc.edit((sp) => {
        sp.meta ??= {};
        sp.meta.about = v;
      }) }),
      field({ label: t("rules.hint"), value: s.hint ?? "", max: CAPS.hint, lines: 2, onChange: (v) => ed.doc.edit((sp) => (v.trim() ? (sp.hint = v) : delete sp.hint)) }),
    ));
    const worlds = el("div", { class: "ce-worlds" });
    for (const w of WORLDS) {
      const b = el("button", { class: `ce-world sp-disc ${s.world === w.id ? "on" : ""}`, type: "button", style: `--disc:${disc(w.felt)}`, title: worldName(w.id) });
      b.innerHTML = `<span>${t(`world.${w.id}.disc`)}</span>`;
      b.onclick = () => {
        if (s.world === w.id) return;
        ed.doc.edit((sp) => (sp.world = w.id));
        ed.onToast(t("rules.worldToast", { world: worldPlain(w.id) }), "ok");
      };
      worlds.append(b);
    }
    box.append(section(t("rules.world"), worlds));

    box.append(section(t("rules.driftlings"),
      stepper({ label: t("rules.driftlings"), sub: t("rules.driftlingsSub"), value: s.driftlings, min: 1, max: CAPS.driftlings, onChange: (v) => ed.doc.edit((sp) => {
        sp.driftlings = v;
        sp.quota = Math.min(sp.quota, v);
        if (sp.perfect !== undefined) sp.perfect = Math.min(Math.max(sp.perfect, sp.quota), v);
      }) }),
      stepper({ label: t("rules.quota"), sub: t("rules.quotaSub"), value: s.quota, min: 1, max: s.driftlings, onChange: (v) => ed.doc.edit((sp) => (sp.quota = v)) }),
      slider({ label: t("rules.release"), value: s.release, min: CAPS.release[0], max: 6, step: 0.1, format: (v) => t("create.secs", { s: num(v, 1) }), onInput: (v) => ed.doc.live((sp) => (sp.release = Math.round(v * 10) / 10)), onChange: () => ed.doc.end(), ends: [t("rules.rush"), t("rules.oneByOne")] }),
    ));

    const grid = el("div", { class: "ce-skills" });
    for (const sk of SKILLS) {
      const n = s.skills[sk] ?? 0;
      const card = el("div", { class: `ce-skill ${n ? "" : "zero"}`, title: t(`rules.skill.${sk}`) });
      const badge = el("button", { class: "patch sp-disc", type: "button", style: `--disc:${disc(skillFeltFor(sk, settings().access.colorSafe))}`, "aria-label": t("rules.oneMore", { skill: skillName(sk) }) });
      badge.innerHTML = kitIcon(sk);
      badge.onclick = () => this.skill(sk, 1);
      const minus = el("button", { class: "pm", type: "button", "aria-label": t("rules.oneFewer", { skill: skillName(sk) }) }, "−");
      minus.onclick = () => this.skill(sk, -1);
      const plus = el("button", { class: "pm", type: "button", "aria-label": t("rules.oneMore", { skill: skillName(sk) }) }, "+");
      plus.onclick = () => this.skill(sk, 1);
      card.append(badge, el("span", { class: "tag sp-tag" }, String(n)), el("div", { class: "row" }, minus, el("span", { class: "nm" }, skillTitle(sk)), plus));
      grid.append(card);
    }
    box.append(section(t("rules.skills"), note(t("rules.skillsNote"), "dim"), grid));

    const clear = ed.record.clear, valid = ed.clearValid();
    const stars = section(t("rules.timeStars"),
      slider({ label: t("rules.par"), value: s.par, min: CAPS.par, max: 600, step: 5, format: (v) => clock(v), onInput: (v) => ed.doc.live((sp) => (sp.par = v)), onChange: () => ed.doc.end() }),
      stepper({ label: t("rules.score", { stars: "★★" }), value: s.stars[0], min: 0, max: 999999, step: 250, format: (v) => num(v), onChange: (v) => ed.doc.edit((sp) => (sp.stars = [v, Math.max(v, sp.stars[1])])) }),
      stepper({ label: t("rules.score", { stars: "★★★" }), value: s.stars[1], min: 0, max: 999999, step: 250, format: (v) => num(v), onChange: (v) => ed.doc.edit((sp) => (sp.stars = [Math.min(v, sp.stars[0]), v])) }),
    );
    if (clear && valid) {
      const two = Math.round((clear.score * 0.7) / 50) * 50, three = Math.round((clear.score * 0.9) / 50) * 50;
      stars.append(note(t("rules.suggest", { score: clear.score, p70: pct(0.7), p90: pct(0.9), two, three })),
        el("div", { class: "ce-actions" }, pill(t("rules.useThese"), () => ed.doc.edit((sp) => (sp.stars = [two, three])), { color: "gold" })));
    } else stars.append(note(t("rules.keepClear"), "dim"));
    box.append(stars);

    const pts = Object.keys(s.nodes).filter((n) => !s.nodes[n]!.void).map((n) => ({ id: n, label: n }));
    const ent = Object.keys(s.nodes).find((n) => s.nodes[n]!.entrance) ?? "";
    const home = Object.keys(s.nodes).find((n) => s.nodes[n]!.exit) ?? "";
    box.append(section(t("rules.wayInHome"),
      choose({ label: t("rules.wayIn"), sub: t("rules.wayInSub"), value: ent, options: [{ id: "", label: t("rules.pickPoint") }, ...pts], onChange: (v) => v && setRole(ed, v, "entrance") }),
      choose({ label: t("create.home"), sub: t("rules.homeSub"), value: home, options: [{ id: "", label: t("rules.pickPoint") }, ...pts], onChange: (v) => v && setRole(ed, v, "exit") }),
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
