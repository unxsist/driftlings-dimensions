import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Vector3 } from "three/webgpu";
import { abs, attribute, color, float, fract, length, time, uniform, uv } from "three/tsl";
import { fade } from "../gfx/tslUtil";

/**
 * Rings on the water round a Driftling in it (washed back by the tide, or paddling a raft): the
 * water line drawn where it meets the body, so it reads as wading, not as legs through the sand.
 * Two rings spread and fade from each, slowly; with reduced motion one ring holds still. One
 * instanced draw.
 */
export class Ripples {
  readonly mesh: InstancedMesh;
  private phase: InstancedBufferAttribute;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private p = new Vector3();
  private n = 0;
  /** 1: the rings spread; 0: still (reduced motion). */
  readonly flow = uniform(1);

  constructor(private max: number) {
    const geo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.phase = new InstancedBufferAttribute(new Float32Array(max), 1);
    this.phase.setUsage(DynamicDrawUsage);
    geo.setAttribute("aPhase", this.phase);
    const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const r = length(uv().sub(0.5)).mul(2);
    const ring = (k: number) => {
      // Where this ring is now (still: halfway out), and a soft band there fading as it spreads.
      const at = fract(time.mul(0.55).add(attribute("aPhase", "float")).add(k)).mul(this.flow).add(float(0.55).mul(float(1).sub(this.flow)));
      return fade(0.07, 0, abs(r.sub(at.mul(0.8).add(0.2)))).mul(float(1).sub(at));
    };
    mat.colorNode = color("#f4fbff");
    mat.opacityNode = ring(0).add(ring(0.5).mul(this.flow)).mul(0.55);
    this.mesh = new InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4;
    this.mesh.count = 1;
    this.m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(0, this.m);
  }

  begin(still: boolean) {
    this.n = 0;
    this.flow.value = still ? 0 : 1;
  }

  /** Rings round (x, z) on water at height `y`, for Driftling i. */
  put(i: number, x: number, y: number, z: number) {
    if (this.n >= this.max) return;
    this.m.compose(this.p.set(x, y + 0.01, z), this.q, this.s.set(1.5, 1, 1.5));
    this.mesh.setMatrixAt(this.n, this.m);
    this.phase.setX(this.n, (i * 0.37) % 1);
    this.n++;
  }

  end() {
    if (!this.n) {
      this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(0, this.m);
    }
    this.mesh.count = Math.max(1, this.n);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.phase.needsUpdate = true;
  }
}
