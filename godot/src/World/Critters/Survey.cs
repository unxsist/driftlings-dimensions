using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using Godot;

namespace Driftlings.World.Critters;

/** A place a bird can sit (a post, a ridge, a rock, a pillar's top, a treetop); low ones are near passing Driftlings. */
public record struct Perch(float X, float Y, float Z, bool Low);

/** Where a bat roosts: hanging under something, or clinging to a wall (facing it). */
public record struct Roost(Vector3 P, bool Hang, float Yaw);

/**
 * What the island's props offer its critters (apps/game/src/v2/world/critters/survey.ts), noted as
 * the dressing places them: perches for birds, roof ridges for a cat, hives for bees, chimneys for
 * smoke, lights for moths, mushroom caps and crystal sides for bats and glow-worms, and the props'
 * footprints for walkers to keep out of.
 */
public sealed partial class Features
{
	public readonly List<Perch> Perches = [];
	public readonly List<(float x, float y, float z, float yaw)> Ridges = [];
	public readonly List<Vector3> Hives = [];
	public readonly List<Vector3> Chimneys = [];
	public readonly List<Vector3> Lights = [];
	public readonly List<(float x, float z, float top, float under, float r)> Caps = [];
	public readonly List<Roost> Roosts = [];
	public readonly List<Clearing> Obstacles = [];
	/** Where big things stand (trees, giant crystals): a quiet corner beside one suits a sleeping fox. */
	public readonly List<(float x, float z, float r)> Trunks = [];

	/** A part's triangles, in its own space (cached per part). */
	static readonly Dictionary<Node3D, Vector3[]> Faces = [];

	static Vector3[] FacesOf(Node3D proto)
	{
		if (Faces.TryGetValue(proto, out var f)) return f;
		var all = new List<Vector3>();
		foreach (var (mesh, local, _) in Kits.MeshesOf(proto))
			foreach (var v in mesh.GetFaces()) all.Add(local * v);
		return Faces[proto] = [.. all];
	}

	public static void Release() => Faces.Clear();

	/** Where a ray from `from` along `dir` first meets the part placed at `at` (null if it misses). */
	static Vector3? Hit(Node3D proto, Transform3D at, Vector3 from, Vector3 dir)
	{
		var inv = at.AffineInverse();
		Vector3 o = inv * from, d = (inv.Basis * dir).Normalized();
		var tri = FacesOf(proto);
		var best = float.PositiveInfinity;
		for (var i = 0; i + 2 < tri.Length; i += 3)
		{
			// Möller–Trumbore, both sides.
			Vector3 e1 = tri[i + 1] - tri[i], e2 = tri[i + 2] - tri[i];
			var p = d.Cross(e2);
			var det = e1.Dot(p);
			if (MathF.Abs(det) < 1e-9f) continue;
			var s = o - tri[i];
			var u = s.Dot(p) / det;
			if (u < 0 || u > 1) continue;
			var q = s.Cross(e1);
			var v = d.Dot(q) / det;
			if (v < 0 || u + v > 1) continue;
			var t = e2.Dot(q) / det;
			if (t > 1e-5f && t < best) best = t;
		}
		return float.IsFinite(best) ? at * (o + d * best) : null;
	}

	static Aabb Box(Node3D proto, Transform3D at)
	{
		Aabb? box = null;
		foreach (var (mesh, local, _) in Kits.MeshesOf(proto))
		{
			var b = at * local * mesh.GetAabb();
			box = box is { } a ? a.Merge(b) : b;
		}
		return box ?? new Aabb(at.Origin, Vector3.Zero);
	}

	/** The top of the part straight down at (x, z) (its bounding top if the ray misses). */
	static float TopAt(Node3D proto, Transform3D at, float x, float z, float fallback) => Hit(proto, at, new Vector3(x, fallback + 20, z), Vector3.Down)?.Y ?? fallback;

	[GeneratedRegex("^(boulder|moss_rock)")] private static partial Regex Rock();
	[GeneratedRegex("^(pillar|arch|steps|rune_pedestal|bird_nest|wind_chime|banner|sail)")] private static partial Regex Ruin();
	[GeneratedRegex("^(parasol|rowboat|sandcastle|tiki_lantern|driftwood|tidepool_rocks)")] private static partial Regex Beach();
	[GeneratedRegex("^(coral|shells|starfish|crab|dune_grass)")] private static partial Regex Shore();
	[GeneratedRegex("^(crystal_cluster|glow_mushrooms|glow_plants|shelf_fungi|lantern_post|lantern_string|spirit_post|geode|glow_moss)")] private static partial Regex Glow();

	/**
	 * Note what a placed prop offers (`name`: its kit part, `proto` the part, `at` where it's placed;
	 * `hub`: the kit's chimney marker, for a cottage).
	 */
	public void Prop(string name, Node3D proto, Transform3D at, Vector3? hub = null)
	{
		var box = Box(proto, at);
		if (box.Size == Vector3.Zero) return;
		var size = box.Size;
		var ctr = box.GetCenter();
		var top = box.End.Y;
		var r = MathF.Max(size.X, size.Z) / 2;
		float x = at.Origin.X, z = at.Origin.Z, b = at.Origin.Y;
		void PerchAt(float px, float pz, bool low) => Perches.Add(new Perch(px, TopAt(proto, at, px, pz, top), pz, low));
		if (Rock().IsMatch(name))
		{
			PerchAt(x, z, true);
			Obstacles.Add(new(x, z, r * 0.85f + 0.15f));
		}
		else if (name.StartsWith("beehive"))
		{
			Hives.Add(new Vector3(x, top, z));
			PerchAt(x, z, true);
			Obstacles.Add(new(x, z, r + 0.3f));
		}
		else if (name == "sheep")
		{
			PerchAt(x, z, true);
			Obstacles.Add(new(x, z, r + 0.2f));
		}
		else if (name == "fence")
		{
			// The posts' tops (at ±1 along the fence, in the kit's own units).
			foreach (var s in new[] { -1f, 1f })
			{
				var p = at * new Vector3(s, 0, 0);
				PerchAt(p.X, p.Z, true);
			}
		}
		else if (name == "cottage")
		{
			// The roof ridge runs along the cottage's length: perches on it, and a cat's seat.
			foreach (var s in new[] { -0.55f, 0.15f, 0.6f })
			{
				var p = at * new Vector3(s, 0, 0);
				var y = TopAt(proto, at, p.X, p.Z, top);
				Perches.Add(new Perch(p.X, y, p.Z, false));
				if (s == 0.15f) Ridges.Add((p.X, y, p.Z, at.Basis.GetEuler().Y));
			}
			if (hub is { } h) Chimneys.Add(at * h);
			Obstacles.Add(new(x, z, r + 0.4f));
		}
		else if (Ruin().IsMatch(name))
		{
			PerchAt(ctr.X, ctr.Z, b + 1.4f > top);
			Obstacles.Add(new(x, z, r * 0.8f + 0.2f));
		}
		else if (name.StartsWith("palm") || name.StartsWith("lighthouse"))
		{
			// A gull's lookout: the palm's crown, the lighthouse's top.
			Perches.Add(new Perch(x, TopAt(proto, at, x, z, top), z, false));
			Trunks.Add((x, z, 0.5f));
			Obstacles.Add(new(x, z, name == "lighthouse" ? r + 0.3f : 0.8f));
		}
		else if (Beach().IsMatch(name))
		{
			PerchAt(ctr.X, ctr.Z, true);
			if (name == "tiki_lantern") Lights.Add(new Vector3(ctr.X, top + 0.1f, ctr.Z));
			Obstacles.Add(new(x, z, r * 0.85f + 0.2f));
		}
		else if (Shore().IsMatch(name)) Obstacles.Add(new(x, z, r * 0.8f + 0.1f));
		else if (name == "windmill_body")
		{
			PerchAt(x, z, false);
			Obstacles.Add(new(x, z, r + 0.3f));
		}
		else if (Glow().IsMatch(name))
		{
			Lights.Add(new Vector3(ctr.X, top + 0.1f, ctr.Z));
			Obstacles.Add(new(x, z, r * 0.8f + 0.15f));
		}
		else if (name.StartsWith("crystal_giant") || name.StartsWith("stalagmite"))
		{
			Lights.Add(new Vector3(ctr.X, b + size.Y * 0.5f, ctr.Z));
			Trunks.Add((x, z, r));
			Obstacles.Add(new(x, z, r * 0.8f + 0.2f));
			// Bats cling to the big crystals' sides, facing in.
			if (name == "crystal_giant")
				for (var k = 0; k < 3; k++)
				{
					var a = k * 2.1f + x;
					float dx = MathF.Cos(a), dz = MathF.Sin(a);
					var h = Hit(proto, at, new Vector3(ctr.X + dx * (r + 2), b + size.Y * (0.45f + k * 0.08f), ctr.Z + dz * (r + 2)), new Vector3(-dx, 0, -dz).Normalized());
					if (h is { } hp) Roosts.Add(new Roost(hp + new Vector3(dx * 0.05f, 0, dz * 0.05f), false, MathF.Atan2(-dx, -dz)));
				}
		}
		else if (name.StartsWith("giant_mushroom") || name.StartsWith("mushroom_house"))
		{
			// Under the cap: where bats hang and glow-worms dangle.
			var under = new List<float>();
			for (var k = 0; k < 4; k++)
			{
				var a = k * (MathF.PI / 2) + 0.4f;
				var rr = r * 0.62f;
				float px = ctr.X + MathF.Cos(a) * rr, pz = ctr.Z + MathF.Sin(a) * rr;
				var h = Hit(proto, at, new Vector3(px, b + 0.3f, pz), Vector3.Up);
				if (h is { } hp && hp.Y > b + 0.8f)
				{
					under.Add(hp.Y);
					Roosts.Add(new Roost(new Vector3(px, hp.Y - 0.05f, pz), true, a));
				}
			}
			Caps.Add((ctr.X, ctr.Z, top, under.Count > 0 ? under.Min() : top - size.Y * 0.3f, r * 0.8f));
			Trunks.Add((x, z, r * 0.4f));
			Obstacles.Add(new(x, z, r * 0.45f + 0.3f));
		}
	}

	/** A tree (an oak): a perch on top of its crown, and its trunk to keep clear of. */
	public void Tree(Node3D tree)
	{
		var at = tree.Transform;
		var box = Box(tree, at);
		if (box.Size == Vector3.Zero) return;
		float x = at.Origin.X, z = at.Origin.Z;
		Perches.Add(new Perch(x, TopAt(tree, at, x, z, box.End.Y), z, false));
		Trunks.Add((x, z, 0.6f));
		Obstacles.Add(new(x, z, 0.9f));
	}
}

static class MinExt
{
	public static float Min(this List<float> l)
	{
		var m = float.PositiveInfinity;
		foreach (var v in l) m = MathF.Min(m, v);
		return m;
	}
}
