import { Group, type Object3D, type Vector3 } from "three/webgpu";
import { loadKit, type KitName } from "./kits";
import { assemblePart } from "./kitCatalog";
import { mergeStatic } from "../gfx/mergeStatic";
import { lighthouseLamp } from "./lighthouse";
import { livenMerge } from "./cavernGlow";
import type { PropPlacement } from "./worldDefs";

const KITS: KitName[] = ["meadow", "crystal", "caverns", "cloud", "mushroom", "items", "clutter",
  "cove",
];

/** The kit a prop names: "props_meadow" (the Blender script's name) or "meadow". */
export function kitOf(name: string): KitName | null {
  const k = name.replace(/^props_/, "") as KitName;
  return KITS.includes(k) ? k : null;
}

/**
 * The decor props a level places (LevelSpec v2 `props`): kit parts standing on the ground (raised
 * by `y`), turned by `rot` degrees and scaled, merged into a few meshes (they never move). Parts
 * that don't exist are skipped with a warning, so a level still loads when a kit changes.
 * `onPlace` hears of each prop as it's placed, before the merge (with the kit's `<part>_hub`
 * marker, if it has one: a cottage's chimney top).
 */
export async function placeProps(props: PropPlacement[], heightAt: (x: number, z: number) => number, onPlace?: (part: string, o: Object3D, hub?: Vector3) => void): Promise<Group> {
  const group = new Group();
  group.name = "props";
  const kits = [...new Set(props.map((p) => kitOf(p.kit)).filter((k): k is KitName => !!k))];
  const parts = new Map(await Promise.all(kits.map(async (k) => [k, await loadKit(k)] as const)));
  for (const p of props) {
    const kit = kitOf(p.kit);
    const o = kit ? assemblePart(parts.get(kit), p.part) : null;
    if (!o) {
      console.warn(`[props] no part "${p.part}" in kit "${p.kit}"`);
      continue;
    }
    const [x, z] = p.at;
    o.position.set(x, heightAt(x, z) + (p.y ?? 0), z);
    o.rotation.y = ((p.rot ?? 0) * Math.PI) / 180;
    o.scale.setScalar(p.scale ?? 1);
    group.add(o);
    onPlace?.(p.part, o, parts.get(kit!)?.get(`${p.part}_hub`)?.position);
    // Coral Cove's lighthouse: its lamp lit, its beams sweeping round.
    if (p.part === "lighthouse") {
      const lamp = lighthouseLamp(parts.get(kit!), o);
      if (lamp) group.add(lamp);
    }
  }
  // The Crystal Caverns' glowing parts keep glowing live (gems shimmer, flames flicker…).
  if (group.children.length) (kits.some((k) => k === "crystal" || k === "caverns") ? livenMerge : mergeStatic)(group);
  return group;
}
