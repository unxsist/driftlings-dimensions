import "./insights.css";
import {
  FPS_BUCKETS, MIX_DIMENSIONS,
  type CommunityInsight, type CommunityMetric, type FunnelInsight, type FunnelLevel, type HealthInsight, type InsightBins, type InsightRange, type MixDimension,
  type MixInsight, type PlayersInsight,
} from "@driftlings/net";
import { loadFonts } from "../ui/kit";
import { migrateSaves } from "../ui/saves";
import { ApiError, OfflineError, initNet, insightCommunity, insightFunnel, insightHealth, insightMix, insightPlayers, meIfAny, serverStatus } from "../net";
import { barList, columns, el, fmtBytes, fmtDur, fmtMs, fmtNum, fmtPct, legend, lines, spark, stack100, table, type Series } from "./charts";

/**
 * The owner's insights page (insights.html, not linked from anywhere): who plays and how they
 * come back, where the campaign loses players, what they play on and how smoothly, what the
 * community does, and how the server is holding up. Admins only, like mod.html; everyone else is
 * told kindly that it isn't for them. A calm admin page in the game's colours: cream cards, warm
 * ink, the portal violet, honey and teal for series (validated together for colour-blind
 * readers), and a table behind every chart.
 */

migrateSaves();
loadFonts();

/** Series colours (fixed order) and the reserved status colours. */
const C = { violet: "#7448d6", honey: "#c97a12", teal: "#12968c", warn: "#e8a317", crit: "#d03b3b" };
/** started → cleared → 3 stars: one hue, light to dark. */
const FUNNEL = ["#ab90ea", "#7a52dc", "#4f2aa6"];
/** fps buckets, struggling to smooth: coral, a neutral middle, moss. */
const FPS_COLOURS = ["#c8442a", "#ec9a7c", "#d8cfbf", "#93c463", "#4d8c1f"];
const FPS_NAMES = ["under 20 fps", "20–30 fps", "30–45 fps", "45–55 fps", "55+ fps"];

const RANGES: { id: InsightRange; name: string }[] = [
  { id: "24h", name: "24 h" },
  { id: "7d", name: "7 days" },
  { id: "30d", name: "30 days" },
  { id: "90d", name: "90 days" },
];
const WORLD_NAME: Record<string, string> = { meadow: "Meadow", crystal: "Crystal", cloud: "Cloud", mushroom: "Mushroom", cove: "Cove" };
const DIM_NAME: Record<MixDimension, string> = { device: "Device", browser: "Browser", renderer: "Renderer", preset: "Graphics preset", lang: "Language", screen: "Window width" };
const DEVICE_NAME: Record<string, string> = { desktop: "Desktop (mouse)", tablet: "Tablet", touch: "Small touch screen" };
const LANG_NAME: Record<string, string> = { en: "English", nl: "Nederlands", fr: "Français", de: "Deutsch", other: "Other" };
const SCREEN_NAME: Record<string, string> = { 0: "under 768 px", 768: "768–1023 px", 1024: "1024–1365 px", 1366: "1366–1919 px", 1920: "1920–2559 px", 2560: "2560 px and up" };
const COMMUNITY: { id: CommunityMetric; name: string }[] = [
  { id: "player", name: "New players" },
  { id: "run", name: "Runs submitted" },
  { id: "verified", name: "Runs verified" },
  { id: "cleared", name: "Runs that cleared" },
  { id: "best", name: "New bests" },
  { id: "mismatch", name: "Runs refused (mismatch)" },
  { id: "publish", name: "Islands published" },
  { id: "play", name: "Island plays" },
  { id: "like", name: "Likes" },
  { id: "report", name: "Reports" },
  { id: "hide", name: "Islands hidden" },
  { id: "remove", name: "Islands removed" },
];

let range: InsightRange = (RANGES.find((r) => r.id === new URLSearchParams(location.search).get("range"))?.id) ?? "7d";

/* ------------------------------------------------------------------ the frame */

const boot = document.getElementById("boot");
const root = el("div", "in");
const rangeBtns = RANGES.map((r) => {
  const b = el("button", "in-range", r.name);
  b.type = "button";
  b.setAttribute("role", "radio");
  b.onclick = () => pickRange(r.id);
  return b;
});
const rangeBox = el("div", "in-ranges");
rangeBox.setAttribute("role", "radiogroup");
rangeBox.setAttribute("aria-label", "Date range");
rangeBox.append(...rangeBtns);
const updated = el("span", "in-updated");
const refresh = el("button", "in-refresh", "Refresh");
refresh.type = "button";
refresh.onclick = () => void loadAll();
const jump = el("nav", "in-jump");
jump.setAttribute("aria-label", "Sections");
for (const [id, name] of [["players", "Players"], ["funnel", "Campaign"], ["mix", "Devices"], ["community", "Community"], ["server", "Server"]] as const) {
  const a = el("a", "", name);
  a.href = `#${id}`;
  jump.append(a);
}
const head = el("header", "in-head");
const brand = el("div", "in-brand");
const logo = el("img", "in-logo");
logo.src = "/ui/kit/head_home.webp";
logo.alt = "";
brand.append(logo, el("div", "", ""));
brand.lastElementChild!.append(el("h1", "", "Insights"), el("p", "", "Driftlings: Dimensions · players, campaign, devices, community and server"));
const links = el("nav", "in-links");
for (const [href, name] of [["/", "Game"], ["/community.html", "Community"], ["/mod.html", "Moderation"]] as const) {
  const a = el("a", "", name);
  a.href = href;
  links.append(a);
}
head.append(brand, links);
const bar = el("div", "in-filters");
bar.append(rangeBox, jump, updated, refresh);
const main = el("main", "in-main");
root.append(head, bar, main);

function paintRanges() {
  rangeBtns.forEach((b, k) => {
    const on = RANGES[k]!.id === range;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  });
}
function pickRange(r: InsightRange) {
  if (r === range) return;
  range = r;
  history.replaceState(null, "", `${location.pathname}?range=${r}${location.hash}`);
  paintRanges();
  void loadAll();
}

/* ------------------------------------------------------------------ pieces */

/** A section: a heading, a line on what it shows, and a grid of cards. */
function section(id: string, title: string, sub: string): HTMLElement {
  const sec = el("section", "in-sec");
  sec.id = id;
  const grid = el("div", "in-grid");
  sec.append(el("h2", "", title), el("p", "in-sec-sub", sub), grid);
  return sec;
}
const gridOf = (sec: HTMLElement) => sec.querySelector(".in-grid") as HTMLElement;

/** A KPI tile: a label, a value, and an optional note under it. */
function tile(label: string, value: string, note?: string): HTMLElement {
  const t = el("div", "in-tile");
  t.append(el("span", "in-tile-l", label), el("b", "in-tile-v", value));
  if (note) t.append(el("span", "in-tile-n", note));
  return t;
}

/** Charts drawn again when the page changes width. */
const redraws: (() => void)[] = [];

/**
 * A card: a title, a note, an optional legend, the chart (drawn to its width, again on resize),
 * and a Table button that shows the same numbers as a table.
 */
function card(o: { title: string; sub?: string; legend?: HTMLElement; wide?: boolean; draw?: (host: HTMLElement) => void; tableOf?: () => HTMLElement; body?: HTMLElement[] }): HTMLElement {
  const c = el("article", `in-card${o.wide ? " wide" : ""}`);
  const top = el("div", "in-card-top");
  const titles = el("div");
  titles.append(el("h3", "", o.title));
  if (o.sub) titles.append(el("p", "in-card-sub", o.sub));
  top.append(titles);
  const plot = el("div", "in-plot");
  const tbl = el("div", "in-tablebox");
  tbl.hidden = true;
  if (o.tableOf) {
    const tb = el("button", "in-tablebtn", "Table");
    tb.type = "button";
    tb.setAttribute("aria-pressed", "false");
    tb.onclick = () => {
      const show = tbl.hidden;
      tbl.hidden = !show;
      plot.hidden = show;
      tb.setAttribute("aria-pressed", String(show));
      tb.textContent = show ? "Chart" : "Table";
      if (show) tbl.replaceChildren(o.tableOf!());
    };
    top.append(tb);
  }
  c.append(top);
  if (o.legend) c.append(o.legend);
  if (o.body) c.append(...o.body);
  if (o.draw) {
    c.append(plot, tbl);
    const draw = o.draw;
    const run = () => plot.isConnected && !plot.hidden && draw(plot);
    redraws.push(run);
    requestAnimationFrame(run);
  }
  return c;
}

const note = (text: string) => el("p", "in-note", text);

/* ------------------------------------------------------------------ time labels (UTC) */

const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLong = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
const DAY = 86_400_000;

function labelsOf(b: InsightBins): { short: string[]; long: (k: number) => string; per: string } {
  if (b.bin < DAY) {
    return {
      short: b.t.map((t) => (b.bin >= 3_600_000 && new Date(t).getUTCHours() === 0 ? dayFmt.format(t) : hourFmt.format(t))),
      long: (k) => `${dayLong.format(b.t[k]!)}, ${hourFmt.format(b.t[k]!)}–${hourFmt.format(b.t[k]! + b.bin)}`,
      per: b.bin === 3_600_000 ? "hour" : b.bin === 15 * 60_000 ? "quarter hour" : `${b.bin / 3_600_000} hours`,
    };
  }
  return { short: b.t.map((t) => dayFmt.format(t)), long: (k) => dayLong.format(b.t[k]!), per: "day" };
}

/* ------------------------------------------------------------------ players */

function players(p: PlayersInsight): HTMLElement {
  const sec = section("players", "Players", "Installs (a random id each copy of the game keeps; never an account) active in the range. Times are UTC.");
  const g = gridOf(sec);
  const L = labelsOf(p);
  const tiles = el("div", "in-tiles wide");
  tiles.append(
    tile("Active players", fmtNum(p.kpi.active), `${fmtNum(p.kpi.new)} new · ${fmtNum(p.kpi.returning)} returning`),
    tile("Sessions", fmtNum(p.kpi.sessions), `${fmtNum(p.kpi.sessionsPerDay)} a day`),
    tile("Median session", fmtDur(p.kpi.medianSession)),
    tile("Daily active", fmtNum(p.kpi.dau), "in the last 24 hours"),
    tile("Weekly active", fmtNum(p.kpi.wau), "in the last 7 days"),
    tile("Monthly active", fmtNum(p.kpi.mau), "in the last 30 days"),
    tile("Back the next day", fmtPct(p.retention.d1), `day-1 return, new players of the last ${p.retention.days} days`),
    tile("Back a week later", fmtPct(p.retention.d7), "day-7 return, same players"),
  );
  g.append(tiles);
  const series: Series[] = [
    { name: "Returning", color: C.violet, values: p.series.returning },
    { name: "New", color: C.honey, values: p.series.new },
  ];
  g.append(card({
    title: `Active players per ${L.per}`, sub: "New installs, and installs that had played before",
    legend: legend(series.map((x) => ({ name: x.name, color: x.color }))),
    draw: (host) => columns(host, { labels: L.short, series, tipTitle: L.long }),
    tableOf: () => table([L.per === "day" ? "Day" : "Time", "Active", "New", "Returning"], p.t.map((_, k) => [L.long(k), p.series.active[k]!, p.series.new[k]!, p.series.returning[k]!]), { numeric: [1, 2, 3] }),
  }));
  g.append(card({
    title: `Sessions per ${L.per}`, sub: "A session ends after 30 minutes without play",
    draw: (host) => columns(host, { labels: L.short, series: [{ name: "Sessions", color: C.teal, values: p.series.sessions }], tipTitle: L.long }),
    tableOf: () => table([L.per === "day" ? "Day" : "Time", "Sessions"], p.t.map((_, k) => [L.long(k), p.series.sessions[k]!]), { numeric: [1] }),
  }));
  if (p.trend) {
    const tr = p.trend;
    const ls: Series[] = [
      { name: "Monthly active", color: C.teal, values: tr.mau.map((v) => v || null) },
      { name: "Weekly active", color: C.violet, values: tr.wau.map((v) => v || null) },
    ];
    g.append(card({
      title: "Weekly and monthly actives", sub: "Installs active in the 7 and 30 days up to each day (from the daily roll-ups)",
      legend: legend(ls.map((x) => ({ name: x.name, color: x.color, key: "line" as const }))),
      draw: (host) => lines(host, { labels: L.short, series: ls, tipTitle: L.long }),
      tableOf: () => table(["Day", "Weekly", "Monthly"], tr.t.map((_, k) => [L.long(k), tr.wau[k]!, tr.mau[k]!]), { numeric: [1, 2] }),
    }));
  }
  const cohorts = p.retention.cohorts.slice(-14).reverse();
  const meter = (v: number | null) => {
    if (v === null) return el("span", "in-muted", "not yet");
    const m = el("span", "in-meter");
    const track = el("span", "in-meter-track");
    const f = el("i");
    f.style.width = `${Math.round(v * 100)}%`;
    track.append(f);
    m.append(track, el("span", "", fmtPct(v)));
    return m;
  };
  g.append(card({
    title: "Do new players come back?", sub: "Of the installs first seen on a day: seen again exactly 1 and 7 days later",
    body: [cohorts.length ? table(["First seen", "New", "Day 1", "Day 7"], cohorts.map((c) => [dayLong.format(c.day * DAY), c.size, meter(c.d1), meter(c.d7)]), { numeric: [1], cls: "cohorts" }) : note("No new players in these days.")],
  }));
  return sec;
}

/* ------------------------------------------------------------------ the campaign funnel */

function funnel(f: FunnelInsight): HTMLElement {
  const sec = section("funnel", "Campaign", "Per level: installs that first started it in the range, how many of those cleared it and with 3 stars; quits, restarts and the median game time of a clear.");
  const g = gridOf(sec);
  const lv = f.levels;
  const rate = (l: FunnelLevel) => (l.started ? l.finished / l.started : null);
  const enough = lv.filter((l) => l.started >= 3);
  const stuck = [...enough].sort((a, b) => (rate(a) ?? 1) - (rate(b) ?? 1)).slice(0, 4);
  const restarts = [...lv].filter((l) => l.starts >= 3).sort((a, b) => b.restarts / Math.max(1, b.starts) - a.restarts / Math.max(1, a.starts)).slice(0, 4);
  const slow = [...lv].filter((l) => l.medianSecs !== null).sort((a, b) => b.medianSecs! - a.medianSecs!).slice(0, 4);
  const num = (l: FunnelLevel) => lv.indexOf(l) + 1;
  const callout = (title: string, rows: [FunnelLevel, string][], empty: string) => {
    const c = el("article", "in-card in-callout");
    c.append(el("h3", "", title));
    if (!rows.length) c.append(note(empty));
    else {
      const ol = el("ol", "in-rank");
      for (const [l, v] of rows) {
        const li = el("li");
        li.append(el("span", "in-lvn", num(l)), el("span", "in-lvname", l.name), el("b", "", v));
        ol.append(li);
      }
      c.append(ol);
    }
    return c;
  };
  const row = el("div", "in-callouts wide");
  row.append(
    callout("Biggest drop", stuck.map((l) => [l, `${fmtPct(rate(l))} clear`]), "Not enough starts yet (3 or more a level)."),
    callout("Most restarts", restarts.map((l) => [l, `${(l.restarts / Math.max(1, l.starts)).toFixed(1)} per start`]), "Not enough starts yet."),
    callout("Longest to clear", slow.map((l) => [l, fmtDur(l.medianSecs)]), "No clears yet."),
  );
  g.append(row);
  const max = Math.max(1, ...lv.map((l) => l.started));
  const bars = (l: FunnelLevel) => {
    const box = el("div", "in-funnel");
    box.title = `${l.started} started, ${l.finished} cleared, ${l.three} with 3 stars`;
    [l.started, l.finished, l.three].forEach((v, i) => {
      const b = el("i");
      b.style.width = `${(v / max) * 100}%`;
      b.style.background = FUNNEL[i]!;
      box.append(b);
    });
    return box;
  };
  const worldTag = (w: string) => el("span", `in-world ${w}`, WORLD_NAME[w] ?? w);
  const tbl = table(
    ["#", "Level", "World", "Started", "Cleared", "3 stars", "", "Quits", "Restarts", "Median clear"],
    lv.map((l, k) => [k + 1, l.name, worldTag(l.world), l.started, l.started ? `${l.finished} (${fmtPct(rate(l))})` : "–", l.three, bars(l), l.quits, l.restarts, fmtDur(l.medianSecs)]),
    { numeric: [0, 3, 4, 5, 7, 8, 9], cls: "funnel" },
  );
  const scroll = el("div", "in-scroll");
  scroll.append(tbl);
  g.append(card({
    title: "The funnel, level by level", wide: true,
    legend: legend([{ name: "Started", color: FUNNEL[0]! }, { name: "Cleared", color: FUNNEL[1]! }, { name: "3 stars", color: FUNNEL[2]! }]),
    body: [scroll, note(`Community islands, all together: ${fmtNum(f.community.starts)} starts, ${fmtNum(f.community.passes)} clears of ${fmtNum(f.community.finishes)} finished runs, ${fmtNum(f.community.quits)} quits, ${fmtNum(f.community.restarts)} restarts.`)],
  }));
  return sec;
}

/* ------------------------------------------------------------------ the mix */

function mix(m: MixInsight): HTMLElement {
  const sec = section("mix", "Devices and settings", `Sessions by what they were played on (${fmtNum(m.sessions)} sessions sent their device), and frame rates sampled every half minute on pages with a 3D view.`);
  const g = gridOf(sec);
  const nameOf = (d: MixDimension, k: string) => (d === "device" ? DEVICE_NAME[k] : d === "lang" ? LANG_NAME[k] : d === "screen" ? SCREEN_NAME[k] : d === "renderer" ? ({ webgpu: "WebGPU", webgl: "WebGL", none: "No 3D yet" } as Record<string, string>)[k] : undefined) ?? k[0]!.toUpperCase() + k.slice(1);
  for (const d of MIX_DIMENSIONS) {
    const rows = m.dims[d].map((x) => ({ label: nameOf(d, x.k), value: x.n }));
    const total = rows.reduce((a, r) => a + r.value, 0);
    g.append(card({ title: DIM_NAME[d], body: [rows.length ? (() => { const h = el("div"); barList(h, rows, { color: C.violet, total }); return h; })() : note("Nothing yet.")] }));
  }
  const fpsRows = m.fps.map((f) => ({ label: f.preset[0]!.toUpperCase() + f.preset.slice(1), parts: FPS_BUCKETS.map((b) => f.buckets[b]), note: `${fmtNum(f.samples)} samples` }));
  g.append(card({
    title: "Frame rate by graphics preset", sub: "Who struggles: the share of half-minute samples in each band", wide: true,
    legend: legend(FPS_NAMES.map((n, i) => ({ name: n, color: FPS_COLOURS[i]! }))),
    body: [fpsRows.length ? (() => { const h = el("div"); stack100(h, fpsRows, FPS_NAMES, FPS_COLOURS); return h; })() : note("No frame-rate samples yet.")],
    tableOf: () => table(["Preset", ...FPS_NAMES, "Samples"], m.fps.map((f) => [f.preset, ...FPS_BUCKETS.map((b) => f.buckets[b]), f.samples]), { numeric: [1, 2, 3, 4, 5, 6] }),
  }));
  return sec;
}

/* ------------------------------------------------------------------ the community */

function community(c: CommunityInsight): HTMLElement {
  const sec = section("community", "Community", "What happened on the community server in the range, and how things stand now. Runs submitted, verified and plays are counted from this release on; the rest from the beginning.");
  const g = gridOf(sec);
  const L = labelsOf(c);
  const T = c.totals;
  const tiles = el("div", "in-tiles wide");
  tiles.append(
    tile("Runs submitted", fmtNum(T.run), `${fmtNum(T.verified)} verified · ${fmtNum(T.cleared)} cleared`),
    tile("Runs refused", fmtNum(T.mismatch), "the server's replay disagreed"),
    tile("Islands published", fmtNum(T.publish), `${fmtNum(T.play)} plays · ${fmtNum(T.like)} likes`),
    tile("Reports", fmtNum(T.report), `${fmtNum(T.hide)} hidden · ${fmtNum(T.remove)} removed`),
    tile("Players now", fmtNum(c.now.players), `${fmtNum(c.now.linked)} signed in with email, Google or Discord`),
    tile("Islands now", fmtNum(c.now.islandsLive), `${fmtNum(c.now.islandsHidden)} hidden · ${fmtNum(c.now.openReports)} open reports`),
  );
  g.append(tiles);
  const runs: Series[] = [
    { name: "Submitted", color: C.violet, values: c.series.run },
    { name: "Verified", color: C.teal, values: c.series.verified },
    { name: "Refused", color: C.honey, values: c.series.mismatch },
  ];
  g.append(card({
    title: `Runs per ${L.per}`, sub: "Every run is played again on the server before it's ranked",
    legend: legend(runs.map((x) => ({ name: x.name, color: x.color, key: "line" as const }))),
    draw: (host) => lines(host, { labels: L.short, series: runs, tipTitle: L.long }),
    tableOf: () => table(["Time", "Submitted", "Verified", "Refused"], c.t.map((_, k) => [L.long(k), c.series.run[k]!, c.series.verified[k]!, c.series.mismatch[k]!]), { numeric: [1, 2, 3] }),
  }));
  const small = el("div", "in-smalls");
  for (const m of COMMUNITY) {
    const cell = el("div", "in-small");
    const top = el("div", "in-small-top");
    top.append(el("span", "", m.name), el("b", "", fmtNum(T[m.id])));
    const plot = el("div", "in-small-plot");
    cell.append(top, plot);
    small.append(cell);
    const run = () => plot.isConnected && spark(plot, c.series[m.id], { color: C.violet, labels: c.t.map((_, k) => L.long(k)), name: m.name });
    redraws.push(run);
    requestAnimationFrame(run);
  }
  g.append(card({ title: `Everything, per ${L.per}`, sub: "Each on its own scale", body: [small], wide: false }));
  return sec;
}

/* ------------------------------------------------------------------ the server */

function server(h: HealthInsight): HTMLElement {
  const sec = section("server", "Server", `Requests per route, refusals (4xx) and errors (5xx), latency, the database and the build. ${h.server.rules === "fake" ? "This server runs the stand-in rules (dev only)." : ""}`);
  const g = gridOf(sec);
  const L = labelsOf(h);
  const tot = h.totals;
  const tiles = el("div", "in-tiles wide");
  const upDays = h.server.uptimeSec / 86_400;
  tiles.append(
    tile("Requests", fmtNum(tot.n), `${fmtNum(tot.n / Math.max(1, (h.to - h.from) / 3_600_000))} an hour`),
    tile("Refused (4xx)", fmtPct(tot.n ? tot.n4 / tot.n : null, 1), `${fmtNum(tot.n4)} requests`),
    tile("Errors (5xx)", fmtPct(tot.n ? tot.n5 / tot.n : null, 2), `${fmtNum(tot.n5)} requests`),
    tile("Median latency", fmtMs(tot.p50), "half of all requests are quicker"),
    tile("95th percentile", fmtMs(tot.p95), "1 in 20 requests is slower"),
    tile("Database", fmtBytes(h.db.bytes), `${fmtBytes(h.db.freeBytes)} free inside`),
    tile("Up for", upDays >= 1 ? `${upDays.toFixed(1)} days` : fmtDur(h.server.uptimeSec), `sim ${h.server.simVersion} · build ${h.server.version}${h.server.runtime ? ` · ${h.server.runtime}` : ""}`),
  );
  g.append(tiles);
  const ok = h.series.n.map((n, k) => n - h.series.n4[k]! - h.series.n5[k]!);
  const reqs: Series[] = [
    { name: "Answered", color: C.violet, values: ok },
    { name: "Refused (4xx)", color: C.warn, values: h.series.n4 },
    { name: "Error (5xx)", color: C.crit, values: h.series.n5 },
  ];
  g.append(card({
    title: `Requests per ${L.per}`,
    legend: legend(reqs.map((x) => ({ name: x.name, color: x.color }))),
    draw: (host) => columns(host, { labels: L.short, series: reqs, tipTitle: L.long }),
    tableOf: () => table(["Time", "Requests", "4xx", "5xx"], h.t.map((_, k) => [L.long(k), h.series.n[k]!, h.series.n4[k]!, h.series.n5[k]!]), { numeric: [1, 2, 3] }),
  }));
  const lat: Series[] = [
    { name: "95th percentile", color: C.violet, values: h.series.p95 },
    { name: "Median", color: C.teal, values: h.series.p50 },
  ];
  g.append(card({
    title: "Latency", sub: "Estimated from each request's time bucket",
    legend: legend(lat.map((x) => ({ name: x.name, color: x.color, key: "line" as const }))),
    draw: (host) => lines(host, { labels: L.short, series: lat, fmt: (v) => `${fmtNum(v)}`, tipTitle: L.long }),
    tableOf: () => table(["Time", "Median", "95th"], h.t.map((_, k) => [L.long(k), fmtMs(h.series.p50[k]), fmtMs(h.series.p95[k])]), { numeric: [1, 2] }),
  }));
  const routes = el("div", "in-scroll");
  routes.append(h.routes.length ? table(["Route", "Requests", "4xx", "5xx", "Median", "95th"], h.routes.map((r) => [r.route, fmtNum(r.n), fmtNum(r.n4), fmtNum(r.n5), fmtMs(r.p50), fmtMs(r.p95)]), { numeric: [1, 2, 3, 4, 5], cls: "routes" }) : note("No requests in the range."));
  g.append(card({ title: "Routes", sub: "Busiest first", wide: true, body: [routes] }));
  const errs = el("div", "in-scroll");
  const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  errs.append(h.errors.length ? table(["When (UTC)", "Route", "Status", "What"], h.errors.map((e) => [when.format(e.at), e.route, `${e.status} ${e.code}`, (() => { const p = el("pre", "in-err", e.message); return p; })()]), { cls: "errors" }) : note("No server errors. Lovely."));
  g.append(card({ title: "Recent server errors", sub: "The last 30 (kept 30 days)", body: [errs], wide: true }));
  g.append(card({ title: "Refusals by reason", sub: "4xx answers in the range", body: [h.codes.length ? (() => { const d = el("div"); barList(d, h.codes.map((c) => ({ label: c.code.replace(/_/g, " "), value: c.n })), { color: C.warn }); return d; })() : note("None.")] }));
  const sizes = h.db.tables.map((t) => ({ label: t.name, value: Math.max(0, t.rows) }));
  g.append(card({ title: "Rows per table", body: [(() => { const d = el("div"); barList(d, sizes, { color: C.teal }); return d; })()] }));
  return sec;
}

/* ------------------------------------------------------------------ loading */

let seq = 0;
async function loadAll() {
  const my = ++seq;
  main.classList.add("busy");
  refresh.disabled = true;
  try {
    const [p, f, m, c, h] = await Promise.all([insightPlayers(range), insightFunnel(range), insightMix(range), insightCommunity(range), insightHealth(range)]);
    if (my !== seq) return;
    redraws.length = 0;
    main.replaceChildren(players(p), funnel(f), mix(m), community(c), server(h));
    updated.textContent = `Updated ${hourFmt.format(Date.now())} UTC`;
  } catch (e) {
    if (my !== seq) return;
    problem(e);
  } finally {
    if (my === seq) {
      main.classList.remove("busy");
      refresh.disabled = false;
    }
  }
}

function state(title: string, text: string, action?: [string, () => void]) {
  const box = el("div", "in-state");
  const img = el("img");
  img.src = "/ui/kit/head_home.webp";
  img.alt = "";
  box.append(img, el("h2", "", title), el("p", "", text));
  if (action) {
    const b = el("button", "in-refresh", action[0]);
    b.type = "button";
    b.onclick = action[1];
    box.append(b);
  }
  main.replaceChildren(box);
}

function problem(e: unknown) {
  if (e instanceof OfflineError) state("The community island is out of reach right now", "No server answered. Try again in a moment.", ["Try again", () => void loadAll()]);
  else if (e instanceof ApiError && (e.code === "forbidden" || e.code === "unauthorized")) denied();
  else state("Hmm, a tangle", e instanceof Error ? e.message : "Something went wrong.", ["Try again", () => void loadAll()]);
}

function denied() {
  bar.hidden = true;
  state("This page is for the game's owner.", "If you're looking for islands to play, they're all on the community board.", ["To the islands", () => (location.href = "/community.html")]);
}

let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => redraws.forEach((r) => r()), 120);
}).observe(main);

// ─── Go ─────────────────────────────────────────────────────────────────────
paintRanges();
document.body.append(root);
await initNet();
const status = await serverStatus();
let me = null;
try {
  me = status === "offline" ? null : await meIfAny();
} catch {
  me = null;
}
boot?.remove();
if (status === "offline") problem(new OfflineError());
else if (!me || me.player.role !== "admin" || me.player.banned) denied();
else {
  state("Gathering…", "Counting Driftlings, runs and requests.");
  await loadAll();
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}
