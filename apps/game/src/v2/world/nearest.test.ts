import { describe, expect, it } from "vitest";
import { nearestOn } from "./nearest";

describe("nearestOn", () => {
  it("gives exactly what visiting every point gives", () => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // Paths: wandering lines of points, as the dressing's are.
    const pts: { x: number; z: number }[] = [];
    for (let line = 0; line < 6; line++) {
      let x = rnd() * 60, z = rnd() * 50;
      for (let k = 0; k < 120; k++) pts.push({ x: (x += (rnd() - 0.5) * 0.8), z: (z += (rnd() - 0.2) * 0.6) });
    }
    const near = nearestOn(pts);
    const slow = (x: number, z: number) => {
      let d = Infinity;
      for (const p of pts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
      return Math.sqrt(d);
    };
    for (let k = 0; k < 20000; k++) {
      // Inside the paths' bounds and well outside them.
      const x = rnd() * 120 - 30, z = rnd() * 110 - 30;
      expect(near(x, z)).toBe(slow(x, z));
    }
  });

  it("is far from nothing", () => {
    expect(nearestOn([])(1, 2)).toBe(Infinity);
  });
});
