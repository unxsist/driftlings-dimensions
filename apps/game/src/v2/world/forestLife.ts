import { Box3, BufferGeometry, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type Material, type Mesh, type Object3D } from "three/webgpu";
import { GlowParticles } from "./particles";
import { loadKit, partNow } from "./kits";
import { settings } from "../ui/settings";
import type { WorldDef } from "./worldDefs";

/**
 * The Mushroom forest's small life: frogs puffing out their glowing throats (one on the village
 * pond's big pad), snails creeping round the undergrowth, moths with glowing wings looping round
 * the giant caps and the village, and spores drifting down from the caps' gills. Everything holds
 * still while motion is reduced. A handful of draw calls: the frogs and snails are a few small
 * meshes, the moths three instanced meshes, the spores one particle mesh.
 */
export interface ForestLife {
  group: Group;
  update(t: number, dt: number): void;
}

/**
 * Where the frogs and snails will be, chosen before the grass grows: each gets a little clearing
 * (`clearings`), so they aren't lost in it.
 */
export interface LifePlan {
  frogs: { at: Vector3; yaw: number; s: number }[];
  snails: { home: Vector3; r: number }[];
  clearings: { x: number; z: number; r: number; k?: number }[];
}

interface Frog { body: Object3D; sac: Object3D; base: number; period: number; phase: number }
interface Snail { o: Object3D; home: Vector3; r: number; speed: number; phase: number; dir: number; base: number }
interface Moth { c: Vector3; r: number; y: number; speed: number; phase: number }

const MOTHS = 9;
const SPORES = 220;

const seeded = (def: WorldDef) => {
  let seed = Math.round(def.island.cx * 53 + def.island.cz * 29) + 5;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
};

/** Choose the frogs' and snails' spots: off the paths, on level land, clear of the giants and of `avoid` (the village). */
export function planForestLife(def: WorldDef, pathDist: (x: number, z: number) => number, frogSpots: { at: Vector3; yaw: number }[], avoid: { x: number; z: number; r: number }[] = []): LifePlan {
  const { cx, cz, rx, rz } = def.island;
  const rnd = seeded(def);
  const plan: LifePlan = { frogs: frogSpots.map((f) => ({ ...f, s: 1.5 })), snails: [], clearings: [] };
  const spot = (minPath: number, flatR: number) => {
    for (let tries = 0; tries < 400; tries++) {
      const x = cx + (rnd() * 2 - 1) * rx, z = cz + (rnd() * 2 - 1) * rz;
      if (def.onLand && !def.onLand(x, z)) continue;
      if (pathDist(x, z) < minPath) continue;
      if (def.trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 2.2)) continue;
      if ([...avoid, ...plan.clearings].some((a) => Math.hypot(a.x - x, a.z - z) < a.r + flatR + 0.3)) continue;
      const h = def.heightAt(x, z);
      if ([[flatR, 0], [-flatR, 0], [0, flatR], [0, -flatR]].some(([dx, dz]) => (def.onLand && !def.onLand(x + dx!, z + dz!)) || Math.abs(def.heightAt(x + dx!, z + dz!) - h) > 0.25)) continue;
      return new Vector3(x, h, z);
    }
    return null;
  };
  for (let k = plan.frogs.length; k < 3; k++) {
    const p = spot(1.6, 0.5);
    if (!p) continue;
    plan.frogs.push({ at: p.setY(p.y - 0.02), yaw: rnd() * Math.PI * 2, s: 1.7 + rnd() * 0.3 });
    plan.clearings.push({ x: p.x, z: p.z, r: 0.55, k: 0.25 });
  }
  const n = settings().graphics.preset === "low" ? 2 : 3;
  for (let k = 0; k < n; k++) {
    const r = 0.5 + rnd() * 0.3;
    const p = spot(2.2, r + 0.4);
    if (!p) continue;
    plan.snails.push({ home: p, r });
    plan.clearings.push({ x: p.x, z: p.z, r: r + 0.45, k: 0.3 });
  }
  return plan;
}

export async function buildForestLife(def: WorldDef, plan: LifePlan): Promise<ForestLife | null> {
  const parts = await loadKit("mushroom");
  if (!parts.has("frog")) return null;
  const group = new Group();
  group.name = "forest-life";
  // It all moves: never merged into the island's batches.
  group.userData.dynamic = true;
  const rnd = seeded(def);
  const preset = settings().graphics.preset;
  const low = preset === "low", mid = preset === "medium";

  // ─── Frogs: on the pond's pad, and a couple in the grass ────────────────────────────────────
  const frogs: Frog[] = [];
  const addFrog = (at: Vector3, yaw: number, s: number) => {
    const body = partNow(parts, "frog"), sacSrc = partNow(parts, "frog_sac");
    if (!body || !sacSrc) return;
    // The throat puffs about its own middle: hang it in a holder there.
    const c = new Box3().setFromObject(sacSrc).getCenter(new Vector3());
    const sac = new Group();
    sac.position.copy(c);
    sacSrc.position.copy(c).negate();
    sac.add(sacSrc);
    body.add(sac);
    body.position.copy(at);
    body.rotation.y = yaw;
    body.scale.setScalar(s);
    body.traverse((m) => ((m as Mesh).isMesh ? ((m as Mesh).castShadow = false) : null));
    group.add(body);
    frogs.push({ body, sac, base: s, period: 3.2 + rnd() * 3, phase: rnd() * 10 });
  };
  for (const f of plan.frogs) addFrog(f.at, f.yaw, f.s);

  // ─── Snails: slow circles through the undergrowth ───────────────────────────────────────────
  const snails: Snail[] = [];
  for (const { home, r } of plan.snails) {
    const o = partNow(parts, "snail");
    if (!o) continue;
    const s = 2.1 + rnd() * 0.4;
    o.scale.setScalar(s);
    o.traverse((m) => ((m as Mesh).isMesh ? ((m as Mesh).castShadow = false) : null));
    group.add(o);
    snails.push({ o, home, r, speed: 0.07 + rnd() * 0.04, phase: rnd() * Math.PI * 2, dir: rnd() < 0.5 ? -1 : 1, base: s });
  }

  // ─── Moths: three instanced meshes (body, left and right wing) ──────────────────────────────
  const centres: Vector3[] = def.trees.map(([x, z, h]) => new Vector3(x, def.heightAt(x, z) + Math.min(h, 7) * 0.62, z));
  const moths: Moth[] = [];
  const nMoths = Math.min(centres.length ? (low ? 4 : MOTHS) : 0, MOTHS);
  for (let k = 0; k < nMoths; k++) {
    const c = centres[Math.floor(rnd() * centres.length)]!;
    moths.push({ c, r: 1.6 + rnd() * 1.4, y: -0.8 - rnd() * 1.6, speed: (0.45 + rnd() * 0.35) * (rnd() < 0.5 ? -1 : 1), phase: rnd() * 10 });
  }
  const bodySrc = parts.get("moth_body") as Mesh | undefined, wingSrc = parts.get("moth_wing") as Mesh | undefined;
  const meshOf = (o: Object3D | undefined) => {
    let m: Mesh | null = null;
    o?.traverse((x) => (!m && (x as Mesh).isMesh ? (m = x as Mesh) : null));
    return m as Mesh | null;
  };
  const bm = meshOf(bodySrc), wm = meshOf(wingSrc);
  let mothMeshes: [InstancedMesh, InstancedMesh, InstancedMesh] | null = null;
  if (moths.length && bm && wm) {
    const mirrored = wm.geometry.clone().scale(-1, 1, 1);
    flipWinding(mirrored);
    const make = (g: BufferGeometry, mat: Material | Material[]) => {
      const im = new InstancedMesh(g, mat as Material, moths.length);
      im.frustumCulled = false;
      im.castShadow = false;
      im.userData.dynamic = true;
      group.add(im);
      return im;
    };
    mothMeshes = [make(bm.geometry.clone(), bm.material), make(wm.geometry.clone(), wm.material), make(mirrored, wm.material)];
  }

  // ─── Spores: drifting down from the caps' gills, fading in and out ──────────────────────────
  const nSpores = centres.length ? Math.round(SPORES * (low ? 0.35 : mid ? 0.65 : 1)) : 0;
  const spores = nSpores ? new GlowParticles(nSpores) : null;
  const life = new Float32Array(nSpores), span = new Float32Array(nSpores), drift = new Float32Array(nSpores * 3), tint = new Float32Array(nSpores * 3);
  const TINTS = [[1.4, 0.45, 1.2], [0.45, 1.4, 1.3], [1.5, 1.1, 0.4], [0.9, 0.6, 1.5]];
  const respawn = (i: number, fresh: boolean) => {
    const c = centres[Math.floor(rnd() * centres.length)]!;
    const a = rnd() * Math.PI * 2, d = 0.4 + Math.sqrt(rnd()) * 2.4;
    spores!.pos.set([c.x + Math.cos(a) * d, c.y - rnd() * 0.6, c.z + Math.sin(a) * d, 0.05 + rnd() * 0.05], i * 4);
    drift.set([(rnd() - 0.5) * 0.25, -0.08 - rnd() * 0.12, (rnd() - 0.5) * 0.25], i * 3);
    tint.set(TINTS[Math.floor(rnd() * TINTS.length)]!, i * 3);
    span[i] = 6 + rnd() * 5;
    life[i] = fresh ? rnd() * span[i]! : 0;
  };
  if (spores) {
    for (let i = 0; i < nSpores; i++) respawn(i, true);
    spores.mesh.userData.dynamic = true;
    group.add(spores.mesh);
  }

  const m4 = new Matrix4(), side = new Matrix4(), wingM = new Matrix4(), q = new Quaternion(), qw = new Quaternion(), pos = new Vector3(), sc = new Vector3();
  const axisX = new Vector3(1, 0, 0), axisY = new Vector3(0, 1, 0), axisZ = new Vector3(0, 0, 1);
  const placeMoths = (t: number, still: boolean) => {
    if (!mothMeshes) return;
    const [mb, ml, mr] = mothMeshes;
    moths.forEach((m, i) => {
      const th = (still ? 0 : t) * m.speed + m.phase;
      pos.set(m.c.x + Math.cos(th) * m.r, m.c.y + m.y + Math.sin(th * 2.3) * 0.35 + Math.sin(t * 3.1 + m.phase) * 0.05, m.c.z + Math.sin(th) * m.r * 0.8);
      // Heading along the loop (the moth's head is +Z), banking into the turn.
      const dx = -Math.sin(th) * m.speed, dz = Math.cos(th) * 0.8 * m.speed;
      q.setFromAxisAngle(axisY, Math.atan2(dx, dz)).multiply(qw.setFromAxisAngle(axisX, -0.25));
      sc.setScalar(1.7);
      m4.compose(pos, q, sc);
      mb.setMatrixAt(i, m4);
      const flap = still ? 0.5 : 0.25 + Math.sin(t * 15 + m.phase * 7) * 0.75;
      wingM.makeRotationAxis(axisZ, flap);
      ml.setMatrixAt(i, side.copy(m4).multiply(wingM));
      wingM.makeRotationAxis(axisZ, -flap);
      mr.setMatrixAt(i, side.copy(m4).multiply(wingM));
    });
    for (const im of mothMeshes) im.instanceMatrix.needsUpdate = true;
  };
  placeMoths(0, true);
  const placeSnails = (t: number) => {
    for (const s of snails) {
      const th = t * s.speed * s.dir / s.r + s.phase;
      const x = s.home.x + Math.cos(th) * s.r, z = s.home.z + Math.sin(th) * s.r;
      s.o.position.set(x, def.heightAt(x, z) - 0.02, z);
      // Facing along the circle (the snail's head is +Z).
      s.o.rotation.y = Math.atan2(-Math.sin(th) * s.dir, Math.cos(th) * s.dir);
      s.o.scale.set(s.base, s.base, s.base * (1 + 0.06 * Math.sin(t * 2.2 + s.phase)));
    }
  };
  placeSnails(0);

  return {
    group,
    update(t, dt) {
      const still = settings().access.reduceMotion;
      for (const f of frogs) {
        const u = still ? 99 : (t + f.phase) % f.period;
        // Two quick puffs, then a rest; the body breathes.
        const puff = u < 1.3 ? Math.max(0, Math.sin((u / 0.65) * Math.PI)) : 0;
        const k = 0.45 + puff * 0.9;
        f.sac.scale.set(k, k * 0.92, k);
        f.body.scale.set(f.base, f.base * (1 + (still ? 0 : 0.02 * Math.sin(t * 2.4 + f.phase))), f.base);
      }
      if (still) return;
      placeSnails(t);
      placeMoths(t, false);
      if (spores) {
        const P = spores.pos, C = spores.col;
        for (let i = 0; i < nSpores; i++) {
          life[i]! += dt;
          if (life[i]! > span[i]!) respawn(i, false);
          const l = life[i]! / span[i]!;
          P[i * 4] = P[i * 4]! + (drift[i * 3]! + Math.sin(t * 0.7 + i) * 0.05) * dt;
          P[i * 4 + 1] = P[i * 4 + 1]! + drift[i * 3 + 1]! * dt;
          P[i * 4 + 2] = P[i * 4 + 2]! + (drift[i * 3 + 2]! + Math.cos(t * 0.6 + i * 1.3) * 0.05) * dt;
          const a = Math.sin(l * Math.PI) * (0.6 + 0.4 * Math.sin(t * 2.3 + i * 3.1));
          C[i * 4] = tint[i * 3]! * a;
          C[i * 4 + 1] = tint[i * 3 + 1]! * a;
          C[i * 4 + 2] = tint[i * 3 + 2]! * a;
          C[i * 4 + 3] = a;
        }
        spores.commit();
      }
    },
  };
}

/** Reverse a geometry's triangle winding (after mirroring it). */
function flipWinding(g: BufferGeometry) {
  const idx = g.index;
  if (!idx) return;
  const a = idx.array as unknown as number[];
  for (let i = 0; i < a.length; i += 3) {
    const t = a[i + 1]!;
    a[i + 1] = a[i + 2]!;
    a[i + 2] = t;
  }
  idx.needsUpdate = true;
  const n = g.getAttribute("normal");
  if (n) {
    for (let i = 0; i < n.count; i++) n.setX(i, -n.getX(i));
    n.needsUpdate = true;
  }
}
