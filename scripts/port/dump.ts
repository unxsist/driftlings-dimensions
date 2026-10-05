// Writes the parity corpus (parity/) from the real TypeScript rules, for the C# port to match
// exactly (docs/engine-port/PLAN.md §3.4). Run from the repository root:
//
//   apps/api/node_modules/.bin/tsx scripts/port/dump.ts             levels, runs, codec, numbers
//   apps/api/node_modules/.bin/tsx scripts/port/dump.ts --terrain   also bake every level (slow: minutes)
//   ... --only first-steps                                           one level (any of the above)
//
// Nothing here changes the TS packages: they're imported from their source.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PathSim, SIM_VERSION, SKILLS, ReplayError, decodeReplay, encodeReplay, fingerprint, replayLimits, score3, verifyReplay,
  type Input, type PathLevel, type Replay, type ReplayLimits, type SimEvent,
} from "../../packages/pathsim/src/index.ts";
import { CAMPAIGN3, compile, errorsOf, generate, parseSpec, runPlan, validate, type Compiled } from "../../packages/levels3/src/index.ts";
import { bake, meshChunk } from "../../packages/field/src/index.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, "parity");
const args = process.argv.slice(2);
const withTerrain = args.includes("--terrain");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
/** Seeded random runs per level. */
const RUNS = 20;
/** Runs of the solution with a little random noise, per level that has one. */
const NOISY = 6;

for (const d of ["levels", "runs", "terrain"]) mkdirSync(join(out, d), { recursive: true });

// ─── Helpers ───────────────────────────────────────────────────────────────

/** FNV-1a over a string's UTF-16 code units (as the C# side hashes its own JSON). */
function fnvStr(h: number, s: string): number {
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h;
}
/** FNV-1a over raw bytes. */
function fnvBytes(a: ArrayBufferView): number {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let h = 0x811c9dc5;
  for (let k = 0; k < b.length; k++) h = Math.imul(h ^ b[k]!, 0x01000193);
  return h >>> 0;
}
/** mulberry32: the generator's own random stream (never used by the rules). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Source {
  name: string;
  file: string;
  kind: "level" | "demo" | "fixture";
}

function sources(all = false): Source[] {
  const list: Source[] = [];
  const add = (dir: string, suffix: string, kind: Source["kind"], prefix: string) => {
    for (const f of readdirSync(join(root, dir)).sort()) if (f.endsWith(suffix)) list.push({ name: prefix + f.slice(0, -suffix.length), file: `${dir}/${f}`, kind });
  };
  add("packages/levels3/levels", ".level.json5", "level", "");
  add("packages/levels3/demos", ".demo.json5", "demo", "demo-");
  add("packages/levels3/test/fixtures", ".level.json5", "fixture", "fixture-");
  return only && !all ? list.filter((s) => s.name === only) : list;
}

// ─── Runs: a replay, then the hash and an event digest every 60 ticks ─────

interface Trail {
  hashes: number[];
  events: number[];
  finalHash: number;
  finalEvents: number;
  ticks: number;
}

/** Play a replay as the verifier does, recording the hash trail (and settling tick-0 inputs first when asked). */
function trail(level: PathLevel, r: Replay, settle: boolean): Trail {
  const sim = new PathSim(level, r.seed);
  const hashes: number[] = [], events: number[] = [];
  let ev = 0x811c9dc5;
  const feed = (es: SimEvent[]) => {
    for (const e of es) ev = fnvStr(ev, JSON.stringify(e) + "\n");
  };
  let k = 0;
  const inputs = r.inputs;
  if (settle) {
    while (k < inputs.length && inputs[k]!.tick <= 0) sim.push(inputs[k++]!);
    feed(sim.settle());
  }
  while (!sim.finished && sim.tick < r.ticks) {
    while (k < inputs.length && inputs[k]!.tick <= sim.tick) sim.push(inputs[k++]!);
    feed(sim.step());
    if (sim.tick % 60 === 0) {
      hashes.push(sim.hash());
      events.push(ev >>> 0);
    }
  }
  return { hashes, events, finalHash: sim.hash(), finalEvents: ev >>> 0, ticks: sim.tick };
}

/** A seeded run of made-up inputs: valid-ish, drawn from the level's skills, guides, posts, rates and the odd nuke. */
function randomRun(c: Compiled, seed: number, base: Input[] = []): Replay {
  const lv = c.level;
  const r = rng(seed * 2654435761 + 12345);
  let b = 0;
  const sim = new PathSim(lv, seed);
  const inputs: Input[] = [];
  const own = Object.keys(lv.skills) as (typeof SKILLS)[number][];
  const cap = Math.min(lv.timeLimit, 6000 + Math.floor(r() * 9000));
  const busy = base.length ? 0.001 + r() * 0.006 : 0.01 + r() * 0.04;
  const nukeAt = r() < (base.length ? 0.1 : 0.35) ? Math.floor(r() * cap) : -1;
  const pickI = () => Math.floor(r() * Math.max(1, Math.min(lv.driftlings, sim.stats.spawned + 2)));
  const guides = () => {
    const g: number[] = [];
    for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.state[i] === 2) g.push(i);
    return g;
  };
  while (!sim.finished && sim.tick < cap) {
    const t = sim.tick;
    const push = (i: Input) => {
      inputs.push(i);
      sim.push(i);
    };
    while (b < base.length && base[b]!.tick <= t) push({ ...base[b++]!, tick: t });
    if (t === nukeAt) push({ tick: t, kind: "nuke" });
    let n = 0;
    while (r() < busy && n++ < 3) {
      const u = r();
      if (u < 0.4) {
        const skill = own.length && r() < 0.85 ? own[Math.floor(r() * own.length)]! : SKILLS[Math.floor(r() * SKILLS.length)]!;
        push({ tick: t, kind: "assign", driftling: pickI(), skill });
      } else if (u < 0.55) {
        const node = Math.floor(r() * lv.nodes.length);
        const at = sim.edgesAt(node);
        const edge = at.length && r() < 0.9 ? at[Math.floor(r() * at.length)]!.edge : Math.floor(r() * lv.edges.length);
        push({ tick: t, kind: "post", node, edge });
      } else if (u < 0.63) {
        push({ tick: t, kind: "unpost", node: Math.floor(r() * lv.nodes.length) });
      } else if (u < 0.75) {
        const g = guides();
        const i = g.length && r() < 0.8 ? g[Math.floor(r() * g.length)]! : pickI();
        const node = sim.lem.gNode[i] ?? -1;
        const at = node >= 0 ? sim.edgesAt(node) : [];
        const edge = at.length && r() < 0.9 ? at[Math.floor(r() * at.length)]!.edge : Math.floor(r() * lv.edges.length);
        push({ tick: t, kind: "point", driftling: i, edge });
      } else if (u < 0.85) {
        const g = guides();
        push({ tick: t, kind: "release", driftling: g.length && r() < 0.8 ? g[Math.floor(r() * g.length)]! : pickI() });
      } else if (u < 0.97) {
        push({ tick: t, kind: "rate", rate: 1 + Math.floor(r() * 99) });
      } else if (nukeAt < 0 && !base.length) {
        push({ tick: t, kind: "nuke" });
      }
    }
    sim.step();
  }
  return { v: SIM_VERSION, seed, ticks: sim.tick, inputs };
}

function runRecord(c: Compiled, label: string, r: Replay, settle: boolean) {
  const text = encodeReplay(r);
  const back = decodeReplay(text, replayLimits(c.level));
  const tr = trail(c.level, back, settle);
  const v = verifyReplay(c.level, back);
  // The same score the player saw (the sim's own state at the end).
  const sim = new PathSim(c.level, back.seed);
  let k = 0;
  while (!sim.finished && sim.tick < back.ticks) {
    while (k < back.inputs.length && back.inputs[k]!.tick <= sim.tick) sim.push(back.inputs[k++]!);
    sim.step();
  }
  const sc = score3(c.level, sim.stats, sim.tick, sim.skills);
  return { label, settle, replay: text, inputs: back.inputs.length, trail: tr, verified: { ...v, stats: v.stats }, score: sc, skills: sim.skills };
}

// ─── Levels ────────────────────────────────────────────────────────────────

const manifest: Record<string, unknown> = { simVersion: SIM_VERSION, generator: "scripts/port/dump.ts", runsPerLevel: RUNS, levels: [] as string[], runs: 0 };
let totalRuns = 0;
const sampleReplays: { text: string; limits: Required<ReplayLimits> }[] = [];

for (const src of sources()) {
  const text = readFileSync(join(root, src.file), "utf8");
  const spec = parseSpec(text);
  const problems = validate(spec);
  const rec: Record<string, unknown> = { name: src.name, file: src.file, kind: src.kind, json5: JSON.stringify(spec), problems };
  let c: Compiled | null = null;
  if (errorsOf(problems).length === 0) {
    c = compile(spec);
    rec.level = JSON.stringify(c.level);
    rec.fingerprint = fingerprint(c.level);
    rec.nodeNames = c.nodeNames;
    rec.lightNames = c.lightNames;
    rec.geo = c.edges.map((e) => ({ kind: e.kind, link: e.link, name: e.name, from: e.from, to: e.to, width: e.width, margin: e.margin, cave: e.cave, deck: e.deck, n: e.pts.length }));
  }
  writeFileSync(join(out, "levels", `${src.name}.json`), JSON.stringify(rec) + "\n");
  (manifest.levels as string[]).push(src.name);
  if (!c) continue;

  // Runs: the solution (as runPlan plays it), then seeded random ones.
  const lines: string[] = [];
  if (spec.solution) {
    const { sim, inputs } = runPlan(c, spec.solution);
    const r: Replay = { v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs };
    const rr = runRecord(c, "solution", r, false);
    lines.push(JSON.stringify({ ...rr, planHash: sim.hash(), planTicks: sim.tick }));
    sampleReplays.push({ text: rr.replay, limits: replayLimits(c.level) });
    // The solution again with a little noise (and other seeds): more of the game's states, saves and scores.
    for (let k = 0; k < NOISY; k++) {
      const seed = k === 0 ? 1 : (Math.imul(k + 101, 0x85ebca6b) ^ fnvStr(0x811c9dc5, src.name)) >>> 0;
      const rn = runRecord(c, `noisy-${k}`, randomRun(c, seed, inputs), k % 2 === 0);
      lines.push(JSON.stringify(rn));
    }
  }
  for (let k = 0; k < RUNS; k++) {
    const seed = (Math.imul(k + 1, 0x9e3779b1) ^ fnvStr(0x811c9dc5, src.name)) >>> 0;
    const r = randomRun(c, seed);
    const rr = runRecord(c, `random-${k}`, r, k % 2 === 1);
    lines.push(JSON.stringify(rr));
    if (k < 3) sampleReplays.push({ text: rr.replay, limits: replayLimits(c.level) });
  }
  totalRuns += lines.length;
  writeFileSync(join(out, "runs", `${src.name}.jsonl`), lines.join("\n") + "\n");

  if (withTerrain) {
    const t0 = performance.now();
    const g = generate(spec);
    const t1 = performance.now();
    const f = bake(g.scene);
    const t2 = performance.now();
    const T = g.terrain as unknown as { claimY: Float32Array };
    const root2 = g.terrain.root;
    const terrain: Record<string, unknown> = {
      name: src.name,
      size: g.terrain.size, nx: g.terrain.nx, nz: g.terrain.nz, floor: g.terrain.floor,
      maps: { h: fnvBytes(g.terrain.h), edge: fnvBytes(g.terrain.edge), pathD: fnvBytes(g.terrain.pathD), claimY: fnvBytes(T.claimY), shore: fnvBytes(root2.shore) },
      root: {
        rim: root2.rim, R: root2.R, wall: root2.wall, belly: root2.belly, band: root2.band, bottom: root2.bottom,
        tips: root2.tips, spurs: root2.spurs, lobes: root2.lobes, boulders: root2.boulders,
      },
      decor: g.decor,
      field: { nx: f.nx, ny: f.ny, nz: f.nz, oy: f.oy, hash: f.hash() },
      ms: { gen: Math.round(t1 - t0), bake: Math.round(t2 - t1) },
    };
    if (src.name === "first-steps" || src.kind === "demo") {
      const t3 = performance.now();
      const chunks: unknown[] = [];
      for (const ci of f.allChunks()) {
        if (f.quiet(ci)) continue;
        const e = f.extract(ci);
        const m = meshChunk(e.d, e.m, e.origin, e.size);
        if (!m.positions.length) continue;
        chunks.push({ ci, verts: m.positions.length / 3, tris: m.indices.length / 3, p: fnvBytes(m.positions), n: fnvBytes(m.normals), m: fnvBytes(m.mats), i: fnvBytes(m.indices) });
      }
      terrain.mesh = chunks;
      (terrain.ms as Record<string, number>).mesh = Math.round(performance.now() - t3);
    }
    writeFileSync(join(out, "terrain", `${src.name}.json`), JSON.stringify(terrain) + "\n");
    console.log(`${src.name}: terrain gen ${Math.round(t1 - t0)} ms, bake ${Math.round(t2 - t1)} ms, hash ${f.hash()}`);
  }
  console.log(`${src.name}: ${lines.length} runs`);
}
manifest.runs = totalRuns;

// ─── The replay codec: round trips, malformed text, bad replays to write ──

if (!only) {
  const codec: string[] = [];
  const tryDecode = (text: string, limits?: ReplayLimits) => {
    try {
      const r = decodeReplay(text, limits);
      return { text, limits: limits ?? null, ok: true, encoded: encodeReplay(r), inputs: r.inputs };
    } catch (e) {
      if (!(e instanceof ReplayError)) throw e;
      return { text, limits: limits ?? null, ok: false, code: e.code, message: e.message };
    }
  };
  const small: Required<ReplayLimits> = { maxInputs: 5, driftlings: 3, nodes: 4, edges: 5, maxTicks: 500 };
  const hand = [
    "", "4;1;100;", "4;1;100", "4;1;100;;", "3;1;100;", "5;1;100;", "04;1;100;", "4;01;100;", "4;1;0100;", "4;-1;100;", "4;4294967295;100;", "4;4294967296;100;",
    "4;1;216000;", "4;1;216001;", "4;1;9999999999;", "4;1;99999999999;", "4;1;100;0A0.0", "4;1;100;0A0.c", "4;1;100;0A0.b", "4;1;100;0A0", "4;1;100;0A0.0.0",
    "4;1;100;0Z0", "4;1;100;0a0.0", "4;1;100;A0.0", "4;1;100;00A0.0", "4;1;100;0A00.0", "4;1;100;0A0.00", "4;1;100;2sA0.0", "4;1;100;2rA0.0", "4;1;100;0T0", "4;1;100;0T1",
    "4;1;100;0T2r", "4;1;100;0T2s", "4;1;100;0N", "4;1;100;0N0", "4;1;100;0R2s", "4;1;100;0S0.0,0U0,1P0.0,1R0,0N", "4;1;100;0A0.1,,0N", "4;1;100;0A0.1,", "4;1;100;,0N",
    "4;1;100;0A0.1\n", "4;1;100;0A0.1\u2028", "4;1;100;0A\u00e90.1", "4;1;100;zzzzzzzA0.0", "4;1;100;zzzzzzzzA0.0", "4;1;100;0Szzzzzzz.0", "4;1;100;1A0.1,0A0.1,0A0.1,0A0.1,0A0.1,0A0.1",
    "4;1;100;0P2.4", "4;1;100;0P3.4", "4;1;100;0P2.5", "4;1;100;0S3.0", "4;1;100;0S4.0", "4;1;100;0U4", "4;1;100;0A3.0", "4;1;100;0A2.0", " 4;1;100;", "4;1;100; 0N", "4;1;1e2;",
  ];
  for (const t of hand) {
    codec.push(JSON.stringify({ kind: "decode", ...tryDecode(t) }));
    codec.push(JSON.stringify({ kind: "decode", ...tryDecode(t, small) }));
  }
  // A string fuzzer: small edits to real replays.
  const r = rng(424242);
  const alphabet = "0123456789abcxyzAPRSUTNQ;,. \n-";
  for (let k = 0; k < 3000 && sampleReplays.length; k++) {
    const base = sampleReplays[Math.floor(r() * sampleReplays.length)]!;
    let s = base.text;
    const edits = 1 + Math.floor(r() * 3);
    for (let e = 0; e < edits; e++) {
      const p = Math.floor(r() * (s.length + 1));
      const u = r();
      if (u < 0.3) s = s.slice(0, p) + s.slice(p + 1);
      else if (u < 0.6) s = s.slice(0, p) + alphabet[Math.floor(r() * alphabet.length)] + s.slice(p);
      else if (u < 0.85) s = s.slice(0, p) + alphabet[Math.floor(r() * alphabet.length)] + s.slice(p + 1);
      else {
        const toks = s.split(",");
        const i = Math.floor(r() * toks.length);
        toks.splice(i, 0, toks[Math.floor(r() * toks.length)]!);
        s = toks.join(",");
      }
    }
    codec.push(JSON.stringify({ kind: "decode", ...tryDecode(s, r() < 0.5 ? base.limits : undefined) }));
  }
  for (const s of sampleReplays) codec.push(JSON.stringify({ kind: "decode", ...tryDecode(s.text, s.limits) }));
  // Replays to write, some of them broken.
  const enc = (rep: Replay) => {
    try {
      return { kind: "encode", replay: rep, ok: true, text: encodeReplay(rep) };
    } catch (e) {
      if (!(e instanceof ReplayError)) throw e;
      return { kind: "encode", replay: rep, ok: false, code: e.code, message: e.message };
    }
  };
  const I = (inputs: Input[]) => inputs;
  const encCases: Replay[] = [
    { v: 4, seed: 1, ticks: 100, inputs: [] },
    { v: 4, seed: 7, ticks: 3000, inputs: I([{ tick: 0, kind: "assign", driftling: 0, skill: "guide" }, { tick: 40, kind: "post", node: 3, edge: 7 }, { tick: 40, kind: "nuke" }]) },
    { v: 3, seed: 1, ticks: 100, inputs: [] },
    { v: 4, seed: 4294967296, ticks: 100, inputs: [] },
    { v: 4, seed: 1, ticks: 78364164095, inputs: [] },
    { v: 4, seed: 1, ticks: 78364164096, inputs: [] },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 5, kind: "release", driftling: 1 }, { tick: 4, kind: "release", driftling: 1 }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 100, kind: "nuke" }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: -1, kind: "nuke" }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 3, kind: "rate", rate: 0 }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 3, kind: "rate", rate: 100 }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 3, kind: "rate", rate: 99 }, { tick: 3, kind: "unpost", node: 149 }, { tick: 99, kind: "point", driftling: 99, edge: 249 }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 3, kind: "post", node: -2, edge: 1 }]) },
    { v: 4, seed: 1, ticks: 100, inputs: I([{ tick: 3, kind: "assign", driftling: 0, skill: "raft" }]) },
  ];
  for (const e of encCases) codec.push(JSON.stringify(enc(e)));
  writeFileSync(join(out, "codec.jsonl"), codec.join("\n") + "\n");
  manifest.codec = codec.length;

  // Numbers as JavaScript writes them (String(n)), for the C# formatter.
  const nr = rng(99);
  const nums: [number, string][] = [];
  const special = [0, -0, 1, -1, 0.1, 0.2, 0.30000000000000004, 1e21, 1e-7, 1.5e-7, 123456789012345680000, 1e20, 999999999999999900000, 5e-324, 1.7976931348623157e308, 0.000001, 0.0000012345, 4294967296, 2 ** 53, 2 ** 53 + 2, -1e-7, 100, 1e300, 123.456, 0.5, 2.5, -2.5];
  for (const x of special) nums.push([x, String(x)]);
  for (let k = 0; k < 20000; k++) {
    const mag = Math.floor(nr() * 60) - 30;
    const x = (nr() - 0.5) * 10 ** mag;
    nums.push([x, String(x)]);
    const y = Math.round(nr() * 1e6) / 1024;
    nums.push([y, String(y)]);
  }
  writeFileSync(join(out, "numbers.json"), JSON.stringify(nums.map(([x, s]) => [Array.from(new Uint8Array(new Float64Array([x]).buffer)), s])) + "\n");
  manifest.numbers = nums.length;
}

// ─── Fuzzed specs: the real levels, mutated, through validate and compile ──

if (!only || args.includes("--specs")) {
  const fr = rng(777);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(fr() * a.length)]!;
  const bases = sources(true).filter((s) => s.kind !== "fixture").map((s) => parseSpec(readFileSync(join(root, s.file), "utf8")) as unknown as Record<string, unknown>);
  const KINDS = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "spirit", "bounce", "cart", "gust", "crumble", "gate", "door", "rune", "updraft", "tide", "lagoon", "teleport"];
  const randomValue = (names: string[]): unknown => {
    const u = fr();
    if (u < 0.08) return null;
    if (u < 0.14) return fr() < 0.5;
    if (u < 0.4) return pick([0, 1, -1, 2, 3, 5, 0.5, 1.5, 99, 100, 150, 201, -21, 41, 1800, 1e6, Math.round(fr() * 60 - 20), fr() * 40 - 10]);
    if (u < 0.65) return pick([...names, "", "nowhere", "walk", "tide", "guide", "constructor", "a-b", "x".repeat(30), "meadow", "cove", "full", "none"]);
    if (u < 0.8) return [Math.round(fr() * 60 - 10), Math.round(fr() * 60 - 10)];
    if (u < 0.88) return [fr() * 300 - 150, fr() * 10, fr() * 20];
    if (u < 0.94) return { at: [Math.round(fr() * 50), Math.round(fr() * 50)], h: Math.round(fr() * 6) };
    return [];
  };
  /** Every [parent, key] in a tree (objects and arrays). */
  const slots = (v: unknown, out: [Record<string, unknown> | unknown[], string | number][] = []) => {
    if (Array.isArray(v)) v.forEach((x, k) => { out.push([v, k]); slots(x, out); });
    else if (v && typeof v === "object") for (const k of Object.keys(v)) { out.push([v as Record<string, unknown>, k]); slots((v as Record<string, unknown>)[k], out); }
    return out;
  };
  const lines: string[] = [];
  for (let n = 0; n < 1500; n++) {
    const spec = JSON.parse(JSON.stringify(pick(bases))) as Record<string, unknown>;
    const names = Object.keys((spec.nodes as Record<string, unknown>) ?? {});
    const edits = 1 + Math.floor(fr() * 3);
    for (let e = 0; e < edits; e++) {
      const u = fr();
      const all = slots(spec);
      if (u < 0.3) {
        const [p, k] = pick(all);
        if (Array.isArray(p)) p.splice(k as number, 1);
        else delete p[k as string];
      } else if (u < 0.65) {
        const [p, k] = pick(all);
        (p as Record<string, unknown>)[k as string] = randomValue(names);
      } else if (u < 0.8 && Array.isArray(spec.edges) && spec.edges.length) {
        const edge = pick(spec.edges as Record<string, unknown>[]);
        if (edge && typeof edge === "object") edge.kind = pick(KINDS);
      } else if (u < 0.88 && spec.nodes && typeof spec.nodes === "object" && names.length) {
        const nodes = spec.nodes as Record<string, unknown>;
        const old = pick(names), nu = pick(["12", "0", "7", "zz", "renamed", old + "2"]);
        const copy: Record<string, unknown> = {};
        for (const k of Object.keys(nodes)) copy[k === old ? nu : k] = nodes[k];
        spec.nodes = copy;
      } else if (Array.isArray(spec.edges) && spec.edges.length) {
        const edges = spec.edges as unknown[];
        edges.push(JSON.parse(JSON.stringify(pick(edges))));
      }
    }
    const text = JSON.stringify(spec);
    const rec: Record<string, unknown> = { spec: text };
    try {
      const problems = validate(parseSpec(text));
      rec.problems = problems;
      if (errorsOf(problems).length === 0) {
        try {
          const c = compile(parseSpec(text));
          rec.level = JSON.stringify(c.level);
          rec.fingerprint = fingerprint(c.level);
          try {
            const sim = new PathSim(c.level, 1);
            while (!sim.finished && sim.tick < 1500) sim.step();
            rec.sim = { hash: sim.hash(), tick: sim.tick, saved: sim.stats.saved, dead: sim.stats.dead };
          } catch (e) {
            rec.simError = String((e as Error).message);
          }
        } catch (e) {
          rec.compileError = String((e as Error).message);
          rec.compileErrorType = (e as Error).name;
        }
      }
    } catch (e) {
      rec.validateError = String((e as Error).message);
    }
    lines.push(JSON.stringify(rec));
  }
  writeFileSync(join(out, "specs.jsonl"), lines.join("\n") + "\n");
  manifest.specs = lines.length;
}

// The campaign order (the C# list must agree).
manifest.campaign = CAMPAIGN3;
if (!only) writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`done: ${(manifest.levels as string[]).length} levels, ${totalRuns} runs`);
