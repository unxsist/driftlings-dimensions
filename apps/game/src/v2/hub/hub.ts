import "./hub.css";
import { LIMITS, WORLDS, type LevelCard, type LevelTab, type World } from "@driftlings/net";
import { ICONS, applyUiPrefs, loadFonts, plain } from "../ui/kit";
import { loading } from "../ui/loading";
import { migrateSaves } from "../ui/saves";
import { onSettings, settings } from "../ui/settings";
import { audio, initAudio } from "../audio";
import { ApiError, OfflineError, getLevel, initNet, listLevels, markOffline, meIfAny, onStatus, queued, serverStatus, startTelemetry, type ServerStatus } from "../net";
import { WORLD_INFO, levelCard, skeletonCard, worldChip } from "./cards";
import { worldPlain } from "../play/texts";
import { hubShell } from "./shell";
import { openSheet } from "./sheet";
import { art, button, h } from "./dom";
import { failText } from "./sheet";
import { boardsView, isBoardPick } from "./boards";
import { t } from "../i18n";

/**
 * The community hub (community.html): islands other players made, on a felt board in a frame of
 * lashed logs. Tabs (New, Top, Hot, Featured, Mine), a search, world chips, and pages of level
 * cards that keep coming as you scroll. Tapping a card opens its sheet (play, like, share,
 * report, leaderboard). The Leaderboards tab has the campaign's boards (hub/boards.ts). When no
 * server answers, the board says so kindly instead.
 */

migrateSaves();
loadFonts();
startTelemetry("hub");
const prefs = () => applyUiPrefs({ uiScale: settings().access.uiScale, reduceMotion: settings().access.reduceMotion });
prefs();
onSettings(prefs);
const load = loading({ boot: 1, probe: 2, page: 2 });
load.begin("boot");
// The trailer's cinematic mode (?cinema=ui: the boards stay, title cards go over them), loaded
// only when asked for (it brings the 3D pages' camera code with it).
if (new URLSearchParams(location.search).has("cinema")) void import("../cinema/cinema").then((m) => m.installCinema({}));

/** The hub's tabs: the level lists, and the campaign's leaderboards. */
type HubTab = LevelTab | "boards";
const TABS: { id: HubTab; icon: string }[] = [
  { id: "new", icon: ICONS.spark },
  { id: "top", icon: ICONS.star },
  { id: "hot", icon: '<path d="M12 21c-4 0-6.5-2.7-6.5-6.2 0-4.3 4-6.3 4.5-10.3 3 1.6 4.6 4.6 4.3 7.3 1-.6 1.8-1.7 2-3 1.6 1.5 2.2 3.6 2.2 5.6 0 3.9-2.6 6.6-6.5 6.6z"/>' },
  { id: "featured", icon: '<path d="M12 3l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16l-5.2 2.9L8 13.1l-4.4-4 5.9-.7z"/><path d="M12 16v5"/>' },
  { id: "mine", icon: ICONS.driftling },
  { id: "boards", icon: '<path d="M7.5 4h9v4.5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H5a2.5 2.5 0 0 0 2.8 3.4M16.5 6H19a2.5 2.5 0 0 1-2.8 3.4"/><path d="M12 13v3.5M8.5 20h7l-1-3.5h-5z"/>' },
];
const SEARCH = '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>';
const CLEAR = '<path d="M7 7l10 10M17 7L7 17"/>';

// ─── State (mirrored in the address bar, so a reload or a shared link keeps it) ──────────────
const url = new URLSearchParams(location.search);
const st = {
  tab: (TABS.some((t) => t.id === url.get("tab")) ? url.get("tab") : "new") as HubTab,
  world: (WORLDS.includes(url.get("world") as World) ? url.get("world") : null) as World | null,
  q: (url.get("q") ?? "").slice(0, 100),
  cursor: null as string | null,
  cards: [] as LevelCard[],
  loading: false,
  status: null as ServerStatus | null,
  seq: 0,
  ctl: null as AbortController | null,
};

function syncUrl() {
  const q = new URLSearchParams();
  if (st.tab !== "new") q.set("tab", st.tab);
  if (st.tab === "boards" && boards.pick !== "overall") q.set("board", boards.pick);
  if (st.world) q.set("world", st.world);
  if (st.q.trim()) q.set("q", st.q.trim());
  const qs = q.toString();
  history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
}

// ─── The page ───────────────────────────────────────────────────────────────
const toMenu = () => (location.href = "/");
const tabs = h("div.tabs", { role: "tablist", "aria-label": t("hub.tabsLabel") });
const tabBtns = TABS.map((tb) => {
  const b = button("button.tab", { role: "tab", id: `tab-${tb.id}`, "aria-controls": "islands", "data-tab": tb.id, onclick: () => pickTab(tb.id) }, art(plain(tb.icon, "currentColor", 2.2)), h("span", {}, t(`hub.tab.${tb.id}`)));
  tabs.append(b);
  return b;
});
/** The tabs' names each on one line: where a language's don't all fit, the row goes a little tighter (no icons). */
function fitTabs() {
  tabs.classList.remove("tight");
  if (tabs.scrollWidth > tabs.clientWidth + 1) tabs.classList.add("tight");
}
new ResizeObserver(fitTabs).observe(tabs);
void document.fonts?.ready.then(fitTabs);
tabs.addEventListener("keydown", (e) => {
  const k = tabBtns.indexOf(document.activeElement as HTMLButtonElement);
  if (k < 0 || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
  e.preventDefault();
  const n = (k + (e.key === "ArrowRight" ? 1 : -1) + tabBtns.length) % tabBtns.length;
  tabBtns[n]!.focus();
  pickTab(TABS[n]!.id);
});

const search = h("input.search-field", { type: "search", placeholder: t("hub.search"), "aria-label": t("hub.searchLabel"), maxlength: 100, enterkeyhint: "search", spellcheck: "false" });
search.value = st.q;
// The full hint where it fits; a shorter one on phones.
const narrow = matchMedia("(max-width: 700px)");
const hint = () => (search.placeholder = narrow.matches ? t("hub.searchShort") : t("hub.search"));
narrow.addEventListener("change", hint);
hint();
const clearSearch = button("button.clear", { "aria-label": t("hub.clearSearch"), hidden: !st.q, onclick: () => setQuery("", true) }, art(plain(CLEAR, "currentColor", 2.6)));
let debounce = 0;
search.addEventListener("input", () => {
  clearSearch.hidden = !search.value;
  clearTimeout(debounce);
  debounce = window.setTimeout(() => setQuery(search.value), 320);
});
search.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    clearTimeout(debounce);
    setQuery(search.value);
  } else if (e.key === "Escape" && search.value) {
    e.stopPropagation();
    setQuery("", true);
  }
});
const searchBox = h("label.search.sp-pill.cream", {}, art(plain(SEARCH, "currentColor", 2.4)), search, clearSearch);

const chips = h("div.worlds", { role: "group", "aria-label": t("hub.worldLabel") });
const chipBtns = WORLDS.map((w) => {
  const b = button("button.world", { "aria-pressed": "false", "data-world": w, onclick: () => pickWorld(st.world === w ? null : w) }, art(plain(WORLD_INFO[w].icon, "currentColor", 2.2)), worldChip(w));
  chips.append(b);
  return b;
});

const toolbar = h("div.toolbar", {}, searchBox, chips);
const grid = h("div.grid", { id: "islands", role: "tabpanel", "aria-live": "polite", "aria-busy": "false" });
const more = button("button.more.sp-pill.cream", { hidden: true, onclick: () => void loadPage(false) }, t("hub.more"));
const stateBox = h("div.state", { hidden: true });
const wantBoard = url.get("board");
const boards = boardsView({ pick: isBoardPick(wantBoard) ? wantBoard : null, onPick: () => syncUrl() });
const { root, back, board: scroller } = hubShell({
  title: t("hub.title"),
  back: { label: t("hub.menu"), href: "/", aria: t("hub.menuAria") },
  tabs,
  board: [toolbar, grid, more, stateBox, boards.root],
});

/** Islands or leaderboards on the board (while the community is reachable). */
function paintView() {
  const online = st.status === "online";
  const onBoards = online && st.tab === "boards";
  toolbar.hidden = !online || onBoards;
  grid.hidden = onBoards;
  boards.root.hidden = !onBoards;
  scroller.classList.toggle("boards-on", onBoards);
  if (onBoards) {
    more.hidden = true;
    stateBox.hidden = true;
    boards.show();
  }
}

function paintControls() {
  TABS.forEach((t, k) => {
    const on = t.id === st.tab;
    tabBtns[k]!.classList.toggle("on", on);
    tabBtns[k]!.setAttribute("aria-selected", String(on));
    tabBtns[k]!.tabIndex = on ? 0 : -1;
  });
  WORLDS.forEach((w, k) => {
    const on = st.world === w;
    chipBtns[k]!.className = `world sp-pill ${on ? `${WORLD_INFO[w].felt} on` : "stone"}`;
    chipBtns[k]!.setAttribute("aria-pressed", String(on));
  });
  grid.setAttribute("aria-labelledby", `tab-${st.tab}`);
  boards.root.setAttribute("aria-labelledby", "tab-boards");
}

function pickTab(tab: HubTab) {
  if (tab === st.tab) return;
  st.tab = tab;
  syncUrl();
  paintControls();
  paintView();
  if (tab !== "boards") void loadPage(true);
}
function pickWorld(w: World | null) {
  st.world = w;
  syncUrl();
  paintControls();
  void loadPage(true);
}
function setQuery(q: string, focus = false) {
  if (search.value !== q) search.value = q;
  clearSearch.hidden = !q;
  if (focus) search.focus();
  if (q.trim() === st.q.trim()) return;
  st.q = q;
  syncUrl();
  void loadPage(true);
}

// ─── Pages of cards ─────────────────────────────────────────────────────────
const openCard = (card: LevelCard, from?: HTMLElement) => {
  openSheet(card, {
    onChange(c) {
      const k = st.cards.findIndex((x) => x.code === c.code);
      if (k >= 0) st.cards[k] = c;
      const old = grid.querySelector<HTMLElement>(`[data-code="${c.code}"]`);
      old?.replaceWith(levelCard(c, openCard));
    },
    onHidden(code) {
      st.cards = st.cards.filter((x) => x.code !== code);
      grid.querySelector(`[data-code="${code}"]`)?.remove();
    },
    onClose() {
      (grid.querySelector<HTMLElement>(`[data-code="${card.code}"]`) ?? from)?.focus();
    },
  });
};

async function loadPage(reset: boolean) {
  if (st.status !== "online" || st.tab === "boards") return;
  if (!reset && (st.loading || !st.cursor)) return;
  const seq = ++st.seq;
  st.ctl?.abort();
  const ctl = (st.ctl = new AbortController());
  st.loading = true;
  if (reset) {
    st.cards = [];
    st.cursor = null;
    scroller.scrollTop = 0;
    grid.replaceChildren(...Array.from({ length: 8 }, skeletonCard));
  } else grid.append(...Array.from({ length: 4 }, skeletonCard));
  grid.setAttribute("aria-busy", "true");
  stateBox.hidden = true;
  more.hidden = true;
  try {
    const r = await listLevels({ tab: st.tab as LevelTab, q: st.q, world: st.world ?? undefined, cursor: reset ? null : st.cursor }, ctl.signal);
    if (seq !== st.seq) return;
    grid.querySelectorAll(".skeleton").forEach((s) => s.remove());
    const now = Date.now();
    const fresh = r.levels.filter((c) => !st.cards.some((x) => x.code === c.code));
    st.cards.push(...fresh);
    grid.append(...fresh.map((c) => levelCard(c, openCard, now)));
    st.cursor = r.next;
    more.hidden = !r.next;
    if (!st.cards.length) showEmpty();
  } catch (e) {
    if (seq !== st.seq || ctl.signal.aborted) return;
    grid.replaceChildren();
    if (e instanceof OfflineError) {
      markOffline();
      return;
    }
    showProblem(e instanceof ApiError ? failText(e, "list") : t("hub.fetchFailed"));
  } finally {
    if (seq === st.seq) {
      st.loading = false;
      grid.setAttribute("aria-busy", "false");
    }
  }
}

// More cards as the end of the board comes into view.
new IntersectionObserver((seen) => {
  if (seen.some((s) => s.isIntersecting)) void loadPage(false);
}, { root: scroller, rootMargin: "0px 0px 400px 0px" }).observe(more);

// ─── Board states: empty, offline, outdated, a problem ──────────────────────
function stateCard(o: { cls: string; title: string; text: string; actions: HTMLElement[]; pic?: HTMLElement }) {
  stateBox.className = `state ${o.cls}`;
  stateBox.replaceChildren(h("div.card-in", {}, o.pic ?? h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }), h("h2", {}, o.title), h("p", {}, o.text), h("div.actions", {}, ...o.actions)));
  stateBox.hidden = false;
}

function showEmpty() {
  const searching = !!st.q.trim() || !!st.world;
  const q = st.q.trim(), world = st.world ? worldPlain(st.world) : "";
  const text = searching
    ? q && world ? t("hub.noMatchBoth", { q, world }) : q ? t("hub.noMatch", { q }) : t("hub.noMatchWorld", { world })
    : t(`hub.empty.${st.tab as LevelTab}`);
  const actions = searching
    ? [button("button.sp-pill.cream", { onclick: () => { st.world = null; paintControls(); setQuery("", true); if (!st.q) void loadPage(true); syncUrl(); } }, t("hub.showAll"))]
    : [];
  stateCard({ cls: "empty", title: searching ? t("hub.nothing") : t("hub.quiet"), text, actions, pic: h("img.plush", { src: "/ui/kit/bloom.webp", alt: "" }) });
}

function showProblem(text: string) {
  stateCard({ cls: "problem", title: t("hub.tangle"), text, actions: [button("button.sp-pill.moss", { onclick: () => void loadPage(true) }, t("hub.tryAgain"))] });
}

function showOffline() {
  grid.replaceChildren();
  more.hidden = true;
  const waiting = queued().length;
  const retry = button("button.sp-pill.moss.retry", {
    onclick: async () => {
      retry.disabled = true;
      retry.lastElementChild!.textContent = t("hub.looking");
      const s = await serverStatus(true);
      if (s === "offline") {
        retry.disabled = false;
        retry.lastElementChild!.textContent = t("hub.tryAgain");
        retry.classList.remove("wiggle");
        void retry.offsetWidth;
        retry.classList.add("wiggle");
      }
    },
  }, art(plain(ICONS.restart, "#fff", 2.4)), h("span", {}, t("hub.tryAgain")));
  stateCard({
    cls: "offline",
    title: t("hub.offlineTitle"),
    text: waiting ? t("hub.offlineWaiting", { n: waiting }) : t("hub.offline"),
    actions: [retry, button("button.sp-pbtn.camp", { onclick: () => (location.href = "/galaxy.html") }, t("hub.campaign"))],
    pic: h("div.drift", { "aria-hidden": "true" }, h("img.isle", { src: "/ui/kit/lantern.webp", alt: "" }), h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }), h("span.zz", {}, "z", h("i", {}, "z"), h("b", {}, "z"))),
  });
}

function showOutdated() {
  grid.replaceChildren();
  more.hidden = true;
  stateCard({
    cls: "outdated",
    title: t("hub.outdatedTitle"),
    text: t("hub.outdated"),
    actions: [button("button.sp-pill.moss", { onclick: () => location.reload() }, art(plain(ICONS.restart, "#fff", 2.4)), t("hub.reload"))],
  });
}

function applyStatus(s: ServerStatus) {
  const was = st.status;
  st.status = s;
  root.dataset.status = s;
  tabs.classList.toggle("dim", s !== "online");
  for (const b of tabBtns) b.disabled = s !== "online";
  paintView();
  if (s === "offline") showOffline();
  else if (s === "outdated") showOutdated();
  else if (was !== "online" && st.tab !== "boards") void loadPage(true);
}

// ─── Keys, sound ────────────────────────────────────────────────────────────
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape" && !e.defaultPrevented) {
    if ((document.activeElement === search && search.value) || document.querySelector(".hb-sheet-wrap, .hb-account")) return;
    toMenu();
  } else if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA" && !toolbar.hidden) {
    e.preventDefault();
    search.focus();
  }
});
addEventListener("pointerdown", () => void initAudio().then(() => {
  const a = settings().audio;
  audio.setVolumes({ master: a.master, music: 0, sfx: a.sfx, voice: a.voices });
}), { once: true });

// ─── Go ─────────────────────────────────────────────────────────────────────
paintControls();
load.end("boot");
load.begin("probe", t("load.rowing"));
await initNet();
void meIfAny().catch(() => {});
const status = await serverStatus();
load.end("probe");
load.begin("page", t("load.unpacking"));
onStatus(applyStatus);
applyStatus(status);
// Wait for the first page (or a state card) before the loading screen goes.
while (st.loading) await new Promise((r) => setTimeout(r, 50));
load.end("page");
requestAnimationFrame(() => load.finish());
(tabBtns.find((b) => b.classList.contains("on")) ?? back).focus({ preventScroll: true });

// A card to open straight away (`?open=<code>`).
const want = url.get("open");
if (want && status === "online") {
  getLevel(want.replace(/-/g, "").toUpperCase())
    .then((d) => openCard(d.level))
    .catch(() => {});
}

(window as unknown as Record<string, unknown>).__hub = { st, loadPage, openCard, serverStatus, LIMITS };
