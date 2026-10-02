import { Color, Group, MeshStandardNodeMaterial, type Object3D, type Mesh, Vector3 } from "three/webgpu";
import { attribute, cameraPosition, length, mix, positionLocal, positionWorld, sin, smoothstep, uniform } from "three/tsl";
import { palette } from "./theme";
import { loadModel } from "../gfx/assets";
import { mergeStatic } from "../gfx/mergeStatic";
import type { Theme } from "./theme";

/** The worlds under an open sky, where other islands drift in the distance. */
const OPEN_SKY = new Set<Theme["id"]>(["meadow", "cloud"]);

/** Colours of the far islands per world: their grassy tops, rock, and what stands on them. */
const LOOK: Record<string, { top: string; rock: string; build: string; tree: string }> = {
  meadow: { top: "#b4b25a", rock: "#a08088", build: "#e8c49a", tree: "#7f9a48" },
  cloud: { top: "#c8c890", rock: "#c8b0b4", build: "#f4e2c8", tree: "#a8b878" },
};

/** A small deterministic random (the backdrop looks the same every visit). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/**
 * Other floating islands far off in the haze, all round the level's island (the mockups' sky
 * full of islands, villages and castles): the galaxy's island pieces, a few trees, now and then
 * a castle or a spire. Merged into a handful of meshes, no shadows; the scene's haze softens
 * them with distance. Shown in the open-sky worlds only.
 */
export async function makeBackdrop(center: Vector3, theme: Theme) {
  const kit = await loadModel("/assets/galaxy.glb");
  const part = (name: string) => kit.scene.getObjectByName(name) as Object3D | undefined;
  const top = uniform(new Color()), rock = uniform(new Color()), build = uniform(new Color()), tree = uniform(new Color());

  // Their own haze, gentler than the scene's (whose height fog would hide anything below the
  // island): soft at 100 units, two-thirds gone at the far ring, in the world's haze colour.
  const haze = (col: any) => mix(col, palette.fog, smoothstep(80, 600, length(positionWorld.sub(cameraPosition))).mul(0.42));
  const mat = (col: any) => {
    const m = new MeshStandardNodeMaterial({ roughness: 0.95, fog: false });
    m.colorNode = col;
    m.emissiveNode = palette.fog.mul(smoothstep(80, 600, length(positionWorld.sub(cameraPosition))).mul(0.12));
    return m;
  };
  const c = attribute("color", "vec4");
  const strata = sin(positionLocal.y.mul(5)).mul(0.06).add(1);
  const isleMat = mat(haze(mix(rock.mul(strata), top, c.w).mul(c.xyz.mul(0.5).add(0.5))));
  // The roots have no vertex colours: plain rock.
  const rootMat = mat(haze(rock.mul(strata).mul(0.8)));
  const buildMat = mat(haze(build));
  const treeMat = mat(haze(tree));

  const root = new Group();
  root.name = "backdrop";
  const r = rng(91);
  const put = (src: Object3D | undefined, mat: MeshStandardNodeMaterial, at: Vector3, s: number, yaw: number) => {
    if (!src) return;
    const o = src.clone(true);
    o.traverse((x) => {
      const m = x as Mesh;
      if (m.isMesh) {
        m.material = mat;
        m.castShadow = m.receiveShadow = false;
      }
    });
    o.position.copy(at);
    o.scale.setScalar(s);
    o.rotation.set(0, yaw, 0);
    root.add(o);
  };
  // Three rings: a low near one (below the island, so the play camera, looking down, sees it
  // past the island's edges), a middling one, and far ones up against the horizon.
  const rings = [
    { n: 12, d: [105, 160], s: [1.8, 3.2], y: [-24, -10] },
    { n: 18, d: [190, 280], s: [3, 5], y: [-22, 14] },
    { n: 24, d: [330, 460], s: [4.5, 7.5], y: [-8, 46] },
  ];
  for (const ring of rings) {
    for (let k = 0; k < ring.n; k++) {
      const a = (k / ring.n) * Math.PI * 2 + r() * 0.5;
      const d = ring.d[0]! + r() * (ring.d[1]! - ring.d[0]!);
      const s = ring.s[0]! + r() * (ring.s[1]! - ring.s[0]!);
      const at = new Vector3(center.x + Math.cos(a) * d, center.y + ring.y[0]! + r() * (ring.y[1]! - ring.y[0]!), center.z + Math.sin(a) * d);
      const v = k % 3, yaw = r() * Math.PI * 2;
      put(part(`isle_${v}`), isleMat, at, s, yaw);
      put(part(`roots_${v}`), rootMat, at, s, yaw);
      // On top: a few trees, and on some a castle, a temple or a spire (the far villages).
      const topY = at.y + 0.2 * s;
      const trees = 1 + Math.floor(r() * 3);
      for (let t = 0; t < trees; t++) {
        const ta = r() * Math.PI * 2, td = (0.5 + r() * 1.2) * s;
        put(part("puff_tree"), treeMat, new Vector3(at.x + Math.cos(ta) * td, topY, at.z + Math.sin(ta) * td), s * (0.3 + r() * 0.2), r() * 6);
      }
      const pick = r();
      if (pick < 0.45) put(part(pick < 0.2 ? "castle" : pick < 0.33 ? "temple" : "spire"), buildMat, new Vector3(at.x, topY, at.z), s * 0.42, r() * 6);
    }
  }
  mergeStatic(root);

  const setTheme = (t: Theme) => {
    const look = LOOK[t.id];
    root.visible = OPEN_SKY.has(t.id) && !!look;
    if (!look) return;
    top.value.set(look.top);
    rock.value.set(look.rock);
    build.value.set(look.build);
    tree.value.set(look.tree);
  };
  setTheme(theme);
  return { root, setTheme };
}
