// How long verifying a run takes (what a server pays per submitted score): every campaign
// level's reference solution, recorded, encoded, decoded and verified.
//   cd packages/levels3 && bun scripts/verify-bench.ts      (or: pnpm run verify-bench)
import { readFileSync } from "node:fs";
import { SIM_VERSION, decodeReplay, encodeReplay, replayLimits, verifyReplay } from "@driftlings/pathsim";
import { CAMPAIGN3, compile, parseSpec, runPlan } from "../src";

const ROUNDS = 5;
let worst = 0, total = 0;
for (const name of CAMPAIGN3) {
  const c = compile(parseSpec(readFileSync(new URL(`../levels/${name}.level.json5`, import.meta.url), "utf8")));
  const { sim, inputs } = runPlan(c, c.spec.solution ?? []);
  const text = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs });
  // One warm-up run, then the timed ones.
  verifyReplay(c.level, decodeReplay(text, replayLimits(c.level)));
  const t0 = performance.now();
  for (let k = 0; k < ROUNDS; k++) verifyReplay(c.level, decodeReplay(text, replayLimits(c.level)));
  const ms = (performance.now() - t0) / ROUNDS;
  worst = Math.max(worst, ms);
  total += ms;
  console.log(`${name.padEnd(20)} ${String(sim.tick).padStart(6)} ticks  ${String(inputs.length).padStart(3)} inputs  ${String(text.length).padStart(4)} chars  ${ms.toFixed(1).padStart(6)} ms`);
}
console.log(`max ${worst.toFixed(1)} ms, mean ${(total / CAMPAIGN3.length).toFixed(1)} ms per verification`);
