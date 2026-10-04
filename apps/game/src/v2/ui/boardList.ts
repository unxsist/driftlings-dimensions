import "./boardList.css";
import { account } from "../net/account";
import { num, t } from "../i18n";

/**
 * A leaderboard's rows as felt strips: a wooden number tag, the player's cozy name (theirs marked
 * "(you)" and lit gold), their stars on a board over many levels, and the score. The top rows, then,
 * when the player is further down, a gap and the rows around them. Names only ever go in as text.
 */
export interface BoardRow {
  rank: number;
  playerId: string;
  name: string;
  score: number;
  /** Boards over many levels: the player's stars there. */
  stars?: number;
}

export function boardList(top: BoardRow[], o: { me?: BoardRow; around?: BoardRow[]; size?: "small" | "normal" } = {}): HTMLOListElement {
  const ol = el("ol", `lf-board${o.size === "small" ? " small" : ""}`);
  const myId = o.me?.playerId ?? account().player?.id;
  const row = (e: BoardRow) => {
    const li = el("li", e.playerId === myId ? "me" : "");
    li.append(el("span", "rk sp-tag", String(e.rank)), el("span", "nm", e.playerId === myId ? t("sheet.you", { name: e.name }) : e.name));
    if (e.stars !== undefined) {
      const st = el("span", "st", num(e.stars));
      st.title = t("board.starsTitle", { n: e.stars });
      li.append(st);
    }
    li.append(el("span", "sc", num(e.score)));
    return li;
  };
  ol.append(...top.map(row));
  const shown = new Set(top.map((e) => e.playerId));
  const rest = (o.around ?? (o.me ? [o.me] : [])).filter((e) => !shown.has(e.playerId));
  if (rest.length) {
    const gap = el("li", "gap", "· · ·");
    gap.setAttribute("aria-hidden", "true");
    ol.append(gap, ...rest.map(row));
  }
  return ol;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
