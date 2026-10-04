import { Box3, Group, Vector3, type Mesh, type Object3D } from "three/webgpu";
import { loadModel } from "../gfx/assets";
import { mergeStatic } from "../gfx/mergeStatic";
import { FAR_ISLES, farIsle, islePerVertex, kindsOf } from "../world/backdrop";
import { farClock, farFalls, farRecede, farSolid, farTints, farWindows, windowGlow } from "../world/farIsleLook";
import type { ThemeId } from "../world/theme";

/**
 * Neighbours: a few of the far islands (world/backdrop.ts) floating by each world on the galaxy
 * map, below and behind its level islands: the Meadow's castle village and windmill hamlet, the
 * Cloud Sea's marble temple and spire, the Mushroom Forest's dark wooded isles with lit windows
 * (docs/art/ref/map-world-cluster.png: neighbouring isles in the background). Scenery, not levels.
 * Places are from each world's middle; `s` scales the kit (a castle village is 26 across).
 */
const NEIGHBOURS: Partial<Record<ThemeId, { kind: string; at: [number, number, number]; s: number }[]>> = {
  // In the open sky right of the Meadow's islands, a little below them.
  meadow: [{ kind: "fi_castle", at: [22, -6, -2], s: 0.38 }],
  cloud: [
    { kind: "fi_temple", at: [-20, -6, -6], s: 0.4 },
    { kind: "fi_spire", at: [21, -9, -4], s: 0.36 },
  ],
  mushroom: [{ kind: "fi_forest", at: [19, -7, -12], s: 0.42 }],
};

/** Shards drifting everywhere between the worlds (the galaxy sheet's floating rock bits). */
const SHARDS = 26;

/**
 * Puts each world's neighbours under its group (so they ride its swell), turned to the galaxy
 * camera's resting side (`facing`, an angle round y as atan2(z, x)), and shards about the map.
 * Returns the frame's update, and each neighbour's box in the galaxy (to frame the map and keep tags off).
 */
export async function addNeighbours(worlds: { id: string; group: Object3D }[], scene: Object3D, facing: number) {
  const boxes: Box3[] = [];
  const kinds = kindsOf(await loadModel(FAR_ISLES));
  const windows = farWindows(), falls = farFalls();
  // The galaxy is a sunset: windows a little lit. Its own clouds and haze set the depth here, so the
  // neighbours keep their colour (none of the levels' receding into the air).
  windowGlow.value = 0.45;
  farRecede.value = 0;
  let seed = 5;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let phase = 0;
  for (const w of worlds) {
    const list = NEIGHBOURS[w.id as ThemeId];
    if (!list) continue;
    const mats = { solid: farSolid(farTints(w.id as ThemeId)), window: windows, fall: falls };
    const g = new Group();
    for (const n of list) {
      const kind = kinds.get(n.kind);
      if (!kind) continue;
      const isle = farIsle(kind, mats, new Vector3(...n.at), n.s, facing, (phase = (phase + 0.618) % 1), r);
      g.add(isle);
      g.updateMatrixWorld(true);
      // Its box: rock and buildings, not the water pouring off (that fades into the haze far below).
      const box = new Box3();
      for (const c of isle.children) if ((c as Mesh).material !== falls) box.expandByObject(c);
      boxes.push(box.translate(w.group.position));
    }
    mergeStatic(g, { perVertex: islePerVertex(w.group.position) });
    w.group.add(g);
  }
  // The shards: bare rock (the Meadow's colours), at every depth round the map.
  const shardMats = { solid: farSolid(farTints("meadow")), window: windows, fall: falls };
  const g = new Group();
  for (let k = 0; k < SHARDS; k++) {
    const kind = kinds.get(k % 3 ? "fi_shard" : "fi_shards");
    if (!kind) continue;
    const a = r() * Math.PI * 2, d = 20 + Math.sqrt(r()) * 70;
    const at = new Vector3(-3 + Math.cos(a) * d, -10 + r() * 30, -16 + Math.sin(a) * d * 0.8);
    g.add(farIsle(kind, shardMats, at, 0.25 + r() * 0.35, facing, (phase = (phase + 0.618) % 1), r));
  }
  // Far beyond the worlds, small islands drifting low over the cloud sea, hazy with distance
  // (the galaxy goes on past the map).
  const FAR = ["fi_pines", "fi_hut", "fi_watch", "fi_windmill", "fi_rock_tree", "fi_forest", "fi_spire", "fi_palms", "fi_lighthouse", "fi_temple", "fi_pines", "fi_hut"];
  FAR.forEach((name, k) => {
    const kind = kinds.get(name);
    if (!kind) return;
    // Round the far side and the flanks (the near side is under the camera).
    const a = Math.PI * (1.02 + (k / FAR.length) * 0.96) + (r() - 0.5) * 0.12;
    const d = 115 + r() * 55;
    const at = new Vector3(-3 + Math.cos(a) * d, -12 + r() * 9, -16 + Math.sin(a) * d * 0.85);
    g.add(farIsle(kind, shardMats, at, 0.3 + r() * 0.16, facing, (phase = (phase + 0.618) % 1), r));
  });
  mergeStatic(g, { perVertex: islePerVertex() });
  scene.add(g);
  return {
    boxes,
    /** Their drift and waterfalls run on the galaxy's clock (which stands still for reduced motion). */
    update(t: number) {
      farClock.value = t;
    },
  };
}
