import type { LeaderboardEntry, LevelKey } from "@driftlings/net";
import { ApiError, leaderboard, submitRun } from "../net";
import type { RunResult } from "./types";

/**
 * The ranking on the results card: a passed run goes to the community server (which plays it
 * again before ranking it), and the card shows where it landed on the level's board. Offline, the
 * run waits in the queue and the card says so. Runs the level's own solution played, and runs
 * that didn't pass, aren't sent; the board still shows.
 */
export function fillRanking(slot: HTMLElement, r: RunResult, levelKey: LevelKey) {
  const line = el("p", "rank-line", "Asking the community board…");
  slot.replaceChildren(line);
  slot.classList.add("busy");
  const send = r.passed && !r.solved && r.seed === 1 && !!r.fingerprint;
  const sent = send
    ? submitRun({ levelKey, inputs: r.inputs, seed: r.seed, ticks: r.ticks, saved: r.saved, score: r.score, fingerprint: r.fingerprint! })
    : Promise.resolve(null);
  sent
    .then(async (out) => {
      if (out?.queued) {
        line.textContent = "Saved: we'll send your run to the board when the community is back.";
        return;
      }
      if (out && !out.queued) {
        line.textContent = out.rank === null
          ? "Not on the board yet."
          : out.improved
            ? `Your best yet: number ${out.rank} of ${out.total} on this island's board.`
            : `Number ${out.rank} of ${out.total} on the board (your best is ${(out.best?.score ?? out.score).toLocaleString()}).`;
      } else if (!send) line.textContent = r.solved ? "The island's own solution isn't ranked." : "Bring enough home to join the board.";
      const board = await leaderboard(levelKey, { around: "me", limit: 5 }).catch(() => null);
      if (board && board.top.length) slot.append(list(board.top, board.me, board.around ?? []));
    })
    .catch((e: unknown) => {
      line.textContent = e instanceof ApiError && e.code === "sim_outdated"
        ? "This game is out of date for the board: reload to update."
        : "The community board is out of reach right now.";
    })
    .finally(() => slot.classList.remove("busy"));
}

/** The board's top rows, then (if you're further down) a gap and the rows around you. */
function list(top: LeaderboardEntry[], me: LeaderboardEntry | undefined, around: LeaderboardEntry[]): HTMLOListElement {
  const ol = el("ol", "rank-list");
  const row = (e: LeaderboardEntry) => {
    const li = el("li", me && e.playerId === me.playerId ? "me" : "");
    li.append(el("span", "rk sp-tag", String(e.rank)), el("span", "nm", e.name), el("span", "sc", e.score.toLocaleString()));
    return li;
  };
  ol.append(...top.map(row));
  const shown = new Set(top.map((e) => e.playerId));
  const rest = around.filter((e) => !shown.has(e.playerId));
  if (rest.length) {
    ol.append(el("li", "gap", "· · ·"));
    ol.append(...rest.map(row));
  }
  return ol;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
