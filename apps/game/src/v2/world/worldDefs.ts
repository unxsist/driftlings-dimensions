import { Vector3, type Object3D } from "three/webgpu";
import { ECHO, ECHO_SIZE, HOLLOW, RIDGE, SIZE, STREAM, HOLLOW_SIZE, echoGround, groundHeight, hollowGround, streamDist, waterLevel } from "@lr/levels2";
import meadowField from "@lr/levels2/baked/meadow-brook.lrf?url";
import hollowField from "@lr/levels2/baked/tumbledown-hollow.lrf?url";
import echoNowField from "@lr/levels2/baked/echo-mere.lrf?url";
import echoEchoField from "@lr/levels2/baked/echo-mere-echo.lrf?url";
import { makeStream } from "./water";
import { Mist } from "./particles";

/** Everything level-specific about how a world looks; the builder does the rest. */
export interface WorldDef {
  fieldUrl: string;
  /** The echo phase's terrain (levels with phases). */
  echoFieldUrl?: string;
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
  steepGrass: (x, _y, z) => Math.abs(z - RIDGE.z) < 2.2 && x > RIDGE.ax - 2 && x < RIDGE.bx + 2,
  island: { cx: 30, cz: 23, rx: 21, rz: 15 },
  extras(scene) {
    const streamPts: Vector3[] = [];
    for (const [x, z] of STREAM.slice(0, -1)) streamPts.push(new Vector3(x, waterLevel(x, z), z));
    const lip = STREAM[STREAM.length - 2]!;
    const lipY = waterLevel(lip[0], lip[1]);
    for (let k = 1; k <= 9; k++) streamPts.push(new Vector3(lip[0] + 1.0 + Math.sqrt(k) * 1.1, lipY - Math.pow(k, 1.8) * 0.5, lip[1] - 0.2 - k * 0.04));
    const edgeT = 0.82;
    scene.add(makeStream(streamPts, (t) => (t < edgeT ? 1.15 + 0.3 * Math.sin(t * 17) : 1.15 + (t - edgeT) * 6), edgeT).mesh);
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
  trees: [[21, 11.8, 9, 0.8, 4], [28.5, 12.6, 6.5, 2.4, 5], [9.5, 25.5, 5.2, 3.7, 6], [40.5, 14.2, 5.5, 1.3, 7]],
  rocks(rr, pathDist) {
    const out: [number, number, number][] = [];
    for (let k = 0; k < 34; k++) {
      const x = 8 + rr() * 34, side = rr() < 0.5 ? -1 : 1, z = HZ + side * (2.6 + rr() * 3.5);
      if (pathDist(x, z) >= 1.6) out.push([x, z, 0.25 + rr() * 0.55]);
    }
    return out;
  },
  mushrooms: [[20.5, 13.2, 6], [30, 26.6, 5], [11, 24.6, 4], [38.8, 15.2, 5]],
  // Bare rock where the gully runs; grass on the banks and plateau.
  grassExclude: (x, _y, z) => Math.abs(z - HZ) < 1.2 && x > HOLLOW.gullyStart && x < HOLLOW.wall.x1 + 0.5,
  steepGrass: () => false,
  // A bare, sun-warmed rock floor so the gully reads as the way through.
  stoneMoss: 0.2,
  island: { cx: 25.5, cz: 20, rx: 21, rz: 10.5 },
};

export const ECHO_DEF: WorldDef = {
  fieldUrl: echoNowField,
  echoFieldUrl: echoEchoField,
  size: ECHO_SIZE,
  heightAt: echoGround,
  // Late gold, the sun low behind the ruin so its face glows.
  sun: { az: 2.3, el: 0.36, tod: 0.5 },
  trees: [[11, 26.5, 7, 0.5, 8], [36.5, 25.2, 8.5, 2.2, 9], [21.5, 9.2, 5.5, 1.1, 10]],
  rocks(rr, pathDist) {
    const out: [number, number, number][] = [];
    for (let k = 0; k < 20; k++) {
      const x = 8 + rr() * 30, z = ECHO.z + (rr() < 0.5 ? -1 : 1) * (3 + rr() * 6);
      if (pathDist(x, z) >= 2) out.push([x, z, 0.25 + rr() * 0.4]);
    }
    return out;
  },
  mushrooms: [[12.5, 25.2, 5], [35, 23.6, 6], [22.5, 10.6, 4]],
  grassExclude: (x, _y, z) => x > ECHO.ruin.x0 - 0.3 && x < ECHO.ruin.x1 + 0.3 && Math.abs(z - ECHO.z) < 9,
  steepGrass: () => false,
  island: { cx: 25, cz: 18, rx: 19, rz: 10.5 },
};

export const WORLD_DEFS: Record<string, WorldDef> = { "v2-meadow-brook": MEADOW_DEF, "v2-tumbledown-hollow": HOLLOW_DEF, "v2-echo-mere": ECHO_DEF };
