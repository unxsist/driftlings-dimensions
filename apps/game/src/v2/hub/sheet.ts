import type { LeaderboardEntry, LevelCard, ReportReason } from "@driftlings/net";
import { LIMITS } from "@driftlings/net";
import { ICONS, plain, touchScreen } from "../ui/kit";
import { ApiError, OfflineError, getLevel, leaderboard, account, reportLevel, shareUrl, toggleLike } from "../net";
import { HEART, WORLD_INFO, difficultyPill, thumb, worldBadge } from "./cards";
import { art, button, count, h, toast, trapFocus } from "./dom";

/** Report reasons, in the words players see. */
const REASONS: { id: ReportReason; name: string }[] = [
  { id: "rude", name: "Unkind or rude" },
  { id: "broken", name: "Broken" },
  { id: "spam", name: "Spam" },
  { id: "copied", name: "Copied" },
  { id: "other", name: "Something else" },
];

const SHARE = '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>';
const FLAG = '<path d="M5.5 21V4"/><path d="M5.5 4.5c4-2 6.5 2 11 0v8.5c-4.5 2-7-2-11 0"/>';
const CLOSE = '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>';

/** "7VR946CF" → "7VR9-46CF": easier to read out. */
export const prettyCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

export interface SheetOptions {
  /** The card changed (likes): update the grid. */
  onChange(card: LevelCard): void;
  /** The island was reported away (hidden): drop it from the grid. */
  onHidden(code: string): void;
  onClose(): void;
}

/**
 * The level sheet: the island up close, with Play, Like, Share and Report, and its leaderboard.
 * Every player-made word on it goes in as text.
 */
export function openSheet(card: LevelCard, opts: SheetOptions): () => void {
  let cur = { ...card };
  let liked = false;
  let liking = false;
  const world = WORLD_INFO[cur.world] ?? WORLD_INFO.meadow;

  const titleId = `sheet-title-${cur.code}`;
  const wrap = h("div.hb-sheet-wrap.lf", { role: "dialog", "aria-modal": "true", "aria-labelledby": titleId });
  const panel = h("div.hb-sheet.sp-panel");
  wrap.append(panel);

  // ── Left: the picture, numbers, code ──
  const pic = thumb(cur, "thumb big");
  pic.append(worldBadge(cur.world));
  if (cur.featured) pic.append(h("img.feat", { src: "/ui/star_on.png", alt: "", title: "Featured" }));
  const likesNum = h("b", {}, count(cur.likes));
  const facts = h(
    "dl.facts",
    {},
    fact("Likes", likesNum),
    fact("Plays", h("b", {}, count(cur.plays))),
    fact("Cleared", h("b", {}, cur.plays ? `${Math.round((cur.clears / Math.max(1, cur.plays)) * 100)}%` : "–")),
    fact("Shared", h("b", {}, since(cur.publishedAt))),
  );
  const left = h("div.col.left", {}, pic, facts, h("p.code", {}, "Island code ", h("b", {}, prettyCode(cur.code))));

  // ── Right: title, author, blurb, actions, report, board ──
  const about = h("p.about.loading", {}, " ");
  const likeBtn = button("button.act.like.sp-pill.pink", { "aria-pressed": "false", onclick: () => void like() }, art(plain(HEART, "currentColor", 2.4)), h("span.lb", {}, "Like"));
  const shareBtn = button("button.act.share.sp-pill.sky", { onclick: () => void share() }, art(plain(SHARE, "currentColor", 2.2)), h("span.lb", {}, "Share"));
  const play = h("a.act.play.sp-pill.moss", { href: `/play.html?ugc=${encodeURIComponent(cur.code)}` }, art(plain(ICONS.play, "#fff", 2.6)), h("span.lb", {}, "Play"));
  const reportBtn = button("button.report-link", { "aria-expanded": "false", onclick: () => toggleReport() }, art(plain(FLAG, "currentColor", 2)), "Report this island");
  const reportBox = h("div.report", { hidden: true });
  const board = h("div.board-list", { "aria-live": "polite" }, h("p.muted", {}, "Fetching the leaderboard…"));
  const diff = difficultyPill(cur.difficulty);

  const right = h(
    "div.col.right",
    {},
    h("div.kicker", {}, h("span", { class: `world-tag sp-pill ${world.felt}` }, art(plain(world.icon, "currentColor", 2.2)), world.name), diff, cur.featured ? h("span.featured-tag.sp-pill.gold", {}, "Featured") : null),
    h("h2", { id: titleId }, cur.title),
    h("p.by", {}, "by ", h("b", {}, cur.author.name)),
    about,
    h("div.actions", {}, play, likeBtn, shareBtn),
    reportBtn,
    reportBox,
  );
  const boardBox = h("section.col.lb", { "aria-label": "Leaderboard" }, h("h3", {}, art(plain(ICONS.star, "currentColor", 2.2)), "Leaderboard"), board);

  const close = button("button.close", { "aria-label": "Close", onclick: () => done() }, art(plain(CLOSE, "#5a3a22", 2.8)));
  panel.append(close, left, right, boardBox);
  document.body.append(wrap);
  document.documentElement.classList.add("hb-sheet-open");
  const untrap = trapFocus(wrap);
  play.focus();

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      done();
    }
  };
  addEventListener("keydown", onKey, true);
  wrap.addEventListener("pointerdown", (e) => e.target === wrap && done());

  function done() {
    removeEventListener("keydown", onKey, true);
    untrap();
    wrap.classList.add("leaving");
    document.documentElement.classList.remove("hb-sheet-open");
    setTimeout(() => wrap.remove(), 180);
    opts.onClose();
  }

  // ── The details (about, my like) and the board ──
  getLevel(cur.code)
    .then((d) => {
      about.classList.remove("loading");
      about.textContent = d.level.about || "The author left no note, so off you go: explore!";
      liked = d.myLike;
      cur = { ...cur, likes: d.level.likes, plays: d.level.plays, clears: d.level.clears };
      paintLike();
    })
    .catch((e) => {
      about.classList.remove("loading");
      about.textContent = e instanceof ApiError && e.code === "not_found" ? "This island has drifted out of view." : "We couldn't fetch the rest of this island just now.";
    });

  leaderboard(`u:${cur.code}`, { around: "me", limit: 10 })
    .then((b) => paintBoard(b.top, b.me, b.around ?? [], b.total))
    .catch(() => board.replaceChildren(h("p.muted", {}, "The leaderboard is out of reach just now.")));

  function paintLike() {
    likeBtn.setAttribute("aria-pressed", String(liked));
    likeBtn.classList.toggle("on", liked);
    likeBtn.querySelector(".lb")!.textContent = liked ? "Liked" : "Like";
    likesNum.textContent = count(cur.likes);
  }

  async function like() {
    if (liking) return;
    liking = true;
    const before = { liked, likes: cur.likes };
    // Optimistic: show it at once, settle with the server's numbers.
    liked = !liked;
    cur = { ...cur, likes: Math.max(0, cur.likes + (liked ? 1 : -1)) };
    paintLike();
    opts.onChange(cur);
    try {
      const r = await toggleLike(cur.code);
      liked = r.liked;
      cur = { ...cur, likes: r.likes };
    } catch (e) {
      liked = before.liked;
      cur = { ...cur, likes: before.likes };
      toast(failText(e, "like"), "warn");
    } finally {
      liking = false;
      paintLike();
      opts.onChange(cur);
    }
  }

  async function share() {
    const url = shareUrl(cur.code);
    if (touchScreen() && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `${cur.title} · Driftlings`, text: `Come and play “${cur.title}” on Driftlings: Dimensions`, url });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return;
      }
    }
    if (await copy(url)) toast("Link copied: send it to a friend!");
    else {
      // No clipboard: show the link to copy by hand.
      const field = h("input.share-field", { value: url, readonly: true, "aria-label": "Share link" });
      shareBtn.after(field);
      field.select();
    }
  }

  function toggleReport(force?: boolean) {
    const open = force ?? reportBox.hidden;
    reportBox.hidden = !open;
    reportBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      buildReport();
      reportBox.querySelector<HTMLElement>("button")?.focus();
    }
  }

  function buildReport() {
    let reason: ReportReason | null = null;
    const chips = REASONS.map((r) =>
      button("button.chip.sp-pill.stone", { "aria-pressed": "false", onclick: () => pick(r.id) }, r.name),
    );
    const note = h("textarea.note", { maxlength: LIMITS.reportNoteMax, rows: 2, placeholder: "Anything the moderators should know? (optional)", "aria-label": "Note for the moderators" });
    const send = button("button.send.sp-pill.peach", { disabled: true, onclick: () => void submit() }, "Send report");
    const cancel = button("button.cancel", { onclick: () => toggleReport(false) }, "Never mind");
    const msg = h("p.msg", { role: "status" });
    function pick(id: ReportReason) {
      reason = id;
      chips.forEach((c, k) => {
        const on = REASONS[k]!.id === id;
        c.className = `chip sp-pill ${on ? "peach on" : "stone"}`;
        c.setAttribute("aria-pressed", String(on));
      });
      send.disabled = false;
    }
    async function submit() {
      if (!reason) return;
      send.disabled = true;
      try {
        const r = await reportLevel(cur.code, reason, note.value);
        reportBox.replaceChildren(h("p.thanks", {}, r.hidden ? "Thank you. The island is tucked away until a moderator has a look." : "Thank you. A moderator will take a look."));
        if (r.hidden) opts.onHidden(cur.code);
      } catch (e) {
        msg.textContent = failText(e, "report");
        send.disabled = false;
      }
    }
    reportBox.replaceChildren(
      h("p.ask", {}, "What's wrong with this island?"),
      h("div.chips", { role: "group", "aria-label": "Reason" }, ...chips),
      note,
      h("div.row", {}, send, cancel),
      msg,
    );
  }

  function paintBoard(top: LeaderboardEntry[], me: LeaderboardEntry | undefined, around: LeaderboardEntry[], total: number) {
    if (!top.length) {
      board.replaceChildren(h("p.muted", {}, "Nobody has a score here yet. Be the first!"));
      return;
    }
    const myId = me?.playerId ?? account().player?.id;
    const row = (e: LeaderboardEntry) =>
      h(
        "li",
        { class: e.playerId === myId ? "me" : "" },
        h("span.rank.sp-tag", {}, String(e.rank)),
        h("span.name", {}, e.playerId === myId ? `${e.name} (you)` : e.name),
        h("span.score", {}, e.score.toLocaleString("en-GB")),
      );
    const list = h("ol.lb-list", {}, ...top.map(row));
    const shown = new Set(top.map((e) => e.playerId));
    const extra = around.filter((e) => !shown.has(e.playerId));
    if (extra.length) {
      list.append(h("li.gap", { "aria-hidden": "true" }, "· · ·"));
      for (const e of extra) list.append(row(e));
    }
    list.style.setProperty("--rows", String(Math.max(1, Math.ceil(list.children.length / 2))));
    board.replaceChildren(list, h("p.muted.total", {}, `${total} ${total === 1 ? "player" : "players"} on the board`));
  }

  return done;
}

/** When it was shared, in a word or two (fits a small fact box). */
function since(at: number, now = Date.now()): string {
  const days = Math.floor((now - at) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 30) return `${days} days`;
  if (days < 365) return `${Math.floor(days / 30)} mo`;
  return `${Math.floor(days / 365)} yr`;
}

function fact(label: string, value: HTMLElement) {
  return h("div.fact", {}, h("dt", {}, label), h("dd", {}, value));
}

/** Copy text: the clipboard API, else the old way. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = h("textarea", { style: "position:fixed;opacity:0" });
    t.value = text;
    document.body.append(t);
    t.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    t.remove();
    return ok;
  }
}

/** Friendly words for why something didn't work. */
export function failText(e: unknown, what: "like" | "report" | "rename" | "link"): string {
  if (e instanceof OfflineError) return "The community island is out of reach: try again in a moment.";
  if (e instanceof ApiError) {
    if (e.code === "banned") return "Your account can't do that right now.";
    if (e.code === "rate_limited") return "That's a lot at once: give it a minute.";
    if (e.code === "already_reported") return "You've reported this island already. Thank you!";
    if (e.code === "not_found") return "This island has drifted out of view.";
    if (e.code === "bad_request" && what === "report") return e.message;
    if (e.code === "sim_outdated") return "The game has been updated: reload to carry on.";
    return e.message;
  }
  return `Something went wrong with that ${what}.`;
}

