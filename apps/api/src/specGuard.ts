import { LIMITS, WORLDS, type Problem, type ProblemTarget } from "@driftlings/net";
import { profane } from "./words";

/**
 * The first gate for a published level: the spec must be plain JSON of the right rough shape and
 * size before levels3's `validate` and `compile` see it. This catches hostile input (prototype
 * keys, deep nesting, huge strings and arrays, NaN-like values) with friendly problems; the game's
 * own rules come after.
 */

/** The worlds, for messages: "meadow, crystal, …, mushroom or cove". */
export const WORLDS_TEXT = `${WORLDS.slice(0, -1).join(", ")} or ${WORLDS[WORLDS.length - 1]}`;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_VALUES = 50_000;
const MAX_KEYS = 300;
const NODE_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A deep copy of `raw` if it's plain JSON within the caps, else the first reason it isn't. */
function cleanJson(raw: unknown): { value: unknown } | { why: string; at: string } {
  let count = 0;
  const walk = (v: unknown, depth: number, at: string): unknown => {
    if (++count > MAX_VALUES) throw { why: "The level is too big.", at };
    if (depth > LIMITS.specDepth) throw { why: "The level nests too deeply.", at };
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw { why: "Numbers must be finite.", at };
      return v;
    }
    if (typeof v === "string") {
      if (v.length > LIMITS.specString) throw { why: "That text is too long.", at };
      return v;
    }
    if (Array.isArray(v)) {
      if (v.length > LIMITS.specArray) throw { why: "That list is too long.", at };
      return v.map((x, k) => walk(x, depth + 1, `${at}[${k}]`));
    }
    if (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
      const keys = Object.keys(v);
      if (keys.length > MAX_KEYS) throw { why: "Too many entries.", at };
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (FORBIDDEN_KEYS.has(k)) throw { why: `"${k}" isn't allowed as a name.`, at };
        if (k.length > 64) throw { why: "A name is too long.", at };
        out[k] = walk((v as Record<string, unknown>)[k], depth + 1, at ? `${at}.${k}` : k);
      }
      return out;
    }
    throw { why: "Only plain JSON is allowed.", at };
  };
  try {
    return { value: walk(raw, 0, "") };
  } catch (e) {
    if (e && typeof e === "object" && "why" in e) return e as { why: string; at: string };
    throw e;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isNum = (v: unknown, min: number, max: number) => typeof v === "number" && v >= min && v <= max;
const isPoint = (v: unknown) => Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every((x) => isNum(x, -1000, 1000));

/** Check a published spec's shape. Returns the clean copy and any problems (errors only). */
export function guardSpec(raw: unknown): { spec: Record<string, unknown>; problems: Problem[] } {
  const problems: Problem[] = [];
  const bad = (target: ProblemTarget | string, text: string) => {
    problems.push({ code: "shape", level: "error", text, target: typeof target === "string" ? { field: target } : target });
  };
  const clean = cleanJson(raw);
  if ("why" in clean) {
    bad({ field: clean.at || "spec" }, clean.why);
    return { spec: {}, problems };
  }
  const s = clean.value;
  if (!isObj(s)) {
    bad("spec", "The level should be an object.");
    return { spec: {}, problems };
  }
  if (typeof s.id !== "string" || !SAFE_ID.test(s.id)) bad("id", "The level needs an id of letters, digits, dashes and underscores.");
  const title = typeof s.name === "string" ? s.name.trim() : "";
  if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) bad("name", `The title is ${LIMITS.titleMin} to ${LIMITS.titleMax} characters.`);
  if (!WORLDS.includes(s.world as never)) bad("world", `The world is ${WORLDS_TEXT}.`);
  if (s.hint !== undefined && (typeof s.hint !== "string" || s.hint.length > LIMITS.hintMax)) bad("hint", `The hint is at most ${LIMITS.hintMax} characters.`);
  if (!isInt(s.driftlings, 1, 200)) bad("driftlings", "Between 1 and 200 Driftlings.");
  if (!isInt(s.quota, 1, 200) || (isInt(s.driftlings, 1, 200) && (s.quota as number) > (s.driftlings as number))) bad("quota", "The number needed is at least 1 and no more than the Driftlings.");
  if (s.perfect !== undefined && !isInt(s.perfect, 1, 200)) bad("perfect", "The perfect bonus needs a whole number.");
  if (!isNum(s.release, 0.1, 60)) bad("release", "The release gap is 0.1 to 60 seconds.");
  if (!isNum(s.time, 1, 3600)) bad("time", "The time is 1 to 3600 seconds.");
  if (!isNum(s.par, 1, 3600)) bad("par", "Par is 1 to 3600 seconds.");
  if (!Array.isArray(s.stars) || s.stars.length !== 2 || !s.stars.every((x) => isInt(x, 0, 10_000_000))) bad("stars", "Stars need two scores.");
  if (!isObj(s.skills) || !Object.values(s.skills).every((n) => isInt(n, 0, 99))) bad("skills", "Skills are counts from 0 to 99.");
  if (!isObj(s.nodes)) bad("nodes", "The level needs points (nodes).");
  else {
    const names = Object.keys(s.nodes);
    if (names.length < 2 || names.length > LIMITS.specNodes) bad("nodes", `Between 2 and ${LIMITS.specNodes} points.`);
    for (const n of names) {
      const node = s.nodes[n];
      if (!NODE_NAME.test(n)) bad({ node: n }, `"${n}": point names are letters, digits, dashes and underscores, starting with a letter.`);
      else if (!isObj(node) || !isPoint(node.at) || (node.at as unknown[]).length !== 2 || !isNum(node.h, -100, 100)) bad({ node: n }, `"${n}" needs a place (at) and a height (h).`);
    }
  }
  if (!Array.isArray(s.edges) || s.edges.length < 1 || s.edges.length > LIMITS.specEdges) bad("edges", `Between 1 and ${LIMITS.specEdges} paths.`);
  else {
    s.edges.forEach((e, k) => {
      const at = { edge: k };
      if (!isObj(e) || typeof e.from !== "string" || typeof e.to !== "string") return bad(at, "Each path joins two points (from, to).");
      if (e.name !== undefined && (typeof e.name !== "string" || !NODE_NAME.test(e.name))) bad(at, "Path names are letters, digits, dashes and underscores.");
      if (e.via !== undefined && (!Array.isArray(e.via) || e.via.length > 64 || !e.via.every(isPoint))) bad(at, "A path bends through at most 64 points.");
    });
  }
  if (s.meta !== undefined) {
    if (!isObj(s.meta)) bad("meta", "meta should be an object.");
    else {
      if (s.meta.about !== undefined && (typeof s.meta.about !== "string" || s.meta.about.length > LIMITS.aboutMax)) bad("meta.about", `The blurb is at most ${LIMITS.aboutMax} characters.`);
      if (s.meta.author !== undefined && (typeof s.meta.author !== "string" || s.meta.author.length > LIMITS.authorMax)) bad("meta.author", "The author name is too long.");
    }
  }
  return { spec: s, problems };
}

/** Words we don't allow in a level's title, blurb, hint and names. */
export function wordProblems(spec: Record<string, unknown>): Problem[] {
  const out: Problem[] = [];
  const check = (target: ProblemTarget, text: unknown) => {
    if (typeof text === "string" && profane(text)) out.push({ code: "words", level: "error", text: "Let's keep it kind: please change this wording.", target });
  };
  check({ field: "name" }, spec.name);
  check({ field: "hint" }, spec.hint);
  const meta = isObj(spec.meta) ? spec.meta : {};
  check({ field: "meta.about" }, meta.about);
  check({ field: "meta.author" }, meta.author);
  if (isObj(spec.nodes)) for (const n of Object.keys(spec.nodes)) check({ node: n }, n);
  if (isObj(spec.beacons)) for (const b of Object.keys(spec.beacons)) check({ beacon: b }, b);
  if (Array.isArray(spec.edges)) spec.edges.forEach((e, k) => isObj(e) && check({ edge: k }, e.name));
  return out;
}

/** The title and blurb of a guarded spec. */
export function cardText(spec: Record<string, unknown>): { title: string; about: string } {
  const meta = isObj(spec.meta) ? spec.meta : {};
  return { title: String(spec.name).trim(), about: typeof meta.about === "string" ? meta.about.trim() : "" };
}
