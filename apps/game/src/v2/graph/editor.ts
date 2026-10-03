import "./editor.css";
import { LState, PathSim, score3, type EdgeKind } from "@driftlings/pathsim";
import { BASE_Y, generate, parseSpec, runPlan, stringifySpec, type EdgeSpec, type Generated, type LevelSpec, type NodeSpec } from "@driftlings/levels3";
import { allLevelFiles, levelText } from "../path/levelWorld";
import { ICONS, disc, loadFonts, plain, type FeltColor } from "../ui/kit";
import { SAVE_PREFIX, migrateSaves } from "../ui/saves";

/**
 * The level editor: a top-down map of a level (the island the generator grows under it) that
 * you shape with a handful of tools —
 *
 *   V  Select   click to pick, drag to move; drag a path to bend it
 *   P  Path     click to start (on a point or open ground), click to bend, click a point to join
 *   L  Links    pick a kind (bridge, tunnel, drop…), then click paths to make them that
 *   J  Ways     at a junction, click the way it should send people when nobody guides them
 *   H  Height   click a point to raise it, Shift-click (or right-click) to lower it
 *   E  Erase    click a point, a path or a bend to remove it
 *
 * Undo/redo, a draft kept as you go, a live list of problems (and how the level plays left
 * alone and with its reference solution), a help sheet on "?".
 */
loadFonts();

type Tool = "select" | "path" | "link" | "way" | "height" | "erase";
type Hit = { kind: "node"; name: string } | { kind: "edge"; index: number; at: [number, number]; t: number } | { kind: "via"; index: number; k: number } | null;
type Sel = { kind: "node"; name: string } | { kind: "edge"; index: number } | null;

const KINDS: { id: EdgeKind; name: string; color: string; what: string }[] = [
  { id: "walk", name: "path", color: "#7a5c3e", what: "An ordinary path: everyone walks it." },
  { id: "bridge", name: "bridge", color: "#c9814f", what: "A gap: closed until a builder lays planks over it." },
  { id: "tunnel", name: "tunnel", color: "#8f7fd0", what: "A rock wall: closed until a basher tunnels through." },
  { id: "dig", name: "dig", color: "#4f8fc9", what: "A soft floor: a digger digs down it (one way, from → to)." },
  { id: "blast", name: "blast", color: "#e0685a", what: "A crumbly wall: a bomber going off near it blasts it open." },
  { id: "drop", name: "drop", color: "#e67d95", what: "Over a cliff (one way): high drops need an umbrella." },
  { id: "climb", name: "climb", color: "#4fa56e", what: "Up a wall (one way): only climbers take it." },
  { id: "lift", name: "lift", color: "#5fb8cc", what: "A column of light (one way): wisps float up it — or anyone, with a float stone." },
  { id: "spirit", name: "spirit glass", color: "#7fc8e8", what: "A spirit-glass bridge: faint until a lantern-bearer walks onto it, then solid for everyone." },
  { id: "bounce", name: "bounce", color: "#35c7b6", what: "A bounce mushroom (one way): throws everyone up to the higher end." },
  { id: "cart", name: "mine cart", color: "#8c8f96", what: "A mine-cart ride (one way): quick." },
  { id: "gust", name: "gust", color: "#c9d9ec", what: "A wind current across a gap (one way): only driftlings with an umbrella glide over." },
  { id: "crumble", name: "crumbling", color: "#d08a5e", what: "An old plank bridge over a gap: it holds a few crossings, then falls away behind the last." },
  { id: "gate", name: "gate", color: "#d9b25a", what: "A garden gate: open only while a guide stands on its switch point." },
  { id: "door", name: "crystal door", color: "#b48cf2", what: "A crystal door: open only while the light point powering it is lit." },
  { id: "rune", name: "runes", color: "#8c7cf0", what: "Teleport runes: anyone warps across in a moment (powered ones only while lit)." },
  { id: "updraft", name: "updraft", color: "#a9d8f0", what: "A rising wind (one way, up): only driftlings with a kite ride it." },
  { id: "tide", name: "tide", color: "#5fd8cc", what: "A sandbar the sea floods and drains: dry, anyone walks it; flooded, they wait (rafts paddle over)." },
  { id: "lagoon", name: "lagoon", color: "#2aa8c8", what: "Deep water: only driftlings with a raft paddle across." },
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<EdgeKind, (typeof KINDS)[number]>;
const ONE_WAY: EdgeKind[] = ["drop", "dig", "climb", "lift", "bounce", "cart", "gust", "updraft"];
const TOOLS: { id: Tool; key: string; name: string; icon: string; color: string; felt: FeltColor; help: string }[] = [
  { id: "select", key: "V", name: "Select & move", icon: '<path d="M5 3l14 8-6 2-2 6z"/>', color: "#efe3cc", felt: "cream" as FeltColor, help: "Click to pick · drag points and bends to move them · drag a path to bend it · drag the ground to pan" },
  { id: "path", key: "P", name: "Draw paths", icon: '<path d="M4 19c4-8 8 2 16-12"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="7" r="1.8"/>', color: "#a8c48a", felt: "sage" as FeltColor, help: "Click a point or the ground to start · click to bend · click a point to join (keep going from there) · double-click to end at a new point · Esc stops" },
  { id: "link", key: "L", name: "Paint links", icon: '<path d="M3 15c4-4 14-4 18 0"/><path d="M6 12.5v5M10 11v7M14 11v7M18 12.5v5"/>', color: "#e9a77f", felt: "peach" as FeltColor, help: "Pick a kind above, then click paths to make them that kind · Shift-click flips a one-way link" },
  { id: "way", key: "J", name: "Junction ways", icon: '<path d="M12 21V11"/><path d="M12 11L6 4M12 11l6-7"/><path d="M15 4h3v3"/>', color: "#e8cc7c", felt: "butter" as FeltColor, help: "Point near a junction · click the path it should send people along when nobody guides them" },
  { id: "height", key: "H", name: "Heights", icon: '<path d="M4 20h16"/><path d="M7 20V12l5-7 5 7v8"/><path d="M12 9v6M9.5 11.5L12 9l2.5 2.5"/>', color: "#9bbfd9", felt: "sky" as FeltColor, help: "Click a point to raise it · Shift-click or right-click to lower · scroll over a point to nudge" },
  { id: "erase", key: "E", name: "Erase", icon: '<path d="M4 16l8-8 6 6-5 5H8z"/><path d="M13 19h7"/>', color: "#e8a6b4", felt: "pink" as FeltColor, help: "Click a point, a path or a bend to remove it" },
];

// ─── State ──────────────────────────────────────────────────────────────────
const q = new URLSearchParams(location.search);
let name = q.get("file") ?? allLevelFiles()[0]!;
let spec: LevelSpec;
let fileText = "";
let gen: Generated | null = null;
let heightImg: HTMLCanvasElement | null = null;
let flow = { idle: [] as [number, number][], sol: [] as [number, number][] };
let show = { idle: true, sol: false };
let tool: Tool = "select";
let paint: EdgeKind = "bridge";
let sel: Sel = null;
let hover: Hit = null;
let draft: { from: string; pts: [number, number][] } | null = null;
let mouseW: [number, number] = [0, 0];
let dirty = false;
let undo: string[] = [], redo: string[] = [];
let problems: { tone: "bad" | "warn" | "ok" | "info"; text: string; sel?: Sel }[] = [];
let testLine = "";
const view = { s: 12, ox: 0, oz: 0 };

// ─── Layout ─────────────────────────────────────────────────────────────────
const app = document.createElement("div");
app.className = "ed lf";
app.innerHTML = `
  <header class="top sp-rail">
    <h1>Level editor</h1>
    <select id="file" aria-label="Level file"></select>
    <button class="sp-pill stone" id="new">${plain(ICONS.plus)} new</button>
    <span class="dirty" id="dirty"></span>
    <span class="sp"></span>
    <button class="sp-pill stone" id="undo" title="Undo (⌘Z)">${plain(ICONS.back)} undo</button>
    <button class="sp-pill stone" id="redo" title="Redo (⇧⌘Z)">redo ${plain('<path d="M14 6l6 6-6 6"/><path d="M20 12H4"/>')}</button>
    <button class="sp-pill stone" id="fit" title="Fit the island (F)">${plain(ICONS.eye)} fit</button>
    <button class="sp-pill sage" id="save" title="Save (⌘S)">${plain(ICONS.check)} save</button>
    <button class="sp-pill peach" id="play" title="Save and play">${plain(ICONS.play)} play</button>
    <button class="sp-pill lilac" id="help" title="Help (?)">?</button>
  </header>
  <nav class="tools sp-rail">${TOOLS.map((t) => `<button class="tool" data-tool="${t.id}" style="background-image:${disc(t.felt)}" aria-label="${t.name}">${plain(t.icon, "#4a3526", 2.2)}<span class="k">${t.key}</span><span class="tt">${t.name} (${t.key})</span></button>`).join("")}<span class="gap"></span></nav>
  <main>
    <canvas id="cv"></canvas>
    <div class="palette" id="palette" hidden>${KINDS.map((k) => `<button class="sp-pill cream" data-kind="${k.id}" style="--k:${k.color}"><i></i>${k.name}</button>`).join("")}</div>
    <div class="flows"><button class="sp-pill cream" id="fIdle"><i style="background:#d63c3c"></i>left alone</button><button class="sp-pill cream" id="fSol"><i style="background:#1e8c46"></i>solution</button></div>
    <div id="banner"></div>
  </main>
  <aside class="inspect" id="inspect"></aside>
  <footer class="status"><b id="toolName"></b><span id="toolHelp"></span><span class="msg" id="msg"></span></footer>`;
document.body.appendChild(app);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>("cv");
const ctx = cv.getContext("2d")!;

// ─── Loading, saving, drafts ────────────────────────────────────────────────
migrateSaves();
const draftKey = (n: string) => `${SAVE_PREFIX}editor.draft.${n}`;
function fillFiles() {
  const files = allLevelFiles();
  if (!files.includes(name)) files.push(name);
  $<HTMLSelectElement>("file").innerHTML = files.map((f) => `<option ${f === name ? "selected" : ""}>${f}</option>`).join("");
}
function load(n: string, text?: string) {
  name = n;
  history.replaceState(null, "", `?file=${n}`);
  fileText = text ?? levelText(n);
  spec = parseSpec(fileText);
  dirty = false;
  undo = [];
  redo = [];
  sel = null;
  draft = null;
  fillFiles();
  rebuild();
  fit();
  offerDraft();
}
function offerDraft() {
  const b = $("banner");
  b.innerHTML = "";
  let d: { text: string; t: number } | null = null;
  try {
    d = JSON.parse(localStorage.getItem(draftKey(name)) ?? "null");
  } catch {
    d = null;
  }
  if (!d || d.text === stringifySpec(spec)) return;
  b.innerHTML = `<div class="banner sp-pill butter">An unsaved draft of this level from ${new Date(d.t).toLocaleString()} <button id="dRestore">restore it</button><button id="dDrop">throw it away</button></div>`;
  $<HTMLButtonElement>("dRestore").onclick = () => {
    mutate(() => (spec = parseSpec(d!.text)));
    b.innerHTML = "";
  };
  $<HTMLButtonElement>("dDrop").onclick = () => {
    localStorage.removeItem(draftKey(name));
    b.innerHTML = "";
  };
}
async function save(): Promise<boolean> {
  const text = `// ${spec.name} — edited in the level editor.\n${stringifySpec(spec)}\n`;
  const r = await fetch(`/__levels/save?name=${encodeURIComponent(name)}`, { method: "POST", body: text });
  message(r.ok ? `saved ${name}.level.json5` : `couldn't save (${r.status})`, !r.ok);
  if (r.ok) {
    dirty = false;
    fileText = text;
    try {
      localStorage.removeItem(draftKey(name));
    } catch {
      /* ignore */
    }
    chrome();
  }
  return r.ok;
}
function message(t: string, bad = false) {
  const m = $("msg");
  m.textContent = t;
  m.className = bad ? "msg bad" : "msg";
}

/** Every change goes through here: undo point, the change, regenerate, keep a draft. */
function mutate(f: () => void) {
  undo.push(JSON.stringify(spec));
  if (undo.length > 200) undo.shift();
  redo = [];
  f();
  changed();
}
function changed() {
  dirty = true;
  try {
    localStorage.setItem(draftKey(name), JSON.stringify({ text: stringifySpec(spec), t: Date.now() }));
  } catch {
    /* ignore */
  }
  rebuildSoon();
}
function doUndo() {
  const s = undo.pop();
  if (!s) return;
  redo.push(JSON.stringify(spec));
  spec = JSON.parse(s);
  sel = null;
  changed();
}
function doRedo() {
  const s = redo.pop();
  if (!s) return;
  undo.push(JSON.stringify(spec));
  spec = JSON.parse(s);
  sel = null;
  changed();
}

let rebuildTimer = 0;
function rebuildSoon() {
  clearTimeout(rebuildTimer);
  draw();
  chrome();
  rebuildTimer = window.setTimeout(rebuild, 140);
}

/** Regenerate from the spec, refresh the map, the flows, the problems and the panel. */
function rebuild() {
  problems = [];
  try {
    gen = generate(spec);
    heightImg = drawHeights(gen);
    test();
  } catch (e) {
    gen = null;
    problems.push({ tone: "bad", text: `Can't build it yet: ${(e as Error).message.replace(/^[^:]*: /, "")}` });
  }
  check();
  panel();
  chrome();
  draw();
}

// ─── Checks: the problems list and a test run ───────────────────────────────
function degree(n: string) {
  return spec.edges.filter((e) => e.from === n || e.to === n).length;
}
function check() {
  const names = Object.keys(spec.nodes);
  const ents = names.filter((n) => spec.nodes[n]!.entrance);
  const exits = names.filter((n) => spec.nodes[n]!.exit);
  if (ents.length === 0) problems.push({ tone: "bad", text: "No entrance yet — pick a point and make it the entrance." });
  if (ents.length > 1) problems.push({ tone: "bad", text: `${ents.length} entrances — only one portal per level.`, sel: { kind: "node", name: ents[1]! } });
  if (exits.length === 0) problems.push({ tone: "bad", text: "No way home yet — pick a point and make it a way home." });
  for (const n of names) if (degree(n) === 0) problems.push({ tone: "warn", text: `“${n}” isn't on any path.`, sel: { kind: "node", name: n } });
  for (const n of names) {
    if (degree(n) < 3 || (spec.defaults ?? []).some((d) => d.node === n)) continue;
    problems.push({ tone: "info", text: `Junction “${n}” has no default way set — unguided driftlings go straightest (J sets one).`, sel: { kind: "node", name: n } });
  }
  if (!problems.some((p) => p.tone === "bad" || p.tone === "warn")) problems.unshift({ tone: "ok", text: "Looks playable." });
}
function test() {
  if (!gen) return;
  const trace = (sim: PathSim, out: [number, number][]) => {
    for (let i = 0; i < sim.stats.spawned; i++) {
      const s = sim.lem.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED) continue;
      const p = sim.posOf(i);
      out.push([p[0] / 1024, p[2] / 1024]);
    }
  };
  const idle: [number, number][] = [], sol: [number, number][] = [];
  const a = new PathSim(gen.level, 1);
  while (!a.finished && a.tick < 9000) {
    a.step();
    if (a.tick % 12 === 0) trace(a, idle);
  }
  const L = gen.level;
  if (a.stats.saved >= L.saveQuota) problems.push({ tone: "bad", text: `Too easy: left alone, ${a.stats.saved} of ${L.driftlings} get home (${L.saveQuota} needed).` });
  let solLine = "no reference solution yet";
  if (spec.solution?.length) {
    const b = runPlan(gen.compiled, spec.solution);
    const r = new PathSim(L, 1);
    for (const inp of b.inputs) r.push(inp);
    while (!r.finished && r.tick < 12000) {
      r.step();
      if (r.tick % 12 === 0) trace(r, sol);
    }
    const sc = score3(L, b.sim.stats, b.sim.tick, b.sim.skills);
    solLine = `solution: ${b.sim.stats.saved}/${L.driftlings} home, ${"★".repeat(sc.stars)}${"☆".repeat(3 - sc.stars)} (${sc.total.toLocaleString()})`;
    if (b.sim.stats.saved < L.saveQuota) problems.push({ tone: "bad", text: `The reference solution only brings ${b.sim.stats.saved} home (${L.saveQuota} needed).` });
    else if (sc.stars < 3) problems.push({ tone: "warn", text: `The reference solution earns ${sc.stars} star${sc.stars === 1 ? "" : "s"} — lower the star scores, or improve it.` });
  } else problems.push({ tone: "info", text: "No reference solution yet (add one in the level file)." });
  flow = { idle, sol };
  testLine = `left alone: ${a.stats.saved} home, ${a.stats.dead} lost · ${solLine}`;
}

// ─── The map ────────────────────────────────────────────────────────────────
const toS = (x: number, z: number): [number, number] => [(x - view.ox) * view.s, (z - view.oz) * view.s];
const toW = (px: number, py: number): [number, number] => [px / view.s + view.ox, py / view.s + view.oz];
const snap = (v: number) => Math.round(v * 2) / 2;
const clampB = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

function drawHeights(g: Generated): HTMLCanvasElement {
  const t = g.terrain, c = document.createElement("canvas");
  c.width = t.nx;
  c.height = t.nz;
  const cx = c.getContext("2d")!, img = cx.createImageData(t.nx, t.nz);
  for (let z = 0; z < t.nz; z++) for (let x = 0; x < t.nx; x++) {
    const k = z * t.nx + x, h = t.h[k]!, o = k * 4;
    if (Number.isNaN(h)) {
      img.data.set([226, 216, 236, 255], o);
      continue;
    }
    const tier = (h - BASE_Y) / 10;
    const hx = t.h[k + 1] ?? h, hz = t.h[k + t.nx] ?? h;
    const sh = Number.isNaN(hx) || Number.isNaN(hz) ? 0 : Math.max(-1, Math.min(1, (h - hx + h - hz) * 1.2));
    const cliff = Math.abs(h - (Number.isNaN(hx) ? h : hx)) > 0.9 || Math.abs(h - (Number.isNaN(hz) ? h : hz)) > 0.9;
    const base = cliff ? [150, 118, 88] : [128 - tier * 50, 178 + tier * 28, 100 - tier * 20];
    img.data.set([clampB(base[0]! + sh * 30), clampB(base[1]! + sh * 30), clampB(base[2]! + sh * 25), 255], o);
  }
  cx.putImageData(img, 0, 0);
  return c;
}

function fit() {
  const r = cv.getBoundingClientRect();
  const size = gen?.terrain.size ?? [60, 0, 50];
  view.s = Math.min(r.width / size[0], r.height / size[2]) * 0.92;
  view.ox = size[0] / 2 - r.width / 2 / view.s;
  view.oz = size[2] / 2 - r.height / 2 / view.s;
  draw();
}

/** A path's points in world x/z (from the generator when it's there, else straight via its bends). */
function edgePts(k: number): [number, number][] {
  const g = gen?.compiled.edges[k];
  if (g && g.from === spec.edges[k]!.from && g.to === spec.edges[k]!.to) return g.pts.map((p) => [p[0], p[2]]);
  const e = spec.edges[k]!, a = spec.nodes[e.from], b = spec.nodes[e.to];
  if (!a || !b) return [];
  return [a.at, ...(e.via ?? []).map((v) => [v[0], v[1]] as [number, number]), b.at];
}

function draw() {
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  cv.width = r.width * dpr;
  cv.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#e2d8ec";
  ctx.fillRect(0, 0, r.width, r.height);
  if (heightImg && gen) {
    ctx.imageSmoothingEnabled = false;
    const [x0, y0] = toS(0, 0);
    ctx.drawImage(heightImg, x0, y0, gen.terrain.nx * 0.25 * view.s, gen.terrain.nz * 0.25 * view.s);
  }
  // Paths.
  spec.edges.forEach((e, k) => {
    const pts = edgePts(k);
    if (pts.length < 2) return;
    const kind = e.kind ?? "walk";
    const on = sel?.kind === "edge" && sel.index === k;
    const hot = hover?.kind === "edge" && hover.index === k && tool !== "path";
    const line = (w: number, col: string, dash: number[] = []) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.setLineDash(dash);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      pts.forEach(([x, z], i) => (i ? ctx.lineTo(...toS(x, z)) : ctx.moveTo(...toS(x, z))));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (on || hot) line(on ? 13 : 11, on ? "rgba(255,214,120,0.95)" : "rgba(255,240,200,0.8)");
    line(6.5, "rgba(255,248,236,0.9)");
    line(4, KIND[kind].color, kind === "walk" ? [] : kind === "bridge" ? [9, 5] : kind === "dig" ? [3, 4] : [12, 5]);
    // One-way links: an arrowhead in the middle; the kind's name beside it.
    const m = Math.floor(pts.length / 2), a = pts[Math.max(0, m - 1)]!, b = pts[Math.min(pts.length - 1, m + 1)]!;
    if (ONE_WAY.includes(kind)) arrowHead(toS(...a), toS(...b), KIND[kind].color, 9);
    if (kind !== "walk" || e.route === "hard" || e.route === "secret") {
      const [px, py] = toS(...pts[m]!);
      label(px + 8, py - 8, [kind !== "walk" ? KIND[kind].name + (e.stone ? " (stone)" : "") : "", e.route === "hard" || e.route === "secret" ? e.route : ""].filter(Boolean).join(" · "), KIND[kind].color);
    }
    // Bends (in Select, or when this path is picked).
    if (tool === "select" || on) (e.via ?? []).forEach((v, j) => {
      const [px, py] = toS(v[0], v[1]);
      const hv = hover?.kind === "via" && hover.index === k && hover.k === j;
      ctx.fillStyle = hv ? "#ffe2a0" : "#fffaf0";
      ctx.strokeStyle = "#5a4230";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, hv ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  });
  // Flows.
  const dots = (pts: [number, number][], col: string) => {
    ctx.fillStyle = col;
    for (const [x, z] of pts) {
      const [px, py] = toS(x, z);
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
    }
  };
  if (show.idle) dots(flow.idle, "rgba(214,60,60,0.5)");
  if (show.sol) dots(flow.sol, "rgba(30,140,70,0.5)");
  // Junction defaults: a gold arrow along each default way out.
  for (const d of spec.defaults ?? []) {
    const n = spec.nodes[d.node];
    const k = spec.edges.findIndex((e) => (e.from === d.node && e.to === d.to) || (e.to === d.node && e.from === d.to) || e.name === d.to);
    if (!n || k < 0) continue;
    const pts = spec.edges[k]!.from === d.node ? edgePts(k) : [...edgePts(k)].reverse();
    const p = pts[Math.min(pts.length - 1, 8)]!;
    arrow(toS(n.at[0], n.at[1]), toS(p[0], p[1]), "#e9b24a", 3.5);
  }
  // Way tool: the choices at the junction under the cursor.
  if (tool === "way") {
    const j = junctionNear();
    if (j) for (const k of spec.edges.map((_, k) => k).filter((k) => spec.edges[k]!.from === j || spec.edges[k]!.to === j)) {
      const pts = spec.edges[k]!.from === j ? edgePts(k) : [...edgePts(k)].reverse();
      const p = pts[Math.min(pts.length - 1, 10)]!;
      const hot = hover?.kind === "edge" && hover.index === k;
      arrow(toS(...spec.nodes[j]!.at), toS(p[0], p[1]), hot ? "#ff9f1a" : "rgba(255,255,255,0.85)", hot ? 5 : 3);
    }
  }
  // Treasures.
  for (const c of spec.collectibles ?? []) {
    const k = spec.edges.findIndex((x) => x.name === c.edge);
    if (k < 0) continue;
    const pts = edgePts(k);
    const p = pts[Math.floor((pts.length - 1) * c.at)]!;
    star(...toS(p[0], p[1]));
  }
  // The path being drawn.
  if (tool === "path" && draft) {
    const a = spec.nodes[draft.from]!.at;
    ctx.strokeStyle = "#4a3526";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(...toS(a[0], a[1]));
    for (const p of draft.pts) ctx.lineTo(...toS(p[0], p[1]));
    const end: [number, number] = hover?.kind === "node" ? spec.nodes[hover.name]!.at : [snap(mouseW[0]), snap(mouseW[1])];
    ctx.lineTo(...toS(end[0], end[1]));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of draft.pts) {
      const [px, py] = toS(p[0], p[1]);
      ctx.fillStyle = "#fffaf0";
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Points.
  for (const [nm, n] of Object.entries(spec.nodes)) {
    const [px, py] = toS(n.at[0], n.at[1]);
    const on = sel?.kind === "node" && sel.name === nm;
    const hot = hover?.kind === "node" && hover.name === nm;
    const rad = n.entrance || n.exit ? 11 : degree(nm) >= 3 ? 8.5 : 7;
    if (on || hot) {
      ctx.fillStyle = on ? "rgba(255,214,120,0.9)" : "rgba(255,240,200,0.8)";
      ctx.beginPath();
      ctx.arc(px, py, rad + 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fillStyle = n.entrance ? "#9d86d4" : n.exit ? "#e9b24a" : n.void ? "rgba(255,255,255,0.35)" : degree(nm) >= 3 ? "#f6d58a" : "#fff8ec";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#4a3526";
    if (n.void) ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#3a2a1e";
    ctx.font = "15px 'Patrick Hand', sans-serif";
    ctx.textAlign = "center";
    if (n.entrance) ctx.fillText("◎", px, py + 5);
    else if (n.exit) ctx.fillText("⌂", px, py + 5);
    else if (n.switch) ctx.fillText("◈", px, py + 5);
    ctx.textAlign = "left";
    label(px + rad + 4, py - rad, `${nm}${tool === "height" || on ? `  ↕ ${n.h}` : ""}`, "#3a2a1e");
  }
}
function label(x: number, y: number, text: string, col: string) {
  if (!text) return;
  ctx.font = "16px 'Patrick Hand', sans-serif";
  const w = ctx.measureText(text).width;
  ctx.fillStyle = "rgba(255,250,240,0.85)";
  ctx.beginPath();
  ctx.roundRect(x - 4, y - 14, w + 8, 19, 6);
  ctx.fill();
  ctx.fillStyle = col;
  ctx.fillText(text, x, y);
}
function arrow(a: [number, number], b: [number, number], col: string, w: number) {
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
  arrowHead(a, b, col, 10);
}
function arrowHead(a: [number, number], b: [number, number], col: string, size: number) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(b[0], b[1]);
  ctx.lineTo(b[0] - Math.cos(ang - 0.5) * size, b[1] - Math.sin(ang - 0.5) * size);
  ctx.lineTo(b[0] - Math.cos(ang + 0.5) * size, b[1] - Math.sin(ang + 0.5) * size);
  ctx.fill();
}
function star(x: number, y: number) {
  ctx.fillStyle = "#e8b64a";
  ctx.strokeStyle = "#8a5a12";
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 4 : 9, a = (k / 10) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// ─── Hit testing ────────────────────────────────────────────────────────────
function segT(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
  return { t, d: Math.hypot(px - ax - vx * t, py - ay - vy * t) };
}
function hit(px: number, py: number): Hit {
  for (const [nm, n] of Object.entries(spec.nodes)) {
    const [x, y] = toS(n.at[0], n.at[1]);
    if (Math.hypot(x - px, y - py) < 13) return { kind: "node", name: nm };
  }
  for (let k = 0; k < spec.edges.length; k++) {
    const via = spec.edges[k]!.via ?? [];
    for (let j = 0; j < via.length; j++) {
      const [x, y] = toS(via[j]![0], via[j]![1]);
      if (Math.hypot(x - px, y - py) < 9) return { kind: "via", index: k, k: j };
    }
  }
  let best: Hit = null, bd = 10;
  spec.edges.forEach((_, k) => {
    const pts = edgePts(k);
    let run = 0;
    const lens: number[] = [0];
    for (let i = 1; i < pts.length; i++) lens.push((run += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1])));
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = toS(...pts[i - 1]!), [bx, by] = toS(...pts[i]!);
      const s = segT(px, py, ax, ay, bx, by);
      if (s.d < bd) {
        bd = s.d;
        best = { kind: "edge", index: k, at: toW(px, py), t: (lens[i - 1]! + (lens[i]! - lens[i - 1]!) * s.t) / (run || 1) };
      }
    }
  });
  return best;
}
/** Where along its path (0…1) each bend sits, to put a new bend in the right place. */
function viaInsertIndex(k: number, t: number): number {
  const e = spec.edges[k]!, via = e.via ?? [];
  const pts = edgePts(k);
  let run = 0;
  const lens: number[] = [0];
  for (let i = 1; i < pts.length; i++) lens.push((run += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1])));
  const tOf = (v: [number, number]) => {
    let bi = 0, bd = Infinity;
    pts.forEach((p, i) => {
      const d = Math.hypot(p[0] - v[0], p[1] - v[1]);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    return lens[bi]! / (run || 1);
  };
  let idx = 0;
  while (idx < via.length && tOf([via[idx]![0], via[idx]![1]]) < t) idx++;
  return idx;
}
function junctionNear(): string | null {
  let best: string | null = null, bd = 70;
  const [mx, my] = toS(...mouseW);
  for (const [nm, n] of Object.entries(spec.nodes)) {
    if (degree(nm) < 2) continue;
    const [x, y] = toS(n.at[0], n.at[1]);
    const d = Math.hypot(x - mx, y - my);
    if (d < bd) {
      bd = d;
      best = nm;
    }
  }
  return best;
}

// ─── Editing ────────────────────────────────────────────────────────────────
function newNodeName() {
  let k = 1;
  while (spec.nodes[`n${k}`]) k++;
  return `n${k}`;
}
function tierAt(x: number, z: number, fallback = 0) {
  const h = gen ? gen.terrain.heightAt(x, z) : NaN;
  return Number.isNaN(h) ? fallback : snap(h - BASE_Y);
}
function addNode(at: [number, number], h: number): string {
  const n = newNodeName();
  spec.nodes[n] = { at: [snap(at[0]), snap(at[1])], h };
  return n;
}
function removeNode(n: string) {
  delete spec.nodes[n];
  spec.edges = spec.edges.filter((x) => x.from !== n && x.to !== n);
  spec.defaults = (spec.defaults ?? []).filter((d) => d.node !== n && d.from !== n && d.to !== n);
}
function removeEdge(k: number) {
  const e = spec.edges[k]!;
  spec.edges.splice(k, 1);
  spec.defaults = (spec.defaults ?? []).filter((d) => !((d.node === e.from && (d.to === e.to || d.from === e.to)) || (d.node === e.to && (d.to === e.from || d.from === e.from))));
}
function setKind(e: EdgeSpec, k: EdgeKind) {
  if (k === "walk") delete e.kind;
  else e.kind = k;
  if (k !== "lift") delete e.stone;
  if (k !== "crumble") delete e.crossings;
  if (k !== "gate") delete e.pad;
  // A new gate holds to a switch already on the map, if there is one.
  else e.pad ??= Object.keys(spec.nodes).find((n) => spec.nodes[n]!.switch);
}
function flip(e: EdgeSpec) {
  [e.from, e.to] = [e.to, e.from];
  if (e.via) e.via.reverse();
}
/** At junction n, send everyone arriving (from any other way) along edge k. */
function setWay(n: string, k: number) {
  const e = spec.edges[k]!, out = e.from === n ? e.to : e.from;
  const ins = spec.edges.filter((x, i) => i !== k && (x.from === n || x.to === n)).map((x) => (x.from === n ? x.to : x.from));
  spec.defaults = (spec.defaults ?? []).filter((d) => !(d.node === n && ins.includes(d.from)));
  for (const from of ins) spec.defaults.push({ node: n, from, to: out });
}

let drag: { hit: Hit; x: number; y: number; moved: boolean; pan: boolean; started: boolean } | null = null;
cv.addEventListener("contextmenu", (e) => e.preventDefault());
cv.addEventListener("pointerdown", (e) => {
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  cv.setPointerCapture(e.pointerId);
  const h = hit(px, py);
  const pan = e.button === 1 || (e.button === 2 && tool !== "height") || spaceDown || (!h && tool === "select");
  drag = { hit: h, x: e.clientX, y: e.clientY, moved: false, pan, started: false };
  if (pan) return;
  const w = toW(px, py);
  switch (tool) {
    case "select":
      sel = h?.kind === "node" ? h : h?.kind === "edge" || h?.kind === "via" ? { kind: "edge", index: h.index } : null;
      panel();
      break;
    case "path": {
      if (!draft) {
        if (h?.kind === "node") draft = { from: h.name, pts: [] };
        else if (!h || h.kind === "edge") mutate(() => (draft = { from: addNode(w, tierAt(w[0], w[1])), pts: [] }));
      } else if (h?.kind === "node" && h.name !== draft.from) {
        const d = draft;
        mutate(() => spec.edges.push({ from: d.from, to: h.name, ...(d.pts.length ? { via: d.pts } : {}) }));
        draft = { from: h.name, pts: [] };
      } else if (!h || h.kind !== "node") draft.pts.push([snap(w[0]), snap(w[1])]);
      break;
    }
    case "link":
      if (h?.kind === "edge" || h?.kind === "via") {
        const edge = spec.edges[h.index]!, shift = e.shiftKey;
        mutate(() => (shift ? flip(edge) : setKind(edge, paint)));
        sel = { kind: "edge", index: h.index };
      }
      break;
    case "way": {
      const j = junctionNear();
      if (j && (h?.kind === "edge" || h?.kind === "via")) {
        const e = spec.edges[h.index]!;
        if (e.from === j || e.to === j) mutate(() => setWay(j, h.index));
      }
      break;
    }
    case "height":
      if (h?.kind === "node") {
        const n = spec.nodes[h.name]!;
        mutate(() => (n.h = snap(n.h + (e.shiftKey || e.button === 2 ? -0.5 : 0.5))));
        sel = h;
      }
      break;
    case "erase":
      if (h?.kind === "node") mutate(() => removeNode(h.name));
      else if (h?.kind === "via") mutate(() => spec.edges[h.index]!.via!.splice(h.k, 1));
      else if (h?.kind === "edge") mutate(() => removeEdge(h.index));
      sel = null;
      break;
  }
  chrome();
  draw();
});
cv.addEventListener("pointermove", (e) => {
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  mouseW = toW(px, py);
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    if (drag.pan) {
      view.ox -= dx / view.s;
      view.oz -= dy / view.s;
      drag.x = e.clientX;
      drag.y = e.clientY;
      draw();
      return;
    }
    if (tool === "select" && drag.hit) {
      const h = drag.hit, w: [number, number] = [snap(mouseW[0]), snap(mouseW[1])];
      if (!drag.started) {
        // First move: one undo point for the whole drag; dragging a path makes a bend there.
        undo.push(JSON.stringify(spec));
        redo = [];
        drag.started = true;
        if (h.kind === "edge") {
          const e = spec.edges[h.index]!, at = viaInsertIndex(h.index, h.t);
          e.via = e.via ?? [];
          e.via.splice(at, 0, w);
          drag.hit = { kind: "via", index: h.index, k: at };
        }
      }
      const g = drag.hit!;
      if (g.kind === "node") spec.nodes[g.name]!.at = w;
      else if (g.kind === "via") {
        const v = spec.edges[g.index]!.via![g.k]!;
        spec.edges[g.index]!.via![g.k] = v.length === 3 ? [w[0], w[1], v[2]!] : w;
      }
      draw();
    }
    return;
  }
  hover = hit(px, py);
  draw();
});
cv.addEventListener("pointerup", () => {
  if (drag?.started) changed();
  drag = null;
});
cv.addEventListener("dblclick", (e) => {
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const w = toW(px, py), h = hit(px, py);
  if (tool === "path" && draft) {
    // End here at a new point (the click before this one already left a bend here: drop it).
    const d = draft;
    // The two clicks of the double-click left bends here: drop them.
    while (d.pts.length && Math.hypot(d.pts.at(-1)![0] - w[0], d.pts.at(-1)![1] - w[1]) < 1.2) d.pts.pop();
    if (h?.kind === "node") return;
    mutate(() => {
      const n = addNode(w, tierAt(w[0], w[1], spec.nodes[d.from]!.h));
      spec.edges.push({ from: d.from, to: n, ...(d.pts.length ? { via: d.pts } : {}) });
      sel = { kind: "node", name: n };
    });
    draft = null;
  } else if (tool === "select" && !h) {
    mutate(() => (sel = { kind: "node", name: addNode(w, tierAt(w[0], w[1])) }));
  }
});
cv.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const h = hit(px, py);
  if (tool === "height" && h?.kind === "node") {
    const n = spec.nodes[h.name]!;
    mutate(() => (n.h = snap(n.h + (e.deltaY < 0 ? 0.5 : -0.5))));
    return;
  }
  const [wx, wz] = toW(px, py);
  view.s = Math.max(2, Math.min(80, view.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
  view.ox = wx - px / view.s;
  view.oz = wz - py / view.s;
  draw();
}, { passive: false });
let spaceDown = false;
addEventListener("keydown", (e: KeyboardEvent) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "s") {
    e.preventDefault();
    void save();
    return;
  }
  if (typing) return;
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) doRedo();
    else doUndo();
    return;
  }
  if (mod && e.key.toLowerCase() === "y") {
    e.preventDefault();
    doRedo();
    return;
  }
  if (e.key === " ") spaceDown = true;
  const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
  if (t && !mod) return setTool(t.id);
  if (e.key === "Escape") {
    if (draft) draft = null;
    else sel = null;
    panel();
    draw();
  } else if (e.key === "Enter" && draft && draft.pts.length) {
    const d = draft, last = d.pts.pop()!;
    mutate(() => {
      const n = addNode(last, tierAt(last[0], last[1], spec.nodes[d.from]!.h));
      spec.edges.push({ from: d.from, to: n, ...(d.pts.length ? { via: d.pts } : {}) });
    });
    draft = null;
  } else if (e.key === "Delete" || e.key === "Backspace") {
    if (sel?.kind === "node") {
      const n = sel.name;
      mutate(() => removeNode(n));
    } else if (sel?.kind === "edge") {
      const k = sel.index;
      mutate(() => removeEdge(k));
    }
    sel = null;
  } else if (e.key.toLowerCase() === "f") fit();
  else if (e.key === "?") help();
});
addEventListener("keyup", (e: KeyboardEvent) => {
  if (e.key === " ") spaceDown = false;
});
addEventListener("resize", () => draw());


function setTool(t: Tool) {
  tool = t;
  draft = null;
  chrome();
  draw();
}

// ─── Chrome: tools, palette, status ─────────────────────────────────────────
function chrome() {
  app.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === tool));
  const T = TOOLS.find((x) => x.id === tool)!;
  $("toolName").textContent = T.name;
  $("toolHelp").textContent = tool === "path" && draft ? `drawing from “${draft.from}” · click to bend · click a point to join · double-click (or Enter) to end at a new point · Esc stops` : T.help;
  $("palette").hidden = tool !== "link";
  app.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => b.classList.toggle("on", b.dataset.kind === paint));
  $("dirty").textContent = dirty ? "● unsaved changes" : "";
  $<HTMLButtonElement>("undo").disabled = !undo.length;
  $<HTMLButtonElement>("redo").disabled = !redo.length;
  $("fIdle").classList.toggle("on", show.idle);
  $("fSol").classList.toggle("on", show.sol);
  cv.style.cursor = tool === "path" ? "crosshair" : tool === "erase" ? "not-allowed" : tool === "height" ? "ns-resize" : "default";
}
app.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool as Tool)));
app.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => (b.onclick = () => {
  paint = b.dataset.kind as EdgeKind;
  chrome();
}));
$<HTMLButtonElement>("fIdle").onclick = () => {
  show.idle = !show.idle;
  chrome();
  draw();
};
$<HTMLButtonElement>("fSol").onclick = () => {
  show.sol = !show.sol;
  chrome();
  draw();
};
$<HTMLButtonElement>("undo").onclick = doUndo;
$<HTMLButtonElement>("redo").onclick = doRedo;
$<HTMLButtonElement>("fit").onclick = fit;
$<HTMLButtonElement>("save").onclick = () => void save();
$<HTMLButtonElement>("play").onclick = async () => {
  if (dirty && !(await save())) return;
  window.open(`/play.html?file=${encodeURIComponent(name)}`, "_blank");
};
$<HTMLButtonElement>("help").onclick = help;
$<HTMLSelectElement>("file").onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  // Unsaved work is kept as a draft, so switching never loses it.
  load(v);
};
$<HTMLButtonElement>("new").onclick = () => {
  let k = 1;
  while (allLevelFiles().includes(`new-level-${k}`)) k++;
  const n = `new-level-${k}`;
  const fresh: LevelSpec = {
    id: `v3-${n}`, name: `New level ${k}`, world: "meadow", driftlings: 10, quota: 7, release: 2, time: 240, par: 90, stars: [9000, 12000],
    skills: { guide: 2 },
    nodes: { start: { at: [10, 20], h: 0, entrance: true }, fork: { at: [22, 20], h: 0 }, home: { at: [36, 16], h: 0, exit: true }, edge: { at: [32, 28], h: 0 } },
    edges: [{ from: "start", to: "fork" }, { from: "fork", to: "home", via: [[28, 17]] }, { from: "fork", to: "edge", via: [[27, 25]] }],
    defaults: [{ node: "fork", from: "start", to: "edge" }],
  };
  load(n, stringifySpec(fresh));
  dirty = true;
  chrome();
  message(`a new level — save writes ${n}.level.json5`);
};

function help() {
  const w = document.createElement("div");
  w.className = "help";
  w.innerHTML = `<div class="card"><div class="board sp-panel">
    <h2>How the editor works</h2>
    <dl>
      ${TOOLS.map((t) => `<dt>${t.key} · ${t.name}</dt><dd>${t.help}</dd>`).join("")}
      <dt>Anywhere</dt><dd>Scroll to zoom · right-drag, middle-drag or Space-drag to pan · F fits the island · Delete removes what's picked · ⌘Z / ⇧⌘Z undo and redo · ⌘S saves</dd>
      <dt>The map</dt><dd>Colours show height (lighter is higher) and cliffs (brown). ◎ is the portal, ⌂ a way home, gold points are junctions. Gold arrows: where each junction sends people when nobody guides them. Red dots: where an unguided crowd goes; green: the reference solution.</dd>
      <dt>The panel</dt><dd>Edit what's picked in plain words; the problems list says what still needs doing (and flags a level that's too easy). Your work is kept as a draft as you go.</dd>
    </dl>
    <p style="text-align:center;margin:14px 0 0"><button class="sp-pill moss" style="color:#fff">got it</button></p></div></div>`;
  app.appendChild(w);
  const close = () => w.remove();
  (w.querySelector("button") as HTMLButtonElement).onclick = close;
  w.onclick = (e) => e.target === w && close();
}

// ─── The inspector ──────────────────────────────────────────────────────────
function panel() {
  const p = $("inspect");
  const blocks: string[] = [];
  if (sel?.kind === "node" && spec.nodes[sel.name]) blocks.push(nodeBlock(sel.name));
  else if (sel?.kind === "edge" && spec.edges[sel.index]) blocks.push(edgeBlock(sel.index));
  blocks.push(`<div class="blk sp-panel"><h2>Checks</h2><p>${testLine}</p><div class="probs">${problems.map((x, i) => `<button class="prob ${x.tone}" data-prob="${i}">${x.text}</button>`).join("")}</div></div>`);
  blocks.push(levelBlock(!sel));
  blocks.push(`<details class="blk sp-panel"><summary>The level file (JSON5)</summary><textarea id="text" spellcheck="false">${stringifySpec(spec).replace(/</g, "&lt;")}</textarea><p><button class="sp-pill stone small" id="apply">apply the text</button></p></details>`);
  p.innerHTML = blocks.join("");
  bind(p);
}
const chips = (key: string, opts: [string, string, string?][], v: string) =>
  `<div class="chips" data-chips="${key}">${opts.map(([id, label, col]) => `<button data-v="${id}" class="${id === v ? "on" : ""}" ${col ? `style="--k:${col}"` : ""}>${label}</button>`).join("")}</div>`;
const stepper = (key: string, v: number, step = 1) => `<span class="stepper" data-step="${key}" data-by="${step}"><button data-d="-1">−</button><span>${v}</span><button data-d="1">+</button></span>`;
function nodeBlock(nm: string) {
  const n = spec.nodes[nm]!;
  const role = n.entrance ? "entrance" : n.exit ? "exit" : n.void ? "void" : "point";
  const around = spec.edges.filter((e) => e.from === nm || e.to === nm);
  const other = (e: EdgeSpec) => (e.from === nm ? e.to : e.from);
  return `<div class="blk sp-panel"><h2>Point <input type="text" id="nName" value="${nm}" style="width:130px"></h2>
    <p>${around.length} path${around.length === 1 ? "" : "s"} meet here${around.length >= 3 ? " — a junction" : ""}.</p>
    <h3>What it is</h3>${chips("role", [["point", "path point"], ["entrance", "the portal"], ["exit", "a way home"], ["void", "out in the sky"]], role)}
    <div class="f"><span>Height (tier)</span>${stepper("h", n.h, 0.5)}</div>
    <div class="f"><span>A lantern post here</span>${chips("lantern", [["no", "no"], ["yes", "yes"]], n.lantern ? "yes" : "no")}</div>
    <div class="f"><span>A switch stone (a guide here holds gates open)</span>${chips("switch", [["no", "no"], ["yes", "yes"]], n.switch ? "yes" : "no")}</div>
    ${around.length >= 3 ? `<h3>Where it sends people (unguided)</h3>${around.map((e) => {
      const from = other(e), d = (spec.defaults ?? []).find((x) => x.node === nm && x.from === from);
      return `<div class="f"><span>arriving from ${from}</span><select data-from="${from}" style="font:inherit;font-size:15px;border:0;border-radius:8px;padding:2px 6px;background:#fffaf0"><option value="">straightest</option>${around.filter((a) => other(a) !== from).map((a) => `<option ${d?.to === other(a) ? "selected" : ""}>${other(a)}</option>`).join("")}</select></div>`;
    }).join("")}` : ""}</div>`;
}
function edgeBlock(k: number) {
  const e = spec.edges[k]!, kind = e.kind ?? "walk";
  return `<div class="blk sp-panel"><h2>Path ${e.from} → ${e.to}</h2>
    <h3>Kind</h3>${chips("kind", KINDS.map((x) => [x.id, x.name, x.color]), kind)}
    <p>${KIND[kind].what}</p>
    ${ONE_WAY.includes(kind) ? `<div class="f"><span>One way: ${e.from} → ${e.to}</span><button class="sp-pill stone small" id="eFlip">flip</button></div>` : ""}
    ${kind === "lift" ? `<div class="f"><span>Powered by a float stone (anyone floats up)</span>${chips("stone", [["no", "no"], ["yes", "yes"]], e.stone ? "yes" : "no")}</div>` : ""}
    ${kind === "crumble" ? `<div class="f"><span>Crossings it holds</span>${stepper("crossings", e.crossings ?? 3)}</div>` : ""}
    ${kind === "gate" ? `<div class="f"><span>Held open by the switch at</span><select id="ePad" style="font:inherit;font-size:15px;border:0;border-radius:8px;padding:2px 6px;background:#fffaf0">${Object.keys(spec.nodes).filter((n) => spec.nodes[n]!.switch).map((n) => `<option ${e.pad === n ? "selected" : ""}>${n}</option>`).join("") || "<option value=''>(make a point a switch first)</option>"}</select></div>` : ""}
    <h3>Route</h3>${chips("route", [["", "ordinary"], ["easy", "easy"], ["hard", "hard"], ["secret", "secret"]], e.route ?? "")}
    <p>Hard and secret routes score a bonus for each driftling home by them.</p>
    <div class="f"><span>Inside the island (a cave)</span>${chips("cave", [["no", "no"], ["yes", "yes"]], e.cave ? "yes" : "no")}</div>
    <div class="f"><span>A little bridge (over a brook)</span>${chips("deck", [["no", "no"], ["yes", "yes"]], e.deck ? "yes" : "no")}</div>
    <div class="f"><span>${(e.via ?? []).length} bend${(e.via ?? []).length === 1 ? "" : "s"}</span><button class="sp-pill stone small" id="eStraight">straighten</button></div>
    <div class="f"><span>Name (for treasures)</span><input type="text" id="eName" value="${e.name ?? ""}" placeholder="optional" style="width:130px"></div></div>`;
}
function levelBlock(open: boolean) {
  const S = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern"] as const;
  return `<details class="blk sp-panel" ${open ? "open" : ""}><summary>The level</summary>
    <div class="f"><span>Name</span><input type="text" id="lName" value="${spec.name}" style="width:170px"></div>
    <div class="f"><span>Tip shown at the start</span></div><input type="text" id="lHint" value="${(spec.hint ?? "").replace(/"/g, "&quot;")}">
    <h3>World</h3>${chips("world", [["meadow", "meadow"], ["crystal", "crystal"], ["cloud", "cloud"], ["mushroom", "mushroom"], ["cove", "cove"]], spec.world)}
    <div class="f"><span>Driftlings</span>${stepper("driftlings", spec.driftlings)}</div>
    <div class="f"><span>To save</span>${stepper("quota", spec.quota)}</div>
    <div class="f"><span>Seconds between releases</span>${stepper("release", spec.release, 0.1)}</div>
    <div class="f"><span>Safety time limit (s)</span>${stepper("time", spec.time, 10)}</div>
    <div class="f"><span>Par (s)</span>${stepper("par", spec.par, 5)}</div>
    <div class="f"><span>★★ at</span>${stepper("stars0", spec.stars[0], 500)}</div>
    <div class="f"><span>★★★ at</span>${stepper("stars1", spec.stars[1], 500)}</div>
    <h3>Skills</h3>${S.map((s) => `<div class="f"><span>${s}</span>${stepper(`skill.${s}`, spec.skills[s] ?? 0)}</div>`).join("")}
  </details>`;
}
function bind(p: HTMLElement) {
  const nodeSel = sel?.kind === "node" ? sel.name : null;
  const edgeSel = sel?.kind === "edge" ? spec.edges[sel.index] : null;
  p.querySelectorAll<HTMLElement>("[data-chips]").forEach((c) => c.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.onclick = () => {
    const key = c.dataset.chips!, v = b.dataset.v!;
    mutate(() => {
      if (key === "role" && nodeSel) {
        const n = spec.nodes[nodeSel]! as NodeSpec;
        delete n.entrance;
        delete n.exit;
        delete n.void;
        if (v === "entrance") {
          for (const o of Object.values(spec.nodes)) delete o.entrance;
          n.entrance = true;
        } else if (v === "exit") n.exit = true;
        else if (v === "void") n.void = true;
      } else if (key === "lantern" && nodeSel) {
        if (v === "yes") spec.nodes[nodeSel]!.lantern = true;
        else delete spec.nodes[nodeSel]!.lantern;
      } else if (key === "switch" && nodeSel) {
        if (v === "yes") spec.nodes[nodeSel]!.switch = true;
        else {
          delete spec.nodes[nodeSel]!.switch;
          for (const e of spec.edges) if (e.pad === nodeSel) delete e.pad;
        }
      } else if (key === "kind" && edgeSel) setKind(edgeSel, v as EdgeKind);
      else if (key === "route" && edgeSel) {
        if (v) edgeSel.route = v as EdgeSpec["route"];
        else delete edgeSel.route;
      } else if ((key === "stone" || key === "cave" || key === "deck") && edgeSel) {
        if (v === "yes") edgeSel[key] = true;
        else delete edgeSel[key];
      } else if (key === "world") spec.world = v as LevelSpec["world"];
    });
    panel();
  })));
  p.querySelectorAll<HTMLElement>("[data-step]").forEach((s) => s.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.onclick = () => {
    const key = s.dataset.step!, by = Number(s.dataset.by) * Number(b.dataset.d);
    const r = (v: number) => Math.round(v * 10) / 10;
    mutate(() => {
      if (key === "h" && nodeSel) spec.nodes[nodeSel]!.h = r(spec.nodes[nodeSel]!.h + by);
      else if (key === "crossings" && edgeSel) edgeSel.crossings = Math.max(1, Math.min(9, (edgeSel.crossings ?? 3) + by));
      else if (key.startsWith("skill.")) {
        const k = key.slice(6) as keyof LevelSpec["skills"];
        const v = Math.max(0, (spec.skills[k] ?? 0) + by);
        if (v) spec.skills[k] = v;
        else delete spec.skills[k];
      } else if (key === "stars0") spec.stars[0] = Math.max(0, spec.stars[0] + by);
      else if (key === "stars1") spec.stars[1] = Math.max(0, spec.stars[1] + by);
      else {
        const o = spec as unknown as Record<string, number>;
        o[key] = Math.max(key === "release" ? 0.2 : 1, r(o[key]! + by));
      }
    });
    panel();
  })));
  p.querySelectorAll<HTMLButtonElement>("[data-prob]").forEach((b) => (b.onclick = () => {
    const pr = problems[Number(b.dataset.prob)];
    if (pr?.sel) {
      sel = pr.sel;
      panel();
      draw();
    }
  }));
  p.querySelectorAll<HTMLSelectElement>("select[data-from]").forEach((s) => (s.onchange = () => {
    const from = s.dataset.from!;
    mutate(() => {
      spec.defaults = (spec.defaults ?? []).filter((d) => !(d.node === nodeSel && d.from === from));
      if (s.value) spec.defaults.push({ node: nodeSel!, from, to: s.value });
    });
  }));
  const txt = (id: string, f: (v: string) => void) => {
    const el = p.querySelector<HTMLInputElement>(`#${id}`);
    if (el) el.onchange = () => mutate(() => f(el.value.trim()));
  };
  txt("lName", (v) => (spec.name = v || spec.name));
  txt("lHint", (v) => {
    if (v) spec.hint = v;
    else delete spec.hint;
  });
  txt("ePad", (v) => {
    if (!edgeSel) return;
    if (v) edgeSel.pad = v;
    else delete edgeSel.pad;
  });
  txt("eName", (v) => {
    if (!edgeSel) return;
    if (v) edgeSel.name = v;
    else delete edgeSel.name;
  });
  const nName = p.querySelector<HTMLInputElement>("#nName");
  if (nName && nodeSel) nName.onchange = () => {
    const to = nName.value.trim();
    if (!to || to === nodeSel || spec.nodes[to] || !/^[\w-]+$/.test(to)) {
      nName.value = nodeSel;
      return;
    }
    mutate(() => {
      spec.nodes[to] = spec.nodes[nodeSel]!;
      delete spec.nodes[nodeSel];
      for (const e of spec.edges) {
        if (e.from === nodeSel) e.from = to;
        if (e.to === nodeSel) e.to = to;
        if (e.pad === nodeSel) e.pad = to;
      }
      for (const d of spec.defaults ?? []) for (const k of ["node", "from", "to"] as const) if (d[k] === nodeSel) d[k] = to;
      sel = { kind: "node", name: to };
    });
  };
  const flipB = p.querySelector<HTMLButtonElement>("#eFlip");
  if (flipB && edgeSel) flipB.onclick = () => mutate(() => flip(edgeSel));
  const st = p.querySelector<HTMLButtonElement>("#eStraight");
  if (st && edgeSel) st.onclick = () => mutate(() => delete edgeSel.via);
  const ap = p.querySelector<HTMLButtonElement>("#apply");
  if (ap) ap.onclick = () => {
    try {
      const next = parseSpec(p.querySelector<HTMLTextAreaElement>("#text")!.value);
      mutate(() => (spec = next));
    } catch (e) {
      message(String((e as Error).message), true);
    }
  };
}

(window as unknown as Record<string, unknown>).__editor = { get spec() { return spec; }, setTool, get problems() { return problems; }, toS, draw };
load(name);
setTool("select");
