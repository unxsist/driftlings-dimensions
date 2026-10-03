import type { LevelSpec } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { fmtH } from "../editor";
import { degree, viaHeight } from "../geometry";
import { kindName, kindWhat } from "../kinds";
import { deleteEdges, deleteNode, deleteVia, flipEdge, isOneWay, mergeAt, renameNode, snapH } from "../ops";
import { chips, el, field, note, pill, section, stepper, toggle } from "../ui/widgets";
import { TOOL_ART } from "../icons";
import { t } from "../../i18n";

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
  const what = n.entrance ? t("rules.wayIn") : n.exit ? t("create.home") : n.void ? t("inspect.openSky") : degree(s, name) >= 3 ? t("inspect.junction") : t("inspect.point");
  box.append(
    section(
      what,
      field({
        label: t("create.name"), value: name, max: 24,
        check: (v) => (v === name ? null : !/^[A-Za-z0-9_-]{1,24}$/.test(v) ? t("inspect.nameChars") : s.nodes[v] || s.beacons?.[v] ? t("inspect.nameTaken") : null),
        onChange: (v) => {
          ed.doc.edit((sp) => renameNode(sp, name, v));
          ed.doc.select({ kind: "node", name: v });
        },
      }),
      n.void ? null : stepper({
        label: t("create.height"), sub: t("inspect.halfStep"), value: n.h, min: -20, max: 40, step: 0.5, format: fmtH,
        onChange: (v) => ed.doc.edit((sp) => (sp.nodes[name]!.h = v)),
      }),
      el("div", { class: "ce-roles" },
        roleChip(ed, t("inspect.wayIn"), "entrance", n.entrance, () => setRole(ed, name, "entrance"), t("inspect.wayInTitle")),
        roleChip(ed, t("create.home"), "exit", n.exit, () => setRole(ed, name, "exit"), t("inspect.homeTitle")),
      ),
      toggle({ label: t("inspect.openSky"), sub: t("inspect.openSkySub"), on: !!n.void, onChange: (on) => ed.doc.edit((sp) => {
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
      toggle({ label: t("create.switchStone"), sub: t("inspect.switchSub"), on: !!n.switch, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.nodes[name]!.switch = true;
        else delete sp.nodes[name]!.switch;
      }) }),
      s.world === "crystal" || n.facet ? toggle({ label: t("create.prismSpot"), sub: t("inspect.prismSub"), on: !!n.facet, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.nodes[name]!.facet = true;
        else delete sp.nodes[name]!.facet;
      }) }) : null,
      toggle({ label: t("dress.lanternPost"), sub: t("inspect.lanternSub"), on: !!n.lantern, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.nodes[name]!.lantern = true;
        else delete sp.nodes[name]!.lantern;
      }) }),
    ),
  );
  const row = el("div", { class: "ce-actions" });
  if (degree(s, name) === 2 && !n.entrance && !n.exit) row.append(pill(t("inspect.smoothThrough"), () => {
    ed.doc.edit((sp) => mergeAt(sp, name));
    ed.doc.select(null);
  }, { title: t("inspect.smoothThroughTitle") }));
  row.append(pill(t("create.deletePoint"), () => {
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
  const kind = e.kind ?? "walk";
  box.append(
    section(
      kindName(kind),
      note(`${kindWhat(kind)} <span class="dim">${t("inspect.fromTo", { from: e.from, to: e.to })}</span>`),
      o.kindPicker === false ? null : el("div", { class: "ce-actions" }, pill(t("create.changeKind"), () => {
        ed.setTool("links");
        ed.doc.select({ kind: "edge", index: k });
      }, { icon: TOOL_ART.links, color: "peach" })),
      isOneWay(kind) ? el("div", { class: "ce-actions" }, pill(t("create.turnRound"), () => ed.doc.edit((sp) => flipEdge(sp, k)), { title: t("inspect.turnTitle") })) : null,
      ["walk", "tunnel", "blast", "gate", "door", "cart"].includes(kind)
        ? chips({
          options: [{ id: "narrow", label: t("inspect.narrow") }, { id: "normal", label: t("inspect.normal") }, { id: "wide", label: t("inspect.wide") }],
          value: (e.width ?? 1.6) < 1.3 ? "narrow" : (e.width ?? 1.6) > 2 ? "wide" : "normal",
          onPick: (id) => ed.doc.edit((sp) => {
            const x = sp.edges[k]!;
            if (id === "normal") delete x.width;
            else x.width = id === "narrow" ? 1.1 : 2.4;
          }),
        })
        : null,
      chips({
        options: [{ id: "easy", label: t("inspect.easy") }, { id: "hard", label: t("inspect.hard"), title: t("inspect.hardTitle") }, { id: "secret", label: t("inspect.secret"), title: t("inspect.secretTitle") }],
        value: e.route ?? "easy",
        onPick: (id) => ed.doc.edit((sp) => {
          if (id === "easy") delete sp.edges[k]!.route;
          else sp.edges[k]!.route = id;
        }),
      }),
      kind === "walk" ? toggle({ label: t("inspect.cave"), sub: t("inspect.caveSub"), on: !!e.cave, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.edges[k]!.cave = true;
        else delete sp.edges[k]!.cave;
      }) }) : null,
      kind === "walk" && (s.brooks?.length ?? 0) > 0 ? toggle({ label: t("inspect.deck"), on: !!e.deck, onChange: (on) => ed.doc.edit((sp) => {
        if (on) sp.edges[k]!.deck = true;
        else delete sp.edges[k]!.deck;
      }) }) : null,
    ),
  );
  box.append(el("div", { class: "ce-actions" }, pill(t("create.deletePath"), () => {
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
      t("inspect.bend"),
      note(own ? t("inspect.bendOwn") : t("inspect.bendAuto")),
      stepper({ label: t("create.height"), value: snapH(h), min: -20, max: 40, step: 0.5, format: fmtH, sub: own ? t("inspect.itsOwn") : t("inspect.automatic"), onChange: (v) => ed.doc.edit((sp) => setViaH(sp, k, i, v)) }),
      el("div", { class: "ce-actions" },
        own ? pill(t("create.smooth"), () => ed.doc.edit((sp) => setViaH(sp, k, i, undefined))) : null,
        pill(t("create.deleteBend"), () => {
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
