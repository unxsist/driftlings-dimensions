import { Box3, Color, DirectionalLight, Group, HemisphereLight, PMREMGenerator, Raycaster, Scene, Vector3, Vector4, type InstancedMesh, type Mesh, type Object3D, type Texture, type WebGPURenderer } from "three/webgpu";
import { exponentialHeightFogFactor, float, fog, rangeFogFactor, uniform } from "three/tsl";
import { runPlan, type DemoKey, type DemoSpec, type Generated, type LevelSpec } from "@driftlings/levels3";
import type { Input, PathLevel } from "@driftlings/pathsim";
import { CameraRig } from "../gfx/cameraRig";
import { inset } from "../gfx/pipeline";
import { cutaway } from "../gfx/cutaway";
import { installLocalLights, syncLocalLights } from "../gfx/localLights";
import { makeSky } from "../world/sky";
import { makeCloudSea } from "../world/cloudSea";
import { nightSky } from "../world/themeDecor";
import { Dirt } from "../world/dirt";
import { dressIsland, type Dressing } from "../world/dressing";
import { share, type LightListener, type Shell } from "../world/shell";
import { applyPalette, grassGlow, palette, themeOf, type Theme } from "../world/theme";
import { terrainLook } from "../terrain/terrainMaterial";
import { lanternUniforms } from "../world/spirit";
import { loadLevelFromText } from "../path/levelWorld";
import { stageLevel } from "../path/stage";
import { BranchArrows } from "../path/branchArrows";
import { LinkProps } from "../path/linkProps";
import { disposeObject } from "../world/dispose";
import { keepKitLook, setKitLook } from "../world/kits";
import { settings } from "../ui/settings";
import { demoLevel, demoText } from "./demos";

/** A demo island, built and dressed, waiting in the stage (hidden unless it's the one shown). */
export interface DemoIsland {
  key: DemoKey;
  spec: LevelSpec;
  demo: DemoSpec;
  gen: Generated;
  level: PathLevel;
  theme: Theme;
  /** Its time of day (0 dusk … 1 noon) and the sun's azimuth (radians). */
  tod: number;
  sunAz: number;
  stoneMoss: number;
  /** The pristine baked terrain (each play of the demo starts from it). */
  fieldBytes: Uint8Array;
  /** Everything of the island's, under one group in the stage's scene. */
  group: Group;
  dressing: Dressing;
  entrance: Awaited<ReturnType<typeof stageLevel>>["entrance"];
  homes: Awaited<ReturnType<typeof stageLevel>>["homes"];
  arrows: BranchArrows;
  links: LinkProps;
  /** The demo's solution, as inputs by tick, and the tick its run ends. */
  inputs: Input[];
  ends: number;
  /** What the camera looks at. */
  focus: Vector3;
  /** Its paths' points (not the drops into the void), which the camera frames. */
  ground: Vector3[];
  /** The camera's turn and distance, once chosen (see `DemoStage.chooseView`). */
  view?: { yaw: number; back: number };
  /** Hears of the island's light (its dressing's fireflies, mushrooms, grass). */
  lights: Set<LightListener>;
}

/** Demo islands kept built (the carousel and the library go back and forth). */
const KEEP = 4;

/**
 * The little world the teaching demos play in: its own scene (sky, sun and sky light, haze, the
 * cloud sea, a demo island dressed exactly as a level's would be), drawn by the game's own
 * renderer into the post chain's inset window (`inset.target`, gfx/pipeline.ts) just before the
 * game's frame. No second renderer, so no shader is compiled twice and no model loaded twice.
 *
 * The game's materials read a few shared uniforms (the world palette, the cutaway window, the
 * lantern spots, the pooled local lights): `draw()` sets them for the demo and puts the game's
 * back afterwards.
 */
export class DemoStage {
  readonly scene = new Scene();
  readonly rig = new CameraRig();
  readonly dirt = new Dirt();
  /** The island on show. */
  shown: DemoIsland | null = null;
  private islands = new Map<DemoKey, Promise<DemoIsland>>();
  private used: DemoKey[] = [];
  private sunDir = new Vector3(0, 1, 0);
  private sun = new DirectionalLight("#ffc07a", 5.5);
  private hemi = new HemisphereLight("#ffe2c2", "#7a5f8a", 0.75);
  private sky = makeSky(new Vector3(0, 1, 0));
  private night: Group | null = null;
  private haze = uniform(0.6);
  private day = 1;
  private frames = 0;

  constructor(private renderer: WebGPURenderer, environment?: Texture | null) {
    const { scene, sun } = this;
    installLocalLights(renderer, scene);
    scene.add(this.sky.mesh, this.hemi, sun, sun.target, this.dirt.fx.mesh);
    if (environment) scene.environment = environment;
    else {
      const env = new Scene();
      env.add(makeSky(new Vector3(0.3, 0.4, 0.8).normalize()).mesh);
      scene.environment = new PMREMGenerator(renderer).fromScene(env, 0.02).texture;
    }
    scene.environmentIntensity = 0.55;
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -16;
    sc.right = sc.top = 16;
    sc.near = 1;
    sc.far = 120;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    sun.shadow.mapSize.set(1024, 1024);
    // The same haze as a level's (the same shader), thinner: the islands are close.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    scene.fogNode = fog(palette.fog, (rangeFogFactor(float(140), float(520)) as any).mul(this.haze).max((exponentialHeightFogFactor(float(0.0035), float(3)) as any).mul(this.haze)));
    this.setSize(inset.target.width, inset.target.height);
  }

  /** The window's size in device pixels. */
  setSize(w: number, h: number) {
    w = Math.max(16, Math.round(w));
    h = Math.max(16, Math.round(h));
    if (inset.target.width !== w || inset.target.height !== h) inset.target.setSize(w, h);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
  }

  /** A demo island, built once (and kept while it's among the last few used). */
  island(key: DemoKey): Promise<DemoIsland> {
    let p = this.islands.get(key);
    if (!p) {
      p = this.build(key);
      this.islands.set(key, p);
      p.catch(() => this.islands.delete(key));
    }
    this.used = [key, ...this.used.filter((k) => k !== key)];
    for (const old of this.used.splice(KEEP)) {
      const q = this.islands.get(old);
      this.islands.delete(old);
      void q?.then((isl) => (isl === this.shown ? this.islands.set(old, q) : this.drop(isl)));
    }
    return p;
  }

  private async build(key: DemoKey): Promise<DemoIsland> {
    const spec = demoLevel(key);
    const { gen, field, def } = loadLevelFromText(`demo-${key}`, demoText(key));
    const level = gen.level;
    const theme = themeOf(spec.world);
    const group = new Group();
    group.name = `demo-${key}`;
    group.visible = false;
    this.scene.add(group);
    const lights = new Set<LightListener>();
    const size = gen.terrain.size;
    // What a dressing needs of a shell: the island goes under this demo's group.
    const shell = {
      scene: group, rig: this.rig, renderer: this.renderer, webgpu: true, sunDir: this.sunDir,
      center: new Vector3(size[0] / 2, 12, size[2] / 2),
      fireflyShare: 1,
      onLight: (l: LightListener) => {
        lights.add(l);
        l(this.day, this.sunDir);
        return () => lights.delete(l);
      },
      setGround: () => () => {},
      pickGround: () => null,
    };
    const trails = gen.compiled.edges.filter((e) => (e.kind === "walk" || e.kind === "tunnel" || e.kind === "blast") && !e.cave).map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
    // The dressing sets the terrain's moss and the kits' look for its world: the game's stay as they are.
    const moss = terrainLook.stoneMoss.value;
    const keepLook = keepKitLook();
    const dressingP = dressIsland(shell as unknown as Shell, def, { paths: trails, lanterns: (level.skills.lantern ?? 0) > 0, grassDensity: 70, noVillage: true });
    const stoneMoss = terrainLook.stoneMoss.value;
    terrainLook.stoneMoss.value = moss;
    keepLook();
    const [dressing, fieldBytes, staged] = await Promise.all([dressingP, field, stageLevel(group as unknown as Scene, level)]);
    // No butterflies: forty-odd draw calls for something too small to see in the window.
    dressing.butterflies.group.visible = false;
    const arrows = new BranchArrows(level);
    const links = new LinkProps(level, (x, z) => gen.terrain.heightAt(x, z));
    await Promise.all([arrows.loadKits(), links.loadKits()]);
    arrows.group.children[0]!.visible = settings().gameplay.showDefaults;
    group.add(arrows.group, links.group);
    const plan = runPlan(gen.compiled, spec.solution ?? [], 1);
    const isl = gen.decor.island;
    const [fx, fz] = spec.demo.cam.focus ?? [isl.cx, isl.cz];
    const radians = (deg: number) => (deg * Math.PI) / 180;
    const names = gen.compiled.nodeNames, Q = 1024;
    const ground = Object.entries(spec.nodes ?? {}).filter(([, n]) => !n.void).map(([name]) => {
      const p = level.nodes[names.indexOf(name)]?.pos ?? [0, 0, 0];
      return new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);
    });
    const made: DemoIsland = {
      key, spec, demo: spec.demo, gen, level, theme, stoneMoss, ground, fieldBytes: fieldBytes.slice(), group, dressing, lights,
      entrance: staged.entrance, homes: staged.homes, arrows, links,
      tod: spec.weather?.tod ?? spec.decor?.tod ?? theme.tod,
      sunAz: spec.weather?.sunAz !== undefined ? radians(spec.weather.sunAz) : 0.3,
      inputs: plan.inputs, ends: plan.sim.tick,
      focus: new Vector3(fx, focusHeight(level, fx, fz), fz),
    };
    // The camera's view, chosen now (it casts a few hundred rays) rather than when it's shown.
    made.view = this.chooseView(made);
    return made;
  }

  /** Free an island for good. */
  private drop(isl: DemoIsland) {
    isl.dressing.dispose();
    disposeObject(isl.group);
  }

  /** Put this island on show: its world's sky and light, the camera from its demo. */
  show(isl: DemoIsland) {
    if (this.shown && this.shown !== isl) this.shown.group.visible = false;
    this.shown = isl;
    isl.group.visible = true;
    const { theme } = isl;
    // The Driftlings wear their world's outfit (actors/outfits.ts reads it off the scene).
    this.scene.userData.world = theme.id;
    // The island's light, as the shell works it out for a level (world/shell.ts setTimeOfDay).
    // (A night world is lit by its moon, high up where the moon hangs.)
    const t = isl.tod, el = theme.night ? theme.moonEl ?? 0.8 : -0.06 + t * 0.9;
    const d = this.sunDir.set(Math.sin(isl.sunAz) * Math.cos(el), Math.sin(el), Math.cos(isl.sunAz) * Math.cos(el)).normalize();
    this.sky.sunGlow.value = theme.night ? 0 : 1;
    const size = isl.gen.terrain.size;
    const center = new Vector3(size[0] / 2, isl.focus.y, size[2] / 2);
    this.sky.sun.value.copy(d);
    this.sun.position.copy(center).addScaledVector(d, 50);
    this.sun.target.position.copy(center);
    const k = Math.min(1, Math.max(0, (t - 0.05) / 0.5));
    this.day = k;
    const sky = theme.sky;
    this.sky.zenith.value.lerpColors(new Color(sky.dusk.zen), new Color(sky.day.zen), k);
    this.sky.mid.value.lerpColors(new Color(sky.dusk.mid), new Color(sky.day.mid), k);
    this.sky.horizon.value.lerpColors(new Color(sky.dusk.hor), new Color(sky.day.hor), k);
    this.sky.below.value.set(sky.below);
    this.sun.intensity = (0.4 + 5.1 * k) * theme.sunK;
    this.sun.color.setHSL(0.07 + 0.03 * k, 0.9 - 0.3 * Math.max(0, t - 0.5), 0.6 + 0.15 * k);
    if (theme.sunColor) this.sun.color.set(theme.sunColor);
    this.hemi.intensity = (0.35 + 0.45 * k) * theme.hemiK;
    this.hemi.color.lerpColors(new Color(theme.night ? theme.hemi[0] : "#8a7ab8"), new Color(theme.hemi[0]), k);
    this.hemi.groundColor.set(theme.hemi[1]);
    if (theme.night && !this.night) this.scene.add((this.night = nightSky(new Vector3(Math.sin(isl.sunAz), 0.45, Math.cos(isl.sunAz)))));
    if (this.night) this.night.visible = !!theme.night;
    this.haze.value = 0.5 * theme.haze * share(isl.spec.weather?.haze);
    for (const l of isl.lights) l(k, d);
    // Shadows: a smaller map on the low preset.
    const sm = settings().graphics.preset === "low" ? 512 : 1024;
    if (this.sun.shadow.mapSize.x !== sm) {
      this.sun.shadow.mapSize.set(sm, sm);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    // The camera: the demo's view, framing the island's paths (chosen once per island).
    isl.view ??= this.chooseView(isl);
    this.place();
    if (!this.cloudSea) this.scene.add((this.cloudSea = makeCloudSea(center.x, center.z, isl.focus.y - 18)));
    this.cloudSea.position.set(center.x, isl.focus.y - 18, center.z);
  }
  private cloudSea: ReturnType<typeof makeCloudSea> | null = null;

  /**
   * The demo's own yaw, unless that puts the home's big lantern tree between the camera and the
   * paths, or a cliff or tree hides them or crowds the near view: then the clearest of the view
   * turned round or aside, near or a third further back. (Rays against the terrain, and against
   * the boxes of the trees, home and portal.)
   */
  private chooseView(isl: DemoIsland): { yaw: number; back: number } {
    const Q = 1024;
    const home = isl.level.nodes.find((n) => n.exit);
    const toward = (y: number) => (home ? (home.pos[0] / Q - isl.focus.x) * Math.sin(y) + (home.pos[2] / Q - isl.focus.z) * Math.cos(y) : 0);
    // The terrain, and the grotto's shell (only its inside faces are drawn), by their triangles.
    const chunks: Object3D[] = [...isl.dressing.terrain.chunks];
    isl.dressing.root.getObjectByName("grotto")?.traverse((o) => (o as Mesh).isMesh && !(o as InstancedMesh).isInstancedMesh && chunks.push(o));
    const boxes: Box3[] = [];
    for (const root of [isl.dressing.root, isl.entrance.group, ...isl.homes.map((h) => h.tree.group)]) {
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        const m = o as Mesh;
        // (Particles never cull and glows are see-through: neither hides anything.)
        const solid = m.isMesh && !(m as InstancedMesh).isInstancedMesh && m.frustumCulled && !(m.material as { transparent?: boolean }).transparent;
        // (Merged statics and the Crystal grotto's shell are as big as the island: their boxes
        // would block every view alike.)
        let inBig = false;
        for (let p: Object3D | null = m.parent; p; p = p.parent) if (p.name === "statics" || p.name === "grotto") inBig = true;
        if (solid && !inBig) boxes.push(new Box3().setFromObject(m));
      });
    }
    const ray = new Raycaster(), hit = new Vector3();
    const blocked = (from: Vector3, to: Vector3, share: number) => {
      const dir = to.clone().sub(from), len = dir.length() * share;
      ray.set(from, dir.normalize());
      ray.far = len;
      if (boxes.some((b) => ray.ray.intersectBox(b, hit) && hit.distanceTo(from) < len)) return true;
      return ray.intersectObjects(chunks, false).length > 0;
    };
    const score = (t: number, k: number) => {
      const y = isl.demo.cam.yaw + t;
      const { pos, mid } = this.view(isl, y, k);
      let hidden = 0;
      for (const p of [...isl.ground, isl.focus]) if (blocked(p.clone().setY(p.y + 0.5), pos, 1)) hidden++;
      const r = new Vector3(Math.cos(y), 0, -Math.sin(y)), f = new Vector3(-Math.sin(y), 0, -Math.cos(y));
      let crowded = 0;
      for (const a of [-4, 0, 4]) for (const b of [-2.5, 0, 2.5]) if (blocked(pos, mid.clone().addScaledVector(r, a).addScaledVector(f, b), 0.45)) crowded++;
      return (toward(y) > 0.5 ? 1 : 0) + (hidden / (isl.ground.length + 1)) * 3 + (crowded / 9) * 3 + (t === 0 ? 0 : 0.25) + (k - 1) * 1.5;
    };
    let best = { yaw: isl.demo.cam.yaw, back: 1 }, low = Infinity;
    for (const t of [0, Math.PI, Math.PI / 2, -Math.PI / 2, 0.6, -0.6]) {
      for (const k of [1, 1.35]) {
        const s = score(t, k);
        if (s < low) {
          low = s;
          best = { yaw: isl.demo.cam.yaw + t, back: k };
        }
      }
    }
    return best;
  }

  /**
   * The camera: from the demo's yaw, a diorama's pitch (plus the demo's own), as close as it can
   * be with every path point in the frame and a little room round them.
   */
  place() {
    const isl = this.shown;
    if (!isl?.view) return;
    const cam = this.rig.camera;
    const v = this.view(isl, isl.view.yaw, isl.view.back);
    cam.position.copy(v.pos);
    cam.lookAt(v.mid.x, v.mid.y + 0.3, v.mid.z);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.rig.target.copy(v.mid);
  }

  /** Where the camera goes for a yaw, and the ground point it looks at. */
  private view(isl: DemoIsland, yaw: number, back = 1): { pos: Vector3; mid: Vector3 } {
    const cam = this.rig.camera;
    const pitch = 0.8 + isl.demo.cam.pitch;
    cam.fov = 30;
    const half = (cam.fov * Math.PI) / 360, halfW = Math.atan(Math.tan(half) * cam.aspect);
    // Each path point across and up the picture (as if from far away).
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of isl.ground) {
      const x = p.x * rx + p.z * rz, y = (p.x * fx + p.z * fz) * sp + p.y * cp;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    // Centred between the paths' middle and the demo's focus (where the thing happens), and close:
    // the Driftlings must read in a small window, so the ends of a long path may run off.
    const f = isl.focus;
    const fxs = f.x * rx + f.z * rz, fys = (f.x * fx + f.z * fz) * sp + f.y * cp;
    if (!isl.ground.length) x0 = x1 = fxs, y0 = y1 = fys;
    const cx = ((x0 + x1) / 2) * 0.4 + fxs * 0.6, cy = ((y0 + y1) / 2) * 0.4 + fys * 0.6;
    const b = (cy - f.y * cp) / sp;
    const mid = new Vector3(cx * rx + b * fx, f.y, cx * rz + b * fz);
    const ex = Math.min(7.5, Math.max(5.6, (x1 - x0) / 2 + 1.2)), ey = Math.min(4.6, Math.max(3.2, (y1 - y0) / 2 + 1));
    const dist = Math.max(6, ex / Math.tan(halfW), ey / Math.tan(half)) * back;
    return { pos: new Vector3(mid.x - fx * cp * dist, mid.y + sp * dist, mid.z - fz * cp * dist), mid };
  }

  /**
   * Run `f` (the demo's update) and draw the shown island into the inset window, with the
   * shared uniforms set for the demo's world, then put the game's back. `warm` objects are drawn
   * whole this once (gfx/warmUp.ts), so they never compile later.
   */
  draw(f: () => void, unwarm?: () => void) {
    const isl = this.shown;
    if (!isl) return;
    const keep = shared();
    applyPalette(isl.theme);
    setKitLook(isl.theme);
    terrainLook.stoneMoss.value = isl.stoneMoss;
    // No cutaway window: the camera keeps the home behind the paths, and the window would
    // dissolve the very rock a demo is about.
    cutaway.on.value = 0;
    // The sun's shadows every other frame (a small picture: the lag doesn't show; the draw calls do).
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.needsUpdate = !!unwarm || (this.frames++ & 1) === 0;
    try {
      f();
      syncLocalLights(this.scene, this.rig.camera);
      const r = this.renderer, was = r.getRenderTarget();
      r.setRenderTarget(inset.target);
      r.render(this.scene, this.rig.camera);
      r.setRenderTarget(was);
    } finally {
      unwarm?.();
      keep();
    }
  }

  /** Every island's things in the scene (to show all of an island at once, for the warm-up). */
  parts(isl: DemoIsland): Object3D[] {
    return [isl.group];
  }

  dispose() {
    for (const p of this.islands.values()) void p.then((isl) => this.drop(isl));
    this.islands.clear();
    this.shown = null;
    disposeObject(this.scene);
  }
}

/** The game's values of the uniforms the demos share with it; returns how to put them back. */
function shared(): () => void {
  const pal = Object.entries(palette).map(([k, u]) => [k, u.value.clone()] as const);
  const glow = grassGlow.value, moss = terrainLook.stoneMoss.value, cut = cutaway.on.value, cutR = cutaway.radius.value;
  const cutF = cutaway.focus.value.clone(), cutC = cutaway.camera.value.clone();
  const spots = (lanternUniforms.spots.array as Vector4[]).map((v) => v.clone());
  const reach = lanternUniforms.radius.value;
  const look = keepKitLook();
  return () => {
    look();
    for (const [k, c] of pal) (palette as Record<string, { value: Color }>)[k]!.value.copy(c);
    grassGlow.value = glow;
    terrainLook.stoneMoss.value = moss;
    cutaway.on.value = cut;
    cutaway.radius.value = cutR;
    cutaway.focus.value.copy(cutF);
    cutaway.camera.value.copy(cutC);
    (lanternUniforms.spots.array as Vector4[]).forEach((v, i) => v.copy(spots[i]!));
    lanternUniforms.radius.value = reach;
  };
}

/** How high the paths are near a point (the nearest path point's height; the ground there may be a cliff). */
function focusHeight(level: PathLevel, x: number, z: number): number {
  const Q = 1024;
  let best = Infinity, y = 0;
  for (const e of level.edges) {
    for (const p of e.pts) {
      const d = (p[0] / Q - x) ** 2 + (p[2] / Q - z) ** 2;
      if (d < best) {
        best = d;
        y = p[1] / Q;
      }
    }
  }
  return y;
}
