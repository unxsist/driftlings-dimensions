import "./galaxy.css";
import {
  AdditiveBlending, BackSide, BufferGeometry, CatmullRomCurve3, DirectionalLight, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, MathUtils, Mesh,
  MeshBasicNodeMaterial, MeshStandardNodeMaterial, PerspectiveCamera, PlaneGeometry, Points, PointsNodeMaterial, Raycaster, Scene, SphereGeometry, Sprite, SpriteNodeMaterial, TorusGeometry, TubeGeometry, Vector2, Vector3, type Object3D,
} from "three/webgpu";
import { atan, attribute, color, float, length, mix, mx_fractal_noise_float, normalize, positionLocal, positionWorld, sin, smoothstep, time, uv, vec2, vec3 } from "three/tsl";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createRenderer } from "../gfx/renderer";
import { buildPipeline, look } from "../gfx/pipeline";
import { bindSettings } from "../ui/applySettings";
import { disc, loadFonts, spFlowers, spLantern, spRope } from "../ui/kit";
import { BUTTON_ART, MENU_ART } from "../ui/icons";
import { openSettings } from "../ui/settingsPanel";
import { settings } from "../ui/settings";
import { bestOf, unlocked } from "../ui/progress";
import { levelNames, levelText } from "../path/levelWorld";
import { loadKit, partNow } from "../world/kits";
import { parseSpec } from "@lr/levels3";
import { audio, initAudio } from "../../audio";

/**
 * The galaxy: four worlds as clusters of floating islands above a pastel cloud sea, each
 * level a lantern shrine joined to the next by a glowing golden thread — and far off, a dark
 * castle turning in a violet vortex. Drag to look round, scroll to zoom, click a world to fly
 * there, click a lit shrine to play.
 */
loadFonts();
const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer } = await createRenderer(canvas);
const gate = bindSettings({ renderer });
const scene = new Scene();
const camera = new PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 3000);

// ─── Sky, light, cloud sea ──────────────────────────────────────────────────
{
  const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  const d = normalize(positionLocal);
  m.colorNode = mix(mix(color("#f6c9b4"), color("#b79ad6"), smoothstep(-0.05, 0.25, d.y)), color("#2b2a66"), smoothstep(0.2, 0.8, d.y));
  const sky = new Mesh(new SphereGeometry(1500, 48, 24), m);
  sky.renderOrder = -10;
  scene.add(sky);
  // Stars in the upper sky.
  const n = 900, pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
    const y = 0.15 + Math.abs(u) * 0.85, r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * 1200, y * 1200, Math.sin(a) * r * 1200);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  const sm = new PointsNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, sizeAttenuation: false });
  sm.colorNode = color("#fff4dc").mul(sin(time.mul(2).add(positionWorld.x)).mul(0.3).add(0.7));
  sm.size = 2.2;
  scene.add(new Points(g, sm));
}
scene.add(new HemisphereLight("#ffe6d0", "#6b5a8f", 1.1));
const sun = new DirectionalLight("#ffd2a0", 2.6);
sun.position.set(-40, 60, 30);
scene.add(sun);
{
  // The cloud sea: soft billows in peach, pink and lavender, drifting.
  const m = new MeshBasicNodeMaterial({ fog: false });
  const p = positionWorld.xz.mul(0.012).add(vec2(time.mul(0.006), time.mul(0.003)));
  const n1 = mx_fractal_noise_float(vec3(p.x, p.y, time.mul(0.01)), 4, 2, 0.5);
  const n2 = mx_fractal_noise_float(vec3(p.x.mul(2.5), p.y.mul(2.5), 3), 3, 2, 0.5);
  const dist = length(positionWorld.xz).div(700);
  const base = mix(mix(color("#f3c2c9"), color("#f7dcc6"), smoothstep(-0.3, 0.4, n1)), color("#c8b3e3"), smoothstep(0.1, 0.9, n2.add(dist)));
  m.colorNode = base.mul(float(0.9).add(smoothstep(0.0, 0.5, n1).mul(0.18)));
  const sea = new Mesh(new PlaneGeometry(3000, 3000, 1, 1), m);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -14;
  scene.add(sea);
}

// ─── The kit (Blender: tools/blender/props_galaxy.py) ───────────────────────
const kit = await new GLTFLoader().loadAsync("/assets/galaxy.glb");
const part = (name: string) => {
  const o = kit.scene.getObjectByName(name);
  if (!o) throw new Error(`galaxy.glb has no ${name}`);
  return o;
};

interface Palette { top: string; rock: string; accent: string; glow: string }
const PALETTE: Record<string, Palette> = {
  meadow: { top: "#8fbf5a", rock: "#c9a57e", accent: "#f3c35a", glow: "#ffd27a" },
  crystal: { top: "#5d6fae", rock: "#3d3f79", accent: "#3fc7c9", glow: "#d8559e" },
  cloud: { top: "#f1efe8", rock: "#d9bf86", accent: "#a88fe0", glow: "#f6bd96" },
  mushroom: { top: "#3f6b62", rock: "#2a2f5c", accent: "#d44fc6", glow: "#34e0cf" },
};
function isleMaterial(p: Palette) {
  const m = new MeshStandardNodeMaterial({ roughness: 0.95 });
  const c = attribute("color", "vec4");
  const strata = sin(positionLocal.y.mul(5)).mul(0.06).add(1);
  m.colorNode = mix(color(p.rock).mul(strata), color(p.top), c.w).mul(c.xyz.mul(0.6).add(0.4));
  return m;
}
const flat = (hex: string, emissive?: string, k = 1) => {
  const m = new MeshStandardNodeMaterial({ roughness: 0.8 });
  m.colorNode = color(hex);
  if (emissive) m.emissiveNode = color(emissive).mul(k);
  return m;
};
type Mat = MeshStandardNodeMaterial | MeshBasicNodeMaterial;
/** A copy of a kit part with our own material (parts with two materials — a roof, a crown —
 * arrive as a group of meshes: `byName` picks each one's material by its Blender name). */
function place(src: Object3D, mat: Mat, at: Vector3, s = 1, yaw = 0, byName: Record<string, Mat> = {}): Object3D {
  const o = src.clone();
  o.traverse((c) => {
    const m = c as Mesh;
    if (m.isMesh) m.material = byName[(m.material as { name: string }).name] ?? mat;
  });
  o.position.copy(at);
  o.scale.setScalar(s);
  o.rotation.set(0, yaw, 0);
  return o;
}

// ─── Worlds ─────────────────────────────────────────────────────────────────
type Shrine = { world: string; slot: number; level: string | null; pos: Vector3; light: Mesh; hit: Mesh; lit: boolean };
interface World { id: string; name: string; centre: Vector3; group: Group; shrines: Shrine[]; open: boolean }
const worlds: World[] = [];
const shrines: Shrine[] = [];
const campaign = levelNames();
/** The campaign's levels grouped by world, in order (a world's first level is always open). */
const byWorld = new Map<string, string[]>();
for (const n of campaign) {
  const wid = parseSpec(levelText(n)).world;
  byWorld.set(wid, [...(byWorld.get(wid) ?? []), n]);
}
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Which kit parts dress each world's islands, and how big (the galaxy is small-scale). */
const DRESS: Record<string, { names: string[]; scale: number }> = {
  meadow: { names: ["windmill_body", "boulder_b", "beehive_skep", "sheep", "lantern_post"], scale: 0.75 },
  crystal: { names: ["crystal_giant", "crystal_cluster_b", "crystal_cluster_a", "stalagmite_b", "geode"], scale: 0.8 },
  cloud: { names: ["arch", "pillar", "sail", "pillar_broken_a", "banner"], scale: 0.62 },
  mushroom: { names: ["giant_mushroom_a", "mushroom_house", "giant_mushroom_b", "shelf_fungi", "lantern_string"], scale: 0.6 },
};
const worldKits = new Map<string, Map<string, Object3D>>();
for (const id of ["meadow", "crystal", "cloud", "mushroom"] as const) worldKits.set(id, await loadKit(id));

function buildWorld(id: string, name: string, centre: Vector3, seed: number): World {
  const p = PALETTE[id]!, r = rng(seed);
  const group = new Group();
  group.position.copy(centre);
  scene.add(group);
  const iMat = isleMaterial(p);
  const rootMat = flat("#6b4a2e");
  // A big home island and seven smaller ones round it, at different heights: eight levels.
  const spots: Vector3[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + r() * 0.4;
    const d = k === 0 ? 0 : 10.5 + r() * 5;
    spots.push(new Vector3(Math.cos(a) * d, (r() - 0.5) * 4 + (k === 0 ? 0 : 1), Math.sin(a) * d * 0.8));
  }
  const own = byWorld.get(id) ?? [];
  const w: World = { id, name, centre, group, shrines: [], open: own.length > 0 };
  spots.forEach((s, k) => {
    const v = k % 3;
    const size = k === 0 ? 1.7 : 0.75 + r() * 0.3;
    group.add(place(part(`isle_${v}`), iMat, s, size, r() * 6));
    group.add(place(part(`roots_${v}`), rootMat, s, size, 0));
    // Dressing per world: the worlds' own Blender kits (the simple galaxy props if a kit isn't there).
    const top = s.clone().setY(s.y + 0.2 * size);
    const kitParts = DRESS[id]!;
    for (let j = 0; j < (k === 0 ? 5 : 2); j++) {
      const a = r() * Math.PI * 2, d = (0.8 + r() * 1.6) * size;
      const at = top.clone().add(new Vector3(Math.cos(a) * d, 0, Math.sin(a) * d));
      const kitName = kitParts.names[(k + j) % kitParts.names.length]!;
      const fromKit = partNow(worldKits.get(id), kitName);
      if (fromKit) {
        fromKit.position.copy(at);
        fromKit.rotation.y = r() * 6;
        fromKit.scale.setScalar(kitParts.scale * (0.8 + r() * 0.4));
        group.add(fromKit);
        continue;
      }
      if (id === "meadow") group.add(place(part("puff_tree"), flat("#8fbf5a"), at, 0.8 + r() * 0.5, r() * 6, { bark: flat("#7a5436") }));
      if (id === "crystal") group.add(place(part("crystal"), flat(j % 2 ? p.accent : p.glow, j % 2 ? p.accent : p.glow, 0.9), at, 0.6 + r() * 0.6, r() * 6));
      if (id === "mushroom") {
        const cap = j % 2 ? p.accent : p.glow;
        const stem = place(part("mush_stem"), flat("#e9dccb", "#8fd6ff", 0.08), at, 0.6 + r() * 0.7, 0) as Mesh;
        stem.add(place(part("mush_cap"), flat(cap, cap, 0.9), new Vector3(), 1));
        group.add(stem);
      }
      if (id === "cloud" && j === 0) group.add(place(part(k === 0 ? "temple" : "spire"), flat("#f3eee6"), at, k === 0 ? 1.3 : 0.5 + r() * 0.3, r() * 6));
    }
    if (k === 0 && id === "cloud") {
      // The star spire, crowned with a halo.
      const at = top.clone().add(new Vector3(0, 0, 0));
      group.add(place(part("spire"), flat("#f6f1e8", "#a88fe0", 0.15), at.clone().add(new Vector3(2.2, 0, 0)), 1.6));
    }
    // The level's shrine on the island's top.
    const sh = top.clone().add(new Vector3(k === 0 ? 1.4 : 0, 0, 0));
    const levelName = own[k] ?? null;
    const lit = !!levelName && unlocked(own, levelName);
    const shrineMesh = place(part("shrine"), flat(lit ? "#d8cdb9" : "#a39d92"), sh, 1.2, 0, { roof: flat(lit ? "#8a5a3c" : "#6d6470") });
    group.add(shrineMesh);
    const lm = new MeshBasicNodeMaterial();
    lm.colorNode = lit ? color(p.glow).mul(sin(time.mul(2).add(k)).mul(0.15).add(1.6)) : color("#5b5566");
    const light = place(part("shrine_light"), lm, sh, 1.2) as Mesh;
    group.add(light);
    if (lit) {
      // A warm glow round a lit lantern, and a golden ring round the one to play next.
      const gm = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
      const d = length(uv().sub(0.5)).mul(2);
      gm.colorNode = color(p.glow).mul(smoothstep(1, 0, d).pow(2.2)).mul(sin(time.mul(2).add(k)).mul(0.15).add(1.1));
      const glow = new Sprite(gm);
      glow.position.copy(sh).setY(sh.y + 1.65);
      glow.scale.setScalar(3.2);
      group.add(glow);
      const best = levelName ? bestOf(levelName) : null;
      if (!best?.stars) {
        const rm = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false });
        rm.colorNode = color("#ffd27a").mul(sin(time.mul(3)).mul(0.3).add(1.2));
        const ring = new Mesh(new TorusGeometry(1.5, 0.07, 6, 48), rm);
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(sh).setY(sh.y + 0.1);
        group.add(ring);
      }
    }
    const hit = new Mesh(new SphereGeometry(1.4, 8, 6), new MeshBasicNodeMaterial({ visible: false }));
    hit.position.copy(sh).setY(sh.y + 1);
    group.add(hit);
    const s2: Shrine = { world: id, slot: k, level: levelName, pos: sh.clone().add(centre).setY(sh.y + centre.y + 1.3), light, hit, lit };
    hit.userData.shrine = s2;
    w.shrines.push(s2);
    shrines.push(s2);
  });
  // Golden threads from each shrine to the next.
  for (let k = 0; k + 1 < w.shrines.length; k++) {
    const a = w.shrines[k]!.pos.clone().sub(centre), b = w.shrines[k + 1]!.pos.clone().sub(centre);
    const lit = w.shrines[k + 1]!.lit;
    group.add(thread(a.setY(a.y + 0.6), b.setY(b.y + 0.6), lit ? "#ffd27a" : "#b9b0d6", lit ? 1.3 : 0.55, 2.5, lit ? 0.11 : 0.07));
  }
  worlds.push(w);
  return w;
}

function thread(a: Vector3, b: Vector3, hex: string, strength: number, lift = 2.5, radius = 0.05) {
  const mid = a.clone().lerp(b, 0.5).add(new Vector3(0, lift + a.distanceTo(b) * 0.08, 0));
  const curve = new CatmullRomCurve3([a, mid, b]);
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  const flow = sin(uv().x.mul(a.distanceTo(b) * 2.2).sub(time.mul(3))).mul(0.5).add(0.5);
  m.colorNode = color(hex).mul(flow.mul(0.9).add(0.5)).mul(strength * 1.4);
  m.opacityNode = float(0.75 * strength);
  return new Mesh(new TubeGeometry(curve, 48, radius, 6, false), m);
}

const meadow = buildWorld("meadow", "The Meadow", new Vector3(-16, 0, 10), 7);
const crystal = buildWorld("crystal", "Crystal Caverns", new Vector3(-30, 6, -22), 11);
const cloud = buildWorld("cloud", "Cloud Sea Ruins", new Vector3(4, 14, -40), 17);
const mushroom = buildWorld("mushroom", "Mushroom Forest", new Vector3(28, 3, -8), 23);
// Threads between the worlds (dim until they open).
for (const [a, b] of [[meadow, crystal], [crystal, cloud], [cloud, mushroom]] as const) {
  scene.add(thread(a.shrines[7]!.pos, b.shrines[0]!.pos, "#c9b6ff", 0.35, 5, 0.04));
}

// The mystery: a dark castle on a crag, turning slowly inside a violet vortex, far away.
const mystery = new Group();
mystery.position.set(14, 4, -165);
scene.add(mystery);
{
  const cm = new MeshStandardNodeMaterial({ roughness: 0.9 });
  cm.colorNode = color("#2c2340");
  cm.emissiveNode = color("#ffb06a").mul(attribute("color", "vec4").w.mul(3));
  const castle = place(part("castle"), cm, new Vector3(), 3.2);
  castle.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).renderOrder = 2) : null));
  mystery.add(castle);
  const vm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const q = uv().sub(0.5).mul(2);
  const rr = length(q), ang = atan(q.y, q.x);
  const arms = sin(ang.mul(3).add(rr.mul(9)).sub(time.mul(0.6))).mul(0.5).add(0.5);
  const fall = smoothstep(1.0, 0.15, rr).mul(smoothstep(0.02, 0.25, rr));
  vm.colorNode = mix(color("#241446"), color("#c08cff"), arms.pow(3)).mul(float(1).add(smoothstep(0.3, 0.0, rr).mul(1.5)));
  vm.opacityNode = fall.mul(arms.mul(0.45).add(0.4));
  const vortex = new Mesh(new PlaneGeometry(90, 90), vm);
  vortex.position.set(0, 2, -14);
  vortex.renderOrder = 1;
  mystery.add(vortex);
  mystery.userData.vortex = vortex;
}

// ─── Camera: orbit round a focus; click a world to fly there ────────────────
const view = { yaw: 0.25, pitch: 0.42, dist: 95, focus: new Vector3(0, 4, -12) };
const goal = { yaw: view.yaw, pitch: view.pitch, dist: view.dist, focus: view.focus.clone() };
const HOME = { ...goal, focus: goal.focus.clone() };
function flyTo(w: World | null) {
  if (!w) Object.assign(goal, { ...HOME, focus: HOME.focus.clone() });
  else {
    goal.focus.copy(w.centre).add(new Vector3(0, 1, 0));
    goal.dist = 42;
    goal.pitch = 0.5;
  }
  focused = w;
}
let focused: World | null = null;
function updateCamera(dt: number) {
  const k = 1 - Math.exp(-dt * 3.2);
  view.yaw += (goal.yaw - view.yaw) * k;
  view.pitch += (goal.pitch - view.pitch) * k;
  view.dist += (goal.dist - view.dist) * k;
  view.focus.lerp(goal.focus, k);
  const f = view.focus;
  camera.position.set(f.x + Math.sin(view.yaw) * Math.cos(view.pitch) * view.dist, f.y + Math.sin(view.pitch) * view.dist, f.z + Math.cos(view.yaw) * Math.cos(view.pitch) * view.dist);
  camera.lookAt(f);
}

// ─── UI ─────────────────────────────────────────────────────────────────────
const ui = document.createElement("div");
ui.className = "gx lf";
ui.innerHTML = `
  <div class="beam sp-beam"></div>
  ${spLantern({ left: "22px", top: 22, drop: 20, size: 46 })}${spLantern({ right: "20px", top: 22, drop: 96, size: 42, delay: -2 })}
  <div class="sign sp-plank">${spRope("30px", -58, 60)}${spRope("calc(100% - 36px)", -58, 60)}${spFlowers()}
    <h1>The Galaxy</h1><p>pick a world, then a lantern</p></div>
  <div class="rail sp-rail">${spRope("28px", -48, 50)}${spRope("calc(100% - 34px)", -48, 50)}
    <button class="btn b-home" style="background-image:${disc("coral")}" title="Main menu" aria-label="Main menu">${BUTTON_ART.home}</button>
    <button class="btn b-all" style="background-image:${disc("sky")}" title="See every world" aria-label="See every world">${MENU_ART.galaxy}</button>
    <button class="btn b-set" style="background-image:${disc("cream")}" title="Settings" aria-label="Settings">${BUTTON_ART.gear}</button>
  </div>
  <div class="labels"></div>
  <div class="card sp-panel" hidden></div>
  <div class="hint sp-pill">Drag to look round · scroll to zoom · click a world to fly there</div>`;
document.body.appendChild(ui);
(ui.querySelector(".b-home") as HTMLButtonElement).onclick = () => (location.href = "/");
(ui.querySelector(".b-all") as HTMLButtonElement).onclick = () => flyTo(null);
(ui.querySelector(".b-set") as HTMLButtonElement).onclick = () => openSettings();
const labels = ui.querySelector(".labels") as HTMLDivElement;
const card = ui.querySelector(".card") as HTMLDivElement;
const levelTitle = (n: string) => parseSpec(levelText(n)).name;
const worldLabels = worlds.map((w) => {
  const el = document.createElement("div");
  const stars = w.shrines.reduce((s, x) => s + (x.level ? bestOf(x.level)?.stars ?? 0 : 0), 0);
  el.className = `wl sp-pill ${w.open ? "cream" : "stone locked"}`;
  el.innerHTML = `${w.name}<small>${w.open ? `${stars} / ${w.shrines.filter((s) => s.level).length * 3} stars` : "coming soon"}</small>`;
  el.onclick = () => flyTo(w);
  labels.appendChild(el);
  return { w, el };
});
const mysteryLabel = document.createElement("div");
mysteryLabel.className = "wl sp-pill lilac mystery";
mysteryLabel.innerHTML = `???<small>something waits at the edge</small>`;
labels.appendChild(mysteryLabel);

function showCard(s: Shrine | null) {
  card.hidden = !s;
  if (!s) return;
  const best = s.level ? bestOf(s.level) : null;
  const title = s.level ? levelTitle(s.level) : "A lantern yet to be lit";
  const worldName = worlds.find((w) => w.id === s.world)!.name;
  card.innerHTML = `<h3>${title}</h3><div class="n">${worldName} · ${s.slot + 1} of 8</div>
    <div class="stars">${[0, 1, 2].map((i) => `<img src="/ui/${i < (best?.stars ?? 0) ? "star_on" : "star_off"}.png" alt="">`).join("")}</div>
    ${best ? `<div class="best">best ${best.score.toLocaleString()} · ${best.saved} home</div>` : ""}
    <div class="go ${s.lit ? "" : "no"}">${!s.level ? "coming soon" : s.lit ? "click to play" : "earn a star on the one before"}</div>`;
}

// ─── Input ──────────────────────────────────────────────────────────────────
const ray = new Raycaster();
const ndc = new Vector2(2, 2);
let hover: Shrine | null = null;
let drag: { x: number; y: number; moved: number } | null = null;
canvas.addEventListener("pointerdown", (e: PointerEvent) => {
  drag = { x: e.clientX, y: e.clientY, moved: 0 };
  void initAudio().then(() => {
    audio.setWorld("meadow");
    gate.audio();
  });
});
addEventListener("pointermove", (e: PointerEvent) => {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  drag.x = e.clientX;
  drag.y = e.clientY;
  goal.yaw -= dx * 0.004 * settings().controls.camera.rotate;
  goal.pitch = MathUtils.clamp(goal.pitch + dy * 0.003, 0.08, 1.2);
});
addEventListener("pointerup", () => {
  if (drag && drag.moved < 6) click();
  drag = null;
});
canvas.addEventListener("wheel", (e: WheelEvent) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
  goal.dist = MathUtils.clamp(goal.dist * Math.exp(e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0012) * settings().controls.camera.zoom), 16, 170);
  if (e.deltaX) goal.yaw += e.deltaX * unit * 0.003;
}, { passive: false });
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape") {
    if (focused) flyTo(null);
    else location.href = "/";
  }
});

function pickShrine(): Shrine | null {
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(shrines.map((s) => s.hit), false);
  return (hits[0]?.object.userData.shrine as Shrine | undefined) ?? null;
}
function click() {
  const s = pickShrine();
  if (s) {
    audio.sfx("uiClick");
    if (s.level && s.lit) location.href = `/play.html?level=${campaign.indexOf(s.level) + 1}`;
    else if (focused?.id !== s.world) flyTo(worlds.find((w) => w.id === s.world)!);
    return;
  }
  // A click near a world's middle flies there.
  ray.setFromCamera(ndc, camera);
  let best: World | null = null, bd = Infinity;
  for (const w of worlds) {
    const d = ray.ray.distanceToPoint(w.centre);
    if (d < 16 && d < bd) {
      bd = d;
      best = w;
    }
  }
  if (best) flyTo(best);
}

// ─── Post and loop ──────────────────────────────────────────────────────────
const pipeline = buildPipeline(renderer, scene, camera, sun, { godrays: false });
const tiltWas = look.tilt.value;
look.tilt.value = Math.min(tiltWas as number, 0.4);
look.close.value = 0;
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});
const project = (p: Vector3) => {
  const v = p.clone().project(camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind: v.z > 1 };
};
(window as unknown as Record<string, unknown>).__galaxy = {
  flyTo: (id: string | null) => flyTo(worlds.find((w) => w.id === id) ?? null), worlds, camera, goal, view,
  /** Where a level's shrine is on screen (for scripted walkthroughs). */
  shrineAt: (level: string) => {
    const s = shrines.find((x) => x.level === level);
    if (!s) return null;
    const w = new Vector3();
    s.hit.getWorldPosition(w);
    return project(w);
  },
};
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!gate.frame(now)) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (!drag && !focused && !settings().access.reduceMotion) goal.yaw += dt * 0.012;
  updateCamera(dt);
  // Islands bob gently, each world on its own swell.
  worlds.forEach((w, k) => (w.group.position.y = w.centre.y + Math.sin(t * 0.4 + k * 1.7) * 0.35));
  mystery.rotation.y = Math.sin(t * 0.05) * 0.2;
  (mystery.userData.vortex as Mesh).lookAt(camera.position);
  // Labels over each world; the card over the hovered shrine.
  for (const { w, el } of worldLabels) {
    const p = project(w.centre.clone().add(new Vector3(0, 9, 0)));
    el.style.display = p.behind ? "none" : "";
    el.style.translate = `${p.x}px ${p.y}px`;
    el.classList.toggle("on", focused === w);
  }
  const mp = project(mystery.position.clone().add(new Vector3(0, 26, 0)));
  mysteryLabel.style.display = mp.behind ? "none" : "";
  mysteryLabel.style.translate = `${mp.x}px ${mp.y}px`;
  hover = drag && drag.moved > 6 ? null : pickShrine();
  showCard(hover);
  if (hover) {
    const p = project(hover.pos.clone().add(new Vector3(0, 1.4, 0)));
    card.style.translate = `${p.x}px ${p.y}px`;
  }
  canvas.style.cursor = hover ? (hover.lit ? "pointer" : "help") : drag && drag.moved > 6 ? "grabbing" : "grab";
  pipeline.render();
});
