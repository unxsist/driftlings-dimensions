import "./introBoard.css";
import type { LevelKey } from "@driftlings/net";
import { leaderboard } from "../net/runs";
import { serverStatus } from "../net/health";
import { num, t } from "../i18n";

/**
 * The level's leaderboard on its intro card, before the Driftlings set out: one line, with the
 * player's own place (or how many are on it) and a link to the whole board in the community hub.
 * The top three are on the galaxy's shrine card and the results card; here it stays out of the
 * way. A self-contained piece: it finds the intro card when it appears and adds itself to the
 * card's words, so the card itself needn't know about it. It shows only once there's something to
 * say: offline, or if anything goes wrong, it isn't there at all.
 */
export function mountIntroBoard(key: LevelKey): void {
  const find = () => document.querySelector<HTMLElement>(".card-wrap.intro:not(.closing)");
  const found = find();
  if (found) return void fill(found, key);
  // The card may come a moment later (after the level's demos are ready): watch for it, a while.
  const watch = new MutationObserver(() => {
    const card = find();
    if (!card) return;
    watch.disconnect();
    fill(card, key);
  });
  watch.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 60_000);
}

/** Where the whole board is: the hub's leaderboards for a campaign level, its sheet for an island. */
export function boardHref(key: LevelKey): string {
  return key.startsWith("c:") ? `/community.html?tab=boards&board=${encodeURIComponent(key)}` : `/community.html?open=${encodeURIComponent(key.slice(2))}`;
}

function fill(card: HTMLElement, key: LevelKey) {
  if (card.querySelector(".intro-board")) return;
  const box = document.createElement("section");
  box.className = "intro-board";
  box.hidden = true;
  box.setAttribute("aria-label", t("sheet.board"));
  const title = document.createElement("h4");
  title.textContent = t("sheet.board");
  const note = document.createElement("span");
  note.className = "ib-note";
  const all = document.createElement("a");
  all.className = "ib-all";
  all.href = boardHref(key);
  all.textContent = t("board.seeAll");
  box.append(title, note, all);
  // In the card's fold, after everything else: with a demo, side by side, it sits under the demo
  // (the words have the other column to themselves); stacked, it comes last (introBoard.css).
  (card.querySelector(".fold") ?? card.querySelector(".board"))?.append(box);

  void (async () => {
    try {
      if ((await serverStatus()) !== "online") return;
      const b = await leaderboard(key, { around: "me", limit: 1 });
      if (!box.isConnected) return;
      note.textContent = !b.top.length ? t("sheet.noScores") : b.me ? t("board.youOf", { rank: num(b.me.rank), total: num(b.total) }) : t("sheet.players", { n: b.total });
      box.hidden = false;
    } catch {
      // (Out of reach: the card says nothing of it.)
    }
  })();
}
