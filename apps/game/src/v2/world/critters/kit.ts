import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, MeshStandardNodeMaterial, Vector3, type Mesh, type MeshStandardMaterial, type Object3D } from "three/webgpu";
import { Fn, attribute, cos, dot, float, mix, mx_noise_float, normalLocal, normalView, normalize, positionGeometry, positionViewDirection, pow, sin, step, vec3 } from "three/tsl";
import { loadModel } from "../../gfx/assets";
import { fade } from "../../gfx/tslUtil";
import { kitShared } from "../kits";

/**
 * The critter kit (tools/blender/props_critters.py → /assets/critters.glb): every creature baked
 * into one mesh with its colours in the vertex colours, and each vertex told which joint moves it
 * (and round which pivot). One shared material poses the joints in the vertex shader from a few
 * numbers per instance, so a whole herd of a kind is a single instanced draw, every kind compiles
 * to the same shader, and nothing is skinned.
 */

/** The joints a part can hang on (the Blender parts' `<kind>__<joint>` names). */
export const JOINT = { body: 0, head: 1, wing_l: 2, wing_r: 3, leg_f: 4, leg_b: 5, tail: 6, ear_l: 7, ear_r: 8 } as const;
type JointName = keyof typeof JOINT;

export const CRITTER_KIT = "/assets/critters.glb";

/** A kind's baked shape: position, normal, colour (rgb, glow) and its two joints per vertex. */
export interface CritterShape {
  name: string;
  geometry: BufferGeometry;
  /** Half the kind's largest extent (for spacing them out). */
  radius: number;
}

let kitP: Promise<Map<string, CritterShape>> | null = null;

/** The kit's kinds by name (loaded and baked once per page; empty if the kit isn't there). */
export function loadCritters(): Promise<Map<string, CritterShape>> {
  kitP ??= loadModel(CRITTER_KIT).then(
    (g) => bakeKit(g.scene),
    () => new Map<string, CritterShape>(),
  );
  return kitP;
}

const lum = (c: { r: number; g: number; b: number }) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

function bakeKit(scene: Object3D): Map<string, CritterShape> {
  scene.updateMatrixWorld(true);
  // Top-level nodes: "<kind>" (the body) and "<kind>__<joint>", each with its origin at its pivot.
  const kinds = new Map<string, Map<JointName, Object3D>>();
  for (const n of scene.children) {
    const [kind, joint = "body"] = n.name.split("__") as [string, JointName?];
    if (!(joint in JOINT)) continue;
    if (!kinds.has(kind)) kinds.set(kind, new Map());
    kinds.get(kind)!.set(joint as JointName, n);
  }
  const out = new Map<string, CritterShape>();
  for (const [kind, parts] of kinds) out.set(kind, bakeKind(kind, parts));
  return out;
}

function bakeKind(kind: string, parts: Map<JointName, Object3D>): CritterShape {
  // Tinted materials ("t_…") take the instance's colour; their own colours set only how light or
  // dark each is next to the kind's main (brightest) one.
  let main = 0;
  for (const n of parts.values()) n.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined;
    if (m?.name?.startsWith("t_")) main = Math.max(main, lum(m.color));
  });
  const pos: number[] = [], nor: number[] = [], col: number[] = [], j1: number[] = [], j2: number[] = [], idx: number[] = [];
  const v = new Vector3(), nv = new Vector3(), M = new Matrix4(), N = new Matrix3();
  let lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const [joint, node] of parts) {
    const pivot = joint === "body" ? new Vector3() : node.position.clone();
    // Ears ride on the head (when there is one).
    const parent: JointName = (joint === "ear_l" || joint === "ear_r") && parts.has("head") ? "head" : "body";
    const ppivot = parent === "head" ? parts.get("head")!.position.clone() : new Vector3();
    node.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      const mat = mesh.material as MeshStandardMaterial;
      const tinted = mat.name?.startsWith("t_") ?? false;
      const glow = mat.emissive ? Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) * (mat.emissiveIntensity ?? 1) : 0;
      const shade = tinted ? lum(mat.color) / (main || 1) : 1;
      M.copy(mesh.matrixWorld);
      N.getNormalMatrix(M);
      const P = g.getAttribute("position"), Nn = g.getAttribute("normal"), C = g.getAttribute("color");
      const base = pos.length / 3;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(M);
        nv.fromBufferAttribute(Nn, i).applyMatrix3(N).normalize();
        pos.push(v.x, v.y, v.z);
        nor.push(nv.x, nv.y, nv.z);
        lo.min(v);
        hi.max(v);
        const ao = C ? C.getX(i) : 1;
        if (tinted) col.push(shade * ao, shade * ao, shade * ao, glow);
        else col.push(mat.color.r * ao, mat.color.g * ao, mat.color.b * ao, glow);
        j1.push(pivot.x, pivot.y, pivot.z, JOINT[joint] + (tinted ? 32 : 0));
        j2.push(ppivot.x, ppivot.y, ppivot.z, JOINT[parent]);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
      else for (let i = 0; i < P.count; i++) idx.push(base + i);
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(col), 4));
  geometry.setAttribute("joint", new BufferAttribute(new Float32Array(j1), 4));
  geometry.setAttribute("joint2", new BufferAttribute(new Float32Array(j2), 4));
  geometry.setIndex(idx);
  if (!isFinite(lo.x)) lo = hi = new Vector3();
  return { name: kind, geometry, radius: hi.clone().sub(lo).length() / 2 };
}

// ─── The material ────────────────────────────────────────────────────────────

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

let material: MeshStandardNodeMaterial | null = null;

/**
 * Felt for every critter: the vertex colours (times the instance's tint where the kit says so),
 * fine fibre noise, a soft fuzzy rim, and glowing bits that bloom. The vertex stage poses each
 * joint from the instance's numbers (see Herd), then places the instance.
 */
export function critterMaterial(): MeshStandardNodeMaterial {
  if (material) return material;
  const m = new MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
  const iPos: N = attribute("iPos", "vec4"), iRot: N = attribute("iRot", "vec4");
  const iA: N = attribute("iPoseA", "vec4"), iB: N = attribute("iPoseB", "vec4"), iT: N = attribute("iTint", "vec4");
  const j1: N = attribute("joint", "vec4"), j2: N = attribute("joint2", "vec4"), vc: N = attribute("color", "vec4");
  const tinted: N = step(31.5, j1.w);

  const rotZ = (p: N, a: N) => {
    const c = cos(a), s = sin(a);
    return vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z);
  };
  const rotX = (p: N, a: N) => {
    const c = cos(a), s = sin(a);
    return vec3(p.x, p.y.mul(c).sub(p.z.mul(s)), p.y.mul(s).add(p.z.mul(c)));
  };
  const rotY = (p: N, a: N) => {
    const c = cos(a), s = sin(a);
    return vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
  };
  const is = (role: N, k: number): N => float(1).sub(role.sub(k).abs().min(1));
  /**
   * A joint's angles (about x, y, z) from the instance's pose: the head nods (x) and turns (y);
   * wings flap (z) and fold back (y, by `aux`); legs swing (x, fore and aft opposite); the tail
   * lifts (x) and wags (y); ears flop outward (z, by `aux`).
   */
  const angles = (role: N): [N, N, N] => {
    const head = is(role, 1), wing = is(role, 2).sub(is(role, 3)), legs = is(role, 5).sub(is(role, 4)), tail = is(role, 6), ears = is(role, 8).sub(is(role, 7));
    return [
      iA.x.mul(head).add(iA.w.mul(legs)).add(iB.y.mul(tail)),
      iA.y.mul(head).add(iB.z.mul(wing)).add(iB.x.mul(tail)),
      iA.z.mul(wing).add(iB.z.mul(ears)),
    ];
  };
  const bend = (p: N, a: [N, N, N]) => rotY(rotX(rotZ(p, a[2]), a[0]), a[1]);
  /** Rotate by the instance's quaternion. */
  const qrot = (q: N, p: N) => {
    const t = q.xyz.cross(p).mul(2);
    return p.add(t.mul(q.w)).add(q.xyz.cross(t));
  };
  m.positionNode = Fn(() => {
    const own = angles(j1.w.sub(tinted.mul(32)));
    const up = angles(j2.w);
    let p: N = bend(positionGeometry.sub(j1.xyz), own).add(j1.xyz);
    p = bend(p.sub(j2.xyz), up).add(j2.xyz);
    let n: N = bend(bend(attribute("normal", "vec3"), own), up);
    // Squash and stretch about the feet (hops, breaths, croaks).
    const s = iB.w;
    p = p.mul(vec3(float(1).sub(s.mul(0.45)), float(1).add(s), float(1).sub(s.mul(0.45))));
    n = qrot(iRot, n);
    normalLocal.assign(n);
    return qrot(iRot, p.mul(iPos.w)).add(iPos.xyz);
  })();
  const base: N = vc.rgb.mul(mix(vec3(1), iT.rgb, tinted));
  const fibres: N = mx_noise_float(positionGeometry.mul(240)).mul(0.08).add(0.97);
  m.colorNode = base.mul(fibres);
  // The fuzzy rim (felt catching the light), and the glowing bits, which bloom.
  const ndv = dot(normalize(normalView), positionViewDirection).abs();
  const rim: N = pow(fade(1.0, 0.0, ndv), float(2.5)).mul(0.14);
  m.emissiveNode = base.mul(vc.a.mul(iT.w).mul(2.6).add(rim));
  kitShared.add(m);
  material = m;
  return m;
}
