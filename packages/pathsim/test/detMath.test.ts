import { describe, expect, it } from "vitest";
import { bakeEdge, dcos, dhypot, dsin, fingerprint, isqrt, score3, type PathLevel, type Stats } from "../src";

describe("deterministic maths", () => {
  it("dsin follows Math.sin closely across many turns", () => {
    let worst = 0;
    for (let k = -20000; k <= 20000; k++) {
      const x = k * 0.0031;
      worst = Math.max(worst, Math.abs(dsin(x) - Math.sin(x)), Math.abs(dcos(x) - Math.cos(x)));
    }
    expect(worst).toBeLessThan(1e-9);
    expect(dsin(0)).toBe(0);
    expect(Math.abs(dsin(Math.PI / 2) - 1)).toBeLessThan(1e-10);
  });

  it("dhypot is the plain square root of the sum of squares", () => {
    expect(dhypot(3, 4)).toBe(5);
    expect(dhypot(1, 2, 2)).toBe(3);
    expect(dhypot()).toBe(0);
    expect(dhypot(0.1, 0.2, 0.3)).toBe(Math.sqrt(0.1 * 0.1 + 0.2 * 0.2 + 0.3 * 0.3));
  });

  it("isqrt is the exact integer square root", () => {
    for (let n = 0; n < 5000; n++) {
      const r = isqrt(n);
      expect(r * r <= n && (r + 1) * (r + 1) > n).toBe(true);
    }
    for (const n of [2 ** 52 - 1, 2 ** 52, 2 ** 53 - 1, 999999999999, 4503599761588224]) {
      const r = isqrt(n);
      expect(BigInt(r) * BigInt(r) <= BigInt(n)).toBe(true);
      expect(BigInt(r + 1) * BigInt(r + 1) > BigInt(n)).toBe(true);
    }
    expect(isqrt(-4)).toBe(0);
  });
});

function level(extra: Partial<PathLevel> = {}): PathLevel {
  return {
    id: "s", name: "S",
    nodes: [{ pos: [0, 0, 0] }, { pos: [6144, 0, 0], exit: true }],
    edges: [bakeEdge(0, 1, "walk", [[0, 0, 0], [3, 0, 1], [6, 0, 0]])],
    defaults: {}, entrance: { node: 0, edge: 0 },
    driftlings: 10, saveQuota: 5, releaseInterval: 60, skills: { guide: 2 }, timeLimit: 36000, parTime: 3600, stars: [9000, 12000],
    ...extra,
  };
}
const stats = (o: Partial<Stats>): Stats => ({ spawned: 10, saved: 0, dead: 0, skillsUsed: 0, exitTicks: [], linksOpened: 0, heroes: 0, collected: 0, routes: [0, 0, 0], ...o });

describe("integer score", () => {
  it("pays for speed in whole points, clamped to half and double", () => {
    const lv = level();
    const s = stats({ saved: 6, exitTicks: [0, 100, 200, 300, 400, 500], routes: [6, 0, 0] });
    expect(score3(lv, s, 3600, {}).time).toBe(0);
    expect(score3(lv, s, 1800, {}).time).toBe(6000);
    expect(score3(lv, s, 100, {}).time).toBe(6000);
    expect(score3(lv, s, 7200, {}).time).toBe(-3000);
    expect(score3(lv, s, 99999, {}).time).toBe(-3000);
    // 3600 / 2700 = 1.333…: 1333 thousandths.
    expect(score3(lv, s, 2700, {}).time).toBe(6 * 333);
    expect(score3(lv, s, 2700, {}).timeMult).toBe(1.333);
  });

  it("scores chains as 40 · chain^1.5, rounded", () => {
    const lv = level({ saveQuota: 1, driftlings: 100 });
    for (const n of [2, 3, 4, 7, 10, 25, 100]) {
      const t = Array.from({ length: n }, (_, k) => k * 10);
      const sc = score3(lv, stats({ saved: n, exitTicks: t, routes: [n, 0, 0] }), 3600, {});
      expect(sc.bestChain).toBe(n);
      expect(sc.technique).toBe(Math.round(40 * Math.pow(n, 1.5)));
    }
  });

  it("only ever produces whole numbers", () => {
    const lv = level();
    for (let ticks = 1; ticks < 20000; ticks += 37) {
      const sc = score3(lv, stats({ saved: 7, exitTicks: [5, 30, 90, 95, 96, 400, 401], routes: [5, 1, 1], collected: 1, linksOpened: 2 }), ticks, { guide: 1 });
      for (const v of [sc.total, sc.time, sc.technique, sc.route, sc.perfect, sc.base]) expect(Number.isInteger(v)).toBe(true);
    }
  });
});

describe("fingerprint", () => {
  it("is 16 hex digits, stable, and ignores names", () => {
    const a = fingerprint(level());
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprint(level())).toBe(a);
    expect(fingerprint(level({ id: "other", name: "Other", hint: "Go right" }))).toBe(a);
  });

  it("changes with anything that plays differently", () => {
    const a = fingerprint(level());
    const variants: Partial<PathLevel>[] = [
      { saveQuota: 6 }, { driftlings: 11 }, { skills: { guide: 3 } }, { skills: { guide: 2, floater: 1 } }, { releaseInterval: 61 },
      { parTime: 3601 }, { stars: [9000, 12001] }, { perfect: 9 }, { defaults: { 0: { 0: 0 } } }, { collectibles: [{ edge: 0, s: 100 }] },
      { nodes: [{ pos: [0, 0, 1] }, { pos: [6144, 0, 0], exit: true }] },
      { edges: [bakeEdge(0, 1, "walk", [[0, 0, 0], [3, 0, 1.01], [6, 0, 0]])] },
      { edges: [bakeEdge(0, 1, "walk", [[0, 0, 0], [3, 0, 1], [6, 0, 0]], { route: "hard" })] },
    ];
    const seen = new Set([a]);
    for (const v of variants) {
      const f = fingerprint(level(v));
      expect(seen.has(f)).toBe(false);
      seen.add(f);
    }
  });

  it("doesn't care how the object was built (key order, undefined fields)", () => {
    const lv = level();
    const shuffled = Object.fromEntries(Object.entries(lv).reverse()) as unknown as PathLevel;
    expect(fingerprint({ ...shuffled, perfect: undefined })).toBe(fingerprint(lv));
  });
});
