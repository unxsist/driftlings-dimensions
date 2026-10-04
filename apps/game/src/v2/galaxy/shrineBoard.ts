import type { LeaderboardResponse } from "@driftlings/net";
import { leaderboard } from "../net/runs";
import { serverStatus } from "../net/health";
import { boardList } from "../ui/boardList";
import { num, t } from "../i18n";

/**
 * A shrine's leaderboard on the galaxy's shrine card, beside its stars and best: the top three
 * and the player's own place. Asked for once the pointer rests on a shrine a moment, and kept a
 * minute, so sweeping across the map sends nothing. Out of reach, it says so in a small line.
 */

const FRESH_MS = 60_000;
const AWAY_MS = 15_000;
const REST_MS = 220;
const cache = new Map<string, { at: number; board: LeaderboardResponse | null }>();
let timer = 0;

/** Add the board for `level` (a campaign file) to the shrine card that was just drawn for it. */
export function shrineBoard(card: HTMLElement, level: string): void {
  clearTimeout(timer);
  card.dataset.level = level;
  const box = document.createElement("div");
  box.className = "gx-board";
  card.querySelector(".go")?.before(box);
  const hit = cache.get(level);
  if (hit && Date.now() - hit.at < (hit.board ? FRESH_MS : AWAY_MS)) return paint(box, hit.board);
  box.append(line(t("sheet.fetchingBoard")));
  timer = window.setTimeout(() => {
    void (async () => {
      let board: LeaderboardResponse | null = null;
      try {
        if ((await serverStatus()) === "online") board = await leaderboard(`c:${level}`, { around: "me", limit: 3 });
      } catch {
        board = null;
      }
      cache.set(level, { at: Date.now(), board });
      if (box.isConnected && card.dataset.level === level) paint(box, board);
    })();
  }, REST_MS);
}

function paint(box: HTMLElement, b: LeaderboardResponse | null) {
  if (!b) return box.replaceChildren(line(t("sheet.boardAway")));
  if (!b.top.length) return box.replaceChildren(line(t("board.emptyShort")));
  box.replaceChildren(
    boardList(b.top, { me: b.me, around: [], size: "small" }),
    line(b.me ? t("board.youOf", { rank: num(b.me.rank), total: num(b.total) }) : t("sheet.players", { n: b.total })),
  );
}

function line(text: string) {
  const p = document.createElement("p");
  p.className = "gx-board-line";
  p.textContent = text;
  return p;
}
