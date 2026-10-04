import type { Problem, World } from "@driftlings/net";
import type { GameRules, PreparedLevel, Replay, Verdict } from "./game";

/**
 * A stand-in for the real game rules: the route tests use it (fast, and with outcomes chosen at
 * will), and `GAME_RULES=fake` runs the dev server on it. Nothing is simulated: a fake replay
 * simply states its outcome, `fake1:<seed>:<ticks>:<saved>` (with `:cut` on the end, a run that
 * stops before the level is over), and the "verifier" scores that deterministically. Never run a
 * public server on it: anyone could claim any score.
 */

export interface FakeLevel {
  id: string;
  driftlings: number;
  quota: number;
  maxTicks: number;
  nodes: string[];
  edges: number;
}

const REPLAY = /^fake1:(\d{1,3}):(\d{1,7}):(\d{1,3})(:cut)?$/;

/** A fake replay string (`cut`: one that stops before the level is over). */
export const fakeReplay = (o: { seed?: number; ticks: number; saved: number; cut?: boolean }) => `fake1:${o.seed ?? 1}:${o.ticks}:${o.saved}${o.cut ? ":cut" : ""}`;

/** The score the fake verifier gives: saves, plus a bonus for speed. */
export function fakeScore(level: FakeLevel, ticks: number, saved: number): number {
  return saved * 1000 + Math.max(0, Math.floor((level.maxTicks - ticks) / 10));
}

function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) {
    h ^= text.charCodeAt(k);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function compileFake(spec: unknown): PreparedLevel {
  const s = obj(spec);
  const nodes = obj(s.nodes);
  const names = Object.keys(nodes);
  if (!names.length) throw new Error("no nodes");
  const level: FakeLevel = {
    id: String(s.id ?? "level"),
    driftlings: Number(s.driftlings) || 1,
    quota: Number(s.quota) || 1,
    maxTicks: Math.round(Math.max(Number(s.time) || 0, 600) * 60),
    nodes: names,
    edges: Array.isArray(s.edges) ? s.edges.length : 0,
  };
  return { level, fingerprint: fnv(JSON.stringify(level)) };
}

/** Three tiny campaign levels, keyed like the real files (two in the Meadow, one in the Crystal Caverns). */
export const FAKE_CAMPAIGN: Record<string, unknown> = {
  "first-steps": fakeSpec({ id: "v3-first-steps", name: "First Steps" }),
  "mind-the-gap": fakeSpec({ id: "v3-mind-the-gap", name: "Mind the Gap", quota: 6 }),
  "glimmer-mine": fakeSpec({ id: "v3-glimmer-mine", name: "Glimmer Mine", world: "crystal" }),
};

/** A small valid level spec (the shape of levels3's `LevelSpec`). */
export function fakeSpec(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "my-island",
    name: "Mossy Hollow",
    world: "meadow",
    hint: "Point the way home.",
    driftlings: 8,
    quota: 5,
    release: 2.2,
    time: 180,
    par: 45,
    stars: [5500, 7000],
    skills: { guide: 1 },
    nodes: {
      start: { at: [8, 22], h: 0, entrance: true },
      fork: { at: [19, 22], h: 0 },
      home: { at: [36, 26], h: 0.5, exit: true },
    },
    edges: [
      { from: "start", to: "fork" },
      { from: "fork", to: "home" },
    ],
    meta: { about: "A gentle first island." },
    ...over,
  };
}

export function fakeGame(o: { simVersion?: string } = {}): GameRules {
  const campaign = new Map<string, PreparedLevel>();
  return {
    label: "fake",
    simVersion: o.simVersion ?? "fake-1",
    campaignKeys: Object.keys(FAKE_CAMPAIGN),
    campaignLevel(file) {
      const spec = FAKE_CAMPAIGN[file];
      if (!spec) return null;
      if (!campaign.has(file)) campaign.set(file, compileFake(spec));
      return campaign.get(file)!;
    },
    campaignInfo(file) {
      const spec = obj(FAKE_CAMPAIGN[file]);
      if (!FAKE_CAMPAIGN[file]) return null;
      const stars = Array.isArray(spec.stars) ? spec.stars.map(Number) : [5500, 7000];
      return { world: String(spec.world ?? "meadow") as World, name: String(spec.name ?? file), stars: [stars[0] ?? 5500, stars[1] ?? 7000] };
    },
    decodeReplay(text, level): Replay {
      const m = REPLAY.exec(text);
      if (!m) throw new Error("not a replay");
      if (Number(m[2]) > (level as FakeLevel).maxTicks * 2) throw new Error("too long");
      return { v: 1, seed: Number(m[1]), ticks: Number(m[2]), inputs: [{ saved: Number(m[3]), cut: !!m[4] }] };
    },
    verify(level, replay): Verdict {
      const l = level as FakeLevel;
      const { saved: claimed, cut } = replay.inputs[0] as { saved: number; cut: boolean };
      const saved = Math.min(claimed, l.driftlings);
      const score = fakeScore(l, replay.ticks, saved);
      return { saved, dead: l.driftlings - saved, ticks: replay.ticks, complete: !cut, score, stars: saved >= l.quota ? 1 : 0, passed: saved >= l.quota, hash: fnv(`${replay.ticks}:${saved}`) };
    },
    carryOver(text) {
      // Fake replays carry no version: they read the same under any.
      return REPLAY.test(text) ? text : null;
    },
    limits(level) {
      const l = level as FakeLevel;
      return { maxTicks: l.maxTicks, quota: l.quota };
    },
    validate(spec): Problem[] {
      const nodes = obj(obj(spec).nodes);
      const exits = Object.entries(nodes).filter(([, n]) => obj(n).exit).map(([k]) => k);
      const entrances = Object.values(nodes).filter((n) => obj(n).entrance).length;
      const out: Problem[] = [];
      if (exits.length !== 1) out.push({ code: "one_exit", level: "error", text: "An island needs exactly one home." });
      if (entrances !== 1) out.push({ code: "one_entrance", level: "error", text: "An island needs exactly one portal." });
      if (!obj(spec).hint) out.push({ code: "no_hint", level: "info", text: "A hint helps players get started." });
      return out;
    },
    compile: compileFake,
  };
}
