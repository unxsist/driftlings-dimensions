import { dcos, dhypot, dsin, type EdgeKind } from "@driftlings/pathsim";
import { BASE_Y } from "./spec";

type V3 = [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Control points for an edge from a to b. Walks bend through `via` (heights blended along the
 * way unless given); links take the shape of what happens on them. Deterministic maths only
 * (`dsin`, `dhypot`): these points become the sim's integers.
 */
export function shape(kind: EdgeKind, a: V3, b: V3, via: ([number, number] | [number, number, number])[]): V3[] {
  const at = (t: number, y: number): V3 => [lerp(a[0], b[0], t), y, lerp(a[2], b[2], t)];
  switch (kind) {
    case "drop": {
      // Off the lip, a little out, then down in a ballistic curve onto the landing.
      const out: V3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        out.push(at(Math.min(1, t * 1.15), a[1] + (b[1] - a[1]) * t * t));
      }
      out[8] = b;
      return out;
    }
    case "climb":
      // Across to the foot of the face, straight up it, over the top.
      return [a, at(0.4, a[1]), at(0.46, lerp(a[1], b[1], 0.5)), at(0.52, b[1]), b];
    case "lift":
      // Up a column of light, drifting forward as it rises.
      return [a, at(0.25, lerp(a[1], b[1], 0.2)), at(0.5, lerp(a[1], b[1], 0.6)), at(0.75, lerp(a[1], b[1], 0.92)), b];
    case "dig":
      return [a, at(0.5, lerp(a[1], b[1], 0.5)), b];
    case "rune":
      // Straight from stone to stone: the warp is drawn as a shimmer between them.
      return [a, b];
    case "updraft": {
      // Up the column of wind, curling over onto the ledge at the top (a quarter circle).
      const out: V3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = (k / 8) * (Math.PI / 2);
        out.push(at(1 - dcos(t), lerp(a[1], b[1], dsin(t))));
      }
      out[0] = a;
      out[8] = b;
      return out;
    }
    case "bounce": {
      // Thrown up in a high arc over the lip, landing on the ledge.
      const out: V3[] = [];
      const peak = Math.max(a[1], b[1]) + 2.2;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        // A parabola through a (t=0), the peak (t≈0.6) and b (t=1).
        const y = (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * (peak * 1.25 - 0.125 * (a[1] + b[1])) + t * t * b[1];
        out.push(at(t, y));
      }
      out[10] = b;
      return out;
    }
    case "gust": {
      // Lifted a little by the wind, drifting across, settling onto the far side.
      const out: V3[] = [];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        out.push(at(t, lerp(a[1], b[1], t) + dsin(t * Math.PI) * 1.6));
      }
      out[10] = b;
      return out;
    }
    default: {
      // Walks, bridges, tunnels: through the bends; heights blend smoothly by distance.
      const xz: [number, number, number | undefined][] = [[a[0], a[2], a[1]], ...via.map((v) => [v[0], v[1], v[2] === undefined ? undefined : v[2] + BASE_Y] as [number, number, number | undefined]), [b[0], b[2], b[1]]];
      const d = [0];
      for (let k = 1; k < xz.length; k++) d.push(d[k - 1]! + dhypot(xz[k]![0] - xz[k - 1]![0], xz[k]![1] - xz[k - 1]![1]));
      const total = d[d.length - 1]! || 1;
      return xz.map(([x, z, y], k) => [x, y ?? lerp(a[1], b[1], smooth(d[k]! / total)), z]);
    }
  }
}
