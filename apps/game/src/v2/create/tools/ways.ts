import type { LevelSpec } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { degree } from "../geometry";
import { edgeRef } from "../ops";
import { TOOL_ART } from "../icons";
import { chips, note, section } from "../ui/widgets";
import { tapWord } from "../../ui/kit";
import type { Hit } from "../overlay";
import type { Ptr, Tool } from "./tool";

/**
 * Ways: which way a junction sends Driftlings when nobody guides them. Every junction shows the
 * game's arrows: gold where you've chosen, pale where the game picks the straightest way on.
 * Tap an arrow to send everyone that way; pick a junction to set it per way they arrive.
 */
export class WaysTool implements Tool {
  readonly id = "ways" as const;
  readonly name = "Ways";
  readonly art = TOOL_ART.ways!;
  readonly felt = "butter" as const;
  readonly show = { pucks: true, arrows: true, paths: 1 };

  constructor(private ed: Editor) {}

  help() {
    return `${tapWord(true)} an arrow at a junction: unguided Driftlings go that way · ${tapWord()} the junction to choose per way they arrive`;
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
      box.append(section("Junction ways",
        note("Where paths meet, Driftlings nobody guides take the junction's <b>default way</b>. Gold arrows are ways you chose; pale ones are the game's own pick (the straightest way on)."),
        note(junctions.length ? `This level has ${junctions.length} junction${junctions.length > 1 ? "s" : ""}: ${junctions.join(", ")}.` : "No junctions yet: join a path into the middle of another (Paths) to make one.", "dim"),
      ));
      return;
    }
    const node = sel.name, ways = ed.waysAt(node);
    const at = s.edges.flatMap((e, k) => (e.from === node || e.to === node ? [k] : []));
    const other = (k: number) => {
      const e = s.edges[k]!;
      return e.from === node ? e.to : e.from;
    };
    const sec = section(`At “${node}”`, note("For each way Driftlings can arrive, where they go on:", "dim"));
    for (const [inc, w] of ways) {
      sec.append(note(`Coming from <b>${other(inc)}</b>`, "ce-way"));
      sec.append(chips({
        options: [
          ...at.filter((k) => k !== inc).map((k) => ({ id: String(k), label: `→ ${other(k)}`, color: "butter" as const })),
          { id: "auto", label: "The game decides", color: "stone" as const },
        ],
        value: w.own ? String(w.to) : "auto",
        onPick: (id) => ed.doc.edit((sp) => setWay(sp, node, inc, id === "auto" ? null : Number(id))),
      }));
      if (!w.own) sec.append(note(`(the straightest way: → ${other(w.to)})`, "dim"));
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
      while (s.edges.some((x) => x.name === `path${n}`) || s.nodes[`path${n}`]) n++;
      e.name = `path${n}`;
    }
    return e.name;
  };
  const from = ref(inc);
  const list = (s.defaults ?? []).filter((d) => !(d.node === node && (d.from === from || edgeRef(s, d.from, node) === inc)));
  if (to !== null) list.push({ node, from, to: ref(to) });
  if (list.length) s.defaults = list;
  else delete s.defaults;
}
