using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World;

/**
 * The Cloud Sea Ruins' temple gardens and sky life (apps/game/src/v2/world/cloudDecor.ts): a domed
 * rotunda in a garden of cypresses, urns and flower beds near the Driftlings' home; a fountain court
 * or a reflecting pool further off; a bell tower, wind turbines, a colonnade and a pergola as
 * landmarks; a sky dock off the far rim; silk banners along the paths and pennants strung across
 * them near home; chimes and prayer flags. Round the island, balloons and an airship drift by and
 * kites fly on long strings from its rim, and blossom petals blow across it. Placed by the island's
 * seed and the same rules as the web build, so the same things stand in the same spots.
 */
public partial class CloudGardens : Node3D
{
	/** Ground each part covers (radius at scale 1), for what's placed after to keep clear of. */
	static readonly Dictionary<string, float> Room = new()
	{
		["rotunda"] = 1.9f, ["colonnade"] = 3.2f, ["temple_gate"] = 2.0f, ["bell_tower"] = 1.4f, ["turbine"] = 1.2f, ["balloon_tether"] = 0.8f, ["pergola"] = 1.9f, ["weather_vane"] = 0.6f,
		["vine_wall"] = 1.6f, ["fountain"] = 1.6f, ["mosaic_floor"] = 1.9f, ["sky_dock"] = 1.6f, ["dock_crates"] = 1.0f, ["dock_lamp_post"] = 0.5f, ["topiary_cypress"] = 0.5f,
		["topiary_ball"] = 0.4f, ["planter_urn"] = 0.5f, ["flower_bed"] = 0.85f, ["statue_driftling"] = 0.75f, ["cloud_bush"] = 0.8f, ["sundial"] = 0.45f, ["flower_pots"] = 0.6f,
		["blossom_tree"] = 1.1f, ["marble_bench"] = 1.0f, ["brazier"] = 0.45f, ["hedge"] = 1.1f, ["banner_silk"] = 0.6f, ["banner_sky"] = 0.6f, ["chime_post"] = 0.5f, ["prayer_flags"] = 0.5f,
		["pennant_string"] = 0.5f,
	};

	/** Lights for the whole garden (warm flames). */
	const int MaxLights = 3;
	/** Where the play camera looks from (yaw 0.8): tall landmarks, balloons and kites keep to the far half. */
	static readonly Vector2 View = new(MathF.Sin(0.8f), MathF.Cos(0.8f));

	/** What the gardens put where (the scatter and the homesteads keep clear of it). */
	public readonly List<(string name, float x, float z, float r)> Standing = [];

	sealed class Drifter
	{
		public Node3D O = null!;
		public float R, A, W, Swing, H, Bob;
		public bool Orbit;
	}

	readonly List<Drifter> _drifters = [];
	readonly List<(Node3D o, Vector3 at, float yaw, float ph)> _kites = [];
	float _cx, _cz, _farA, _clock;

	/** Dress a Cloud Sea island, clear of what stands on it already (`around`: rocks, the level's own props). */
	public static CloudGardens? Build(Node parent, LevelWorld w, Landmarks marks, IReadOnlyList<(float x, float z, float r)> around)
	{
		var parts = Kits.Load("cloud");
		if (!new[] { "rotunda", "banner_silk", "pennant_string" }.Any(parts.ContainsKey)) return null;
		var g = new CloudGardens { Name = "CloudGardens" };
		parent.AddChild(g);
		g.Dress(w, marks, around);
		return g;
	}

	void Dress(LevelWorld w, Landmarks marks, IReadOnlyList<(float x, float z, float r)> around)
	{
		var isl = w.Scenery.Island;
		float cx = (float)isl.Cx, cz = (float)isl.Cz, rx = (float)isl.Rx, rz = (float)isl.Rz;
		_cx = cx;
		_cz = cz;
		long seed = (long)MathF.Round(cx * 113 + cz * 59) + 23;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var homes = marks.Homes;
		var nodes = marks.Nodes;
		var anchor = homes.Count > 0 ? homes[0] : new Vector3(cx, w.GroundAt(cx, cz), cz);
		bool OnLand(float x, float z) => w.OnLand(x, z);
		bool Flat(float x, float z, float r, float tol)
		{
			var h = w.GroundAt(x, z);
			foreach (var (dx, dz) in new[] { (r, 0f), (-r, 0f), (0f, r), (0f, -r), (r * 0.7f, r * 0.7f), (-r * 0.7f, -r * 0.7f), (r * 0.7f, -r * 0.7f), (-r * 0.7f, r * 0.7f) })
				if (!OnLand(x + dx, z + dz) || MathF.Abs(w.GroundAt(x + dx, z + dz) - h) >= tol) return false;
			return true;
		}
		bool NearNode(float x, float z, float r) => nodes.Any(n => Hyp(n.X - x, n.Z - z) < r);
		var taken = new List<(float x, float z, float r)>();
		foreach (var t in w.Scenery.Trees) taken.Add(((float)t.X, (float)t.Z, 1.6f));
		foreach (var h in homes) taken.Add((h.X, h.Z, 3.4f));
		foreach (var n in nodes) taken.Add((n.X, n.Z, 1.2f));
		foreach (var s in around) taken.Add((s.x, s.z, s.r * 0.8f));
		// Every way the Driftlings go (lifts and gusts too), the portals.
		foreach (var wy in marks.Ways) taken.Add((wy.X, wy.Z, 1.2f));
		foreach (var e in marks.Entrances) taken.Add((e.X, e.Z, 2.6f));
		bool Free(float x, float z, float r) => taken.All(t => Hyp(t.x - x, t.z - z) > t.r + r);
		var pathDist = w.TrailDist;
		// Which way the nearest path lies from here (a unit vector in x, z).
		(float, float) TowardPath(float x, float z)
		{
			const float e = 0.5f;
			float gx = pathDist(x + e, z) - pathDist(x - e, z), gz = pathDist(x, z + e) - pathDist(x, z - e);
			var l = Hyp(gx, gz);
			if (l == 0) l = 1;
			return (-gx / l, -gz / l);
		}
		// How far toward the camera a spot is (+: the near half, -: the far half).
		float Nearness(float x, float z) => (x - cx) * View.X + (z - cz) * View.Y;
		// A spot that fits something of radius r, `room` clear of the paths, between minD and maxD from `from`, away from `far`.
		Vector3? Spot(Vector3 from, float minD, float maxD, float r, float room, float tol = 0.5f, List<(float x, float z, float d)>? far = null, bool back = false)
		{
			for (var d = minD; d <= maxD; d += 0.8f)
			{
				var a0 = Rnd() * MathF.PI * 2;
				var n = Math.Max(10, (int)MathF.Round(d * 2.2f));
				for (var k = 0; k < n; k++)
				{
					var a = a0 + k / (float)n * MathF.PI * 2;
					float x = from.X + MathF.Cos(a) * d, z = from.Z + MathF.Sin(a) * d;
					if (!OnLand(x, z) || pathDist(x, z) < room || NearNode(x, z, room + 1) || !Free(x, z, r)) continue;
					if ((far?.Any(f => Hyp(f.x - x, f.z - z) < f.d) ?? false) || (back && Nearness(x, z) > -2)) continue;
					if (!Flat(x, z, r, tol)) continue;
					return new Vector3(x, w.GroundAt(x, z), z);
				}
			}
			return null;
		}
		var flames = new List<Vector3>();
		Node3D? Add(string name, float x, float z, float yaw, float s = 1, float dy = -0.06f, float? y = null)
		{
			var o = Props.Assemble("cloud", name);
			if (o == null) return null;
			o.Position = new Vector3(x, (y ?? w.GroundAt(x, z)) + dy, z);
			o.Rotation = new Vector3(0, yaw, 0);
			o.Scale = Vector3.One * s;
			AddChild(o);
			Standing.Add((name, x, z, (Room.TryGetValue(name, out var rr) ? rr : 0.8f) * s));
			if (name == "brazier") flames.Add(new Vector3(x, o.Position.Y + 1.45f * s, z));
			return o;
		}
		// Facing the nearest path (the part's front, -Y in Blender, is +z here).
		float FacePath(float x, float z)
		{
			var (tx, tz) = TowardPath(x, z);
			return MathF.Atan2(tx, tz);
		}
		void Ring(Vector3 c, float yaw, (string name, float a, float d, float s)[] items)
		{
			foreach (var (name, a, d, s) in items)
			{
				float x = c.X + MathF.Sin(yaw + a) * d, z = c.Z + MathF.Cos(yaw + a) * d;
				if (!OnLand(x, z) || pathDist(x, z) < 1.3f || NearNode(x, z, 2) || !Free(x, z, 0.5f)) continue;
				var turn = yaw + a + MathF.PI + (Rnd() - 0.5f) * 0.4f;
				Add(name, x, z, turn, s * (0.92f + Rnd() * 0.16f));
				taken.Add((x, z, 0.7f));
			}
		}

		// ─── The temple garden: a rotunda among cypresses, urns and flowers, near home ───
		var gardens = new List<(float x, float z, float d)>();
		var temple = Spot(anchor, 5, 18, 2.2f, 3.6f, 0.55f) ?? Spot(anchor, 4, MathF.Max(rx, rz) * 1.5f, 2.0f, 3.0f, 0.6f, [], true);
		if (temple is { } tp)
		{
			var yaw = FacePath(tp.X, tp.Z);
			Add("rotunda", tp.X, tp.Z, yaw, 1, -0.1f);
			taken.Add((tp.X, tp.Z, 2.1f));
			flames.Add(new Vector3(tp.X, tp.Y + 2.6f, tp.Z));
			// The garden's gate, between the rotunda and the path, the way in through it.
			float fx = MathF.Sin(yaw), fz = MathF.Cos(yaw);
			float gx = tp.X + fx * 3.7f, gz = tp.Z + fz * 3.7f;
			var piers = new[] { -1, 1 }.Select(k => (x: gx + fz * 1.55f * k, z: gz - fx * 1.55f * k, r: 0.6f)).ToArray();
			if (OnLand(gx, gz) && pathDist(gx, gz) > 1.8f && piers.All(q => OnLand(q.x, q.z) && pathDist(q.x, q.z) > 1.4f && Free(q.x, q.z, 0.6f)) && Flat(gx, gz, 1.6f, 0.35f))
			{
				Add("temple_gate", gx, gz, yaw, 0.95f, -0.05f);
				taken.AddRange(piers);
			}
			Ring(tp, yaw, [
				("topiary_cypress", 0.62f, 2.9f, 1), ("topiary_cypress", -0.62f, 2.9f, 1),
				("planter_urn", 1.45f, 2.7f, 1), ("planter_urn", -1.45f, 2.7f, 1),
				("flower_bed", 2.3f, 2.9f, 0.9f), ("statue_driftling", MathF.PI, 2.9f, 1), ("cloud_bush", -2.4f, 2.8f, 1),
				("sundial", 1.0f, 3.9f, 1), ("flower_pots", -1.0f, 3.7f, 1), ("blossom_tree", 2.6f, 4.4f, 0.9f),
			]);
			gardens.Add((tp.X, tp.Z, 11));
		}
		// ─── A second garden: a fountain court, or (on every other island) a reflecting pool ───
		var pool = ((int)MathF.Round(cx * 7 + cz * 3) & 1) == 1;
		var reach = Spot(anchor, 6, MathF.Max(rx, rz) * 1.6f, 2.6f, 3.0f, 0.4f, gardens);
		if (pool && reach is { } rp)
		{
			var (tx, tz) = TowardPath(rp.X, rp.Z);
			var yaw = MathF.Atan2(tx, tz);
			Add("reflecting_pool", rp.X, rp.Z, yaw, 1, -0.05f);
			taken.Add((rp.X, rp.Z, 2.4f));
			Ring(rp, yaw, [("topiary_cypress", MathF.PI / 2, 3.0f, 1), ("topiary_cypress", -MathF.PI / 2, 3.0f, 1), ("marble_bench", 0, 2.3f, 1), ("flower_bed", MathF.PI, 2.2f, 0.8f), ("planter_urn", 2.4f, 2.9f, 1), ("planter_urn", -2.4f, 2.9f, 1)]);
			gardens.Add((rp.X, rp.Z, 9));
		}
		// The fountain court: a fountain on a mosaic floor, urns at the corners, a bench.
		if (!pool && reach is { } court)
		{
			var yaw = FacePath(court.X, court.Z);
			Add("mosaic_floor", court.X, court.Z, yaw, 1.15f, -0.03f);
			Add("fountain", court.X, court.Z, yaw, 1, -0.02f);
			taken.Add((court.X, court.Z, 2.3f));
			float c = MathF.Cos(yaw), s = MathF.Sin(yaw);
			foreach (var (dx, dz, name) in new[] { (1.75f, 1.75f, "topiary_ball"), (-1.75f, 1.75f, "topiary_ball"), (1.75f, -1.75f, "planter_urn"), (-1.75f, -1.75f, "planter_urn") })
			{
				float x = court.X + dx * c + dz * s, z = court.Z - dx * s + dz * c;
				if (!OnLand(x, z) || pathDist(x, z) < 1.2f) continue;
				var turn = yaw + Rnd() * 6.28f;
				Add(name, x, z, turn, 0.9f + Rnd() * 0.15f, -0.04f);
			}
			Ring(court, yaw, [("marble_bench", 0.5f, 3.1f, 1), ("brazier", -0.6f, 3.0f, 1), ("flower_bed", MathF.PI * 0.75f, 3.2f, 0.85f), ("hedge", MathF.PI, 3.3f, 1), ("flower_bed", -MathF.PI * 0.75f, 3.2f, 0.85f)]);
			gardens.Add((court.X, court.Z, 9));
		}
		// ─── Landmarks: a bell tower, a wind turbine or two, a colonnade, a pergola, a balloon ───
		void Landmark(string name, float minD, float maxD, float r, float room, float tol, float s = 1, bool backOnly = false)
		{
			// Behind the play if there's room there, anywhere otherwise (unless it must be behind).
			var p = Spot(anchor, minD, maxD, r, room, tol, gardens, true) ?? (backOnly ? null : Spot(anchor, minD, maxD, r, room, tol, gardens));
			if (p is not { } q) return;
			var yaw = FacePath(q.X, q.Z) + (Rnd() - 0.5f) * 0.5f;
			if (Add(name, q.X, q.Z, yaw, s) == null) return;
			taken.Add((q.X, q.Z, r + 0.4f));
			gardens.Add((q.X, q.Z, 6));
		}
		var area = MathF.PI * rx * rz;
		var big = MathF.Max(rx, rz) * 1.5f;
		Landmark("bell_tower", 6, big, 1.6f, 3, 0.4f);
		Landmark("turbine", 8, big, 1.8f, 3.4f, 0.5f);
		if (area > 1400) Landmark("turbine", 14, big, 1.8f, 3.4f, 0.5f, 0.85f);
		Landmark("balloon_tether", 6, big, 1.6f, 3.2f, 0.6f, 1, true);
		Landmark("pergola", 6, big, 2.0f, 2.8f, 0.35f);
		// The colonnade runs along the path, a little way off it.
		var col = Spot(anchor, 6, big, 3.0f, 2.8f, 0.4f, gardens, true) ?? Spot(anchor, 6, big, 3.0f, 2.8f, 0.4f, gardens);
		if (col is { } cl)
		{
			var (tx, tz) = TowardPath(cl.X, cl.Z);
			Add("colonnade", cl.X, cl.Z, MathF.Atan2(tx, tz), 1, -0.08f);
			taken.Add((cl.X, cl.Z, 3.3f));
			gardens.Add((cl.X, cl.Z, 6));
		}
		if (area > 900) Landmark("weather_vane", 4, big, 0.7f, 2.2f, 0.4f);
		Landmark("vine_wall", 8, big, 1.6f, 2.6f, 0.5f);

		// ─── A sky dock off the far rim: planks out over the cloud sea, cargo and a lamp ───
		var farA = MathF.Atan2(-View.Y, -View.X);
		_farA = farA;
		for (var tries = 0; tries < 80; tries++)
		{
			var a = farA + (Rnd() - 0.5f) * 2.4f;
			float ox = MathF.Cos(a), oz = MathF.Sin(a);
			// From the last of the land out along this way to the lip.
			float lx = float.NaN, lz = float.NaN;
			for (var f = 0.2f; f < 1.8f; f += 0.015f)
			{
				float x = cx + ox * rx * f, z = cz + oz * rz * f;
				if (OnLand(x, z))
				{
					lx = x;
					lz = z;
				}
				else if (!float.IsNaN(lx)) break;
			}
			if (float.IsNaN(lx)) continue;
			var h = w.GroundAt(lx, lz);
			float ex = float.NaN, ez = float.NaN;
			for (var d = 0f; d < 8; d += 0.2f)
			{
				var y = w.GroundAt(lx + ox * d, lz + oz * d);
				if (y < h - 3) break;
				if (MathF.Abs(y - h) > 0.35f)
				{
					ex = float.NaN;
					ez = float.NaN;
				}
				else
				{
					ex = lx + ox * d;
					ez = lz + oz * d;
				}
			}
			// A real drop beyond (not a step down to a lower terrace), and room on the land behind it.
			if (float.IsNaN(ex) || !(w.GroundAt(ex + ox * 4, ez + oz * 4) <= h - 5)) continue;
			float bx = ex - ox * 1.4f, bz = ez - oz * 1.4f, sx = -oz, sz = ox;
			(float x, float z) crate = (bx - ox * 0.6f + sx * 1.5f, bz - oz * 0.6f + sz * 1.5f), lamp = (bx + ox * 0.4f - sx * 1.4f, bz + oz * 0.4f - sz * 1.4f);
			if (new[] { (bx, bz), crate, lamp }.Any(p => pathDist(p.Item1, p.Item2) < 1.8f || NearNode(p.Item1, p.Item2, 3.5f) || !Free(p.Item1, p.Item2, 0.9f) || !(MathF.Abs(w.GroundAt(p.Item1, p.Item2) - h) <= 0.4f))) continue;
			// The deck (3 long along its x) runs out over the edge, its top flush with the ground.
			Add("sky_dock", ex + ox * 0.9f, ez + oz * 0.9f, MathF.Atan2(-oz, ox), 1, -0.02f, h);
			Add("dock_crates", crate.x, crate.z, MathF.Atan2(ox, oz) + 0.4f, 0.9f, -0.04f);
			Add("dock_lamp_post", lamp.x, lamp.z, MathF.Atan2(ox, oz), 1, -0.04f);
			taken.Add((bx, bz, 2.2f));
			break;
		}

		// ─── Along the paths: silk banners beside them, pennants across them near home ───
		var samples = new List<(Vector3 p, Vector3 t)>();
		foreach (var line in w.Trails)
			for (var i = 2; i + 2 < line.Count; i += 2)
			{
				var t = line[i + 2] - line[i - 2];
				t.Y = 0;
				if (t.LengthSquared() < 1e-4f) continue;
				samples.Add((line[i], t.Normalized()));
			}
		// (Stable, as JavaScript's sort.)
		samples = samples.OrderBy(s => s.p.DistanceTo(anchor)).ToList();
		var strung = new List<Vector3>();
		foreach (var (p, t) in samples)
		{
			if (strung.Count >= 2) break;
			var d = p.DistanceTo(anchor);
			if (d < 4 || d > 24) continue;
			float nx = -t.Z, nz = t.X, half = 2.8f;
			(float x, float z) a = (p.X + nx * half, p.Z + nz * half), b = (p.X - nx * half, p.Z - nz * half);
			if (!new[] { a, b }.All(q => OnLand(q.x, q.z) && pathDist(q.x, q.z) > 1.1f && Free(q.x, q.z, 0.5f))) continue;
			if (NearNode(p.X, p.Z, 3.5f) || strung.Any(s => s.DistanceTo(p) < 8)) continue;
			float ha = w.GroundAt(a.x, a.z), hb = w.GroundAt(b.x, b.z);
			if (!(MathF.Abs(ha - hb) <= 0.4f) || !(MathF.Abs(w.GroundAt(p.X, p.Z) - (ha + hb) / 2) <= 0.5f)) continue;
			if (Props.Assemble("cloud", "pennant_string") is not { } o) break;
			o.Position = new Vector3(p.X, MathF.Min(ha, hb) - 0.05f, p.Z);
			o.Rotation = new Vector3(0, MathF.Atan2(-nz, nx), 0);
			AddChild(o);
			strung.Add(p);
			taken.Add((a.x, a.z, 0.5f));
			taken.Add((b.x, b.z, 0.5f));
			Standing.Add(("pennant_string", a.x, a.z, 0.5f));
			Standing.Add(("pennant_string", b.x, b.z, 0.5f));
		}
		int banners = 0, side = 1;
		var flown = new List<Vector3>();
		var maxBanners = Math.Min(10, 4 + (int)MathF.Round(area / 500));
		foreach (var (p, t) in samples)
		{
			if (banners >= maxBanners) break;
			if (NearNode(p.X, p.Z, 3) || flown.Any(f => f.DistanceTo(p) < 6.5f) || strung.Any(s => s.DistanceTo(p) < 3)) continue;
			float nx = -t.Z * side, nz = t.X * side;
			float x = p.X + nx * 1.8f, z = p.Z + nz * 1.8f;
			if (!OnLand(x, z) || pathDist(x, z) < 1.4f || !Free(x, z, 0.5f) || !Flat(x, z, 0.5f, 0.35f)) continue;
			// Its cloth along the path, the emblem toward it; magenta and sky by turns.
			var yaw = MathF.Atan2(-nx, -nz) + (Rnd() - 0.5f) * 0.3f;
			Add(banners % 2 == 1 ? "banner_sky" : "banner_silk", x, z, yaw, 0.95f + Rnd() * 0.15f);
			taken.Add((x, z, 0.6f));
			flown.Add(p);
			banners++;
			side = -side;
		}
		// Chime posts and prayer flags by the way, a little further off it.
		var posts = 0;
		foreach (var (p, t) in samples)
		{
			if (posts >= 3) break;
			if (NearNode(p.X, p.Z, 3) || flown.Any(f => f.DistanceTo(p) < 3.5f)) continue;
			float x = p.X + t.Z * 2.2f * side, z = p.Z - t.X * 2.2f * side;
			if (!OnLand(x, z) || pathDist(x, z) < 1.6f || !Free(x, z, 0.8f) || !Flat(x, z, 0.6f, 0.4f)) continue;
			if (posts == 1)
			{
				// The flags run off along the path (the line runs along +x from the pole).
				float ex = x + t.X * 4.5f, ez = z + t.Z * 4.5f;
				if (!OnLand(ex, ez) || pathDist(ex, ez) < 1.4f || !Free(ex, ez, 0.5f)) continue;
				Add("prayer_flags", x, z, MathF.Atan2(-t.Z, t.X));
				taken.Add((ex, ez, 0.6f));
				taken.Add(((x + ex) / 2, (z + ez) / 2, 1.4f));
				Standing.Add(("prayer_flags", ex, ez, 0.5f));
				Standing.Add(("prayer_flags", (x + ex) / 2, (z + ez) / 2, 1.4f));
			}
			else Add("chime_post", x, z, FacePath(x, z) + MathF.PI / 2, 1);
			taken.Add((x, z, 0.8f));
			flown.Add(p);
			posts++;
			side = -side;
		}

		// ─── Sky life: balloons and an airship drifting round, kites on strings off the rim ───
		var topY = MathF.Max(anchor.Y, w.GroundAt(cx, cz)) + 2;
		var R = MathF.Max(rx, rz);
		void Drift(string name, float r, float h, float wv, float s, float swing, bool orbit = false)
		{
			if (Props.Assemble("cloud", name) is not { } o) return;
			o.Scale = Vector3.One * s;
			Props.NoShadows(o);
			AddChild(o);
			var a = orbit ? Rnd() * MathF.PI * 2 : (Rnd() - 0.5f) * swing;
			_drifters.Add(new Drifter { O = o, R = r, A = a, W = wv, Swing = swing, H = h, Bob = Rnd() * 6, Orbit = orbit });
		}
		// Two balloons, just past the far rim and well above the far islands' band.
		{
			var r1 = R + 5 + Rnd() * 4;
			var h1 = topY + 6 + Rnd() * 3;
			Drift("balloon", r1, h1, 0.05f, 1.25f, 1.1f);
			var r2 = R + 10 + Rnd() * 4;
			var h2 = topY + 10 + Rnd() * 4;
			Drift("balloon_small", r2, h2, 0.035f, 1.15f, 1.3f);
			// The airship flies nose first round its circle (its nose is +x).
			var r3 = R + 46 + Rnd() * 8;
			var h3 = topY + 14 + Rnd() * 5;
			Drift("airship", r3, h3, 0.012f, 1.6f, 0, true);
		}
		// Kites: a couple of spots on the rim, the kite up and out over the cloud sea.
		for (int k = 0, tries = 0; k < 2 && tries < 400; tries++)
		{
			var a = Rnd() * MathF.PI * 2;
			var f = 0.55f + Rnd() * 0.35f;
			float x = cx + MathF.Cos(a) * rx * f, z = cz + MathF.Sin(a) * rz * f;
			// Off the far and side rims (from the near one they'd fly in the camera's face).
			if (MathF.Cos(a) * View.X + MathF.Sin(a) * View.Y > 0.15f) continue;
			if (!OnLand(x, z) || pathDist(x, z) < 2 || NearNode(x, z, 3)) continue;
			if (_kites.Any(kt => Hyp(kt.at.X - x, kt.at.Z - z) < 10)) continue;
			if (Props.Assemble("cloud", k % 2 == 1 ? "kite_box" : "kite_diamond") is not { } o) break;
			const float s = 2.1f;
			float ox = MathF.Cos(a), oz = MathF.Sin(a);
			// The string runs 4 down and 3 back (toward -z) in the kite's own frame.
			var at = new Vector3(x + ox * 3 * s, w.GroundAt(x, z) + 4 * s, z + oz * 3 * s);
			var yaw = MathF.Atan2(ox, oz);
			o.Scale = Vector3.One * s;
			o.Position = at;
			o.Rotation = new Vector3(0, yaw, 0);
			Props.NoShadows(o);
			AddChild(o);
			_kites.Add((o, at, yaw, Rnd() * 6));
			k++;
		}

		// Blossom petals on the wind, across the whole island: a scattering, not a snowfall.
		AddChild(Petals(new Vector3(cx, topY + 1, cz), new Vector3(rx * 2 + 10, 14, rz * 2 + 10), 80));

		// The flames' warm light: the rotunda's lantern, the braziers.
		foreach (var at in flames.Take(MaxLights))
			AddChild(new OmniLight3D { LightColor = new Color("#ffb050"), LightEnergy = 2.6f / MathF.PI, OmniRange = 6, OmniAttenuation = 1.7f, Position = at });
		Place(0);
	}

	static float Hyp(float a, float b) => MathF.Sqrt(a * a + b * b);

	void Place(float t)
	{
		foreach (var d in _drifters)
		{
			// Balloons: to and fro about their own spot in the far sky; the airship: round and round.
			var a = d.Orbit ? d.A + t * d.W : _farA + d.A * 0.5f + MathF.Sin(t * d.W + d.Bob) * d.Swing * 0.5f;
			d.O.Position = new Vector3(_cx + MathF.Cos(a) * d.R, d.H + MathF.Sin(t * 0.5f + d.Bob) * 0.4f, _cz + MathF.Sin(a) * d.R);
			d.O.Rotation = new Vector3(0, d.Orbit ? -a - MathF.PI / 2 : t * 0.05f + d.Bob, 0);
		}
		foreach (var (o, at, yaw, ph) in _kites)
		{
			o.Position = new Vector3(at.X, at.Y + MathF.Sin(t * 0.9f + ph) * 0.25f, at.Z);
			o.Rotation = new Vector3(MathF.Sin(t * 0.7f + ph) * 0.06f, yaw + MathF.Sin(t * 0.5f + ph) * 0.12f, MathF.Sin(t * 1.3f + ph) * 0.14f);
		}
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("CloudGardens");
		// (Petals and pennants hold still with reduced motion.)
		if (!Ui.Settings.Current.Access.ReduceMotion) _clock += MathF.Min((float)delta, 0.1f);
		Place(_clock);
	}

	/** Petal colours: blossom pinks, a little magenta, white. */
	static readonly string[] PetalColours = ["#ffa8d0", "#ff7ab8", "#ffd2e6", "#fff6fa", "#f04aa8", "#ffc2dc"];

	/**
	 * Blossom petals drifting on the wind across the island (world/petals.ts): one mesh, moved
	 * entirely in its shader (shaders/fx/petals.gdshader).
	 */
	public static MeshInstance3D Petals(Vector3 centre, Vector3 size, int count)
	{
		var rnd = new Random(29);
		var pos = new Vector3[count * 4];
		var uv = new Vector2[count * 4];
		var uv2 = new Vector2[count * 4];
		var col = new Color[count * 4];
		var idx = new int[count * 6];
		(int u, int s)[] corner = [(-1, -1), (1, -1), (1, 1), (-1, 1)];
		for (var k = 0; k < count; k++)
		{
			float r0 = (float)rnd.NextDouble(), r1 = (float)rnd.NextDouble(), r2 = (float)rnd.NextDouble(), r3 = (float)rnd.NextDouble();
			var c = WorldTheme.Lin(PetalColours[k % PetalColours.Length]);
			float wd = 0.09f + r3 * 0.07f, ht = wd * 0.7f;
			for (var v = 0; v < 4; v++)
			{
				var (u, s) = corner[v];
				// A little cupped oval: the corners pulled in and up.
				pos[k * 4 + v] = new Vector3(u * wd, (u * u + s * s) * 0.012f, s * ht);
				uv[k * 4 + v] = new Vector2(r0, r1);
				uv2[k * 4 + v] = new Vector2(r2, r3);
				col[k * 4 + v] = c;
			}
			int[] tri = [k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3];
			tri.CopyTo(idx, k * 6);
		}
		var a = new Godot.Collections.Array();
		a.Resize((int)Mesh.ArrayType.Max);
		a[(int)Mesh.ArrayType.Vertex] = pos;
		a[(int)Mesh.ArrayType.TexUV] = uv;
		a[(int)Mesh.ArrayType.TexUV2] = uv2;
		a[(int)Mesh.ArrayType.Color] = col;
		a[(int)Mesh.ArrayType.Index] = idx;
		var mesh = new ArrayMesh();
		mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, a);
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/petals.gdshader") };
		mat.SetShaderParameter("box_from", centre - size / 2);
		mat.SetShaderParameter("box_size", size);
		return new MeshInstance3D
		{
			Name = "Petals",
			Mesh = mesh,
			MaterialOverride = mat,
			CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
			CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)),
		};
	}
}
