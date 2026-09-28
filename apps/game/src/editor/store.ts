import { createMemo, createRoot, createSignal } from "solid-js";
import {
  Dir, LevelBuilder, Mat, PHASE_BOTH, SKILLS, decodeInputs, encodeInputs, levelFromJSON, levelToJSON,
  type Hazard, type Input, type Level, type LevelJSON, type Pos, type TimeOfDay,
} from "@lr/sim";
import { slab } from "@lr/levels";
import { UGC_LIMITS } from "@lr/net";

/**
 * Module-level editor store. It outlives the Editor component so a playtest
 * (which swaps the screen to "play") comes back to exactly the same level,
 * tool and camera.
 */

export type Tool = "place" | "erase" | "paint" | "box" | "eyedrop" | "phase" | "entity";
export type EntityKind =
  | "entrance" | "exit" | "secret" | "gem" | "golden" | "water" | "lava" | "gravityPad" | "phaseGate" | "teleporter" | "link";

/** A level whose `phase` array always exists (we strip it on export when unused). */
export type EditLevel = Level & { phase: Uint8Array };

export const MATERIALS: { id: number; name: string; key: string }[] = [
  { id: Mat.EARTH, name: "Earth", key: "1" },
  { id: Mat.STONE, name: "Stone", key: "2" },
  { id: Mat.BRICK, name: "Brick", key: "3" },
  { id: Mat.SAND, name: "Sand", key: "4" },
  { id: Mat.METAL, name: "Metal", key: "5" },
];

export const TICKS = 60;
const AUTOSAVE_KEY = "lr.editor.autosave";
const UNDO_MAX = 120;

// ─── Template ───────────────────────────────────────────────────────────────

export function templateLevel(): EditLevel {
  const b = new LevelBuilder(24, 14, 14);
  slab(b, 2, 21, 3, 10, 4, 4, 1);
  const l = b.build({
    id: "editor", name: "My Little Level", world: "meadow", tod: "golden",
    entrances: [{ pos: [5, 8, 6], facing: Dir.PX }], exits: [{ pos: [18, 5, 6] }],
    lemmings: 10, saveQuota: 8, releaseInterval: 60, skills: {}, timeLimit: 3 * 60 * TICKS, parTime: 40 * TICKS,
  });
  return withPhase(l);
}

function withPhase(l: Level): EditLevel {
  const n = l.size[0] * l.size[1] * l.size[2];
  return { ...l, phase: l.phase ? l.phase.slice() : new Uint8Array(n).fill(PHASE_BOTH) } as EditLevel;
}

// ─── Persistence helpers (every access guarded) ─────────────────────────────

export function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function lsSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
export function lsRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
export function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** Parse untrusted level JSON (drafts, imports) into an editable level, or throw. */
export function parseLevelJSON(raw: unknown): EditLevel {
  const j = raw as LevelJSON;
  if (!j || typeof j !== "object" || !Array.isArray(j.size) || j.size.length !== 3 || typeof j.mat !== "string") throw new Error("Not a level file");
  const [sx, sy, sz] = j.size;
  const okDim = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 4 && (v as number) <= max;
  if (!okDim(sx, UGC_LIMITS.maxX) || !okDim(sy, UGC_LIMITS.maxY) || !okDim(sz, UGC_LIMITS.maxZ)) throw new Error(`Level size must be 4 to ${UGC_LIMITS.maxX}x${UGC_LIMITS.maxY}x${UGC_LIMITS.maxZ}`);
  const lv = levelFromJSON(j);
  return withPhase({
    ...lv,
    id: "editor",
    name: typeof lv.name === "string" ? lv.name : "Imported level",
    entrances: Array.isArray(lv.entrances) ? lv.entrances : [],
    exits: Array.isArray(lv.exits) ? lv.exits : [],
    skills: lv.skills && typeof lv.skills === "object" ? lv.skills : {},
    lemmings: Number(lv.lemmings) || 10,
    saveQuota: Number(lv.saveQuota) || 1,
    releaseInterval: Number(lv.releaseInterval) || 60,
    timeLimit: Number(lv.timeLimit) || 3 * 60 * TICKS,
    parTime: Number(lv.parTime) || 60 * TICKS,
  });
}

interface PassRecord {
  hash: number;
  inputs: Input[];
  ticks: number;
  saved: number;
}

function loadAutosave(): { level: EditLevel; pass: PassRecord | null } | null {
  const s = lsGet(AUTOSAVE_KEY);
  if (!s) return null;
  try {
    const o = JSON.parse(s) as { level: LevelJSON; pass?: { hash: number; inputs: string; ticks: number; saved: number } | null };
    const level = parseLevelJSON(o.level);
    const pass = o.pass ? { hash: o.pass.hash, inputs: decodeInputs(unb64(o.pass.inputs)), ticks: o.pass.ticks, saved: o.pass.saved } : null;
    return { level, pass };
  } catch {
    return null;
  }
}

// ─── State ──────────────────────────────────────────────────────────────────

const boot = loadAutosave();
/** The level being edited. Its identity never changes (undo restores in place), so views can hold on to it. */
export const level: EditLevel = boot?.level ?? templateLevel();

/** Bumped on every content change. Drives the settings panel, validation and the publish gate. */
export const [rev, setRev] = createSignal(0);
/** Rebuild flags consumed by the 3D view each frame. */
export const dirty = { terrain: true, entities: true, style: true, size: true };

export const [tool, setTool] = createSignal<Tool>("place");
export const [material, setMaterial] = createSignal<number>(Mat.EARTH);
/** Phase mask applied by Place / Box fill / Phase brush: 3 both, 1 A only, 2 B only. */
export const [phaseBrush, setPhaseBrush] = createSignal<number>(PHASE_BOTH);
export const [boxHeight, setBoxHeight] = createSignal(1);
export const [boxCarve, setBoxCarve] = createSignal(false);
export const [entityKind, setEntityKind] = createSignal<EntityKind>("entrance");
export const [entFacing, setEntFacing] = createSignal<Dir>(Dir.PX);
export const [padDir, setPadDir] = createSignal<Dir>(Dir.PY);
export const [entranceLift, setEntranceLift] = createSignal(2);
export const [layer, setLayer] = createSignal(5);
export const [viewPhase, setViewPhase] = createSignal(0);
export const [hover, setHover] = createSignal<{ cell: Pos; what: string } | null>(null);
export const [camSnap, setCamSnap] = createSignal(0);
/** Two-click placements in progress (teleporter sender placed, link "from" chosen). */
export const [pending, setPending] = createSignal<{ kind: "teleporter"; pair: number; from: Pos } | { kind: "link"; from: Pos } | null>(null);
/** Link waiting for direction/snap confirmation. */
export const [linkDraft, setLinkDraft] = createSignal<{ from: Pos; to: Pos; dir: Dir; snap: number } | null>(null);
export const [lastPass, setLastPass] = createSignal<PassRecord | null>(boot?.pass ?? null);
export const [draftName, setDraftName] = createSignal<string | null>(null);

/** Saved camera pose so returning from a playtest keeps the view. */
export let savedCam: { target: [number, number, number]; distance: number; azimuth: number; elevation: number; snap: number } | null = null;
export function setSavedCam(c: typeof savedCam) {
  savedCam = c;
}

// ─── Content hash (publish gate) ────────────────────────────────────────────

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const { contentHash, validation, canPublish } = createRoot(() => {
  const contentHash = createMemo(() => {
    rev();
    return fnv(JSON.stringify(levelToJSON(exportLevel())));
  });
  const validation = createMemo(() => {
    rev();
    return validate(level);
  });
  const canPublish = createMemo(() => {
    const p = lastPass();
    return !!p && p.hash === contentHash() && validation().errors.length === 0;
  });
  return { contentHash, validation, canPublish };
});

// ─── Mutations & undo ───────────────────────────────────────────────────────

type Snap = EditLevel;
const undoStack: Snap[] = [];
const redoStack: Snap[] = [];
export const [undoLen, setUndoLen] = createSignal(0);
export const [redoLen, setRedoLen] = createSignal(0);

function snapshot(): Snap {
  return structuredClone(level) as Snap;
}

function restore(s: Snap) {
  const target = level as unknown as Record<string, unknown>;
  for (const k of Object.keys(target)) if (!(k in s)) delete target[k];
  Object.assign(level, structuredClone(s));
}

function syncLens() {
  setUndoLen(undoStack.length);
  setRedoLen(redoStack.length);
}

/** Record the current state so the next change can be undone. Call once per stroke. */
export function pushUndo() {
  undoStack.push(snapshot());
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  redoStack.length = 0;
  syncLens();
}

export function touch(what: Partial<typeof dirty> = { terrain: true }) {
  Object.assign(dirty, what);
  setRev((r) => r + 1);
  scheduleAutosave();
}

const ALL = { terrain: true, entities: true, style: true, size: true };

export function undo() {
  const s = undoStack.pop();
  if (!s) return false;
  redoStack.push(snapshot());
  restore(s);
  syncLens();
  cancelPending();
  touch(ALL);
  return true;
}

export function redo() {
  const s = redoStack.pop();
  if (!s) return false;
  undoStack.push(snapshot());
  restore(s);
  syncLens();
  cancelPending();
  touch(ALL);
  return true;
}

/** Replace the whole level (new / load draft / import). Undoable. */
export function replaceLevel(l: EditLevel, name: string | null = null) {
  pushUndo();
  restore(l);
  setDraftName(name);
  cancelPending();
  touch(ALL);
}

export function cancelPending() {
  setPending(null);
  setLinkDraft(null);
}

export function idx(x: number, y: number, z: number): number {
  return x + level.size[0] * (z + level.size[2] * y);
}

export function inBounds(x: number, y: number, z: number): boolean {
  const [sx, sy, sz] = level.size;
  return x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz;
}

export function getMat(x: number, y: number, z: number): number {
  return inBounds(x, y, z) ? level.mat[idx(x, y, z)]! : Mat.AIR;
}

/** Set one voxel without marking dirty (callers batch and then `touch`). Returns true if it changed. */
export function setVoxel(x: number, y: number, z: number, m: number, ph: number = PHASE_BOTH): boolean {
  if (!inBounds(x, y, z)) return false;
  const i = idx(x, y, z);
  const nph = m === Mat.AIR ? PHASE_BOTH : ph;
  if (level.mat[i] === m && level.phase[i] === nph) return false;
  level.mat[i] = m;
  level.phase[i] = nph;
  return true;
}

export function setVoxelPhase(x: number, y: number, z: number, ph: number): boolean {
  if (!inBounds(x, y, z)) return false;
  const i = idx(x, y, z);
  if (level.mat[i] === Mat.AIR || level.phase[i] === ph) return false;
  level.phase[i] = ph;
  return true;
}

export function setMeta(patch: Partial<Level>) {
  pushUndo();
  const styleChange = ("world" in patch && patch.world !== level.world) || ("tod" in patch && patch.tod !== level.tod);
  Object.assign(level, patch);
  touch(styleChange ? { style: true } : {});
}

export function setSkill(s: (typeof SKILLS)[number], n: number) {
  pushUndo();
  const skills = { ...level.skills };
  if (n <= 0) delete skills[s];
  else skills[s] = Math.min(99, n);
  level.skills = skills;
  touch({});
}

// ─── Entities ───────────────────────────────────────────────────────────────

const same = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export function hazardCovers(h: Hazard, p: readonly number[]): boolean {
  const s = h.size ?? [1, 1, 1];
  return p[0]! >= h.pos[0] && p[1]! >= h.pos[1] && p[2]! >= h.pos[2] && p[0]! < h.pos[0] + s[0] && p[1]! < h.pos[1] + s[1] && p[2]! < h.pos[2] + s[2];
}

/** Every cell that holds an entity, for the erase raycast and the hover label. */
export function entityAt(p: readonly number[]): string | null {
  if (level.entrances.some((e) => same(e.pos, p))) return "entrance";
  const ex = level.exits.find((e) => same(e.pos, p));
  if (ex) return ex.secret ? "secret exit" : "exit";
  const h = (level.hazards ?? []).find((h) => hazardCovers(h, p));
  if (h) return h.kind === "collectible" ? "gem" : h.kind === "golden" ? "golden statue" : h.kind === "gravityPad" ? "gravity pad" : h.kind === "phaseGate" ? "phase gate" : h.receiver ? "teleporter (receiver)" : h.kind;
  if ((level.links ?? []).some((l) => same(l.from, p) || same(l.to, p))) return "perspective link";
  return null;
}

/** Remove whatever entity occupies `p`. Returns true if something was removed. */
export function removeEntityAt(p: readonly number[]): boolean {
  const ne = level.entrances.filter((e) => !same(e.pos, p));
  const nx = level.exits.filter((e) => !same(e.pos, p));
  let removedPair: number | undefined;
  const nh = (level.hazards ?? []).filter((h) => {
    const hit = hazardCovers(h, p);
    if (hit && h.kind === "teleporter") removedPair = h.pair;
    return !hit;
  });
  // A teleporter without its partner is useless: remove the whole pair.
  const nh2 = removedPair === undefined ? nh : nh.filter((h) => !(h.kind === "teleporter" && h.pair === removedPair));
  const nl = (level.links ?? []).filter((l) => !same(l.from, p) && !same(l.to, p));
  const changed = ne.length !== level.entrances.length || nx.length !== level.exits.length || nh2.length !== (level.hazards ?? []).length || nl.length !== (level.links ?? []).length;
  if (!changed) return false;
  level.entrances = ne;
  level.exits = nx;
  level.hazards = nh2;
  level.links = nl;
  return true;
}

export function nextPair(): number {
  let m = -1;
  for (const h of level.hazards ?? []) if (h.kind === "teleporter" && h.pair !== undefined) m = Math.max(m, h.pair);
  return m + 1;
}

export function addHazard(h: Hazard) {
  level.hazards = [...(level.hazards ?? []), h];
}

// ─── Size ───────────────────────────────────────────────────────────────────

function remap(nx: number, ny: number, nz: number, ox: number, oy: number, oz: number) {
  const [sx, sy, sz] = level.size;
  const mat = new Uint8Array(nx * ny * nz);
  const phase = new Uint8Array(nx * ny * nz).fill(PHASE_BOTH);
  for (let y = 0; y < sy; y++)
    for (let z = 0; z < sz; z++)
      for (let x = 0; x < sx; x++) {
        const X = x + ox, Y = y + oy, Z = z + oz;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const i = x + sx * (z + sz * y);
        const j = X + nx * (Z + nz * Y);
        mat[j] = level.mat[i]!;
        phase[j] = level.phase[i]!;
      }
  const ok = (p: readonly number[]) => p[0]! >= 0 && p[1]! >= 0 && p[2]! >= 0 && p[0]! < nx && p[1]! < ny && p[2]! < nz;
  const mv = (p: Pos): Pos => [p[0] + ox, p[1] + oy, p[2] + oz];
  level.entrances = level.entrances.map((e) => ({ ...e, pos: mv(e.pos) })).filter((e) => ok(e.pos));
  level.exits = level.exits.map((e) => ({ ...e, pos: mv(e.pos) })).filter((e) => ok(e.pos));
  level.hazards = (level.hazards ?? []).map((h) => ({ ...h, pos: mv(h.pos) })).filter((h) => ok(h.pos));
  level.links = (level.links ?? []).map((l) => ({ ...l, from: mv(l.from), to: mv(l.to) })).filter((l) => ok(l.from) && ok(l.to));
  level.events = (level.events ?? []).filter((e) => e.kind !== "bridge");
  level.size = [nx, ny, nz];
  level.mat = mat;
  level.phase = phase;
}

export function resizeLevel(nx: number, ny: number, nz: number) {
  nx = Math.max(4, Math.min(UGC_LIMITS.maxX, Math.round(nx)));
  ny = Math.max(4, Math.min(UGC_LIMITS.maxY, Math.round(ny)));
  nz = Math.max(4, Math.min(UGC_LIMITS.maxZ, Math.round(nz)));
  pushUndo();
  remap(nx, ny, nz, 0, 0, 0);
  if (layer() >= ny) setLayer(ny - 1);
  touch(ALL);
}

export function shiftLevel(dx: number, dy: number, dz: number) {
  pushUndo();
  const [sx, sy, sz] = level.size;
  remap(sx, sy, sz, dx, dy, dz);
  touch(ALL);
}

// ─── Export & validation ────────────────────────────────────────────────────

/** The level exactly as it will be playtested and published. */
export function exportLevel(): Level {
  const l = level;
  const usesPhase = l.phase.some((v) => v !== PHASE_BOTH);
  const skills: Level["skills"] = {};
  for (const s of SKILLS) if ((l.skills[s] ?? 0) > 0) skills[s] = l.skills[s];
  const out: Level = {
    id: "editor",
    name: l.name.trim() || "Untitled",
    size: [...l.size] as Pos,
    mat: l.mat.slice(),
    entrances: l.entrances.map((e) => ({ ...e })),
    exits: l.exits.map((e) => ({ ...e })),
    lemmings: l.lemmings,
    saveQuota: l.saveQuota,
    releaseInterval: l.releaseInterval,
    skills,
    timeLimit: l.timeLimit,
    parTime: l.parTime,
    ...(usesPhase ? { phase: l.phase.slice() } : {}),
    ...(l.hint?.trim() ? { hint: l.hint.trim() } : {}),
    ...(l.links?.length ? { links: l.links.map((x) => ({ ...x })) } : {}),
    ...(l.hazards?.length ? { hazards: l.hazards.map((x) => ({ ...x })) } : {}),
    ...(l.events?.length ? { events: l.events.map((x) => ({ ...x })) } : {}),
    ...(l.seed !== undefined ? { seed: l.seed } : {}),
    ...(l.world ? { world: l.world } : {}),
    ...(l.tod ? { tod: l.tod as TimeOfDay } : {}),
  };
  return out;
}

export interface Validation {
  errors: string[];
  warnings: string[];
}

export function validate(l: Level): Validation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const [sx, sy, sz] = l.size;
  const solid = (p: readonly number[]) => {
    const [x, y, z] = p as [number, number, number];
    return x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz && l.mat[x + sx * (z + sz * y)] !== Mat.AIR;
  };
  if (!l.entrances.length) errors.push("Add at least one entrance (a trapdoor for the lemmings).");
  if (!l.exits.some((e) => !e.secret)) errors.push("Add at least one exit (a cottage for them to reach).");
  if (l.entrances.length > 8) errors.push("At most 8 entrances.");
  if (l.exits.length > 8) errors.push("At most 8 exits.");
  if (!(l.lemmings >= 1 && l.lemmings <= UGC_LIMITS.maxLemmings)) errors.push(`Lemmings must be 1 to ${UGC_LIMITS.maxLemmings}.`);
  if (!(l.saveQuota >= 1)) errors.push("The save quota must be at least 1.");
  if (l.saveQuota > l.lemmings) errors.push("The save quota can't be more than the number of lemmings.");
  if (l.releaseInterval < 5 || l.releaseInterval > 600) errors.push("Release interval must be between 0.1 and 10 seconds.");
  if (l.timeLimit < 60 || l.timeLimit > 15 * 60 * TICKS) errors.push("Time limit must be between 1 second and 15 minutes.");
  if (l.parTime < 1) errors.push("Par time must be positive.");
  if (l.parTime > l.timeLimit) warnings.push("Par time is longer than the time limit.");
  const name = l.name.trim();
  if (name.length < UGC_LIMITS.nameMin || name.length > UGC_LIMITS.nameMax) errors.push(`Name must be ${UGC_LIMITS.nameMin} to ${UGC_LIMITS.nameMax} characters.`);
  for (const h of l.hazards ?? []) {
    if (h.kind !== "teleporter" || h.receiver) continue;
    if (!(l.hazards ?? []).some((o) => o.kind === "teleporter" && o.receiver && o.pair === h.pair)) errors.push("A teleporter sender has no receiver.");
  }
  l.entrances.forEach((e, i) => {
    if (solid(e.pos)) warnings.push(`Entrance ${i + 1} is buried inside a block.`);
  });
  l.exits.forEach((e, i) => {
    if (solid(e.pos)) warnings.push(`Exit ${i + 1} is buried inside a block.`);
    else if (!solid([e.pos[0], e.pos[1] - 1, e.pos[2]])) warnings.push(`Exit ${i + 1} is floating: nothing to stand on.`);
  });
  return { errors, warnings };
}

// ─── Autosave ───────────────────────────────────────────────────────────────

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveNow, 700);
}

export function saveNow() {
  const p = lastPass();
  const pass = p ? { hash: p.hash, inputs: b64(encodeInputs(p.inputs)), ticks: p.ticks, saved: p.saved } : null;
  try {
    lsSet(AUTOSAVE_KEY, JSON.stringify({ level: levelToJSON(exportLevel()), pass }));
  } catch {
    /* quota or serialization trouble: autosave is best-effort */
  }
}

export function recordPass(inputs: Input[], ticks: number, saved: number, hash: number) {
  setLastPass({ hash, inputs, ticks, saved });
  saveNow();
}
