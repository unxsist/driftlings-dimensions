using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * Where a level's homes and path nodes are, in world units (apps/game/src/v2/world/village.ts
 * landmarksOf): its homes, every node, the portal the Driftlings come out of, and points along every
 * way they go (paths, bridges, climbs, drops, lifts), about a unit apart. What dresses the island
 * keeps clear of them.
 */
public sealed record Landmarks(List<Vector3> Homes, List<Vector3> Nodes, List<Vector3> Entrances, List<Vector3> Ways)
{
	const float Q = 1024;

	static Vector3 V(Sim.QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	/** A level's landmarks, from its path graph. */
	public static Landmarks Of(Sim.PathLevel level)
	{
		List<Vector3> homes = [], nodes = [], ways = [];
		foreach (var n in level.Nodes)
		{
			nodes.Add(V(n.Pos));
			if (n.Exit) homes.Add(V(n.Pos));
		}
		foreach (var e in level.Edges)
			for (var i = 0; i < e.Pts.Length; i++)
				if (i % 4 == 0 || i == e.Pts.Length - 1) ways.Add(V(e.Pts[i]));
		return new(homes, nodes, [V(level.Nodes[level.EntranceNode].Pos)], ways);
	}
}
