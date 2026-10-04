// Turns clip-audit results into markdown tables: per state, the worst float and sink of the feet,
// how often a body is in rock and the worst of it, with the level and tick of each worst; and,
// given an earlier audit, before → after side by side.
//   node scripts/clip-report.mjs docs/clipping/before/audit.json > table.md
//   node scripts/clip-report.mjs docs/clipping/after/audit.json docs/clipping/before/audit.json > table.md
import { readFileSync } from "node:fs";

const [afterPath, beforePath] = process.argv.slice(2);
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const A = load(afterPath), B = beforePath ? load(beforePath) : null;

/** Every state's numbers over all levels and both runs (solution and idle). */
function byState(audit) {
  const out = {};
  for (const [name, l] of Object.entries(audit.levels)) for (const r of Object.values(l.runs)) for (const [c, s] of Object.entries(r.stats)) {
    const o = (out[c] ??= { n: 0, feetN: 0, over3: 0, over10: 0, bodyN: 0, bodyAny: 0, bodyHalf: 0, float: null, sink: null, body: null, wall: null, wallN: 0, wallOff: 0, levels: new Set() });
    o.n += s.n;
    o.feetN += s.feetN;
    o.over3 += s.over3;
    o.over10 += s.over10;
    o.bodyN += s.bodyN;
    o.bodyAny += s.bodyAny;
    o.bodyHalf += s.bodyHalf;
    o.wallN += s.wallN ?? 0;
    o.wallOff += s.wallOff ?? 0;
    o.levels.add(name);
    const keep = (k, better) => {
      if (s[k] && (!o[k] || better(s[k], o[k]))) o[k] = { ...s[k], level: name };
    };
    keep("float", (x, y) => x.v > y.v);
    keep("sink", (x, y) => x.v > y.v);
    keep("body", (x, y) => x.v > y.v || (x.v === y.v && x.deep > y.deep));
    keep("wall", (x, y) => Math.abs(x.v - 0.3) > Math.abs(y.v - 0.3));
  }
  return out;
}
const cm = (v) => (v === undefined || v === null ? "–" : `${(v * 100).toFixed(0)} cm`);
const pc = (a, b) => (b ? `${((a / b) * 100).toFixed(a && a / b < 0.01 ? 1 : 0)}%` : "–");
const where = (r) => (r ? ` <sub>${r.level} ${r.mode} t${r.tick}</sub>` : "");
const ORDER = ["WALK", "WALK@", "WALK:", "LAND", "GUIDE", "WAIT", "BUILD", "BASH", "DIG", "FALL", "FLOAT", "CLIMB", "LIFT", "SOAR", "BOUNCE", "GLIDE", "RIDE", "WARP", "WASH", "PADDLE"];
const rank = (c) => {
  const k = ORDER.findIndex((o) => c === o || (o.endsWith("@") || o.endsWith(":") ? c.startsWith(o) : c.startsWith(o + ":")));
  return (k < 0 ? 99 : k) * 100 + (c.length > 0 ? c.charCodeAt(c.length - 1) / 1000 : 0);
};
const a = byState(A), b = B ? byState(B) : null;
const cats = [...new Set([...Object.keys(a), ...Object.keys(b ?? {})])].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));

const lines = [];
lines.push("1 unit is a Driftling's height. Feet: how far the soles are drawn above (float) or below (sink) the surface under them, for states that stand on something. Body: fifteen points through the body and the top of the head; *in rock* is the share of samples with any of them inside solid terrain, *worst* the most of one body inside at once (and how deep).", "");
if (b) {
  lines.push("| State | Samples | Worst float before → after | Worst sink before → after | Feet off > 3 cm before → after | Body in rock before → after | Worst body before → after |", "|---|---:|---|---|---|---|---|");
  for (const c of cats) {
    const x = b[c], y = a[c];
    const f = (s, k) => (s?.[k] ? cm(s[k].v) : "–");
    const body = (s) => (s?.body ? `${Math.round(s.body.v * 100)}% (${cm(s.body.deep)})` : "–");
    lines.push(`| ${c} | ${y?.n ?? 0} | ${f(x, "float")} → **${f(y, "float")}** | ${f(x, "sink")} → **${f(y, "sink")}** | ${x ? pc(x.over3, x.feetN) : "–"} → **${y ? pc(y.over3, y.feetN) : "–"}** | ${x ? pc(x.bodyAny, x.bodyN) : "–"} → **${y ? pc(y.bodyAny, y.bodyN) : "–"}** | ${body(x)} → **${body(y)}** |`);
  }
} else {
  lines.push("| State | Samples | Worst float | Worst sink | Feet off > 3 cm | > 10 cm | Body in rock | Half a body in rock | Worst body |", "|---|---:|---|---|---:|---:|---:|---:|---|");
  for (const c of cats) {
    const s = a[c];
    lines.push(`| ${c} | ${s.n} | ${s.float ? cm(s.float.v) + where(s.float) : "–"} | ${s.sink ? cm(s.sink.v) + where(s.sink) : "–"} | ${pc(s.over3, s.feetN)} | ${pc(s.over10, s.feetN)} | ${pc(s.bodyAny, s.bodyN)} | ${pc(s.bodyHalf, s.bodyN)} | ${s.body ? `${Math.round(s.body.v * 100)}%, ${cm(s.body.deep)} deep${where(s.body)}` : "–"} |`);
  }
  const climb = a.CLIMB;
  if (climb?.wall) lines.push("", `Climbers: the rock face ahead of a climber's chest should be about 30 cm away (hands on it). Off by more than 15 cm in ${pc(climb.wallOff, climb.wallN)} of samples; worst ${cm(climb.wall.v)}${where(climb.wall)}.`);
}
// Per level: its worst moments.
lines.push("", "### Per level", "", "| Level | Worst sink | Worst float | Most of a body in rock |", "|---|---|---|---|");
for (const [name, l] of Object.entries(A.levels)) {
  let sink = null, float = null, body = null;
  for (const r of Object.values(l.runs)) for (const [c, s] of Object.entries(r.stats)) {
    if (s.sink && (!sink || s.sink.v > sink.v)) sink = { ...s.sink, c };
    if (s.float && (!float || s.float.v > float.v)) float = { ...s.float, c };
    if (s.body && (!body || s.body.v > body.v || (s.body.v === body.v && s.body.deep > body.deep))) body = { ...s.body, c };
  }
  const f = (r) => (r ? `${cm(r.v)} ${r.c} <sub>${r.mode} t${r.tick}</sub>` : "–");
  lines.push(`| ${name} | ${f(sink)} | ${f(float)} | ${body ? `${Math.round(body.v * 100)}% ${body.c} <sub>${body.mode} t${body.tick}</sub>` : "–"} |`);
}
console.log(lines.join("\n"));
