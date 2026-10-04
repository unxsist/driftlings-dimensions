import { Group, Mesh, PlaneGeometry, Vector3, type Camera, type Material, type WebGPURenderer } from "three/webgpu";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { loadModel } from "../gfx/assets";
import { mergeStatic } from "../gfx/mergeStatic";
import { settings } from "../ui/settings";
import { applyFarLook, FAR_LOOK, farBob, farClock, farDay, farFalls, farFlat, farSceneHaze, farSolid, farWindows, windowGlow } from "./farIsleLook";
import { FarMist, type MistIsle } from "./farMist";
import type { Theme, ThemeId } from "./theme";

/** The far islands kit (tools/blender/props_farisles.py). */
export const FAR_ISLES = "/assets/farisles.glb";

/** Which islands float round each open-sky world: the big ones, and the small far ones. */
const POOLS: Partial<Record<ThemeId, { heroes: string[]; small: string[] }>> = {
  meadow: {
    heroes: ["fi_castle", "fi_windmill", "fi_forest", "fi_castle", "fi_spire", "fi_windmill", "fi_forest", "fi_castle", "fi_windmill", "fi_temple"],
    small: ["fi_hut", "fi_pines", "fi_watch", "fi_rock_tree", "fi_shards", "fi_hut", "fi_shard", "fi_watch", "fi_pines", "fi_shards"],
  },
  // The night forest: dark wooded isles and hamlets under the moon, every window lit.
  mushroom: {
    heroes: ["fi_forest", "fi_castle", "fi_spire", "fi_forest", "fi_windmill", "fi_forest", "fi_castle", "fi_spire", "fi_forest", "fi_windmill"],
    small: ["fi_hut", "fi_pines", "fi_watch", "fi_rock_tree", "fi_shards", "fi_hut", "fi_pines", "fi_watch", "fi_shard", "fi_rock_tree"],
  },
  // The lagoon: palm islets, lighthouse rocks and sandbars, a hut here and there.
  cove: {
    heroes: ["fi_lighthouse", "fi_palms", "fi_sandbar", "fi_palms", "fi_forest", "fi_lighthouse", "fi_palms", "fi_sandbar", "fi_palms", "fi_windmill"],
    small: ["fi_hut", "fi_rock_tree", "fi_shards", "fi_palms", "fi_shard", "fi_sandbar", "fi_rock_tree", "fi_shards"],
  },
  cloud: {
    heroes: ["fi_temple", "fi_spire", "fi_castle", "fi_temple", "fi_spire", "fi_windmill", "fi_temple", "fi_castle", "fi_spire", "fi_forest"],
    small: ["fi_watch", "fi_rock_tree", "fi_shards", "fi_pines", "fi_watch", "fi_hut", "fi_shard", "fi_rock_tree", "fi_shards"],
  },
};

/**
 * The layers of the sky, near to far: how many islands, how far from the level's middle, how high
 * (above the backdrop's middle; the cloud sea is at -32), how big, and how many are the big ones.
 * Every camera looks down on the level (the top of the view is 7° or more below level), so the
 * islands float in a band just over the cloud sea, their roots reaching into it: that band is
 * what shows past the island's edges, out to about 450 away. A few float higher, for the views
 * zoomed in close, which look out level. The near layer starts past the island's own reach.
 */
const LAYERS = [
  { n: 44, d: [10, 110], y: [-30, -14], high: 0, hero: 0.3, heroScale: [0.85, 1.1], smallScale: [2.2, 3.2] },
  { n: 34, d: [130, 260], y: [-28, -6], high: 0.1, hero: 0.6, heroScale: [1.3, 1.75], smallScale: [2.6, 3.6] },
  { n: 40, d: [270, 450], y: [-30, -14], high: 0.2, hero: 0.35, heroScale: [1.5, 2.0], smallScale: [3.0, 4.2] },
  { n: 20, d: [460, 640], y: [-26, 0], high: 0.5, hero: 0.3, heroScale: [1.8, 2.3], smallScale: [3.4, 5.0] },
] as const;
/** The tallest an island of the near layer may stand above its rim (world units). */
const NEAR_TALLEST = 16;
/** Where the higher share floats (above the backdrop's middle). */
const HIGH = [8, 60];

/**
 * Set pieces: big islands (the world's first, second… hero) placed where the common cameras
 * look past the island: the menu's (yaw ≈ 0.1) and every level's opening view (yaw 0.8). `off`
 * turns them aside from straight ahead (radians), `d` is from the level's middle.
 */
const FEATURED = [
  // The menu looks out nearly level: islands at and above the horizon, between the title and the signpost.
  { yaw: 0.2, off: 0.02, d: 270, y: 22, s: 1.5, hero: 0 },
  { yaw: 0.2, off: -0.3, d: 175, y: 4, s: 1.15, hero: 1 },
  { yaw: 0.2, off: -0.42, d: 230, y: 10, s: 1.35, hero: 7 },
  { yaw: 0.2, off: 0.2, d: 400, y: 44, s: 1.8, hero: 4 },
  { yaw: 0.2, off: -0.12, d: 520, y: 62, s: 2.1, hero: 7 },
  { yaw: 0.2, off: 0.36, d: 230, y: 12, s: 1.3, hero: 2 },
  // The opening view looks steeply down: islands low, just past the island's sides.
  { yaw: 0.8, off: -0.5, d: 150, y: -22, s: 1.3, hero: 3 },
  { yaw: 0.8, off: 0.42, d: 175, y: -20, s: 1.35, hero: 2 },
];

/** Whether a world floats far islands round its levels (the cave doesn't). */
export const floatsIsles = (id: ThemeId) => !!POOLS[id] && !!FAR_LOOK[id];

/** A small deterministic random (the backdrop looks the same every visit). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** One island of the kit: its rock and buildings, its windows, its waterfall lips. */
export interface Kind {
  solid: Mesh;
  window?: Mesh;
  falls: { at: Vector3; width: number }[];
  /** How deep its roots hang, how tall it stands, and how far it spans from its middle (kit units). */
  depth: number;
  height: number;
  half: number;
}

/** The far islands kit's islands by name. */
export function kindsOf(kit: GLTF): Map<string, Kind> {
  const kinds = new Map<string, Kind>();
  kit.scene.updateMatrixWorld(true);
  for (const o of kit.scene.children) {
    const m = o as Mesh;
    if (!m.isMesh || o.name.endsWith("_window")) continue;
    m.geometry.computeBoundingBox();
    const falls = kit.scene.children
      .filter((e) => e.name.startsWith(`${o.name}_fall`))
      .map((e) => ({ at: e.position.clone(), width: e.scale.x }));
    kinds.set(o.name, {
      solid: m,
      window: kit.scene.getObjectByName(`${o.name}_window`) as Mesh | undefined,
      falls,
      depth: -m.geometry.boundingBox!.min.y,
      height: m.geometry.boundingBox!.max.y,
      half: Math.max(-m.geometry.boundingBox!.min.x, m.geometry.boundingBox!.max.x, -m.geometry.boundingBox!.min.z, m.geometry.boundingBox!.max.z),
    });
  }
  return kinds;
}

/** The far islands' materials: rock and buildings, windows, waterfalls. */
export interface FarMats {
  solid: Material;
  window: Material;
  fall: Material;
}

/**
 * What every far island's vertices carry once merged (their materials read it): its phase, to bob
 * by, and its rim's middle and scale, to shade and mist it by. `offset`: where the group they're
 * merged in will stand (the galaxy merges a world's neighbours before placing them).
 */
export function islePerVertex(offset = new Vector3()): Record<string, (m: Mesh) => number> {
  const at = (m: Mesh) => (m.userData.isle as number[] | undefined) ?? [0, 0, 0, 1];
  return {
    phase: (m) => m.userData.phase ?? 0,
    isleX: (m) => at(m)[0]! + offset.x,
    isleY: (m) => at(m)[1]! + offset.y,
    isleZ: (m) => at(m)[2]! + offset.z,
    isleS: (m) => at(m)[3]!,
  };
}

/**
 * One far island, ready to merge (each mesh knows its `phase`, to bob by): `at` its rim's middle,
 * `s` its scale, turned so its first waterfall pours off toward `facing` (an angle round y, as
 * atan2(z, x): the side the viewer sees), its waterfalls square on to that side.
 */
export function farIsle(kind: Kind, mats: FarMats, at: Vector3, s: number, facing: number, phase: number, r: () => number): Group {
  const isle = new Group();
  isle.position.copy(at);
  isle.scale.setScalar(s);
  const lip = kind.falls[0];
  const lipAngle = lip ? Math.atan2(lip.at.z, lip.at.x) : 0;
  // A yaw θ turns local (x, z) at angle φ to angle φ - θ.
  isle.rotation.y = lip ? lipAngle - facing + (r() - 0.5) * 0.9 : r() * Math.PI * 2;
  /** Where it is and how big, for its look (each vertex learns it when merged: islePerVertex). */
  const info = [at.x, at.y, at.z, s];
  const put = (src: Mesh, mat: Material) => {
    const m = new Mesh(src.geometry, mat);
    m.castShadow = m.receiveShadow = false;
    m.userData.phase = phase;
    m.userData.isle = info;
    isle.add(m);
  };
  put(kind.solid, mats.solid);
  if (kind.window) put(kind.window, mats.window);
  for (const f of kind.falls) {
    const len = kind.depth * (1.1 + r() * 0.6);
    const geo = new PlaneGeometry(f.width * 0.75, len, 1, 1);
    geo.translate(0, -len / 2, 0);
    const fall = new Mesh(geo, mats.fall);
    fall.position.copy(f.at);
    // Square on to the viewer (a plane's normal at local angle π/2 - ψ, then the island's yaw).
    fall.rotation.y = Math.PI / 2 - isle.rotation.y - facing;
    fall.userData.phase = phase;
    fall.userData.isle = info;
    fall.renderOrder = 3;
    isle.add(fall);
  }
  return isle;
}

/**
 * Other floating islands far off in the sky, all round the level's island (the mockups' sky full
 * of castle villages, windmills, temples and spires, cottages with lit windows, waterfalls spilling
 * off them), in layers from just past the island's edges to the horizon: the big islands at
 * middle distance, many small ones far off. Each world floats its own (Meadow villages, Cloud Sea
 * marble temples and spires); the cave and the night forest have none. Merged into three meshes
 * (rock and buildings, windows, waterfalls), no shadows; farther is hazier, the windows come up
 * as the light falls, and each island bobs gently on its own.
 */
export async function makeBackdrop(renderer: WebGPURenderer, center: Vector3, theme: Theme, size: [number, number, number]) {
  const floats = (t: Theme) => floatsIsles(t.id);
  /** The kit, loaded once a world wants it (the cave never does). */
  let kinds: Map<string, Kind> | null = null;
  const loadKinds = async () => (kinds ??= kindsOf(await loadModel(FAR_ISLES)));
  if (floats(theme)) await loadKinds();
  const mats: FarMats = { solid: farSolid(), window: farWindows(), fall: farFalls() };
  const root = new Group();
  root.name = "backdrop";
  /** The island's own reach from the middle: the near layer starts past it. */
  const reach = Math.hypot(size[0], size[2]) / 2;
  let built: ThemeId | null = null;
  let content: Group | null = null;
  /** The mist between the level and its far isles (every world has some: the cave its violet haze). */
  const mist = new FarMist(renderer);
  const low = settings().graphics.preset === "low";

  const compose = (id: ThemeId, kinds: Map<string, Kind>) => {
    const pool = POOLS[id]!;
    const g = new Group();
    const r = rng(91);
    // (Its own random for the variations, so the layout stays where it was.)
    const rv = rng(313);
    let phase = 0;
    /** Each isle, for the mist to gather round. */
    const isles: MistIsle[] = [];
    /** One island of a kind at angle a (round the middle), d out, y up, scale s, in a layer (-1 a set piece). */
    const place = (kind: Kind, a: number, d: number, y: number, s: number, layer: number) => {
      const at = new Vector3(center.x + Math.cos(a) * d, center.y + y, center.z + Math.sin(a) * d);
      const isle = farIsle(kind, mats, at, s, Math.atan2(-Math.sin(a), -Math.cos(a)), (phase = (phase + 0.618034) % 1), r);
      // No two of a kind quite alike: each a little wider or narrower, taller or squatter.
      const wide = 0.86 + rv() * 0.32, tall = 0.88 + rv() * 0.28;
      isle.scale.set(s * wide, s * tall, s * (0.86 + rv() * 0.32));
      g.add(isle);
      // Where its waterfalls thin out (about where they end), for spray.
      isle.updateMatrixWorld(true);
      const falls = kind.falls.map((f) => new Vector3(f.at.x, f.at.y - kind.depth * 1.3, f.at.z).applyMatrix4(isle.matrixWorld));
      isles.push({ x: at.x, y: at.y, z: at.z, half: kind.half * s * wide, depth: kind.depth * s * tall, layer, falls, fallWidth: (kind.falls[0]?.width ?? 1) * s * 0.75 });
    };
    // The set pieces: big islands where the menu and the opening view look past the island.
    for (const f of FEATURED) {
      const kind = kinds.get(pool.heroes[f.hero]!);
      if (kind) place(kind, Math.atan2(-Math.cos(f.yaw), -Math.sin(f.yaw)) + f.off, f.d, f.y, f.s, -1);
    }
    // The low preset floats half as many (every other one).
    const every = settings().graphics.preset === "low" ? 2 : 1;
    LAYERS.forEach((L, li) => {
      // Spread evenly round the circle (golden angle), each layer turned from the last; each
      // layer walks the pools from its own place.
      const turn = li * 1.1 + r() * 0.5;
      let hi = li * 3, si = li * 2;
      for (let k = 0; k < L.n; k++) {
        if (k % every) continue;
        const hero = r() < L.hero;
        let name = "", kind: Kind | undefined;
        // Close by, nothing tall: a tower right under the camera would loom over the view.
        for (let tries = 0; tries < 12; tries++) {
          name = hero ? pool.heroes[hi++ % pool.heroes.length]! : pool.small[si++ % pool.small.length]!;
          kind = kinds.get(name);
          if (kind && (li > 0 || kind.height * (hero ? L.heroScale[1] : L.smallScale[1]) < NEAR_TALLEST)) break;
          kind = undefined;
        }
        if (!kind) continue;
        const a = turn + k * 2.39996 + (r() - 0.5) * 0.35;
        const d = (li === 0 ? reach : 0) + L.d[0] + r() * (L.d[1] - L.d[0]);
        const [y0, y1] = r() < L.high ? HIGH : L.y;
        const y = y0! + r() * (y1! - y0!);
        let s = hero ? L.heroScale[0] + r() * (L.heroScale[1] - L.heroScale[0]) : L.smallScale[0] + r() * (L.smallScale[1] - L.smallScale[0]);
        // Shards close by stay small (they pass near the camera).
        if (li === 0 && name.startsWith("fi_shard")) s *= 0.55;
        place(kind, a, d, y, s, li);
      }
    });
    mergeStatic(g, { perVertex: islePerVertex() });
    return { g, isles };
  };

  let wanted: ThemeId = theme.id;
  const setTheme = (t: Theme) => {
    wanted = t.id;
    const shown = floats(t);
    root.visible = shown;
    // A world without far isles (the cave) still has its own air.
    if (!shown) {
      mist.lay(t.id, [], center, reach, low);
      return;
    }
    applyFarLook(t.id);
    if (built === t.id) return;
    // A world switched to in the editor, from the cave: fetch the kit first.
    if (!kinds) {
      void loadKinds().then(() => wanted === t.id && setTheme(t));
      return;
    }
    // Another world's islands: free the merged meshes (the materials stay, shared).
    if (content) {
      content.removeFromParent();
      content.traverse((o) => (o as Mesh).geometry?.dispose());
    }
    const made = compose(t.id, kinds);
    content = made.g;
    root.add(content);
    mist.lay(t.id, made.isles, center, reach, low);
    built = t.id;
  };
  setTheme(theme);
  return {
    root,
    /** The mist between the level and the far isles (it stays when the isles don't show). */
    air: mist.banks.mesh,
    setTheme,
    /** The playable island and how far it and its root reach: no mist comes between it and the camera. */
    setIsland(at: Vector3, radius: number) {
      mist.setIsland(at, radius);
    },
    /** The light as the shell has it (0 dusk … 1 day): the windows light up only as it falls. */
    setDay(day: number) {
      windowGlow.value = 1 - smoothstep(day, 0.3, 0.9);
      farDay.value = day;
      // A far island's flattened colour is lit as the air is: dimmer as the light falls.
      farFlat.value = 0.45 + 0.5 * day;
    },
    /** The scene's haze amount (the shell's): far islands are as hazy as the air. */
    setHaze(k: number) {
      farSceneHaze.value = k;
    },
    /** The drift, the waterfalls and the mist (still under reduced motion), seen from `camera`, lit from `sun`. */
    update(t: number, camera: Camera, sun: Vector3) {
      const still = settings().access.reduceMotion;
      farBob.value = still ? 0 : 1;
      if (!still) farClock.value = t;
      mist.update(camera, sun, farClock.value);
    },
  };
}

function smoothstep(x: number, a: number, b: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
