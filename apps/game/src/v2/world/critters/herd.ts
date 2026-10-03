import { DynamicDrawUsage, Euler, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, Quaternion, type Color } from "three/webgpu";
import { critterMaterial, type CritterShape } from "./kit";

/** Floats per instance: place (x, y, z, scale), orientation, pose A, pose B, tint (r, g, b, glow). */
const STRIDE = 20;

const q = new Quaternion();
const e = new Euler(0, 0, 0, "YXZ");

/**
 * All of one kind of critter: one instanced draw. Each instance is written every frame it moves
 * (place, orientation, pose, tint) and the lot goes up in one buffer upload.
 *
 * Pose: head pitch (+ nods down) and yaw (+ turns left), wing flap (+ up), legs (+ stretched:
 * fore legs reach forward, hind legs push back; for two legs, left forward), tail wag and lift
 * (+ up), aux (wings folded back along the body; ears flopped outward), squash (+ taller).
 */
export class Herd {
  readonly mesh: Mesh;
  readonly count: number;
  readonly kind: string;
  private data: Float32Array;
  private buf: InstancedInterleavedBuffer;
  private dirty = false;

  /** `size`: how much bigger than the kit this kind is drawn (toy-like next to a Driftling). */
  constructor(shape: CritterShape, count: number, shadows: boolean, private size = 1) {
    this.kind = shape.name;
    this.count = count;
    const g = new InstancedBufferGeometry();
    const src = shape.geometry;
    // Its own copy of the shape: the herd's geometry is freed with the island.
    for (const name of ["position", "normal", "color", "joint", "joint2"]) g.setAttribute(name, src.getAttribute(name).clone());
    g.setIndex(src.index!.clone());
    this.data = new Float32Array(Math.max(1, count) * STRIDE);
    for (let i = 0; i < count; i++) this.data.set([0, -500, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1], i * STRIDE);
    this.buf = new InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(DynamicDrawUsage);
    g.setAttribute("iPos", new InterleavedBufferAttribute(this.buf, 4, 0));
    g.setAttribute("iRot", new InterleavedBufferAttribute(this.buf, 4, 4));
    g.setAttribute("iPoseA", new InterleavedBufferAttribute(this.buf, 4, 8));
    g.setAttribute("iPoseB", new InterleavedBufferAttribute(this.buf, 4, 12));
    g.setAttribute("iTint", new InterleavedBufferAttribute(this.buf, 4, 16));
    g.instanceCount = count;
    this.mesh = new Mesh(g, critterMaterial());
    this.mesh.name = `critters:${shape.name}`;
    // Instances wander the whole island: never culled as one, and never picked by rays.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
    this.mesh.raycast = () => {};
  }

  /** Put instance i at (x, y, z), scaled, turned by yaw (about up), pitch (+ nose down) and roll. */
  place(i: number, x: number, y: number, z: number, s: number, yaw: number, pitch = 0, roll = 0) {
    q.setFromEuler(e.set(pitch, yaw, roll, "YXZ"));
    this.placeQ(i, x, y, z, s, q);
  }

  /** Put instance i at (x, y, z), scaled and oriented by a quaternion. */
  placeQ(i: number, x: number, y: number, z: number, s: number, r: Quaternion) {
    const d = this.data, o = i * STRIDE;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = s * this.size;
    d[o + 4] = r.x;
    d[o + 5] = r.y;
    d[o + 6] = r.z;
    d[o + 7] = r.w;
    this.dirty = true;
  }

  /** Hide instance i (scaled to nothing). */
  hide(i: number) {
    this.data[i * STRIDE + 3] = 0;
    this.dirty = true;
  }

  pose(i: number, headPitch: number, headYaw: number, wing: number, legs: number, tailWag = 0, tailLift = 0, aux = 0, squash = 0) {
    const d = this.data, o = i * STRIDE + 8;
    d[o] = headPitch;
    d[o + 1] = headYaw;
    d[o + 2] = wing;
    d[o + 3] = legs;
    d[o + 4] = tailWag;
    d[o + 5] = tailLift;
    d[o + 6] = aux;
    d[o + 7] = squash;
    this.dirty = true;
  }

  tint(i: number, c: Color, glow = 1) {
    const d = this.data, o = i * STRIDE + 16;
    d[o] = c.r;
    d[o + 1] = c.g;
    d[o + 2] = c.b;
    d[o + 3] = glow;
    this.dirty = true;
  }

  glow(i: number, glow: number) {
    this.data[i * STRIDE + 19] = glow;
    this.dirty = true;
  }

  /** Where instance i is now (null while it's hidden). */
  positionOf(i: number): [number, number, number] | null {
    const d = this.data, o = i * STRIDE;
    return d[o + 3]! > 0 ? [d[o]!, d[o + 1]!, d[o + 2]!] : null;
  }

  /** Send this frame's changes up (one upload, only if anything changed). */
  commit() {
    if (!this.dirty) return;
    this.dirty = false;
    this.buf.needsUpdate = true;
  }
}
