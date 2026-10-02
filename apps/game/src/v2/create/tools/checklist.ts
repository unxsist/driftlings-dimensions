import type { Problem } from "@driftlings/levels3";
import type { Editor } from "../editor";
import type { Sel } from "../doc";
import { worstSlope, TOO_STEEP } from "../geometry";
import { TOOL_ART } from "../icons";
import { el, note, pill, section } from "../ui/widgets";
import { tapWord } from "../../ui/kit";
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
  for (const p of ed.problems) out.push({ level: p.level, text: p.text, ...target(ed, p) });
  s.edges.forEach((e, k) => {
    if (worstSlope(s, e) > TOO_STEEP) out.push({ level: "warn", text: `The path from “${e.from}” to “${e.to}” is too steep to walk: lift its ends closer (Shape), or make it a climb or a drop (Links).`, sel: { kind: "edge", index: k }, tool: "shape" });
  });
  const f = ed.flowResult;
  if (f?.ok) {
    if (f.saved >= f.quota) out.push({ level: "warn", text: `Too easy: left alone, ${f.saved} of ${f.total} get home and ${f.quota} are needed. Give them something to solve!` });
    else out.push({ level: "info", text: `Left alone, ${f.saved} of ${f.total} get home (${f.quota} needed): the player has to help.` });
  }
  const clear = ed.record.clear;
  if (!clear) out.push({ level: "info", text: "Test it and win to keep a clear: sharing needs one (it proves the island can be done)." });
  else if (ed.clearValid()) out.push({ level: "ok", text: `Your clear holds: ${clear.saved} of ${clear.total} home, ${clear.score.toLocaleString()} points.` });
  else {
    const still = f?.ok && f.clear?.passed;
    out.push({ level: "warn", text: still ? "You've changed the level since your clear. Your old run still wins it: test it again and keep the new clear." : "You've changed the level since your clear: test it again and keep a new one." });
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
  readonly name = "Checklist";
  readonly art = TOOL_ART.checklist!;
  readonly felt = "teal" as const;
  readonly show = { pucks: true, paths: 1 };

  constructor(private ed: Editor) {}

  help() {
    return `${tapWord(true)} a line to go to what it's about`;
  }

  panel(box: HTMLElement) {
    const ed = this.ed, list = checks(ed);
    const errors = list.filter((c) => c.level === "error").length, warns = list.filter((c) => c.level === "warn").length;
    const head = errors ? `${errors} thing${errors > 1 ? "s" : ""} to fix before it can be played` : warns ? "Playable: a few things worth a look" : "Looking good!";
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
    if (!errors) box.append(el("div", { class: "ce-actions" }, pill("Test it now", () => void ed.ui?.test(), { color: "moss" })));
    else box.append(note("Red lines stop the level from being played. Tap one to see where.", "dim"));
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
