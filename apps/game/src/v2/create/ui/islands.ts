import { parseSpec, stringifySpec, validate, type World } from "@driftlings/levels3";
import { disc, type FeltColor } from "../../ui/kit";
import { t } from "../../i18n";
import { worldName } from "../../play/texts";
import { deleteIsland, listIslands, newId, putIsland, templateSpec, type Island } from "../drafts";
import { keepOnMap } from "../ops";
import { TOOL_ART } from "../icons";
import type { Editor } from "../editor";
import { el, note, pill } from "./widgets";
import type { EditorUi } from "./shell";
import { locale } from "../../i18n";
import { problemText } from "../problems";

/** The worlds a new island can float in, each in its felt (and a line about it: `world.<id>.line`). */
const WORLDS: { id: World; felt: FeltColor }[] = [
  { id: "meadow", felt: "sage" },
  { id: "crystal", felt: "lilac" },
  { id: "cloud", felt: "sky" },
  { id: "mushroom", felt: "pink" },
  { id: "cove", felt: "teal" },
];

/**
 * My islands: every island you've made, newest first, with its picture and how far along it is
 * (a draft, cleared, shared). Make a new one (in a world of your choosing), open, copy, delete,
 * bring one in from a .level.json5 file or take one out as a file; in development, save it into
 * the game's own levels.
 */
export function openIslands(ed: Editor, ui: EditorUi, open: (i: Island) => Promise<void>) {
  ui.modal((card, close) => {
    const list = el("div", { class: "ce-isles" });
    const head = el("div", { class: "ce-isles-head" },
      el("h2", {}, t("isles.title")),
      el("div", { class: "ce-actions" },
        pill(t("isles.new"), () => newIsland(), { color: "moss" }),
        pill(t("isles.import"), () => importFile(), { color: "sky", title: t("isles.importTitle") })),
    );
    card.append(head, list);
    const fill = async () => {
      // The open island first saved, so it's up to date in the list.
      await ed.save();
      const all = await listIslands();
      list.replaceChildren(...all.map((i) => islandCard(i)));
    };
    const islandCard = (i: Island) => {
      const here = i.id === ed.record.id;
      const status = i.published ? t("isles.shared", { code: i.published.code }) : i.clear ? t("isles.cleared") : t("isles.draft");
      const c = el("div", { class: `ce-isle ${here ? "here" : ""}` });
      const pic = el("div", { class: "pic" });
      if (i.thumb) pic.append(el("img", { src: URL.createObjectURL(i.thumb), alt: "" }));
      else {
        // Not pictured yet (its first test takes one): a sunset sky with its world's felt disc.
        const felt = WORLDS.find((w) => w.id === i.spec.world)?.felt ?? "cream";
        pic.classList.add("blank");
        pic.innerHTML = `<span class="d sp-disc" style="--disc:${disc(felt)}">${TOOL_ART.islands}</span>`;
      }
      c.append(pic,
        el("div", { class: "txt" },
          el("b", {}, i.spec.name),
          el("small", {}, `${worldName(i.spec.world)} · ${new Date(i.updated).toLocaleDateString(locale())} · `, el("span", { class: `st ${i.published ? "shared" : i.clear ? "ok" : ""}` }, status))),
        el("div", { class: "ce-actions" },
          here ? el("span", { class: "here-tag sp-tag" }, t("isles.openNow")) : pill(t("isles.open"), () => void open(i).then(close), { color: "moss" }),
          pill(t("create.copy"), () => void copy(i), { color: "cream", title: t("isles.copyTitle") }),
          pill(t("isles.saveFile"), () => exportFile(i), { color: "cream", title: t("isles.saveFileTitle") }),
          import.meta.env.DEV ? pill("Save to the game", () => void saveToRepo(i), { color: "butter", title: "Dev: write it into packages/levels3/levels" }) : null,
          here ? null : pill(t("create.delete"), () => void remove(i), { color: "rose" })));
      return c;
    };
    const copy = async (i: Island) => {
      const id = newId();
      const spec = { ...structuredClone(i.spec), id, name: t("isles.copyName", { name: i.spec.name }).slice(0, 48) };
      await putIsland({ id, spec, created: Date.now(), updated: Date.now(), ...(i.thumb ? { thumb: i.thumb } : {}) });
      await fill();
    };
    const remove = async (i: Island) => {
      if (!confirm(t("isles.confirmDelete", { name: i.spec.name }))) return;
      await deleteIsland(i.id);
      await fill();
    };
    const newIsland = () => {
      const pick = el("div", { class: "ce-newworlds" });
      for (const w of WORLDS) {
        const b = el("button", { class: "ce-newworld", type: "button" });
        b.innerHTML = `<span class="d sp-disc" style="--disc:${disc(w.felt)}"></span><b>${worldName(w.id)}</b><small>${t(`world.${w.id}.line`)}</small>`;
        b.onclick = async () => {
          const id = newId();
          const rec: Island = { id, spec: templateSpec(w.id, id), created: Date.now(), updated: Date.now() };
          await putIsland(rec);
          await open(rec);
          close();
        };
        pick.append(b);
      }
      list.replaceChildren(note(t("isles.whichWorld")), pick, el("div", { class: "ce-actions" }, pill(t("settings.back"), () => void fill(), { color: "stone" })));
    };
    const importFile = () => {
      const input = el("input", { type: "file", accept: ".json5,.json,.level.json5" });
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        try {
          const spec = parseSpec(await f.text());
          const errs = validate(spec).filter((p) => p.code === "shape" || p.code === "world" || p.code === "format");
          if (errs.length) throw new Error(problemText(errs[0]!));
          const id = newId();
          spec.id = id;
          spec.format = 2;
          keepOnMap(spec);
          const rec: Island = { id, spec, created: Date.now(), updated: Date.now() };
          await putIsland(rec);
          await open(rec);
          close();
          ui.toast(t("isles.imported", { name: spec.name }), "ok");
        } catch (e) {
          ui.toast(t("isles.importFailed", { error: (e as Error).message }), "bad");
        }
      };
      input.click();
    };
    void fill();
  }, "wide");
}

/** Download an island as a .level.json5 file. */
export function exportFile(i: Island) {
  const text = `// ${i.spec.name}: made in Driftlings: Dimensions.\n${stringifySpec(i.spec)}\n`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json5" }));
  a.download = `${slug(i.spec.name) || i.id}.level.json5`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Dev only: write the island into the game's level files (the dev server's /__levels/save). */
async function saveToRepo(i: Island) {
  const name = slug(i.spec.name) || i.id;
  const r = await fetch(`/__levels/save?name=${encodeURIComponent(name)}`, { method: "POST", body: `// ${i.spec.name}: made in Create.\n${stringifySpec(i.spec)}\n` });
  alert(r.ok ? `Saved packages/levels3/levels/${name}.level.json5` : `Couldn't save (${r.status})`);
}
