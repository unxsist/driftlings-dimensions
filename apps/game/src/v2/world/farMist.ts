import { Vector3, Vector4, type Camera, type WebGPURenderer } from "three/webgpu";
import { mix, uniform } from "three/tsl";
import { CloudBanks, type Billow, type BillowLook } from "./billows";
import { farClock } from "./farIsleLook";
import { palette, type ThemeId } from "./theme";

/**
 * The air between a level and its far isles (world/backdrop.ts): soft billows of each world's own
 * cloud (world/billows.ts) hugging the far isles' feet, so their undersides sink into mist instead
 * of hanging cut off in clear air, and long banks of mist drifting in the band between the level
 * and the backdrop. Lit by the level's sun in its palette's cloud colours (they go to dusk with the
 * light); they pale into the haze with distance. One instanced draw, no depth copy: each stands a
 * little in front of the root it hugs, and thins away wherever it would come between the camera
 * and the playable island or its root. They drift on the far isles' clock (still for reduced
 * motion); the low preset has half as many (the backdrop floats half as many isles too).
 */

/** A far isle, as the mist sees it: its rim's middle, how wide and deep it is (world units), its layer (0 near … 3 far, -1 a set piece). */
export interface MistIsle {
  x: number;
  y: number;
  z: number;
  half: number;
  depth: number;
  layer: number;
  /** Where its waterfalls thin out, and how wide they are. */
  falls: Vector3[];
  fallWidth: number;
}

/**
 * Per world: how thick (an alpha share), how many banks in the band and at what height, how cloudy
 * (0 mist … 1 cumulus), out to which layer isles get a billow at their foot, whether near ones get
 * two, and (the cave) a band of its own: from and to how far out, as shares of the island's reach.
 */
interface Air { k: number; banks: number; y: [number, number]; cumulus: number; feet: number; pairs: boolean; band?: [number, number] }
const AIR: Record<ThemeId, Air> = {
  // Soft daylight cumulus.
  meadow: { k: 0.9, banks: 14, y: [-18, -7], cumulus: 0.45, feet: 2, pairs: false },
  // Violet cave haze (no far isles: only the banks, nearer and higher).
  // (Inside the grotto, pooled round and under the island: the dome is about 1.25 of its reach.)
  crystal: { k: 0.55, banks: 16, y: [-18, -6], cumulus: 0.05, feet: -1, pairs: false, band: [0.55, 0.95] },
  // The cloud sea itself: the isles rise out of it.
  cloud: { k: 1.05, banks: 20, y: [-20, -9], cumulus: 0.85, feet: 2, pairs: true },
  // Moonlit blue mist, calm and thin.
  mushroom: { k: 0.5, banks: 12, y: [-18, -8], cumulus: 0.15, feet: 1, pairs: false },
  // Sea mist at sunset.
  cove: { k: 0.85, banks: 14, y: [-18, -8], cumulus: 0.3, feet: 2, pairs: false },
};

export class FarMist {
  readonly banks: CloudBanks;
  /** What to keep clear (the playable island and its root): in the world, and in the camera's view. */
  private clearAt = new Vector4(0, 0, 0, 0);
  private clearView = uniform(new Vector4(0, 0, 0, 0));
  private v = new Vector3();

  constructor(renderer: WebGPURenderer) {
    const look: BillowLook = {
      clock: farClock,
      top: palette.cloudBright, lit: palette.cloudLit, mid: mix(palette.cloudLit, palette.fog, 0.45), shade: palette.cloudShade,
      rim: palette.cloudBright.mul(0.5), haze: mix(palette.fog, palette.cloudBright, 0.3),
      far: [140, 560, 0.7], near: [14, 40], soft: false, lift: 0.5, clear: this.clearView,
      // Soft-edged: drifting mist, not cut-out clouds (the galaxy's cloud sea keeps its crisp cumulus).
      feather: 1,
    };
    this.banks = new CloudBanks(renderer, [], look, "backdrop:mist");
    // Early among the see-through things: it lies behind nearly all of them.
    this.banks.mesh.renderOrder = -1;
  }

  /** The playable island (its middle and how far it and its root reach): kept clear. */
  setIsland(at: Vector3, radius: number) {
    this.clearAt.set(at.x, at.y, at.z, radius);
  }

  /**
   * The mist for a world: billows at the feet of its far isles, and banks drifting in the band from
   * past the island's reach outward (`centre` the level's middle, `reach` how far the island spans).
   */
  lay(id: ThemeId, isles: MistIsle[], centre: Vector3, reach: number, low: boolean) {
    const air = AIR[id];
    let seed = 517;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const out: Billow[] = [];
    /** Not standing in the island itself (what would come between it and the camera thins away as it's drawn). */
    const clearOf = (x: number, z: number, wide: number) => Math.hypot(x - centre.x, z - centre.z) - wide * 0.5 > reach * 0.85;
    // Spray where the near isles' waterfalls thin out (the far ones' are lost in the haze).
    for (const i of isles) {
      if (i.layer > 1) continue;
      for (const f of i.falls) {
        if (!clearOf(f.x, f.z, i.fallWidth * 3)) continue;
        out.push({ x: f.x, y: f.y, z: f.z, r: Math.max(1.5, i.fallWidth * 1.4), aspect: 1.5 + rnd() * 0.4, alpha: 0.6 * air.k, mist: 0.75, ph: rnd() * 6, amp: 0.3, swell: 0.3 });
      }
    }
    for (const i of isles) {
      if (i.layer > air.feet) continue;
      const n = air.pairs && i.layer <= 0 ? 2 : 1;
      for (let j = 0; j < n; j++) {
        const r = Math.min(34, Math.max(3, i.half * (0.55 + rnd() * 0.2)));
        const aspect = 1.8 + rnd() * 0.5;
        const x = i.x + (j ? (rnd() - 0.5) * i.half : 0), z = i.z + (j ? (rnd() - 0.5) * i.half : 0);
        if (!clearOf(x, z, r * aspect * 0.6)) continue;
        out.push({ x, y: i.y - i.depth * (0.42 + rnd() * 0.12), z, r, aspect, alpha: 0.85 * air.k, mist: 1 - air.cumulus, ph: rnd() * 6, amp: 1 + rnd(), swell: 0.6 });
      }
    }
    const banks = Math.round(air.banks * (low ? 0.5 : 1));
    for (let b = 0, tries = 0; b < banks && tries < banks * 20; tries++) {
      const [b0, b1] = air.band ? [reach * air.band[0], reach * air.band[1]] : [reach + 34, reach + 254];
      const a = (b / banks) * Math.PI * 2 + rnd() * 0.4, d = b0 + rnd() * (b1 - b0);
      const r = (air.band ? 5 : 8) + rnd() * (air.band ? 5 : 9), aspect = 3 + rnd() * 1.6;
      const x = centre.x + Math.cos(a) * d, z = centre.z + Math.sin(a) * d;
      if (!air.band && !clearOf(x, z, r * aspect * 0.5)) continue;
      out.push({ x, y: centre.y + air.y[0] + rnd() * (air.y[1] - air.y[0]), z, r, aspect, alpha: (0.38 + rnd() * 0.18) * air.k, mist: 0.85 - air.cumulus * 0.6, ph: b * 1.3, amp: 4 + rnd() * 4, swell: 1 });
      b++;
    }
    this.banks.reset(out);
  }

  /** Each frame: the sun and the sort (the billows'), the island to keep clear in the camera's view. */
  update(camera: Camera, sun: Vector3, t: number) {
    const c = this.clearAt;
    this.v.set(c.x, c.y, c.z).applyMatrix4(camera.matrixWorldInverse);
    this.clearView.value.set(this.v.x, this.v.y, this.v.z, c.w);
    this.banks.update(camera, sun, t);
  }
}
