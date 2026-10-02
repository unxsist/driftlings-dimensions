import "./menu.css";
import { Vector3 } from "three/webgpu";
import { PathSim } from "@driftlings/pathsim";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { SimDriftlings } from "./actors/simDriftlings";
import { Campfire } from "./world/campfire";
import { PathView } from "./path/pathView";
import { levelNames, loadLevel } from "./path/levelWorld";
import { stageLevel } from "./path/stage";
import { headImg, hungLantern, kitIcon, loadFonts, rig as rigUi, type FeltColor, type KitIcon } from "./ui/kit";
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
 * lantern-tree home, a campfire crackles in the glade, the camera drifts round at dusk — with
 * the felt banner and the hanging menu tags over it.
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
const fireAt = new Vector3(24, def.heightAt(24, 33), 33);
const fire = new Campfire(fireAt);
fire.group.scale.setScalar(1.5);
world.scene.add(fire.group);

// The view: the island sits to the right of the menu, the camera drifting slowly round it.
// Close on the lantern tree and the portal, low, like the menu mockup's treehouse scene.
const mid = new Vector3(18, def.heightAt(18, 23) + 1.5, 23);
const focusFor = (yaw: number) => {
  // Slide the focus to the camera's left so the island sits right of the menu.
  // Slide the focus to the camera's right so the island sits left of the banner and menu.
  const shift = innerWidth > 900 ? -8 : 0;
  return mid.clone().add(new Vector3(-Math.cos(yaw) * shift, 0, Math.sin(yaw) * shift));
};
rig.goal.copy(focusFor(0));
rig.target.copy(rig.goal);
rig.zoom = rig.zoomGoal = 0.5;
rig.pitchBias = -0.06;
let yaw = 0;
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

/** One felt tag on the menu's rope chain. */
export interface MenuItem {
  id: string;
  label: string;
  /** The picture at the tag's left: a rendered icon, or a Driftling head. */
  icon: KitIcon | "head" | "heads";
  color: FeltColor;
  /** Not ready yet: the tag shows, greyed, with a "soon" note, and does nothing. */
  soon?: boolean;
  disabled?: boolean;
  go?(): void;
}
/**
 * The menu's tags, top to bottom. "Create" (the island editor) and "Community" (the sharing hub)
 * are hooks for the tracks building them: they show as "soon" until `setMenuItem("create",
 * { soon: false, go: () => (location.href = "/create.html") })` is called (here, or from any
 * module this page imports), which enables them live.
 */
export const MENU_ITEMS: MenuItem[] = [
  { id: "play", label: "Play", icon: "play", color: "cream", go: () => playLevel(firstUnstarred) },
  { id: "continue", label: "Continue", icon: "head", color: "cream", disabled: !last || !campaign.includes(last), go: () => last && playLevel(last) },
  { id: "galaxy", label: "Galaxy", icon: "planet", color: "pink", go: () => (location.href = "/galaxy.html") },
  { id: "create", label: "Create", icon: "hammer", color: "cream", go: () => (location.href = "/create.html") },
  { id: "community", label: "Community", icon: "heads", color: "cream", go: () => (location.href = "/community.html") },
  { id: "settings", label: "Settings", icon: "gear", color: "cream", go: () => openSettings({ onClose: () => tagOf("settings")?.focus() }) },
  { id: "credits", label: "Credits", icon: "book", color: "lilac", go: () => credits() },
];

const ui = document.createElement("div");
ui.className = "mm lf";
const iconOf = (it: MenuItem) =>
  it.icon === "head" ? headImg("home", "ic") : it.icon === "heads" ? `<span class="ic heads">${headImg("home")}${headImg("home")}${headImg("home")}</span>` : kitIcon(it.icon, "ic");
const tagHtml = (it: MenuItem, i: number) =>
  `<button class="tag sp-pill ${it.soon ? "stone" : it.color}${it.id === "play" ? " glow" : ""}${it.soon ? " soon" : ""}" data-id="${it.id}" ${it.disabled || it.soon ? "disabled" : ""}
    data-hang="${i === 0 ? "banner" : `mt${i - 1}`}" data-anchor="mt${i}" data-tie="0.86" data-tie-as="eye" data-eyes="13%,87%" data-eye-y="9" data-sway="0">
    ${iconOf(it)}<span class="lb">${it.label}</span>${it.soon ? '<span class="soon-tag sp-tag">soon</span>' : ""}</button>`;
ui.innerHTML = `
  <div class="fg">
    <div class="fbranch sp-branch" data-anchor="fgbranch" data-knots="0"></div>
    ${hungLantern({ anchor: "fgbranch", left: "2vw", drop: 96, size: 64, cls: "bokeh", sway: 1.2 })}
    ${hungLantern({ anchor: "fgbranch", left: "8vw", drop: 30, size: 74, cls: "bokeh" })}
    ${hungLantern({ anchor: "fgbranch", left: "14vw", drop: 70, size: 52, cls: "bokeh far", sway: 1.4 })}
    ${hungLantern({ anchor: "fgbranch", left: "21vw", drop: 4, size: 46, cls: "bokeh far", sway: 1.6 })}
    ${hungLantern({ anchor: "fgbranch", left: "29vw", drop: 34, size: 38, cls: "bokeh far", sway: 1.9 })}
    <i class="sp-bloom bokeh-fl l"></i><i class="sp-bloom bokeh-fl r"></i>
  </div>
  <div class="col">
    <div class="branch sp-branch" data-anchor="branch" data-tie="0.42"></div>
    <i class="sp-plush sitter" aria-hidden="true"></i>
    ${hungLantern({ anchor: "branch", right: "-6px", drop: 70, size: 50, sway: 1.8 })}
    <div class="banner sp-banner" data-hang="branch" data-anchor="banner" data-tie="0.905" data-tie-as="eye" data-eyes="8.4%,91.6%" data-eye-y="10%" data-eyelets="0" data-sway="0">
      <img class="logo" src="/ui/logo_driftlings.webp" alt="Driftlings: Dimensions">
      <i class="sp-bloom bl"></i><i class="sp-sprig br"></i>
    </div>
    <nav class="menu" aria-label="Main menu">${MENU_ITEMS.map(tagHtml).join("")}</nav>
  </div>
  <div class="foot">Driftlings: Dimensions · preview${last && campaign.includes(last) ? ` · last played: ${last.replace(/-/g, " ")}` : ""}</div>`;
document.body.appendChild(ui);
rigUi(ui);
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
tags().forEach(wireTag);

/** Enable, re-label or re-target a menu tag (the hook for Create and Community). */
export function setMenuItem(id: string, change: Partial<Omit<MenuItem, "id">>) {
  const i = MENU_ITEMS.findIndex((m) => m.id === id);
  if (i < 0) return;
  MENU_ITEMS[i] = { ...MENU_ITEMS[i]!, ...change };
  const old = tagOf(id);
  if (!old) return;
  const tpl = document.createElement("template");
  tpl.innerHTML = tagHtml(MENU_ITEMS[i]!, i).trim();
  const fresh = tpl.content.firstElementChild as HTMLButtonElement;
  old.replaceWith(fresh);
  wireTag(fresh);
}

/** The menu column shrinks to fit short screens (resize only). */
function fitMenu() {
  const col = ui.querySelector<HTMLElement>(".col")!;
  // offsetHeight is in the column's own (unzoomed) px; the UI scale multiplies on top.
  const k = settings().access.uiScale || 1;
  col.style.setProperty("--fit", String(Math.min(1, (innerHeight - 14) / (col.offsetHeight * k), (innerWidth - 24) / (col.offsetWidth * k))));
}
fitMenu();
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
  w.innerHTML = `<div class="cbranch sp-branch" data-anchor="cbranch"></div>
    <div class="card" role="dialog" aria-label="Credits" data-hang="cbranch" data-eyes="22%,78%" data-eye-y="18" data-sway="0.3"><div class="board sp-panel">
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
(window as unknown as Record<string, unknown>).__menu = { world, rig, get sim() { return sim; } };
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
  // A slow sway to and fro (the portal stays left, the home right).
  if (!still()) drift += dt;
  // A slow sway, the home staying on the left and the portal in the middle.
  yaw = Math.sin(drift * 0.07) * 0.2 + 0.12;
  rig.yaw = yaw + mouse.x * 0.08;
  rig.goal.copy(focusFor(rig.yaw));
  rig.pitchBias = 0.04 - mouse.y * 0.03;
  driftlings.update(view, Math.min(1, acc / DT), t, dt, 1);
  world.update(t, dt, driftlings.positions(), { x: 2, y: 2 } as never);
  entrance.update(t, dt, rig.camera.position);
  for (const h of homes) h.tree.update(dt, t);
  fire.update(t);
  const unwarm = warmSet.length ? warmUp(world.scene, warmSet.splice(0)) : null;
  world.render();
  unwarm?.();
  gate.end();
});
