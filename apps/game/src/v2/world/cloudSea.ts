import { fade } from "../gfx/tslUtil";
import { palette } from "./theme";
import { DoubleSide, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from "three/webgpu";
import { color, mix, mx_fractal_noise_float, positionWorld, smoothstep, time, vec3, length, vec2, float } from "three/tsl";

/**
 * A golden sea of clouds far below the island, so the floating world has somewhere
 * magical to float above (Laputa, not a void).
 */
export function makeCloudSea(cx: number, cz: number, y: number) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const p = positionWorld;
  const drift = vec3(time.mul(0.35), 0, time.mul(0.12));
  const big = mx_fractal_noise_float(p.mul(0.012).add(drift.mul(0.012)), 4, 2.1, 0.55);
  const small = mx_fractal_noise_float(p.mul(0.05).add(drift.mul(0.05)), 3, 2.0, 0.5);
  const dens = smoothstep(-0.1, 0.45, big.add(small.mul(0.35)));
  const lit = mix(palette.cloudLit, palette.cloudBright, smoothstep(0.2, 0.9, small.mul(0.5).add(big)));
  const shade = mix(palette.cloudShade, lit, dens);
  const r = length(vec2(p.x.sub(cx), p.z.sub(cz)));
  const edgeFade = fade(900, 250, r);
  m.colorNode = shade;
  m.opacityNode = dens.mul(0.97).add(0.25).clamp(0, 1).mul(edgeFade);
  const mesh = new Mesh(new PlaneGeometry(2200, 2200, 1, 1), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(cx, y, cz);
  mesh.renderOrder = -5;
  return mesh;
}
