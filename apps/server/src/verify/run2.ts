import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deserializeField, type DensityField } from "@lr/field";
import { SIM2_VERSION, runReplay2, type Level2 } from "@lr/sim2";
import { MEADOW_BROOK, TUMBLEDOWN_HOLLOW } from "@lr/levels2";
import type { VerifyJob2, VerifyResult2 } from "./protocol";

/** v2 levels (continuous sim on baked terrain). The baked bytes are the same file the game ships. */
export const LEVELS2: Record<string, { level: Level2; file: string }> = {
  [MEADOW_BROOK.id]: { level: MEADOW_BROOK, file: "meadow-brook.lrf" },
  [TUMBLEDOWN_HOLLOW.id]: { level: TUMBLEDOWN_HOLLOW, file: "tumbledown-hollow.lrf" },
};

const fields = new Map<string, DensityField>();
function fieldFor(id: string): DensityField {
  let f = fields.get(id);
  if (!f) {
    const url = import.meta.resolve(`@lr/levels2/baked/${LEVELS2[id]!.file}`);
    f = deserializeField(new Uint8Array(readFileSync(fileURLToPath(url))));
    fields.set(id, f);
  }
  return f;
}

/** Pure sim v2 re-simulation; runs in a verify worker. */
export function verifyJob2(job: VerifyJob2): VerifyResult2 {
  const entry = LEVELS2[job.levelId];
  if (!entry) throw new Error(`Unknown v2 level "${job.levelId}"`);
  const { sim, score } = runReplay2(entry.level, fieldFor(job.levelId), { simVersion: SIM2_VERSION, levelId: job.levelId, inputs: job.inputs, ticks: job.ticks });
  return { saved: sim.stats.saved, timeTicks: sim.tick, score };
}
