import "./hub.css";
import "./mod.css";
import type { LevelCard, ModActionView, ModLevelAction, ModQueueResponse, ReportView } from "@driftlings/net";
import { ICONS, applyUiPrefs, loadFonts, plain } from "../ui/kit";
import { loading } from "../ui/loading";
import { migrateSaves } from "../ui/saves";
import { settings } from "../ui/settings";
import { ApiError, OfflineError, initNet, listLevels, meIfAny, modActions, modLevel, modPlayer, modQueue, serverStatus } from "../net";
import { WORLD_INFO, thumb, worldBadge } from "./cards";
import { ago, art, button, h, toast } from "./dom";
import { hubShell } from "./shell";
import { prettyCode } from "./sheet";

/**
 * The moderation page (mod.html, not linked from anywhere): the queue of hidden and reported
 * islands with their reports, and restore / remove / feature / review; banning an island's
 * author; picking featured islands; and the moderation log. Admins only; everyone else is told
 * kindly that it isn't for them.
 */

migrateSaves();
loadFonts();
applyUiPrefs({ uiScale: settings().access.uiScale, reduceMotion: settings().access.reduceMotion });
const load = loading({ check: 1 });

type Tab = "queue" | "feature" | "log";
const TABS: { id: Tab; name: string; icon: string }[] = [
  { id: "queue", name: "Queue", icon: '<path d="M5.5 21V4"/><path d="M5.5 4.5c4-2 6.5 2 11 0v8.5c-4.5 2-7-2-11 0"/>' },
  { id: "feature", name: "Feature", icon: ICONS.star },
  { id: "log", name: "Log", icon: ICONS.book },
];
const REASON: Record<ReportView["reason"], string> = { rude: "Unkind or rude", spam: "Spam", broken: "Broken", copied: "Copied", other: "Something else" };
const ACTION_WORD: Record<string, string> = {
  restore: "restored", remove: "removed", feature: "featured", unfeature: "unfeatured", review: "marked reviewed",
  ban: "banned", unban: "unbanned", auto_hide: "hid (automatically)", delete: "deleted their own", make_admin: "made a moderator", revoke_admin: "revoked moderator",
};

let tab: Tab = (new URLSearchParams(location.search).get("tab") as Tab) || "queue";
if (!TABS.some((t) => t.id === tab)) tab = "queue";
const banned = new Set<string>();
let log: ModActionView[] = [];

const tabs = h("div.tabs", { role: "tablist", "aria-label": "Moderation" });
const tabBtns = TABS.map((t) => {
  const b = button("button.tab", { role: "tab", onclick: () => pick(t.id) }, art(plain(t.icon, "currentColor", 2.2)), h("span", {}, t.name));
  tabs.append(b);
  return b;
});
const body = h("div.mod-body", { "aria-live": "polite" });
const { root } = hubShell({ title: "Moderation", back: { label: "Islands", href: "/community.html", aria: "Back to the community islands" }, tabs, board: [body] });
root.classList.add("mod");

function paintTabs() {
  TABS.forEach((t, k) => {
    tabBtns[k]!.classList.toggle("on", t.id === tab);
    tabBtns[k]!.setAttribute("aria-selected", String(t.id === tab));
  });
}
function pick(t: Tab) {
  tab = t;
  history.replaceState(null, "", `${location.pathname}?tab=${t}`);
  paintTabs();
  void show();
}

/** A centred note on the board (denied, offline, empty, a problem). */
function note(title: string, text: string, actions: HTMLElement[] = []) {
  body.replaceChildren(h("div.state", {}, h("div.card-in", {}, h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }), h("h2", {}, title), h("p", {}, text), h("div.actions", {}, ...actions))));
}

async function refreshLog() {
  log = (await modActions(200)).actions;
  banned.clear();
  // Oldest first, so the latest ban or unban wins.
  for (const a of [...log].reverse()) {
    if (a.action === "ban") banned.add(a.target);
    else if (a.action === "unban") banned.delete(a.target);
  }
}

async function show() {
  body.replaceChildren(h("p.mod-wait", {}, "Gathering…"));
  try {
    if (tab === "queue") showQueue(await modQueue());
    else if (tab === "feature") showFeature((await listLevels({ tab: "top" })).levels);
    else {
      await refreshLog();
      showLog();
    }
  } catch (e) {
    problem(e);
  }
}

function problem(e: unknown) {
  if (e instanceof OfflineError) note("The community island is out of reach right now", "No server answered. Try again in a moment.", [button("button.sp-pill.moss", { onclick: () => void show() }, "Try again")]);
  else if (e instanceof ApiError && e.code === "forbidden") denied();
  else note("Hmm, a tangle", e instanceof Error ? e.message : "Something went wrong.", [button("button.sp-pill.moss", { onclick: () => void show() }, "Try again")]);
}

function denied() {
  tabs.style.visibility = "hidden";
  note("This page is for moderators.", "If you're looking for islands to play, they're all on the community board.", [button("button.sp-pill.moss", { onclick: () => (location.href = "/community.html") }, "To the islands")]);
}

// ─── The queue ──────────────────────────────────────────────────────────────
function showQueue(q: ModQueueResponse) {
  if (!q.levels.length) {
    note("All quiet", "Nothing hidden, nothing reported. Lovely.");
    return;
  }
  body.replaceChildren(h("p.mod-intro", {}, `${q.levels.length} ${q.levels.length === 1 ? "island needs" : "islands need"} a look. Reported islands hide after 3 reports (or 1 from an established player).`), ...q.levels.map(queueRow));
}

function queueRow(l: ModQueueResponse["levels"][number]): HTMLElement {
  const noteField = h("input.mod-note", { type: "text", maxlength: 500, placeholder: "Note for the log (optional)", "aria-label": `Note about ${l.title}` });
  const act = (action: ModLevelAction, label: string, felt: string, confirmText?: string) => {
    const b = button(`button.sp-pill.${felt}`, {
      onclick: async () => {
        if (confirmText && b.dataset.armed !== "1") {
          b.dataset.armed = "1";
          b.textContent = confirmText;
          setTimeout(() => {
            if (b.isConnected && b.dataset.armed === "1") {
              b.dataset.armed = "";
              b.textContent = label;
            }
          }, 4000);
          return;
        }
        b.disabled = true;
        try {
          await modLevel(l.code, action, noteField.value.trim() || undefined);
          toast(`“${l.title}” ${ACTION_WORD[action] ?? action}.`);
          void show();
        } catch (e) {
          b.disabled = false;
          toast(e instanceof Error ? e.message : "That didn't work.", "warn");
        }
      },
    }, label);
    return b;
  };
  const open = l.reports.filter((r) => r.status === "open");
  return h(
    "article.mod-row",
    { "aria-label": l.title },
    h("div.mod-pic", {}, (() => {
      const t = thumb(l);
      t.append(worldBadge(l.world));
      return t;
    })()),
    h(
      "div.mod-main",
      {},
      h("div.mod-tags", {}, h("span", { class: `sp-pill ${l.status === "hidden" ? "peach" : l.status === "removed" ? "stone" : "sage"}` }, l.status === "hidden" ? "Hidden" : l.status === "removed" ? "Removed" : "Live"), l.reviewed ? h("span.sp-pill.sky", {}, "Reviewed") : null, l.featured ? h("span.sp-pill.gold", {}, "Featured") : null, h("span.code", {}, prettyCode(l.code))),
      h("h3", {}, l.title),
      h("p.by", {}, "by ", h("b", {}, l.author.name), " · ", WORLD_INFO[l.world]?.name ?? l.world, " · ", `${l.plays} plays, ${l.likes} likes`),
      l.about ? h("p.about", {}, l.about) : null,
      h(
        "ul.reports",
        { "aria-label": "Reports" },
        ...l.reports.map((r) =>
          h("li", { class: r.status }, h("b", {}, REASON[r.reason] ?? r.reason), r.note ? h("span.note", {}, `“${r.note}”`) : null, h("span.who", {}, `${r.reporter.name} · ${ago(r.createdAt)}${r.status !== "open" ? ` · ${r.status}` : ""}`)),
        ),
      ),
      h("p.mod-count", {}, `${open.length} open ${open.length === 1 ? "report" : "reports"}`),
      noteField,
      h(
        "div.mod-acts",
        {},
        l.status !== "live" ? act("restore", "Restore", "moss") : null,
        l.status !== "removed" ? act("remove", "Remove", "peach", "Really remove?") : null,
        l.featured ? act("unfeature", "Unfeature", "stone") : l.status === "live" ? act("feature", "Feature", "gold") : null,
        !l.reviewed ? act("review", "Mark reviewed", "sky") : null,
        banButton(l.author, () => noteField.value.trim()),
      ),
    ),
  );
}

function banButton(author: { id: string; name: string }, noteOf: () => string): HTMLElement {
  const isBanned = banned.has(author.id);
  const b = button(`button.ban.sp-pill.${isBanned ? "sage" : "pink"}`, {
    onclick: async () => {
      const action = banned.has(author.id) ? "unban" : "ban";
      if (action === "ban" && b.dataset.armed !== "1") {
        b.dataset.armed = "1";
        b.textContent = `Really ban ${author.name}?`;
        return;
      }
      b.disabled = true;
      try {
        await modPlayer(author.id, action, noteOf() || undefined);
        if (action === "ban") banned.add(author.id);
        else banned.delete(author.id);
        toast(`${author.name} ${ACTION_WORD[action]}.`);
        void show();
      } catch (e) {
        b.disabled = false;
        toast(e instanceof Error ? e.message : "That didn't work.", "warn");
      }
    },
  }, isBanned ? `Unban ${author.name}` : "Ban author");
  return b;
}

// ─── Featuring ──────────────────────────────────────────────────────────────
function showFeature(levels: LevelCard[]) {
  if (!levels.length) {
    note("No islands yet", "Once players share islands, the best ones can be featured here.");
    return;
  }
  const rows = levels.map((l) => {
    const b = button(`button.sp-pill.${l.featured ? "gold on" : "stone"}`, {
      "aria-pressed": String(l.featured),
      onclick: async () => {
        b.disabled = true;
        try {
          await modLevel(l.code, l.featured ? "unfeature" : "feature");
          toast(`“${l.title}” ${l.featured ? "unfeatured" : "featured"}.`);
          void show();
        } catch (e) {
          b.disabled = false;
          toast(e instanceof Error ? e.message : "That didn't work.", "warn");
        }
      },
    }, art(plain(ICONS.star, "currentColor", 2.2)), l.featured ? "Featured" : "Feature");
    const t = thumb(l);
    t.append(worldBadge(l.world));
    return h("div.mod-feat", {}, t, h("div.mod-feat-txt", {}, h("b", {}, l.title), h("span", {}, `by ${l.author.name} · ${l.likes} likes · ${l.plays} plays`)), b);
  });
  body.replaceChildren(h("p.mod-intro", {}, "The most-liked live islands. Featured ones show on the hub's Featured tab."), h("div.mod-feat-list", {}, ...rows));
}

// ─── The log ────────────────────────────────────────────────────────────────
function showLog() {
  if (!log.length) {
    note("Nothing logged yet", "Every moderation step will be written down here.");
    return;
  }
  const rows = log.map((a) =>
    h(
      "tr",
      {},
      h("td.when", { title: new Date(a.at).toLocaleString("en-GB") }, ago(a.at)),
      h("td.who", {}, a.actor?.name ?? "The island itself"),
      h("td.what", {}, ACTION_WORD[a.action] ?? a.action),
      h("td.target", {}, a.target.length === 8 ? prettyCode(a.target) : a.target),
      h("td.note", {}, a.note),
    ),
  );
  body.replaceChildren(
    h("table.mod-log", {}, h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Who"), h("th", {}, "Did"), h("th", {}, "To"), h("th", {}, "Note"))), h("tbody", {}, ...rows)),
  );
}

// ─── Go ─────────────────────────────────────────────────────────────────────
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".hb-account")) location.href = "/community.html";
});
paintTabs();
load.begin("check", "Checking your lantern");
await initNet();
const status = await serverStatus();
let me = null;
try {
  me = status === "offline" ? null : await meIfAny();
} catch {
  me = null;
}
load.end("check");
load.finish();
if (status === "offline") problem(new OfflineError());
else if (!me || me.player.role !== "admin") denied();
else {
  try {
    await refreshLog();
  } catch {
    /* the queue says what's wrong */
  }
  await show();
}
