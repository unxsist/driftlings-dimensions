using System;
using System.Collections.Generic;
using Driftlings.World;
using Godot;

namespace Driftlings.Galaxy;

/**
 * Neighbours (apps/game/src/v2/galaxy/neighbours.ts): a few of the far islands (World/Backdrop.cs)
 * floating by each world on the galaxy map, below and behind its level islands: the Meadow's castle
 * village, the Cloud Sea's marble temple and spire, the Mushroom Forest's dark wooded isle with lit
 * windows. Then shards drifting everywhere between the worlds, and far beyond them small islands low
 * over the cloud sea. Scenery, not levels. Places are from each world's middle.
 */
public static class Neighbours
{
	static readonly Dictionary<string, (string kind, Vector3 at, float s)[]> Near = new()
	{
		// In the open sky right of the Meadow's islands, a little below them.
		["meadow"] = [("fi_castle", new Vector3(22, -6, -2), 0.38f)],
		["cloud"] = [("fi_temple", new Vector3(-20, -6, -6), 0.4f), ("fi_spire", new Vector3(21, -9, -4), 0.36f)],
		["mushroom"] = [("fi_forest", new Vector3(19, -7, -12), 0.42f)],
	};
	/** Shards drifting everywhere between the worlds (the galaxy sheet's floating rock bits). */
	const int Shards = 26;
	static readonly string[] Far = ["fi_pines", "fi_hut", "fi_watch", "fi_windmill", "fi_rock_tree", "fi_forest", "fi_spire", "fi_palms", "fi_lighthouse", "fi_temple", "fi_pines", "fi_hut"];

	/**
	 * Puts each world's neighbours under its group (so they ride its swell), turned to the galaxy
	 * camera's resting side (`facing`, an angle round y as atan2(z, x)), and the shards and far isles
	 * under `scene`. Returns each neighbour's box in the galaxy (to frame the map and keep tags off).
	 */
	public static List<Aabb> Add(IEnumerable<(string id, Node3D group)> worlds, Node3D scene, float facing)
	{
		var boxes = new List<Aabb>();
		long seed = 5;
		float R() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		float phase = 0;
		// The galaxy is a sunset: windows a little lit. Its own clouds and haze set the depth here, so
		// the neighbours keep their colour (none of the levels' receding into the air).
		const float WindowGlow = 0.45f;
		foreach (var (id, group) in worlds)
		{
			if (!Near.TryGetValue(id, out var list)) continue;
			var kinds = Backdrop.Kinds();
			var falls = new List<(Transform3D t, Color custom)>();
			foreach (var (name, at, s) in list)
			{
				if (!kinds.TryGetValue(name, out var kind)) continue;
				phase = (phase + 0.618f) % 1;
				var box = Place(kind, at, s, facing, phase, R, falls);
				boxes.Add(new Aabb(box.Position + group.Position, box.Size));
			}
			var (solid, window) = Backdrop.Materials(id, 0, 1, WindowGlow);
			var g = new Node3D { Name = "Neighbours" };
			group.AddChild(g);
			Backdrop.Draw(g, kinds, solid, window);
			Backdrop.DrawFalls(g, falls, 0, 0, 1);
		}
		// The shards: bare rock (the Meadow's colours), at every depth round the map.
		var bare = Backdrop.Kinds();
		var bareFalls = new List<(Transform3D t, Color custom)>();
		for (var k = 0; k < Shards; k++)
		{
			if (!bare.TryGetValue(k % 3 != 0 ? "fi_shard" : "fi_shards", out var kind)) continue;
			float a = R() * MathF.PI * 2, d = 20 + MathF.Sqrt(R()) * 70;
			var y = -10 + R() * 30;
			var at = new Vector3(-3 + MathF.Cos(a) * d, y, -16 + MathF.Sin(a) * d * 0.8f);
			var s = 0.25f + R() * 0.35f;
			phase = (phase + 0.618f) % 1;
			Place(kind, at, s, facing, phase, R, bareFalls);
		}
		// Far beyond the worlds, small islands drifting low over the cloud sea, hazy with distance
		// (the galaxy goes on past the map).
		for (var k = 0; k < Far.Length; k++)
		{
			if (!bare.TryGetValue(Far[k], out var kind)) continue;
			// Round the far side and the flanks (the near side is under the camera).
			var a = MathF.PI * (1.02f + k / (float)Far.Length * 0.96f) + (R() - 0.5f) * 0.12f;
			var d = 115 + R() * 55;
			var y = -12 + R() * 9;
			var at = new Vector3(-3 + MathF.Cos(a) * d, y, -16 + MathF.Sin(a) * d * 0.85f);
			var s = 0.3f + R() * 0.16f;
			phase = (phase + 0.618f) % 1;
			Place(kind, at, s, facing, phase, R, bareFalls);
		}
		var (bs, bw) = Backdrop.Materials("meadow", 0, 1, WindowGlow);
		var sg = new Node3D { Name = "Shards" };
		scene.AddChild(sg);
		Backdrop.Draw(sg, bare, bs, bw);
		Backdrop.DrawFalls(sg, bareFalls, 0, 0, 1);
		return boxes;
	}

	/**
	 * One far isle (backdrop.ts `farIsle`): turned so its waterfalls face the viewer, its falls hung
	 * off the lip. Returns its box (rock and buildings, not the water).
	 */
	static Aabb Place(Backdrop.Kind kind, Vector3 at, float s, float facing, float phase, Func<float> R, List<(Transform3D t, Color custom)> falls)
	{
		// A yaw θ turns local (x, z) at angle φ to angle φ - θ.
		var yaw = kind.HasLip ? kind.LipAngle - facing + (R() - 0.5f) * 0.9f : R() * MathF.PI * 2;
		var isle = new Transform3D(Basis.FromEuler(new Vector3(0, yaw, 0)).Scaled(Vector3.One * s), at);
		var custom = new Color(phase, at.Y, s, 0);
		kind.At.Add((isle, custom));
		foreach (var (fa, fw) in kind.Falls)
		{
			var len = kind.Depth * (1.1f + R() * 0.6f);
			var turn = MathF.PI / 2 - yaw - facing;
			falls.Add((isle * new Transform3D(Basis.FromEuler(new Vector3(0, turn, 0)).Scaled(new Vector3(fw * 0.75f, len, 1)), fa), custom));
		}
		return isle * kind.Solid.GetAabb();
	}
}
