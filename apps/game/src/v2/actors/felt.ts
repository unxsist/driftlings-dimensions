import { Color, MeshPhysicalNodeMaterial, type Material } from "three/webgpu";
import { attribute, color, float, mix, mx_noise_float, normalView, positionLocal, pow, dot, normalize, positionViewDirection, vec3 } from "three/tsl";
import { fade } from "../gfx/tslUtil";

/**
 * Felt: very rough diffuse with a soft sheen lobe, fine fibre noise breaking up the
 * colour, and a fuzzy rim that catches the light (the thing that makes plush read as plush).
 */
export function feltMaterial(src: Material & { color?: Color; vertexColors?: boolean }): MeshPhysicalNodeMaterial {
  const base = src.color ? src.color.clone() : new Color("#ffffff");
  const m = new MeshPhysicalNodeMaterial({ roughness: 0.92, metalness: 0, sheen: 1, sheenRoughness: 0.55 });
  const p = positionLocal.mul(90);
  const fibres = mx_noise_float(p).mul(0.5).add(mx_noise_float(p.mul(2.7)).mul(0.25));
  const tint = color(base);
  const vc = src.vertexColors ? attribute("color", "vec3") : vec3(1);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  m.colorNode = tint.mul(vc as any).mul(float(0.9).add(fibres.mul(0.12)));
  m.sheenNode = mix(tint, vec3(1), 0.25).mul(0.6);
  // Fuzzy rim: fibres standing proud of the silhouette glow softly.
  const ndv = dot(normalize(normalView), positionViewDirection).abs();
  const rim = pow(fade(1.0, 0.0, ndv), float(2.5));
  // (Bright enough to lift a Driftling off busy grass and dark moss: it reads at any zoom.)
  m.emissiveNode = mix(tint, vec3(1, 0.93, 0.85), 0.25).mul(rim.mul(0.2));
  return m;
}
