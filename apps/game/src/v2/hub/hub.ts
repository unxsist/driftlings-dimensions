import "./hub.css";
import { LIMITS, WORLDS, type LevelCard, type LevelTab, type World } from "@driftlings/net";
import { ICONS, applyUiPrefs, loadFonts, plain } from "../ui/kit";
import { loading } from "../ui/loading";
import { migrateSaves } from "../ui/saves";
import { onSettings, settings } from "../ui/settings";
import { audio, initAudio } from "../audio";
import { ApiError, OfflineError, getLevel, initNet, listLevels, markOffline, meIfAny, onStatus, queued, serverStatus, type ServerStatus } from "../net";
import { WORLD_INFO, levelCard, skeletonCard } from "./cards";
import { hubShell } from "./shell";
import { openSheet } from "./sheet";
import { art, button, h } from "./dom";

/**
 * The community hub (community.html): islands other players made, on a felt board in a frame of
 * lashed logs. Tabs (New, Top, Hot, Featured, Mine), a search, world chips, and pages of level
 * cards that keep coming as you scroll. Tapping a card opens its sheet (play, like, share,
 * report, leaderboard). When no server answers, the board says so kindly instead.
 */

migrateSaves();
loadFonts();
const prefs = () => applyUiPrefs({ uiScale: settings().access.uiScale, reduceMotion: settings().access.reduceMotion });
prefs();
onSettings(prefs);
const load = loading({ boot: 1, probe: 2, page: 2 });
load.begin("boot");

const TABS: { id: LevelTab; name: string; icon: string }[] = [
  { id: "new", name: "New", icon: ICONS.spark },
  { id: "top", name: "Top", icon: ICONS.star },
  { id: "hot", name: "Hot", icon: '<path d="M12 21c-4 0-6.5-2.7-6.5-6.2 0-4.3 4-6.3 4.5-10.3 3 1.6 4.6 4.6 4.3 7.3 1-.6 1.8-1.7 2-3 1.6 1.5 2.2 3.6 2.2 5.6 0 3.9-2.6 6.6-6.5 6.6z"/>' },
  { id: "featured", name: "Featured", icon: '<path d="M12 3l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16l-5.2 2.9L8 13.1l-4.4-4 5.9-.7z"/><path d="M12 16v5"/>' },
  { id: "mine", name: "Mine", icon: ICONS.driftling },
];
const EMPTY: Record<LevelTab, string> = {
  new: "No islands here yet — be the first to make one!",
  top: "No islands here yet — be the first to make one!",
  hot: "Nothing's warming up just yet. Play a few islands and give them a like!",
  featured: "No featured islands yet. The moderators pick favourites every now and then.",
  mine: "You haven't shared an island yet. Make one in Create, then share it here!",
};
const SEARCH = '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>';
const CLEAR = '<path d="M7 7l10 10M17 7L7 17"/>';

// ─── State (mirrored in the address bar, so a reload or a shared link keeps it) ──────────────
const url = new URLSearchParams(location.search);
const st = {
  tab: (TABS.some((t) => t.id === url.get("tab")) ? url.get("tab") : "new") as LevelTab,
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
  if (st.world) q.set("world", st.world);
  if (st.q.trim()) q.set("q", st.q.trim());
  const qs = q.toString();
  history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
}

// ─── The page ───────────────────────────────────────────────────────────────
const toMenu = () => (location.href = "/");
const tabs = h("div.tabs", { role: "tablist", "aria-label": "Which islands" });
const tabBtns = TABS.map((t) => {
  const b = button("button.tab", { role: "tab", id: `tab-${t.id}`, "aria-controls": "islands", "data-tab": t.id, onclick: () => pickTab(t.id) }, art(plain(t.icon, "currentColor", 2.2)), h("span", {}, t.name));
  tabs.append(b);
  return b;
});
tabs.addEventListener("keydown", (e) => {
  const k = tabBtns.indexOf(document.activeElement as HTMLButtonElement);
  if (k < 0 || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
  e.preventDefault();
  const n = (k + (e.key === "ArrowRight" ? 1 : -1) + tabBtns.length) % tabBtns.length;
  tabBtns[n]!.focus();
  pickTab(TABS[n]!.id);
});

const search = h("input.search-field", { type: "search", placeholder: "Search islands, makers or codes", "aria-label": "Search islands", maxlength: 100, enterkeyhint: "search", spellcheck: "false" });
search.value = st.q;
// The full hint where it fits; a shorter one on phones.
const narrow = matchMedia("(max-width: 700px)");
const hint = () => (search.placeholder = narrow.matches ? "Islands, makers, codes" : "Search islands, makers or codes");
narrow.addEventListener("change", hint);
hint();
const clearSearch = button("button.clear", { "aria-label": "Clear the search", hidden: !st.q, onclick: () => setQuery("", true) }, art(plain(CLEAR, "currentColor", 2.6)));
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

const chips = h("div.worlds", { role: "group", "aria-label": "World" });
const chipBtns = WORLDS.map((w) => {
  const b = button("button.world", { "aria-pressed": "false", "data-world": w, onclick: () => pickWorld(st.world === w ? null : w) }, art(plain(WORLD_INFO[w].icon, "currentColor", 2.2)), WORLD_INFO[w].name);
  chips.append(b);
  return b;
});

const toolbar = h("div.toolbar", {}, searchBox, chips);
const grid = h("div.grid", { id: "islands", role: "tabpanel", "aria-live": "polite", "aria-busy": "false" });
const more = button("button.more.sp-pill.cream", { hidden: true, onclick: () => void loadPage(false) }, "More islands");
const stateBox = h("div.state", { hidden: true });
const { root, back, board: scroller } = hubShell({
  title: "Community Islands",
  back: { label: "Menu", href: "/", aria: "Back to the menu" },
  tabs,
  board: [toolbar, grid, more, stateBox],
});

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
}

function pickTab(tab: LevelTab) {
  if (tab === st.tab) return;
  st.tab = tab;
  syncUrl();
  paintControls();
  void loadPage(true);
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
  if (st.status !== "online") return;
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
    const r = await listLevels({ tab: st.tab, q: st.q, world: st.world ?? undefined, cursor: reset ? null : st.cursor }, ctl.signal);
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
    showProblem(e instanceof ApiError ? e.message : "Something went wrong fetching the islands.");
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
  const text = searching
    ? `No islands match ${st.q.trim() ? `“${st.q.trim()}”` : ""}${st.q.trim() && st.world ? " in " : ""}${st.world ? `the ${WORLD_INFO[st.world].name} world` : ""} yet.`
    : EMPTY[st.tab];
  const actions = searching
    ? [button("button.sp-pill.cream", { onclick: () => { st.world = null; paintControls(); setQuery("", true); if (!st.q) void loadPage(true); syncUrl(); } }, "Show every island")]
    : [];
  stateCard({ cls: "empty", title: searching ? "Nothing here" : "A quiet corner", text, actions, pic: h("img.plush", { src: "/ui/kit/bloom.webp", alt: "" }) });
}

function showProblem(text: string) {
  stateCard({ cls: "problem", title: "Hmm, a tangle", text, actions: [button("button.sp-pill.moss", { onclick: () => void loadPage(true) }, "Try again")] });
}

function showOffline() {
  grid.replaceChildren();
  more.hidden = true;
  const waiting = queued().length;
  const retry = button("button.sp-pill.moss.retry", {
    onclick: async () => {
      retry.disabled = true;
      retry.lastElementChild!.textContent = "Looking…";
      const s = await serverStatus(true);
      if (s === "offline") {
        retry.disabled = false;
        retry.lastElementChild!.textContent = "Try again";
        retry.classList.remove("wiggle");
        void retry.offsetWidth;
        retry.classList.add("wiggle");
      }
    },
  }, art(plain(ICONS.restart, "#fff", 2.4)), h("span", {}, "Try again"));
  stateCard({
    cls: "offline",
    title: "The community island is out of reach right now",
    text: `It drifts in and out of the clouds. Every campaign island is still here to play${waiting ? `, and your ${waiting} finished ${waiting === 1 ? "run is" : "runs are"} kept safe to send along when it's back` : ", and runs you finish are kept safe and sent along when it's back"}.`,
    actions: [retry, button("button.sp-pbtn.camp", { onclick: () => (location.href = "/galaxy.html") }, "Play the campaign")],
    pic: h("div.drift", { "aria-hidden": "true" }, h("img.isle", { src: "/ui/kit/lantern.webp", alt: "" }), h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }), h("span.zz", {}, "z", h("i", {}, "z"), h("b", {}, "z"))),
  });
}

function showOutdated() {
  grid.replaceChildren();
  more.hidden = true;
  stateCard({
    cls: "outdated",
    title: "Update the game to see community islands",
    text: "A newer Driftlings has drifted in, and the community plays by its rules. Reload to catch up: your progress stays just as it is.",
    actions: [button("button.sp-pill.moss", { onclick: () => location.reload() }, art(plain(ICONS.restart, "#fff", 2.4)), "Reload")],
  });
}

function applyStatus(s: ServerStatus) {
  const was = st.status;
  st.status = s;
  root.dataset.status = s;
  toolbar.hidden = s !== "online";
  tabs.classList.toggle("dim", s !== "online");
  for (const b of tabBtns) b.disabled = s !== "online";
  if (s === "offline") showOffline();
  else if (s === "outdated") showOutdated();
  else if (was !== "online") void loadPage(true);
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
load.begin("probe", "Rowing out to the community islands");
await initNet();
void meIfAny().catch(() => {});
const status = await serverStatus();
load.end("probe");
load.begin("page", "Unpacking the islands");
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
