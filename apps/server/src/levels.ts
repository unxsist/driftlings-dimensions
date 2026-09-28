import { eq } from "drizzle-orm";
import { dailyChallenge, getLevel } from "@lr/levels";
import { levelFromJSON, SIM_MODS, PERKS, MAX_PERKS, SKILLS, type Input, type Level, type LevelJSON, type SimMod } from "@lr/sim";
import { UGC_LIMITS } from "@lr/net/types";
import type { Db } from "./db/client";
import { userLevels } from "./db/schema";
import { bad, HttpError, isInt } from "./http";

// ─── Level resolution ───────────────────────────────────────────────────────

export type ResolvedLevel =
  | { kind: "campaign"; level: Level }
  | { kind: "daily"; level: Level; day: number }
  | { kind: "ugc"; level: Level; ugcId: number };

const DAILY_RE = /^daily-(\d{1,7})$/;
const UGC_RE = /^(?:ugc-)?(\d{1,9})$/;

export function parseUgcId(id: string): number | null {
  const m = UGC_RE.exec(id);
  return m ? Number(m[1]) : null;
}

/** Tiny LRU for decoded UGC levels (levelFromJSON allocates the voxel array). */
const ugcCache = new Map<number, Level>();
const UGC_CACHE_MAX = 200;

export async function resolveLevel(db: Db, levelId: string): Promise<ResolvedLevel | null> {
  const campaign = getLevel(levelId);
  if (campaign) return { kind: "campaign", level: campaign };
  const d = DAILY_RE.exec(levelId);
  if (d) {
    const day = Number(d[1]);
    return { kind: "daily", level: dailyChallenge(day).level, day };
  }
  if (levelId.startsWith("ugc-")) {
    const id = parseUgcId(levelId);
    if (id == null) return null;
    const hit = ugcCache.get(id);
    if (hit) {
      ugcCache.delete(id);
      ugcCache.set(id, hit);
      return { kind: "ugc", level: hit, ugcId: id };
    }
    const [row] = await db.select({ json: userLevels.levelJson }).from(userLevels).where(eq(userLevels.id, id)).limit(1);
    if (!row) return null;
    const level = { ...levelFromJSON(row.json), id: `ugc-${id}` };
    ugcCache.set(id, level);
    if (ugcCache.size > UGC_CACHE_MAX) ugcCache.delete(ugcCache.keys().next().value!);
    return { kind: "ugc", level, ugcId: id };
  }
  return null;
}

// ─── Replay guards ──────────────────────────────────────────────────────────

export const MAX_INPUT_BYTES = 32 * 1024;
export const MAX_INPUTS = 4000;
/** Absolute tick cap regardless of level (30 minutes at 60 Hz). */
export const MAX_TICKS = 60 * 60 * 30;

/** Validates decoded inputs against the level so garbage never reaches the sim. */
export function checkInputs(inputs: Input[], level: Level, ticks: number): void {
  if (inputs.length > MAX_INPUTS) throw new HttpError(413, "too_many_inputs", `At most ${MAX_INPUTS} inputs per replay`);
  for (const inp of inputs) {
    if (!Number.isFinite(inp.tick) || inp.tick < 0 || inp.tick > ticks) throw bad("Input tick outside the run", "invalid_inputs");
    if (inp.kind === "assign") {
      if (!inp.skill || !(SKILLS as readonly string[]).includes(inp.skill)) throw bad("Unknown skill in inputs", "invalid_inputs");
      if (!isInt(inp.lemming, 0, level.lemmings - 1)) throw bad("Lemming index out of range", "invalid_inputs");
    } else if (inp.kind === "snap") {
      if (!isInt(inp.snap, 0, 3)) throw bad("Invalid camera snap", "invalid_inputs");
    }
  }
}

export function checkTicks(ticks: unknown, level: Level): number {
  if (!isInt(ticks, 0, MAX_TICKS)) throw bad(`ticks must be an integer 0..${MAX_TICKS}`);
  if (ticks > level.timeLimit + 1) throw bad("ticks exceeds the level time limit");
  return ticks;
}

export function sanitizePerks(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 16) throw bad("perks must be an array of perk ids");
  const out: string[] = [];
  for (const p of v) {
    if (typeof p !== "string") throw bad("perks must be an array of perk ids");
    if (p in PERKS && !out.includes(p)) out.push(p);
  }
  return out.slice(0, MAX_PERKS);
}

export function sanitizeMods(v: unknown): SimMod[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 16) throw bad("mods must be an array of strings");
  const out: SimMod[] = [];
  for (const m of v) {
    if (typeof m !== "string") throw bad("mods must be an array of strings");
    if ((SIM_MODS as readonly string[]).includes(m) && !out.includes(m as SimMod)) out.push(m as SimMod);
  }
  return out;
}

// ─── UGC level validation ───────────────────────────────────────────────────

const MAX_MAT = 5; // Mat.METAL
const MAX_PHASE = 3;
const HAZARD_KINDS = ["water", "lava", "gravityPad", "phaseGate", "teleporter", "collectible", "golden"];
const TODS = ["dawn", "noon", "golden", "dusk", "night"];
const MAX_UGC_TIME = 60 * 60 * 15;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Validates an untrusted LevelJSON and returns a sanitized copy containing only known fields,
 * plus the decoded Level. Throws HttpError(400/413) on any problem.
 */
export function validateLevelJSON(raw: unknown, name: string): { json: LevelJSON; level: Level } {
  if (!isObj(raw)) throw bad("level must be an object", "invalid_level");
  const fail = (msg: string): never => {
    throw bad(`Invalid level: ${msg}`, "invalid_level");
  };

  const size = raw.size;
  if (!Array.isArray(size) || size.length !== 3) fail("size must be [x, y, z]");
  const [sx, sy, sz] = size as unknown[];
  if (!isInt(sx, 4, UGC_LIMITS.maxX) || !isInt(sy, 4, UGC_LIMITS.maxY) || !isInt(sz, 4, UGC_LIMITS.maxZ)) {
    throw new HttpError(413, "too_large", `Level dimensions must be at most ${UGC_LIMITS.maxX}x${UGC_LIMITS.maxY}x${UGC_LIMITS.maxZ} (min 4)`);
  }
  const X = sx as number, Y = sy as number, Z = sz as number;

  const pos = (v: unknown, what: string): [number, number, number] => {
    if (!Array.isArray(v) || v.length !== 3 || !isInt(v[0], 0, X - 1) || !isInt(v[1], 0, Y - 1) || !isInt(v[2], 0, Z - 1)) {
      return fail(`${what} position out of bounds`);
    }
    return [v[0], v[1], v[2]];
  };
  const dir = (v: unknown, what: string): number => (isInt(v, 0, 5) ? v : fail(`${what} direction invalid`));
  const arr = (v: unknown, what: string, min: number, max: number): unknown[] => {
    if (v === undefined && min === 0) return [];
    if (!Array.isArray(v) || v.length < min || v.length > max) return fail(`${what} must have ${min}-${max} entries`);
    return v;
  };

  const lemmings = raw.lemmings;
  if (!isInt(lemmings, 1, UGC_LIMITS.maxLemmings)) fail(`lemmings must be 1..${UGC_LIMITS.maxLemmings}`);
  const L = lemmings as number;
  if (!isInt(raw.saveQuota, 1, L)) fail("saveQuota must be 1..lemmings");
  if (!isInt(raw.releaseInterval, 5, 600)) fail("releaseInterval must be 5..600");
  if (!isInt(raw.timeLimit, 60, MAX_UGC_TIME)) fail(`timeLimit must be 60..${MAX_UGC_TIME}`);
  if (!isInt(raw.parTime, 1, MAX_UGC_TIME)) fail("parTime invalid");
  if (raw.seed !== undefined && !isInt(raw.seed, 0, 0xffffffff)) fail("seed invalid");

  if (!isObj(raw.skills)) fail("skills must be an object");
  const skills: Record<string, number> = {};
  for (const [k, n] of Object.entries(raw.skills as Obj)) {
    if (!(SKILLS as readonly string[]).includes(k)) fail(`unknown skill ${k}`);
    if (!isInt(n, 0, 99)) fail(`skill count for ${k} must be 0..99`);
    skills[k] = n as number;
  }

  const entrances = arr(raw.entrances, "entrances", 1, 8).map((e, i) => {
    if (!isObj(e)) return fail("entrance must be an object");
    return {
      pos: pos(e.pos, `entrance ${i}`),
      facing: dir(e.facing, `entrance ${i}`),
      ...(e.gravity !== undefined ? { gravity: dir(e.gravity, `entrance ${i} gravity`) } : {}),
      ...(e.phase !== undefined ? { phase: isInt(e.phase, 0, 1) ? e.phase : fail("entrance phase") } : {}),
    };
  });
  const exits = arr(raw.exits, "exits", 1, 8).map((e, i) => {
    if (!isObj(e)) return fail("exit must be an object");
    return {
      pos: pos(e.pos, `exit ${i}`),
      ...(e.phase !== undefined ? { phase: isInt(e.phase, 0, 1) ? e.phase : fail("exit phase") } : {}),
      ...(e.secret !== undefined ? { secret: e.secret === true } : {}),
    };
  });
  const links = arr(raw.links, "links", 0, 64).map((l, i) => {
    if (!isObj(l)) return fail("link must be an object");
    return { snap: isInt(l.snap, 0, 3) ? l.snap : fail(`link ${i} snap`), from: pos(l.from, `link ${i}`), dir: dir(l.dir, `link ${i}`), to: pos(l.to, `link ${i}`) };
  });
  const hazards = arr(raw.hazards, "hazards", 0, 256).map((h, i) => {
    if (!isObj(h)) return fail("hazard must be an object");
    if (typeof h.kind !== "string" || !HAZARD_KINDS.includes(h.kind)) fail(`hazard ${i} kind`);
    const out: Obj = { kind: h.kind, pos: pos(h.pos, `hazard ${i}`) };
    if (h.dir !== undefined) out.dir = dir(h.dir, `hazard ${i}`);
    if (h.pair !== undefined) out.pair = isInt(h.pair, 0, 255) ? h.pair : fail(`hazard ${i} pair`);
    if (h.receiver !== undefined) out.receiver = h.receiver === true;
    if (h.size !== undefined) {
      const s = h.size;
      if (!Array.isArray(s) || s.length !== 3 || !isInt(s[0], 1, X) || !isInt(s[1], 1, Y) || !isInt(s[2], 1, Z)) fail(`hazard ${i} size`);
      out.size = s;
    }
    if (h.rise !== undefined) out.rise = isInt(h.rise, 1, 100_000) ? h.rise : fail(`hazard ${i} rise`);
    if (h.riseMax !== undefined) out.riseMax = isInt(h.riseMax, 0, Y) ? h.riseMax : fail(`hazard ${i} riseMax`);
    return out;
  });
  const events = arr(raw.events, "events", 0, 64).map((ev, i) => {
    if (!isObj(ev)) return fail("event must be an object");
    const tick = isInt(ev.tick, 0, MAX_UGC_TIME) ? ev.tick : fail(`event ${i} tick`);
    const label = typeof ev.label === "string" ? { label: ev.label.slice(0, 60) } : {};
    switch (ev.kind) {
      case "rotate":
        return { tick, kind: "rotate", gravity: dir(ev.gravity, `event ${i}`), ...label };
      case "collapse":
        return { tick, kind: "collapse", phase: isInt(ev.phase, 0, 1) ? ev.phase : fail(`event ${i} phase`), ...label };
      case "bridge":
        return { tick, kind: "bridge", from: pos(ev.from, `event ${i}`), to: pos(ev.to, `event ${i}`), mat: isInt(ev.mat, 0, MAX_MAT) ? ev.mat : fail(`event ${i} mat`), ...label };
      default:
        return fail(`event ${i} kind`);
    }
  });

  if (typeof raw.mat !== "string" || raw.mat.length > 400_000) fail("mat must be an RLE string (max 400k chars)");
  if (raw.phase !== undefined && (typeof raw.phase !== "string" || raw.phase.length > 400_000)) fail("phase must be an RLE string");
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);

  const json: LevelJSON = {
    id: "ugc",
    name,
    ...(str(raw.hint, 200) ? { hint: str(raw.hint, 200) } : {}),
    size: [X, Y, Z],
    mat: raw.mat as string,
    ...(raw.phase !== undefined ? { phase: raw.phase as string } : {}),
    entrances: entrances as LevelJSON["entrances"],
    exits: exits as LevelJSON["exits"],
    lemmings: L,
    saveQuota: raw.saveQuota as number,
    releaseInterval: raw.releaseInterval as number,
    skills,
    timeLimit: raw.timeLimit as number,
    parTime: raw.parTime as number,
    ...(links.length ? { links: links as LevelJSON["links"] } : {}),
    ...(hazards.length ? { hazards: hazards as unknown as LevelJSON["hazards"] } : {}),
    ...(events.length ? { events: events as LevelJSON["events"] } : {}),
    ...(raw.seed !== undefined ? { seed: raw.seed as number } : {}),
    ...(str(raw.world, 32) ? { world: str(raw.world, 32) } : {}),
    ...(typeof raw.tod === "string" && TODS.includes(raw.tod) ? { tod: raw.tod as LevelJSON["tod"] } : {}),
  };

  let level: Level;
  try {
    // The RLE parser tolerates junk; reject explicitly bad voxel values below.
    if (!/^[0-9:,]*$/.test(json.mat) || (json.phase !== undefined && !/^[0-9:,]*$/.test(json.phase))) fail("mat/phase must be RLE (digits, ':' and ',')");
    level = levelFromJSON(json);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    return fail(e instanceof Error ? e.message : "could not decode voxels");
  }
  if (level.mat.some((v) => v > MAX_MAT)) fail("unknown material in mat");
  if (level.phase?.some((v) => v > MAX_PHASE)) fail("invalid phase value");
  return { json, level };
}
