import { palette } from "./theme";
import { fade } from "../gfx/tslUtil";
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";
import { color, float, mix, mx_noise_float, normalize, smoothstep, time, transformNormalToView, uv, vec3, abs, pow, max } from "three/tsl";

/**
 * The brook: a ribbon that follows the stream channel, then tips over the island edge as
 * a waterfall. uv.x runs across (0..1), uv.y along the flow (in world units) so the
 * shader can scroll ripples and foam downstream.
 */
export function makeStream(points: Vector3[], halfWidth: (t: number, p: Vector3) => number, edgeT: number) {
  const curve = new CatmullRomCurve3(points, false, "centripetal");
  const N = 260;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  let along = 0;
  let prev = curve.getPointAt(0);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = curve.getPointAt(t);
    along += p.distanceTo(prev);
    prev = p;
    const tan = curve.getTangentAt(t);
    const side = new Vector3(-tan.z, 0, tan.x).normalize();
    const w = halfWidth(t, p);
    pos.push(p.x - side.x * w, p.y, p.z - side.z * w, p.x + side.x * w, p.y, p.z + side.z * w);
    uvs.push(0, along, 1, along);
    if (i < N) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(idx);
  g.computeVertexNormals();

  const m = new MeshStandardNodeMaterial({ side: DoubleSide, transparent: true, roughness: 0.12, metalness: 0.0, depthWrite: false });
  const across = uv().x;
  const flow = uv().y;
  const edge = abs(across.sub(0.5)).mul(2);
  const fall = smoothstep(edgeT - 0.02, edgeT + 0.04, flow.div(along)); // 1 on the waterfall
  const speed = mix(float(0.9), float(5.5), fall);
  const scroll = flow.sub(time.mul(speed));
  const n1 = mx_noise_float(vec3(across.mul(3), scroll.mul(1.4), 0));
  const n2 = mx_noise_float(vec3(across.mul(9), scroll.mul(4), 3));
  const streaks = smoothstep(0.35, 0.8, mx_noise_float(vec3(across.mul(14), scroll.mul(0.6), 7)));

  const deep = palette.waterDeep, shallow = palette.waterShallow, foamCol = color("#f4fbf7");
  const body = mix(deep, shallow, pow(edge, float(1.6)).add(n1.mul(0.15)));
  // On the fall the water turns white and ropy: streaks + a foamy lip + mist fading at the bottom.
  const lip = smoothstep(edgeT - 0.015, edgeT + 0.01, flow.div(along)).mul(fade(edgeT + 0.06, edgeT + 0.01, flow.div(along)));
  // The fall itself is mostly white water (the mockups' bright, ropy cascade).
  const foam = smoothstep(0.78, 1.0, edge.add(n2.mul(0.2))).add(fall.mul(streaks.mul(0.5).add(0.6))).add(lip.mul(0.9)).add(smoothstep(0.55, 0.9, n2).mul(0.25));
  m.colorNode = mix(body, foamCol, foam.clamp(0, 1));
  m.opacityNode = mix(float(0.82), float(0.95), foam.clamp(0, 1)).mul(fade(1.0, 0.8, flow.div(along)));
  m.normalNode = transformNormalToView(normalize(vec3(n1.mul(0.18), 1, n2.mul(0.18))));
  m.roughnessNode = mix(float(0.06), float(0.5), foam.clamp(0, 1));
  // Sun sparkles on ripple crests: push above 1 so the bloom catches them.
  const sparkle = pow(max(n2, 0), float(10)).mul(18).mul(float(1).sub(fall));
  // Stylized self-lit body so the brook always reads as bright, clear water.
  m.emissiveNode = body.mul(0.35).add(vec3(1.0, 0.85, 0.6).mul(sparkle)).add(foamCol.mul(fall.mul(streaks.mul(0.35).add(0.3))));
  const mesh = new Mesh(g, m);
  mesh.renderOrder = 2;
  return { mesh, curve, length: along };
}
