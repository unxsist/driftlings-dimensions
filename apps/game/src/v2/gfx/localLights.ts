import { AnalyticLightNode, Color, Light, Object3D, PointLight, Vector3, Vector4, type Camera, type ColorRepresentation, type Scene, type WebGPURenderer } from "three/webgpu";
import { If, Loop, directPointLight, int, positionView, renderGroup, uniform, uniformArray } from "three/tsl";

/**
 * Point lights for the little lights everywhere (lanterns, signposts, the portal, campfires…).
 *
 * three.js compiles every PointLight into every lit shader and works out each one, in full, for
 * every pixel, however far away; adding or removing one recompiles every lit material (a hitch
 * mid-game). Here all of them share one light in the scene: a pool of slots in uniforms that the
 * shader loops over, skipping, with one distance test, every light whose range doesn't reach the
 * pixel. Same falloff and shading as three's point lights; lights coming, going and moving only
 * change uniforms.
 *
 * `LocalLight` is a drop-in for `PointLight` (colour, intensity, distance, decay, position,
 * visible); `installLocalLights` once per scene; `syncLocalLights` every frame before rendering
 * (positions go in already in the camera's view space, so the shader does no transforms).
 */
export const MAX_LOCAL_LIGHTS = 32;

/** View-space position + reach (w), and colour × intensity + decay (w), per slot. */
const posSlots = Array.from({ length: MAX_LOCAL_LIGHTS }, () => new Vector4(0, -9999, 0, 1));
const colSlots = Array.from({ length: MAX_LOCAL_LIGHTS }, () => new Vector4(0, 0, 0, 2));
// Shared per render, not per object: in three's default (object) group, every lit mesh drawn
// uploaded both arrays again, every frame (over 500 small buffer writes a frame, more than half
// of all of them). In the render group they go up once per render pass.
const posNode = uniformArray(posSlots, "vec4").setGroup(renderGroup);
const colNode = uniformArray(colSlots, "vec4").setGroup(renderGroup);
const countNode = uniform(0, "int").setGroup(renderGroup);

const all = new Set<LocalLight>();
/** `?classiclights`: draw them as ordinary three.js PointLights instead (to compare). */
const classic = new URLSearchParams(location.search).has("classiclights");

export class LocalLight extends Object3D {
  readonly isLocalLight = true;
  color: Color;
  intensity: number;
  /** Reach: the light fades to nothing here (0: unlimited). */
  distance: number;
  decay: number;
  private classicLight: PointLight | null = null;
  constructor(color: ColorRepresentation = 0xffffff, intensity = 1, distance = 0, decay = 2) {
    super();
    this.color = new Color(color);
    this.intensity = intensity;
    this.distance = distance;
    this.decay = decay;
    all.add(this);
    if (classic) this.add((this.classicLight = new PointLight(color, intensity, distance, decay)));
  }
  /** Forget this light for good (it's also skipped whenever it isn't in the scene). */
  forget() {
    all.delete(this);
  }
}

/** The one scene light that stands for the whole pool. */
class LocalLightsMarker extends Light {
  constructor() {
    super(0xffffff, 1);
  }
}

class LocalLightsNode extends AnalyticLightNode<Light> {
  static get type() {
    return "LocalLightsNode";
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override setup(builder: any): any {
    const { lightingModel, reflectedLight } = builder.context;
    const pv = builder.context.positionView || positionView;
    Loop({ start: int(0), end: countNode, type: "int", condition: "<" }, ({ i }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const p: any = posNode.element(i), c: any = colNode.element(i);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lightVector: any = p.xyz.sub(pv);
      If(lightVector.length().lessThan(p.w), () => {
        const { lightDirection, lightColor } = directPointLight({ color: c.xyz, lightVector, cutoffDistance: p.w, decayExponent: c.w } as never) as never as { lightDirection: unknown; lightColor: unknown };
        lightingModel.direct({ lightDirection, lightColor, lightNode: this, reflectedLight }, builder);
      });
    });
  }
}

/** Teach this renderer the pooled light, and put the pool into this scene. */
export function installLocalLights(renderer: WebGPURenderer, scene: Scene) {
  const lib = (renderer as unknown as { library: { addLight(node: unknown, light: unknown): void; getLightNodeClass(l: unknown): unknown } }).library;
  if (!lib.getLightNodeClass(LocalLightsMarker)) lib.addLight(LocalLightsNode, LocalLightsMarker);
  scene.add(new LocalLightsMarker());
}

const tmp = new Vector3();
/** Fill the slots from the lights in this scene, visible and lit, as seen from `camera`. */
export function syncLocalLights(scene: Scene, camera: Camera) {
  camera.updateMatrixWorld();
  let k = 0;
  for (const l of all) {
    const c = l["classicLight"];
    if (c) {
      c.color.copy(l.color);
      c.intensity = l.intensity;
      c.distance = l.distance;
      c.decay = l.decay;
      continue;
    }
    if (k >= MAX_LOCAL_LIGHTS) break;
    if (l.intensity <= 0) continue;
    // In the scene and visible all the way up?
    let o: Object3D | null = l, shown = true;
    while (o && o !== scene) {
      if (!o.visible) {
        shown = false;
        break;
      }
      o = o.parent;
    }
    if (!shown || o !== scene) continue;
    l.getWorldPosition(tmp).applyMatrix4(camera.matrixWorldInverse);
    posSlots[k]!.set(tmp.x, tmp.y, tmp.z, l.distance > 0 ? l.distance : 1e4);
    colSlots[k]!.set(l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, l.decay);
    k++;
  }
  countNode.value = k;
}
