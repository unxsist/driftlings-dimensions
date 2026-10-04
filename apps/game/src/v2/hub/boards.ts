import "./boards.css";
import type { LeaderboardResponse, LevelKey, StandingLevel, StandingScope, StandingsIndexResponse, StandingsResponse, World } from "@driftlings/net";
import { WORLDS } from "@driftlings/net";
import { ICONS, plain } from "../ui/kit";
import { ApiError, OfflineError, leaderboard, markOffline, standings, standingsIndex } from "../net";
import { bestOf, unlocked } from "../ui/progress";
import { boardList, type BoardRow } from "../ui/boardList";
import { worldName } from "../play/texts";
import { levelName, num, t } from "../i18n";
import { WORLD_INFO } from "./cards";
import { art, button, h } from "./dom";
import { failText } from "./sheet";

/**
 * The hub's Leaderboards tab: every campaign board, grouped by world. On the left, the boards to
 * pick from: the overall board, each world's board and each of its levels (with the player's
 * stars and place on each); on the right, the board picked, with how it's counted, the player's
 * own standing and the rows around them. Community islands keep their boards on their sheets.
 * Offline, the hub's own "out of reach" card shows instead (`markOffline`).
 */

/** Which board: the overall one, a world's, or a campaign level's (`c:<file>`). */
export type BoardPick = StandingScope | LevelKey;

const TOP = 20;
const STAR = ICONS.star;

export function isBoardPick(v: string | null): v is BoardPick {
  return !!v && (v === "overall" || (v.startsWith("world:") && WORLDS.includes(v.slice(6) as World)) || /^c:[a-z0-9-]+$/.test(v));
}

export interface BoardsView {
  root: HTMLElement;
  /** Show it (fetching the boards' index the first time). */
  show(): void;
  /** The board on show (for the address bar). */
  readonly pick: BoardPick;
}

export function boardsView(o: { pick: BoardPick | null; onPick(pick: BoardPick): void }): BoardsView {
  let pick: BoardPick = o.pick ?? "overall";
  let index: StandingsIndexResponse | null = null;
  let seq = 0;
  let ctl: AbortController | null = null;

  const nav = h("nav.bd-nav", { "aria-label": t("board.pickLabel") });
  const panel = h("section.bd-board", { "aria-live": "polite" });
  const root = h("div.boards", { hidden: true }, nav, panel);

  /** The campaign levels in order (their place in the campaign gives "level n"). */
  const order = () => (index?.levels ?? []).map((l) => l.key.slice(2));

  function title(p: BoardPick): string {
    if (p === "overall") return t("board.overall");
    if (p.startsWith("world:")) return worldName(p.slice(6));
    const l = index?.levels.find((x) => x.key === p);
    return levelName(p.slice(2), l?.name ?? p.slice(2));
  }

  /** A star disc, a world's felt badge or a level's number, in front of a pick. */
  function badge(p: BoardPick): HTMLElement {
    if (p === "overall") return h("span.bd-badge.star", { "aria-hidden": "true" });
    if (p.startsWith("world:")) {
      const w = WORLD_INFO[p.slice(6) as World] ?? WORLD_INFO.meadow;
      return h("span.bd-badge.world", { style: `background-image:url(/ui/kit/disc_${w.felt}.webp)`, "aria-hidden": "true" }, art(plain(w.icon, "#fff", 2.2)));
    }
    return h("span.bd-badge.num.sp-tag", { "aria-hidden": "true" }, String(order().indexOf(p.slice(2)) + 1));
  }

  function item(p: BoardPick, sub: string, cls: string): HTMLButtonElement {
    const b = button(`button.bd-item.${cls}`, { "aria-current": p === pick ? "true" : null, "data-pick": p, onclick: () => choose(p) }, badge(p), h("span.bd-txt", {}, h("span.bd-name", {}, title(p)), sub ? h("span.bd-sub", {}, sub) : null));
    if (p.startsWith("c:")) {
      const stars = bestOf(p.slice(2))?.stars ?? 0;
      b.append(h("span.bd-stars", { title: t("board.yourStars", { n: stars }), "aria-label": t("board.yourStars", { n: stars }) }, ...[0, 1, 2].map((k) => h("img", { src: `/ui/${k < stars ? "star_on" : "star_off"}.png`, alt: "" }))));
    }
    return b;
  }

  function paintNav() {
    if (!index) return;
    const place = (me: { rank: number } | undefined, players: number) => (me ? t("board.place", { rank: num(me.rank), total: num(players) }) : t("sheet.players", { n: players }));
    const groups: HTMLElement[] = [item("overall", place(index.overall.me, index.overall.players), "overall")];
    for (const w of WORLDS) {
      const levels = index.levels.filter((l) => l.world === w);
      if (!levels.length) continue;
      const wb = index.worlds.find((x) => x.world === w);
      groups.push(
        h(
          "section.bd-world",
          { "data-world": w },
          item(`world:${w}`, place(wb?.me, wb?.players ?? 0), "wb"),
          h("div.bd-levels", {}, ...levels.map((l: StandingLevel) => item(l.key, l.me ? t("board.place", { rank: num(l.me.rank), total: num(l.players) }) : l.players ? t("sheet.players", { n: l.players }) : t("board.nobodyYet"), "level"))),
        ),
      );
    }
    nav.replaceChildren(...groups);
    nav.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }

  function choose(p: BoardPick) {
    if (p === pick) return;
    pick = p;
    o.onPick(p);
    nav.querySelectorAll<HTMLElement>(".bd-item").forEach((b) => (b.dataset.pick === p ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
    void paintBoard();
  }

  function skeleton(rows: number) {
    return h("div.bd-skel", { "aria-hidden": "true" }, ...Array.from({ length: rows }, () => h("span.bar")));
  }

  function problem(e: unknown) {
    if (e instanceof OfflineError) {
      markOffline();
      return;
    }
    panel.replaceChildren(
      h("div.bd-problem", {}, h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }), h("h2", {}, t("hub.tangle")), h("p", {}, e instanceof ApiError ? failText(e, "list") : t("board.fetchFailed")),
        button("button.sp-pill.moss", { onclick: () => void load() }, t("hub.tryAgain"))),
    );
  }

  /** How the board on show is counted, in a line. */
  function how(p: BoardPick): string {
    if (p === "overall") return t("board.how.overall", { n: index?.overall.levels ?? 0 });
    if (p.startsWith("world:")) return t("board.how.world", { world: worldName(p.slice(6)) });
    return t("board.how.level");
  }

  /** The player's own standing on the board: their place and best, or how to get on it. */
  function standing(p: BoardPick, board: StandingsResponse | LeaderboardResponse): HTMLElement {
    const me = board.me;
    const box = h("div.bd-me");
    if (p.startsWith("c:")) {
      const file = p.slice(2);
      const local = bestOf(file);
      const stars = local?.stars ?? 0;
      box.append(h("div.bd-me-stars", { "aria-label": t("board.yourStars", { n: stars }) }, ...[0, 1, 2].map((k) => h("img", { src: `/ui/${k < stars ? "star_on" : "star_off"}.png`, alt: "" }))));
      box.append(h("p.bd-me-txt", {}, me ? t("board.yourBest", { score: num(me.score), rank: num(me.rank), total: num(board.total) }) : t("board.notOnLevel")));
      const at = order().indexOf(file);
      if (at >= 0 && unlocked(order(), file)) box.append(h("a.bd-play.sp-pill.moss", { href: `/play.html?level=${at + 1}` }, art(plain(ICONS.play, "#fff", 2.6)), h("span", {}, t("sheet.play"))));
      return box;
    }
    const s = board as StandingsResponse;
    const mine = s.me;
    box.append(h("span.bd-me-badge", { "aria-hidden": "true" }, art(plain(STAR, "#fff", 2.2))));
    box.append(h("p.bd-me-txt", {}, mine
      ? t("board.yourStanding", { rank: num(mine.rank), total: num(s.total), stars: num(mine.stars), max: num(s.maxStars), score: num(mine.score) })
      : p === "overall" ? t("board.notOnOverall") : t("board.notOnWorld", { world: worldName(p.slice(6)) })));
    return box;
  }

  async function paintBoard() {
    const my = ++seq;
    ctl?.abort();
    const c = (ctl = new AbortController());
    const head = h("header.bd-head", {}, badge(pick), h("div", {}, h("h2", {}, title(pick)), h("p.bd-how", {}, how(pick))));
    panel.replaceChildren(head, skeleton(8));
    try {
      const board: StandingsResponse | LeaderboardResponse = pick.startsWith("c:")
        ? await leaderboard(pick as LevelKey, { around: "me", limit: TOP })
        : await standings(pick as StandingScope, { around: "me", limit: TOP, signal: c.signal });
      if (my !== seq) return;
      const rows = board.top as BoardRow[];
      const list = rows.length
        ? boardList(rows, { me: board.me as BoardRow | undefined, around: board.around as BoardRow[] | undefined })
        : h("p.bd-empty", {}, pick.startsWith("c:") ? t("sheet.noScores") : t("board.emptyMany"));
      panel.replaceChildren(head, standing(pick, board), list, rows.length ? h("p.bd-total", {}, t("sheet.players", { n: board.total })) : "");
    } catch (e) {
      if (my !== seq || c.signal.aborted) return;
      problem(e);
    }
  }

  async function load() {
    const my = ++seq;
    nav.replaceChildren(skeleton(12));
    panel.replaceChildren(skeleton(10));
    try {
      const got = await standingsIndex();
      if (my !== seq) return;
      index = got;
      if (pick.startsWith("c:") && !index.levels.some((l) => l.key === pick)) pick = "overall";
      paintNav();
      await paintBoard();
    } catch (e) {
      if (my !== seq) return;
      nav.replaceChildren();
      problem(e);
    }
  }

  return {
    root,
    show() {
      root.hidden = false;
      if (!index) void load();
    },
    get pick() {
      return pick;
    },
  };
}
