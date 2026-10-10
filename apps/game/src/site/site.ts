import type { LevelListResponse, StandingsResponse, World } from "@driftlings/net";
import { t } from "../v2/i18n";
import { apiBase, apiGet, el, num, startPage } from "./common";
import { keepCard, lookForSaves } from "./keep";
import { w } from "./words";

/**
 * The website's front page (index.html): the game, its skills and worlds, the galaxy, Create, the
 * community's favourite islands and best guides (read live from the community server), and that
 * it's coming soon. The words are in index.html (`data-w`); this draws what's made from data.
 */

/** The skills in the shelf's order, each with its felt (ui/kit.ts SKILL_FELT). */
const SKILLS: [string, string][] = [
  ["guide", "peach"], ["builder", "sage"], ["basher", "rose"], ["digger", "sky"], ["floater", "teal"], ["bomber", "pink"],
  ["climber", "butter"], ["wisp", "slate"], ["lantern", "coral"], ["prism", "lilac"], ["kite", "cobalt"], ["raft", "moss"],
];

/** The worlds in the campaign's order, how many islands each has, and the still that shows it. */
const WORLDS: { id: World; levels: number; shot: string; felt: string }[] = [
  { id: "meadow", levels: 10, shot: "meadow", felt: "sage" },
  { id: "crystal", levels: 4, shot: "caverns", felt: "lilac" },
  { id: "cloud", levels: 4, shot: "cloud", felt: "sky" },
  { id: "mushroom", levels: 4, shot: "village", felt: "pink" },
  { id: "cove", levels: 4, shot: "cove", felt: "teal" },
];

function skills() {
  const ul = document.querySelector("#skills")!;
  ul.replaceChildren(
    ...SKILLS.map(([s, felt]) => {
      const disc = el("span", "disc");
      disc.style.setProperty("--disc", `url(/ui/kit/disc_${felt}.webp)`);
      const ic = el("img", "ic");
      ic.src = `/ui/kit/icon_${s}.webp`;
      ic.alt = "";
      disc.append(ic);
      return el("li", "skill", disc, el("strong", "", t(`skill.${s}.title` as never)), el("span", "what", t(`skill.${s}.what` as never)));
    }),
  );
}

function worlds() {
  const box = document.querySelector("#world-list")!;
  box.replaceChildren(
    ...WORLDS.map((wd) => {
      const img = el("img", "");
      img.src = `/site/${wd.shot}-960.webp`;
      img.alt = "";
      img.loading = "lazy";
      const card = el(
        "article",
        `world sp-panel`,
        el("figure", "shot", img),
        el("h3", "", t(`world.${wd.id}.name` as never)),
        el("p", "line", t(`world.${wd.id}.line` as never)),
        el("p", "story", t(`world.${wd.id}.story` as never)),
        el("p", `count sp-pill ${wd.felt}`, w("worlds.levels", { n: wd.levels })),
      );
      return card;
    }),
  );
}

/** The community's islands and board, fetched once; drawn again in a new language. */
let list: LevelListResponse | null | undefined;
let board: StandingsResponse | null | undefined;

function community() {
  const islands = document.querySelector("#islands")!;
  const top = document.querySelector("#board")!;
  if (list === undefined) islands.replaceChildren(el("p", "wait", "…"));
  else if (!list) islands.replaceChildren(el("p", "note", w("community.offline")));
  else if (!list.levels.length) islands.replaceChildren(el("p", "note", w("community.empty")));
  else
    islands.replaceChildren(
      ...list.levels.slice(0, 6).map((lv) => {
        const a = el("a", "isle sp-panel");
        a.href = `/island.html?code=${encodeURIComponent(lv.code)}`;
        const pic = el("figure", "thumb");
        if (lv.thumb) {
          const img = el("img", "");
          img.src = `${apiBase()}${lv.thumb}`;
          img.alt = "";
          img.loading = "lazy";
          pic.append(img);
        }
        a.append(
          pic,
          el("strong", "", lv.title),
          el("span", "by", w("community.by", { name: lv.author.name })),
          el("span", "stats", `${t(`world.${lv.world}.chip` as never)} · ${w("community.likes", { n: num(lv.likes) })} · ${w("community.plays", { n: num(lv.plays) })}`),
        );
        return a;
      }),
    );
  if (board === undefined) top.replaceChildren(el("li", "wait", "…"));
  else if (!board || !board.top.length) top.replaceChildren(el("li", "note", w(board ? "community.boardEmpty" : "community.offline")));
  else top.replaceChildren(...board.top.slice(0, 8).map((r) => el("li", "row", el("span", "rank", String(r.rank)), el("span", "name", r.name), el("span", "stars", `★ ${num(r.stars)}`))));
}

/** The browser game's saves, offered as a file (only to someone who has them). */
function keep() {
  document.querySelector(".band.keep")?.remove();
  const card = keepCard();
  if (card) document.querySelector(".soon-band")?.after(card);
}

function render() {
  skills();
  worlds();
  community();
  keep();
}

void startPage(render).then(async () => {
  void lookForSaves().then(keep);
  [list, board] = await Promise.all([apiGet<LevelListResponse>("/api/levels?tab=top"), apiGet<StandingsResponse>("/api/standings/overall?limit=8")]);
  community();
});
