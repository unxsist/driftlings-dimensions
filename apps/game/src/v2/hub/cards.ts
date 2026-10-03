import type { Difficulty, LevelCard, World } from "@driftlings/net";
import { ICONS, plain } from "../ui/kit";
import { thumbSrc } from "../net";
import { art, button, count, h } from "./dom";
import { has, t } from "../i18n";

/** The worlds as the hub shows them: a felt colour and a little icon (and a short name: `worldChip`). */
export const WORLD_INFO: Record<World, { felt: string; icon: string }> = {
  meadow: { felt: "sage", icon: ICONS.leaf },
  crystal: { felt: "lilac", icon: '<path d="M12 2.8l5.2 6.4L12 21.2 6.8 9.2z"/><path d="M6.8 9.2h10.4M12 2.8l-2 6.4 2 12 2-12z"/>' },
  cloud: { felt: "sky", icon: '<path d="M6.5 18.5h11a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4 3.3 3.3 0 0 0-.6 6.6z"/>' },
  mushroom: { felt: "pink", icon: '<path d="M3.5 12.5a8.5 7.5 0 0 1 17 0z"/><path d="M9.8 12.5v5.5a2.2 2.2 0 0 0 4.4 0v-5.5"/><circle cx="9" cy="8.6" r="1" fill="currentColor"/><circle cx="14.5" cy="7.6" r="1.2" fill="currentColor"/>' },
  cove: { felt: "teal", icon: '<path d="M3 15c3-2 6 2 9 0s6-2 9 0"/><path d="M3 19c3-2 6 2 9 0s6-2 9 0"/><path d="M12 11V4.5M12 4.5c-2.5 0-4.5 1.2-5.5 3M12 4.5c2.5 0 4.5 1.2 5.5 3"/>' },
};

/** A world's short name, for chips and badges ("Meadow", "Crystal"…). */
export const worldChip = (w: World): string => (has(`world.${w}.chip`) ? t(`world.${w}.chip` as never) : w);

/** How hard players find it, from the clear rate: a felt colour (and `hub.diff.<id>` words). */
export const DIFFICULTY: Record<Difficulty, { felt: string }> = {
  gentle: { felt: "sage" },
  tricky: { felt: "butter" },
  tough: { felt: "peach" },
};

export const HEART = '<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/>';
const NEW_FOR_MS = 3 * 86_400_000;

/** A world's felt picture for islands without a thumbnail (or while it loads). */
export function placeholder(world: World): HTMLElement {
  const w = WORLD_INFO[world] ?? WORLD_INFO.meadow;
  return h("div.ph", { "data-world": world }, art(plain(w.icon, "rgba(255,250,235,0.85)", 1.6), "ph-ic"));
}

/** The picture, falling back to the world's felt if it's missing or won't load. */
export function thumb(card: Pick<LevelCard, "thumb" | "world">, cls = "thumb"): HTMLElement {
  const box = h("div", { class: cls, "data-world": card.world }, placeholder(card.world));
  const src = card.thumb && card.thumb.startsWith("/api/thumbs/") ? thumbSrc(card.thumb) : null;
  if (src) {
    const img = h("img", { alt: "", loading: "lazy", decoding: "async", draggable: "false" });
    img.addEventListener("load", () => box.classList.add("has-img"));
    img.addEventListener("error", () => img.remove());
    img.src = src;
    box.append(img);
  }
  return box;
}

/** The world's felt disc with its icon. */
export const worldBadge = (world: World) => {
  const w = WORLD_INFO[world] ?? WORLD_INFO.meadow;
  const b = h("span.world-badge", { title: worldChip(WORLD_INFO[world] ? world : "meadow"), style: `background-image:url(/ui/kit/disc_${w.felt}.webp)` }, art(plain(w.icon, "#fff", 2.2)));
  return b;
};

/** The difficulty pill, or null before enough players have tried. */
export function difficultyPill(d: Difficulty | null): HTMLElement | null {
  if (!d) return null;
  const info = DIFFICULTY[d];
  return h("span", { class: `diff sp-pill ${info.felt}`, title: t(`hub.diff.${d}.hint`) }, t(`hub.diff.${d}`));
}

/** A level card for the grid: picture, title, author, likes, plays and how hard it is. */
export function levelCard(card: LevelCard, onOpen: (card: LevelCard, from: HTMLElement) => void, now = Date.now()): HTMLButtonElement {
  const isNew = now - card.publishedAt < NEW_FOR_MS;
  const pic = thumb(card);
  pic.append(worldBadge(card.world));
  if (card.featured) pic.append(h("img.feat", { src: "/ui/star_on.png", alt: "", title: t("hub.featured") }));
  if (isNew) pic.append(h("span.ribbon.sp-pill.butter", {}, t("hub.new")));
  if (card.status && card.status !== "live") pic.append(h("span.status.sp-pill.stone", {}, card.status === "hidden" ? t("hub.hidden") : t("hub.takenDown")));

  const stats = h(
    "div.stats",
    {},
    h("span.stat", { title: t("hub.likes", { n: card.likes }) }, art(plain(HEART, "currentColor", 2.2)), count(card.likes)),
    h("span.stat", { title: t("hub.plays", { n: card.plays }) }, art(plain(ICONS.play, "currentColor", 2.2)), count(card.plays)),
    difficultyPill(card.difficulty),
  );
  const label = t("hub.cardLabel", { title: card.title, author: card.author.name, world: worldChip(card.world) });
  const b = button("button.card", { "aria-label": label, onclick: () => onOpen(card, b) }, pic, h("span.title", {}, card.title), byLine(card.author.name), stats);
  b.dataset.code = card.code;
  return b;
}

/** "by Mossy Wanderer", the maker's name in bold (in any language, wherever the name goes). */
export function byLine(name: string, cls: "span.by" | "p.by" = "span.by"): HTMLElement {
  const [before = "", after = ""] = t("hub.by").split("{name}");
  return h(cls, {}, before, h("b", {}, name), after);
}

/** A felt card-shaped placeholder that shimmers while a page loads. */
export function skeletonCard(): HTMLElement {
  return h("div.card.skeleton", { "aria-hidden": "true" }, h("div.thumb"), h("span.bar.t"), h("span.bar.b"), h("span.bar.s"));
}
