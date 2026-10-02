import type { LevelSpec } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { fmtH } from "../editor";
import { degree, viaHeight } from "../geometry";
import { KIND } from "../kinds";
import { deleteEdges, deleteNode, deleteVia, flipEdge, isOneWay, mergeAt, renameNode, snapH } from "../ops";
import { chips, el, field, note, pill, section, stepper, toggle } from "../ui/widgets";
import { TOOL_ART } from "../icons";

/**
 * The inspector parts of the context panel, shared by the tools that pick points, paths and
 * bends: what the thing is, its name and height, the roles a point can have, and the buttons to
 * change or remove it.
 */

/** Make one point the way in (or home): the old one stops being it. */
export function setRole(ed: Editor, name: string, role: "entrance" | "exit") {
  ed.doc.edit((s) => {
    for (const n of Object.values(s.nodes)) delete n[role];
    const n = s.nodes[name]!;
    n[role] = true;
    if (role === "entrance") delete n.exit;
    else delete n.entrance;
    delete n.void;
  });
}

export function nodeInspector(ed: Editor, box: HTMLElement, name: string) {
  const s = ed.spec, n = s.nodes[name];
  if (!n) return;
  const what = n.entrance ? "The way in" : n.exit ? "Home" : n.void ? "Open sky" : degree(s, name) >= 3 ? "A junction" : "A point";
  box.append(
    section(
      what,
      field({
        label: "Name", value: name, max: 24,
        check: (v) => (v === name ? null : !/^[A-Za-z0-9_-]{1,24}$/.test(v) ? "Letters, numbers, - and _ only." : s.nodes[v] || s.beacons?.[v] ? "That name is taken." : null),
        onChange: (v) => {
          ed.doc.edit((sp) => renameNode(sp, name, v));
          ed.doc.select({ kind: "node", name: v });
        },
      }),
      n.void ? null : stepper({
        label: "Height", sub: "half a step at a time", value: n.h, min: -20, max: 40, step: 0.5, format: fmtH,
        onChange: (v) => ed.doc.edit((sp) => (sp.nodes[name]!.h = v)),
      }),
      el("div", { class: "ce-roles" },
        roleChip(ed, "Way in", "entrance", n.entrance, () => setRole(ed, name, "entrance"), "The portal: Driftlings arrive here."),
        roleChip(ed, "Home", "exit", n.exit, () => setRole(ed, name, "exit"), "The lantern tree: they're safe here."),
      ),
      toggle({ label: "Open sky", sub: "A fall off the island (the end of a cliff drop)", on: !!n.void, onChange: (on) => ed.doc.edit((sp) => {
        const m = sp.nodes[name]!;
        if (on) {
          m.void = true;
          delete m.entrance;
          delete m.exit;
          // Open sky lies well below the island (a fall off it).
          const nb = sp.edges.flatMap((e) => (e.from === name ? [e.to] : e.to === name ? [e.from] : [])).map((x) => sp.nodes[x]?.h ?? 0);
          m.h = Math.min(m.h, Math.min(0, ...nb) - 9);
        } else {
          delete m.void;
          const nb = sp.edges.flatMap((e) => (e.from === name ? [e.to] : e.to === name ? [e.from] : [])).map((x) => sp.nodes[x]?.h ?? 0);
          if (nb.length) m.h = Math.max(m.h, Math.min(...nb));
        }
      }) }),
      toggle({ label: "Switch stone", sub: "A guide standing here holds gates open", on: !!n.switch, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.nodes[name]!.switch = true;
        else delete sp.nodes[name]!.switch;
      }) }),
      s.world === "crystal" || n.facet ? toggle({ label: "Prism spot", sub: "A prism carried here is set down: light splits", on: !!n.facet, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.nodes[name]!.facet = true;
        else delete sp.nodes[name]!.facet;
      }) }) : null,
      toggle({ label: "Lantern post", sub: "A warm lantern on a post here", on: !!n.lantern, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.nodes[name]!.lantern = true;
        else delete sp.nodes[name]!.lantern;
      }) }),
    ),
  );
  const row = el("div", { class: "ce-actions" });
  if (degree(s, name) === 2 && !n.entrance && !n.exit) row.append(pill("Smooth through", () => {
    ed.doc.edit((sp) => mergeAt(sp, name));
    ed.doc.select(null);
  }, { title: "Take the point away and keep its paths as one, bending here" }));
  row.append(pill("Delete point", () => {
    ed.doc.edit((sp) => deleteNode(sp, name));
    ed.doc.select(null);
  }, { color: "rose" }));
  box.append(row);
}

function roleChip(_ed: Editor, label: string, role: "entrance" | "exit", on: boolean | undefined, pick: () => void, title: string) {
  const b = pill(label, pick, { color: on ? (role === "entrance" ? "lilac" : "butter") : "cream", title, cls: on ? "on" : "" });
  b.setAttribute("aria-pressed", String(!!on));
  return b;
}

export function edgeInspector(ed: Editor, box: HTMLElement, k: number, o: { kindPicker?: boolean } = {}) {
  const s = ed.spec, e = s.edges[k];
  if (!e) return;
  const kind = e.kind ?? "walk", info = KIND[kind];
  box.append(
    section(
      info.name,
      note(`${info.what} <span class="dim">From “${e.from}” to “${e.to}”.</span>`),
      o.kindPicker === false ? null : el("div", { class: "ce-actions" }, pill("Change what it is…", () => {
        ed.setTool("links");
        ed.doc.select({ kind: "edge", index: k });
      }, { icon: TOOL_ART.links, color: "peach" })),
      isOneWay(kind) ? el("div", { class: "ce-actions" }, pill("Turn it round", () => ed.doc.edit((sp) => flipEdge(sp, k)), { title: "One-way: Driftlings go the other way" })) : null,
      ["walk", "tunnel", "blast", "gate", "door", "cart"].includes(kind)
        ? chips({
          options: [{ id: "narrow", label: "Narrow" }, { id: "normal", label: "Normal" }, { id: "wide", label: "Wide" }],
          value: (e.width ?? 1.6) < 1.3 ? "narrow" : (e.width ?? 1.6) > 2 ? "wide" : "normal",
          onPick: (id) => ed.doc.edit((sp) => {
            const x = sp.edges[k]!;
            if (id === "normal") delete x.width;
            else x.width = id === "narrow" ? 1.1 : 2.4;
          }),
        })
        : null,
      chips({
        options: [{ id: "easy", label: "Easy way" }, { id: "hard", label: "Hard way", title: "Scores a little extra" }, { id: "secret", label: "Secret", title: "Scores extra: a hidden way" }],
        value: e.route ?? "easy",
        onPick: (id) => ed.doc.edit((sp) => {
          if (id === "easy") delete sp.edges[k]!.route;
          else sp.edges[k]!.route = id;
        }),
      }),
      kind === "walk" ? toggle({ label: "Inside the island", sub: "A cave path under the ground", on: !!e.cave, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.edges[k]!.cave = true;
        else delete sp.edges[k]!.cave;
      }) }) : null,
      kind === "walk" && (s.brooks?.length ?? 0) > 0 ? toggle({ label: "Plank bridge over a brook", on: !!e.deck, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.edges[k]!.deck = true;
        else delete sp.edges[k]!.deck;
      }) }) : null,
    ),
  );
  box.append(el("div", { class: "ce-actions" }, pill("Delete path", () => {
    ed.doc.edit((sp) => deleteEdges(sp, [k]));
    ed.doc.select(null);
  }, { color: "rose" })));
}

export function viaInspector(ed: Editor, box: HTMLElement, k: number, i: number) {
  const s = ed.spec;
  if (!s.edges[k]?.via?.[i]) return;
  const { h, own } = viaHeight(s, k, i);
  box.append(
    section(
      "A bend",
      note(own ? "This bend has its own height." : "This bend's height blends smoothly between the ends of its path."),
      stepper({ label: "Height", value: snapH(h), min: -20, max: 40, step: 0.5, format: fmtH, sub: own ? "its own" : "automatic", onChange: (v) => ed.doc.edit((sp) => setViaH(sp, k, i, v)) }),
      el("div", { class: "ce-actions" },
        own ? pill("Smooth (automatic height)", () => ed.doc.edit((sp) => setViaH(sp, k, i, undefined))) : null,
        pill("Delete bend", () => {
          ed.doc.edit((sp) => deleteVia(sp, k, i));
          ed.doc.select({ kind: "edge", index: k });
        }, { color: "rose" }),
      ),
    ),
  );
}

export function setViaH(s: LevelSpec, k: number, i: number, h: number | undefined) {
  const v = s.edges[k]!.via![i]!;
  s.edges[k]!.via![i] = h === undefined ? [v[0], v[1]] : [v[0], v[1], h];
}
