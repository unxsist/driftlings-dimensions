import "./menu.css";
import { Box3, MathUtils, Vector3 } from "three/webgpu";
import { PathSim } from "@driftlings/pathsim";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { SimDriftlings } from "./actors/simDriftlings";
import { Campfire } from "./world/campfire";
import { CampfireFriends } from "./actors/campfireFriends";
import { DriftlingParade } from "./actors/driftlings";
import { PathView } from "./path/pathView";
import { levelNames, loadLevel } from "./path/levelWorld";
import { stageLevel } from "./path/stage";
import { headImg, kitIcon, loadFonts, type FeltColor, type KitIcon } from "./ui/kit";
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
import { initNet } from "./net";

// A sign-in link may come back here (#auth=…): finish it, and send any queued runs.
void initNet();

/**
 * The main menu: the title island, alive — driftlings stroll from the portal over the brook to the
 * lantern-tree home, friends sit round a crackling campfire, the camera drifts round at dusk — with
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
load.begin("level", "Growing the island");
const { gen, def } = loadLevel("title-island");
load.end("level");
const { renderer, webgpu } = await rendererP;
const level = gen.level;
const trails = gen.compiled.edges.filter((e) => e.kind === "walk").map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
const isl = gen.decor.island;
const overview = new Vector3(isl.cx, def.heightAt(isl.cx, isl.cz), isl.cz);
const driftlingsP = SimDriftlings.create("/assets/driftling.glb");
load.begin("world", "Planting the island");
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview }, def);
load.end("world");
load.begin("actors", "Waking the Driftlings");
const gate = bindSettings({ renderer, sun: world.sun, post: world.pipeline, world });
const { rig } = world;
const driftlings = await driftlingsP;
world.scene.add(driftlings.group);
const { entrance, homes } = await stageLevel(world.scene, level);
driftlings.exitHub = homes[0]?.tree.hub ?? null;
/** How the island is framed in the room the menu leaves free (see fitMenu and frameView). */
interface Framing {
  /** The ground spot the view is built round. */
  heart: [number, number];
  /** How far round it (world units, each side) the free room must show. */
  reach: number;
}
/**
 * The view: from the south-west, square on to the portal, the camera swaying a little to and fro.
 * Side by side, the whole island floats in the room the menu leaves free, under the logo and left
 * of the signpost: the lantern-tree home on the left, the portal in the middle, the friends round
 * the fire in front, with the sky and its far islands above. Stacked on an upright screen there's
 * no such room: the portal and the fire stand behind the signpost, the meadow round it.
 */
const VIEW = {
  yaw: -0.6, sway: 0.1, pitch: -0.08,
  wide: { heart: [24, 26], reach: 16 } as Framing,
  stacked: { heart: [27, 25], reach: 10 } as Framing,
};
const fireAt = new Vector3(22.5, def.heightAt(22.5, 31), 31);
const fire = new Campfire(fireAt);
fire.group.scale.setScalar(1.5);
world.scene.add(fire.group);
// Friends round the fire, the camera's side left open so the flames show.
const friends = new CampfireFriends(await DriftlingParade.load("/assets/driftling.glb"), fireAt, def.heightAt, { count: 4, radius: 1.7, open: VIEW.yaw });
world.scene.add(friends.group);

/**
 * The free room: the framing for this layout, its centre across the screen (-1 … 1), its share
 * of the width, and (side by side) the band under the logo, in px: the island stays between them.
 */
const room = { at: VIEW.wide, mid: 0, share: 1, top: 0, bottom: 0 };
/** Where the heart sits up the screen (-1 … 1): set by frameView. */
let rise = 0;
/** How wide the view is at the focus (world units, each side) at a zoom, on this screen (the rig's own curves). */
function halfWidthAt(zoom: number) {
  const dist = MathUtils.lerp(78, 4.2, Math.pow(zoom, 0.7));
  const fov = MathUtils.degToRad(MathUtils.lerp(30, 42, zoom));
  return dist * Math.tan(fov / 2) * (innerWidth / innerHeight);
}
/** The zoom that shows `half` world units each side of the focus. */
function zoomFor(half: number) {
  let lo = 0.02, hi = 0.6;
  for (let i = 0; i < 24; i++) {
    const z = (lo + hi) / 2;
    if (halfWidthAt(z) > half) lo = z;
    else hi = z;
  }
  return lo;
}
const heart = new Vector3();
/** Where the camera aims at a yaw: off the heart, across and up, so the heart sits in the free room. */
function focusFor(yaw: number) {
  const [x, z] = room.at.heart;
  const w = halfWidthAt(rig.zoomGoal), across = -room.mid * w, up = -rise * w * (innerHeight / innerWidth);
  return heart.set(x + Math.cos(yaw) * across, def.heightAt(x, z) + 1.5 + up, z - Math.sin(yaw) * across);
}
const seen = new Vector3();
const portalAt = entrance.group.position.clone().setY(entrance.group.position.y + 1.5);
/** The island's tallest thing (the top of the home tree's crown) and its front (the friends round the fire). */
const homeBox = homes[0] ? new Box3().setFromObject(homes[0].tree.group) : new Box3().setFromCenterAndSize(portalAt, new Vector3(1, 4, 1));
const crownAt = homeBox.getCenter(new Vector3()).setY(homeBox.max.y);
const frontAt = fireAt.clone().add(new Vector3(Math.sin(VIEW.yaw), 0.6, Math.cos(VIEW.yaw)).multiplyScalar(2));
/** How far down the screen a point is (0 top … 1 bottom). */
const screenY = (p: Vector3) => 0.5 - seen.copy(p).project(rig.camera).y / 2;
/**
 * Zoom so the heart's reach fills the free room, and (side by side) so the island, from the
 * crown of the home tree to the friends round the fire, fits the band under the logo, then set it
 * in the middle of that band. Measured with the camera set where it will look.
 */
function frameView() {
  let half = room.at.reach / room.share;
  rise = room.top ? 0 : -0.15;
  rig.yaw = VIEW.yaw;
  rig.pitchBias = VIEW.pitch;
  for (let i = 0; i < 6; i++) {
    rig.zoom = rig.zoomGoal = zoomFor(half);
    if (!room.top) return;
    rig.goal.copy(focusFor(VIEW.yaw));
    rig.update(10);
    rig.camera.updateMatrixWorld();
    const top = screenY(crownAt) * innerHeight, bottom = screenY(frontAt) * innerHeight;
    // Too tall for the band: step back. Either way, to the band's middle.
    half *= Math.max(1, (bottom - top) / (room.bottom - room.top));
    rise -= ((room.top + room.bottom) / 2 - (top + bottom) / 2) / innerHeight * 2;
  }
}
let yaw = VIEW.yaw;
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
  label: string;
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
  { id: "play", label: "Play", icon: "play", color: "moss", go: () => playLevel(firstUnstarred) },
  // Before the first level there's nothing to go back to (and Play starts it), so no plank yet.
  { id: "continue", label: "Continue", icon: "head", color: "sky", hidden: !last || !campaign.includes(last), go: () => last && playLevel(last) },
  { id: "galaxy", label: "Galaxy", icon: "planet", color: "lilac", go: () => (location.href = "/galaxy.html") },
  { id: "create", label: "Create", icon: "hammer", color: "butter", go: () => (location.href = "/create.html") },
  { id: "community", label: "Community", icon: "heads", color: "pink", go: () => (location.href = "/community.html") },
  { id: "settings", label: "Settings", icon: "gear", color: "teal", go: () => openSettings({ onClose: () => tagOf("settings")?.focus() }) },
  { id: "credits", label: "Credits", icon: "book", color: "coral", go: () => credits() },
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
    <span class="lash" aria-hidden="true"></span>${iconOf(it)}<span class="lb">${it.label}</span>${it.soon ? '<span class="soon-tag sp-tag">soon</span>' : ""}</button>`;
ui.innerHTML = `
  <h1 class="title"><img class="logo" src="/ui/logo_driftlings.webp" alt="Driftlings: Dimensions"></h1>
  <div class="way">
    <div class="post" aria-hidden="true"></div>
    <i class="sp-plush sitter" aria-hidden="true"></i>
    <span class="flies" aria-hidden="true">${"<i></i>".repeat(7)}</span>
    <nav class="menu" aria-label="Main menu"></nav>
  </div>
  <div class="foot">Driftlings: Dimensions · preview${last && campaign.includes(last) ? ` · last played: ${last.replace(/-/g, " ")}` : ""}</div>`;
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
plantTags();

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
  const k = settings().access.uiScale || 1;
  const t = title.getBoundingClientRect();
  const tall = innerHeight - 16 - (stacked.matches ? t.bottom + 12 : 0);
  const wide = stacked.matches ? innerWidth - 24 : innerWidth - t.right - 16 - Math.min(64, Math.max(8, innerWidth * 0.03));
  const fitOf = () => Math.min(1, tall / (way.offsetHeight * k), wide / (way.offsetWidth * k));
  way.classList.remove("fork");
  const straight = fitOf();
  way.classList.add("fork");
  const forked = fitOf();
  const fork = straight < 0.62 && forked > straight;
  way.classList.toggle("fork", fork);
  way.style.setProperty("--fit", String(fork ? forked : straight));
  // The free room for the island: between the logo and the signpost, or round a centred signpost.
  const post = way.getBoundingClientRect();
  if (stacked.matches) Object.assign(room, { at: VIEW.stacked, mid: 0, share: 1, top: 0, bottom: 0 });
  else Object.assign(room, { at: VIEW.wide, mid: (t.right + post.left) / innerWidth - 1, share: post.left / innerWidth, top: t.bottom + 8, bottom: innerHeight * 0.95 });
  frameView();
}
fitMenu();
rig.goal.copy(focusFor(yaw));
rig.target.copy(rig.goal);
rig.pitchBias = VIEW.pitch;
addEventListener("resize", fitMenu);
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
  w.innerHTML = `<div class="card" role="dialog" aria-label="Credits"><div class="board sp-panel">
    <h2>Credits</h2>
    <p><b>Driftlings: Dimensions</b> — a love letter to the classic 1991 puzzle game by DMA Design, rebuilt as a cozy floating-island puzzle across the dimensions.</p>
    <p>Design & direction — unxsist<br>Code, models & music — made together with Claude</p>
    <p>Built with three.js (WebGPU), Blender and the Web Audio API.</p>
    <div class="actions"><button class="sp-pill moss">${kitIcon("check", "bi")} Lovely</button></div>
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
  world, rig, view: VIEW, entrance, homes, fireAt, fitMenu,
  get sim() { return sim; },
  get drift() { return drift; },
  set drift(v: number) { drift = v; },
};
// Every Driftling the island sends out, made now, and drawn once in the first frame.
driftlings.prepare(level.driftlings);
const warmSet = [world.scene, ...driftlings.specimens()];
load.end("actors");
stopModels();
// The first frame compiles every shader (a second or so); the loading screen stays up over it.
load.begin("shaders", "Lighting the lanterns");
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
  // A slow sway to and fro, the home staying on the left and the portal right of it.
  if (!still()) drift += dt;
  yaw = Math.sin(drift * 0.07) * VIEW.sway + VIEW.yaw;
  rig.yaw = yaw + mouse.x * 0.06;
  rig.goal.copy(focusFor(rig.yaw));
  rig.pitchBias = VIEW.pitch - mouse.y * 0.03;
  // The tilt-shift's sharp band: from the portal down to the friends round the fire.
  const portalY = screenY(portalAt), fireY = screenY(fireAt);
  world.look.focusY.value = (portalY + fireY) / 2;
  world.look.tiltBand.value = Math.max(0.13, Math.abs(fireY - portalY) / 2 + 0.03);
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
