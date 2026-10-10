import { el } from "./common";
import { w } from "./words";

/**
 * The browser game's saves, kept for the native game: on this site's own origin the old game's
 * localStorage (`driftlings.*`: progress, seen lessons, settings, the community sign-in, queued
 * runs) and its Create islands (IndexedDB `driftlings-create`) are still there. A visitor who has
 * them gets a card offering them as one file, which the game brings in (Settings › Account).
 * The file's shape: `{ driftlings: "browser-save", v: 1, saved, storage: { key: raw value }, drafts: [record…] }`.
 */

const SITE_KEYS = new Set(["driftlings.site.lang"]);

function storage(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("driftlings.") && !SITE_KEYS.has(k)) out[k] = localStorage.getItem(k) ?? "";
    }
  } catch {
    // (Storage off: nothing to keep.)
  }
  return out;
}

/** The Create islands, if the old game ever made its database (never made one here otherwise). */
async function drafts(): Promise<unknown[]> {
  try {
    const dbs = (await indexedDB.databases?.()) ?? [];
    if (!dbs.some((d) => d.name === "driftlings-create")) return [];
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open("driftlings-create");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    if (!db.objectStoreNames.contains("islands")) return [];
    return await new Promise<unknown[]>((ok, no) => {
      const r = db.transaction("islands").objectStore("islands").getAll();
      r.onsuccess = () => ok(r.result as unknown[]);
      r.onerror = () => no(r.error);
    });
  } catch {
    return [];
  }
}

/** Whether there's progress worth keeping (more than settings and a sign-in). */
const meaningful = (s: Record<string, string>) => Object.keys(s).some((k) => k === "driftlings.progress" || k === "driftlings.seen");

let found: { storage: Record<string, string>; drafts: unknown[] } | null = null;

/** Look for the old game's saves (once). */
export async function lookForSaves(): Promise<void> {
  const s = storage();
  const d = await drafts();
  found = meaningful(s) || d.length ? { storage: s, drafts: d } : null;
}

/** The card, if there's anything to keep (drawn again in a new language). */
export function keepCard(): HTMLElement | null {
  if (!found) return null;
  const save = found;
  const button = el("button", "back sp-pill moss keep-go", w("keep.button"));
  button.onclick = () => {
    const file = { driftlings: "browser-save", v: 1, saved: new Date().toISOString(), storage: save.storage, drafts: save.drafts };
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: "application/json" }));
    const a = el("a", "");
    a.href = url;
    a.download = "driftlings-browser-save.json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return el(
    "section",
    "band keep",
    el("div", "cta sp-panel", el("h2", "", w("keep.title")), el("p", "", w("keep.text")), ...(save.drafts.length ? [el("p", "small", w("keep.islands", { n: save.drafts.length }))] : []), button, el("p", "small", w("keep.private"))),
  );
}
