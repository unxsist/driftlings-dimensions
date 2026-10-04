// Survey levels for the trailer through the studio (studio.mjs must be running): each level's
// opening view as a still, and its solution's events (when and where) as JSON.
//   node scripts/trailer/survey.mjs <outDir> <level> [level…]
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [out, ...levels] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const studio = (cmd, body) => fetch(`http://localhost:${process.env.STUDIO ?? 5299}/${cmd}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());

for (const lv of levels) {
  const t0 = Date.now();
  const o = await studio("open", { path: `/play.html?level=${lv}&cinema` });
  if (o.error) {
    console.log(lv, "open failed", o.error.slice(0, 300));
    continue;
  }
  await studio("step", { n: 10 });
  await studio("shot", { file: join(out, `${lv}.png`) });
  const d = await studio("runfile", { file: join(here, "page/discover.js"), arg: { ms: 100, maxTicks: 60 * 300, perKind: 3, limit: 80 } });
  writeFileSync(join(out, `${lv}.json`), JSON.stringify(d.r ?? d, null, 1));
  const r = d.r;
  console.log(lv, `${((Date.now() - t0) / 1000).toFixed(0)}s`, r ? `ticks ${r.ticks} saved ${r.saved}/${r.total} kinds: ${[...new Set(r.events.map((e) => e.t + (e.kind ? ":" + e.kind : "") + (e.skill ? ":" + e.skill : "")))].join(" ")}` : d.error?.slice(0, 200));
}
