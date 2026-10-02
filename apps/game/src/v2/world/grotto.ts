import { Box3, Group, Raycaster, Vector3, type Material, type Mesh, type MeshStandardNodeMaterial, type Object3D, type WebGPURenderer } from "three/webgpu";
import { attribute, float, mix, normalize, positionLocal, sin, uniform, vec2, vec3 } from "three/tsl";
import { loadKit, partNow } from "./kits";
import { mergeStatic } from "../gfx/mergeStatic";
import { fade } from "../gfx/tslUtil";
import { settings } from "../ui/settings";
import type { WorldDef } from "./worldDefs";

/**
 * The Crystal Caverns' hollow: the island sits inside a grotto. The kit's cave shell (a half dome,
 * open toward +Z, its faces turned inward) stands behind the island as the opening camera sees
 * it, so the island reads as lying deep in a cavern; stalactites hang from its roof and crystal
 * shards drift in the air round the island.
 *
 * The shell is single-sided, so wherever the camera goes round behind it, the wall between it and
 * the island simply isn't drawn. Stalactites on the camera's side draw up into the roof, so none
 * dangle in front of the play. All of it is merged into a few meshes; the shards' slow drift is in
 * their shader (still with reduced motion).
 */

/** The way the play page first looks at an island (play3.ts sets the rig's yaw to this). */
const OPENING_YAW = 0.8;
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Grotto {
  group: Group;
  /** Each frame: where the camera is (the near stalactites hide), and the shards' drift. */
  update(t: number, camera: Vector3): void;
}

export async function buildGrotto(def: WorldDef, renderer: WebGPURenderer): Promise<Grotto | null> {
  const parts = await loadKit("crystal");
  const shellPart = partNow(parts, "cave_shell");
  if (!shellPart) return null;
  const group = new Group();
  group.name = "grotto";
  const { cx, cz, rx, rz } = def.island;
  const R = Math.max(rx, rz);
  const ground = def.heightAt(cx, cz);
  const back = new Vector3(-Math.sin(OPENING_YAW), 0, -Math.cos(OPENING_YAW));
  const lib = (renderer as unknown as { library: { fromMaterial(x: Material): Material } }).library;
  const asNode = (m: Material) => ((m as unknown as { isNodeMaterial?: boolean }).isNodeMaterial ? m.clone() : lib.fromMaterial(m)) as MeshStandardNodeMaterial;
  let seed = Math.round(cx * 31 + cz * 17) + 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ─── The shell: big enough to hold the island's back half, low enough to fill the view below ──
  const box = new Box3().setFromObject(shellPart);
  const size = box.getSize(new Vector3());
  const s = (2.5 * R) / Math.max(1, size.x);
  shellPart.scale.setScalar(s);
  shellPart.rotation.y = OPENING_YAW;
  shellPart.position.set(cx, ground - 0.35 * R, cz).addScaledVector(back, 0.1 * R);
  shellPart.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    // A cave wall doesn't shade the island from the sun (it would put the whole level in shadow).
    m.castShadow = false;
    m.receiveShadow = false;
  });
  group.add(shellPart);
  group.updateMatrixWorld(true);

  // ─── Stalactites: hung where the roof is, in the back half (from inside, looking up) ─────────
  const ray = new Raycaster();
  const roofMeshes: Object3D[] = [];
  shellPart.traverse((o) => ((o as Mesh).isMesh ? roofMeshes.push(o) : null));
  const hanging = new Group();
  const names = ["stalactite_a", "stalactite_b", "stalactite_c", "stalactite_b"];
  const roots: { x: number; y: number; z: number }[] = [];
  for (let tries = 0; roots.length < 22 && tries < 400; tries++) {
    const a = (rnd() - 0.5) * Math.PI * 1.5, d = (0.35 + rnd() * 0.85) * R * 1.15;
    const dir = back.clone().applyAxisAngle(new Vector3(0, 1, 0), a);
    const x = cx + dir.x * d, z = cz + dir.z * d;
    ray.set(new Vector3(x, ground + 2, z), new Vector3(0, 1, 0));
    const hit = ray.intersectObjects(roofMeshes, false)[0];
    if (!hit) continue;
    if (roots.some((r) => Math.hypot(r.x - x, r.z - z) < 3.2)) continue;
    const o = partNow(parts, names[roots.length % names.length]!);
    if (!o) continue;
    o.position.set(x, hit.point.y + 0.6, z);
    o.rotation.y = rnd() * Math.PI * 2;
    o.scale.setScalar(1.6 + rnd() * 2.2);
    o.traverse((c) => ((c as Mesh).isMesh ? (((c as Mesh).castShadow = false), ((c as Mesh).receiveShadow = false)) : null));
    o.userData.root = [x, hit.point.y + 0.6, z];
    hanging.add(o);
    roots.push({ x, y: hit.point.y, z });
  }
  // Each vertex knows its stalactite's root; those on the camera's side draw up into the roof.
  const camera = uniform(new Vector3(cx, ground + 40, cz + 60));
  const centre = vec2(cx, cz);
  const rootOf = (k: number) => (m: Mesh) => {
    for (let p: Object3D | null = m; p; p = p.parent) if (p.userData.root) return (p.userData.root as number[])[k]!;
    return 0;
  };
  const hidden = new Map<Material, Material>();
  const drawUp = (src: Material): Material => {
    let m = hidden.get(src);
    if (m) return m;
    const node = asNode(src);
    const root: N = vec3(attribute("rootX", "float"), attribute("rootY", "float"), attribute("rootZ", "float"));
    const toRoot: N = normalize(root.xz.sub(centre));
    const toCam: N = normalize((camera as N).xz.sub(centre));
    const near: N = fade(-0.15, 0.35, toRoot.dot(toCam));
    node.positionNode = mix(positionLocal, vec3(positionLocal.x, root.y, positionLocal.z), near);
    hidden.set(src, (m = node));
    return m;
  };
  group.add(hanging);
  mergeStatic(hanging, { perVertex: { rootX: rootOf(0), rootY: rootOf(1), rootZ: rootOf(2) }, material: drawUp });

  // ─── Floating shards: round the island's back and sides, drifting slowly ───────────────────
  const clock = uniform(0);
  const shards = new Group();
  const shardNames = ["floating_shard_a", "floating_shard_b"];
  const placed: Vector3[] = [];
  for (let tries = 0; placed.length < 7 && tries < 200; tries++) {
    const a = (rnd() - 0.5) * Math.PI * 1.7, d = (0.95 + rnd() * 0.35) * R;
    const dir = back.clone().applyAxisAngle(new Vector3(0, 1, 0), a);
    const p = new Vector3(cx + dir.x * d, ground + 3 + rnd() * 9, cz + dir.z * d);
    if (placed.some((q) => q.distanceTo(p) < 7)) continue;
    const o = partNow(parts, shardNames[placed.length % 2]!);
    if (!o) continue;
    const sz = new Box3().setFromObject(o).getSize(new Vector3());
    o.scale.setScalar((2.2 + rnd() * 2.2) / Math.max(0.1, sz.x, sz.y, sz.z));
    o.position.copy(p);
    o.rotation.set((rnd() - 0.5) * 0.4, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.4);
    o.userData.phase = rnd() * Math.PI * 2;
    o.traverse((c) => ((c as Mesh).isMesh ? (((c as Mesh).castShadow = false)) : null));
    shards.add(o);
    placed.push(p);
  }
  const drifting = new Map<Material, Material>();
  const drift = (src: Material): Material => {
    let m = drifting.get(src);
    if (m) return m;
    const node = asNode(src);
    const ph: N = attribute("shardPhase", "float");
    const t: N = (clock as N).mul(0.45).add(ph);
    node.positionNode = positionLocal.add(vec3(sin(t.mul(0.7)).mul(0.35), sin(t).mul(0.6), float(0)));
    drifting.set(src, (m = node));
    return m;
  };
  const phaseOf = (m: Mesh) => {
    for (let p: Object3D | null = m; p; p = p.parent) if (p.userData.phase !== undefined) return p.userData.phase as number;
    return 0;
  };
  group.add(shards);
  mergeStatic(shards, { perVertex: { shardPhase: phaseOf }, material: drift });
  // And the shell: a few meshes as it is (one per material).
  mergeStatic(shellPart);

  return {
    group,
    update(t, cam) {
      (camera.value as Vector3).copy(cam);
      if (!settings().access.reduceMotion) clock.value = t;
    },
  };
}
