import { EDGE_KINDS, SKILLS, TPS, type EdgeKind } from "@driftlings/pathsim";
import type { EdgeSpec, LevelSpec, World } from "./spec";
import { crossable, dryNeeded, sandbarLength, tideCycle } from "./tide";

/**
 * Checking a written level before it compiles: for the editor's checklist, for the community
 * server before a level is published, and inside `compile()`. Every problem has a short,
 * friendly text a player can act on, and (where there is one) the thing to jump to.
 *
 * `validate()` never throws, whatever it is given: anything that isn't the right shape is
 * itself a problem.
 */
export interface Problem {
  /** Stable, for code: "exit-many", "unreachable", "cap", … */
  code: string;
  /** Errors stop a level compiling (or being published); warnings and notes don't. */
  level: "error" | "warn" | "info";
  text: string;
  target?: { node?: string; edge?: number; prop?: number; beacon?: string };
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
/** What the kinds are called in problem texts. */
const KIND_WORD: Partial<Record<EdgeKind, string>> = {
  walk: "path", bridge: "bridge gap", tunnel: "tunnel wall", dig: "dig floor", blast: "crumbly wall", drop: "drop", climb: "climbing wall",
  lift: "lift", spirit: "spirit bridge", bounce: "bounce mushroom", cart: "mine cart", gust: "gust", crumble: "crumbling path", gate: "gate",
  door: "crystal door", rune: "rune", updraft: "updraft",
  tide: "tide crossing", lagoon: "lagoon",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const isXZ = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
const q = (s: string) => `“${s}”`;
/** Ticks as seconds for a problem's text (to a tenth, rounded up). */
const secs = (ticks: number) => String(Math.ceil((ticks * 10) / TPS) / 10);

/** Everything wrong (or worth knowing) about a level, errors first. */
export function validate(spec: LevelSpec): Problem[] {
  const out: Problem[] = [];
  const err = (code: string, text: string, target?: Problem["target"]) => out.push({ code, level: "error", text, ...(target ? { target } : {}) });
  const warn = (code: string, text: string, target?: Problem["target"]) => out.push({ code, level: "warn", text, ...(target ? { target } : {}) });
  const s = spec as unknown as Record<string, unknown>;
  if (!isObj(s)) {
    err("shape", "This isn't a level.");
    return out;
  }

  // ─── The level itself ──────────────────────────────────────────────────────
  if (s.format !== undefined && s.format !== 2) err("format", "This level is in a format this game doesn't know.");
  if (typeof s.id !== "string" || !new RegExp(`^[A-Za-z0-9_-]{1,${CAPS.id}}$`).test(s.id)) err("id", "The level's id must be letters, numbers, - or _.");
  if (typeof s.name !== "string" || !s.name.trim()) err("name", "Give the level a name.");
  else if (s.name.length > CAPS.name) err("name", `Keep the name to ${CAPS.name} letters or fewer.`);
  if (s.hint !== undefined && (typeof s.hint !== "string" || s.hint.length > CAPS.hint)) err("hint", `Keep the hint to ${CAPS.hint} letters or fewer.`);
  if (!WORLDS.includes(s.world as World)) err("world", "Pick a world: Meadow, Crystal Caverns, Cloud Sea, Mushroom Forest or Coral Cove.");
  const world = WORLDS.includes(s.world as World) ? (s.world as World) : null;
  if (s.meta !== undefined) {
    const m = s.meta;
    if (!isObj(m)) err("meta", "The author line isn't readable.");
    else {
      if (m.author !== undefined && (typeof m.author !== "string" || m.author.length > CAPS.author)) err("meta", `Keep the author's name to ${CAPS.author} letters or fewer.`);
      if (m.about !== undefined && (typeof m.about !== "string" || m.about.length > CAPS.about)) err("meta", `Keep the description to ${CAPS.about} letters or fewer.`);
    }
  }

  // ─── Rules: driftlings, quota, timings, stars ──────────────────────────────
  const n = s.driftlings;
  if (!isInt(n) || n < 1 || n > CAPS.driftlings) err("driftlings", `A level has 1 to ${CAPS.driftlings} Driftlings.`);
  const quota = s.quota;
  if (!isInt(quota) || quota < 1 || (isInt(n) && quota > n)) err("quota", "The number to save must be at least 1, and no more than the Driftlings there are.");
  if (s.perfect !== undefined && (!isInt(s.perfect) || (isInt(quota) && s.perfect < quota) || (isInt(n) && s.perfect > n))) err("perfect", "The perfect count must lie between the number to save and the Driftlings there are.");
  if (!isNum(s.release) || s.release < CAPS.release[0] || s.release > CAPS.release[1]) err("release", `Driftlings arrive between every ${CAPS.release[0]} and ${CAPS.release[1]} seconds.`);
  if (!isNum(s.time) || s.time <= 0 || s.time > CAPS.time) err("time", `The time limit must be up to ${CAPS.time / 60} minutes.`);
  if (!isNum(s.par) || s.par < CAPS.par) err("par", `Par time must be at least ${CAPS.par} seconds.`);
  const stars = s.stars;
  if (!Array.isArray(stars) || stars.length !== 2 || !isNum(stars[0]) || !isNum(stars[1]) || stars[0] < 0) err("stars", "Set two scores: one for two stars and one for three.");
  else if (stars[1] < stars[0]) warn("stars", "Three stars should need a higher score than two.");
  if (!isObj(s.skills)) err("skills", "The skills list isn't readable.");
  else for (const [k, v] of Object.entries(s.skills)) {
    if (!(SKILLS as readonly string[]).includes(k)) err("skill", `${q(k)} isn't a skill.`);
    else if (!isInt(v) || v < 0 || v > CAPS.skill) err("skill-count", `Give 0 to ${CAPS.skill} of each skill (${k}).`);
  }

  // ─── Points (nodes) and beacons ────────────────────────────────────────────
  const nodes = isObj(s.nodes) ? s.nodes : {};
  if (!isObj(s.nodes)) err("shape", "The level has no points.");
  const nodeNames = Object.keys(nodes);
  if (nodeNames.length > CAPS.nodes) err("cap", `Too many points: ${nodeNames.length} (at most ${CAPS.nodes}).`);
  const where = (at: unknown, h: unknown, target: Problem["target"], what: string) => {
    if (!isXZ(at) || (h !== undefined && !isNum(h))) return err("shape", `${what} has no proper position.`, target);
    if (Math.abs(at[0]) > CAPS.coord || Math.abs(at[1]) > CAPS.coord) err("coord", `${what} is too far out: keep within ${CAPS.coord} of the middle.`, target);
    if (isNum(h) && (h < CAPS.h[0] || h > CAPS.h[1])) err("height", `${what} is too ${h < 0 ? "low" : "high"}: heights run from ${CAPS.h[0]} to ${CAPS.h[1]}.`, target);
  };
  const goodName = (name: string, target: Problem["target"], what: string) => {
    if (!NAME.test(name) || RESERVED.has(name)) err("name", `${what} ${q(name.slice(0, 30))} needs a simple name: up to 24 letters, numbers, - or _.`, target);
  };
  const entrances: string[] = [], exits: string[] = [];
  for (const name of nodeNames) {
    const nd = nodes[name];
    goodName(name, { node: name }, "The point");
    if (!isObj(nd)) {
      err("shape", `The point ${q(name)} isn't readable.`, { node: name });
      continue;
    }
    where(nd.at, nd.h, { node: name }, `The point ${q(name)}`);
    if (!isNum(nd.h)) err("shape", `The point ${q(name)} has no height.`, { node: name });
    if (nd.entrance) entrances.push(name);
    if (nd.exit) exits.push(name);
  }
  if (entrances.length === 0) err("entrance-none", "There's no way in yet: make one point the entrance.");
  if (entrances.length > 1) err("entrance-many", `There are ${entrances.length} entrances: a level has exactly one.`, { node: entrances[1] });
  if (exits.length === 0) err("exit-none", "There's no home yet: make one point the exit.");
  if (exits.length > 1) err("exit-many", `There are ${exits.length} homes: a level has exactly one.`, { node: exits[1] });

  const beacons = isObj(s.beacons) ? s.beacons : {};
  if (s.beacons !== undefined && !isObj(s.beacons)) err("shape", "The light beacons aren't readable.");
  const beaconNames = Object.keys(beacons);
  if (beaconNames.length > CAPS.beacons) err("cap", `Too many beacons: ${beaconNames.length} (at most ${CAPS.beacons}).`);
  for (const name of beaconNames) {
    const b = beacons[name];
    goodName(name, { beacon: name }, "The beacon");
    if (Object.prototype.hasOwnProperty.call(nodes, name)) err("beacon-clash", `A beacon and a point are both called ${q(name)}: rename one.`, { beacon: name });
    if (!isObj(b) || !isNum(b.h)) err("shape", `The beacon ${q(name)} has no proper position.`, { beacon: name });
    else where(b.at, b.h, { beacon: name }, `The beacon ${q(name)}`);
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
  if (!Array.isArray(s.edges)) err("shape", "The level has no paths.");
  if (edges.length > CAPS.edges) err("cap", `Too many paths: ${edges.length} (at most ${CAPS.edges}).`);
  const adj = new Map<string, string[]>(nodeNames.map((k) => [k, []]));
  const edgeNames = new Set<string>();
  const facetPathNodes = new Set<string>();
  edges.forEach((e, k) => {
    const t = { edge: k };
    if (!isObj(e)) return err("shape", `Path ${k + 1} isn't readable.`, t);
    const kind = (e.kind ?? "walk") as EdgeKind;
    if (!EDGE_KINDS.includes(kind)) err("edge-kind", `Path ${k + 1} is a ${q(String(e.kind))}, which isn't a kind of path.`, t);
    else if (world && !WORLD_KINDS[world].includes(kind)) warn("world-kind", `A ${KIND_WORD[kind]} doesn't belong in this world: Driftlings may not expect it here.`, t);
    if (e.name !== undefined) {
      if (typeof e.name !== "string") err("name", `Path ${k + 1} has an odd name.`, t);
      else {
        goodName(e.name, t, "The path");
        if (edgeNames.has(e.name)) err("edge-name-twice", `Two paths are called ${q(e.name)}: rename one.`, t);
        edgeNames.add(e.name);
      }
    }
    const ok = isNode(e.from) && isNode(e.to);
    if (!isNode(e.from)) err("edge-node", `Path ${k + 1} starts at ${q(String(e.from))}, but there's no point called that.`, t);
    if (!isNode(e.to)) err("edge-node", `Path ${k + 1} leads to ${q(String(e.to))}, but there's no point called that.`, t);
    if (ok && e.from === e.to) err("self-loop", `Path ${k + 1} starts and ends at ${q(e.from as string)}: it must lead somewhere.`, t);
    if (ok && e.from !== e.to) {
      adj.get(e.from as string)!.push(e.to as string);
      adj.get(e.to as string)!.push(e.from as string);
      facetPathNodes.add(e.from as string).add(e.to as string);
    }
    if (e.via !== undefined) {
      if (!Array.isArray(e.via) || e.via.length > CAPS.via) err("via", `Path ${k + 1} bends too often (at most ${CAPS.via} bends).`, t);
      else for (const v of e.via as unknown[]) {
        if (!Array.isArray(v) || (v.length !== 2 && v.length !== 3) || !v.every(isNum)) {
          err("shape", `A bend on path ${k + 1} isn't readable.`, t);
          break;
        }
        where([v[0], v[1]], v[2], t, `A bend on path ${k + 1}`);
      }
    }
    for (const f of ["width", "margin"] as const) if (e[f] !== undefined && (!isNum(e[f]) || e[f] <= 0 || e[f] > 20)) err("shape", `Path ${k + 1} has an odd ${f}.`, t);
    if (kind === "crumble" && e.crossings !== undefined && (!isInt(e.crossings) || e.crossings < 1 || e.crossings > 99)) err("crossings", "A crumbling path holds 1 to 99 crossings.", t);
    if (kind === "gate") {
      if (e.pad === undefined) err("gate-pad", `The gate on path ${k + 1} needs a switch to hold it open.`, t);
      else if (!isNode(e.pad) || !(nodes[e.pad] as Record<string, unknown>).switch) err("gate-pad", `The gate on path ${k + 1} names ${q(String(e.pad))} as its switch, but that isn't a switch stone.`, t);
    }
    if (kind === "door" && e.power === undefined) err("door-power", "A crystal door needs a light point to power it.", t);
    if (e.power !== undefined) {
      if (!POWERED.includes(kind)) warn("power-kind", "Only doors, lifts and runes take power from the light.", t);
      if (!lightNames.has(String(e.power))) err("power", `Path ${k + 1} is powered by ${q(String(e.power))}, but that isn't a light point (a beacon, or a point on a light lane).`, t);
    }
    if (kind === "lift" && e.power !== undefined && e.stone) warn("power-stone", "A lift with power doesn't need a float stone too.", t);
    // Tide crossings: a cycle of 2 s to 2 min, dry for part of it…
    let tideOk = kind === "tide";
    if (e.tide !== undefined) {
      const td = e.tide;
      const bad = (text: string) => {
        err("tide", text, t);
        tideOk = false;
      };
      if (kind !== "tide") warn("tide-kind", "Only a tide crossing has a tide: this path ignores it.", t);
      else if (!isObj(td) || !isNum(td.period) || !isNum(td.dry) || (td.phase !== undefined && !isNum(td.phase))) bad("A tide needs a period and a dry time, in seconds.");
      else if (td.period < 2 || td.period > 120) bad("A tide comes and goes every 2 to 120 seconds.");
      else if (td.dry < 0.5 || td.dry > td.period - 0.5) bad("The sandbar must be dry for part of the tide, and under water for the rest.");
      else if (td.phase !== undefined && (td.phase < 0 || td.phase >= td.period)) bad("A tide's phase runs from 0 up to its period.");
    }
    // …and long enough for the slowest Driftling, setting off as the water goes out, to get across
    // (else it's washed back every time, for ever).
    const len = tideOk && ok && e.from !== e.to && !(Array.isArray(e.via) && e.via.length > CAPS.via) ? sandbarLength(nodes[e.from as string], nodes[e.to as string], e.via) : null;
    if (len !== null) {
      const cycle = tideCycle(e.tide as EdgeSpec["tide"], len);
      if (!crossable(cycle, len)) err("tide-long", `This sandbar is too long to cross while the tide is out: the slowest Driftling needs ${secs(dryNeeded(len))} s, but it's dry for only ${secs(cycle.dry)} s. Give it a longer low tide, or make it shorter.`, t);
    }
    if (kind === "updraft" && ok && isNum((nodes[e.to as string] as Record<string, unknown>).h) && isNum((nodes[e.from as string] as Record<string, unknown>).h) && (nodes[e.to as string] as { h: number }).h <= (nodes[e.from as string] as { h: number }).h) {
      warn("updraft-down", "An updraft only carries Driftlings up: make its far end higher.", t);
    }
  });

  // Every point must be reachable from the entrance (along paths either way).
  if (entrances.length === 1) {
    const ent = entrances[0]!;
    const seen = new Set([ent]), todo = [ent];
    while (todo.length) for (const m of adj.get(todo.pop()!) ?? []) if (!seen.has(m)) seen.add(m), todo.push(m);
    if ((adj.get(ent) ?? []).length === 0) err("entrance-alone", "No path leads from the entrance.", { node: ent });
    // Driftlings come out of the portal walking: onto a plain path, never straight onto water, a
    // wall, a gap or a drop (they'd cross it without the skill it needs).
    else if (!edges.some((e) => isObj(e) && (e.from === ent || e.to === ent) && e.from !== e.to && isNode(e.from) && isNode(e.to) && (e.kind ?? "walk") === "walk")) {
      err("entrance-path", "The way in must start on a plain path: Driftlings can't paddle, climb or ride straight out of the portal.", { node: ent });
    }
    for (const name of nodeNames) if (!seen.has(name) && isObj(nodes[name])) err("unreachable", `${q(name)} can't be reached from the entrance: join it to a path.`, { node: name });
  }

  // ─── Light: prism spots, sources and lanes ─────────────────────────────────
  const L = s.light;
  if (L !== undefined) {
    if (!isObj(L) || !Array.isArray(L.sources) || !Array.isArray(L.lanes)) err("shape", "The light isn't readable: it needs sources and lanes.");
    else {
      const point = (x: unknown) => isNode(x) || isBeacon(x);
      if (L.sources.length > CAPS.sources) err("cap", `Too many light sources (at most ${CAPS.sources}).`);
      if (L.lanes.length > CAPS.lanes) err("cap", `Too many light lanes (at most ${CAPS.lanes}).`);
      for (const x of L.sources) if (!point(x)) err("light-ref", `The light source ${q(String(x))} isn't a beacon or a point.`);
      if (!L.sources.length && L.lanes.length) warn("light-dark", "Nothing shines yet: make a beacon or point a light source.");
      const lanesSeen = new Set<string>();
      for (const l of L.lanes as unknown[]) {
        if (!Array.isArray(l) || l.length !== 2) {
          err("shape", "A light lane joins exactly two light points.");
          continue;
        }
        const [a, b] = l as [unknown, unknown];
        if (!point(a) || !point(b)) {
          err("light-ref", `A light lane runs to ${q(String(point(a) ? b : a))}, which isn't a beacon or a point.`);
          continue;
        }
        if (a === b) err("lane-self", `A light lane runs from ${q(a as string)} to itself.`);
        const key = [a, b].sort().join("\u0000");
        if (lanesSeen.has(key)) err("lane-twice", `Two light lanes join ${q(a as string)} and ${q(b as string)}.`);
        lanesSeen.add(key);
        const pa = posOf(a as string), pb = posOf(b as string);
        if (a !== b && pa && pb && pa[0] === pb[0] && pa[1] === pb[1] && pa[2] === pb[2]) err("lane-zero", `${q(a as string)} and ${q(b as string)} stand in the same place: light can't run between them.`);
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
    if (!facetPathNodes.has(name) || nd.void || nd.exit || nd.entrance) err("facet", `The prism spot ${q(name)} must be on a path (not the entrance, a home or open sky).`, { node: name });
    else if (!lightNames.has(name)) warn("facet-dark", `No light lane reaches the prism spot ${q(name)}: a prism there won't do anything.`, { node: name });
  }

  // ─── Defaults, collectibles, scenery ───────────────────────────────────────
  const edgeRefOk = (ref: unknown, at?: string) => {
    if (typeof ref !== "string") return false;
    return edges.some((e) => isObj(e) && (e.name === ref || (at !== undefined && ((e.from === at && e.to === ref) || (e.to === at && e.from === ref))) || `${e.from}-${e.to}` === ref));
  };
  if (s.defaults !== undefined) {
    if (!Array.isArray(s.defaults)) err("shape", "The junction defaults aren't readable.");
    else for (const d of s.defaults as unknown[]) {
      if (!isObj(d) || !isNode(d.node)) {
        err("default-ref", `A junction default names ${q(String(isObj(d) ? d.node : d))}, which isn't a point.`);
        continue;
      }
      for (const f of ["from", "to"] as const) if (!edgeRefOk(d[f], d.node)) err("default-ref", `The default way at ${q(d.node)} names ${q(String(d[f]))}, which isn't a path there.`, { node: d.node });
    }
  }
  if (s.collectibles !== undefined) {
    const cs = Array.isArray(s.collectibles) ? (s.collectibles as unknown[]) : [];
    if (!Array.isArray(s.collectibles)) err("shape", "The treasures aren't readable.");
    if (cs.length > CAPS.collectibles) err("cap", `Too many treasures: ${cs.length} (at most ${CAPS.collectibles}).`);
    for (const c of cs) {
      if (!isObj(c) || !edgeRefOk(c.edge)) err("collectible-ref", `A treasure lies on ${q(String(isObj(c) ? c.edge : c))}, which isn't a path.`);
      else if (!isNum(c.at) || c.at < 0 || c.at > 1) err("collectible-at", "A treasure's place along its path runs from 0 to 1.");
    }
  }
  if (s.lands !== undefined) {
    const ls = Array.isArray(s.lands) ? (s.lands as unknown[]) : [];
    if (!Array.isArray(s.lands) || ls.length > CAPS.lands) err("cap", `Too many meadows (at most ${CAPS.lands}).`);
    for (const l of ls) {
      if (!isObj(l) || !isNum(l.r) || l.r <= 0 || l.r > 60) err("shape", "A meadow has no proper size.");
      else where(l.at, l.h, undefined, "A meadow");
    }
  }
  if (s.brooks !== undefined) {
    const bs = Array.isArray(s.brooks) ? (s.brooks as unknown[]) : [];
    if (!Array.isArray(s.brooks) || bs.length > CAPS.brooks) err("cap", `Too many brooks (at most ${CAPS.brooks}).`);
    for (const b of bs) {
      if (!Array.isArray(b) || b.length < 2 || b.length > CAPS.brookPoints) err("shape", `A brook runs through 2 to ${CAPS.brookPoints} points.`);
      else for (const p of b) where(p, undefined, undefined, "A brook");
    }
  }
  if (s.props !== undefined) {
    const ps = Array.isArray(s.props) ? (s.props as unknown[]) : [];
    if (!Array.isArray(s.props)) err("shape", "The props aren't readable.");
    if (ps.length > CAPS.props) err("cap", `Too many props: ${ps.length} (at most ${CAPS.props}).`);
    ps.forEach((p, k) => {
      const t = { prop: k };
      if (!isObj(p) || typeof p.kit !== "string" || typeof p.part !== "string" || !PART.test(p.kit) || !PART.test(p.part)) return err("prop", "A prop doesn't say which piece it is.", t);
      where(p.at, p.y, t, "A prop");
      if (p.rot !== undefined && !isNum(p.rot)) err("prop", "A prop has an odd turn.", t);
      if (p.scale !== undefined && (!isNum(p.scale) || p.scale < 0.1 || p.scale > 10)) err("prop", "A prop's size runs from 0.1 to 10.", t);
    });
  }
  if (s.weather !== undefined) {
    const w = s.weather;
    if (!isObj(w)) err("shape", "The weather isn't readable.");
    else for (const [k, v] of Object.entries(w)) {
      const max = k === "sunAz" ? 360 : 1;
      if (!["tod", "sunAz", "fireflies", "haze", "motes"].includes(k)) warn("weather", `${q(k)} isn't part of the weather.`);
      else if (!isNum(v) || v < 0 || v > max) err("weather", `The weather's ${k} runs from 0 to ${max}.`);
    }
  }
  if (s.decor !== undefined) {
    const d = s.decor;
    if (!isObj(d)) err("shape", "The scenery settings aren't readable.");
    else {
      if (d.auto !== undefined && !["full", "light", "none"].includes(d.auto as string)) err("decor", "Automatic scenery is full, light or none.");
      for (const f of ["trees", "mushrooms"] as const) if (d[f] !== undefined && (!isInt(d[f]) || d[f] < 0 || d[f] > 200)) err("decor", `Ask for 0 to 200 ${f}.`);
      if (d.tod !== undefined && (!isNum(d.tod) || d.tod < 0 || d.tod > 1)) err("decor", "Time of day runs from 0 to 1.");
    }
  }
  if (s.view !== undefined) {
    const v = s.view as unknown;
    if (!isObj(v) || !isNum(v.yaw) || !isNum(v.zoom) || v.zoom < 0 || v.zoom > 1 || (v.pitch !== undefined && (!isNum(v.pitch) || Math.abs(v.pitch) > 0.6)) || (v.focus !== undefined && !isXZ(v.focus))) {
      err("view", "The opening view needs a yaw and a zoom from 0 to 1 (and an optional pitch, up to 0.6 either way, and focus).");
    } else if (v.focus !== undefined) where(v.focus, undefined, undefined, "The opening view's focus");
  }
  if (s.demo !== undefined) {
    const d = s.demo;
    if (!isObj(d)) err("demo", "The demo settings aren't readable.");
    else {
      if (typeof d.caption !== "string" || !d.caption.trim() || d.caption.length > CAPS.hint) err("demo", `Give the demo a caption of up to ${CAPS.hint} letters.`);
      const c = d.cam;
      if (!isObj(c) || !isNum(c.yaw) || !isNum(c.pitch) || !isNum(c.zoom) || c.zoom < 0 || c.zoom > 1 || (c.focus !== undefined && !isXZ(c.focus))) err("demo", "The demo's camera needs a yaw, a pitch and a zoom from 0 to 1 (and an optional focus).");
      if (typeof d.loop !== "boolean") err("demo", "Say whether the demo loops.");
      if (d.poster !== undefined && (!isInt(d.poster) || d.poster < 0)) err("demo", "The demo's poster frame is a tick: a whole number from 0.");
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
