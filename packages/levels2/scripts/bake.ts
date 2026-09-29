// Bake the SDF scenes into the byte-exact terrain files the game and server load.
import { bake, serializeField } from "@lr/field";
import { writeFileSync } from "node:fs";
import { meadowBrook } from "../src/meadowBrook";

const t0 = performance.now();
const f = bake(meadowBrook);
const bytes = serializeField(f);
writeFileSync(new URL("../baked/meadow-brook.field.gz", import.meta.url), bytes);
console.log(`meadow-brook: ${(bytes.length / 1024).toFixed(0)} KB, hash ${f.hash().toString(16)}, ${Math.round(performance.now() - t0)} ms`);
