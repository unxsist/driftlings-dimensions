import type { LevelDetailResponse } from "@driftlings/net";
import { t } from "../v2/i18n";
import { apiBase, el, num, startPage } from "./common";
import { w } from "./words";

/**
 * A community island's page (island.html?code=…), where its share link leads now that the game
 * is a download: its picture, title, maker, world and how it's played, and that it lives in the
 * game (by its code). An island taken down, or a link not quite right, says so.
 */

const code = (new URLSearchParams(location.search).get("code") ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
/** The island, once asked for: null when it's gone, "offline" when the server didn't answer. */
let got: LevelDetailResponse | null | "offline" | undefined;

function home(): HTMLElement {
  const a = el("a", "btn btn-ghost", w("island.home"));
  a.href = "/";
  return a;
}

function render() {
  const box = document.querySelector("#island")!;
  if (got === undefined) return box.replaceChildren(el("p", "wait", "…"));
  if (got === "offline") return box.replaceChildren(el("h1", "title", "Driftlings: Dimensions"), el("p", "lead", w("island.offline")), home());
  if (!got) {
    document.title = `${w("island.gone.title")} · Driftlings: Dimensions`;
    return box.replaceChildren(el("p", "kicker", w("island.kicker")), el("h1", "title", w("island.gone.title")), el("p", "lead", w("island.gone.text")), home());
  }
  const lv = got.level;
  document.title = `${lv.title} · Driftlings: Dimensions`;
  const pic = el("figure", "shot");
  if (lv.thumb) {
    const img = el("img", "");
    img.src = `${apiBase()}${lv.thumb}`;
    img.alt = "";
    pic.append(img);
  }
  const meta = [w("community.by", { name: lv.author.name }), t(`world.${lv.world}.name` as never), w("community.likes", { n: num(lv.likes) }), w("community.plays", { n: num(lv.plays) })];
  if (lv.clearRate != null) meta.push(w("island.cleared", { pct: Math.round(lv.clearRate * 100) }));
  box.replaceChildren(
    el("p", "kicker", w("island.kicker")),
    el("h1", "title", lv.title),
    el("div", "meta", ...meta.map((m) => el("span", "", m))),
    pic,
    ...(lv.about ? [el("p", "about", lv.about)] : []),
    el("div", "code-card", el("h2", "", w("island.cta.title")), el("p", "", w("island.cta.text")), el("p", "code", lv.code)),
    home(),
  );
}

void startPage(render).then(async () => {
  if (!code) got = null;
  else {
    try {
      const r = await fetch(`${apiBase()}/api/levels/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
      got = r.ok ? ((await r.json()) as LevelDetailResponse) : r.status === 404 ? null : "offline";
    } catch {
      got = "offline";
    }
  }
  render();
});
