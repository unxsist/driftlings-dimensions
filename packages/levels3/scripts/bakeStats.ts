// Bake and mesh every written level, as the game does, and report the time and size of each:
//   bun scripts/bakeStats.ts [name,name…]
import { bake, meshChunk } from "@driftlings/field";
import { readFileSync, readdirSync } from "node:fs";
import { generate, parseSpec } from "../src";

const only = process.argv[2]?.split(",");
const dir = new URL("../levels/", import.meta.url);
let tb = 0, tm = 0, tt = 0, tc = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".level.json5"))) {
  const name = f.replace(".level.json5", "");
  if (only && !only.includes(name)) continue;
  const t0 = performance.now();
  const g = generate(parseSpec(readFileSync(new URL(f, dir), "utf8")));
  const t1 = performance.now();
  let calls = 0;
  const sdf = g.scene.sdf;
  const field = bake({ ...g.scene, sdf: (x, y, z) => (calls++, sdf(x, y, z)) });
  const t2 = performance.now();
  let tris = 0;
  for (const ci of field.allChunks()) {
    if (field.quiet(ci)) continue;
    const e = field.extract(ci);
    tris += meshChunk(e.d, e.m, e.origin, e.size).indices.length / 3;
  }
  const t3 = performance.now();
  tb += t2 - t1;
  tm += t3 - t2;
  tt += tris;
  tc += calls;
  const size = `${g.terrain.size[0]}×${g.terrain.size[1]}×${g.terrain.size[2]}`;
  console.log(`${name.padEnd(20)} ${size.padEnd(10)} gen ${(t1 - t0).toFixed(0).padStart(4)} ms  bake ${(t2 - t1).toFixed(0).padStart(5)} ms  mesh ${(t3 - t2).toFixed(0).padStart(5)} ms  ${(tris / 1000).toFixed(1).padStart(6)}k tris  ${(calls / 1e6).toFixed(2)}M samples`);
}
console.log(`total bake ${tb.toFixed(0)} ms, mesh ${tm.toFixed(0)} ms, ${(tt / 1000).toFixed(0)}k tris, ${(tc / 1e6).toFixed(1)}M samples`);
