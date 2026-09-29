// Bake the SDF scenes into the byte-exact terrain files the game and server load.
import { bake, serializeField, type SdfScene } from "@lr/field";
import { writeFileSync } from "node:fs";
import { meadowBrook } from "../src/meadowBrook";
import { tumbledownHollow } from "../src/tumbledownHollow";
import { echoMereEcho, echoMereNow } from "../src/echoMere";

const only = process.argv[2];
for (const [name, scene] of [["meadow-brook", meadowBrook], ["tumbledown-hollow", tumbledownHollow], ["echo-mere", echoMereNow], ["echo-mere-echo", echoMereEcho]] as [string, SdfScene][]) {
  if (only && only !== name) continue;
  const t0 = performance.now();
  const f = bake(scene);
  const bytes = serializeField(f);
  writeFileSync(new URL(`../baked/${name}.lrf`, import.meta.url), bytes);
  console.log(`${name}: ${(bytes.length / 1024).toFixed(0)} KB, hash ${f.hash().toString(16)}, ${Math.round(performance.now() - t0)} ms`);
}
