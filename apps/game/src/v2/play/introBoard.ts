import "./introBoard.css";
import type { LevelKey } from "@driftlings/net";
import { leaderboard } from "../net/runs";
import { serverStatus } from "../net/health";
import { boardList } from "../ui/boardList";
import { num, t } from "../i18n";

/**
 * The level's leaderboard on its intro card, before the Driftlings set out: the top three, the
 * player's own place (if they have one) on the header's line, and a link to the whole board in
 * the community hub. A
 * self-contained piece: it finds the intro card when it appears and adds itself to the card's
 * words, so the card itself needn't know about it. Offline, or if anything goes wrong, it says the
 * board is out of reach, never more.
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
  box.setAttribute("aria-label", t("sheet.board"));
  const head = document.createElement("div");
  head.className = "ib-head";
  const title = document.createElement("h4");
  title.textContent = t("sheet.board");
  const all = document.createElement("a");
  all.className = "ib-all";
  all.href = boardHref(key);
  all.textContent = t("board.seeAll");
  // The player's own place (or how many are on it), on the header's line: the card stays short.
  const note = document.createElement("span");
  note.className = "ib-note";
  head.append(title, note, all);
  const body = document.createElement("div");
  body.className = "ib-body";
  body.setAttribute("aria-live", "polite");
  const line = (text: string) => {
    const p = document.createElement("p");
    p.className = "ib-line";
    p.textContent = text;
    return p;
  };
  body.append(line(t("sheet.fetchingBoard")));
  box.append(head, body);
  // In the card's fold, after everything else: with a demo, side by side, it sits under the demo
  // (the words have the other column to themselves); stacked, it comes last (introBoard.css).
  (card.querySelector(".fold") ?? card.querySelector(".board"))?.append(box);

  void (async () => {
    try {
      if ((await serverStatus()) !== "online") throw new Error("away");
      const b = await leaderboard(key, { around: "me", limit: 3 });
      if (!box.isConnected) return;
      if (!b.top.length) return body.replaceChildren(line(t("sheet.noScores")));
      note.textContent = b.me ? t("board.youOf", { rank: num(b.me.rank), total: num(b.total) }) : t("sheet.players", { n: b.total });
      body.replaceChildren(boardList(b.top, { me: b.me, around: [], size: "small" }));
    } catch {
      if (box.isConnected) body.replaceChildren(line(t("sheet.boardAway")));
    }
  })();
}
