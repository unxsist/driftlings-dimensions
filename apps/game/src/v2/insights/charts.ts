/**
 * Small hand-made charts for the insights page (SVG and plain HTML, no library): stacked columns,
 * lines with a crosshair, horizontal bar lists, 100% stacked bars and sparkline columns. Thin
 * marks, a 2px gap between touching fills, rounded data ends, hairline grids, one y-axis, and a
 * tooltip on every chart (values first). Every name goes in as text.
 */

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
}

const NS = "http://www.w3.org/2000/svg";
const GAP = 2;

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string | number): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = String(text);
  return e;
}

/* ------------------------------------------------------------------ numbers */

const nf = new Intl.NumberFormat("en-GB");
export const fmtNum = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return nf.format(Math.round(n * 10) / 10);
};
export const fmtPct = (v: number | null | undefined, digits = 0): string => (v === null || v === undefined || !Number.isFinite(v) ? "–" : `${(v * 100).toFixed(digits)}%`);
export const fmtDur = (sec: number | null | undefined): string => {
  if (sec === null || sec === undefined) return "–";
  const s0 = Math.round(sec);
  if (s0 < 60) return `${s0}s`;
  const m = Math.floor(s0 / 60), r = s0 % 60;
  if (m < 60) return r ? `${m}m ${r}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
};
export const fmtMs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "–" : ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`);
export const fmtBytes = (b: number): string => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(2)} GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** A round axis top and its ticks (0 and 3–4 steps). */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { top, ticks };
}

/* ------------------------------------------------------------------ the tooltip */

let tipEl: HTMLDivElement | null = null;

/** The one tooltip: a title, then each row's value (strong) and name, keyed by a short stroke or swatch. */
export function showTip(x: number, y: number, title: string, rows: { name: string; color?: string; value: string; key?: "line" | "rect" }[]) {
  if (!tipEl) {
    tipEl = el("div", "in-tip");
    tipEl.setAttribute("role", "status");
    document.body.append(tipEl);
  }
  tipEl.replaceChildren(el("div", "in-tip-t", title), ...rows.map((r) => {
    const row = el("div", "in-tip-r");
    if (r.color) {
      const k = el("i", `in-key ${r.key ?? "rect"}`);
      k.style.background = r.color;
      row.append(k);
    }
    row.append(el("b", "", r.value), el("span", "", r.name));
    return row;
  }));
  tipEl.hidden = false;
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  const left = Math.min(innerWidth - w - 8, Math.max(8, x + 14));
  const top = y + h + 20 > innerHeight ? y - h - 12 : y + 14;
  tipEl.style.transform = `translate(${left}px, ${Math.max(8, top)}px)`;
}
export function hideTip() {
  if (tipEl) tipEl.hidden = true;
}

/* ------------------------------------------------------------------ axes */

interface Frame {
  svg: SVGSVGElement;
  w: number;
  h: number;
  l: number;
  r: number;
  t: number;
  b: number;
  y: (v: number) => number;
}

function frame(host: HTMLElement, max: number, fmt: (n: number) => string, height = 210): Frame {
  const w = Math.max(240, host.clientWidth), h = height;
  const { top, ticks } = niceScale(max);
  const l = Math.max(30, ...ticks.map((v) => fmt(v).length * 7 + 10)), r = 10, t = 10, b = 26;
  const svg = s("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: "in-svg" });
  const y = (v: number) => t + (h - t - b) * (1 - v / top);
  for (const v of ticks) {
    svg.append(s("line", { x1: l, x2: w - r, y1: y(v), y2: y(v), class: v === 0 ? "in-base" : "in-grid" }));
    const lab = s("text", { x: l - 8, y: y(v) + 4, "text-anchor": "end", class: "in-tick" });
    lab.textContent = fmt(v);
    svg.append(lab);
  }
  host.replaceChildren(svg);
  return { svg, w, h, l, r, t, b, y };
}

/** X labels: about `room` px apart, never crowding. */
function xLabels(f: Frame, labels: string[], xAt: (k: number) => number) {
  const n = labels.length;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((f.w - f.l - f.r) / 72))));
  for (let k = 0; k < n; k++) {
    if (k % every && k !== n - 1) continue;
    if (k !== n - 1 && n - 1 - k < every * 0.6) continue;
    const t = s("text", { x: xAt(k), y: f.h - 8, "text-anchor": k === n - 1 ? "end" : k === 0 ? "start" : "middle", class: "in-tick" });
    t.textContent = labels[k]!;
    f.svg.append(t);
  }
}

/** A bar's path: square at the bottom, 4px rounded at the top. */
function barPath(x: number, y0: number, w: number, h: number, round: boolean): string {
  const r = round ? Math.min(4, w / 2, h) : 0;
  const top = y0 - h;
  return `M${x},${y0}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${y0}Z`;
}

/* ------------------------------------------------------------------ stacked columns */

export function columns(host: HTMLElement, o: { labels: string[]; series: Series[]; fmt?: (n: number) => string; tipTitle?: (k: number) => string; height?: number }) {
  const fmt = o.fmt ?? fmtNum;
  const n = o.labels.length;
  const sums = o.labels.map((_, k) => o.series.reduce((a, se) => a + (se.values[k] ?? 0), 0));
  const f = frame(host, Math.max(...sums, 0), fmt, o.height);
  const band = (f.w - f.l - f.r) / n;
  const bw = Math.max(2, Math.min(24, band * 0.72));
  const xAt = (k: number) => f.l + band * k + band / 2;
  const y0 = f.y(0);
  for (let k = 0; k < n; k++) {
    const g = s("g", { class: "in-col" });
    let base = y0;
    const parts = o.series.map((se) => ({ se, v: se.values[k] ?? 0 })).filter((p) => p.v > 0);
    parts.forEach((p, i) => {
      const hgt = y0 - f.y(p.v);
      const gap = i > 0 ? GAP : 0;
      const h2 = Math.max(0, hgt - gap);
      if (h2 > 0) g.append(s("path", { d: barPath(xAt(k) - bw / 2, base - gap, bw, h2, i === parts.length - 1), fill: p.se.color }));
      base -= hgt;
    });
    const hit = s("rect", { x: f.l + band * k, y: f.t, width: band, height: y0 - f.t, fill: "transparent", tabindex: 0 });
    const tip = (ev: { clientX: number; clientY: number }) =>
      showTip(ev.clientX, ev.clientY, o.tipTitle?.(k) ?? o.labels[k]!, [
        ...o.series.map((se) => ({ name: se.name, color: se.color, value: fmt(se.values[k] ?? 0) })).reverse(),
        ...(o.series.length > 1 ? [{ name: "total", value: fmt(sums[k]!) }] : []),
      ]);
    hit.addEventListener("pointermove", (ev) => {
      g.classList.add("on");
      tip(ev);
    });
    hit.addEventListener("pointerleave", () => {
      g.classList.remove("on");
      hideTip();
    });
    hit.addEventListener("focus", () => {
      const r = hit.getBoundingClientRect();
      g.classList.add("on");
      tip({ clientX: r.left + r.width / 2, clientY: r.top + 20 });
    });
    hit.addEventListener("blur", () => {
      g.classList.remove("on");
      hideTip();
    });
    g.append(hit);
    f.svg.append(g);
  }
  xLabels(f, o.labels, xAt);
}

/* ------------------------------------------------------------------ lines */

export function lines(host: HTMLElement, o: { labels: string[]; series: Series[]; fmt?: (n: number) => string; tipTitle?: (k: number) => string; height?: number }) {
  const fmt = o.fmt ?? fmtNum;
  const n = o.labels.length;
  const max = Math.max(0, ...o.series.flatMap((se) => se.values.filter((v): v is number => v !== null)));
  const f = frame(host, max, fmt, o.height);
  const xAt = (k: number) => (n === 1 ? (f.l + f.w - f.r) / 2 : f.l + ((f.w - f.l - f.r) * k) / (n - 1));
  for (const se of o.series) {
    let d = "";
    let pen = false;
    se.values.forEach((v, k) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${xAt(k).toFixed(1)},${f.y(v).toFixed(1)}`;
      pen = true;
    });
    f.svg.append(s("path", { d, fill: "none", stroke: se.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    const lastK = se.values.map((v, k) => (v === null ? -1 : k)).filter((k) => k >= 0).pop();
    if (lastK !== undefined) f.svg.append(s("circle", { cx: xAt(lastK), cy: f.y(se.values[lastK]!), r: 4, fill: se.color, class: "in-dot" }));
  }
  const cross = s("line", { y1: f.t, y2: f.y(0), class: "in-cross", visibility: "hidden" });
  const dots = o.series.map((se) => s("circle", { r: 4, fill: se.color, class: "in-dot", visibility: "hidden" }));
  f.svg.append(cross, ...dots);
  const hit = s("rect", { x: f.l, y: f.t, width: f.w - f.l - f.r, height: f.y(0) - f.t, fill: "transparent", tabindex: 0 });
  let at = n - 1;
  const point = (k: number, cx: number, cy: number) => {
    at = k;
    const x = xAt(k);
    cross.setAttribute("x1", String(x));
    cross.setAttribute("x2", String(x));
    cross.setAttribute("visibility", "visible");
    o.series.forEach((se, i) => {
      const v = se.values[k];
      dots[i]!.setAttribute("visibility", v === null || v === undefined ? "hidden" : "visible");
      if (v !== null && v !== undefined) {
        dots[i]!.setAttribute("cx", String(x));
        dots[i]!.setAttribute("cy", String(f.y(v)));
      }
    });
    showTip(cx, cy, o.tipTitle?.(k) ?? o.labels[k]!, o.series.map((se) => ({ name: se.name, color: se.color, key: "line" as const, value: se.values[k] === null ? "–" : fmt(se.values[k] ?? 0) })));
  };
  hit.addEventListener("pointermove", (ev) => {
    const box = f.svg.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * f.w;
    const k = Math.max(0, Math.min(n - 1, Math.round(((x - f.l) / (f.w - f.l - f.r)) * (n - 1))));
    point(k, ev.clientX, ev.clientY);
  });
  const off = () => {
    cross.setAttribute("visibility", "hidden");
    dots.forEach((d) => d.setAttribute("visibility", "hidden"));
    hideTip();
  };
  hit.addEventListener("pointerleave", off);
  hit.addEventListener("blur", off);
  hit.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    const k = Math.max(0, Math.min(n - 1, at + (ev.key === "ArrowRight" ? 1 : -1)));
    const r = f.svg.getBoundingClientRect();
    point(k, r.left + (xAt(k) / f.w) * r.width, r.top + 30);
  });
  hit.addEventListener("focus", () => {
    const r = f.svg.getBoundingClientRect();
    point(at, r.left + (xAt(at) / f.w) * r.width, r.top + 30);
  });
  f.svg.append(hit);
  xLabels(f, o.labels, xAt);
}

/* ------------------------------------------------------------------ bar lists */

/** Horizontal bars, one series: a label, the bar (its value at the tip), sorted as given. */
export function barList(host: HTMLElement, rows: { label: string; value: number; note?: string }[], o: { color: string; fmt?: (n: number) => string; total?: number }) {
  const fmt = o.fmt ?? fmtNum;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const list = el("div", "in-bars");
  for (const r of rows) {
    const row = el("div", "in-bar");
    const track = el("div", "in-bar-track");
    const fill = el("i", "in-bar-fill");
    fill.style.width = `${(r.value / max) * 100}%`;
    fill.style.background = o.color;
    track.append(fill);
    const share = o.total ? ` · ${fmtPct(r.value / o.total)}` : "";
    row.append(el("span", "in-bar-label", r.label), track, el("span", "in-bar-val", `${fmt(r.value)}${share}`));
    if (r.note) row.title = r.note;
    list.append(row);
  }
  host.replaceChildren(list);
}

/** 100% stacked bars (one per row) in ordered colours, 2px gaps; hover a part for its share. */
export function stack100(host: HTMLElement, rows: { label: string; parts: number[]; note: string }[], names: string[], colors: string[]) {
  const list = el("div", "in-stacks");
  for (const r of rows) {
    const total = r.parts.reduce((a, b) => a + b, 0);
    const row = el("div", "in-stack");
    const bar = el("div", "in-stack-bar");
    r.parts.forEach((v, i) => {
      if (!v) return;
      const part = el("i", "in-stack-part");
      part.style.flexGrow = String(v);
      part.style.background = colors[i]!;
      part.tabIndex = 0;
      const tip = (x: number, y: number) => showTip(x, y, `${r.label}: ${names[i]}`, [{ name: `of ${fmtNum(total)} samples`, color: colors[i], value: `${fmtPct(v / total)} (${fmtNum(v)})` }]);
      part.addEventListener("pointermove", (ev) => tip(ev.clientX, ev.clientY));
      part.addEventListener("pointerleave", hideTip);
      part.addEventListener("focus", () => {
        const b = part.getBoundingClientRect();
        tip(b.left + b.width / 2, b.top);
      });
      part.addEventListener("blur", hideTip);
      bar.append(part);
    });
    row.append(el("span", "in-bar-label", r.label), bar, el("span", "in-bar-val", r.note));
    list.append(row);
  }
  host.replaceChildren(list);
}

/** A sparkline of columns: one series, no axes (its total sits beside it). */
export function spark(host: HTMLElement, values: number[], o: { color: string; labels: string[]; name: string }) {
  const w = Math.max(120, host.clientWidth), h = 46;
  const max = Math.max(1, ...values);
  const svg = s("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: "in-svg" });
  const band = w / values.length;
  const bw = Math.max(1.5, Math.min(10, band - GAP));
  svg.append(s("line", { x1: 0, x2: w, y1: h - 0.5, y2: h - 0.5, class: "in-base" }));
  values.forEach((v, k) => {
    const hgt = (v / max) * (h - 4);
    if (hgt > 0) svg.append(s("path", { d: barPath(band * k + (band - bw) / 2, h - 1, bw, Math.max(1, hgt), true), fill: o.color }));
    const hit = s("rect", { x: band * k, y: 0, width: band, height: h, fill: "transparent" });
    hit.addEventListener("pointermove", (ev) => showTip(ev.clientX, ev.clientY, o.labels[k]!, [{ name: o.name, color: o.color, value: fmtNum(v) }]));
    hit.addEventListener("pointerleave", hideTip);
    svg.append(hit);
  });
  host.replaceChildren(svg);
}

/** A legend: a swatch (or a line key) and a name for each series. */
export function legend(items: { name: string; color: string; key?: "line" | "rect" }[]): HTMLElement {
  const box = el("div", "in-legend");
  for (const it of items) {
    const k = el("i", `in-key ${it.key ?? "rect"}`);
    k.style.background = it.color;
    const row = el("span", "in-legend-item");
    row.append(k, document.createTextNode(it.name));
    box.append(row);
  }
  return box;
}

/** A plain table (the view behind every chart, and the page's lists). */
export function table(head: string[], rows: (string | number | Node)[][], o: { numeric?: number[]; cls?: string } = {}): HTMLTableElement {
  const tbl = el("table", `in-table ${o.cls ?? ""}`.trim());
  const thead = el("thead");
  const hr = el("tr");
  head.forEach((hd, i) => {
    const th = el("th", o.numeric?.includes(i) ? "num" : "", hd);
    th.scope = "col";
    hr.append(th);
  });
  thead.append(hr);
  const tbody = el("tbody");
  for (const r of rows) {
    const tr = el("tr");
    r.forEach((c, i) => {
      const td = el("td", o.numeric?.includes(i) ? "num" : "");
      if (c instanceof Node) td.append(c);
      else td.textContent = String(c);
      tr.append(td);
    });
    tbody.append(tr);
  }
  tbl.append(thead, tbody);
  return tbl;
}
