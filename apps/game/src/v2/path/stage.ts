import { Vector3, type Scene } from "three/webgpu";
import type { PathLevel } from "@driftlings/pathsim";
import { HomeTree, StonePortal } from "../world/home3d";
import { departHeading } from "./pathView";

const Q = 1024;
const wv = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);

/** The stone portal just behind a level's entrance, and a lantern-tree home at each way home. */
export async function stageLevel(scene: Scene, level: PathLevel) {
  const entNode = level.nodes[level.entrance.node]!;
  const entYaw = (departHeading(level, level.entrance.edge, level.entrance.node) / 4096) * Math.PI * 2;
  const entFwd = new Vector3(Math.sin(entYaw), 0, Math.cos(entYaw));
  const [portalSrc, homeSrc] = await Promise.all([StonePortal.load(), HomeTree.load()]);
  const entrance = new StonePortal(portalSrc, wv(entNode.pos).addScaledVector(entFwd, -1.3), entYaw);
  scene.add(entrance.group);
  const homes = level.nodes.flatMap((n, k) => {
    if (!n.exit) return [];
    const e = level.edges.findIndex((E) => E.a === k || E.b === k);
    const yaw = e >= 0 ? (departHeading(level, e, k) / 4096) * Math.PI * 2 : 0;
    const tree = new HomeTree(homeSrc, wv(n.pos), yaw);
    scene.add(tree.group);
    return [{ node: k, tree }];
  });
  return { entrance, homes };
}
