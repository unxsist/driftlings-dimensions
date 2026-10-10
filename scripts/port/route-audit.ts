// Which levels' path hints walk an edge both ways (the crowd's route there and back, or the
// route and a junction's ways overlapping): apps/api/node_modules/.bin/tsx scripts/port/route-audit.ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PathSim } from "../../packages/pathsim/src/index.ts";
import { compile, parseSpec } from "../../packages/levels3/src/index.ts";
import { Flow } from "../../apps/game/src/v2/path/flow.ts";

const dir = "packages/levels3/levels";
for (const f of readdirSync(dir).filter((f) => f.endsWith(".level.json5"))) {
  const spec = parseSpec(readFileSync(join(dir, f), "utf8"));
  let level;
  try { level = compile(spec).level; } catch (e) { console.log(f, "skipped", String(e).slice(0, 80)); continue; }
  const sim = new PathSim(level, 1);
  const flow = new Flow(level);
  const { legs, end } = flow.crowd(sim);
  const ways = new Map<number, number>();
  for (const l of legs) ways.set(l.edge, (ways.get(l.edge) ?? 0) | (l.dir > 0 ? 1 : 2));
  const both = [...ways.entries()].filter(([, w]) => w === 3).map(([e]) => e);
  console.log(`${f.padEnd(40)} ${end.padEnd(6)} legs ${String(legs.length).padStart(3)}  both-ways ${both.length ? both.join(",") : "-"}`);
}
