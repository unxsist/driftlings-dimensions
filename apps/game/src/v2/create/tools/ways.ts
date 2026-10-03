import type { LevelSpec } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { degree } from "../geometry";
import { edgeRef, idWord } from "../ops";
import { TOOL_ART } from "../icons";
import { chips, note, section } from "../ui/widgets";
import { t } from "../../i18n";
import type { Hit } from "../overlay";
import type { Ptr, Tool } from "./tool";

/**
 * Ways: which way a junction sends Driftlings when nobody guides them. Every junction shows the
 * game's arrows: gold where you've chosen, pale where the game picks the straightest way on.
 * Tap an arrow to send everyone that way; pick a junction to set it per way they arrive.
 */
export class WaysTool implements Tool {
  readonly id = "ways" as const;
  get name() {
    return t("create.tool.ways");
  }
  readonly art = TOOL_ART.ways!;
  readonly felt = "butter" as const;
  readonly show = { pucks: true, arrows: true, paths: 1 };

  constructor(private ed: Editor) {}

  help() {
    return t("ways.help");
  }

  hover(p: Ptr): Hit | null {
    return this.ed.handleAt(p, ["arrow", "node"]);
  }

  tap(p: Ptr) {
    const ed = this.ed;
    const h = ed.handleAt(p, ["arrow", "node"]);
    if (h?.kind === "arrow") {
      ed.doc.edit((s) => {
        const arrivals = [...ed.waysAt(h.node).keys()].filter((k) => k !== h.edge);
        for (const inc of arrivals) setWay(s, h.node, inc, h.edge);
      });
      ed.doc.select({ kind: "node", name: h.node });
      return;
    }
    if (h?.kind === "node") ed.doc.select({ kind: "node", name: h.name });
    else ed.doc.select(null);
  }

  panel(box: HTMLElement) {
    const ed = this.ed, s = ed.spec, sel = ed.sel;
    const junctions = Object.keys(s.nodes).filter((n) => degree(s, n) >= 3);
    if (sel?.kind !== "node" || degree(s, sel.name) < 3) {
      box.append(section(t("ways.title"),
        note(t("ways.note")),
        note(junctions.length ? t("ways.junctions", { n: junctions.length, list: junctions.join(", ") }) : t("ways.none"), "dim"),
      ));
      return;
    }
    const node = sel.name, ways = ed.waysAt(node);
    const at = s.edges.flatMap((e, k) => (e.from === node || e.to === node ? [k] : []));
    const other = (k: number) => {
      const e = s.edges[k]!;
      return e.from === node ? e.to : e.from;
    };
    const sec = section(t("ways.at", { node }), note(t("ways.perArrival"), "dim"));
    for (const [inc, w] of ways) {
      sec.append(note(t("ways.from", { node: other(inc) }), "ce-way"));
      sec.append(chips({
        options: [
          ...at.filter((k) => k !== inc).map((k) => ({ id: String(k), label: `→ ${other(k)}`, color: "butter" as const })),
          { id: "auto", label: t("ways.auto"), color: "stone" as const },
        ],
        value: w.own ? String(w.to) : "auto",
        onPick: (id) => ed.doc.edit((sp) => setWay(sp, node, inc, id === "auto" ? null : Number(id))),
      }));
      if (!w.own) sec.append(note(t("ways.straightest", { node: other(w.to) }), "dim"));
    }
    box.append(sec);
  }
}

/** Set (or clear) the default way at `node` for Driftlings arriving along edge `inc`. */
function setWay(s: LevelSpec, node: string, inc: number, to: number | null) {
  const ref = (k: number) => {
    const e = s.edges[k]!;
    const other = e.from === node ? e.to : e.from;
    const twins = s.edges.filter((x) => (x.from === node && x.to === other) || (x.to === node && x.from === other)).length;
    if (twins === 1 && !s.edges.some((x) => x.name === other)) return other;
    if (!e.name) {
      let n = 1;
      const word = idWord("path");
      while (s.edges.some((x) => x.name === `${word}${n}`) || s.nodes[`${word}${n}`]) n++;
      e.name = `${word}${n}`;
    }
    return e.name;
  };
  const from = ref(inc);
  const list = (s.defaults ?? []).filter((d) => !(d.node === node && (d.from === from || edgeRef(s, d.from, node) === inc)));
  if (to !== null) list.push({ node, from, to: ref(to) });
  if (list.length) s.defaults = list;
  else delete s.defaults;
}
