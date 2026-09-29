import "./menu.css";
import { Vector3 } from "three/webgpu";
import { PathSim } from "@lr/pathsim";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { SimLemmings } from "./actors/simLemmings";
import { Campfire } from "./world/campfire";
import { PathView } from "./path/pathView";
import { levelNames, loadLevel } from "./path/levelWorld";
import { stageLevel } from "./path/stage";
import { ICONS, knots, lantern, lemmingFace, loadFonts, sprig, stitched } from "./ui/kit";
import { openSettings } from "./ui/settingsPanel";
import { bindSettings } from "./ui/applySettings";
import { settings } from "./ui/settings";
import { bestOf, lastPlayed } from "./ui/progress";
import { audio, initAudio } from "../audio";

/**
 * The main menu: the title island, alive — lemmings stroll from the portal over the brook to the
 * lantern-tree home, a campfire crackles in the glade, the camera drifts round at dusk — with
 * the felt banner and the hanging menu tags over it.
 */
const Q = 1024;
const DT = 1 / 60;
loadFonts();

// ─── The island ─────────────────────────────────────────────────────────────
const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer, webgpu } = await createRenderer(canvas);
const { gen, def } = loadLevel("title-island");
const level = gen.level;
const trails = gen.compiled.edges.filter((e) => e.kind === "walk").map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
const isl = gen.decor.island;
const overview = new Vector3(isl.cx, def.heightAt(isl.cx, isl.cz), isl.cz);
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview, grassDensity: Math.round(150 * settings().graphics.grass) }, def);
const gate = bindSettings({ renderer, sun: world.sun });
const { rig } = world;
const lemmings = await SimLemmings.create("/assets/lemming_v4.glb");
world.scene.add(lemmings.group);
const { entrance, homes } = await stageLevel(world.scene, level);
lemmings.exitHub = homes[0]?.tree.hub ?? null;
const fireAt = new Vector3(22, def.heightAt(22, 17), 17);
const fire = new Campfire(fireAt);
fire.group.scale.setScalar(1.5);
world.scene.add(fire.group);

// The view: the island sits to the right of the menu, the camera drifting slowly round it.
const mid = new Vector3(26.5, def.heightAt(26.5, 24) + 0.5, 24);
const focusFor = (yaw: number) => {
  // Slide the focus to the camera's left so the island sits right of the menu.
  const shift = innerWidth > 900 ? 4 : 0;
  return mid.clone().add(new Vector3(-Math.cos(yaw) * shift, 0, Math.sin(yaw) * shift));
};
rig.goal.copy(focusFor(0));
rig.target.copy(rig.goal);
rig.zoom = rig.zoomGoal = 0.26;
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
  lemmings.reset();
}

// ─── The menu ───────────────────────────────────────────────────────────────
const campaign = levelNames();
const firstUnstarred = campaign.find((n) => !(bestOf(n)?.stars)) ?? campaign[0]!;
const last = lastPlayed();
const playLevel = (name: string) => (location.href = `/play.html?level=${campaign.indexOf(name) + 1}`);

const ui = document.createElement("div");
ui.className = "mm lf";
const TAGS: { id: string; label: string; sub: string; icon: string; color: string; disabled?: boolean }[] = [
  { id: "play", label: "Play", sub: firstUnstarred === campaign[0] && !bestOf(campaign[0]!) ? "start the meadow" : "next level", icon: ICONS.play, color: "#f4ead6" },
  { id: "continue", label: "Continue", sub: last && campaign.includes(last) ? `back to ${gen.spec && last.replace(/-/g, " ")}` : "nothing yet", icon: ICONS.lemming, color: "#efc2a4", disabled: !last || !campaign.includes(last) },
  { id: "galaxy", label: "Galaxy", sub: "the worlds", icon: ICONS.planet, color: "#e3b3b9" },
  { id: "settings", label: "Settings", sub: "look, sound, controls", icon: ICONS.gear, color: "#c9b6dd" },
  { id: "credits", label: "Credits", sub: "who made this", icon: ICONS.book, color: "#b9cfe2" },
];
ui.innerHTML = `
  <div class="col">
    <div class="logo">
      <div class="branch lf-wood flat">${knots(2, 3)}${sprig(false)}${sprig(true, "#f5e3a8").replace('class="lf-sprig"', 'class="lf-sprig" style="right:-10px;left:auto"')}</div>
      <div class="ropes"><span class="lf-rope" style="left:22%"></span><span class="lf-rope" style="left:76%"></span></div>
      ${bannerSvg()}
      ${lantern({ right: "-34px", top: 18, drop: 60, delay: -1.5 })}
    </div>
    <nav class="menu" aria-label="Main menu">
      <span class="lf-rope" style="left:34px"></span><span class="lf-rope" style="right:34px"></span>
      ${TAGS.map((t) => `<button class="tag lf-felt" data-id="${t.id}" style="--c:${t.color};--stitch:rgba(140,100,60,0.4)" ${t.disabled ? "disabled" : ""}>${stitched(t.icon, "#6b4b2e", 2.2)}<span>${t.label}<small>${t.sub}</small></span></button>`).join("")}
    </nav>
  </div>
  <div class="foot">Driftlings · v2 preview</div>`;
document.body.appendChild(ui);
const tags = [...ui.querySelectorAll<HTMLButtonElement>(".tag")];
for (const t of tags) {
  t.onmouseenter = () => audio.sfx("uiHover");
  t.onclick = () => {
    audio.sfx("uiClick");
    const id = t.dataset.id;
    if (id === "play") playLevel(firstUnstarred);
    else if (id === "continue" && last) playLevel(last);
    else if (id === "galaxy") location.href = "/galaxy.html";
    else if (id === "settings") openSettings({ onClose: () => tags[3]!.focus() });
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
  audio.setWorld("meadow");
  gate.audio();
}), { once: true });

function credits() {
  const w = document.createElement("div");
  w.className = "card-wrap";
  w.innerHTML = `<div class="card lf-wood flat" role="dialog" aria-label="Credits"><div class="board lf-felt cream">
    <h2>Credits</h2>
    <p>A love letter to <b>Lemmings</b> (DMA Design, 1991), rebuilt as a cozy floating-island puzzle.</p>
    <p>Design & direction — unxsist<br>Code, models & music — made together with Claude</p>
    <p>Built with three.js (WebGPU), Blender and the Web Audio API.</p>
    <div class="actions"><button class="lf-felt lf-pill" style="--c:#a8b98a;color:#fff">lovely ${stitched(ICONS.check, "#fff", 2.4).replace("<svg ", '<svg width="22" height="22" ')}</button></div>
  </div></div>`;
  ui.appendChild(w);
  const close = () => {
    w.remove();
    tags[4]!.focus();
  };
  (w.querySelector("button") as HTMLButtonElement).onclick = close;
  w.onclick = (e) => e.target === w && close();
  (w.querySelector("button") as HTMLButtonElement).focus();
}

/** The felt banner: "Lemmings" in fluffy green felt letters, "Reignited" in rust, stitched. */
function bannerSvg() {
  const felt = (text: string, x: number, y: number, size: number, fill: string, edge: string, stitch: string) => `
    <text x="${x}" y="${y}" font-family="Fredoka, Nunito, sans-serif" font-weight="700" font-size="${size}" text-anchor="middle" fill="${fill}" stroke="${edge}" stroke-width="${size * 0.09}" stroke-linejoin="round" paint-order="stroke" filter="url(#fuzz)">${text}</text>
    <text x="${x}" y="${y}" font-family="Fredoka, Nunito, sans-serif" font-weight="700" font-size="${size}" text-anchor="middle" fill="none" stroke="${stitch}" stroke-width="1.6" stroke-dasharray="4 3" transform="translate(0 0)" style="transform-box:fill-box;transform-origin:center;scale:0.94">${text}</text>`;
  return `<svg class="banner" viewBox="0 0 520 200" role="img" aria-label="Driftlings">
    <defs>
      <filter id="fuzz" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter>
      <filter id="wool"><feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="3" result="n"/><feColorMatrix in="n" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.18 0" result="w"/><feComposite in="w" in2="SourceGraphic" operator="in" result="wf"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="wf"/></feMerge></filter>
    </defs>
    <path d="M14 6h492c4 0 7 3 7 7v150l-22-10-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-22 14-22-12-24 12V13c0-4 3-7 7-7z" fill="#f4ead6" filter="url(#wool)"/>
    <path d="M22 14h476v137l-14-6-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-22 13-22-11-16 8z" fill="none" stroke="rgba(150,110,70,0.5)" stroke-width="2" stroke-dasharray="6 4"/>
    ${felt("Lemmings", 262, 92, 86, "#88b851", "#5c8a33", "#d9edb4")}
    ${felt("Reignited", 262, 146, 50, "#dc7d42", "#a9552a", "#f8d2b0")}
    <g transform="translate(34 34)"><circle r="5" fill="#f2b8c6"/><circle r="5" cx="8" cy="3" fill="#f2b8c6"/><circle r="5" cx="3" cy="9" fill="#f2b8c6"/><circle r="3" cx="4" cy="4" fill="#f5d36b"/></g>
    <g transform="translate(470 120)"><circle r="4.5" fill="#bcd3f0"/><circle r="4.5" cx="7" cy="2" fill="#bcd3f0"/><circle r="4.5" cx="3" cy="8" fill="#bcd3f0"/><circle r="2.6" cx="3.5" cy="3.5" fill="#f5d36b"/></g>
    <g transform="translate(404 -8) rotate(8)"><g transform="scale(1.9)">${lemmingFace("home").replace(/<\/?svg[^>]*>/g, "")}</g></g>
  </svg>`;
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
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!gate.frame(now)) return;
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  const t = now / 1000;
  acc += dt;
  while (acc >= DT) {
    acc -= DT;
    lemmings.beforeStep(view.asSim2);
    sim.step();
    view.sync();
    if (sim.finished || sim.stats.saved >= level.lemmings - 2) again();
  }
  // A slow sway to and fro (the portal stays left, the home right).
  if (!still()) drift += dt;
  yaw = Math.sin(drift * 0.07) * 0.28 + 0.05;
  rig.yaw = yaw + mouse.x * 0.08;
  rig.goal.copy(focusFor(rig.yaw));
  rig.pitchBias = 0.04 - mouse.y * 0.03;
  lemmings.update(view.asSim2, Math.min(1, acc / DT), t, dt, 1);
  world.update(t, dt, lemmings.positions(), { x: 2, y: 2 } as never);
  entrance.update(t, dt, rig.camera.position);
  for (const h of homes) h.tree.update(dt, t);
  fire.update(t);
  world.render();
});
