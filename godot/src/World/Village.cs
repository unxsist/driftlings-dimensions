using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World;

/**
 * The Mushroom forest's village (apps/game/src/v2/world/village.ts): mushroom houses round home
 * with their doors on the paths and their windows lit, lantern strings across the paths near home,
 * a glowing fence, and the village's life: a market stall, a well, a tea table, a lily pond (its big
 * pad a frog's), wind bells, firefly jars and, on a big island, a treehouse. Placed by the island's
 * seed with the web build's rules. The grass keeps off its ponds and tables (`Bare`), and what's
 * scattered after keeps off all of it (`Taken`).
 */
public partial class Village : Node3D
{
	static readonly string[] Houses = ["mushroom_house_a", "mushroom_house_b", "mushroom_house_c"];
	/** Lights for the whole village, all warm: the lantern strings, the stall, the windows. */
	const int MaxLights = 5;
	const string Warm = "#ffae5c";

	/** Where the grass mustn't grow through (the pond's water, the tea table, the stall, the well). */
	public readonly List<(float x, float z, float r)> Bare = [];
	/** Everything the village keeps for itself. */
	public readonly List<(float x, float z, float r)> Taken = [];
	/** Where a frog sits (the lily pond's big pad). */
	public readonly List<(Vector3 at, float yaw)> FrogSpots = [];

	public static Village? Build(Node parent, LevelWorld w, Landmarks marks, IReadOnlyList<(float x, float z, float r)> props)
	{
		var parts = Kits.Load("mushroom");
		if (!Houses.Any(parts.ContainsKey)) return null;
		var v = new Village { Name = "Village" };
		parent.AddChild(v);
		if (!v.Grow(w, marks, props))
		{
			v.QueueFree();
			return null;
		}
		return v;
	}

	static float Hyp(float a, float b) => MathF.Sqrt(a * a + b * b);

	bool Grow(LevelWorld w, Landmarks marks, IReadOnlyList<(float x, float z, float r)> props)
	{
		var parts = Kits.Load("mushroom");
		var isl = w.Scenery.Island;
		float cx = (float)isl.Cx, cz = (float)isl.Cz, rx = (float)isl.Rx, rz = (float)isl.Rz;
		long seed = (long)MathF.Round(cx * 97 + cz * 41) + 11;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var homes = marks.Homes;
		var nodes = marks.Nodes;
		var anchor = homes.Count > 0 ? homes[0] : new Vector3(cx, w.GroundAt(cx, cz), cz);
		bool OnLand(float x, float z) => w.OnLand(x, z);
		bool Flat(float x, float z, float r, float tol)
		{
			var h = w.GroundAt(x, z);
			foreach (var (dx, dz) in new[] { (r, 0f), (-r, 0f), (0f, r), (0f, -r), (r * 0.7f, r * 0.7f), (-r * 0.7f, -r * 0.7f) })
				if (!OnLand(x + dx, z + dz) || !(MathF.Abs(w.GroundAt(x + dx, z + dz) - h) < tol)) return false;
			return true;
		}
		bool NearNode(float x, float z, float r) => nodes.Any(n => Hyp(n.X - x, n.Z - z) < r);
		var taken = Taken;
		foreach (var t in w.Scenery.Trees) taken.Add(((float)t.X, (float)t.Z, 1.3f));
		foreach (var h in homes) taken.Add((h.X, h.Z, 3.2f));
		// The level's own hand-placed props.
		taken.AddRange(props);
		bool Free(float x, float z, float r) => taken.All(t => Hyp(t.x - x, t.z - z) > t.r + r);
		var pathDist = w.TrailDist;
		(float, float) TowardPath(float x, float z)
		{
			const float e = 0.5f;
			float gx = pathDist(x + e, z) - pathDist(x - e, z), gz = pathDist(x, z + e) - pathDist(x, z - e);
			var l = Hyp(gx, gz);
			if (l == 0) l = 1;
			return (-gx / l, -gz / l);
		}
		// Light spots by rank: 0 the lantern strings, 1 the stall, 2 the windows.
		var lit = new List<(Vector3 at, string colour, int rank)>();

		// ─── Houses: three or four round home, one or two further along the way ───
		var area = MathF.PI * rx * rz;
		int near = Math.Min(4, 3 + (int)MathF.Floor(area / 1400)), far = area > 900 ? 2 : 1;
		int Place(int count, float minD, float maxD)
		{
			var n = 0;
			for (var tries = 0; n < count && tries < 1500; tries++)
			{
				var a = Rnd() * MathF.PI * 2;
				var d = minD + Rnd() * (maxD - minD);
				float x = anchor.X + MathF.Cos(a) * d, z = anchor.Z + MathF.Sin(a) * d;
				var pd = pathDist(x, z);
				// Beside a path (so it reads as a street), never on it; not on a junction or a cliff's lip.
				if (pd < 2.5f || pd > 7 || !OnLand(x, z) || NearNode(x, z, 3.5f) || !Free(x, z, 1.9f) || !Flat(x, z, 1.6f, 0.8f)) continue;
				var name = Houses[(taken.Count + n) % Houses.Length];
				if (Kits.Part("mushroom", name) is not { } house) continue;
				var win = Kits.Part("mushroom", name + "_window");
				var h = Kits.HeightOf(house);
				var s = (3.1f + Rnd() * 1.1f) / h;
				var (tx, tz) = TowardPath(x, z);
				var y = w.GroundAt(x, z) - 0.08f;
				foreach (var o in new[] { house, win })
				{
					if (o == null) continue;
					o.Scale = Vector3.One * s;
					o.Position = new Vector3(x, y, z);
					// The door looks onto the path.
					o.Rotation = new Vector3(0, MathF.Atan2(tx, tz) + (Rnd() - 0.5f) * 0.5f, 0);
					AddChild(o);
				}
				if (win != null) Props.NoShadows(win);
				taken.Add((x, z, 2.2f));
				lit.Add((new Vector3(x + tx * 1.6f, y + 1.4f, z + tz * 1.6f), Warm, 2));
				n++;
			}
			return n;
		}

		// ─── Along the paths: lantern strings across, glowing fences beside ───
		var samples = new List<(Vector3 p, Vector3 t)>();
		foreach (var line in w.Trails)
			for (var i = 2; i + 2 < line.Count; i += 2)
			{
				var t = line[i + 2] - line[i - 2];
				t.Y = 0;
				if (t.LengthSquared() < 1e-4f) continue;
				samples.Add((line[i], t.Normalized()));
			}
		samples = samples.OrderBy(s => s.p.DistanceTo(anchor)).ToList();
		var strings = new List<Vector3>();
		var span = parts.TryGetValue("lantern_string_a_hub", out var ha0) && parts.TryGetValue("lantern_string_b_hub", out var hb0) ? MathF.Abs(hb0.Position.X - ha0.Position.X) : 5.9f;
		if (parts.ContainsKey("lantern_string"))
			foreach (var (p, t) in samples)
			{
				if (strings.Count >= 2) break;
				var d = p.DistanceTo(anchor);
				if (d < 3 || d > 22) continue;
				// Posts either side of the path, the string across it.
				float nx = -t.Z, nz = t.X, half = span / 2;
				(float x, float z) a = (p.X + nx * half, p.Z + nz * half), b = (p.X - nx * half, p.Z - nz * half);
				if (!new[] { a, b }.All(q => OnLand(q.x, q.z) && pathDist(q.x, q.z) > 1.1f && Free(q.x, q.z, 0.6f))) continue;
				if (NearNode(p.X, p.Z, 3.5f) || strings.Any(s => s.DistanceTo(p) < 7)) continue;
				float ha = w.GroundAt(a.x, a.z), hb = w.GroundAt(b.x, b.z);
				if (!(MathF.Abs(ha - hb) <= 0.5f) || !(MathF.Abs(w.GroundAt(p.X, p.Z) - (ha + hb) / 2) <= 0.6f)) continue;
				// Plain lanterns and the many-coloured garland, by turns.
				var o = Kits.Part("mushroom", strings.Count % 2 == 1 && parts.ContainsKey("lantern_garland") ? "lantern_garland" : "lantern_string")!;
				o.Position = new Vector3(p.X, MathF.Min(ha, hb) - 0.05f, p.Z);
				o.Rotation = new Vector3(0, MathF.Atan2(-nz, nx), 0);
				Props.NoShadows(o);
				AddChild(o);
				strings.Add(o.Position with { X = p.X, Z = p.Z });
				taken.Add((a.x, a.z, 0.6f));
				taken.Add((b.x, b.z, 0.6f));
				lit.Add((new Vector3(p.X, o.Position.Y + 1.6f, p.Z), Warm, 0));
			}
		// A glowing fence along one side of a path near home: a run of segments following its bends.
		if (parts.ContainsKey("glow_fence"))
		{
			var runs = 0;
			foreach (var (p, t) in samples)
			{
				if (runs >= 1) break;
				var d = p.DistanceTo(anchor);
				if (d < 5 || d > 18) continue;
				var side = runs % 2 == 1 ? -1 : 1;
				var seg = new List<(float x, float z, float y, float yaw)>();
				for (var k = 0; k < 4; k++)
				{
					var c = p + t * (k * 2.05f);
					float x = c.X - t.Z * 1.45f * side, z = c.Z + t.X * 1.45f * side;
					(float, float) e0 = (x - t.X, z - t.Z), e1 = (x + t.X, z + t.Z);
					if (!new[] { e0, e1 }.All(q => OnLand(q.Item1, q.Item2) && pathDist(q.Item1, q.Item2) > 0.95f) || NearNode(x, z, 3) || !Free(x, z, 1) || !Flat(x, z, 1, 0.45f)) break;
					seg.Add((x, z, w.GroundAt(x, z) - 0.04f, MathF.Atan2(-t.Z, t.X)));
				}
				if (seg.Count < 3) continue;
				foreach (var s in seg)
				{
					var o = Kits.Part("mushroom", "glow_fence")!;
					o.Position = new Vector3(s.x, s.y, s.z);
					o.Rotation = new Vector3(0, s.yaw, 0);
					Props.NoShadows(o);
					AddChild(o);
					taken.Add((s.x, s.z, 1.1f));
				}
				runs++;
			}
		}
		// The houses last: the strings and fences need their spots by the path more.
		var housed = Place(near, 4, 12) + Place(far, 12, MathF.Max(rx, rz) * 1.4f);
		if (housed == 0 && strings.Count == 0) return false;

		// ─── The village's life: stall, well, tea, pond, bells, jars, a treehouse ───
		Node3D? Site(string name, float d0, float d1, float pd0, float pd1, float r, float tol, bool face = false, float s0 = 1, float s1 = 1, float bare = 0)
		{
			if (!parts.ContainsKey(name)) return null;
			for (var tries = 0; tries < 900; tries++)
			{
				var a = Rnd() * MathF.PI * 2;
				var dd = d0 + Rnd() * (d1 - d0);
				float x = anchor.X + MathF.Cos(a) * dd, z = anchor.Z + MathF.Sin(a) * dd;
				var pd = pathDist(x, z);
				if (pd < pd0 || pd > pd1 || !OnLand(x, z) || NearNode(x, z, MathF.Max(3, r + 1.5f)) || !Free(x, z, r) || !Flat(x, z, r, tol)) continue;
				var part = Kits.Part("mushroom", name)!;
				var s = s0 != s1 ? s0 + Rnd() * (s1 - s0) : 1;
				var (tx, tz) = TowardPath(x, z);
				part.Scale = Vector3.One * s;
				part.Position = new Vector3(x, w.GroundAt(x, z) - 0.05f, z);
				part.Rotation = new Vector3(0, face ? MathF.Atan2(tx, tz) + (Rnd() - 0.5f) * 0.4f : Rnd() * MathF.PI * 2, 0);
				AddChild(part);
				taken.Add((x, z, r));
				if (bare > 0) Bare.Add((x, z, bare * s));
				return part;
			}
			return null;
		}
		if (Site("market_stall", 4, 14, 2.2f, 4.5f, 1.5f, 0.4f, face: true, bare: 1.1f) is { } stall)
			lit.Add((stall.Transform * new Vector3(0, 2.0f, 1.2f), "#ffb45a", 1));
		Site("well", 4, 16, 2.2f, 7, 1.3f, 0.4f, face: true, bare: 0.85f);
		Site("tea_table", 4, 16, 2.4f, 8, 1.2f, 0.35f, bare: 1.0f);
		if (Site("lily_pond", 6, 22, 2.8f, 12, 1.9f, 0.3f, s0: 0.95f, s1: 1.15f, bare: 1.45f) is { } pond && parts.TryGetValue("lily_pond_pad_hub", out var pad))
			FrogSpots.Add((pond.Transform * pad.Position, pond.Rotation.Y + 2.4f));
		Site("wind_bells", 3.5f, 14, 1.6f, 5, 0.8f, 0.5f, face: true);
		Site("firefly_jar", 3, 14, 1.3f, 4, 0.6f, 0.5f, s0: 1, s1: 1.3f);
		if (area > 700) Site("treehouse", 9, 26, 3.6f, 14, 2.3f, 0.5f, face: true);

		// The lights: the lantern strings first, then the stall, then the nearest windows.
		var ranked = lit.Where(l => l.rank == 0).Take(2).Concat(lit.Where(l => l.rank == 1)).Concat(lit.Where(l => l.rank == 2));
		foreach (var (at, colour, _) in ranked.Take(MaxLights))
			AddChild(new OmniLight3D { LightColor = new Color(colour), LightEnergy = 3.2f / MathF.PI, OmniRange = 6.5f, OmniAttenuation = 1.7f, Position = at });
		return true;
	}
}
