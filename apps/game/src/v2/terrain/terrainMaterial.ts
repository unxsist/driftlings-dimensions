import { cutOut, fade } from "../gfx/tslUtil";
import { cutawayOpacity } from "../gfx/cutaway";
import { DataTexture, DoubleSide, LinearFilter, MeshBasicNodeMaterial, MeshStandardNodeMaterial, RGBAFormat, UnsignedByteType } from "three/webgpu";
import { palette } from "../world/theme";
import { Fn, If, abs, attribute, cameraPosition, color, dot, float, floor, fract, frontFacing, min, mix, normalize, texture, uniform, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_vec2, normalWorld, positionWorld, sin, smoothstep, vec2, vec3 } from "three/tsl";

/**
 * Painterly terrain: lush grass on gentle tops, warm soil on banks, cool stone below with
 * moss creeping over its upper faces, wet sand in the stream bed. All procedural (no
 * textures), broken up with multi-scale noise so nothing reads as tiles.
 */
/** Per-world terrain look (set by the world before it builds). */
export const terrainLook = {
  /** How much moss covers up-facing stone: lush meadow rocks vs a bare rocky gully. */
  stoneMoss: uniform(0.85),
  /** Sandy dirt along the paths (0 … 1) and rock on steep soil faces (0 … 1), per world. */
  pathDirt: uniform(0),
  cliffStone: uniform(0),
  /** World x, z → the path map's uv. */
  pathScale: uniform(vec2(0, 0) as never) as any,
};

/**
 * The rock an island hangs from, as its terrain draws it (the level's WorldDef `root`): the world
 * y of its top, how deep it hangs, and how tall its strata are. Each terrain material has its
 * own (a teaching demo's island beside the level's); far below everything until it's set.
 */
export interface RootLook {
  top: { value: number };
  depth: { value: number };
  band: { value: number };
}

/** Set a terrain material's root (from the level's WorldDef `root`; unset: no root drawn). */
export function setRootLook(m: MeshStandardNodeMaterial, root: { rim: number; bottom: number; band: number } | undefined) {
  const r = m.userData.root as RootLook | undefined;
  if (!r) return;
  r.top.value = root?.rim ?? -999;
  r.depth.value = root ? Math.max(4, root.rim - root.bottom) : 20;
  r.band.value = root?.band ?? 3;
}

/** Distance to the nearest path, ÷ 3, in red (far everywhere until a level sets its map). */
const far = new DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1, RGBAFormat, UnsignedByteType);
far.needsUpdate = true;
const pathTex = texture(far);

/** The level's path map (from its WorldDef): the terrain draws dirt along the paths from it. */
export function setPathMap(m: { dist: Float32Array; nx: number; nz: number; cell: number } | undefined) {
  if (!m) {
    pathTex.value = far;
    return;
  }
  const px = new Uint8Array(m.nx * m.nz * 4);
  for (let k = 0; k < m.nx * m.nz; k++) {
    const d = m.dist[k]!;
    px[k * 4] = Number.isFinite(d) ? Math.min(255, Math.round((d / 3) * 255)) : 255;
    px[k * 4 + 3] = 255;
  }
  const t = new DataTexture(px, m.nx, m.nz, RGBAFormat, UnsignedByteType);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  const old = pathTex.value;
  pathTex.value = t;
  if (old !== far) old.dispose();
  terrainLook.pathScale.value.set(1 / (m.nx * m.cell), 1 / (m.nz * m.cell));
}

export function terrainMaterial(): MeshStandardNodeMaterial {
  // Double-sided: where the cutaway opens a window, the inside shows as a soil cross-section.
  const m = new MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0, side: DoubleSide });
  const w = attribute("matw", "vec4");
  const p = positionWorld;
  const up = normalWorld.y;

  const n1 = mx_fractal_noise_float(p.mul(0.35), 3, 2.0, 0.5);
  const n2 = mx_noise_float(p.mul(2.2));
  const n3 = mx_noise_float(p.mul(7.5));

  const P = palette;
  const grassA = P.grassA, grassB = P.grassB, grassC = P.grassC;
  const grass = mix(mix(grassA, grassB, smoothstep(-0.2, 0.5, n1)), grassC, smoothstep(0.2, 0.7, n2).mul(0.35));
  const soil = mix(P.soilA, P.soilB, smoothstep(-0.3, 0.4, n1.add(n3.mul(0.3))));
  const stoneBase = mix(P.stoneA, P.stoneB, smoothstep(-0.4, 0.5, n1.add(n3.mul(0.4))));
  const moss = mix(P.mossA, P.mossB, smoothstep(-0.3, 0.6, n2));
  const sand = mix(P.sandA, P.sandB, smoothstep(-0.3, 0.4, n3));
  const wood = color("#a0703f");

  // Grass on gentle slopes of soil; moss on upward-facing stone.
  const grassy = smoothstep(0.55, 0.78, up.add(n2.mul(0.08)));
  // Paths: sandy dirt worn into the grass, ragged at the edges, with darker ruts and pebbles.
  const pathD = texture(pathTex, vec2(p.x, p.z).mul(terrainLook.pathScale)).r.mul(3);
  const worn = float(1).sub(smoothstep(0.42, 1.05, pathD.add(n2.mul(0.22)).add(n3.mul(0.08)))).mul(terrainLook.pathDirt).mul(grassy);
  const dirt = mix(mix(P.sandA, P.soilB, smoothstep(0.1, 0.6, n3.mul(0.5).add(0.5)).mul(0.35)), P.sandB, smoothstep(-0.2, 0.6, n1).mul(0.6))
    .mul(float(0.92).add(smoothstep(0.3, 0.8, n3).mul(0.1)));
  const mossy = smoothstep(0.35, 0.75, up.add(n1.mul(0.3)));
  // Moss in patches on the cliff faces too (where the world has rocky cliffs), not only on top.
  const patches = smoothstep(0.15, 0.55, n1.add(n2.mul(0.35))).mul(0.6).mul(terrainLook.cliffStone);
  const stone = mix(stoneBase, moss, mossy.max(patches).mul(terrainLook.stoneMoss));
  // The root under the island (`root`, set per level): how far under its top, and how deep down.
  const root = { top: uniform(-999), depth: uniform(20), band: uniform(3) };
  m.userData.root = root satisfies RootLook;
  const depth = root.top.sub(p.y);
  const rooty = smoothstep(0.2, 2.2, depth).mul(w.y);
  // Cliffs: steep soil faces turn to rock (with moss on any ledge), so the island reads rocky.
  const steep = fade(0.7, 0.35, up.add(n1.mul(0.15))).mul(terrainLook.cliffStone);
  const soilLayer = mix(mix(mix(soil, stone, steep), grass, grassy), dirt, worn);

  const base = soilLayer.mul(w.x).add(stone.mul(w.y)).add(wood.mul(w.z)).add(sand.mul(w.w));
  // Crumble (the mesher's half stone, half sand): pale layered sandstone, crazed with dark
  // cracks, so it reads as "this could break" at a glance.
  const crumble = smoothstep(0.22, 0.4, min(w.y, w.w));
  // Subtle cavity darkening from noise, plus a warm bounce tint on downward faces.
  const cavity = float(0.88).add(n3.mul(0.12));
  const bounce = mix(vec3(1), vec3(1.08, 0.95, 0.85), fade(0.0, -0.8, up));
  // Real branches (not select, which works out both sides): the costly cell noise only where
  // there is crumble, the cut-face noise only on back faces. Same colours, far less work.
  m.colorNode = Fn(() => {
    const out = vec3(0).toVar();
    If(frontFacing, () => {
      const col = base.toVar();
      If(crumble.greaterThan(0), () => {
        const cells = mx_worley_noise_vec2(p.mul(vec3(2.2, 3.2, 2.2)));
        const crack = float(1).sub(smoothstep(0.02, 0.09, cells.y.sub(cells.x)));
        const strata = abs(sin(p.y.mul(7).add(n1.mul(2.5)))).mul(0.12);
        const sandstone = mix(color("#e2c79a"), color("#caa475"), smoothstep(-0.3, 0.5, n2).add(strata)).mul(float(1).sub(crack.mul(0.55)));
        col.assign(mix(col, sandstone, crumble));
      });
      // The root's rock (only there): layered, each stratum its own shade of the world's stone
      // (pale, darker, a warm brown one, now and then cream), a dark seam between them, rain
      // streaks down the faces, warm light bounced up from the land near its top and cooler,
      // dimmer rock deeper down; moss on its ledges and in clumps on its upper faces; built of
      // stacked, soft-edged blocks where the rock is bare; its downward faces darker.
      If(rooty.greaterThan(0.001), () => {
        const under = depth.div(root.depth).clamp(0, 1);
        const ph = depth.add(n1.mul(0.9)).div(root.band);
        const layer = fract(sin(floor(ph).mul(12.9898)).mul(43758.5453));
        const seam = fade(0.0, 0.07, fract(ph)).mul(fade(1.0, 0.9, fract(ph)));
        const warmStone = mix(P.stoneB, P.soilB, 0.45);
        const creamStone = mix(P.stoneB, P.sandB, 0.6);
        const greys = mix(P.stoneB, mix(P.stoneA, P.stoneB, 0.45), smoothstep(0.3, 0.4, layer));
        const strataCol = mix(mix(greys, warmStone, smoothstep(0.58, 0.64, layer)), creamStone, smoothstep(0.8, 0.86, layer)).mul(float(0.94).add(n3.mul(0.1)));
        const streak = smoothstep(0.25, 0.65, mx_noise_float(vec3(p.x.mul(1.1), p.y.mul(0.06), p.z.mul(1.1))));
        const rockShade = float(1).sub(streak.mul(0.22)).mul(float(0.62).add(seam.mul(0.38))).mul(float(1).sub(under.mul(0.3)));
        const rockTint = mix(vec3(1.1, 1.0, 0.9), vec3(0.86, 0.88, 1.06), smoothstep(0.05, 0.7, under));
        const ledgeMoss = mossy.mul(float(1).sub(under.mul(0.6)));
        const hangMoss = smoothstep(0.12, 0.5, n1.add(n2.mul(0.4))).mul(fade(0.5, 0.12, under)).mul(0.8);
        const mossAmt = ledgeMoss.max(patches).max(hangMoss).mul(terrainLook.stoneMoss);
        const rootStone = mix(strataCol.mul(rockShade).mul(rockTint), moss, mossAmt);
        col.addAssign(rootStone.sub(stone).mul(rooty));
        const blocky = rooty.mul(float(1).sub(mossAmt));
        If(blocky.greaterThan(0.03), () => {
          const n = normalWorld;
          const onX = abs(n.x).greaterThan(abs(n.z));
          const face = onX.select(vec2(p.z, p.y), vec2(p.x, p.y));
          const cells = mx_worley_noise_vec2(face.mul(vec2(0.7, 1.15)).add(vec2(n1.mul(0.4), n2.mul(0.08))));
          const joint = fade(0.03, 0.14, cells.y.sub(cells.x));
          const dome = float(1.05).sub(cells.x.mul(0.28));
          col.mulAssign(mix(float(1), joint.mul(0.32).add(0.68).mul(dome), blocky));
        });
        col.mulAssign(float(1).sub(fade(-0.15, -0.85, up).mul(rooty).mul(0.28)));
      });
      out.assign(col.mul(cavity).mul(bounce));
    }).Else(() => {
      out.assign(mix(color("#4a3326"), color("#6b4a36"), mx_noise_float(p.mul(3)).mul(0.5).add(0.5)));
    });
    return out;
  })() as never;
  m.roughnessNode = mix(float(0.95), float(0.55), w.w.mul(0.6));
  // Builder planks exist in the field as thick wooden slabs (so driftlings can walk them) but
  // are drawn as crafted plank props instead: cut the wood-dominant surface out of the mesh.
  // …and dissolve whatever stands between the camera and what you're looking at.
  m.opacityNode = float(1).sub(smoothstep(0.35, 0.55, w.z)).mul(cutawayOpacity());
  cutOut(m, 0.5);
  // Its solid twin (`userData.solid`): the same surface and root, never cut out. A shader that
  // can discard keeps the GPU from skipping hidden pixels (Apple's hidden surface removal, early
  // depth elsewhere), so all the terrain under the grass was shaded in full: the island draws
  // with this one, and only what the cut can reach with the other (Terrain.cutAround).
  const solid = new MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0, side: DoubleSide });
  solid.colorNode = m.colorNode;
  solid.roughnessNode = m.roughnessNode;
  solid.userData.root = root;
  m.userData.solid = solid;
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
