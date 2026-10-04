import { Color, DirectionalLight, MathUtils, HemisphereLight, PMREMGenerator, Raycaster, Scene, Vector2, Vector3, type Group, type Object3D, type WebGPURenderer } from "three/webgpu";
import { exponentialHeightFogFactor, fog, float, rangeFogFactor, uniform } from "three/tsl";
import { makeSky } from "./sky";
import { Post, look } from "../gfx/pipeline";
import { CameraRig } from "../gfx/cameraRig";
import { cutaway } from "../gfx/cutaway";
import { makeCloudSea } from "./cloudSea";
import { makeBackdrop } from "./backdrop";
import { farRecede } from "./farIsleLook";
import { Motes } from "./particles";
import { Birds } from "./birds";
import { Dirt } from "./dirt";
import { applyPalette, themeOf, palette, type Theme } from "./theme";
import { nightSky } from "./themeDecor";
import { installLocalLights, syncLocalLights } from "../gfx/localLights";
import type { Weather } from "./worldDefs";
import { disposeObject } from "./dispose";

export interface ShellOptions {
  renderer: WebGPURenderer;
  webgpu: boolean;
  /** Which world's look (meadow, crystal, cloud, mushroom). */
  theme?: string;
  /** Sun azimuth/elevation (radians) and the default time of day (0 dusk … 1 noon). */
  sun: { az: number; el: number; tod: number };
  /** The level's size (world units): the sun's shadows, the motes and the birds centre on it. */
  size: [number, number, number];
  /** Where the camera looks at first. */
  overview: Vector3;
  /** The level's own sky and air, if it has any. */
  weather?: Weather;
}

/** The time of day's light, as the island's dressing needs it: how much day (0 … 1) and the sun. */
export type LightListener = (day: number, sunDir: Vector3) => void;

/** The world's own motes. */
const MOTES = 420;
const radians = (deg: number) => (deg * Math.PI) / 180;
/** A weather amount (0 … 1, unset = ½) as a share of the world's own: ½ is 1, 1 is twice. */
export const share = (v: number | undefined) => (v === undefined ? 1 : v * 2);

/**
 * What stays when the island changes: the scene, the sky and its stars, sun and sky light, fog,
 * the camera rig, the post chain, and the air (the cloud sea, motes, birds, the dirt bursts).
 * `dressIsland()` (world/dressing.ts) puts an island in it, and can be undone and redone.
 */
export async function buildShell(o: ShellOptions) {
  const { renderer } = o;
  const SIZE = o.size;
  let theme: Theme = themeOf(o.theme);
  applyPalette(theme);
  const q = new URLSearchParams(location.search);
  const scene = new Scene();
  // The scene's matrices are worked out once a frame, in render(): three would do it for every
  // pass that draws the scene (the shadows, then the picture), every object each time.
  scene.matrixWorldAutoUpdate = false;
  /** Which world this is (the Driftlings dress for it: actors/outfits.ts). */
  scene.userData.world = theme.id;
  installLocalLights(renderer, scene);
  /** The level's weather, as the level gives it (`setWeather` changes it). */
  const weather: Weather = { ...o.weather };
  /** The sun's direction (radians; `?sunAz=` in radians too). */
  let sunAz = Number(q.get("sunAz") ?? (weather.sunAz !== undefined ? radians(weather.sunAz) : o.sun.az));
  const sunEl = Number(q.get("sunEl") ?? o.sun.el);
  const sunDir = new Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(sunAz) * Math.cos(sunEl)).normalize();

  const sky = makeSky(sunDir);
  sky.below.value.set(theme.sky.below);
  scene.add(sky.mesh);
  /**
   * Where the moon hangs: where the level's light comes from (the sun's way round, which lights
   * the island from the camera's side), a quarter of the way up the sky.
   */
  const moonDir = new Vector3(Math.sin(sunAz), 0.45, Math.cos(sunAz)).normalize();
  /** Stars and the moon, in the night worlds. */
  let night: Group | null = null;
  if (theme.night) scene.add((night = nightSky(moonDir)));
  {
    const envScene = new Scene();
    envScene.add(makeSky(sunDir).mesh);
    scene.environment = new PMREMGenerator(renderer).fromScene(envScene, 0.02).texture;
    scene.environmentIntensity = 0.55;
  }
  const hemi = new HemisphereLight("#ffe2c2", "#7a5f8a", 0.75);
  scene.add(hemi);
  const sun = new DirectionalLight("#ffc07a", 5.5);
  const center = new Vector3(SIZE[0] / 2, 12, SIZE[2] / 2);
  sun.position.copy(center).addScaledVector(sunDir, 60);
  sun.target.position.copy(center);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -40;
  sc.right = sc.top = 40;
  sc.near = 1;
  sc.far = 160;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // The haze: the world's own, as much as the level asks for, times the player's setting.
  const hazeAmt = uniform(0.85 * theme.haze * share(weather.haze));
  /** The player's haze setting (× the grade): 1 until the settings say otherwise. */
  let hazeSetting = 1;
  const applyHaze = () => (hazeAmt.value = 0.85 * theme.haze * share(weather.haze) * hazeSetting);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  /** Where the low haze starts (world y): under the island's root, which the dressing sets. */
  const hazeFloor = uniform(3);
  scene.fogNode = fog(palette.fog, (rangeFogFactor(float(140), float(520)) as any).mul(hazeAmt).max((exponentialHeightFogFactor(float(0.0035), hazeFloor) as any).mul(hazeAmt)));

  const rig = new CameraRig();
  rig.setOverview(o.overview);

  scene.add(makeCloudSea(center.x, center.z, -30));
  // Other islands far off in the haze (open-sky worlds).
  const backdrop = await makeBackdrop(renderer, center.clone().setY(2), theme, SIZE);
  // (And the mist between the island and them: world/farMist.ts.)
  scene.add(backdrop.root);
  // (?farmist=0 leaves the mist out, ?recede=0 the far isles' receding: to compare.)
  if (q.get("farmist") !== "0") scene.add(backdrop.air);
  const recedeOff = q.get("recede") === "0";
  /** The island and its root, kept clear of that mist: its middle and reach (from the low haze's floor, which the dressing sets under the root). */
  const isleMid = new Vector3();
  const isleReach = Math.hypot(SIZE[0], SIZE[2]) / 2;
  // Room for twice the world's motes (a level may want more); as many as the weather says are out.
  const motes = new Motes(MOTES * 2, center.clone().setY(14), new Vector3(SIZE[0], 10, SIZE[2]));
  motes.tint = theme.motes;
  const applyMotes = () => (motes.shown = Math.min(MOTES * 2, Math.round(MOTES * share(weather.motes))));
  applyMotes();
  scene.add(motes.fx.mesh);
  const dirt = new Dirt();
  scene.add(dirt.fx.mesh);
  const birds = new Birds(center, theme.swifts ?? 0);
  scene.add(birds.group);

  rig.update(0.016);
  scene.updateMatrixWorld();
  renderer.render(scene, rig.camera);
  const pipeline = new Post(renderer, scene, rig.camera, sun, o.webgpu);

  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight, false);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  });

  const tmpA = new Color(), tmpB = new Color();
  const lightListeners = new Set<LightListener>();
  lightListeners.add((k) => backdrop.setDay(k));
  let day = 1;
  let tod = 0;
  let dayCols = { zen: new Color(theme.sky.day.zen), mid: new Color(theme.sky.day.mid), hor: new Color(theme.sky.day.hor) };
  let duskCols = { zen: new Color(theme.sky.dusk.zen), mid: new Color(theme.sky.dusk.mid), hor: new Color(theme.sky.dusk.hor) };
  function setTimeOfDay(t: number) {
    tod = t;
    farRecede.value = recedeOff ? 0 : 1;
    const el = -0.06 + t * 0.9;
    let d = new Vector3(Math.sin(sunAz) * Math.cos(el), Math.sin(el), Math.cos(sunAz) * Math.cos(el)).normalize();
    // A night world is lit by its moon, high up from where the moon hangs (not by a sun under the
    // horizon), so the island's tops, its paths and the Driftlings catch the light; the sky shows
    // no sun halo.
    if (theme.night) {
      const me = theme.moonEl ?? 0.8;
      d = new Vector3(Math.sin(sunAz) * Math.cos(me), Math.sin(me), Math.cos(sunAz) * Math.cos(me));
    }
    sky.sunGlow.value = theme.night ? 0 : 1;
    sunDir.copy(d);
    sky.sun.value.copy(d);
    sun.position.copy(center).addScaledVector(d, 60);
    const k = Math.min(1, Math.max(0, (t - 0.05) / 0.5));
    day = k;
    sky.zenith.value.lerpColors(duskCols.zen, dayCols.zen, k);
    sky.mid.value.lerpColors(duskCols.mid, dayCols.mid, k);
    sky.horizon.value.lerpColors(duskCols.hor, dayCols.hor, k);
    sun.intensity = (0.4 + 5.1 * k) * theme.sunK;
    sun.color.setHSL(0.07 + 0.03 * k, 0.9 - 0.3 * Math.max(0, t - 0.5), 0.6 + 0.15 * k);
    if (theme.sunColor) sun.color.set(theme.sunColor);
    hemi.intensity = (0.35 + 0.45 * k) * theme.hemiK;
    // (At night the sky light is the world's own moonlit one, not the dusk's grey-violet.)
    hemi.color.lerpColors(new Color(theme.night ? theme.hemi[0] : "#8a7ab8"), new Color(theme.hemi[0]), k);
    hemi.groundColor.set(theme.hemi[1]);
    // The world's own bloom (a night world's lights stand out against the dark: less of it).
    look.worldBloom.value = theme.bloom?.strength ?? 1;
    look.bloomThreshold.value = theme.bloom?.threshold ?? 0.85;
    // Under an open sky the air and the cloud sea go to dusk with the light: violet-rose haze,
    // peach-lit cloud tops, plum shadows (the menu mockup's sky), instead of staying daytime-pale.
    if (!theme.night && theme.id !== "crystal") {
      const f = 1 - MathUtils.smoothstep(k, 0.15, 0.6);
      const dusk = (day: string, toward: string, mixK: number, dim: number) =>
        tmpA.set(day).lerp(tmpB.set(toward), mixK * f).multiplyScalar(1 - (1 - dim) * f);
      palette.fog.value.copy(dusk(theme.colors.fog, theme.sky.dusk.mid, 0.6, 0.72));
      palette.cloudLit.value.copy(dusk(theme.colors.cloudLit, theme.sky.dusk.hor, 0.55, 0.85));
      palette.cloudBright.value.copy(dusk(theme.colors.cloudBright, theme.sky.dusk.hor, 0.35, 0.92));
      palette.cloudShade.value.copy(dusk(theme.colors.cloudShade, theme.sky.dusk.zen, 0.55, 0.7));
      sky.below.value.copy(dusk(theme.sky.below, theme.sky.dusk.mid, 0.65, 0.62));
      // Past mid-day, toward the world's clear noon sky (the main menu): blue sky, crisp clouds.
      const noon = theme.sky.noon, n = noon ? MathUtils.smoothstep(t, 0.55, 0.75) : 0;
      // Clear noon air (the main menu) keeps the far isles crisper.
      farRecede.value = recedeOff ? 0 : 1 - 0.5 * n;
      // A bright noon picture is all above the dusk bloom threshold: raise it, or it veils everything.
      look.bloomThreshold.value = (theme.bloom?.threshold ?? 0.85) + 0.6 * n;
      if (noon && n > 0) {
        sky.zenith.value.lerp(tmpA.set(noon.zen), n);
        sky.mid.value.lerp(tmpA.set(noon.mid), n);
        sky.horizon.value.lerp(tmpA.set(noon.hor), n);
        sky.below.value.lerp(tmpA.set(noon.below), n);
        palette.fog.value.lerp(tmpA.set(noon.fog), n);
        palette.cloudLit.value.lerp(tmpA.set(noon.cloudLit), n);
        palette.cloudBright.value.lerp(tmpA.set("#ffffff"), n);
        palette.cloudShade.value.lerp(tmpA.set(noon.cloudShade), n);
        sun.color.lerp(tmpA.set(noon.sun), n);
      }
    }
    for (const l of lightListeners) l(k, d);
  }
  // Daytime worlds sit in the golden hour at the latest (the logo's sunset); night stays night.
  // A level's own time of day is kept as it is.
  const defaultTod = (levelTod: number) => {
    if (weather.tod !== undefined) return weather.tod;
    return !theme.night && levelTod > 0.3 ? Math.min(levelTod, 0.5) : levelTod;
  };
  setTimeOfDay(Number(q.get("tod") ?? defaultTod(o.sun.tod ?? theme.tod)));

  /** Another world's look on the same shell (the editor's world choice): sky, light, palette, air. */
  function setTheme(id: string) {
    theme = themeOf(id);
    scene.userData.world = theme.id;
    applyPalette(theme);
    sky.below.value.set(theme.sky.below);
    dayCols = { zen: new Color(theme.sky.day.zen), mid: new Color(theme.sky.day.mid), hor: new Color(theme.sky.day.hor) };
    duskCols = { zen: new Color(theme.sky.dusk.zen), mid: new Color(theme.sky.dusk.mid), hor: new Color(theme.sky.dusk.hor) };
    if (theme.night && !night) scene.add((night = nightSky(moonDir)));
    if (!theme.night && night) {
      disposeObject(night);
      night = null;
    }
    motes.tint = theme.motes;
    backdrop.setTheme(theme);
    applyHaze();
    setTimeOfDay(defaultTod(theme.tod));
  }

  const ray = new Raycaster();
  /** What the ground is made of (the dressing's terrain chunks), for picking. */
  let ground: () => Object3D[] = () => [];
  /** Terrain point under a screen position (NDC). */
  function pickGround(ndc: Vector2): Vector3 | null {
    ray.setFromCamera(ndc, rig.camera);
    return ray.intersectObjects(ground(), false)[0]?.point ?? null;
  }

  return {
    renderer, webgpu: o.webgpu, scene, rig, sun, hemi, sky, look, pipeline, sunDir, center, size: SIZE, motes, dirt, birds,
    /** The world whose look this is (`setTheme` changes it). */
    get theme() {
      return theme;
    },
    setTheme,
    /** The level's weather as it stands (`setWeather` changes it). */
    weather,
    /** The time of day now (0 dusk … 1 noon), and how much day that is (0 … 1). */
    get tod() {
      return tod;
    },
    get day() {
      return day;
    },
    setTimeOfDay,
    /**
     * Change the level's weather live (the editor's sky tool): time of day, sun direction
     * (degrees), fireflies, haze and motes (0 … 1, ½ the world's own). Unset parts stay as they are.
     */
    setWeather(w: Weather) {
      Object.assign(weather, Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)));
      if (w.sunAz !== undefined) sunAz = radians(w.sunAz);
      applyHaze();
      applyMotes();
      setTimeOfDay(w.tod ?? tod);
    },
    /** The share of the world's own fireflies the weather wants (1 = as the world has them). */
    get fireflyShare() {
      return share(weather.fireflies);
    },
    /**
     * Hear of every change of light or weather (and now, with the light as it is). Returns a way
     * to stop.
     */
    onLight(l: LightListener): () => void {
      lightListeners.add(l);
      l(day, sunDir);
      return () => lightListeners.delete(l);
    },
    /** What `pickGround` hits (the island's dressing sets it). Returns a way to unset it again. */
    setGround(f: () => Object3D[]): () => void {
      ground = f;
      return () => {
        if (ground === f) ground = () => [];
      };
    },
    pickGround,
    lowHaze: () => (hazeAmt.value = 0.35),
    /** Where the low haze starts (world y; 3 by default): the island's root hangs clear of it. */
    hazeFloor,
    /** The player's haze setting (0 … 1.5 × the default): it scales the world's and level's own. */
    setHaze: (k: number) => {
      hazeSetting = k;
      applyHaze();
    },
    /** The shell's part of a frame: the camera, the post's focus, the air. */
    update(t: number, dt: number) {
      rig.update(dt);
      look.focusDistance.value = rig.camera.position.distanceTo(rig.target);
      // The cutaway window follows what the camera looks at; wider when zoomed out.
      cutaway.focus.value.set(rig.target.x, rig.target.y + 0.45, rig.target.z);
      cutaway.camera.value.copy(rig.camera.position);
      cutaway.radius.value = 3 - 1.4 * rig.zoom;
      const zc = Math.min(1, Math.max(0, (rig.zoom - 0.6) / 0.35));
      look.close.value = zc * zc * (3 - 2 * zc);
      motes.update(t);
      backdrop.setIsland(isleMid.set(center.x, (center.y + hazeFloor.value) / 2, center.z), Math.max(isleReach * 0.72, (center.y - hazeFloor.value) / 2 + 8));
      backdrop.update(t, rig.camera, sunDir);
      backdrop.setHaze(hazeAmt.value);
      dirt.update(dt);
      birds.update(t, dt);
    },
    render: () => {
      scene.updateMatrixWorld();
      syncLocalLights(scene, rig.camera);
      pipeline.render();
    },
  };
}

export type Shell = Awaited<ReturnType<typeof buildShell>>;
