import type { LevelSpec, World } from "@driftlings/levels3";
import { t } from "../i18n";
import { idWord } from "./ops";

/** A clear the maker kept: the run that proves the island can be done (and its score). */
export interface KeptClear {
  /** The run as a replay string (pathsim `encodeReplay`). */
  replay: string;
  saved: number;
  total: number;
  score: number;
  stars: number;
  ticks: number;
  /** The level's gameplay key when it was played (see `clearKey`): the clear holds while it's unchanged. */
  key: string;
  at: number;
}

/** One of the player's islands: a draft, maybe with a kept clear, a picture, and where it was shared. */
export interface Island {
  id: string;
  spec: LevelSpec;
  clear?: KeptClear;
  /** A small picture (WebP) for the list. */
  thumb?: Blob;
  created: number;
  updated: number;
  published?: { code: string; url: string; at: number; key: string };
}

/**
 * The player's islands, kept in IndexedDB (`driftlings-create`, store `islands`). Quietly falls
 * back to memory where IndexedDB isn't there (a private window), so the editor always works.
 */
const DB = "driftlings-create";
const STORE = "islands";
const memory = new Map<string, Island>();
let dbP: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  dbP ??= new Promise((resolve) => {
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id" });
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
      open.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbP;
}

function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return db().then(
    (d) =>
      new Promise<T | null>((resolve) => {
        if (!d) return resolve(null);
        try {
          const r = f(d.transaction(STORE, mode).objectStore(STORE));
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

export async function listIslands(): Promise<Island[]> {
  const all = (await tx<Island[]>("readonly", (s) => s.getAll())) ?? [...memory.values()];
  return all.sort((a, b) => b.updated - a.updated);
}

export async function getIsland(id: string): Promise<Island | null> {
  return (await tx<Island>("readonly", (s) => s.get(id))) ?? memory.get(id) ?? null;
}

export async function putIsland(i: Island): Promise<void> {
  memory.set(i.id, i);
  await tx("readwrite", (s) => s.put(i));
}

export async function deleteIsland(id: string): Promise<void> {
  memory.delete(id);
  await tx("readwrite", (s) => s.delete(id));
}

/** Which island was open last (to come back to it). */
const LAST = "driftlings.create.last";
export const lastIsland = (): string | null => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};
export const rememberIsland = (id: string) => {
  try {
    localStorage.setItem(LAST, id);
  } catch {
    /* private window */
  }
};

/** A fresh id for a new island: letters and digits, safe as a level id. */
export function newId(): string {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  let s = "isle-";
  for (let k = 0; k < 8; k++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

/** The skills a new island starts with in each world (its own signature skill among them). */
const START_SKILLS: Record<World, LevelSpec["skills"]> = {
  meadow: { guide: 2, builder: 1 },
  crystal: { guide: 2, prism: 1 },
  cloud: { guide: 2, floater: 2 },
  mushroom: { guide: 2, lantern: 1 },
  cove: { guide: 2, raft: 2 },
};

/**
 * A cozy start: the portal, a gently bending path and the lantern-tree home, with a meadow beside
 * it, in the chosen world. Everything else is the maker's.
 */
export function templateSpec(world: World, id = newId()): LevelSpec {
  const start = idWord("start"), home = idWord("home");
  return {
    format: 2,
    id,
    name: t(`world.${world}.myIsland`),
    world,
    meta: { about: "" },
    hint: "",
    driftlings: 10,
    quota: 7,
    release: 2,
    time: 300,
    par: 60,
    stars: [7000, 9000],
    skills: { ...START_SKILLS[world] },
    nodes: {
      [start]: { at: [12, 24], h: 0, entrance: true },
      [home]: { at: [38, 24], h: 0.5, exit: true },
    },
    edges: [{ from: start, to: home, via: [[19, 21.5], [29, 26.5]] }],
    lands: [{ at: [24, 33], r: 5, h: 0.4 }],
    decor: { auto: "full" },
  };
}
