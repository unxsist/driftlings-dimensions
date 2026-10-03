/// <reference types="node" />
// A level designer's map: MAP=name[,name] pnpm vitest run packages/levels3/test/map.test.ts
// writes a top-down picture of each level's island (heights shaded, Coral Cove's water at low
// and high tide, paths and points) to $MAP_OUT (default /tmp) as <name>.ppm (skipped otherwise).
import { describe, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { BASE_Y, generate, parseSpec } from "../src";

const names = (process.env.MAP ?? "").split(",").filter(Boolean);
const out = process.env.MAP_OUT ?? "/tmp";

describe.skipIf(!names.length)("map", () => {
  for (const name of names) {
    it(name, () => {
      const file = name.startsWith("demo:") ? `../demos/${name.slice(5)}.demo.json5` : `../levels/${name}.level.json5`;
      const g = generate(parseSpec(readFileSync(new URL(file, import.meta.url), "utf8")));
      const t = g.terrain, S = 10;
      const W = Math.ceil(t.size[0] * S), H = Math.ceil(t.size[2] * S);
      const px = new Uint8Array(W * H * 3);
      // Water: each tide's bar (its lowest point) and lagoons' floor, as the renderer works them out.
      const bodies = g.level.edges.flatMap((E) => {
        if (E.kind !== "tide" && E.kind !== "lagoon") return [];
        const ys = E.pts.map((p) => p[1] / 1024);
        const bar = Math.min(...ys);
        const xs = E.pts.map((p) => p[0] / 1024), zs = E.pts.map((p) => p[2] / 1024);
        const box = [Math.min(...xs) - 10, Math.min(...zs) - 10, Math.max(...xs) + 10, Math.max(...zs) + 10];
        return [E.kind === "tide" ? { low: bar - 0.4, high: bar + 0.34, box } : { low: bar + 0.42, high: bar + 0.42, box }];
      });
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const x = (i + 0.5) / S, z = (j + 0.5) / S, h = t.heightAt(x, z), k = (j * W + i) * 3;
        if (Number.isNaN(h)) {
          px.set([60, 40, 70], k);
          continue;
        }
        const y = h - BASE_Y;
        // Sand shaded by height (every half unit a band), cliffs where it steps.
        const band = Math.floor(y * 2) % 2 === 0 ? 1 : 0.92;
        let c = [230 * band, 200 * band, 140 * band].map((v) => Math.max(0, Math.min(255, v + y * 14)));
        for (const b of bodies) {
          if (x < b.box[0]! || x > b.box[2]! || z < b.box[1]! || z > b.box[3]!) continue;
          if (h < b.low) c = [20, 140, 170];
          else if (h < b.high) c = [110, 210, 205];
        }
        const e = t.edgeAt(x, z);
        if (e > -1.1) c = c.map((v) => v * 0.7);
        px.set(c.map(Math.round), k);
      }
      // Paths and points.
      for (const E of g.level.edges) for (const p of E.pts) {
        const i = Math.floor((p[0] / 1024) * S), j = Math.floor((p[2] / 1024) * S);
        const col = E.kind === "tide" ? [255, 120, 90] : E.kind === "lagoon" ? [40, 60, 200] : E.kind === "drop" ? [200, 0, 0] : [120, 80, 40];
        if (i >= 0 && j >= 0 && i < W && j < H) px.set(col, (j * W + i) * 3);
      }
      for (const n of g.level.nodes) {
        const i = Math.floor((n.pos[0] / 1024) * S), j = Math.floor((n.pos[2] / 1024) * S);
        for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
          if (i + di >= 0 && j + dj >= 0 && i + di < W && j + dj < H) px.set(n.exit ? [255, 220, 0] : [30, 30, 30], ((j + dj) * W + i + di) * 3);
        }
      }
      writeFileSync(`${out}/${name.replace(":", "-")}.ppm`, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), Buffer.from(px)]));
    });
  }
});
