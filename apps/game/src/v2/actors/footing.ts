import type { GroundProbe } from "../terrain/groundProbe";

/** How a Driftling meets the world this frame (`ActorArrays.ground`, set by the path view). */
export const enum Footing {
  /** In the air (falling, floating, riding a lift…): drawn where the view puts it. */
  AIR = 0,
  /** On the island: feet on the rock and soil drawn under them. */
  GROUND = 1,
  /** On a bridge, a crumbling path or spirit glass: on its deck, or on the bank where that's higher. */
  DECK = 2,
  /** On the water (a raft, or washed back by the tide): never lower than the sand under it. */
  WATER = 3,
  /** Dropping down a dug shaft: from wherever it stood at the rim, only ever down. */
  SHAFT = 4,
  /** Digging: on the floor of its hole, and down to the cave's floor once it breaks through. */
  DIG = 5,
}

/** What fitting a Driftling to the ground gives besides its height. */
export interface Fit {
  /** Lean forward (+) or back, radians: a little into the slope it walks on. */
  pitch: number;
  /** Squashed down to duck under low rock (1: upright). */
  duck: number;
}

/** A step this big in the ground eases instead of snapping (anything smaller is just followed). */
const STEP = 0.12;
/** The chest and the head: where a body first meets a rock face ahead. */
const CHEST = 0.55, HEAD = 0.92, AHEAD = 0.2;
/** Heel, middle and toe along the way it faces: a sole spans the gap between two boards. */
const SOLE = [-0.13, 0, 0.13];

/**
 * Where drawn Driftlings meet the island. The sim walks them along its path lines, which run
 * near the drawn ground but not on it: the island is grown around the lines and smoothed, carved
 * by digs and blasts, and rounded off at every lip. So each frame a walker's feet are fitted to
 * the ground drawn under it (a GroundProbe, read from the same bytes as the terrain's meshes),
 * with a quick ease where that ground steps rather than a pop; its body is kept out of rock faces
 * ahead of it (it stops at the face of a hill it's about to tunnel, or the edge of a hole not yet
 * drawn); it leans a little into slopes, and ducks under a low roof. With reduced motion every
 * ease settles at once. Only the drawing moves: the sim never hears of any of this.
 */
export class Footings {
  probe: GroundProbe | null = null;
  /** The top of a moving deck (a crumbling bridge's boards) under a point near height y, if any. */
  deck: ((x: number, y: number, z: number) => number | null) | null = null;
  private y = new Float32Array(0);
  /**
   * How far it's drawn from where the view puts it (world x, z): stepped back off a rim or a rock
   * face, or to one side. Kept in the world, not along the way it faces, so a walker turning round
   * at a rim stays where it stands rather than being thrown the other way.
   */
  private offX = new Float32Array(0);
  private offZ = new Float32Array(0);
  /** How fast it's dropping (units a second), where the ground fell away under it. */
  private drop = new Float32Array(0);
  private lean = new Float32Array(0);
  private squash = new Float32Array(0);
  private known = new Uint8Array(0);
  /** Where each one was drawn last frame (before fitting), to tell a warp from a walk. */
  private lastX = new Float32Array(0);
  private lastZ = new Float32Array(0);

  private grow(n: number) {
    if (this.y.length >= n) return;
    const m = Math.max(n, this.y.length * 2, 16);
    const grow = <T extends Float32Array | Uint8Array>(a: T, make: (n: number) => T): T => {
      const b = make(m);
      b.set(a);
      return b;
    };
    this.y = grow(this.y, (k) => new Float32Array(k));
    this.offX = grow(this.offX, (k) => new Float32Array(k));
    this.offZ = grow(this.offZ, (k) => new Float32Array(k));
    this.drop = grow(this.drop, (k) => new Float32Array(k));
    this.lean = grow(this.lean, (k) => new Float32Array(k));
    this.squash = grow(this.squash, (k) => new Float32Array(k).fill(1));
    this.known = grow(this.known, (k) => new Uint8Array(k));
    this.lastX = grow(this.lastX, (k) => new Float32Array(k));
    this.lastZ = grow(this.lastZ, (k) => new Float32Array(k));
  }

  /** Forget everyone (a restart, a rewind): the next fit starts afresh. */
  reset() {
    this.known.fill(0);
    this.offX.fill(0);
    this.offZ.fill(0);
    this.lean.fill(0);
    this.squash.fill(1);
  }

  /** Whether driftling i is dropping where the ground fell away under it (a digger into the cave below): drawn falling. */
  dropping(i: number): boolean {
    return i < this.drop.length && this.drop[i]! > 0;
  }

  /** Driftling i left the ground (or was hidden): it starts afresh when it's back. */
  lift(i: number) {
    if (i < this.known.length) this.known[i] = 0;
  }

  /**
   * Fit driftling i, drawn at `p` (x, y, z: the view's position, changed in place) facing `yaw`,
   * to the ground. `mode`: how it meets the world (Footing). `dt`: seconds since the last frame.
   */
  fit(i: number, p: { x: number; y: number; z: number }, yaw: number, mode: Footing, dt: number, still: boolean, out: Fit): void {
    out.pitch = 0;
    out.duck = 1;
    const g = this.probe;
    this.grow(i + 1);
    if (!g || mode === Footing.AIR) {
      this.known[i] = 0;
      this.y[i] = p.y;
      this.offX[i] = 0;
      this.offZ[i] = 0;
      this.drop[i] = 0;
      this.lean[i] = 0;
      this.squash[i] = 1;
      return;
    }
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    // Somewhere else at once (warped between rune stones): it starts afresh there, no easing over.
    if (this.known[i] && Math.hypot(p.x - this.lastX[i]!, p.z - this.lastZ[i]!) > 1) this.known[i] = 0;
    this.lastX[i] = p.x;
    this.lastZ[i] = p.z;
    if (mode === Footing.SHAFT) {
      // Down a dug shaft from where it stood at its rim: off the rim into the middle, and only
      // ever down (the sim's line starts higher, at the path), onto the floor at the bottom.
      const k = still ? 0 : Math.exp(-dt * 10);
      this.offX[i] = this.offX[i]! * k;
      this.offZ[i] = this.offZ[i]! * k;
      p.x += this.offX[i]!;
      p.z += this.offZ[i]!;
      if (this.known[i] && p.y > this.y[i]!) p.y = this.y[i]!;
      const f = g.floor(p.x, p.y, p.z, 0.05, 0.6);
      if (f !== null && f < p.y) p.y = f;
      this.y[i] = p.y;
      this.known[i] = 1;
      return;
    }
    // Out of a rock face ahead: back along the way it faces until chest and head are clear.
    let back = 0;
    for (let d = 0; d <= 0.6; d += 0.06) {
      const x = p.x + fx * (AHEAD - d), z = p.z + fz * (AHEAD - d);
      if (g.density(x, p.y + CHEST, z) < -6 && g.density(p.x - fx * d, p.y + HEAD, p.z - fz * d) < -6) break;
      back = d + 0.06;
    }
    if (back > 0.6) back = 0;
    const sim = p.y;
    // At the rim of a hole (a shaft being dug, the end of a path at a lip): no ground under the
    // path ahead, so it stops on the rim rather than walking out over nothing.
    // (Next to a dug shaft, ground well under the path is the inside of the hole, not ground.)
    const holes = mode === Footing.GROUND && g.carvedNear(p.x, p.z);
    const gone = (x: number, z: number) => {
      const f = g.floor(x, sim, z, 0.55, 0.95);
      return f === null || (holes && f < sim - 0.3);
    };
    // (A sole is wider than a point: ground under its middle and both its sides.)
    const lost = (x: number, z: number) => gone(x, z) || gone(x + fz * 0.15, z - fx * 0.15) || gone(x - fz * 0.15, z + fx * 0.15);
    // The nearest ground: back the way it came, or to one side (a path along a lip, a cave open on
    // one side, where the sway would take it out over the edge).
    // (Of the spots as near as each other, the one nearest where it's drawn now: no shuffling
    // from side to side as the path view moves on over the hole.)
    let side = 0;
    if (mode === Footing.GROUND && lost(p.x - fx * back, p.z - fz * back)) {
      const ox = this.offX[i]!, oz = this.offZ[i]!;
      for (let d = 0.1; d <= 0.9; d += 0.1) {
        // Back the way it came, or to either side, this far: [back and side to test, to step].
        const spots = [[back + d, 0, back + d + 0.05, 0], [back, d, back, d + 0.05], [back, -d, back, -d - 0.05]] as const;
        let best = Infinity, nb = back, ns = 0;
        for (const [tb, ts, sb, ss] of spots) {
          if (lost(p.x - fx * tb + fz * ts, p.z - fz * tb - fx * ts)) continue;
          const tx = -fx * sb + fz * ss, tz = -fz * sb - fx * ss, far = (tx - ox) ** 2 + (tz - oz) ** 2;
          if (far < best) [best, nb, ns] = [far, sb, ss];
        }
        if (best < Infinity) {
          back = nb;
          side = ns;
          break;
        }
      }
    }
    // Toward that offset (quickly when it must step further, gently when it eases back).
    const tx = -fx * back + fz * side, tz = -fz * back - fx * side;
    const ox = this.offX[i]!, oz = this.offZ[i]!;
    const k = still || !this.known[i] ? 1 : 1 - Math.exp(-dt * (tx * tx + tz * tz > ox * ox + oz * oz ? 30 : 10));
    this.offX[i] = ox + (tx - ox) * k;
    this.offZ[i] = oz + (tz - oz) * k;
    p.x += this.offX[i]!;
    p.z += this.offZ[i]!;
    // Feet on the ground drawn under it (a digger whose shaft has opened into a cave below drops
    // to its floor).
    let floor = g.floor(p.x, sim, p.z, 0.55, mode === Footing.DECK ? 0.6 : 0.95);
    if (floor === null && mode === Footing.DIG) floor = g.floor(p.x, sim, p.z, 0.3, 4);
    let want = sim;
    if (mode === Footing.GROUND || mode === Footing.DIG) want = floor ?? sim;
    else if (mode === Footing.DECK) {
      // The boards of a crumbling bridge sag and tilt as it wears, with gaps between them: on the
      // highest board under its sole (heel, middle or toe), if any.
      let board: number | null = null;
      if (this.deck) for (const f of SOLE) {
        const b = this.deck(p.x + fx * f, sim, p.z + fz * f);
        if (b !== null && (board === null || b > board)) board = b;
      }
      want = board ?? (floor !== null && floor > sim - 0.05 ? floor : sim);
    }
    else if (mode === Footing.WATER) want = floor !== null ? Math.max(sim, floor) : sim;
    const was = this.y[i]!;
    if (!this.known[i] || still || Math.abs(want - was) <= STEP) this.y[i] = want;
    else if (want < was - 0.3) {
      // The ground fell away under it (a digger breaking into the cave below): it drops.
      // (Never slower than the usual ease: a short drop is over in a few frames.)
      this.drop[i] = this.drop[i]! + 30 * dt;
      this.y[i] = Math.max(want, Math.min(was - this.drop[i]! * dt, was + (want - was) * (1 - Math.exp(-dt * 22))));
    } else this.y[i] = was + (want - was) * (1 - Math.exp(-dt * (want > was ? 30 : 22)));
    if (want >= was - 0.3) this.drop[i] = 0;
    this.known[i] = 1;
    p.y = this.y[i]!;
    if (mode === Footing.WATER) return;
    // Lean a little into the slope underfoot.
    const ahead = g.floor(p.x + fx * 0.3, p.y, p.z + fz * 0.3, 0.4, 0.4), behind = g.floor(p.x - fx * 0.3, p.y, p.z - fz * 0.3, 0.4, 0.4);
    const slope = ahead !== null && behind !== null ? Math.atan2(ahead - behind, 0.6) : 0;
    const lean = Math.max(-0.22, Math.min(0.22, slope * 0.3));
    this.lean[i] = still ? lean : this.lean[i]! + (lean - this.lean[i]!) * Math.min(1, dt * 8);
    out.pitch = this.lean[i]!;
    // Duck under a low roof (a cave, a tunnel just bashed, an overhang).
    const roof = g.ceiling(p.x, p.y + 0.3, p.z, 1.0);
    const duck = roof === null ? 1 : Math.max(0.7, Math.min(1, (roof - p.y - 0.04) / 1.1));
    this.squash[i] = still ? duck : this.squash[i]! + (duck - this.squash[i]!) * Math.min(1, dt * 12);
    out.duck = this.squash[i]!;
  }
}
