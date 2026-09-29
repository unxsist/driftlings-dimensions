import { Vector3, type Object3D } from "three/webgpu";
import { FORDS, HOLLOW, MERE, MERE_SIZE, SIZE, TOPSY, TOPSY_SIZE, onTopsyRim, topsyGround, topsyUnder, STREAM, HOLLOW_SIZE, groundHeight, hollowGround, mereGround, onHollowRim, onRim, streamDist, streamWidth, waterLevel } from "@lr/levels2";
import meadowField from "@lr/levels2/baked/meadow-brook.lrf?url";
import hollowField from "@lr/levels2/baked/tumbledown-hollow.lrf?url";
import mereField from "@lr/levels2/baked/lantern-mere.lrf?url";
import mereSpirit from "@lr/levels2/baked/lantern-mere-spirit.lrf?url";
import topsyField from "@lr/levels2/baked/topsy-isle.lrf?url";
import { makeStream } from "./water";
import { Mist } from "./particles";

/** Everything level-specific about how a world looks; the builder does the rest. */
export interface WorldDef {
  fieldUrl: string;
  /** Spirit structures (levels with lanterns). */
  spiritFieldUrl?: string;
  size: [number, number, number];
  heightAt(x: number, z: number): number;
  /** Sun azimuth/elevation (radians) and the default time of day (0 dusk … 1 noon). */
  sun: { az: number; el: number; tod: number };
  /** Trees: x, z, height, rotation, seed. */
  trees: [number, number, number, number, number][];
  /** Rock props: x, z, scale (given a seeded rng and distance to the lemmings' path). */
  rocks(rr: () => number, pathDist: (x: number, z: number) => number): [number, number, number][];
  /** Mushroom clusters: centre x, z and count. */
  mushrooms: [number, number, number][];
  /** No grass here (water, tree trunks…). */
  grassExclude(x: number, y: number, z: number): boolean;
  /** Grass allowed on steep ground here (turf banks). */
  steepGrass(x: number, y: number, z: number): boolean;
  /** Footprint ellipse for fireflies. */
  island: { cx: number; cz: number; rx: number; rz: number };
  /** Moss on up-facing stone, 0..1 (default 0.85). */
  stoneMoss?: number;
  /** Islands you can walk under: the underside's height (the camera can look up at it). */
  underAt?(x: number, z: number): number;
  /** The exit hangs upside down under the island. */
  hangingExit?: boolean;
  /** Level-specific extras (the brook and its waterfall mist). */
  extras?(scene: { add(o: Object3D): void }): { update(dt: number): void };
}

export const MEADOW_DEF: WorldDef = {
  fieldUrl: meadowField,
  size: SIZE,
  heightAt: groundHeight,
  sun: { az: 0.15, el: 0.42, tod: 0.53 },
  trees: [[17, 13, 11, 0.4, 1], [44.5, 29, 6, 2.1, 2], [9, 21, 4.8, 4, 3]],
  rocks(rr, pathDist) {
    const out: [number, number, number][] = [];
    for (let k = 0; k < 26; k++) {
      const [sx, sz] = STREAM[Math.floor(rr() * (STREAM.length - 2))]!;
      const side = rr() < 0.5 ? -1 : 1;
      const x = sx + (rr() - 0.5) * 4, z = sz + side * (1.7 + rr() * 1.2);
      const s = 0.25 + rr() * 0.45, r2 = rr();
      if (pathDist(x, z) >= 1) out.push([x, z, s + r2 * 0]);
    }
    return out;
  },
  mushrooms: [[17.8, 14.2, 7], [16, 12.3, 5], [33.8, 31.2, 6], [39.9, 32.5, 4], [12.5, 30.3, 5], [45.4, 28, 5]],
  grassExclude: (x, _y, z) => streamDist(x, z).d < 1.6 || Math.hypot(x - 17, z - 13) < 0.9,
  // The hedge-banks along the brook grow long grass (open at the two fords).
  steepGrass: (x, _y, z) => Math.abs(streamDist(x, z).d - 2.15) < 0.7 && !FORDS.some(([a, b]) => x > a && x < b),
  island: { cx: 30, cz: 23, rx: 21, rz: 15 },
  extras(scene) {
    const streamPts: Vector3[] = [];
    for (const [x, z] of STREAM.slice(0, -1)) streamPts.push(new Vector3(x, waterLevel(x, z), z));
    const lip = STREAM[STREAM.length - 2]!;
    const lipY = waterLevel(lip[0], lip[1]);
    for (let k = 1; k <= 9; k++) streamPts.push(new Vector3(lip[0] + 1.0 + Math.sqrt(k) * 1.1, lipY - Math.pow(k, 1.8) * 0.5, lip[1] - 0.2 - k * 0.04));
    const edgeT = 0.82;
    scene.add(makeStream(streamPts, (t, p) => (t < edgeT ? streamWidth(p.x, p.z) * 0.8 : 1.15 + (t - edgeT) * 6), edgeT).mesh);
    const mist = new Mist(160, () => {
      const k = Math.random();
      return new Vector3(lip[0] + 2 + k * 3, lipY - k * 16, lip[1] - 0.5);
    });
    scene.add(mist.fx.mesh);
    return { update: (dt) => mist.update(dt) };
  },
};

const HZ = HOLLOW.z;
export const HOLLOW_DEF: WorldDef = {
  fieldUrl: hollowField,
  size: HOLLOW_SIZE,
  heightAt: hollowGround,
  // Later in the afternoon than the meadow: a lower, warmer sun raking along the gully.
  sun: { az: 1.75, el: 0.4, tod: 0.47 },
  // Trees and rocks on the south shelf (out of everyone's way); the high path stays open.
  trees: [[19.5, 25.6, 8, 0.8, 4], [29, 25.2, 6.5, 2.4, 5], [9.5, 25.5, 5.2, 3.7, 6], [41, 25.5, 5.5, 1.3, 7]],
  rocks(rr, pathDist) {
    const out: [number, number, number][] = [];
    for (let k = 0; k < 26; k++) {
      const x = 12 + rr() * 22, z = HZ + 2.8 + rr() * 3.5;
      if (pathDist(x, z) >= 1.6) out.push([x, z, 0.25 + rr() * 0.55]);
    }
    return out;
  },
  mushrooms: [[16.5, 24.6, 6], [30, 26.6, 5], [11, 24.6, 4], [38.8, 15.2, 5], [27, 12.2, 4]],
  // Bare rock where the gully runs; grass on the banks and plateau.
  grassExclude: (x, _y, z) => Math.abs(z - HZ) < 1.2 && x > HOLLOW.gullyStart && x < HOLLOW.wall.x1 + 0.5,
  steepGrass: (x, _y, z) => onHollowRim(x, z),
  // A bare, sun-warmed rock floor so the gully reads as the way through.
  stoneMoss: 0.2,
  island: { cx: 25.5, cz: 20, rx: 21, rz: 10.5 },
};

export const MERE_DEF: WorldDef = {
  fieldUrl: mereField,
  spiritFieldUrl: mereSpirit,
  size: MERE_SIZE,
  heightAt: mereGround,
  // Late gold, turning toward evening: lanterns and spirit glow read best in a lower light.
  sun: { az: 2.1, el: 0.3, tod: 0.4 },
  trees: [[9, 9.5, 6.5, 0.5, 8], [38, 30.5, 8, 2.2, 9], [18.5, 30.5, 5.5, 1.1, 10], [36, 9, 6, 3.1, 11]],
  rocks(rr, pathDist) {
    const out: [number, number, number][] = [];
    for (let k = 0; k < 22; k++) {
      const x = 7 + rr() * 38, z = 6 + rr() * 26;
      if (pathDist(x, z) >= 2.5 && Math.abs(x - MERE.chasm.x) > 4) out.push([x, z, 0.25 + rr() * 0.4]);
    }
    return out;
  },
  mushrooms: [[11, 27.5, 8], [18, 12, 4], [37, 23, 5]],
  grassExclude: (x) => Math.abs(x - MERE.chasm.x) < 3,
  // The rim bank is a hedge of long grass.
  steepGrass: (x, _y, z) => onRim(x, z),
  island: { cx: 26.5, cz: 19, rx: 21, rz: 13.5 },
};

const TZ = TOPSY.z;
export const TOPSY_DEF: WorldDef = {
  fieldUrl: topsyField,
  size: TOPSY_SIZE,
  heightAt: topsyGround,
  underAt: topsyUnder,
  hangingExit: true,
  // Bright late morning: light spills under the island's rim.
  sun: { az: 0.6, el: 0.5, tod: 0.62 },
  trees: [[14.5, 11.5, 7.5, 0.6, 12], [33, 25.8, 6.5, 2.2, 13], [19.5, 25, 5.5, 1.1, 14], [35.5, 11.2, 5.8, 3.1, 15]],
  rocks(rr, pathDist) {
    const out: [number, number, number][] = [];
    for (let k = 0; k < 18; k++) {
      const x = 11 + rr() * 26, z = 9 + rr() * 18;
      if (pathDist(x, z) >= 2.2 && Math.abs(z - TZ) > 2.5) out.push([x, z, 0.25 + rr() * 0.4]);
    }
    return out;
  },
  mushrooms: [[20, 13, 6], [30, 23.5, 5], [12, 24, 4]],
  grassExclude: () => false,
  steepGrass: (x, _y, z) => onTopsyRim(x, z),
  island: { cx: 24, cz: 18, rx: 16, rz: 10 },
};

export const WORLD_DEFS: Record<string, WorldDef> = { "v2-meadow-brook": MEADOW_DEF, "v2-tumbledown-hollow": HOLLOW_DEF, "v2-lantern-mere": MERE_DEF, "v2-topsy-isle": TOPSY_DEF };
