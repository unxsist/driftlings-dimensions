import { fade } from "../gfx/tslUtil";
import { BackSide, Mesh, MeshBasicNodeMaterial, SphereGeometry, Vector3 } from "three/webgpu";
import { color, dot, float, max, mix, mx_fractal_noise_float, normalize, positionLocal, pow, smoothstep, time, uniform, vec3 } from "three/tsl";

/**
 * Painterly golden-hour sky: a warm horizon glow under a soft blue zenith, a bright sun
 * halo (the only part hot enough to bloom), and slow drifting cloud wisps.
 */
export function makeSky(sunDir: Vector3) {
  const sun = uniform(sunDir.clone().normalize());
  const zenith = uniform(color("#6f9fd8"));
  const mid = uniform(color("#f2b98f"));
  const horizon = uniform(color("#ffd9a8"));
  const below = uniform(color("#b9a7d6"));
  /** How much of the sun's halo shows (0 at night: the moon is drawn on its own). */
  const sunGlow = uniform(1);
  const mat = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  const d = normalize(positionLocal);
  const y = d.y;
  const up = mix(mix(horizon, mid, smoothstep(0.0, 0.18, y)), zenith, smoothstep(0.12, 0.75, y));
  const down = mix(horizon, below, fade(0.0, -0.4, y));
  const base = mix(down, up, smoothstep(-0.02, 0.02, y));
  const s = max(dot(d, sun), 0);
  const halo = pow(s, float(8)).mul(0.35).add(pow(s, float(64)).mul(0.9)).add(pow(s, float(900)).mul(4));
  const sunCol = vec3(1.0, 0.8, 0.55);
  // Soft cloud wisps in a band above the horizon.
  const cl = mx_fractal_noise_float(vec3(d.x.mul(3), d.y.mul(9), d.z.mul(3)).add(vec3(time.mul(0.004), 0, 0)), 4, 2, 0.5);
  const band = smoothstep(0.02, 0.1, y).mul(fade(0.5, 0.2, y));
  const clouds = smoothstep(0.05, 0.4, cl).mul(band).mul(0.55);
  const cloudCol = mix(vec3(1.0, 0.86, 0.75), vec3(1.0, 0.95, 0.9), s);
  mat.colorNode = mix(base, cloudCol, clouds).add(sunCol.mul(halo).mul(sunGlow));
  const mesh = new Mesh(new SphereGeometry(900, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, sun, zenith, mid, horizon, below, sunGlow };
}
