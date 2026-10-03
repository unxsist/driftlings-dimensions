import { Box3, Raycaster, Vector3, type Object3D } from "three/webgpu";
import type { Perch } from "./air";
import type { Roost } from "./air";
import type { Clearing } from "./field";

/**
 * What the island's props offer its critters, noted as the dressing places them (before they're
 * merged away): perches for birds (posts, ridges, rocks, pillar tops, treetops), roof ridges for
 * a cat, hives for bees, chimneys for smoke, lights for moths, mushroom caps and crystal sides
 * for bats and glow-worms, and the props' footprints for walkers to keep out of.
 */
export interface Features {
  perches: Perch[];
  ridges: { x: number; y: number; z: number; yaw: number }[];
  hives: Vector3[];
  chimneys: Vector3[];
  lights: Vector3[];
  caps: { x: number; z: number; top: number; under: number; r: number }[];
  roosts: Roost[];
  obstacles: Clearing[];
  /** Where big things stand (trees, giant crystals): a quiet corner beside one suits a sleeping fox. */
  trunks: { x: number; z: number; r: number }[];
}

export function noFeatures(): Features {
  return { perches: [], ridges: [], hives: [], chimneys: [], lights: [], caps: [], roosts: [], obstacles: [], trunks: [] };
}

const ray = new Raycaster();
const down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
const box = new Box3(), size = new Vector3(), ctr = new Vector3(), tmp = new Vector3();

/** Where a ray from (x, y, z) along dir first meets the object (null if it misses). */
function hit(o: Object3D, x: number, y: number, z: number, dir: Vector3): Vector3 | null {
  ray.set(tmp.set(x, y, z), dir);
  ray.far = 60;
  return ray.intersectObject(o, true)[0]?.point.clone() ?? null;
}

/** The top of the object straight down at (x, z) (its bounding top if the ray misses). */
function topAt(o: Object3D, x: number, z: number, fallback: number): number {
  return hit(o, x, fallback + 20, z, down)?.y ?? fallback;
}

/**
 * Note what a placed prop offers (`name`: its kit part; `hub`: the kit's chimney marker, for a
 * cottage). The prop must be placed (position, rotation, scale) but needn't be in the scene.
 */
export function surveyProp(into: Features, name: string, o: Object3D, hub?: Vector3) {
  o.updateMatrixWorld(true);
  box.setFromObject(o);
  if (box.isEmpty()) return;
  box.getSize(size);
  box.getCenter(ctr);
  const r = Math.max(size.x, size.z) / 2;
  const x = o.position.x, z = o.position.z, base = o.position.y;
  const perch = (px: number, pz: number, low: boolean) => into.perches.push({ x: px, y: topAt(o, px, pz, box.max.y), z: pz, low });
  if (/^(boulder|moss_rock)/.test(name)) {
    perch(x, z, true);
    into.obstacles.push({ x, z, r: r * 0.85 + 0.15 });
  } else if (/^beehive/.test(name)) {
    into.hives.push(new Vector3(x, box.max.y, z));
    perch(x, z, true);
    into.obstacles.push({ x, z, r: r + 0.3 });
  } else if (name === "sheep") {
    perch(x, z, true);
    into.obstacles.push({ x, z, r: r + 0.2 });
  } else if (name === "fence") {
    // The posts' tops (at ±1 along the fence, in the kit's own units).
    for (const s of [-1, 1]) {
      tmp.set(s, 0, 0).applyMatrix4(o.matrixWorld);
      perch(tmp.x, tmp.z, true);
    }
  } else if (name === "cottage") {
    // The roof ridge runs along the cottage's length: perches on it, and a cat's seat.
    for (const s of [-0.55, 0.15, 0.6]) {
      tmp.set(s, 0, 0).applyMatrix4(o.matrixWorld);
      const y = topAt(o, tmp.x, tmp.z, box.max.y);
      into.perches.push({ x: tmp.x, y, z: tmp.z, low: false });
      if (s === 0.15) into.ridges.push({ x: tmp.x, y, z: tmp.z, yaw: o.rotation.y });
    }
    if (hub) into.chimneys.push(hub.clone().applyMatrix4(o.matrixWorld));
    into.obstacles.push({ x, z, r: r + 0.4 });
  } else if (/^(pillar|arch|steps|rune_pedestal|bird_nest|wind_chime|banner|sail)/.test(name)) {
    perch(ctr.x, ctr.z, base + 1.4 > box.max.y);
    into.obstacles.push({ x, z, r: r * 0.8 + 0.2 });
  } else if (/^(palm|lighthouse)/.test(name)) {
    // A gull's lookout: the palm's crown, the lighthouse's top.
    into.perches.push({ x, y: topAt(o, x, z, box.max.y), z, low: false });
    into.trunks.push({ x, z, r: 0.5 });
    into.obstacles.push({ x, z, r: name === "lighthouse" ? r + 0.3 : 0.8 });
  } else if (/^(parasol|rowboat|sandcastle|tiki_lantern|driftwood|tidepool_rocks)/.test(name)) {
    perch(ctr.x, ctr.z, true);
    if (name === "tiki_lantern") into.lights.push(new Vector3(ctr.x, box.max.y + 0.1, ctr.z));
    into.obstacles.push({ x, z, r: r * 0.85 + 0.2 });
  } else if (/^(coral|shells|starfish|crab|dune_grass)/.test(name)) {
    into.obstacles.push({ x, z, r: r * 0.8 + 0.1 });
  } else if (name === "windmill_body") {
    perch(x, z, false);
    into.obstacles.push({ x, z, r: r + 0.3 });
  } else if (/^(crystal_cluster|glow_mushrooms|glow_plants|shelf_fungi|lantern_post|lantern_string|spirit_post|geode|glow_moss)/.test(name)) {
    into.lights.push(new Vector3(ctr.x, box.max.y + 0.1, ctr.z));
    into.obstacles.push({ x, z, r: r * 0.8 + 0.15 });
  } else if (/^(crystal_giant|stalagmite)/.test(name)) {
    into.lights.push(new Vector3(ctr.x, base + size.y * 0.5, ctr.z));
    into.trunks.push({ x, z, r });
    into.obstacles.push({ x, z, r: r * 0.8 + 0.2 });
    // Bats cling to the big crystals' sides, facing in.
    if (name === "crystal_giant") {
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + x;
        const dx = Math.cos(a), dz = Math.sin(a);
        const h = hit(o, ctr.x + dx * (r + 2), base + size.y * (0.45 + k * 0.08), ctr.z + dz * (r + 2), tmp.set(-dx, 0, -dz).normalize().clone());
        if (h) into.roosts.push({ p: h.add(new Vector3(dx * 0.05, 0, dz * 0.05)), hang: false, yaw: Math.atan2(-dx, -dz) });
      }
    }
  } else if (/^(giant_mushroom|mushroom_house)/.test(name)) {
    // Under the cap: where bats hang and glow-worms dangle; on top: where spores puff from.
    const under: number[] = [];
    for (let k = 0; k < 4; k++) {
      const a = k * (Math.PI / 2) + 0.4, rr = r * 0.62;
      const px = ctr.x + Math.cos(a) * rr, pz = ctr.z + Math.sin(a) * rr;
      const h = hit(o, px, base + 0.3, pz, up);
      if (h && h.y > base + 0.8) {
        under.push(h.y);
        into.roosts.push({ p: new Vector3(px, h.y - 0.05, pz), hang: true, yaw: a });
      }
    }
    into.caps.push({ x: ctr.x, z: ctr.z, top: box.max.y, under: under.length ? Math.min(...under) : box.max.y - size.y * 0.3, r: r * 0.8 });
    into.trunks.push({ x, z, r: r * 0.4 });
    into.obstacles.push({ x, z, r: r * 0.45 + 0.3 });
  }
}

/** A tree (an oak): a perch on top of its crown, and its trunk to keep clear of. */
export function surveyTree(into: Features, tree: Object3D, x: number, z: number) {
  tree.updateMatrixWorld(true);
  box.setFromObject(tree);
  if (box.isEmpty()) return;
  into.perches.push({ x, y: topAt(tree, x, z, box.max.y), z, low: false });
  into.trunks.push({ x, z, r: 0.6 });
  into.obstacles.push({ x, z, r: 0.9 });
}
