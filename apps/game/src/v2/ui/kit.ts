import "./lantern.css";
import "./sprites.css";
import type { Skill } from "@driftlings/pathsim";
import { ensureAppliqueDefs } from "./icons";
export { hangOn, lantern as hungLantern, rig, checkRigging, type HangOpts, type Rigging } from "./hang";

/**
 * Shared pieces of the lantern-lit felt UI: fonts, rendered icons and felt discs, the hanging
 * system (re-exported from ./hang), and small helpers for player-facing text.
 *
 * Building a new screen on the kit:
 *   - a wooden beam or branch as an anchor: `<div class="sp-beam" data-anchor="beam">`;
 *   - boards and buttons hung from it with `hangOn("beam", …)`, lanterns with `hungLantern(…)`,
 *     and `rig(screenRoot)` once (it keeps the ropes right through resizes);
 *   - felt buttons with `discButton(…)` (round) or `.sp-pill.<colour>` (long), icons with `kitIcon()`.
 */

let fontsLoaded = false;
export function loadFonts() {
  if (fontsLoaded) return;
  fontsLoaded = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@600;700;800&family=Patrick+Hand&display=swap";
  document.head.appendChild(link);
  ensureAppliqueDefs();
}

/** An embroidered icon: dashed stroke like thread. */
export const stitched = (inner: string, stroke = "#fff", w = 2.2) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-dasharray="3.2 1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
/** A plain (solid-stroke) icon. */
export const plain = (inner: string, stroke = "currentColor", w = 2.2) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  pause: '<path d="M9 6.5v11M15 6.5v11"/>',
  play: '<path d="M8 5.5l11 6.5-11 6.5z"/>',
  ff: '<path d="M3.5 6.5l7.5 5.5-7.5 5.5zM12 6.5l7.5 5.5L12 17.5z"/>',
  nuke: '<circle cx="12" cy="14" r="6"/><path d="M12 8V4"/><path d="M9 14h6M12 11v6"/>',
  restart: '<path d="M6 12a6 6 0 1 0 2-4.5"/><path d="M5 4v4h4"/>',
  rewind: '<path d="M12 7l-6 5 6 5z"/><path d="M19 7l-6 5 6 5z"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>',
  map: '<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13M15 6.5v13"/>',
  home: '<path d="M4 11.5L12 4.5l8 7"/><path d="M6.5 10v9.5h11V10"/><path d="M10.5 19.5v-5h3v5"/>',
  sound: '<path d="M4 10h4l5-4v12l-5-4H4z"/><path d="M16 9c1.5 1.5 1.5 4.5 0 6"/>',
  mute: '<path d="M4 10h4l5-4v12l-5-4H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M6 12h12M12 6v12"/>',
  back: '<path d="M10 6l-6 6 6 6"/><path d="M4 12h16"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  leaf: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19l8-8"/>',
  star: '<path d="M12 3.5l2.6 5.5 6 .8-4.4 4.1 1.1 6-5.3-2.9-5.3 2.9 1.1-6-4.4-4.1 6-.8z"/>',
  book: '<path d="M4 5.5c3-1.3 5.5-1.3 8 .5 2.5-1.8 5-1.8 8-.5v13c-3-1.3-5.5-1.3-8 .5-2.5-1.8-5-1.8-8-.5z"/><path d="M12 6v13"/>',
  planet: '<circle cx="12" cy="12" r="5.5"/><path d="M3 15c3 2.5 15-1.5 18-6.5-1.2-1.5-3.5-1.2-5-.5"/>',
  driftling: '<circle cx="12" cy="11" r="6"/><circle cx="10" cy="11" r="0.8" fill="currentColor"/><circle cx="14" cy="11" r="0.8" fill="currentColor"/><path d="M9 4l1.5 2.5M12 3.5v3M15 4l-1.5 2.5"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8"/>',
  keys: '<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M7 11h.01M11 11h.01M15 11h.01M8 14.5h8"/>',
  controller: '<path d="M6 9h12a3 3 0 0 1 3 3l-1 4a2.5 2.5 0 0 1-4.3 1L14 15h-4l-1.7 2a2.5 2.5 0 0 1-4.3-1l-1-4a3 3 0 0 1 3-3z"/><path d="M8 11v3M6.5 12.5h3"/>',
  person: '<circle cx="12" cy="6.5" r="2.5"/><path d="M5 10.5h14M12 10.5v4l-3.5 6M12 14.5l3.5 6"/>',
  music: '<path d="M9 17V5l10-2v12"/><circle cx="6.5" cy="17" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
  wind: '<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.8"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.8"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  voice: '<path d="M5 17l-1.5 3.5 4-1.5c1.3.6 2.8 1 4.5 1 5 0 9-3.4 9-7.5S17 5 12 5 3 8.4 3 12.5c0 1.7.7 3.2 2 4.5z"/>',
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
};

/** A hanging paper lantern (warm, glowing). `h`: how far it hangs below its hook (px). */
export function lanternSvg(tint = "#ffcf7a") {
  return `<svg viewBox="0 0 40 64" aria-hidden="true">
    <defs><radialGradient id="lg${tint.slice(1)}" cx="50%" cy="55%" r="55%"><stop offset="0" stop-color="#fff6d8"/><stop offset="0.55" stop-color="${tint}"/><stop offset="1" stop-color="#e0853a"/></radialGradient></defs>
    <path d="M20 0v9" stroke="#8b6b45" stroke-width="1.5"/>
    <rect x="13" y="8" width="14" height="5" rx="1.5" fill="#6b4b2e"/>
    <g class="flick"><ellipse cx="20" cy="33" rx="16" ry="20" fill="url(#lg${tint.slice(1)})"/>
    <path d="M20 13c-7 5-7 35 0 40M20 13c7 5 7 35 0 40M9 20c-3 9-3 17 0 26M31 20c3 9 3 17 0 26" stroke="rgba(160,80,30,0.35)" stroke-width="1" fill="none"/></g>
    <rect x="14" y="52" width="12" height="4.5" rx="1.5" fill="#6b4b2e"/>
    <path d="M18 57l-1 6M20 57v7M22 57l1 6" stroke="#c0503a" stroke-width="1.3" stroke-linecap="round"/>
  </svg>`;
}

/** A hanging lantern element with its string, at (x, y) from its container, hanging `drop` px. */
export function lantern(opts: { left?: string; right?: string; top: number; drop: number; size?: number; tint?: string; delay?: number }): string {
  const w = opts.size ?? 38;
  const side = opts.left !== undefined ? `left:${opts.left}` : `right:${opts.right}`;
  return `<div class="lf-lantern" style="${side};top:${opts.top}px;width:${w}px;animation-delay:${opts.delay ?? 0}s">
    <div style="width:1.5px;height:${opts.drop}px;background:#8b6b45;margin:0 auto"></div>${lanternSvg(opts.tint)}</div>`;
}

/** A sprig of leaves (and a little flower) for plank ends and corners. */
export function sprig(flip = false, flower = "#f3c6d0") {
  return `<svg class="lf-sprig" viewBox="0 0 46 34" style="${flip ? "transform:scaleX(-1)" : ""}" aria-hidden="true">
    <path d="M2 30C14 26 24 18 40 6" stroke="#6b8a3f" stroke-width="2" fill="none" stroke-linecap="round"/>
    <path d="M12 26c-2-7 2-11 8-12-1 6-3 10-8 12z" fill="#8fb35a"/>
    <path d="M22 19c0-7 5-10 11-10-2 6-5 9-11 10z" fill="#7ea34b"/>
    <path d="M12 26c7 1 11-2 13-7-6 0-10 2-13 7z" fill="#a3c46c"/>
    <path d="M32 11c5 2 8 0 11-3-5-2-8-1-11 3z" fill="#8fb35a"/>
    <g transform="translate(38 7)"><circle r="3.2" cx="0" cy="-3" fill="${flower}"/><circle r="3.2" cx="3" cy="0" fill="${flower}"/><circle r="3.2" cx="0" cy="3" fill="${flower}"/><circle r="3.2" cx="-3" cy="0" fill="${flower}"/><circle r="2" fill="#f6d36b"/></g>
  </svg>`;
}

/** A fluffy felt driftling face (the saved counter): green tuft-head, cream face, button eyes. */
export function driftlingFace(state: "home" | "wait" | "lost" = "home") {
  const fur = state === "home" ? "#8fbf5a" : state === "lost" ? "#c9a79b" : "#a58a66";
  const face = state === "home" ? "#f6ead2" : state === "lost" ? "#ece2cf" : "#dccbad";
  const op = state === "wait" ? 0.5 : 1;
  return `<svg viewBox="0 0 28 28" style="opacity:${op}" aria-hidden="true">
    <path d="M14 2.5c2 0 3 1.6 4.2 1.4 1.8-.3 3.6.6 3.9 2.4 1.9.6 2.9 2.4 2.4 4.2 1.4 1.3 1.5 3.5.2 4.9.6 1.9-.3 3.9-2.2 4.5-.5 2-2.3 3.2-4.3 2.9-1.2 1.4-3.3 1.8-4.9.9-1.7.9-3.8.4-4.9-1-2 .3-3.8-1-4.2-2.9-1.9-.7-2.7-2.7-2-4.5-1.2-1.5-1-3.6.4-4.9-.4-1.9.8-3.6 2.6-4.1.4-1.8 2.2-2.7 4-2.3C11 4 12 2.5 14 2.5z" fill="${fur}"/>
    <ellipse cx="14" cy="16" rx="7.2" ry="6.3" fill="${face}"/>
    ${state === "lost" ? '<path d="M9.5 14l2.5 2.5M12 14l-2.5 2.5M16 14l2.5 2.5M18.5 14L16 16.5" stroke="#4a3526" stroke-width="1.3" stroke-linecap="round"/>' : '<circle cx="11.3" cy="15.3" r="1.6" fill="#2d2420"/><circle cx="16.7" cy="15.3" r="1.6" fill="#2d2420"/><circle cx="11.8" cy="14.7" r="0.5" fill="#fff"/><circle cx="17.2" cy="14.7" r="0.5" fill="#fff"/>'}
    <circle cx="9" cy="18" r="1.3" fill="#f1b3a3" opacity="0.8"/><circle cx="19" cy="18" r="1.3" fill="#f1b3a3" opacity="0.8"/>
    ${state === "home" ? '<path d="M12.6 19c.8.7 2 .7 2.8 0" stroke="#4a3526" stroke-width="1" fill="none" stroke-linecap="round"/>' : ""}
  </svg>`;
}

/** A felt star (results, galaxy shrines). */
export function feltStar(on: boolean, size = 40) {
  return `<svg class="lf-star" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true"><path d="M16 3.5l3.8 8 8.7 1.1-6.4 6 1.7 8.6L16 23l-7.8 4.2 1.7-8.6-6.4-6 8.7-1.1z" fill="${on ? "#eabb4e" : "rgba(90,60,35,0.14)"}" stroke="${on ? "#fff6df" : "rgba(90,60,35,0.3)"}" stroke-width="1.5" stroke-dasharray="${on ? "2.4 1.4" : "0"}" stroke-linejoin="round"/></svg>`;
}

/** Wooden knots scattered on a plank (deterministic by seed). */
export function knots(seed: number, n = 2) {
  let out = "";
  for (let k = 0; k < n; k++) {
    const r = Math.abs(Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1;
    const r2 = Math.abs(Math.sin(seed * 3.1 + k * 17.7) * 9631.3) % 1;
    out += `<span class="knot" style="left:${10 + r * 80}%;top:${20 + r2 * 55}%"></span>`;
  }
  return out;
}

let wantedScale = 1;
let scaleWatch = false;
let shownScale = 0;
/**
 * The interface size actually used (`--lf-ui-scale`): the player's choice, but never more than
 * the window has room for (the HUD is laid out for about 1100 × 700 CSS px at 100%), so a big
 * interface on a tablet grows as far as it can without the signs and buttons running into each
 * other. Layout code that works in the UI's own px divides the window by this, never by the
 * saved setting. Worked out from the window, so it's right inside any resize handler.
 */
export function uiScale(): number {
  const room = Math.min(innerWidth / 1100, innerHeight / 700);
  return Math.round(Math.max(0.8, Math.min(wantedScale, Math.max(1, room))) * 100) / 100;
}
/** The event sent on `window` when the interface size in use changes. */
export const UI_SCALE_EVENT = "lf-ui-scale";
function fitScale() {
  const s = uiScale();
  if (s === shownScale) return;
  shownScale = s;
  document.documentElement.style.setProperty("--lf-ui-scale", String(s));
  dispatchEvent(new Event(UI_SCALE_EVENT));
}

/** The uiScale / reduced-motion accessibility settings, applied to the document. */
export function applyUiPrefs(p: { uiScale: number; reduceMotion: boolean }) {
  wantedScale = p.uiScale;
  fitScale();
  if (!scaleWatch) {
    scaleWatch = true;
    addEventListener("resize", fitScale);
  }
  document.documentElement.classList.toggle("lf-still", p.reduceMotion);
}

// ---------------------------------------------------------------- rendered sprites
export type FeltColor = "cream" | "sage" | "moss" | "rose" | "pink" | "sky" | "lilac" | "butter" | "peach" | "coral" | "teal" | "stone" | "slate" | "gold" | "cobalt";
/** A felt disc's image (for `background-image` or the `--disc` of `.sp-disc`). */
export const disc = (c: FeltColor) => `url(/ui/kit/disc_${c}.webp)`;
/**
 * Each felt's colour, for things drawn in 3D (rings, cursors): the `--lf-*` tokens in lantern.css,
 * and for the felt-only tints the swatch its disc is rendered from (tools/blender/ui_scenes.py PAL).
 */
export const FELT_HEX: Record<FeltColor, string> = {
  cream: "#f9e6c8", sage: "#86cc3e", moss: "#3f9a22", rose: "#ff5d7a", pink: "#ff6fc4", sky: "#3eabff", lilac: "#a65cf2", butter: "#ffcc22",
  peach: "#ff9a45", coral: "#ff5638", teal: "#14c9b8", stone: "#e6d0ae", slate: "#6c78f0", gold: "#ffbe12", cobalt: "#2f66e0",
};

/**
 * Each skill's felt, the one place it's set (the HUD shelf and cursor, the cards, How it works, the
 * editor's rules and the settings preview all read it). Every skill has its own, from across the
 * logo's palette, so no shelf (and not the editor's, with all twelve) ever shows two alike: Sunset
 * Meadow's eight run peach, sage, rose, sky, teal, pink, butter, slate. The colour-blind-safe set
 * keeps them apart by lightness too.
 */
const SKILL_FELT: Record<Skill, FeltColor> = {
  guide: "peach", builder: "sage", basher: "rose", digger: "sky", floater: "teal", climber: "butter", bomber: "pink", wisp: "slate", lantern: "coral",
  prism: "lilac", kite: "cobalt",
  raft: "moss",
};
const SKILL_FELT_SAFE: Record<Skill, FeltColor> = {
  guide: "butter", builder: "peach", basher: "pink", digger: "sky", floater: "teal", climber: "stone", bomber: "coral", wisp: "lilac", lantern: "gold",
  prism: "slate", kite: "peach",
  raft: "sky",
};
/** A skill's felt, in the normal or the colour-blind-safe set. */
export const skillFeltFor = (s: Skill, colourSafe = false): FeltColor => (colourSafe ? SKILL_FELT_SAFE : SKILL_FELT)[s];

/** The rendered icons (tools/blender/ui_icons.py): skills and buttons. */
export type KitIcon = "guide" | "builder" | "basher" | "digger" | "floater" | "bomber" | "climber" | "wisp" | "lantern" | "prism" | "kite" | "raft"
  | "gear" | "map" | "pause" | "play" | "speed" | "rewind" | "restart" | "nuke" | "home" | "back" | "check" | "plus" | "minus"
  | "planet" | "book" | "hammer";
/** An icon as an <img> (class `sp-ic`: centred over a disc; pass another class to place it yourself). */
export const kitIcon = (name: KitIcon, cls = "sp-ic") => `<img class="${cls}" src="/ui/kit/icon_${name}.webp" alt="" draggable="false">`;

/**
 * A round felt button: a disc in a felt colour with a rendered icon on it, an optional wooden
 * badge (a count or "2×"). Size it with CSS (width/height); 44 px or more for touch.
 */
export function discButton(o: { cls?: string; color: FeltColor; icon: KitIcon; title: string; badge?: string; attrs?: string }): string {
  return `<button class="sp-disc kd ${o.cls ?? ""}" style="--disc:${disc(o.color)}" title="${o.title}" aria-label="${o.title}" ${o.attrs ?? ""}>${kitIcon(o.icon)}${o.badge !== undefined ? `<span class="badge sp-tag">${o.badge}</span>` : ""}</button>`;
}

/** A Driftling head for counters: home (saved), ghost (still to come), lost. */
export const headImg = (state: "home" | "ghost" | "lost" = "home", cls = "") => `<i class="sp-head ${state === "home" ? "" : state} ${cls}"></i>`;

/**
 * A glowing paper lantern hanging on a rope `drop` px long (position with left/right/top).
 * @deprecated Its rope ends wherever `top` puts it. Use `hungLantern()` (ui/hang.ts), which ties it to the beam or a branch.
 */
export function spLantern(o: { left?: string; right?: string; top: number; drop: number; size?: number; delay?: number; cls?: string }) {
  const side = o.left !== undefined ? `left:${o.left}` : `right:${o.right}`;
  return `<div class="sp-lantern ${o.cls ?? ""}" style="${side};top:${o.top}px;width:${o.size ?? 46}px;animation-delay:${o.delay ?? 0}s"><div class="str" style="height:${o.drop}px"></div><img src="/ui/kit/lantern.webp" alt=""></div>`;
}
/**
 * A rope hanging at `x` (px from the left of its container).
 * @deprecated Fixed-length ropes come loose when layouts change. Use `hangOn()` (ui/hang.ts).
 */
export const spRope = (left: string, top: number, height: number) => `<span class="sp-rope" style="left:${left};top:${top}px;height:${height}px"></span>`;
/** A cluster of felt flowers (position it with a class). */
export const spFlowers = (cls = "") => `<i class="sp-bloom ${cls}" aria-hidden="true"></i>`;

/**
 * Words on a fixed-size piece of felt or wood that would run past its edge are set a little
 * smaller (a pixel at a time, down to `min` of their size) until they fit on their line. For
 * labels whose length depends on the language. Returns whether they fit.
 */
export function fitText(el: HTMLElement, min = 0.75): boolean {
  el.style.fontSize = "";
  const base = parseFloat(getComputedStyle(el).fontSize) || 16;
  let size = base;
  while (el.scrollWidth > el.clientWidth + 1 && size > base * min) el.style.fontSize = `${(size -= 1)}px`;
  return el.scrollWidth <= el.clientWidth + 1;
}

/**
 * A row of buttons that would wrap onto a second line is made `.tight` (smaller words and less
 * room round them, in its CSS) so it stays one row where it can.
 */
export function fitRow(row: HTMLElement, cls = "tight") {
  row.classList.remove(cls);
  const wraps = () => {
    const kids = [...row.children].filter((c) => (c as HTMLElement).offsetParent !== null) as HTMLElement[];
    return kids.length > 1 && kids[kids.length - 1]!.offsetTop > kids[0]!.offsetTop + 4;
  };
  if (wraps()) row.classList.add(cls);
}

/** True on a touch screen without a mouse (a tablet): help text says "tap" and "pinch". */
export const touchScreen = (): boolean => matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
