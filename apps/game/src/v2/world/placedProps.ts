import { Group } from "three/webgpu";
import { loadKit, partNow, type KitName } from "./kits";
import { mergeStatic } from "../gfx/mergeStatic";
import type { PropPlacement } from "./worldDefs";

const KITS: KitName[] = ["meadow", "crystal", "cloud", "mushroom", "items"];

/**
 * The decor props a level places (LevelSpec v2 `props`): kit parts standing on the ground, turned
 * and scaled, merged into a few meshes (they never move). Parts that don't exist are skipped
 * (with a warning), so a level still loads when a kit changes.
 */
export async function placeProps(props: PropPlacement[], heightAt: (x: number, z: number) => number): Promise<Group> {
  const group = new Group();
  group.name = "props";
  const kits = [...new Set(props.map((p) => p.kit))].filter((k): k is KitName => KITS.includes(k as KitName));
  const parts = new Map(await Promise.all(kits.map(async (k) => [k, await loadKit(k)] as const)));
  for (const p of props) {
    const o = partNow(parts.get(p.kit as KitName), p.part);
    if (!o) {
      console.warn(`[props] no part "${p.part}" in kit "${p.kit}"`);
      continue;
    }
    const [x, z] = p.at;
    o.position.set(x, heightAt(x, z) + (p.y ?? 0), z);
    o.rotation.y = p.rot ?? 0;
    o.scale.setScalar(p.scale ?? 1);
    group.add(o);
  }
  if (group.children.length) mergeStatic(group);
  return group;
}
