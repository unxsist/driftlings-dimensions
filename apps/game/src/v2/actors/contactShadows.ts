import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Vector3 } from "three/webgpu";
import { attribute, color, float, length, uv } from "three/tsl";
import { fade } from "../gfx/tslUtil";

/**
 * A soft pool of shade on the ground under each Driftling: it sits them on the ground and lifts
 * them off busy grass, on every preset (the sun's shadows go with the low one). Under one in the
 * air (a fall, a lift) it stays on the ground below, fainter and wider the higher it is. One
 * instanced draw for the whole crowd. Warm brown, never black (docs/art/ART_DIRECTION.md).
 */
export class ContactShadows {
  readonly mesh: InstancedMesh;
  private fadeAttr: InstancedBufferAttribute;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private p = new Vector3();
  private n = 0;

  constructor(private max: number) {
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.fadeAttr = new InstancedBufferAttribute(new Float32Array(max), 1);
    this.fadeAttr.setUsage(DynamicDrawUsage);
    geo.setAttribute("aFade", this.fadeAttr);
    const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const r = length(uv().sub(0.5)).mul(2);
    mat.colorNode = color("#2c1a0e");
    mat.opacityNode = fade(1, 0.15, r).mul(float(0.5)).mul(attribute("aFade", "float"));
    this.mesh = new InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 1;
    this.m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(0, this.m);
  }

  begin() {
    this.n = 0;
  }

  /** A pool under (x, z) on ground at `ground`, for a Driftling `height` above it, `size` big. */
  put(x: number, ground: number, z: number, height: number, size: number) {
    if (this.n >= this.max) return;
    const up = Math.max(0, height);
    const k = Math.max(0, 1 - up / 6);
    if (k <= 0) return;
    const r = 0.86 * size * (1 + up * 0.12);
    this.m.compose(this.p.set(x, ground + 0.03, z), this.q, this.s.set(r, 1, r));
    this.mesh.setMatrixAt(this.n, this.m);
    this.fadeAttr.setX(this.n, k * k);
    this.n++;
  }

  end() {
    if (!this.n) {
      this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(0, this.m);
    }
    this.mesh.count = Math.max(1, this.n);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }
}
