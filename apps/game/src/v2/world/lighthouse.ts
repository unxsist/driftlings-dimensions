import { AdditiveBlending, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, Vector3, type Object3D } from "three/webgpu";
import { color, float, pow, uv } from "three/tsl";
import { LocalLight } from "../gfx/localLights";
import { fade } from "../gfx/tslUtil";
import { settings } from "../ui/settings";

/** How long the lighthouse's beams reach (world units, at the kit's own size). */
const REACH = 9;

let beamMat: MeshBasicNodeMaterial | null = null;
/** One shared material for every beam: warm light, brightest at the lamp, fading along its length. */
function material() {
  if (beamMat) return beamMat;
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, fog: false });
  // A cone's uv.y runs from its base (0, far end) to its tip (1, the lamp).
  const along = uv().y;
  m.colorNode = color("#ffd890").mul(1.4);
  m.opacityNode = pow(along, float(1.6)).mul(fade(0.0, 0.25, along)).mul(0.32);
  beamMat = m;
  return m;
}

/**
 * Coral Cove's lighthouse comes alive: a warm light at its lamp (`lighthouse_hub` in the kit) and
 * two soft beams sweeping slowly round from it. The beams stand still with reduced motion.
 * Returns the pieces to add beside the placed lighthouse (they move, so they're kept out of the
 * static merge).
 */
export function lighthouseLamp(parts: Map<string, Object3D> | undefined, lighthouse: Object3D): Group | null {
  const hub = parts?.get("lighthouse_hub");
  if (!hub) return null;
  const g = new Group();
  g.userData.dynamic = true;
  g.position.copy(hub.position).multiplyScalar(lighthouse.scale.x).applyAxisAngle(UP, lighthouse.rotation.y).add(lighthouse.position);
  const light = new LocalLight("#ffc46a", 3.2, 9, 1.6);
  g.add(light);
  const turn = new Group();
  for (const side of [1, -1]) {
    const beam = new Mesh(new ConeGeometry(1.1, REACH, 20, 1, true), material());
    beam.rotation.z = (side * Math.PI) / 2;
    beam.position.x = (side * REACH) / 2;
    beam.renderOrder = 4;
    beam.castShadow = false;
    turn.add(beam);
  }
  turn.rotation.y = lighthouse.rotation.y;
  let last = performance.now();
  turn.children[0]!.onBeforeRender = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!settings().access.reduceMotion) turn.rotation.y += dt * 0.45;
  };
  g.add(turn);
  return g;
}

const UP = new Vector3(0, 1, 0);
