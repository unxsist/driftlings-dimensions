import type { LeaderboardEntry, LevelCard, ReportReason } from "@driftlings/net";
import { LIMITS } from "@driftlings/net";
import { ICONS, fitRow, plain, touchScreen } from "../ui/kit";
import { ApiError, OfflineError, getLevel, leaderboard, account, reportLevel, shareUrl, toggleLike } from "../net";
import { HEART, WORLD_INFO, byLine, difficultyPill, thumb, worldBadge, worldChip } from "./cards";
import { art, button, count, h, toast, trapFocus } from "./dom";
import { has, num, pct, t } from "../i18n";

/** Report reasons, in the order players see them (their words: `hub.reason.<id>`). */
const REASONS: ReportReason[] = ["rude", "broken", "spam", "copied", "other"];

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
  if (cur.featured) pic.append(h("img.feat", { src: "/ui/star_on.png", alt: "", title: t("hub.featured") }));
  const likesNum = h("b", {}, count(cur.likes));
  const facts = h(
    "dl.facts",
    {},
    fact(t("sheet.likes"), likesNum),
    fact(t("sheet.plays"), h("b", {}, count(cur.plays))),
    fact(t("sheet.cleared"), h("b", {}, cur.plays ? pct(cur.clears / Math.max(1, cur.plays)) : "–")),
    fact(t("sheet.shared"), h("b", {}, since(cur.publishedAt))),
  );
  const left = h("div.col.left", {}, pic, facts, h("p.code", {}, `${t("sheet.code")} `, h("b", {}, prettyCode(cur.code))));

  // ── Right: title, author, blurb, actions, report, board ──
  const about = h("p.about.loading", {}, " ");
  const likeBtn = button("button.act.like.sp-pill.pink", { "aria-pressed": "false", onclick: () => void like() }, art(plain(HEART, "currentColor", 2.4)), h("span.lb", {}, t("sheet.like")));
  const shareBtn = button("button.act.share.sp-pill.sky", { onclick: () => void share() }, art(plain(SHARE, "currentColor", 2.2)), h("span.lb", {}, t("sheet.share")));
  const play = h("a.act.play.sp-pill.moss", { href: `/play.html?ugc=${encodeURIComponent(cur.code)}` }, art(plain(ICONS.play, "#fff", 2.6)), h("span.lb", {}, t("sheet.play")));
  const reportBtn = button("button.report-link", { "aria-expanded": "false", onclick: () => toggleReport() }, art(plain(FLAG, "currentColor", 2)), t("sheet.report"));
  const reportBox = h("div.report", { hidden: true });
  const board = h("div.board-list", { "aria-live": "polite" }, h("p.muted", {}, t("sheet.fetchingBoard")));
  const diff = difficultyPill(cur.difficulty);

  const right = h(
    "div.col.right",
    {},
    h("div.kicker", {}, h("span", { class: `world-tag sp-pill ${world.felt}` }, art(plain(world.icon, "currentColor", 2.2)), worldChip(WORLD_INFO[cur.world] ? cur.world : "meadow")), diff, cur.featured ? h("span.featured-tag.sp-pill.gold", {}, t("hub.featured")) : null),
    h("h2", { id: titleId }, cur.title),
    byLine(cur.author.name, "p.by"),
    about,
    h("div.actions", {}, play, likeBtn, shareBtn),
    reportBtn,
    reportBox,
  );
  const boardBox = h("section.col.lb", { "aria-label": t("sheet.board") }, h("h3", {}, art(plain(ICONS.star, "currentColor", 2.2)), t("sheet.board")), board);

  const close = button("button.close", { "aria-label": t("sheet.close"), onclick: () => done() }, art(plain(CLOSE, "#5a3a22", 2.8)));
  panel.append(close, left, right, boardBox);
  document.body.append(wrap);
  document.documentElement.classList.add("hb-sheet-open");
  const untrap = trapFocus(wrap);
  play.focus();
  fitActions();
  void document.fonts?.ready.then(fitActions);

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
      about.textContent = d.level.about || t("sheet.noAbout");
      liked = d.myLike;
      cur = { ...cur, likes: d.level.likes, plays: d.level.plays, clears: d.level.clears };
      paintLike();
    })
    .catch((e) => {
      about.classList.remove("loading");
      about.textContent = e instanceof ApiError && e.code === "not_found" ? t("fail.not_found") : t("sheet.fetchFailed");
    });

  leaderboard(`u:${cur.code}`, { around: "me", limit: 10 })
    .then((b) => paintBoard(b.top, b.me, b.around ?? [], b.total))
    .catch(() => board.replaceChildren(h("p.muted", {}, t("sheet.boardAway"))));

  /** Play, Like and Share stay one row (set a little tighter where a language's words are long). */
  function fitActions() {
    const row = likeBtn.parentElement;
    if (row?.isConnected) fitRow(row);
  }

  function paintLike() {
    likeBtn.setAttribute("aria-pressed", String(liked));
    likeBtn.classList.toggle("on", liked);
    likeBtn.querySelector(".lb")!.textContent = liked ? t("sheet.liked") : t("sheet.like");
    likesNum.textContent = count(cur.likes);
    fitActions();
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
        await navigator.share({ title: `${cur.title} · Driftlings`, text: t("sheet.shareText", { title: cur.title }), url });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return;
      }
    }
    if (await copy(url)) toast(t("sheet.copied"));
    else {
      // No clipboard: show the link to copy by hand.
      const field = h("input.share-field", { value: url, readonly: true, "aria-label": t("sheet.link") });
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
      button("button.chip.sp-pill.stone", { "aria-pressed": "false", onclick: () => pick(r) }, t(`sheet.reason.${r}`)),
    );
    const note = h("textarea.note", { maxlength: LIMITS.reportNoteMax, rows: 2, placeholder: t("sheet.notePlaceholder"), "aria-label": t("sheet.noteLabel") });
    const send = button("button.send.sp-pill.peach", { disabled: true, onclick: () => void submit() }, t("sheet.send"));
    const cancel = button("button.cancel", { onclick: () => toggleReport(false) }, t("sheet.neverMind"));
    const msg = h("p.msg", { role: "status" });
    function pick(id: ReportReason) {
      reason = id;
      chips.forEach((c, k) => {
        const on = REASONS[k] === id;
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
        reportBox.replaceChildren(h("p.thanks", {}, r.hidden ? t("sheet.thanksHidden") : t("sheet.thanks")));
        if (r.hidden) opts.onHidden(cur.code);
      } catch (e) {
        msg.textContent = failText(e, "report");
        send.disabled = false;
      }
    }
    reportBox.replaceChildren(
      h("p.ask", {}, t("sheet.ask")),
      h("div.chips", { role: "group", "aria-label": t("sheet.reason") }, ...chips),
      note,
      h("div.row", {}, send, cancel),
      msg,
    );
  }

  function paintBoard(top: LeaderboardEntry[], me: LeaderboardEntry | undefined, around: LeaderboardEntry[], total: number) {
    if (!top.length) {
      board.replaceChildren(h("p.muted", {}, t("sheet.noScores")));
      return;
    }
    const myId = me?.playerId ?? account().player?.id;
    const row = (e: LeaderboardEntry) =>
      h(
        "li",
        { class: e.playerId === myId ? "me" : "" },
        h("span.rank.sp-tag", {}, String(e.rank)),
        h("span.name", {}, e.playerId === myId ? t("sheet.you", { name: e.name }) : e.name),
        h("span.score", {}, num(e.score)),
      );
    const list = h("ol.lb-list", {}, ...top.map(row));
    const shown = new Set(top.map((e) => e.playerId));
    const extra = around.filter((e) => !shown.has(e.playerId));
    if (extra.length) {
      list.append(h("li.gap", { "aria-hidden": "true" }, "· · ·"));
      for (const e of extra) list.append(row(e));
    }
    list.style.setProperty("--rows", String(Math.max(1, Math.ceil(list.children.length / 2))));
    board.replaceChildren(list, h("p.muted.total", {}, t("sheet.players", { n: total })));
  }

  return done;
}

/** When it was shared, in a word or two (fits a small fact box). */
function since(at: number, now = Date.now()): string {
  const days = Math.floor((now - at) / 86_400_000);
  if (days < 1) return t("sheet.today");
  if (days < 2) return t("sheet.yesterday");
  if (days < 30) return t("sheet.days", { n: days });
  if (days < 365) return t("sheet.months", { n: Math.floor(days / 30) });
  return t("sheet.years", { n: Math.floor(days / 365) });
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

/**
 * Friendly words for why something didn't work, in the player's language: one for each of the
 * server's error codes (its own message is English, for the API's other users).
 */
export function failText(e: unknown, what: "like" | "report" | "rename" | "link" | "list" | "share"): string {
  if (e instanceof OfflineError) return t("fail.offline");
  if (e instanceof ApiError) {
    const key = `fail.${e.code}`;
    return has(key) ? t(key, { min: LIMITS.nameMin, max: LIMITS.nameMax }) : t("fail.other");
  }
  return t(`fail.what.${what}`);
}

