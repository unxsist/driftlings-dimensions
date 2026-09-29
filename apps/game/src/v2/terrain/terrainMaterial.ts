import { fade } from "../gfx/tslUtil";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { attribute, color, float, mix, mx_fractal_noise_float, mx_noise_float, normalWorld, positionWorld, smoothstep, vec3 } from "three/tsl";

/**
 * Painterly terrain: lush grass on gentle tops, warm soil on banks, cool stone below with
 * moss creeping over its upper faces, wet sand in the stream bed. All procedural (no
 * textures), broken up with multi-scale noise so nothing reads as tiles.
 */
export function terrainMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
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
  const stone = mix(stoneBase, moss, mossy.mul(0.85));

  const col = soilLayer.mul(w.x).add(stone.mul(w.y)).add(wood.mul(w.z)).add(sand.mul(w.w));
  // Subtle cavity darkening from noise, plus a warm bounce tint on downward faces.
  const cavity = float(0.88).add(n3.mul(0.12));
  const bounce = mix(vec3(1), vec3(1.08, 0.95, 0.85), fade(0.0, -0.8, up));
  m.colorNode = col.mul(cavity).mul(bounce);
  m.roughnessNode = mix(float(0.95), float(0.55), w.w.mul(0.6));
  // Builder planks exist in the field as thick wooden slabs (so lemmings can walk them) but
  // are drawn as crafted plank props instead: cut the wood-dominant surface out of the mesh.
  m.opacityNode = float(1).sub(smoothstep(0.35, 0.55, w.z));
  m.alphaTest = 0.5;
  return m;
}
