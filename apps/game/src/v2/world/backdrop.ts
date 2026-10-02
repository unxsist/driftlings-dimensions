import { Group, Mesh, PlaneGeometry, Vector3, type Material, type Object3D } from "three/webgpu";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { loadModel } from "../gfx/assets";
import { mergeStatic } from "../gfx/mergeStatic";
import { settings } from "../ui/settings";
import { applyFarLook, FAR_LOOK, farBob, farClock, farFalls, farSolid, farWindows, windowGlow } from "./farIsleLook";
import type { Theme, ThemeId } from "./theme";

/** The far islands kit (tools/blender/props_farisles.py). */
export const FAR_ISLES = "/assets/farisles.glb";

/** Which islands float round each open-sky world: the big ones, and the small far ones. */
const POOLS: Partial<Record<ThemeId, { heroes: string[]; small: string[] }>> = {
  meadow: {
    heroes: ["fi_castle", "fi_windmill", "fi_forest", "fi_castle", "fi_spire", "fi_windmill", "fi_forest", "fi_castle", "fi_windmill", "fi_temple"],
    small: ["fi_hut", "fi_pines", "fi_watch", "fi_rock_tree", "fi_shards", "fi_hut", "fi_shard", "fi_watch", "fi_pines", "fi_shards"],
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
  { n: 22, d: [6, 90], y: [-30, -12], high: 0, hero: 0.3, heroScale: [0.75, 1.0], smallScale: [1.5, 2.3] },
  { n: 20, d: [130, 250], y: [-28, -6], high: 0.1, hero: 0.7, heroScale: [1.3, 1.75], smallScale: [2.5, 3.3] },
  { n: 34, d: [260, 450], y: [-30, -14], high: 0.08, hero: 0.35, heroScale: [1.5, 2.0], smallScale: [2.8, 4.0] },
  { n: 16, d: [460, 640], y: [-26, 0], high: 0.4, hero: 0.25, heroScale: [1.8, 2.3], smallScale: [3.4, 5.0] },
] as const;
/** Where the higher share floats (above the backdrop's middle). */
const HIGH = [8, 40];

/** A small deterministic random (the backdrop looks the same every visit). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** One island of the kit: its rock and buildings, its windows, its waterfall lips. */
interface Kind {
  solid: Mesh;
  window?: Mesh;
  falls: { at: Vector3; width: number }[];
  /** How deep its roots hang (kit units), for the waterfalls' length. */
  depth: number;
}

function kindsOf(kit: GLTF): Map<string, Kind> {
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
    });
  }
  return kinds;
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
export async function makeBackdrop(center: Vector3, theme: Theme, size: [number, number, number]) {
  const kit = await loadModel(FAR_ISLES);
  const kinds = kindsOf(kit);
  const solidMat = farSolid(), windowMat = farWindows(), fallMat = farFalls();
  const root = new Group();
  root.name = "backdrop";
  /** The island's own reach from the middle: the near layer starts past it. */
  const reach = Math.hypot(size[0], size[2]) / 2;
  let built: ThemeId | null = null;
  let content: Group | null = null;

  const compose = (id: ThemeId) => {
    const pool = POOLS[id]!;
    const g = new Group();
    const r = rng(91);
    let hi = 0, si = 0, phase = 0;
    const put = (src: Mesh, mat: Material, parent: Object3D) => {
      const m = new Mesh(src.geometry, mat);
      m.castShadow = m.receiveShadow = false;
      m.userData.phase = parent.userData.phase;
      parent.add(m);
    };
    LAYERS.forEach((L, li) => {
      // Spread evenly round the circle (golden angle), each layer turned from the last.
      const turn = li * 1.1 + r() * 0.5;
      for (let k = 0; k < L.n; k++) {
        const hero = r() < L.hero;
        const name = hero ? pool.heroes[hi++ % pool.heroes.length]! : pool.small[si++ % pool.small.length]!;
        const kind = kinds.get(name);
        if (!kind) continue;
        const a = turn + k * 2.39996 + (r() - 0.5) * 0.35;
        const d = (li === 0 ? reach : 0) + L.d[0] + r() * (L.d[1] - L.d[0]);
        const [y0, y1] = r() < L.high ? HIGH : L.y;
        const y = y0! + r() * (y1! - y0!);
        const s = hero ? L.heroScale[0] + r() * (L.heroScale[1] - L.heroScale[0]) : L.smallScale[0] + r() * (L.smallScale[1] - L.smallScale[0]);
        const isle = new Group();
        isle.position.set(center.x + Math.cos(a) * d, center.y + y, center.z + Math.sin(a) * d);
        isle.scale.setScalar(s);
        // Turn it so its first waterfall pours off the side facing the level (the side we see).
        const towardMiddle = Math.atan2(-Math.sin(a), -Math.cos(a));
        const lip = kind.falls[0];
        const lipAngle = lip ? Math.atan2(lip.at.z, lip.at.x) : 0;
        // A yaw θ turns local (x, z) at angle φ to angle φ - θ.
        isle.rotation.y = lip ? lipAngle - towardMiddle + (r() - 0.5) * 0.9 : r() * Math.PI * 2;
        isle.userData.phase = (phase = (phase + 0.618034) % 1);
        put(kind.solid, solidMat, isle);
        if (kind.window) put(kind.window, windowMat, isle);
        for (const f of kind.falls) {
          const len = kind.depth * (1.1 + r() * 0.6);
          const geo = new PlaneGeometry(f.width, len, 1, 1);
          geo.translate(0, -len / 2, 0);
          const fall = new Mesh(geo, fallMat);
          fall.position.copy(f.at);
          // Square on to the level (a plane's normal at local angle π/2 - ψ, then the island's yaw).
          fall.rotation.y = Math.PI / 2 - isle.rotation.y - towardMiddle;
          fall.userData.phase = isle.userData.phase;
          fall.renderOrder = 3;
          isle.add(fall);
        }
        g.add(isle);
      }
    });
    mergeStatic(g, { perVertex: { phase: (m) => m.userData.phase ?? 0 } });
    return g;
  };

  const setTheme = (t: Theme) => {
    const shown = !!POOLS[t.id] && !!FAR_LOOK[t.id];
    root.visible = shown;
    if (!shown) return;
    applyFarLook(t.id);
    if (built === t.id) return;
    // Another world's islands: free the merged meshes (the materials stay, shared).
    if (content) {
      content.removeFromParent();
      content.traverse((o) => (o as Mesh).geometry?.dispose());
    }
    content = compose(t.id);
    root.add(content);
    built = t.id;
  };
  setTheme(theme);
  return {
    root,
    setTheme,
    /** The light as the shell has it (0 dusk … 1 day): the windows light up as it falls. */
    setDay(day: number) {
      windowGlow.value = 0.22 + 0.78 * (1 - smoothstep(day, 0.15, 0.8));
    },
    /** The drift and the waterfalls (still under reduced motion). */
    update(t: number) {
      const still = settings().access.reduceMotion;
      farBob.value = still ? 0 : 1;
      if (!still) farClock.value = t;
    },
  };
}

function smoothstep(x: number, a: number, b: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
