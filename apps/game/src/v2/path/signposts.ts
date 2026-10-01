import { Group, type Object3D } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import type { Generated } from "@driftlings/levels3";
import { loadKit, partNow, sizeOf } from "../world/kits";
import type { Theme } from "../world/theme";
import { departHeading } from "./pathView";

/**
 * Signposts at the junctions (docs/art/ref/props-attributes.png): a post with a lantern on top
 * beside each junction and one arrow board per way out, each pointing along its path — so a
 * junction reads at a glance. Other lantern spots (the ends, marked spots) get a lantern post.
 * Built from the Blender kits (props_meadow.py, props_crystal.py); returns false if they
 * aren't there, and the caller keeps its plain lantern posts.
 */
export class Signposts {
  readonly group = new Group();
  private swing: { o: Object3D; k: number }[] = [];

  constructor(private gen: Generated, private theme: Theme) {}

  async load(): Promise<boolean> {
    const crystal = this.theme.id === "crystal";
    const kit = await loadKit(crystal ? "crystal" : "meadow");
    const postName = crystal ? "crystal_signpost_post" : "signpost_post";
    const arrowName = crystal ? "crystal_signpost_arrow" : "signpost_arrow";
    if (!kit.has(postName) || !kit.has(arrowName)) return false;
    const { level, compiled } = this.gen;
    const degree = level.nodes.map(() => 0);
    for (const e of level.edges) {
      degree[e.a]!++;
      degree[e.b]!++;
    }
    let lights = 0;
    for (const [x, y, z] of this.gen.decor.lanterns) {
      // Which node is this spot beside?
      let n = -1, best = 3;
      compiled.nodePos.forEach((p, k) => {
        const d = Math.hypot(p[0] - x, p[2] - z);
        if (d < best) {
          best = d;
          n = k;
        }
      });
      const junction = n >= 0 && degree[n]! >= 3;
      if (!junction) {
        const lp = partNow(kit, "lantern_post");
        if (lp) {
          lp.position.set(x, y - 0.05, z);
          lp.rotation.y = (x * 7 + z * 3) % 6.28;
          this.group.add(lp);
        }
        continue;
      }
      const post = partNow(kit, postName)!;
      post.position.set(x, y - 0.05, z);
      this.group.add(post);
      const top = sizeOf(post).y;
      // One arrow per way out (not up the one-way links' far ends).
      const ways = level.edges.map((E, e) => ({ E, e })).filter(({ E }) => E.a === n || (E.b === n && !E.oneWay));
      ways.forEach(({ e }, k) => {
        const arrow = partNow(kit, arrowName)!;
        const h = (departHeading(level, e, n) / 4096) * Math.PI * 2;
        arrow.position.set(x, y + top * 0.62 - k * 0.3, z);
        arrow.rotation.y = h - Math.PI / 2;
        this.group.add(arrow);
        this.swing.push({ o: arrow, k });
      });
      if (lights < 6) {
        const l = new LocalLight(crystal ? "#9fe8ff" : "#ffbf72", 2.4, 6, 1.6);
        l.position.set(x, y + top - 0.25, z);
        this.group.add(l);
        lights++;
      }
    }
    return true;
  }

  update(_dt: number, t: number) {
    // A faint creak: the boards stir in the breeze.
    for (const s of this.swing) s.o.rotation.z = Math.sin(t * 0.9 + s.k * 1.7) * 0.015;
  }
}

