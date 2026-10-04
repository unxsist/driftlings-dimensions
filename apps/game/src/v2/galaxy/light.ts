import { AdditiveBlending, Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type DirectionalLight, type HemisphereLight } from "three/webgpu";
import { abs, attribute, cameraPosition, cameraProjectionMatrix, cross, float, length, modelViewMatrix, normalize, positionGeometry, pow, sin, smoothstep, uniform, uv, varying, vec4 } from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { DUSK, LOOK, clock, driftSky, tone } from "./atmosphere";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/**
 * The galaxy's light: shafts of sun slanting down through the gaps in the clouds, each slowly
 * brightening and fading on its own, and a slow day: over a few minutes the sky, the sea, the
 * clouds and the light drift from the golden sunset toward a deeper rose and violet one and back
 * (never past golden hour). Both run on the galaxy's clock, so they stand still for reduced motion.
 */

/** How long one drift from golden to rose and back takes (seconds). */
const DAY = 210;

/** Where the shafts fall: their top (high over the worlds) and how wide they are. */
export function sunShafts(sun: Vector3, tops: { at: Vector3; width: number }[]): Mesh {
  const g = new InstancedBufferGeometry();
  // Along its length in a few steps (it widens as it falls).
  const quad = new PlaneGeometry(1, 1, 1, 6);
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("uv", quad.getAttribute("uv"));
  const P = new Float32Array(tops.length * 4);
  tops.forEach((t, i) => P.set([t.at.x, t.at.y, t.at.z, t.width], i * 4));
  g.setAttribute("aS", new InstancedBufferAttribute(P, 4));
  g.instanceCount = tops.length;
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
  const s: N = attribute("aS", "vec4");
  const down: N = uniform(sun.clone().normalize().negate());
  const LEN = 74;
  // 0 at the top, 1 at the foot.
  const along: N = float(0.5).sub(positionGeometry.y);
  const p: N = s.xyz.add(down.mul(along.mul(LEN)));
  // (Across it, facing the camera: this way round, its front face is toward the camera.)
  const side: N = normalize(cross(normalize(cameraPosition.sub(p)), down));
  const pos: N = p.add(side.mul(positionGeometry.x.mul(s.w).mul(along.mul(0.7).add(1))));
  m.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(pos, 1)));
  const v: N = varying(along, "vShaftAlong");
  // Only from afar: close up, a shaft would stand in the way like a stage light.
  const seen: N = smoothstep(30.0, 75.0, varying(length(cameraPosition.sub(p)), "vShaftDist"));
  const u: N = uv().x;
  const id: N = s.x.mul(0.37).add(s.z.mul(0.21));
  const across: N = pow(fade(1, 0, abs(u.mul(2).sub(1))), 1.6);
  // Streaks of light and shade inside the shaft, sliding slowly.
  const streaks: N = sin(u.mul(19).add(id.mul(7)).add(clock.mul(0.05))).mul(sin(u.mul(7.3).sub(clock.mul(0.031)).add(id))).mul(0.35).add(0.65);
  // Lit from where it comes down past the worlds to where it meets the cloud sea (high up it's
  // clear air: it would only veil the islands).
  const ends: N = smoothstep(0.3, 0.6, v).mul(fade(1.0, 0.82, v));
  // Each shaft brightens and fades on its own beat (about half of them showing at once).
  const breathe: N = smoothstep(-0.2, 0.9, sin(clock.mul(0.042).add(id.mul(6.283))));
  m.colorNode = vec4(tone.cloudRim.mul(across.mul(streaks).mul(ends).mul(breathe).mul(seen).mul(0.2)), 1);
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.raycast = () => {};
  mesh.name = "galaxy:shafts";
  return mesh;
}

const ca = new Color(), cb = new Color();
/** ?day=0…1 holds the drift there (0 golden, 1 rose), to look at either end. */
const heldDay = new URLSearchParams(location.search).get("day");
/**
 * The slow day: where the sky is in its drift (by the galaxy's clock), with the sun's and the
 * sky light's colour and strength following.
 */
export function driftDay(t: number, sun: DirectionalLight, hemi: HemisphereLight) {
  const w = heldDay !== null ? Math.min(1, Math.max(0, Number(heldDay))) : 0.5 - 0.5 * Math.cos((t / DAY) * Math.PI * 2);
  driftSky(w);
  sun.color.copy(ca.set(LOOK.sun[0]).lerp(cb.set(DUSK.sun[0]), w));
  sun.intensity = LOOK.sun[1] + (DUSK.sun[1] - LOOK.sun[1]) * w;
  hemi.color.copy(ca.set(LOOK.hemi[0]).lerp(cb.set(DUSK.hemi[0]), w));
  hemi.groundColor.copy(ca.set(LOOK.hemi[1]).lerp(cb.set(DUSK.hemi[1]), w));
  hemi.intensity = LOOK.hemi[2] + (DUSK.hemi[2] - LOOK.hemi[2]) * w;
}

/** The shafts' tops: in the open sky between the worlds, high up, so they fall through the gaps. */
export function shaftTops(middle: Vector3, worlds: Vector3[], n: number, sun: Vector3): { at: Vector3; width: number }[] {
  const down = sun.clone().normalize().negate();
  let seed = 61;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out: { at: Vector3; width: number }[] = [];
  for (let tries = 0; out.length < n && tries < 300; tries++) {
    const a = rnd() * Math.PI * 2, d = 10 + rnd() * 70;
    const at = new Vector3(middle.x + Math.cos(a) * d, 34 + rnd() * 12, middle.z + Math.sin(a) * d);
    // Its foot (where it meets the cloud sea) clear of every world's middle.
    const foot = at.clone().addScaledVector(down, 60);
    if (worlds.some((w) => Math.hypot(w.x - foot.x, w.z - foot.z) < 12)) continue;
    if (out.some((o) => o.at.distanceTo(at) < 18)) continue;
    out.push({ at, width: 3 + rnd() * 3.5 });
  }
  return out;
}
