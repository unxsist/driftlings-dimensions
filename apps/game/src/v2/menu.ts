import "./menu.css";
import { Box3, Vector3 } from "three/webgpu";
import { PathSim } from "@driftlings/pathsim";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { SimDriftlings } from "./actors/simDriftlings";
import { Campfire } from "./world/campfire";
import { CampfireFriends } from "./actors/campfireFriends";
import { DriftlingParade } from "./actors/driftlings";
import { PathView } from "./path/pathView";
import { levelNames, levelTitle, loadLevel } from "./path/levelWorld";
import { stageLevel } from "./path/stage";
import { UI_SCALE_EVENT, headImg, kitIcon, loadFonts, uiScale, type FeltColor, type KitIcon } from "./ui/kit";
import { openSettings } from "./ui/settingsPanel";
import { bindSettings } from "./ui/applySettings";
import { settings } from "./ui/settings";
import { bestOf, lastPlayed } from "./ui/progress";
import { audio, initAudio } from "./audio";
import { loading } from "./ui/loading";
import { warmUp } from "./gfx/warmUp";
import { preload } from "./gfx/assets";
import { worldModels } from "./world/themeDecor";
import { themeOf } from "./world/theme";
import { initNet, startTelemetry } from "./net";
import { MenuView, type ViewAngle } from "./menuView";
import { onLocale, t } from "./i18n";
import { PROLOGUE_URL, wantsPrologue } from "./teach/prologue";
import { installCinema } from "./cinema/cinema";

// A sign-in link may come back here (#auth=…): finish it, and send any queued runs.
void initNet();
startTelemetry("menu");

/**
 * The main menu: the title island, alive — driftlings stroll from the portal over the brook to the
 * lantern-tree home, friends sit round a crackling campfire, the camera sways in clear noon light — with
 * the logo over the sky and the menu as a wayfinder: a signpost on a little floating islet of its
 * own, a plank for every way you can go.
 */
const Q = 1024;
const DT = 1 / 60;
loadFonts();

// ─── The island ─────────────────────────────────────────────────────────────
const load = loading({ gpu: 1, models: 4, level: 2, world: 3, actors: 1, shaders: 2 });
preload(worldModels(themeOf("meadow")));
const stopModels = load.models("models");
const canvas = document.getElementById("c") as HTMLCanvasElement;
load.begin("gpu");
const rendererP = createRenderer(canvas).then((r) => (load.end("gpu"), r));
load.begin("level", t("load.growing"));
const { gen, def } = loadLevel("title-island");
load.end("level");
const { renderer, webgpu } = await rendererP;
const level = gen.level;
const trails = gen.compiled.edges.filter((e) => e.kind === "walk").map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
const isl = gen.decor.island;
const overview = new Vector3(isl.cx, def.heightAt(isl.cx, isl.cz), isl.cz);
const driftlingsP = SimDriftlings.create("/assets/driftling.glb");
load.begin("world", t("load.planting"));
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview }, def);
load.end("world");
load.begin("actors", t("load.waking"));
const gate = bindSettings({ renderer, sun: world.sun, post: world.pipeline, world });
const { rig } = world;
const driftlings = await driftlingsP;
world.scene.add(driftlings.group);
const { entrance, homes } = await stageLevel(world.scene, level);
driftlings.exitHub = homes[0]?.tree.hub ?? null;
/**
 * The view: from the south-west, square on to the portal, swaying a little to and fro. It frames
 * the island's subjects (MenuView) in the room the menu leaves free: the lantern-tree home on the
 * left, the portal right of it with the friends round the fire beside it, Driftlings walking out
 * past them, and the sky with its far islands above. On a screen too narrow for that, it looks
 * from the west instead, where the home stands in front of the portal.
 */
const ANGLE: ViewAngle = { yaws: [-0.6, -1.25], sway: 0.13, pitch: 0.42 };
/** How far the mouse turns the view each way (radians), within the sway. */
const NUDGE = 0.03;
// The campfire glade: by the portal, in the path's curve (the level's clearing, levelWorld.ts).
const fireAt = new Vector3(29.3, def.heightAt(29.3, 21.5), 21.5);
const fire = new Campfire(fireAt);
fire.group.scale.setScalar(1.5);
world.scene.add(fire.group);
// Friends round the fire, the camera's side left open so the flames show.
const friends = new CampfireFriends(await DriftlingParade.load("/assets/driftling.glb"), fireAt, def.heightAt, { count: 4, radius: 1.7, open: ANGLE.yaws[0] });
world.scene.add(friends.group);
/** What the view keeps whole and in the clear: the home tree, the portal, and the friends round the fire. */
const subjects = [
  ...homes.map((h) => h.tree.group),
  entrance.group,
  new Box3().setFromCenterAndSize(fireAt.clone().setY(fireAt.y + 0.5), new Vector3(4.2, 1.2, 4.2)),
];
const frame = new MenuView(rig, subjects, ANGLE);
let yaw = frame.yaw;
let drift = 0;

let sim = new PathSim(level, 1);
let view = new PathView(sim);
const arriveFrom = () => [entrance.core.x * Q, entrance.core.y * Q, entrance.core.z * Q].map(Math.round) as [number, number, number];
view.arriveFrom = arriveFrom();
function again() {
  sim = new PathSim(level, 1 + Math.floor(Math.random() * 1000));
  view = new PathView(sim);
  view.arriveFrom = arriveFrom();
  driftlings.reset();
}

// ─── The menu ───────────────────────────────────────────────────────────────
const campaign = levelNames();
const firstUnstarred = campaign.find((n) => !(bestOf(n)?.stars)) ?? campaign[0]!;
const last = lastPlayed();
const playLevel = (name: string) => (location.href = `/play.html?level=${campaign.indexOf(name) + 1}`);

/** One plank on the menu's signpost. */
export interface MenuItem {
  id: string;
  /** The plank's words, if not its own (`menu.<id>` in the player's language). */
  label?: string;
  /** The picture at the tag's left: a rendered icon, or a Driftling head. */
  icon: KitIcon | "head" | "heads";
  color: FeltColor;
  /** Not ready yet: the tag shows on a plain stone plank, with a "soon" note, and does nothing. */
  soon?: boolean;
  /** Shown, but can't be used now: a plain stone plank, still easy to read. */
  disabled?: boolean;
  /** Left off the signpost (Continue, until there's a level to go back to). */
  hidden?: boolean;
  go?(): void;
}
/**
 * The menu's tags, top to bottom. "Create" (the island editor) and "Community" (the sharing hub)
 * are hooks for the tracks building them: they show as "soon" until `setMenuItem("create",
 * { soon: false, go: () => (location.href = "/create.html") })` is called (here, or from any
 * module this page imports), which enables them live.
 */
export const MENU_ITEMS: MenuItem[] = [
  // Someone new meets their first Driftling on the first lesson's islet, then First Steps.
  { id: "play", icon: "play", color: "moss", go: () => (wantsPrologue() ? (location.href = PROLOGUE_URL) : playLevel(firstUnstarred)) },
  // Before the first level there's nothing to go back to (and Play starts it), so no plank yet.
  { id: "continue", icon: "head", color: "sky", hidden: !last || !campaign.includes(last), go: () => last && playLevel(last) },
  { id: "galaxy", icon: "planet", color: "lilac", go: () => (location.href = "/galaxy.html") },
  { id: "create", icon: "hammer", color: "butter", go: () => (location.href = "/create.html") },
  { id: "community", icon: "heads", color: "pink", go: () => (location.href = "/community.html") },
  { id: "settings", icon: "gear", color: "teal", go: () => openSettings({ onClose: () => tagOf("settings")?.focus() }) },
  { id: "credits", icon: "book", color: "coral", go: () => credits() },
];

/** Side by side (the logo top left, the signpost on the right), or stacked on an upright, narrow screen. */
const stacked = matchMedia("(max-width: 900px) and (orientation: portrait)");
const ui = document.createElement("div");
ui.className = "mm lf";
const iconOf = (it: MenuItem) =>
  it.icon === "head" ? headImg("home", "ic") : it.icon === "heads" ? `<span class="ic heads">${headImg("home")}${headImg("home")}${headImg("home")}</span>` : kitIcon(it.icon, "ic");
/**
 * A plank: the first points left (toward the island, the way in), then they alternate. Soon and
 * disabled tags are plain stone planks, their ink as clear as the rest.
 */
const tagHtml = (it: MenuItem, i: number) =>
  `<button class="tag ${i % 2 ? "r" : "l"}${it.id === "play" ? " glow" : ""}${it.soon ? " soon" : ""}" data-id="${it.id}" data-felt="${it.soon || it.disabled ? "stone" : it.color}" style="--i:${i}" ${it.disabled || it.soon ? "disabled" : ""}>
    <span class="lash" aria-hidden="true"></span>${iconOf(it)}<span class="lb">${it.label ?? t(`menu.${it.id}` as never)}</span>${it.soon ? `<span class="soon-tag sp-tag">${t("menu.soon")}</span>` : ""}</button>`;
ui.innerHTML = `
  <h1 class="title"><img class="logo" src="/ui/logo_driftlings.webp" alt="${t("page.menu")}"></h1>
  <div class="way">
    <div class="post" aria-hidden="true"></div>
    <i class="sp-plush sitter" aria-hidden="true"></i>
    <span class="flies" aria-hidden="true">${"<i></i>".repeat(7)}</span>
    <nav class="menu"></nav>
  </div>
  <div class="foot"></div>`;
document.body.appendChild(ui);
const nav = ui.querySelector<HTMLElement>(".menu")!;
const tagOf = (id: string) => ui.querySelector<HTMLButtonElement>(`.tag[data-id="${id}"]`);
const tags = () => [...ui.querySelectorAll<HTMLButtonElement>(".tag")];
function wireTag(t: HTMLButtonElement) {
  t.onmouseenter = () => audio.sfx("uiHover");
  t.onclick = () => {
    const it = MENU_ITEMS.find((m) => m.id === t.dataset.id);
    if (!it || it.disabled || it.soon) return;
    audio.sfx("uiClick");
    it.go?.();
  };
}
/** Nail the planks to the post: every tag that isn't hidden, alternating left and right in order. */
function plantTags() {
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.id;
  nav.innerHTML = MENU_ITEMS.filter((it) => !it.hidden).map(tagHtml).join("");
  tags().forEach(wireTag);
  if (focused) tagOf(focused)?.focus();
}
/** The words that aren't on planks: the signpost's name for screen readers, and the foot line. */
function sayMenu() {
  nav.setAttribute("aria-label", t("menu.aria"));
  const lastName = last && campaign.includes(last) ? levelTitle(last) : "";
  ui.querySelector(".foot")!.textContent = t("menu.foot") + (lastName ? ` · ${t("menu.lastPlayed", { name: lastName })}` : "");
}
plantTags();
sayMenu();

/** Enable, re-label, re-target, show or hide a menu tag (the hook for Create and Community). */
export function setMenuItem(id: string, change: Partial<Omit<MenuItem, "id">>) {
  const i = MENU_ITEMS.findIndex((m) => m.id === id);
  if (i < 0) return;
  MENU_ITEMS[i] = { ...MENU_ITEMS[i]!, ...change };
  plantTags();
  fitMenu();
}

/**
 * The signpost (and when stacked, the logo over it) fits the screen, and the view frames the
 * island in the room the menu leaves. On a short screen, where a straight column of planks would
 * come out too small to read or tap, the planks fork off both sides of the post instead, each
 * half a plank below the last (`.fork`), on a post without its plain middle.
 */
function fitMenu() {
  const way = ui.querySelector<HTMLElement>(".way")!;
  const title = ui.querySelector<HTMLElement>(".title")!;
  // offsetHeight is in the element's own (unzoomed) px; the UI scale multiplies on top.
  const k = uiScale();
  const t = title.getBoundingClientRect();
  // Side by side, the post stands on the screen's foot with a little sky over its cap, clear of
  // its bob (5 px), so the cap is never cut off.
  const tall = stacked.matches ? innerHeight - 16 - t.bottom - 12 : way.getBoundingClientRect().bottom - 14;
  const wide = stacked.matches ? innerWidth - 24 : innerWidth - t.right - 16 - Math.min(64, Math.max(8, innerWidth * 0.03));
  const fitOf = () => Math.min(1, tall / (way.offsetHeight * k), wide / (way.offsetWidth * k));
  way.classList.remove("fork");
  const straight = fitOf();
  way.classList.add("fork");
  const forked = fitOf();
  const fork = straight < 0.62 && forked > straight;
  way.classList.toggle("fork", fork);
  way.style.setProperty("--fit", String(fork ? forked : straight));
  // The room the menu leaves the island: under the logo, or (if that's roomier) between the logo
  // and the signpost; stacked, everywhere under the logo, round the signpost.
  const post = way.getBoundingClientRect(), m = 16;
  if (stacked.matches) frame.fit({ left: m, top: t.bottom + m, right: innerWidth - m, bottom: innerHeight - m });
  else frame.fit({ left: m, top: t.bottom + m, right: post.left - m, bottom: innerHeight - m }, { left: t.right + m, top: m, right: post.left - m, bottom: innerHeight - m });
}
fitMenu();
// Another language: every plank and line says its words again.
onLocale(() => {
  plantTags();
  sayMenu();
  fitMenu();
});
addEventListener("resize", fitMenu);
addEventListener(UI_SCALE_EVENT, fitMenu);
void document.fonts?.ready.then(fitMenu);
tagOf("play")!.focus();
// Arrow keys walk the tags.
addEventListener("keydown", (e: KeyboardEvent) => {
  const all = tags();
  const k = all.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const d = e.key === "ArrowDown" ? 1 : -1;
    let n = k < 0 ? 0 : k;
    do n = (n + d + all.length) % all.length;
    while (all[n]!.disabled);
    all[n]!.focus();
  }
});
// Sound starts with the first touch.
addEventListener("pointerdown", () => void initAudio().then(() => {
  audio.setWorld("title");
  gate.audio();
}), { once: true });

function credits() {
  const w = document.createElement("div");
  w.className = "card-wrap";
  w.innerHTML = `<div class="card" role="dialog" aria-label="${t("credits.title")}"><div class="board sp-panel">
    <h2>${t("credits.title")}</h2>
    <p>${t("credits.about")}</p>
    <p>${t("credits.people")}</p>
    <p>${t("credits.built")}</p>
    <div class="actions"><button class="sp-pill moss">${kitIcon("check", "bi")} ${t("credits.ok")}</button></div>
  </div></div>`;
  ui.appendChild(w);
  const close = () => {
    w.remove();
    tagOf("credits")?.focus();
  };
  (w.querySelector("button") as HTMLButtonElement).onclick = close;
  w.onclick = (e) => e.target === w && close();
  (w.querySelector("button") as HTMLButtonElement).focus();
}

// ─── Loop ───────────────────────────────────────────────────────────────────
let acc = 0;
let lastT = performance.now();
const mouse = { x: 0, y: 0 };
addEventListener("pointermove", (e: PointerEvent) => {
  mouse.x = e.clientX / innerWidth - 0.5;
  mouse.y = e.clientY / innerHeight - 0.5;
});
const still = () => settings().access.reduceMotion;
(window as unknown as Record<string, unknown>).__menu = {
  world, rig, view: ANGLE, frame, entrance, homes, fireAt, fire, friends, ground: def.heightAt, fitMenu,
  get sim() { return sim; },
  get drift() { return drift; },
  set drift(v: number) { drift = v; },
};
// The trailer's cinematic mode (?cinema only): no menu, a scripted camera, title cards.
installCinema({ rig, setTimeOfDay: world.setTimeOfDay, cue: (k, at) => world.dressing.critters?.cue(k, at) ?? false, extra: { friends } });
// Every Driftling the island sends out, made now, and drawn once in the first frame.
driftlings.prepare(level.driftlings);
const warmSet = [world.scene, ...driftlings.specimens()];
load.end("actors");
stopModels();
// The first frame compiles every shader (a second or so); the loading screen stays up over it.
load.begin("shaders", t("load.lanterns"));
let loaded = false;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!gate.frame(now)) return;
  if (!loaded) {
    loaded = true;
    requestAnimationFrame(() => {
      load.end("shaders");
      load.finish();
    });
  }
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  const t = now / 1000;
  acc += dt;
  while (acc >= DT) {
    acc -= DT;
    driftlings.beforeStep(view);
    sim.step();
    view.sync();
    if (sim.finished || sim.stats.saved >= level.driftlings - 2) again();
  }
  // A slow sway to and fro (the mouse nudges it a little more), the home staying on the left and
  // the portal right of it.
  if (!still()) drift += dt;
  yaw = Math.sin(drift * 0.07) * (ANGLE.sway - NUDGE) + frame.yaw;
  rig.yaw = yaw + mouse.x * NUDGE * 2;
  rig.goal.copy(frame.focus(rig.yaw));
  rig.pitchBias = frame.pitchBias() - mouse.y * 0.03;
  // The tilt-shift's sharp band: over the home, the portal and the fire.
  const sharp = frame.extent();
  world.look.focusY.value = (sharp.top + sharp.bottom) / 2 / innerHeight;
  world.look.tiltBand.value = Math.max(0.13, (sharp.bottom - sharp.top) / 2 / innerHeight + 0.02);
  driftlings.update(view, Math.min(1, acc / DT), t, dt, 1);
  world.update(t, dt, driftlings.positions(), { x: 2, y: 2 } as never);
  entrance.update(t, dt, rig.camera.position);
  for (const h of homes) h.tree.update(dt, t);
  fire.update(t);
  friends.update(t, dt, still());
  const unwarm = warmSet.length ? warmUp(world.scene, warmSet.splice(0)) : null;
  world.render();
  unwarm?.();
  gate.end();
});
