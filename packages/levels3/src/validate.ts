import { EDGE_KINDS, SKILLS, TPS, type EdgeKind } from "@driftlings/pathsim";
import type { EdgeSpec, LevelSpec, World } from "./spec";
import { crossable, dryNeeded, sandbarLength, tideCycle } from "./tide";

/**
 * Checking a written level before it compiles: for the editor's checklist, for the community
 * server before a level is published, and inside `compile()`. Every problem has a short,
 * friendly text a player can act on, and (where there is one) the thing to jump to.
 *
 * Each problem also says which message it is (`msg`, a key of `PROBLEM_TEXT`) and what fills it
 * (`params`), so the game can say it in the player's language; `text` is the English, for the
 * server and anyone else.
 *
 * `validate()` never throws, whatever it is given: anything that isn't the right shape is
 * itself a problem.
 */
export interface Problem {
  /** Stable, for code: "exit-many", "unreachable", "cap", … */
  code: string;
  /** Errors stop a level compiling (or being published); warnings and notes don't. */
  level: "error" | "warn" | "info";
  /** Which message this is: a key of `PROBLEM_TEXT`. */
  msg: ProblemMsg;
  /** What fills the message's `{placeholders}` (`what`: a `subject.*` key; `kind`: an edge kind). */
  params?: Record<string, string | number>;
  /** The message in English. */
  text: string;
  target?: { node?: string; edge?: number; prop?: number; beacon?: string };
}

/**
 * Every problem's words in English, by message. `{what}` is a `subject.*` (what a position or
 * height problem is about) and `{kindA}` a `kindA.*` (a kind of path with its article), both
 * filled from the problem's params; anything else in braces is a param itself.
 */
export const PROBLEM_TEXT = {
  notLevel: "This isn't a level.",
  format: "This level is in a format this game doesn't know.",
  id: "The level's id must be letters, numbers, - or _.",
  nameEmpty: "Give the level a name.",
  nameLong: "Keep the name to {max} letters or fewer.",
  hintLong: "Keep the hint to {max} letters or fewer.",
  world: "Pick a world: Meadow, Crystal Caverns, Cloud Sea, Mushroom Forest or Coral Cove.",
  metaShape: "The author line isn't readable.",
  authorLong: "Keep the author's name to {max} letters or fewer.",
  aboutLong: "Keep the description to {max} letters or fewer.",
  driftlings: "A level has 1 to {max} Driftlings.",
  quota: "The number to save must be at least 1, and no more than the Driftlings there are.",
  perfect: "The perfect count must lie between the number to save and the Driftlings there are.",
  release: "Driftlings arrive between every {min} and {max} seconds.",
  time: "The time limit must be up to {max} minutes.",
  par: "Par time must be at least {min} seconds.",
  stars: "Set two scores: one for two stars and one for three.",
  starsOrder: "Three stars should need a higher score than two.",
  skillsShape: "The skills list isn't readable.",
  skill: "“{name}” isn't a skill.",
  skillCount: "Give 0 to {max} of each skill ({name}).",
  noPoints: "The level has no points.",
  capPoints: "Too many points: {n} (at most {max}).",
  noPosition: "{what} has no proper position.",
  coord: "{what} is too far out: keep within {max} of the middle.",
  heightLow: "{what} is too low: heights run from {min} to {max}.",
  heightHigh: "{what} is too high: heights run from {min} to {max}.",
  badNamePoint: "The point “{name}” needs a simple name: up to 24 letters, numbers, - or _.",
  badNameBeacon: "The beacon “{name}” needs a simple name: up to 24 letters, numbers, - or _.",
  badNamePath: "The path “{name}” needs a simple name: up to 24 letters, numbers, - or _.",
  pointShape: "The point “{name}” isn't readable.",
  pointNoHeight: "The point “{name}” has no height.",
  entranceNone: "There's no way in yet: make one point the entrance.",
  entranceMany: "There are {n} entrances: a level has exactly one.",
  exitNone: "There's no home yet: make one point the exit.",
  exitMany: "There are {n} homes: a level has exactly one.",
  beaconsShape: "The light beacons aren't readable.",
  capBeacons: "Too many beacons: {n} (at most {max}).",
  beaconClash: "A beacon and a point are both called “{name}”: rename one.",
  noPaths: "The level has no paths.",
  capPaths: "Too many paths: {n} (at most {max}).",
  pathShape: "Path {n} isn't readable.",
  edgeKind: "Path {n} is a “{name}”, which isn't a kind of path.",
  worldKind: "{kindA} doesn't belong in this world: Driftlings may not expect it here.",
  pathOddName: "Path {n} has an odd name.",
  edgeNameTwice: "Two paths are called “{name}”: rename one.",
  edgeFrom: "Path {n} starts at “{name}”, but there's no point called that.",
  edgeTo: "Path {n} leads to “{name}”, but there's no point called that.",
  selfLoop: "Path {n} starts and ends at “{name}”: it must lead somewhere.",
  via: "Path {n} bends too often (at most {max} bends).",
  bendShape: "A bend on path {n} isn't readable.",
  pathWidth: "Path {n} has an odd width.",
  pathMargin: "Path {n} has an odd margin.",
  crossings: "A crumbling path holds 1 to 99 crossings.",
  gatePad: "The gate on path {n} needs a switch to hold it open.",
  gatePadWrong: "The gate on path {n} names “{name}” as its switch, but that isn't a switch stone.",
  doorPower: "A crystal door needs a light point to power it.",
  powerKind: "Only doors, lifts and runes take power from the light.",
  power: "Path {n} is powered by “{name}”, but that isn't a light point (a beacon, or a point on a light lane).",
  powerStone: "A lift with power doesn't need a float stone too.",
  tideKind: "Only a tide crossing has a tide: this path ignores it.",
  tideShape: "A tide needs a period and a dry time, in seconds.",
  tidePeriod: "A tide comes and goes every 2 to 120 seconds.",
  tideDry: "The sandbar must be dry for part of the tide, and under water for the rest.",
  tidePhase: "A tide's phase runs from 0 up to its period.",
  tideLong: "This sandbar is too long to cross while the tide is out: the slowest Driftling needs {need} s, but it's dry for only {dry} s. Give it a longer low tide, or make it shorter.",
  updraftDown: "An updraft only carries Driftlings up: make its far end higher.",
  entranceAlone: "No path leads from the entrance.",
  entrancePath: "The way in must start on a plain path: Driftlings can't paddle, climb or ride straight out of the portal.",
  unreachable: "“{name}” can't be reached from the entrance: join it to a path.",
  lightShape: "The light isn't readable: it needs sources and lanes.",
  capSources: "Too many light sources (at most {max}).",
  capLanes: "Too many light lanes (at most {max}).",
  lightSource: "The light source “{name}” isn't a beacon or a point.",
  lightDark: "Nothing shines yet: make a beacon or point a light source.",
  laneShape: "A light lane joins exactly two light points.",
  laneRef: "A light lane runs to “{name}”, which isn't a beacon or a point.",
  laneSelf: "A light lane runs from “{name}” to itself.",
  laneTwice: "Two light lanes join “{a}” and “{b}”.",
  laneZero: "“{a}” and “{b}” stand in the same place: light can't run between them.",
  facet: "The prism spot “{name}” must be on a path (not the entrance, a home or open sky).",
  facetDark: "No light lane reaches the prism spot “{name}”: a prism there won't do anything.",
  defaultsShape: "The junction defaults aren't readable.",
  defaultPoint: "A junction default names “{name}”, which isn't a point.",
  defaultPath: "The default way at “{node}” names “{name}”, which isn't a path there.",
  treasuresShape: "The treasures aren't readable.",
  capTreasures: "Too many treasures: {n} (at most {max}).",
  treasureRef: "A treasure lies on “{name}”, which isn't a path.",
  treasureAt: "A treasure's place along its path runs from 0 to 1.",
  capMeadows: "Too many meadows (at most {max}).",
  meadowSize: "A meadow has no proper size.",
  capBrooks: "Too many brooks (at most {max}).",
  brookPoints: "A brook runs through 2 to {max} points.",
  propsShape: "The props aren't readable.",
  capProps: "Too many props: {n} (at most {max}).",
  propWhich: "A prop doesn't say which piece it is.",
  propTurn: "A prop has an odd turn.",
  propSize: "A prop's size runs from 0.1 to 10.",
  weatherShape: "The weather isn't readable.",
  weatherKey: "“{name}” isn't part of the weather.",
  weatherRange: "The weather's {name} runs from 0 to {max}.",
  decorShape: "The scenery settings aren't readable.",
  decorAuto: "Automatic scenery is full, light or none.",
  decorTrees: "Ask for 0 to 200 trees.",
  decorMushrooms: "Ask for 0 to 200 mushrooms.",
  decorTod: "Time of day runs from 0 to 1.",
  view: "The opening view needs a yaw and a zoom from 0 to 1 (and an optional pitch, up to 0.6 either way, and focus).",
  demoShape: "The demo settings aren't readable.",
  demoCaption: "Give the demo a caption of up to {max} letters.",
  demoCam: "The demo's camera needs a yaw, a pitch and a zoom from 0 to 1 (and an optional focus).",
  demoLoop: "Say whether the demo loops.",
  demoPoster: "The demo's poster frame is a tick: a whole number from 0.",
  compile: "This can't be played yet: {error}",
  "subject.point": "The point “{name}”",
  "subject.beacon": "The beacon “{name}”",
  "subject.bend": "A bend on path {n}",
  "subject.meadow": "A meadow",
  "subject.brook": "A brook",
  "subject.prop": "A prop",
  "subject.focus": "The opening view's focus",
  "kindA.walk": "A path",
  "kindA.bridge": "A bridge gap",
  "kindA.tunnel": "A tunnel wall",
  "kindA.dig": "A dig floor",
  "kindA.blast": "A crumbly wall",
  "kindA.drop": "A drop",
  "kindA.climb": "A climbing wall",
  "kindA.lift": "A lift",
  "kindA.spirit": "A spirit bridge",
  "kindA.bounce": "A bounce mushroom",
  "kindA.cart": "A mine cart",
  "kindA.gust": "A gust",
  "kindA.crumble": "A crumbling path",
  "kindA.gate": "A gate",
  "kindA.door": "A crystal door",
  "kindA.rune": "A rune",
  "kindA.updraft": "An updraft",
  "kindA.tide": "A tide crossing",
  "kindA.lagoon": "A lagoon",
} as const;
/** A problem's message (and the subjects and kinds its words are made from). */
export type ProblemKey = keyof typeof PROBLEM_TEXT;
export type ProblemMsg = Exclude<ProblemKey, `subject.${string}` | `kindA.${string}`>;

/**
 * A problem's words from a table of them (`PROBLEM_TEXT`, or another language's): its message
 * with `{what}` and `{kindA}` made from their own entries, and the rest from `params`.
 */
export function problemWords(words: Record<string, string>, msg: string, params: Record<string, string | number> = {}): string {
  const fill = (text: string, p: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, k: string) => (p[k] !== undefined ? String(p[k]) : all));
  const own = { ...params };
  if (typeof params.what === "string") own.what = fill(words[`subject.${params.what}`] ?? String(params.what), params);
  if (typeof params.kind === "string") own.kindA = words[`kindA.${params.kind}`] ?? String(params.kind);
  return fill(words[msg] ?? msg, own);
}

/** Size limits for any level (community levels especially). */
export const CAPS = {
  nodes: 150, edges: 250, props: 400, collectibles: 40, beacons: 40, lanes: 120, sources: 16,
  via: 32, lands: 60, brooks: 24, brookPoints: 64, driftlings: 100, skill: 99,
  /** Coordinates stay within ±coord; heights within h. */
  coord: 200, h: [-20, 40] as const,
  release: [0.3, 10] as const, time: 1800, par: 5,
  id: 48, name: 48, hint: 240, author: 40, about: 600,
} as const;

/** Which link kinds belong in each world (others still work, with a warning). */
export const WORLD_KINDS: Record<World, readonly EdgeKind[]> = {
  meadow: ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate"],
  crystal: ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "cart", "door", "rune"],
  cloud: ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "gust", "updraft"],
  mushroom: ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "spirit", "bounce"],
  cove: ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "tide", "lagoon"],
};

const WORLDS = Object.keys(WORLD_KINDS) as World[];
const NAME = /^[A-Za-z0-9_-]{1,24}$/;
const RESERVED = new Set(["__proto__", "constructor", "prototype"]);
const PART = /^[A-Za-z0-9_.-]{1,48}$/;
/** Kinds a light point can power. */
const POWERED: readonly EdgeKind[] = ["door", "lift", "rune"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const isXZ = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
/** Ticks as seconds for a problem's text (to a tenth, rounded up). */
const secs = (ticks: number) => String(Math.ceil((ticks * 10) / TPS) / 10);

/** Everything wrong (or worth knowing) about a level, errors first. */
export function validate(spec: LevelSpec): Problem[] {
  const out: Problem[] = [];
  type Params = Record<string, string | number>;
  const say = (level: Problem["level"], code: string, msg: ProblemMsg, params?: Params, target?: Problem["target"]) =>
    out.push({ code, level, msg, ...(params ? { params } : {}), text: problemWords(PROBLEM_TEXT, msg, params), ...(target ? { target } : {}) });
  const err = (code: string, msg: ProblemMsg, params?: Params, target?: Problem["target"]) => say("error", code, msg, params, target);
  const warn = (code: string, msg: ProblemMsg, params?: Params, target?: Problem["target"]) => say("warn", code, msg, params, target);
  const s = spec as unknown as Record<string, unknown>;
  if (!isObj(s)) {
    err("shape", "notLevel");
    return out;
  }

  // ─── The level itself ──────────────────────────────────────────────────────
  if (s.format !== undefined && s.format !== 2) err("format", "format");
  if (typeof s.id !== "string" || !new RegExp(`^[A-Za-z0-9_-]{1,${CAPS.id}}$`).test(s.id)) err("id", "id");
  if (typeof s.name !== "string" || !s.name.trim()) err("name", "nameEmpty");
  else if (s.name.length > CAPS.name) err("name", "nameLong", { max: CAPS.name });
  if (s.hint !== undefined && (typeof s.hint !== "string" || s.hint.length > CAPS.hint)) err("hint", "hintLong", { max: CAPS.hint });
  if (!WORLDS.includes(s.world as World)) err("world", "world");
  const world = WORLDS.includes(s.world as World) ? (s.world as World) : null;
  if (s.meta !== undefined) {
    const m = s.meta;
    if (!isObj(m)) err("meta", "metaShape");
    else {
      if (m.author !== undefined && (typeof m.author !== "string" || m.author.length > CAPS.author)) err("meta", "authorLong", { max: CAPS.author });
      if (m.about !== undefined && (typeof m.about !== "string" || m.about.length > CAPS.about)) err("meta", "aboutLong", { max: CAPS.about });
    }
  }

  // ─── Rules: driftlings, quota, timings, stars ──────────────────────────────
  const n = s.driftlings;
  if (!isInt(n) || n < 1 || n > CAPS.driftlings) err("driftlings", "driftlings", { max: CAPS.driftlings });
  const quota = s.quota;
  if (!isInt(quota) || quota < 1 || (isInt(n) && quota > n)) err("quota", "quota");
  if (s.perfect !== undefined && (!isInt(s.perfect) || (isInt(quota) && s.perfect < quota) || (isInt(n) && s.perfect > n))) err("perfect", "perfect");
  if (!isNum(s.release) || s.release < CAPS.release[0] || s.release > CAPS.release[1]) err("release", "release", { min: CAPS.release[0], max: CAPS.release[1] });
  if (!isNum(s.time) || s.time <= 0 || s.time > CAPS.time) err("time", "time", { max: CAPS.time / 60 });
  if (!isNum(s.par) || s.par < CAPS.par) err("par", "par", { min: CAPS.par });
  const stars = s.stars;
  if (!Array.isArray(stars) || stars.length !== 2 || !isNum(stars[0]) || !isNum(stars[1]) || stars[0] < 0) err("stars", "stars");
  else if (stars[1] < stars[0]) warn("stars", "starsOrder");
  if (!isObj(s.skills)) err("skills", "skillsShape");
  else for (const [k, v] of Object.entries(s.skills)) {
    if (!(SKILLS as readonly string[]).includes(k)) err("skill", "skill", { name: k });
    else if (!isInt(v) || v < 0 || v > CAPS.skill) err("skill-count", "skillCount", { max: CAPS.skill, name: k });
  }

  // ─── Points (nodes) and beacons ────────────────────────────────────────────
  const nodes = isObj(s.nodes) ? s.nodes : {};
  if (!isObj(s.nodes)) err("shape", "noPoints");
  const nodeNames = Object.keys(nodes);
  if (nodeNames.length > CAPS.nodes) err("cap", "capPoints", { n: nodeNames.length, max: CAPS.nodes });
  /** `what`: who it's about (a `subject.*` of PROBLEM_TEXT, with its own params: a name, a path's number). */
  const where = (at: unknown, h: unknown, target: Problem["target"], what: Params) => {
    if (!isXZ(at) || (h !== undefined && !isNum(h))) return err("shape", "noPosition", what, target);
    if (Math.abs(at[0]) > CAPS.coord || Math.abs(at[1]) > CAPS.coord) err("coord", "coord", { ...what, max: CAPS.coord }, target);
    if (isNum(h) && (h < CAPS.h[0] || h > CAPS.h[1])) err("height", h < 0 ? "heightLow" : "heightHigh", { ...what, min: CAPS.h[0], max: CAPS.h[1] }, target);
  };
  const goodName = (name: string, target: Problem["target"], msg: "badNamePoint" | "badNameBeacon" | "badNamePath") => {
    if (!NAME.test(name) || RESERVED.has(name)) err("name", msg, { name: name.slice(0, 30) }, target);
  };
  const entrances: string[] = [], exits: string[] = [];
  for (const name of nodeNames) {
    const nd = nodes[name];
    goodName(name, { node: name }, "badNamePoint");
    if (!isObj(nd)) {
      err("shape", "pointShape", { name }, { node: name });
      continue;
    }
    where(nd.at, nd.h, { node: name }, { what: "point", name });
    if (!isNum(nd.h)) err("shape", "pointNoHeight", { name }, { node: name });
    if (nd.entrance) entrances.push(name);
    if (nd.exit) exits.push(name);
  }
  if (entrances.length === 0) err("entrance-none", "entranceNone");
  if (entrances.length > 1) err("entrance-many", "entranceMany", { n: entrances.length }, { node: entrances[1] });
  if (exits.length === 0) err("exit-none", "exitNone");
  if (exits.length > 1) err("exit-many", "exitMany", { n: exits.length }, { node: exits[1] });

  const beacons = isObj(s.beacons) ? s.beacons : {};
  if (s.beacons !== undefined && !isObj(s.beacons)) err("shape", "beaconsShape");
  const beaconNames = Object.keys(beacons);
  if (beaconNames.length > CAPS.beacons) err("cap", "capBeacons", { n: beaconNames.length, max: CAPS.beacons });
  for (const name of beaconNames) {
    const b = beacons[name];
    goodName(name, { beacon: name }, "badNameBeacon");
    if (Object.prototype.hasOwnProperty.call(nodes, name)) err("beacon-clash", "beaconClash", { name }, { beacon: name });
    if (!isObj(b) || !isNum(b.h)) err("shape", "noPosition", { what: "beacon", name }, { beacon: name });
    else where(b.at, b.h, { beacon: name }, { what: "beacon", name });
  }
  const isNode = (x: unknown): x is string => typeof x === "string" && Object.prototype.hasOwnProperty.call(nodes, x) && isObj(nodes[x]);
  const isBeacon = (x: unknown): x is string => typeof x === "string" && Object.prototype.hasOwnProperty.call(beacons, x) && isObj(beacons[x]);
  /** The light points: every beacon, and every point named by the light's sources or lanes. */
  const lightNames = new Set(beaconNames);
  if (isObj(s.light)) {
    const L = s.light;
    if (Array.isArray(L.sources)) for (const x of L.sources) if (isNode(x)) lightNames.add(x);
    if (Array.isArray(L.lanes)) for (const l of L.lanes) if (Array.isArray(l)) for (const x of l) if (isNode(x)) lightNames.add(x);
  }

  // ─── Paths (edges) ─────────────────────────────────────────────────────────
  const edges = Array.isArray(s.edges) ? (s.edges as unknown[]) : [];
  if (!Array.isArray(s.edges)) err("shape", "noPaths");
  if (edges.length > CAPS.edges) err("cap", "capPaths", { n: edges.length, max: CAPS.edges });
  const adj = new Map<string, string[]>(nodeNames.map((k) => [k, []]));
  const edgeNames = new Set<string>();
  const facetPathNodes = new Set<string>();
  edges.forEach((e, k) => {
    const t = { edge: k }, n = k + 1;
    if (!isObj(e)) return err("shape", "pathShape", { n }, t);
    const kind = (e.kind ?? "walk") as EdgeKind;
    if (!EDGE_KINDS.includes(kind)) err("edge-kind", "edgeKind", { n, name: String(e.kind) }, t);
    else if (world && !WORLD_KINDS[world].includes(kind)) warn("world-kind", "worldKind", { kind }, t);
    if (e.name !== undefined) {
      if (typeof e.name !== "string") err("name", "pathOddName", { n }, t);
      else {
        goodName(e.name, t, "badNamePath");
        if (edgeNames.has(e.name)) err("edge-name-twice", "edgeNameTwice", { name: e.name }, t);
        edgeNames.add(e.name);
      }
    }
    const ok = isNode(e.from) && isNode(e.to);
    if (!isNode(e.from)) err("edge-node", "edgeFrom", { n, name: String(e.from) }, t);
    if (!isNode(e.to)) err("edge-node", "edgeTo", { n, name: String(e.to) }, t);
    if (ok && e.from === e.to) err("self-loop", "selfLoop", { n, name: e.from as string }, t);
    if (ok && e.from !== e.to) {
      adj.get(e.from as string)!.push(e.to as string);
      adj.get(e.to as string)!.push(e.from as string);
      facetPathNodes.add(e.from as string).add(e.to as string);
    }
    if (e.via !== undefined) {
      if (!Array.isArray(e.via) || e.via.length > CAPS.via) err("via", "via", { n, max: CAPS.via }, t);
      else for (const v of e.via as unknown[]) {
        if (!Array.isArray(v) || (v.length !== 2 && v.length !== 3) || !v.every(isNum)) {
          err("shape", "bendShape", { n }, t);
          break;
        }
        where([v[0], v[1]], v[2], t, { what: "bend", n });
      }
    }
    if (e.width !== undefined && (!isNum(e.width) || e.width <= 0 || e.width > 20)) err("shape", "pathWidth", { n }, t);
    if (e.margin !== undefined && (!isNum(e.margin) || e.margin <= 0 || e.margin > 20)) err("shape", "pathMargin", { n }, t);
    if (kind === "crumble" && e.crossings !== undefined && (!isInt(e.crossings) || e.crossings < 1 || e.crossings > 99)) err("crossings", "crossings", undefined, t);
    if (kind === "gate") {
      if (e.pad === undefined) err("gate-pad", "gatePad", { n }, t);
      else if (!isNode(e.pad) || !(nodes[e.pad] as Record<string, unknown>).switch) err("gate-pad", "gatePadWrong", { n, name: String(e.pad) }, t);
    }
    if (kind === "door" && e.power === undefined) err("door-power", "doorPower", undefined, t);
    if (e.power !== undefined) {
      if (!POWERED.includes(kind)) warn("power-kind", "powerKind", undefined, t);
      if (!lightNames.has(String(e.power))) err("power", "power", { n, name: String(e.power) }, t);
    }
    if (kind === "lift" && e.power !== undefined && e.stone) warn("power-stone", "powerStone", undefined, t);
    // Tide crossings: a cycle of 2 s to 2 min, dry for part of it…
    let tideOk = kind === "tide";
    if (e.tide !== undefined) {
      const td = e.tide;
      const bad = (msg: ProblemMsg) => {
        err("tide", msg, undefined, t);
        tideOk = false;
      };
      if (kind !== "tide") warn("tide-kind", "tideKind", undefined, t);
      else if (!isObj(td) || !isNum(td.period) || !isNum(td.dry) || (td.phase !== undefined && !isNum(td.phase))) bad("tideShape");
      else if (td.period < 2 || td.period > 120) bad("tidePeriod");
      else if (td.dry < 0.5 || td.dry > td.period - 0.5) bad("tideDry");
      else if (td.phase !== undefined && (td.phase < 0 || td.phase >= td.period)) bad("tidePhase");
    }
    // …and long enough for the slowest Driftling, setting off as the water goes out, to get across
    // (else it's washed back every time, for ever).
    const len = tideOk && ok && e.from !== e.to && !(Array.isArray(e.via) && e.via.length > CAPS.via) ? sandbarLength(nodes[e.from as string], nodes[e.to as string], e.via) : null;
    if (len !== null) {
      const cycle = tideCycle(e.tide as EdgeSpec["tide"], len);
      if (!crossable(cycle, len)) err("tide-long", "tideLong", { need: secs(dryNeeded(len)), dry: secs(cycle.dry) }, t);
    }
    if (kind === "updraft" && ok && isNum((nodes[e.to as string] as Record<string, unknown>).h) && isNum((nodes[e.from as string] as Record<string, unknown>).h) && (nodes[e.to as string] as { h: number }).h <= (nodes[e.from as string] as { h: number }).h) {
      warn("updraft-down", "updraftDown", undefined, t);
    }
  });

  // Every point must be reachable from the entrance (along paths either way).
  if (entrances.length === 1) {
    const ent = entrances[0]!;
    const seen = new Set([ent]), todo = [ent];
    while (todo.length) for (const m of adj.get(todo.pop()!) ?? []) if (!seen.has(m)) seen.add(m), todo.push(m);
    if ((adj.get(ent) ?? []).length === 0) err("entrance-alone", "entranceAlone", undefined, { node: ent });
    // Driftlings come out of the portal walking: onto a plain path, never straight onto water, a
    // wall, a gap or a drop (they'd cross it without the skill it needs).
    else if (!edges.some((e) => isObj(e) && (e.from === ent || e.to === ent) && e.from !== e.to && isNode(e.from) && isNode(e.to) && (e.kind ?? "walk") === "walk")) {
      err("entrance-path", "entrancePath", undefined, { node: ent });
    }
    for (const name of nodeNames) if (!seen.has(name) && isObj(nodes[name])) err("unreachable", "unreachable", { name }, { node: name });
  }

  // ─── Light: prism spots, sources and lanes ─────────────────────────────────
  const L = s.light;
  if (L !== undefined) {
    if (!isObj(L) || !Array.isArray(L.sources) || !Array.isArray(L.lanes)) err("shape", "lightShape");
    else {
      const point = (x: unknown) => isNode(x) || isBeacon(x);
      if (L.sources.length > CAPS.sources) err("cap", "capSources", { max: CAPS.sources });
      if (L.lanes.length > CAPS.lanes) err("cap", "capLanes", { max: CAPS.lanes });
      for (const x of L.sources) if (!point(x)) err("light-ref", "lightSource", { name: String(x) });
      if (!L.sources.length && L.lanes.length) warn("light-dark", "lightDark");
      const lanesSeen = new Set<string>();
      for (const l of L.lanes as unknown[]) {
        if (!Array.isArray(l) || l.length !== 2) {
          err("shape", "laneShape");
          continue;
        }
        const [a, b] = l as [unknown, unknown];
        if (!point(a) || !point(b)) {
          err("light-ref", "laneRef", { name: String(point(a) ? b : a) });
          continue;
        }
        if (a === b) err("lane-self", "laneSelf", { name: a as string });
        const key = [a, b].sort().join("\u0000");
        if (lanesSeen.has(key)) err("lane-twice", "laneTwice", { a: a as string, b: b as string });
        lanesSeen.add(key);
        const pa = posOf(a as string), pb = posOf(b as string);
        if (a !== b && pa && pb && pa[0] === pb[0] && pa[1] === pb[1] && pa[2] === pb[2]) err("lane-zero", "laneZero", { a: a as string, b: b as string });
      }
    }
  }
  function posOf(name: string): [number, number, number] | null {
    const p = (isNode(name) ? nodes[name] : beacons[name]) as Record<string, unknown> | undefined;
    return p && isXZ(p.at) && isNum(p.h) ? [p.at[0], p.h, p.at[1]] : null;
  }
  for (const name of nodeNames) {
    const nd = nodes[name];
    if (!isObj(nd) || !nd.facet) continue;
    if (!facetPathNodes.has(name) || nd.void || nd.exit || nd.entrance) err("facet", "facet", { name }, { node: name });
    else if (!lightNames.has(name)) warn("facet-dark", "facetDark", { name }, { node: name });
  }

  // ─── Defaults, collectibles, scenery ───────────────────────────────────────
  const edgeRefOk = (ref: unknown, at?: string) => {
    if (typeof ref !== "string") return false;
    return edges.some((e) => isObj(e) && (e.name === ref || (at !== undefined && ((e.from === at && e.to === ref) || (e.to === at && e.from === ref))) || `${e.from}-${e.to}` === ref));
  };
  if (s.defaults !== undefined) {
    if (!Array.isArray(s.defaults)) err("shape", "defaultsShape");
    else for (const d of s.defaults as unknown[]) {
      if (!isObj(d) || !isNode(d.node)) {
        err("default-ref", "defaultPoint", { name: String(isObj(d) ? d.node : d) });
        continue;
      }
      for (const f of ["from", "to"] as const) if (!edgeRefOk(d[f], d.node)) err("default-ref", "defaultPath", { node: d.node, name: String(d[f]) }, { node: d.node });
    }
  }
  if (s.collectibles !== undefined) {
    const cs = Array.isArray(s.collectibles) ? (s.collectibles as unknown[]) : [];
    if (!Array.isArray(s.collectibles)) err("shape", "treasuresShape");
    if (cs.length > CAPS.collectibles) err("cap", "capTreasures", { n: cs.length, max: CAPS.collectibles });
    for (const c of cs) {
      if (!isObj(c) || !edgeRefOk(c.edge)) err("collectible-ref", "treasureRef", { name: String(isObj(c) ? c.edge : c) });
      else if (!isNum(c.at) || c.at < 0 || c.at > 1) err("collectible-at", "treasureAt");
    }
  }
  if (s.lands !== undefined) {
    const ls = Array.isArray(s.lands) ? (s.lands as unknown[]) : [];
    if (!Array.isArray(s.lands) || ls.length > CAPS.lands) err("cap", "capMeadows", { max: CAPS.lands });
    for (const l of ls) {
      if (!isObj(l) || !isNum(l.r) || l.r <= 0 || l.r > 60) err("shape", "meadowSize");
      else where(l.at, l.h, undefined, { what: "meadow" });
    }
  }
  if (s.brooks !== undefined) {
    const bs = Array.isArray(s.brooks) ? (s.brooks as unknown[]) : [];
    if (!Array.isArray(s.brooks) || bs.length > CAPS.brooks) err("cap", "capBrooks", { max: CAPS.brooks });
    for (const b of bs) {
      if (!Array.isArray(b) || b.length < 2 || b.length > CAPS.brookPoints) err("shape", "brookPoints", { max: CAPS.brookPoints });
      else for (const p of b) where(p, undefined, undefined, { what: "brook" });
    }
  }
  if (s.props !== undefined) {
    const ps = Array.isArray(s.props) ? (s.props as unknown[]) : [];
    if (!Array.isArray(s.props)) err("shape", "propsShape");
    if (ps.length > CAPS.props) err("cap", "capProps", { n: ps.length, max: CAPS.props });
    ps.forEach((p, k) => {
      const t = { prop: k };
      if (!isObj(p) || typeof p.kit !== "string" || typeof p.part !== "string" || !PART.test(p.kit) || !PART.test(p.part)) return err("prop", "propWhich", undefined, t);
      where(p.at, p.y, t, { what: "prop" });
      if (p.rot !== undefined && !isNum(p.rot)) err("prop", "propTurn", undefined, t);
      if (p.scale !== undefined && (!isNum(p.scale) || p.scale < 0.1 || p.scale > 10)) err("prop", "propSize", undefined, t);
    });
  }
  if (s.weather !== undefined) {
    const w = s.weather;
    if (!isObj(w)) err("shape", "weatherShape");
    else for (const [k, v] of Object.entries(w)) {
      const max = k === "sunAz" ? 360 : 1;
      if (!["tod", "sunAz", "fireflies", "haze", "motes"].includes(k)) warn("weather", "weatherKey", { name: k });
      else if (!isNum(v) || v < 0 || v > max) err("weather", "weatherRange", { name: k, max });
    }
  }
  if (s.decor !== undefined) {
    const d = s.decor;
    if (!isObj(d)) err("shape", "decorShape");
    else {
      if (d.auto !== undefined && !["full", "light", "none"].includes(d.auto as string)) err("decor", "decorAuto");
      if (d.trees !== undefined && (!isInt(d.trees) || d.trees < 0 || d.trees > 200)) err("decor", "decorTrees");
      if (d.mushrooms !== undefined && (!isInt(d.mushrooms) || d.mushrooms < 0 || d.mushrooms > 200)) err("decor", "decorMushrooms");
      if (d.tod !== undefined && (!isNum(d.tod) || d.tod < 0 || d.tod > 1)) err("decor", "decorTod");
    }
  }
  if (s.view !== undefined) {
    const v = s.view as unknown;
    if (!isObj(v) || !isNum(v.yaw) || !isNum(v.zoom) || v.zoom < 0 || v.zoom > 1 || (v.pitch !== undefined && (!isNum(v.pitch) || Math.abs(v.pitch) > 0.6)) || (v.focus !== undefined && !isXZ(v.focus))) {
      err("view", "view");
    } else if (v.focus !== undefined) where(v.focus, undefined, undefined, { what: "focus" });
  }
  if (s.demo !== undefined) {
    const d = s.demo;
    if (!isObj(d)) err("demo", "demoShape");
    else {
      if (typeof d.caption !== "string" || !d.caption.trim() || d.caption.length > CAPS.hint) err("demo", "demoCaption", { max: CAPS.hint });
      const c = d.cam;
      if (!isObj(c) || !isNum(c.yaw) || !isNum(c.pitch) || !isNum(c.zoom) || c.zoom < 0 || c.zoom > 1 || (c.focus !== undefined && !isXZ(c.focus))) err("demo", "demoCam");
      if (typeof d.loop !== "boolean") err("demo", "demoLoop");
      if (d.poster !== undefined && (!isInt(d.poster) || d.poster < 0)) err("demo", "demoPoster");
    }
  }
  const rank = { error: 0, warn: 1, info: 2 };
  return out.map((p, k) => [p, k] as const).sort((a, b) => rank[a[0].level] - rank[b[0].level] || a[1] - b[1]).map(([p]) => p);
}

/** Just the errors: what stops a level compiling. */
export function errorsOf(problems: Problem[]): Problem[] {
  return problems.filter((p) => p.level === "error");
}

/** Thrown by `compile()` when a level has errors; `problems` lists them all. */
export class LevelError extends Error {
  readonly problems: Problem[];
  constructor(id: string, problems: Problem[]) {
    super(`${id}: ${problems.map((p) => p.text).join(" ")}`);
    this.name = "LevelError";
    this.problems = problems;
  }
}
