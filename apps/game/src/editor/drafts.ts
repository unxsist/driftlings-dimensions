import { levelToJSON, type LevelJSON } from "@lr/sim";
import { exportLevel, lsGet, lsSet, parseLevelJSON, type EditLevel } from "./store";

/** Named drafts in localStorage. Every access is guarded: private mode, quota and corrupt data all degrade quietly. */
const KEY = "lr.editor.drafts";

export interface DraftInfo {
  name: string;
  savedAt: number;
  size: [number, number, number];
}

type DraftMap = Record<string, { savedAt: number; level: LevelJSON }>;

function readAll(): DraftMap {
  try {
    const s = lsGet(KEY);
    const o = s ? (JSON.parse(s) as unknown) : {};
    return o && typeof o === "object" && !Array.isArray(o) ? (o as DraftMap) : {};
  } catch {
    return {};
  }
}

function writeAll(m: DraftMap): boolean {
  try {
    return lsSet(KEY, JSON.stringify(m));
  } catch {
    return false;
  }
}

export function listDrafts(): DraftInfo[] {
  return Object.entries(readAll())
    .map(([name, d]) => ({ name, savedAt: d.savedAt ?? 0, size: (d.level?.size ?? [0, 0, 0]) as [number, number, number] }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function saveDraft(name: string): boolean {
  const m = readAll();
  m[name] = { savedAt: Date.now(), level: levelToJSON(exportLevel()) };
  return writeAll(m);
}

export function loadDraft(name: string): EditLevel | null {
  const d = readAll()[name];
  if (!d) return null;
  try {
    return parseLevelJSON(d.level);
  } catch {
    return null;
  }
}

export function deleteDraft(name: string): boolean {
  const m = readAll();
  delete m[name];
  return writeAll(m);
}

export function exportFile() {
  const json = levelToJSON(exportLevel());
  const blob = new Blob([JSON.stringify(json, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const slug = (json.name || "level").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "level";
  a.download = `${slug}.lemmings.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function importFile(file: File): Promise<EditLevel> {
  if (file.size > 2 * 1024 * 1024) throw new Error("That file is too big to be a level.");
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  // Accept either a bare LevelJSON or a server detail ({ level: LevelJSON }).
  const obj = raw as { level?: unknown; mat?: unknown };
  const lj = obj && typeof obj === "object" && obj.mat === undefined && obj.level ? obj.level : raw;
  return parseLevelJSON(lj);
}
