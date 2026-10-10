import type { LevelListResponse, StandingsResponse, World } from "@driftlings/net";
import { t } from "../v2/i18n";
import { apiBase, apiGet, el, num, startPage, stillness } from "./common";
import { keepCard, lookForSaves } from "./keep";
import { w } from "./words";

/**
 * The website's front page (index.html): the title island live behind the logo, how it plays, the
 * twelve skills, the five worlds as a rail of living windows, the galaxy, Create on an iPad, the
 * community's favourite islands and best guides (read live from the community server), and
 * coming soon. The words are in index.html (`data-w`); this draws what's made from data and
 * brings the page to life (footage that plays only in view, things rising in as you scroll).
 */

/** The skills in the shelf's order, each with its felt (ui/kit.ts SKILL_FELT). */
const SKILLS: [string, string][] = [
  ["guide", "peach"], ["builder", "sage"], ["basher", "rose"], ["digger", "sky"], ["floater", "teal"], ["bomber", "pink"],
  ["climber", "butter"], ["wisp", "slate"], ["lantern", "coral"], ["prism", "lilac"], ["kite", "cobalt"], ["raft", "moss"],
];

/** The worlds in the campaign's order: how many islands, its footage, its colour. */
const WORLDS: { id: World; levels: number; clip: string; tint: string }[] = [
  { id: "meadow", levels: 10, clip: "meadow", tint: "#a6e07f" },
  { id: "crystal", levels: 4, clip: "caverns", tint: "#c3a8ff" },
  { id: "cloud", levels: 4, clip: "cloud", tint: "#a8d8ff" },
  { id: "mushroom", levels: 4, clip: "mushroom", tint: "#ff9bd6" },
  { id: "cove", levels: 4, clip: "cove", tint: "#74e6d2" },
];

function skills() {
  const ul = document.querySelector("#skills")!;
  ul.replaceChildren(
    ...SKILLS.map(([s, felt]) => {
      const disc = el("span", "disc");
      disc.style.setProperty("--disc", `url(/ui/kit/disc_${felt}.webp)`);
      const ic = el("img", "");
      ic.src = `/ui/kit/icon_${s}.webp`;
      ic.alt = "";
      disc.append(ic);
      const li = el("li", "skill", disc, el("strong", "", t(`skill.${s}.title` as never)), el("span", "what", t(`skill.${s}.what` as never)));
      // (A tap shows what it does on a touch screen, where there's no hover.)
      const b = el("button", "");
      b.setAttribute("aria-label", t(`skill.${s}.title` as never));
      b.onclick = () => {
        const was = li.classList.contains("on");
        for (const o of ul.querySelectorAll(".skill.on")) o.classList.remove("on");
        li.classList.toggle("on", !was);
      };
      li.append(b);
      return li;
    }),
  );
}

/** A looping clip (WebM, else MP4), loaded only when it's about to be seen. */
function clip(base: string): HTMLVideoElement {
  const v = el("video", "");
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.preload = "none";
  v.poster = `${base}.jpg`;
  v.dataset.src = base;
  v.setAttribute("aria-hidden", "true");
  return v;
}

let current = 0;

function worlds() {
  const rail = document.querySelector<HTMLElement>("#world-rail")!;
  const dots = document.querySelector<HTMLElement>("#world-dots")!;
  rail.replaceChildren(
    ...WORLDS.map((wd, i) => {
      const card = el(
        "article",
        `world${i === current ? " on" : ""}`,
        clip(`/site/world-${wd.clip}`),
        el(
          "div",
          "world-in",
          el("span", "world-tag", w("worlds.levels", { n: wd.levels })),
          el("h3", "", t(`world.${wd.id}.name` as never)),
          el("p", "line", t(`world.${wd.id}.line` as never)),
          el("p", "story", t(`world.${wd.id}.story` as never)),
        ),
      );
      card.style.setProperty("--tint", wd.tint);
      return card;
    }),
  );
  dots.replaceChildren(
    ...WORLDS.map((wd, i) => {
      const b = el("button", "", t(`world.${wd.id}.plain` as never));
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(i === current));
      b.style.setProperty("--tint", wd.tint);
      b.onclick = () => (rail.children[i] as HTMLElement).scrollIntoView({ behavior: stillness() ? "auto" : "smooth", block: "nearest", inline: "center" });
      return b;
    }),
  );
  watch(rail.querySelectorAll("video"));
}

/** The world in the rail's middle is the one lit (and its dot). */
function railFollows() {
  const rail = document.querySelector<HTMLElement>("#world-rail")!;
  let raf = 0;
  rail.addEventListener(
    "scroll",
    () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const mid = rail.scrollLeft + rail.clientWidth / 2;
        let best = 0;
        let bd = Infinity;
        [...rail.children].forEach((c, i) => {
          const e = c as HTMLElement;
          const d = Math.abs(e.offsetLeft + e.offsetWidth / 2 - mid);
          if (d < bd) [best, bd] = [i, d];
        });
        if (best === current) return;
        current = best;
        [...rail.children].forEach((c, i) => c.classList.toggle("on", i === best));
        document.querySelectorAll("#world-dots button").forEach((b, i) => b.setAttribute("aria-selected", String(i === best)));
      });
    },
    { passive: true },
  );
  rail.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = Math.max(0, Math.min(WORLDS.length - 1, current + (e.key === "ArrowRight" ? 1 : -1)));
    (rail.children[next] as HTMLElement).scrollIntoView({ behavior: stillness() ? "auto" : "smooth", block: "nearest", inline: "center" });
  });
}

/** Footage plays only while on screen (and never with reduced motion: the still shows). */
const playing = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const v = e.target as HTMLVideoElement;
      if (e.isIntersecting && !stillness()) {
        if (v.dataset.src && !v.querySelector("source")) {
          const webm = el("source", "");
          webm.src = `${v.dataset.src}.webm`;
          webm.type = "video/webm";
          const mp4 = el("source", "");
          mp4.src = `${v.dataset.src}.mp4`;
          mp4.type = "video/mp4";
          v.append(webm, mp4);
          v.load();
        }
        void v.play().catch(() => {});
      } else v.pause();
    }
  },
  { rootMargin: "200px" },
);
const watch = (vs: Iterable<HTMLVideoElement>) => {
  for (const v of vs) playing.observe(v);
};

/** Things rise into view as you come to them. */
const rising = new IntersectionObserver(
  (entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        e.target.classList.add("in");
        rising.unobserve(e.target);
      }
  },
  { rootMargin: "0px 0px -10% 0px" },
);

/** The bar along the top turns to glass once the hero's behind you. */
function navFollows() {
  const nav = document.querySelector("#nav")!;
  const set = () => nav.classList.toggle("solid", scrollY > innerHeight * 0.6);
  addEventListener("scroll", set, { passive: true });
  set();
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
        const a = el("a", "isle");
        a.href = `/island?code=${encodeURIComponent(lv.code)}`;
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
  document.querySelector(".keep")?.remove();
  const card = keepCard();
  if (card) document.querySelector("#soon")?.after(card);
}

function render() {
  skills();
  worlds();
  community();
  keep();
}

void startPage(render).then(async () => {
  for (const r of document.querySelectorAll(".reveal")) rising.observe(r);
  watch(document.querySelectorAll<HTMLVideoElement>(".band-video"));
  // (The hero plays from the start, unless the visitor wants things still.)
  const hero = document.querySelector<HTMLVideoElement>(".hero-video");
  if (hero && stillness()) {
    hero.removeAttribute("autoplay");
    hero.pause();
  }
  navFollows();
  railFollows();
  void lookForSaves().then(keep);
  [list, board] = await Promise.all([apiGet<LevelListResponse>("/api/levels?tab=top"), apiGet<StandingsResponse>("/api/standings/overall?limit=8")]);
  community();
});
