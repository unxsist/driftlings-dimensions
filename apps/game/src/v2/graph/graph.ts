import { LState, PathSim } from "@lr/pathsim";
import { BASE_Y, generate, parseSpec, runPlan, stringifySpec, type EdgeSpec, type Generated, type LevelSpec } from "@lr/levels3";
import { allLevelFiles, levelText } from "../path/levelWorld";
import "./graph.css";

/**
 * The level-graph page: a top-down map of a level — the island the generator grows, the paths,
 * junctions and their default ways, links, treasures — that you can edit by hand and play.
 *
 *   drag a node or a bend to move it · double-click empty ground for a new node
 *   select a node, shift-click another to join them · Delete removes the selection
 *   the side panel edits what's selected (tiers, kinds, routes, junction defaults)
 *   "flow" overlays where an unguided crowd goes (red) and where the level's solution sends them (green)
 */

type Sel = { kind: "node"; name: string } | { kind: "edge"; index: number } | { kind: "via"; index: number; k: number } | null;

const KIND_COLOR: Record<string, string> = {
  walk: "#7a5c3e", bridge: "#c9814f", tunnel: "#8f7fd0", dig: "#4f8fc9", blast: "#e0685a", drop: "#e67d95", climb: "#4fa56e", lift: "#5fb8cc",
};

const app = document.createElement("div");
app.className = "gp";
app.innerHTML = `
  <aside>
    <h1>Level graph</h1>
    <div class="row"><select id="file"></select><button id="new">new</button></div>
    <div class="row"><button id="save" class="primary">save</button><button id="play">play ▸</button></div>
    <div class="row checks"><label><input type="checkbox" id="flowIdle" checked> idle flow</label><label><input type="checkbox" id="flowSol" checked> solution flow</label></div>
    <div id="stats" class="stats"></div>
    <div id="props"></div>
    <details><summary>level file (JSON5)</summary><textarea id="text" spellcheck="false"></textarea><button id="apply">apply text</button><p class="hint">Editing on the map rewrites the file without comments.</p></details>
    <div id="msg" class="msg"></div>
    <p class="hint">Drag nodes and bends · double-click for a node · select a node, shift-click another to join them · Delete removes · wheel zooms, drag the background to pan.</p>
  </aside>
  <main><canvas id="cv"></canvas></main>`;
document.body.appendChild(app);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>("cv");
const ctx = cv.getContext("2d")!;

let name = new URLSearchParams(location.search).get("file") ?? allLevelFiles()[0]!;
let spec: LevelSpec;
let gen: Generated | null = null;
let heightImg: HTMLCanvasElement | null = null;
let sel: Sel = null;
let flow: { idle: [number, number][]; sol: [number, number][] } = { idle: [], sol: [] };
let dirty = false;
// View: world units → pixels.
const view = { s: 12, ox: 0, oz: 0 };

const fileSel = $<HTMLSelectElement>("file");
function fillFiles() {
  fileSel.innerHTML = allLevelFiles().map((f) => `<option ${f === name ? "selected" : ""}>${f}</option>`).join("");
}
fileSel.onchange = () => {
  if (dirty && !confirm("Discard unsaved changes?")) {
    fileSel.value = name;
    return;
  }
  load(fileSel.value);
};

function load(n: string) {
  name = n;
  history.replaceState(null, "", `?file=${n}`);
  spec = parseSpec(levelText(n));
  dirty = false;
  sel = null;
  rebuild(true);
  fit();
}

function message(t: string, bad = false) {
  const m = $("msg");
  m.textContent = t;
  m.className = bad ? "msg bad" : "msg";
}

/** Regenerate from the spec (fast), refresh the map, the flows, the text. */
function rebuild(textToo = true) {
  try {
    gen = generate(spec);
    heightImg = drawHeights(gen);
    computeFlow();
    message("");
  } catch (e) {
    message(String((e as Error).message ?? e), true);
  }
  if (textToo) $<HTMLTextAreaElement>("text").value = stringifySpec(spec);
  panel();
  draw();
}

function computeFlow() {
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
  const b = runPlan(gen.compiled, spec.solution ?? []);
  const r = new PathSim(gen.level, 1);
  for (const inp of b.inputs) r.push(inp);
  while (!r.finished && r.tick < 12000) {
    r.step();
    if (r.tick % 12 === 0) trace(r, sol);
  }
  flow = { idle, sol };
  $("stats").innerHTML = `left alone (first 2½ min): <b>${a.stats.saved}</b> home, ${a.stats.dead} lost<br>solution: <b>${b.sim.stats.saved}</b>/${gen.level.lemmings} home (need ${gen.level.saveQuota}), ${Math.round(b.sim.tick / 60)} s`;
}

/** The island's heights as a small image (one pixel per generator cell). */
function drawHeights(g: Generated): HTMLCanvasElement {
  const t = g.terrain, c = document.createElement("canvas");
  c.width = t.nx;
  c.height = t.nz;
  const cx = c.getContext("2d")!, img = cx.createImageData(t.nx, t.nz);
  for (let z = 0; z < t.nz; z++) for (let x = 0; x < t.nx; x++) {
    const k = z * t.nx + x, h = t.h[k]!, o = k * 4;
    if (Number.isNaN(h)) {
      img.data.set([226, 219, 238, 255], o);
      continue;
    }
    const tier = (h - BASE_Y) / 10;
    // Hillshade from the north-west.
    const hx = t.h[k + 1] ?? h, hz = t.h[k + t.nx] ?? h;
    const sh = Number.isNaN(hx) || Number.isNaN(hz) ? 0 : Math.max(-1, Math.min(1, (h - hx + h - hz) * 1.2));
    const cliff = Math.abs(h - (Number.isNaN(hx) ? h : hx)) > 0.9 || Math.abs(h - (Number.isNaN(hz) ? h : hz)) > 0.9;
    const base = cliff ? [140, 110, 84] : [120 - tier * 50, 170 + tier * 30, 95 - tier * 20];
    img.data.set([clamp(base[0]! + sh * 30), clamp(base[1]! + sh * 30), clamp(base[2]! + sh * 25), 255], o);
  }
  cx.putImageData(img, 0, 0);
  return c;
}
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

// ─── Drawing ────────────────────────────────────────────────────────────────
const toS = (x: number, z: number): [number, number] => [(x - view.ox) * view.s, (z - view.oz) * view.s];
const toW = (px: number, py: number): [number, number] => [px / view.s + view.ox, py / view.s + view.oz];

function fit() {
  if (!gen) return;
  const [W, , D] = gen.terrain.size;
  const r = cv.getBoundingClientRect();
  view.s = Math.min(r.width / W, r.height / D) * 0.95;
  view.ox = W / 2 - r.width / 2 / view.s;
  view.oz = D / 2 - r.height / 2 / view.s;
  draw();
}

function draw() {
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  cv.width = r.width * dpr;
  cv.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#e2dbee";
  ctx.fillRect(0, 0, r.width, r.height);
  if (!gen) return;
  const t = gen.terrain;
  if (heightImg) {
    ctx.imageSmoothingEnabled = false;
    const [x0, y0] = toS(0, 0);
    ctx.drawImage(heightImg, x0, y0, t.nx * 0.25 * view.s, t.nz * 0.25 * view.s);
  }
  // Edges.
  gen.compiled.edges.forEach((e, k) => {
    const isSel = sel?.kind === "edge" && sel.index === k;
    ctx.strokeStyle = KIND_COLOR[e.kind] ?? "#555";
    ctx.lineWidth = isSel ? 6 : e.kind === "walk" ? 3.5 : 4;
    ctx.setLineDash(e.kind === "bridge" ? [8, 5] : e.kind === "dig" ? [3, 4] : e.kind === "drop" || e.kind === "lift" ? [10, 4] : []);
    ctx.beginPath();
    e.pts.forEach((p, i) => {
      const [px, py] = toS(p[0], p[2]);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const es = spec.edges[k]!;
    if (es.route === "hard" || es.route === "secret") {
      const m = e.pts[Math.floor(e.pts.length / 2)]!;
      const [px, py] = toS(m[0], m[2]);
      ctx.fillStyle = es.route === "secret" ? "#b35cc9" : "#d88a2b";
      ctx.font = "bold 11px Nunito";
      ctx.fillText(es.route, px + 5, py - 5);
    }
    if (e.kind !== "walk") {
      const m = e.pts[Math.floor(e.pts.length / 2)]!;
      const [px, py] = toS(m[0], m[2]);
      ctx.fillStyle = KIND_COLOR[e.kind]!;
      ctx.font = "bold 11px Nunito";
      ctx.fillText(e.kind + (es.stone ? " (stone)" : ""), px + 5, py + 12);
    }
    // Bends.
    (es.via ?? []).forEach((v, j) => {
      const [px, py] = toS(v[0], v[1]);
      const on = sel?.kind === "via" && sel.index === k && sel.k === j;
      ctx.fillStyle = on ? "#fff" : "rgba(255,255,255,0.75)";
      ctx.strokeStyle = "#5a4230";
      ctx.lineWidth = 1;
      ctx.fillRect(px - 3.5, py - 3.5, 7, 7);
      ctx.strokeRect(px - 3.5, py - 3.5, 7, 7);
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
  if ($<HTMLInputElement>("flowIdle").checked) dots(flow.idle, "rgba(214,60,60,0.55)");
  if ($<HTMLInputElement>("flowSol").checked) dots(flow.sol, "rgba(30,140,70,0.5)");
  // Junction defaults: a gold arrow along each default way out.
  for (const d of spec.defaults ?? []) {
    const n = spec.nodes[d.node];
    const out = gen.compiled.edges.find((e) => (e.from === d.node && e.to === d.to) || (e.to === d.node && e.from === d.to) || e.name === d.to);
    if (!n || !out) continue;
    const pts = out.from === d.node ? out.pts : [...out.pts].reverse();
    const p = pts[Math.min(pts.length - 1, 8)]!;
    arrow(toS(n.at[0], n.at[1]), toS(p[0], p[2]), "#e9b24a");
  }
  // Treasures.
  for (const c of spec.collectibles ?? []) {
    const e = gen.compiled.edges.find((x) => x.name === c.edge);
    if (!e) continue;
    const p = e.pts[Math.floor((e.pts.length - 1) * c.at)]!;
    const [px, py] = toS(p[0], p[2]);
    star(px, py);
  }
  // Nodes.
  for (const [nm, n] of Object.entries(spec.nodes)) {
    const [px, py] = toS(n.at[0], n.at[1]);
    const on = sel?.kind === "node" && sel.name === nm;
    ctx.beginPath();
    ctx.arc(px, py, on ? 8 : 6, 0, Math.PI * 2);
    ctx.fillStyle = n.entrance ? "#9d86d4" : n.exit ? "#e9b24a" : n.void ? "rgba(255,255,255,0.3)" : "#fff8ec";
    ctx.fill();
    ctx.lineWidth = on ? 3 : 1.5;
    ctx.strokeStyle = "#4a3526";
    if (n.void) ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#3a2a1e";
    ctx.font = "600 12px Nunito";
    ctx.fillText(`${nm} ${n.h}`, px + 9, py - 7);
  }
}

function arrow(a: [number, number], b: [number, number], col: string) {
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  ctx.beginPath();
  ctx.moveTo(b[0], b[1]);
  ctx.lineTo(b[0] - Math.cos(ang - 0.5) * 9, b[1] - Math.sin(ang - 0.5) * 9);
  ctx.lineTo(b[0] - Math.cos(ang + 0.5) * 9, b[1] - Math.sin(ang + 0.5) * 9);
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

// ─── Editing ────────────────────────────────────────────────────────────────
function hit(px: number, py: number): Sel {
  for (const [nm, n] of Object.entries(spec.nodes)) {
    const [x, y] = toS(n.at[0], n.at[1]);
    if (Math.hypot(x - px, y - py) < 9) return { kind: "node", name: nm };
  }
  for (let k = 0; k < spec.edges.length; k++) {
    const via = spec.edges[k]!.via ?? [];
    for (let j = 0; j < via.length; j++) {
      const [x, y] = toS(via[j]![0], via[j]![1]);
      if (Math.abs(x - px) < 6 && Math.abs(y - py) < 6) return { kind: "via", index: k, k: j };
    }
  }
  if (!gen) return null;
  let best: Sel = null, bd = 7;
  gen.compiled.edges.forEach((e, k) => {
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, ay] = toS(e.pts[i - 1]![0], e.pts[i - 1]![2]), [bx, by] = toS(e.pts[i]![0], e.pts[i]![2]);
      const d = segDist(px, py, ax, ay, bx, by);
      if (d < bd) {
        bd = d;
        best = { kind: "edge", index: k };
      }
    }
  });
  return best;
}
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

let dragging: { sel: Sel; moved: boolean } | null = null;
let panning: { x: number; y: number } | null = null;
let rebuildTimer = 0;
const soon = () => {
  clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(() => rebuild(true), 120);
};

cv.addEventListener("pointerdown", (e) => {
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const h = hit(px, py);
  if (e.shiftKey && sel?.kind === "node" && h?.kind === "node" && h.name !== sel.name) {
    spec.edges.push({ from: sel.name, to: h.name });
    changed();
    sel = h;
    return;
  }
  if (h) {
    sel = h;
    dragging = { sel: h, moved: false };
  } else {
    sel = null;
    panning = { x: e.clientX, y: e.clientY };
  }
  panel();
  draw();
});
addEventListener("pointermove", (e) => {
  const r = cv.getBoundingClientRect();
  if (dragging) {
    const [x, z] = toW(e.clientX - r.left, e.clientY - r.top);
    const rx = Math.round(x * 2) / 2, rz = Math.round(z * 2) / 2;
    const s = dragging.sel;
    if (s?.kind === "node") spec.nodes[s.name]!.at = [rx, rz];
    else if (s?.kind === "via") {
      const v = spec.edges[s.index]!.via![s.k]!;
      spec.edges[s.index]!.via![s.k] = v.length === 3 ? [rx, rz, v[2]!] : [rx, rz];
    } else return;
    dragging.moved = true;
    draw();
  } else if (panning) {
    view.ox -= (e.clientX - panning.x) / view.s;
    view.oz -= (e.clientY - panning.y) / view.s;
    panning = { x: e.clientX, y: e.clientY };
    draw();
  }
});
addEventListener("pointerup", () => {
  if (dragging?.moved) changed();
  dragging = null;
  panning = null;
});
cv.addEventListener("dblclick", (e) => {
  const r = cv.getBoundingClientRect(), [x, z] = toW(e.clientX - r.left, e.clientY - r.top);
  if (hit(e.clientX - r.left, e.clientY - r.top)) return;
  let k = 1;
  while (spec.nodes[`n${k}`]) k++;
  const h = gen ? gen.terrain.heightAt(x, z) : NaN;
  spec.nodes[`n${k}`] = { at: [Math.round(x * 2) / 2, Math.round(z * 2) / 2], h: Number.isNaN(h) ? 0 : Math.round((h - BASE_Y) * 2) / 2 };
  sel = { kind: "node", name: `n${k}` };
  changed();
});
cv.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = cv.getBoundingClientRect(), [wx, wz] = toW(e.clientX - r.left, e.clientY - r.top);
  view.s *= Math.exp(-e.deltaY * 0.0015);
  view.ox = wx - (e.clientX - r.left) / view.s;
  view.oz = wz - (e.clientY - r.top) / view.s;
  draw();
}, { passive: false });
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === "Delete" || e.key === "Backspace") {
    if (sel?.kind === "node") {
      const n = sel.name;
      delete spec.nodes[n];
      spec.edges = spec.edges.filter((x) => x.from !== n && x.to !== n);
      spec.defaults = (spec.defaults ?? []).filter((d) => d.node !== n && d.from !== n && d.to !== n);
    } else if (sel?.kind === "edge") spec.edges.splice(sel.index, 1);
    else if (sel?.kind === "via") spec.edges[sel.index]!.via!.splice(sel.k, 1);
    sel = null;
    changed();
  }
});
addEventListener("resize", () => draw());

function changed() {
  dirty = true;
  soon();
}

// ─── Side panel ─────────────────────────────────────────────────────────────
function panel() {
  const p = $("props");
  if (!sel) {
    p.innerHTML = levelPanel();
    bindLevel(p);
    return;
  }
  if (sel.kind === "node") {
    const nm = sel.name, n = spec.nodes[nm]!;
    const around = spec.edges.map((e, k) => ({ e, k })).filter(({ e }) => e.from === nm || e.to === nm);
    const other = (e: EdgeSpec) => (e.from === nm ? e.to : e.from);
    const junction = around.length >= 3;
    p.innerHTML = `
      <h2>node <input id="nName" value="${nm}"></h2>
      <label>height (tier) <input id="nH" type="number" step="0.5" value="${n.h}"></label>
      <div class="row checks">
        <label><input type="checkbox" id="nEnt" ${n.entrance ? "checked" : ""}> entrance</label>
        <label><input type="checkbox" id="nExit" ${n.exit ? "checked" : ""}> exit</label>
        <label><input type="checkbox" id="nVoid" ${n.void ? "checked" : ""}> in the sky</label>
      </div>
      ${junction ? `<h3>default ways</h3>${around.map(({ e }) => {
        const from = other(e), d = (spec.defaults ?? []).find((x) => x.node === nm && x.from === from);
        return `<label>arriving from <b>${from}</b> → <select data-from="${from}"><option value="">(straightest)</option>${around.filter((a) => other(a.e) !== from).map((a) => `<option ${d?.to === other(a.e) ? "selected" : ""}>${other(a.e)}</option>`).join("")}</select></label>`;
      }).join("")}` : ""}`;
    $<HTMLInputElement>("nH").onchange = (ev) => { n.h = Number((ev.target as HTMLInputElement).value); changed(); };
    $<HTMLInputElement>("nEnt").onchange = (ev) => { set(n, "entrance", (ev.target as HTMLInputElement).checked); changed(); };
    $<HTMLInputElement>("nExit").onchange = (ev) => { set(n, "exit", (ev.target as HTMLInputElement).checked); changed(); };
    $<HTMLInputElement>("nVoid").onchange = (ev) => { set(n, "void", (ev.target as HTMLInputElement).checked); changed(); };
    $<HTMLInputElement>("nName").onchange = (ev) => rename(nm, (ev.target as HTMLInputElement).value.trim());
    p.querySelectorAll<HTMLSelectElement>("select[data-from]").forEach((s) => (s.onchange = () => {
      const from = s.dataset.from!;
      spec.defaults = (spec.defaults ?? []).filter((d) => !(d.node === nm && d.from === from));
      if (s.value) spec.defaults.push({ node: nm, from, to: s.value });
      changed();
    }));
    return;
  }
  const idx = sel.kind === "edge" ? sel.index : sel.index, e = spec.edges[idx]!;
  p.innerHTML = `
    <h2>path ${e.from} → ${e.to}</h2>
    <label>kind <select id="eKind">${["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift"].map((k) => `<option ${((e.kind ?? "walk") === k) ? "selected" : ""}>${k}</option>`).join("")}</select></label>
    <label>route <select id="eRoute">${["", "easy", "hard", "secret"].map((k) => `<option value="${k}" ${((e.route ?? "") === k) ? "selected" : ""}>${k || "(none)"}</option>`).join("")}</select></label>
    <label>name <input id="eName" value="${e.name ?? ""}" placeholder="(optional)"></label>
    <div class="row checks"><label><input type="checkbox" id="eStone" ${e.stone ? "checked" : ""}> float stone (lifts)</label><label><input type="checkbox" id="eCave" ${e.cave ? "checked" : ""}> cave</label></div>
    <div class="row"><button id="eBend">add a bend</button><button id="eFlip">flip direction</button></div>`;
  $<HTMLSelectElement>("eKind").onchange = (ev) => { const v = (ev.target as HTMLSelectElement).value; if (v === "walk") delete e.kind; else e.kind = v as EdgeSpec["kind"]; changed(); };
  $<HTMLSelectElement>("eRoute").onchange = (ev) => { const v = (ev.target as HTMLSelectElement).value; if (v) e.route = v as EdgeSpec["route"]; else delete e.route; changed(); };
  $<HTMLInputElement>("eName").onchange = (ev) => { const v = (ev.target as HTMLInputElement).value.trim(); if (v) e.name = v; else delete e.name; changed(); };
  $<HTMLInputElement>("eStone").onchange = (ev) => { set(e, "stone", (ev.target as HTMLInputElement).checked); changed(); };
  $<HTMLInputElement>("eCave").onchange = (ev) => { set(e, "cave", (ev.target as HTMLInputElement).checked); changed(); };
  $<HTMLButtonElement>("eBend").onclick = () => {
    const a = spec.nodes[e.from]!.at, b = spec.nodes[e.to]!.at, via = e.via ?? [];
    const last = via.length ? via[via.length - 1]! : a;
    via.push([Math.round((last[0] + b[0])) / 2, Math.round((last[1] + b[1])) / 2]);
    e.via = via;
    changed();
  };
  $<HTMLButtonElement>("eFlip").onclick = () => {
    [e.from, e.to] = [e.to, e.from];
    if (e.via) e.via.reverse();
    changed();
  };
}
function set<T extends object>(o: T, k: keyof T, on: boolean) {
  if (on) (o as Record<string, unknown>)[k as string] = true;
  else delete (o as Record<string, unknown>)[k as string];
}
function rename(from: string, to: string) {
  if (!to || to === from || spec.nodes[to]) return;
  spec.nodes[to] = spec.nodes[from]!;
  delete spec.nodes[from];
  for (const e of spec.edges) {
    if (e.from === from) e.from = to;
    if (e.to === from) e.to = to;
  }
  for (const d of spec.defaults ?? []) for (const k of ["node", "from", "to"] as const) if (d[k] === from) d[k] = to;
  sel = { kind: "node", name: to };
  changed();
}
function levelPanel() {
  return `<h2>${spec.name}</h2>
    <label>name <input id="lName" value="${spec.name}"></label>
    <div class="grid2">
      <label>lemmings <input id="lLem" type="number" value="${spec.lemmings}"></label>
      <label>quota <input id="lQuota" type="number" value="${spec.quota}"></label>
      <label>release (s) <input id="lRel" type="number" step="0.1" value="${spec.release}"></label>
      <label>par (s) <input id="lPar" type="number" value="${spec.par}"></label>
    </div>
    <h3>skills</h3>
    <div class="grid2">${["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp"].map((s) => `<label>${s} <input data-skill="${s}" type="number" min="0" value="${spec.skills[s as keyof LevelSpec["skills"]] ?? 0}"></label>`).join("")}</div>`;
}
function bindLevel(p: HTMLElement) {
  const num = (id: string, f: (v: number) => void) => ($<HTMLInputElement>(id).onchange = (ev) => { f(Number((ev.target as HTMLInputElement).value)); changed(); });
  $<HTMLInputElement>("lName").onchange = (ev) => { spec.name = (ev.target as HTMLInputElement).value; changed(); };
  num("lLem", (v) => (spec.lemmings = v));
  num("lQuota", (v) => (spec.quota = v));
  num("lRel", (v) => (spec.release = v));
  num("lPar", (v) => (spec.par = v));
  p.querySelectorAll<HTMLInputElement>("[data-skill]").forEach((i) => (i.onchange = () => {
    const v = Number(i.value), k = i.dataset.skill as keyof LevelSpec["skills"];
    if (v > 0) spec.skills[k] = v;
    else delete spec.skills[k];
    changed();
  }));
}

// ─── Buttons ────────────────────────────────────────────────────────────────
$<HTMLButtonElement>("save").onclick = async () => {
  const text = `// ${spec.name} — edited on the level-graph page.\n${stringifySpec(spec)}\n`;
  const r = await fetch(`/__levels/save?name=${encodeURIComponent(name)}`, { method: "POST", body: text });
  message(r.ok ? `saved ${name}.level.json5` : `couldn't save (${r.status})`, !r.ok);
  if (r.ok) dirty = false;
};
$<HTMLButtonElement>("play").onclick = () => window.open(`/play.html?file=${encodeURIComponent(name)}`, "_blank");
$<HTMLButtonElement>("apply").onclick = () => {
  try {
    spec = parseSpec($<HTMLTextAreaElement>("text").value);
    changed();
  } catch (e) {
    message(String((e as Error).message), true);
  }
};
$<HTMLButtonElement>("new").onclick = () => {
  let k = 1;
  while (allLevelFiles().includes(`new-level-${k}`)) k++;
  name = `new-level-${k}`;
  spec = {
    id: `v3-${name}`, name: `New level ${k}`, world: "meadow", lemmings: 10, quota: 7, release: 2, time: 240, par: 90, stars: [9000, 12000],
    skills: { guide: 2 },
    nodes: { start: { at: [10, 20], h: 0, entrance: true }, fork: { at: [22, 20], h: 0 }, home: { at: [36, 16], h: 0, exit: true }, edge: { at: [32, 28], h: 0 } },
    edges: [{ from: "start", to: "fork" }, { from: "fork", to: "home", via: [[28, 17]] }, { from: "fork", to: "edge", via: [[27, 25]] }],
    defaults: [{ node: "fork", from: "start", to: "edge" }],
  };
  fillFiles();
  fileSel.insertAdjacentHTML("beforeend", `<option selected>${name}</option>`);
  rebuild(true);
  fit();
  message(`new level — press save to write ${name}.level.json5`);
};
for (const id of ["flowIdle", "flowSol"]) $<HTMLInputElement>(id).onchange = () => draw();

fillFiles();
load(name);
