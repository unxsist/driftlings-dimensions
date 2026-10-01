// Bake every written level into the terrain file the game loads: `bun scripts/bake.ts [name]`.
import { bake, serializeField } from "@driftlings/field";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { generate, parseSpec } from "../src";

const only = process.argv[2];
const dir = new URL("../levels/", import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".level.json5"))) {
  const name = f.replace(".level.json5", "");
  if (only && name !== only) continue;
  const t0 = performance.now();
  const g = generate(parseSpec(readFileSync(new URL(f, dir), "utf8")));
  const t1 = performance.now();
  const field = bake(g.scene);
  const bytes = serializeField(field);
  writeFileSync(new URL(`../baked/${name}.lrf`, import.meta.url), bytes);
  console.log(`${name}: ${g.terrain.size.join("×")}, gen ${(t1 - t0).toFixed(0)} ms, bake ${(performance.now() - t1).toFixed(0)} ms, ${(bytes.length / 1024).toFixed(0)} KB, hash ${field.hash().toString(16)}`);
}
