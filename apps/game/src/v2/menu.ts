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
import { ICONS, loadFonts, plain, spLantern, spRope } from "./ui/kit";
import { MENU_ART } from "./ui/icons";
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
const mid = new Vector3(24, def.heightAt(24, 25) + 0.5, 25);
const focusFor = (yaw: number) => {
  // Slide the focus to the camera's left so the island sits right of the menu.
  // Slide the focus to the camera's right so the island sits left of the banner and menu.
  const shift = innerWidth > 900 ? -8 : 0;
  return mid.clone().add(new Vector3(-Math.cos(yaw) * shift, 0, Math.sin(yaw) * shift));
};
rig.goal.copy(focusFor(0));
rig.target.copy(rig.goal);
rig.zoom = rig.zoomGoal = 0.36;
rig.pitchBias = 0.04;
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

/** The Community tag's picture: two felt islands, each with a little flag. */
const COMMUNITY_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><g filter="url(#lf-felt)" stroke="#4a3526" stroke-width="1.8" stroke-linejoin="round"><path d="M6 34h24l-5 9-7 6-6-6z" fill="#c08448"/><path d="M5 34c0-5 5-8 12-8s13 3 13 8z" fill="#8cc860"/><path d="M34 26h24l-5 9-7 6-6-6z" fill="#c08448"/><path d="M33 26c0-5 5-8 12-8s13 3 13 8z" fill="#a57cf2"/><path d="M18 26V12M46 18V6" fill="none"/><path d="M18 12l8 3-8 3z" fill="#f27c8c"/><path d="M46 6l8 3-8 3z" fill="#ffc93c"/></g></svg>`;

const ui = document.createElement("div");
ui.className = "mm lf";
const TAGS: { id: string; label: string; icon: string; color: string; disabled?: boolean }[] = [
  { id: "play", label: "Play", icon: MENU_ART.play!, color: "cream" },
  { id: "continue", label: "Continue", icon: `<img src="/ui/lemming_head.png" alt="">`, color: "peach", disabled: !last || !campaign.includes(last) },
  { id: "galaxy", label: "Galaxy", icon: MENU_ART.galaxy!, color: "pink" },
  { id: "community", label: "Community", icon: COMMUNITY_ART, color: "sky" },
  { id: "settings", label: "Settings", icon: MENU_ART.settings!, color: "cream" },
  { id: "credits", label: "Credits", icon: MENU_ART.credits!, color: "slate" },
];
ui.innerHTML = `
  <div class="fg">
    ${spLantern({ left: "3vw", top: -20, drop: 70, size: 70, cls: "bokeh" })}
    ${spLantern({ left: "17vw", top: -20, drop: 20, size: 44, delay: -1.8, cls: "bokeh far" })}
    <img class="bokeh-fl l" src="/ui/flowers.png" alt=""><img class="bokeh-fl r" src="/ui/flowers.png" alt="">
  </div>
  <div class="col">
    <div class="hang">
      <img class="logo" src="/ui/logo_driftlings.webp" alt="Driftlings: Dimensions">
    </div>
    <nav class="menu" aria-label="Main menu">
      <span class="sp-rope" style="left:18px;top:-18px;bottom:40px"></span><span class="sp-rope" style="right:18px;top:-18px;bottom:40px"></span>
      ${TAGS.map((t) => `<button class="tag sp-pill ${t.color}${t.id === "play" ? " glow" : ""}" data-id="${t.id}" ${t.disabled ? "disabled" : ""}><span class="ic">${t.icon}</span><span class="lb">${t.label}</span></button>`).join("")}
    </nav>
  </div>
  <div class="foot">Driftlings: Dimensions · preview${last && campaign.includes(last) ? ` · last played: ${last.replace(/-/g, " ")}` : ""}</div>`;
document.body.appendChild(ui);
const tags = [...ui.querySelectorAll<HTMLButtonElement>(".tag")];
const tagFor = (id: string) => tags.find((t) => t.dataset.id === id);
for (const t of tags) {
  t.onmouseenter = () => audio.sfx("uiHover");
  t.onclick = () => {
    audio.sfx("uiClick");
    const id = t.dataset.id;
    if (id === "play") playLevel(firstUnstarred);
    else if (id === "continue" && last) playLevel(last);
    else if (id === "galaxy") location.href = "/galaxy.html";
    else if (id === "community") location.href = "/community.html";
    else if (id === "settings") openSettings({ onClose: () => tagFor("settings")?.focus() });
    else if (id === "credits") credits();
  };
}
tags[0]!.focus();
// Arrow keys walk the tags.
addEventListener("keydown", (e: KeyboardEvent) => {
  const k = tags.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const d = e.key === "ArrowDown" ? 1 : -1;
    let n = k < 0 ? 0 : k;
    do n = (n + d + tags.length) % tags.length;
    while (tags[n]!.disabled);
    tags[n]!.focus();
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
    <p><b>Driftlings: Dimensions</b> — a love letter to <i>Driftlings</i> (DMA Design, 1991), rebuilt as a cozy floating-island puzzle across the dimensions.</p>
    <p>Design & direction — unxsist<br>Code, models & music — made together with Claude</p>
    <p>Built with three.js (WebGPU), Blender and the Web Audio API.</p>
    <div class="actions"><button class="sp-pill moss">${plain(ICONS.check, "#fff", 2.6).replace("<svg ", '<svg width="22" height="22" ')} lovely</button></div>
  </div></div>`;
  ui.appendChild(w);
  const close = () => {
    w.remove();
    tagFor("credits")?.focus();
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
