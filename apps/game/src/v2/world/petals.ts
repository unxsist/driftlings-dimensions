import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";
import { attribute, cos, float, fract, sin, smoothstep, vec3 } from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { lifeClock } from "./livingMaterials";
import { settings } from "../ui/settings";

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Petal colours: blossom pinks, a little magenta, white. */
const COLOURS = ["#ffa8d0", "#ff7ab8", "#ffd2e6", "#fff6fa", "#f04aa8", "#ffc2dc"];

/**
 * Blossom petals drifting on the wind across a Cloud Sea island (the world sheet's pink petals):
 * one mesh, one draw call, moved entirely in its shader by the wind clock (world/livingMaterials.ts),
 * so it costs nothing on the CPU and holds still under reduced motion. Each petal drifts down the
 * wind through a box round the island, tumbling, and shrinks away at the box's ends before it
 * wraps round. Fewer on the low preset.
 */
export function makePetals(center: Vector3, size: Vector3, count = 260): Mesh {
  const n = settings().graphics.preset === "low" ? Math.round(count * 0.35) : count;
  const pos = new Float32Array(n * 4 * 3), seed = new Float32Array(n * 4 * 4), col = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < n; k++) {
    const r = [Math.random(), Math.random(), Math.random(), Math.random()];
    const c = hex(COLOURS[k % COLOURS.length]!);
    const w = 0.09 + r[3]! * 0.07, h = w * 0.7;
    for (let v = 0; v < 4; v++) {
      const [u, s] = corner[v]!;
      // A little cupped oval: the corners pulled in and up.
      pos.set([u! * w, (u! * u! + s! * s!) * 0.012, s! * h], (k * 4 + v) * 3);
      seed.set(r, (k * 4 + v) * 4);
      col.set(c, (k * 4 + v) * 3);
    }
    idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("seed", new BufferAttribute(seed, 4));
  geo.setAttribute("petal", new BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.7 });
  const r: N = attribute("seed", "vec4");
  const t: N = lifeClock;
  const local: N = attribute("position", "vec3");
  // Tumble: turn the petal about two axes at its own pace.
  const a: N = t.mul(r.x.mul(1.6).add(0.6)).add(r.y.mul(6.28));
  const b: N = t.mul(r.z.mul(1.1).add(0.4)).add(r.w.mul(6.28));
  const l1: N = vec3(local.x, local.y.mul(cos(a)).sub(local.z.mul(sin(a))), local.y.mul(sin(a)).add(local.z.mul(cos(a))));
  const l2: N = vec3(l1.x.mul(cos(b)).add(l1.y.mul(sin(b))), l1.y.mul(cos(b)).sub(l1.x.mul(sin(b))), l1.z);
  // Drift: down the wind (+x, a little +z), sinking slowly, swaying; wrapped round the box.
  const S = size, C0 = center.clone().sub(size.clone().multiplyScalar(0.5));
  const u: N = fract(r.x.add(t.mul(r.y.mul(0.012).add(0.016))));
  const v: N = fract(r.y.add(t.mul(r.w.mul(0.008).add(0.006))));
  const w: N = fract(r.z.add(t.mul(0.004)));
  const sway: N = sin(t.mul(0.9).add(r.w.mul(9))).mul(0.6);
  const p: N = vec3(
    float(C0.x).add(u.mul(S.x)),
    float(C0.y + S.y).sub(v.mul(S.y)).add(sway.mul(0.5)),
    float(C0.z).add(w.mul(S.z)).add(sway),
  );
  // Fade (shrink) in at the upwind end and the top, out at the downwind end and the bottom.
  const grow: N = smoothstep(0, 0.08, u).mul(fade(1, 0.92, u)).mul(smoothstep(0, 0.1, v)).mul(fade(1, 0.9, v));
  m.positionNode = p.add(l2.mul(grow));
  const pc: N = attribute("petal", "vec3");
  m.colorNode = pc;
  m.emissiveNode = pc.mul(0.22);
  const mesh = new Mesh(geo, m);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = "petals";
  return mesh;
}

function hex(h: string): [number, number, number] {
  const c = parseInt(h.slice(1), 16);
  // sRGB → linear (vertex attributes are linear).
  const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return [lin(((c >> 16) & 255) / 255), lin(((c >> 8) & 255) / 255), lin((c & 255) / 255)];
}
