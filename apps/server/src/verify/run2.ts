import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deserializeField, type DensityField } from "@lr/field";
import { SIM2_VERSION, runReplay2, type Level2 } from "@lr/sim2";
import { CAMPAIGN2 } from "@lr/levels2";
import type { VerifyJob2, VerifyResult2 } from "./protocol";

/** v2 levels (continuous sim on baked terrain). The baked bytes are the same file the game ships. */
/** Every campaign level, straight from the campaign list: new levels need no server work. */
export const LEVELS2: Record<string, { level: Level2; file: string; spiritFile?: string }> = Object.fromEntries(
  CAMPAIGN2.map((c) => [c.level.id, { level: c.level, file: c.file, spiritFile: (c as { spiritFile?: string }).spiritFile }]),
);

const fields = new Map<string, DensityField>();
function load(file: string): DensityField {
  let f = fields.get(file);
  if (!f) {
    const url = import.meta.resolve(`@lr/levels2/baked/${file}`);
    f = deserializeField(new Uint8Array(readFileSync(fileURLToPath(url))));
    fields.set(file, f);
  }
  return f;
}

/** Pure sim v2 re-simulation; runs in a verify worker. */
export function verifyJob2(job: VerifyJob2): VerifyResult2 {
  const entry = LEVELS2[job.levelId];
  if (!entry) throw new Error(`Unknown v2 level "${job.levelId}"`);
  const { sim, score } = runReplay2(entry.level, load(entry.file), { simVersion: SIM2_VERSION, levelId: job.levelId, inputs: job.inputs, ticks: job.ticks, seed: job.seed ?? 1 }, entry.spiritFile ? load(entry.spiritFile) : null);
  return { saved: sim.stats.saved, timeTicks: sim.tick, score };
}
