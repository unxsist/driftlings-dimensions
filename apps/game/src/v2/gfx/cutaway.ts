import { Vector3 } from "three/webgpu";
import { cameraPosition, clamp, dot, float, fract, length, mod, positionWorld, screenCoordinate, uniform, vec2 } from "three/tsl";
import { fade } from "./tslUtil";

/**
 * Keep the view clear without ever moving the camera: anything between the camera and the
 * point you're looking at dissolves in a soft dithered window. Ground below the focus is
 * left alone, so the driftlings never lose the floor under their feet.
 */
export const cutaway = {
  focus: uniform(new Vector3()),
  radius: uniform(2.2),
  on: uniform(1),
  /** The camera's position, for passes that have no camera of their own (the grass compute). */
  camera: uniform(new Vector3()),
};

/** 0..1: how strongly this fragment should give way to the view. */
export function cutawayMask() {
  return cutawayMaskAt(positionWorld, cameraPosition);
}

/** 0..1: how strongly a point `p` should give way to the view from `cam`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function cutawayMaskAt(p: any, cam: any) {
  const f = cutaway.focus;
  const seg = f.sub(cam);
  const t = clamp(dot(p.sub(cam), seg).div(dot(seg, seg)), 0, 1);
  const d = length(p.sub(cam.add(seg.mul(t))));
  const inTube = fade(cutaway.radius as never, cutaway.radius.mul(0.45) as never, d);
  // Only in front of the focus (not the spot it's standing on) and not below its level.
  const before = fade(0.93, 0.8, t);
  const above = fade(0.15, 0.7, p.y.sub(f.y));
  return inTube.mul(before).mul(above).mul(cutaway.on);
}

/** Ordered 4×4 dither threshold in screen space (a painterly stipple rather than a hard hole). */
export function dither4() {
  const c = mod(screenCoordinate.xy, 4).floor();
  // Bayer index via a small arithmetic hash that tiles every 4 px.
  const i = c.x.add(c.y.mul(4));
  return fract(i.mul(0.6180339).add(float(0.5).mul(fract(vec2(c.x, c.y).dot(vec2(0.5, 0.25))))));
}

/** Multiply into an alpha-tested material's opacity: 0 where the window is open. */
export function cutawayOpacity() {
  return cutawayMask().greaterThan(dither4()).select(float(0), float(1));
}
