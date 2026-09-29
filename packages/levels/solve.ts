import { MEADOW } from "./src/meadow";
import { CLOCKWORK, GARDEN, MIRROR, STORM, TWISTS, VOID } from "./src/worlds2";
import { runSolution } from "./src/script";
const only = process.argv[2];
for (const d of [...MEADOW, ...CLOCKWORK, ...MIRROR, ...GARDEN, ...STORM, ...VOID, ...TWISTS]) {
  if (only && !d.level.id.startsWith(only)) continue;
  const { sim } = runSolution(d.level, d.solution);
  const L = sim.lem;
  const info: string[] = [];
  for (let i = 0; i < sim.stats.spawned; i++) if (L.state[i] !== 9) info.push(`${i}:s${L.state[i]}c${L.cause[i]}@${L.x[i]},${L.y[i]},${L.z[i]}g${L.gravity[i]}`);
  const ok = sim.stats.saved >= d.level.saveQuota ? "OK " : "BAD";
  console.log(ok, d.level.id.padEnd(10), `saved ${sim.stats.saved}/${d.level.lemmings} q${d.level.saveQuota} t${sim.tick} par${d.level.parTime} gems${sim.stats.gems} gold${sim.stats.golden}`, info.slice(0, 4).join(" "));
}
