import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3,
  type Material, type Object3D,
} from "three/webgpu";
import { attribute, float, fract, mix, normalWorld, smoothstep, step, vec3, vec4 } from "three/tsl";
import type { V3 } from "./geometry";

/**
 * The editor's drawing pieces: felt ribbons (paths, links, brooks, meadow rims, light lanes, the
 * line being drawn) and instanced handles (points, knobs, bends, footprints…). Each is drawn
 * twice: solid where it can be seen, and faintly through the island ("x-ray"), so nothing you
 * can edit is ever lost behind a hill. Few materials, made once: switching tools or editing never
 * compiles a shader.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const INK: N = vec3(0.29, 0.16, 0.09);

/** One strip of ribbon: a line of points, its width, its colour (per point, or one for all). */
export interface Strip {
  pts: V3[];
  width: number;
  color: [number, number, number, number] | Float32Array;
  /** Dashed (links still to open, the line being drawn). */
  dashed?: boolean;
  /** Raise it this much above the points (default 0.07). */
  lift?: number;
  /** Plain (no stitched rim): glows, lanes of light. */
  plain?: boolean;
}

function ribbonMaterial(xray: boolean): Material {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  const col = attribute("rcol", "vec4") as N;
  const uv = attribute("ruv", "vec4") as N; // across 0…1, along (units), dashed, plain
  const across = uv.x.sub(0.5).abs().mul(2);
  const along = uv.y;
  // A darker felt edge and a running stitch in cream thread along each side.
  const rim = smoothstep(0.74, 0.9, across).mul(float(1).sub(uv.w));
  const stitchBand = smoothstep(0.5, 0.56, across).mul(float(1).sub(smoothstep(0.62, 0.68, across)));
  const stitch = stitchBand.mul(step(fract(along.mul(2.4)), 0.55)).mul(float(1).sub(uv.w));
  let rgb: N = mix(col.xyz, INK.mul(0.8).add(col.xyz.mul(0.25)), rim.mul(0.85));
  rgb = mix(rgb, vec3(1, 0.96, 0.86), stitch.mul(0.85));
  // Lanes of light: bright in the middle, soft at the sides.
  const glow = float(1).sub(across).pow(1.5);
  rgb = mix(rgb, col.xyz.mul(glow.mul(0.6).add(0.7)), uv.w);
  const dash = mix(float(1), step(fract(along.mul(0.9)), 0.62).mul(0.85).add(0.15), uv.z);
  const alpha = col.w.mul(dash).mul(mix(float(1), glow.add(0.15).min(1), uv.w));
  m.colorNode = vec4(rgb, 1);
  m.opacityNode = xray ? alpha.mul(0.32) : alpha;
  if (xray) {
    m.depthTest = false;
  } else {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
  }
  return m;
}

/** All the ribbons of one kind of layer, rebuilt as one mesh (a few hundred metres of path is cheap). */
export class Ribbons {
  readonly solid: Mesh;
  readonly xray: Mesh;
  private geo = new BufferGeometry();
  private cap = 0;

  constructor(parent: Object3D, order = 20) {
    this.solid = new Mesh(this.geo, ribbonMaterial(false));
    this.xray = new Mesh(this.geo, ribbonMaterial(true));
    for (const m of [this.solid, this.xray]) {
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = false;
      parent.add(m);
    }
    this.xray.renderOrder = order;
    this.solid.renderOrder = order + 1;
    this.alloc(4096);
  }

  private alloc(verts: number) {
    this.cap = verts;
    const mk = (n: number) => new BufferAttribute(new Float32Array(verts * n), n).setUsage(DynamicDrawUsage);
    this.geo.setAttribute("position", mk(3));
    this.geo.setAttribute("rcol", mk(4));
    this.geo.setAttribute("ruv", mk(4));
    this.geo.setIndex(new BufferAttribute(new Uint32Array(verts * 3), 1).setUsage(DynamicDrawUsage));
  }

  set(strips: Strip[]) {
    let verts = 0;
    for (const s of strips) if (s.pts.length >= 2) verts += s.pts.length * 2;
    if (verts > this.cap) {
      this.geo.dispose();
      this.alloc(Math.ceil(verts * 1.5));
    }
    const pos = this.geo.getAttribute("position").array as Float32Array;
    const col = this.geo.getAttribute("rcol").array as Float32Array;
    const uv = this.geo.getAttribute("ruv").array as Float32Array;
    const idx = this.geo.index!.array as Uint32Array;
    let v = 0, i = 0;
    for (const s of strips) {
      const n = s.pts.length;
      if (n < 2) continue;
      const lift = s.lift ?? 0.07, hw = s.width / 2;
      let along = 0;
      for (let k = 0; k < n; k++) {
        const p = s.pts[k]!, a = s.pts[Math.max(0, k - 1)]!, b = s.pts[Math.min(n - 1, k + 1)]!;
        if (k) along += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
        // Across: perpendicular to the way along, flat (in x/z); a vertical stretch falls back to x.
        let dx = b[0] - a[0], dz = b[2] - a[2];
        const l = Math.hypot(dx, dz);
        if (l < 1e-4) {
          dx = 1;
          dz = 0;
        } else {
          dx /= l;
          dz /= l;
        }
        const nx = -dz * hw, nz = dx * hw;
        for (let side = 0; side < 2; side++) {
          const sg = side ? 1 : -1, o = v * 3;
          pos[o] = p[0] + nx * sg;
          pos[o + 1] = p[1] + lift;
          pos[o + 2] = p[2] + nz * sg;
          const c = s.color, oc = v * 4;
          if (c.length === 4 && !(c instanceof Float32Array)) {
            col[oc] = c[0];
            col[oc + 1] = c[1];
            col[oc + 2] = c[2];
            col[oc + 3] = c[3];
          } else {
            col[oc] = c[k * 4]!;
            col[oc + 1] = c[k * 4 + 1]!;
            col[oc + 2] = c[k * 4 + 2]!;
            col[oc + 3] = c[k * 4 + 3]!;
          }
          uv[oc] = side;
          uv[oc + 1] = along;
          uv[oc + 2] = s.dashed ? 1 : 0;
          uv[oc + 3] = s.plain ? 1 : 0;
          v++;
        }
        if (k < n - 1) {
          const b0 = v - 2;
          idx[i++] = b0;
          idx[i++] = b0 + 1;
          idx[i++] = b0 + 2;
          idx[i++] = b0 + 1;
          idx[i++] = b0 + 3;
          idx[i++] = b0 + 2;
        }
      }
    }
    for (const name of ["position", "rcol", "ruv"]) {
      const a = this.geo.getAttribute(name) as BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, v * a.itemSize);
      a.needsUpdate = true;
    }
    this.geo.index!.clearUpdateRanges();
    this.geo.index!.addUpdateRange(0, i);
    this.geo.index!.needsUpdate = true;
    this.geo.setDrawRange(0, i);
  }

  set visible(on: boolean) {
    this.solid.visible = this.xray.visible = on;
  }
}

/** Felt-shaded handle material: lit a little from above, coloured per instance. */
function handleMaterial(opacity: number, xray: boolean): Material {
  const m = new MeshBasicNodeMaterial({ transparent: opacity < 1 || xray, depthWrite: !xray && opacity >= 1 });
  m.colorNode = vec3(normalWorld.y.mul(0.28).add(0.78));
  m.opacity = xray ? opacity * 0.38 : opacity;
  if (xray) m.depthTest = false;
  return m;
}

const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(), tmpP = new Vector3(), tmpC = new Color(), up = new Vector3(0, 1, 0);

/** A kind of handle, instanced: add them each rebuild, solid and x-ray in one go. */
export class Handles {
  readonly solid: InstancedMesh;
  readonly xray: InstancedMesh;
  private n = 0;
  /** Screen-size keeping: every instance is this much bigger (set per rebuild from the camera's distance). */
  k = 1;

  constructor(parent: Object3D, geo: BufferGeometry, cap: number, o: { opacity?: number; xray?: boolean; order?: number } = {}) {
    this.solid = new InstancedMesh(geo, handleMaterial(o.opacity ?? 1, false), cap);
    this.xray = new InstancedMesh(geo, handleMaterial(o.opacity ?? 1, true), cap);
    this.solid.setColorAt(0, new Color(1, 1, 1));
    this.xray.instanceMatrix = this.solid.instanceMatrix;
    this.xray.instanceColor = this.solid.instanceColor;
    this.solid.instanceMatrix.setUsage(DynamicDrawUsage);
    for (const m of [this.solid, this.xray]) {
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = false;
      m.count = 0;
      parent.add(m);
    }
    this.xray.visible = o.xray ?? true;
    this.xray.renderOrder = (o.order ?? 30);
    this.solid.renderOrder = (o.order ?? 30) + 1;
  }

  begin() {
    this.n = 0;
  }

  /** One more: at p, scaled (a number or x/y/z), coloured, turned about y (and tipped to point along `dir`). */
  add(p: V3 | Vector3, scale: number | V3, color: string | Color, yaw = 0, dir?: Vector3) {
    if (this.n >= this.solid.instanceMatrix.count) return;
    if (Array.isArray(p)) tmpP.set(p[0], p[1], p[2]);
    else tmpP.copy(p);
    if (typeof scale === "number") tmpS.setScalar(scale * this.k);
    else tmpS.set(scale[0] * this.k, scale[1], scale[2] * this.k);
    if (dir) tmpQ.setFromUnitVectors(up, dir);
    else tmpQ.setFromAxisAngle(up, yaw);
    tmpM.compose(tmpP, tmpQ, tmpS);
    this.solid.setMatrixAt(this.n, tmpM);
    this.solid.setColorAt(this.n, typeof color === "string" ? tmpC.set(color) : color);
    this.n++;
  }

  end() {
    this.solid.count = this.xray.count = this.n;
    this.solid.instanceMatrix.needsUpdate = true;
    if (this.solid.instanceColor) this.solid.instanceColor.needsUpdate = true;
  }

  set visible(on: boolean) {
    this.solid.visible = on;
    this.xray.visible = on;
  }
}

/** A colour as rgba (0…1). */
export function rgba(hex: string, a = 1): [number, number, number, number] {
  const c = new Color(hex);
  return [c.r, c.g, c.b, a];
}
