import type { Problem } from "@driftlings/levels3";
import type { Editor } from "../editor";
import type { Sel } from "../doc";
import { worstSlope, TOO_STEEP } from "../geometry";
import { TOOL_ART } from "../icons";
import { el, note, pill, section } from "../ui/widgets";
import { num, t } from "../../i18n";
import { problemText } from "../problems";
import type { Tool } from "./tool";

/** One line of the checklist: how bad, what to do, and where (tap to go there). */
export interface Check {
  level: "error" | "warn" | "info" | "ok";
  text: string;
  sel?: Sel;
  tool?: Tool["id"];
}

/** Everything worth knowing about the level now: `validate()`, the flow test, slopes, the clear. */
export function checks(ed: Editor): Check[] {
  const s = ed.spec, out: Check[] = [];
  for (const p of ed.problems) out.push({ level: p.level, text: problemText(p), ...target(ed, p) });
  s.edges.forEach((e, k) => {
    if (worstSlope(s, e) > TOO_STEEP) out.push({ level: "warn", text: t("check.steep", { from: e.from, to: e.to }), sel: { kind: "edge", index: k }, tool: "shape" });
  });
  const f = ed.flowResult;
  if (f?.ok) {
    if (f.saved >= f.quota) out.push({ level: "warn", text: t("check.tooEasy", { n: f.saved, total: f.total, quota: f.quota }) });
    else out.push({ level: "info", text: t("check.leftAlone", { n: f.saved, total: f.total, quota: f.quota }) });
  }
  const clear = ed.record.clear;
  if (!clear) out.push({ level: "info", text: t("check.noClear") });
  else if (ed.clearValid()) out.push({ level: "ok", text: t("check.clearHolds", { n: clear.saved, total: clear.total, score: num(clear.score) }) });
  else {
    const still = f?.ok && f.clear?.passed;
    out.push({ level: "warn", text: still ? t("check.changedStillWins") : t("check.changed") });
  }
  const rank = { error: 0, warn: 1, info: 2, ok: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

function target(ed: Editor, p: Problem): { sel?: Sel; tool?: Tool["id"] } {
  const t = p.target;
  if (!t) {
    if (p.code.startsWith("entrance") || p.code.startsWith("exit")) return { tool: "rules" };
    if (["driftlings", "quota", "release", "par", "stars", "skill", "skill-count", "name", "perfect"].includes(p.code)) return { tool: "rules" };
    return {};
  }
  if (t.node !== undefined) return { sel: { kind: "node", name: t.node }, tool: "paths" };
  if (t.edge !== undefined) return { sel: { kind: "edge", index: t.edge }, tool: p.code.startsWith("gate") || p.code.includes("power") || p.code === "world-kind" ? "links" : "paths" };
  if (t.prop !== undefined) return { sel: { kind: "prop", index: t.prop }, tool: "dress" };
  if (t.beacon !== undefined) return { sel: { kind: "beacon", name: t.beacon }, tool: "light" };
  void ed;
  return {};
}

/**
 * Checklist: friendly sentences about the level (what stops it being played, what's worth a
 * look, how it plays left alone, whether your clear still holds). Tap one to go to it.
 */
export class ChecklistTool implements Tool {
  readonly id = "checklist" as const;
  get name() {
    return t("create.tool.checklist");
  }
  readonly art = TOOL_ART.checklist!;
  readonly felt = "teal" as const;
  readonly show = { pucks: true, paths: 1 };

  constructor(private ed: Editor) {}

  help() {
    return t("check.help");
  }

  panel(box: HTMLElement) {
    const ed = this.ed, list = checks(ed);
    const errors = list.filter((c) => c.level === "error").length, warns = list.filter((c) => c.level === "warn").length;
    const head = errors ? t("check.toFix", { n: errors }) : warns ? t("check.playable") : t("check.good");
    const ul = el("ul", { class: "ce-checks" });
    for (const c of list) {
      const li = el("li", { class: `ce-check ${c.level}` });
      li.innerHTML = `<i class="dot"></i><span>${c.text}</span>`;
      if (c.sel || c.tool) {
        li.classList.add("go");
        li.tabIndex = 0;
        li.onclick = () => go(ed, c);
        li.onkeydown = (e) => e.key === "Enter" && go(ed, c);
      }
      ul.append(li);
    }
    box.append(section(head, ul));
    if (!errors) box.append(el("div", { class: "ce-actions" }, pill(t("check.testNow"), () => void ed.ui?.test(), { color: "moss" })));
    else box.append(note(t("check.redLines"), "dim"));
  }
}

/** Fly to and pick what a check is about. */
export function go(ed: Editor, c: Check) {
  if (c.tool && ed.toolAllowed(c.tool)) ed.setTool(c.tool);
  if (c.sel) {
    ed.doc.select(c.sel);
    const at = ed.whereIs(c.sel);
    if (at) ed.flyTo(at);
  }
}
