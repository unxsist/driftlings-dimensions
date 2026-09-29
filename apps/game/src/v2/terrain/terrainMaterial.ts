import { fade } from "../gfx/tslUtil";
import { cutawayOpacity } from "../gfx/cutaway";
import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import { abs, attribute, cameraPosition, color, dot, float, frontFacing, min, mix, normalize, uniform, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_vec2, normalWorld, positionWorld, sin, smoothstep, vec3 } from "three/tsl";

/**
 * Painterly terrain: lush grass on gentle tops, warm soil on banks, cool stone below with
 * moss creeping over its upper faces, wet sand in the stream bed. All procedural (no
 * textures), broken up with multi-scale noise so nothing reads as tiles.
 */
/** Per-world terrain look (set by the world before it builds). */
export const terrainLook = {
  /** How much moss covers up-facing stone: lush meadow rocks vs a bare rocky gully. */
  stoneMoss: uniform(0.85),
};

export function terrainMaterial(): MeshStandardNodeMaterial {
  // Double-sided: where the cutaway opens a window, the inside shows as a soil cross-section.
  const m = new MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0, side: DoubleSide });
  const w = attribute("matw", "vec4");
  const p = positionWorld;
  const up = normalWorld.y;

  const n1 = mx_fractal_noise_float(p.mul(0.35), 3, 2.0, 0.5);
  const n2 = mx_noise_float(p.mul(2.2));
  const n3 = mx_noise_float(p.mul(7.5));

  const grassA = color("#6fae4a"), grassB = color("#a8c95a"), grassC = color("#3f7d3a");
  const grass = mix(mix(grassA, grassB, smoothstep(-0.2, 0.5, n1)), grassC, smoothstep(0.2, 0.7, n2).mul(0.35));
  const soil = mix(color("#6e4a36"), color("#94684a"), smoothstep(-0.3, 0.4, n1.add(n3.mul(0.3))));
  const stoneBase = mix(color("#7d7a86"), color("#a49e98"), smoothstep(-0.4, 0.5, n1.add(n3.mul(0.4))));
  const moss = mix(color("#4f7f36"), color("#8fb04c"), smoothstep(-0.3, 0.6, n2));
  const sand = mix(color("#c9a877"), color("#e0c99b"), smoothstep(-0.3, 0.4, n3));
  const wood = color("#a0703f");

  // Grass on gentle slopes of soil; moss on upward-facing stone.
  const grassy = smoothstep(0.55, 0.78, up.add(n2.mul(0.08)));
  const soilLayer = mix(soil, grass, grassy);
  const mossy = smoothstep(0.35, 0.75, up.add(n1.mul(0.3)));
  const stone = mix(stoneBase, moss, mossy.mul(terrainLook.stoneMoss));

  let col = soilLayer.mul(w.x).add(stone.mul(w.y)).add(wood.mul(w.z)).add(sand.mul(w.w));
  // Crumble (the mesher's half stone, half sand): pale layered sandstone, crazed with dark
  // cracks, so it reads as "this could break" at a glance.
  const crumble = smoothstep(0.22, 0.4, min(w.y, w.w));
  const cells = mx_worley_noise_vec2(p.mul(vec3(2.2, 3.2, 2.2)));
  const crack = float(1).sub(smoothstep(0.02, 0.09, cells.y.sub(cells.x)));
  const strata = abs(sin(p.y.mul(7).add(n1.mul(2.5)))).mul(0.12);
  const sandstone = mix(color("#e2c79a"), color("#caa475"), smoothstep(-0.3, 0.5, n2).add(strata)).mul(float(1).sub(crack.mul(0.55)));
  col = mix(col, sandstone, crumble);
  // Subtle cavity darkening from noise, plus a warm bounce tint on downward faces.
  const cavity = float(0.88).add(n3.mul(0.12));
  const bounce = mix(vec3(1), vec3(1.08, 0.95, 0.85), fade(0.0, -0.8, up));
  const cutFace = mix(color("#4a3326"), color("#6b4a36"), mx_noise_float(p.mul(3)).mul(0.5).add(0.5));
  m.colorNode = frontFacing.select(col.mul(cavity).mul(bounce), cutFace) as never;
  m.roughnessNode = mix(float(0.95), float(0.55), w.w.mul(0.6));
  // Builder planks exist in the field as thick wooden slabs (so lemmings can walk them) but
  // are drawn as crafted plank props instead: cut the wood-dominant surface out of the mesh.
  // …and dissolve whatever stands between the camera and what you're looking at.
  m.opacityNode = float(1).sub(smoothstep(0.35, 0.55, w.z)).mul(cutawayOpacity());
  m.alphaTest = 0.5;
  return m;
}

/**
 * The other phase as a watercolor ghost: an unlit violet-teal wash with pigment
 * granulation and inked edges, painting only surfaces the phases don't share. Drawn on top
 * (no depth test), faintly, so an echo-only hole still shows through today's meadow.
 */
export function ghostMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: DoubleSide });
  const p = positionWorld;
  const shared = attribute("bothPhases", "float");
  const view = normalize(cameraPosition.sub(p));
  const facing = abs(dot(normalWorld, view));
  const edge = float(1).sub(facing).pow(2.5);
  const grain = mx_fractal_noise_float(p.mul(1.8), 3, 2, 0.5).mul(0.5).add(0.5);
  const bloom = mx_noise_float(p.mul(0.25)).mul(0.5).add(0.5);
  const wash = mix(color("#7fb6d6"), color("#a98ee0"), bloom);
  m.colorNode = mix(wash, color("#3c2d6e"), edge.mul(0.8));
  m.opacityNode = float(1).sub(shared).mul(grain.mul(0.25).add(0.2).add(edge.mul(0.45)));
  return m;
}
