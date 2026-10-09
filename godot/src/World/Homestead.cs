using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World;

/**
 * Homesteads and lush rims (apps/game/src/v2/world/homestead.ts, the clutter kit): a yard by the
 * home, a mailbox by the path home, a seat by a junction, a garden, a well or hay out in the open,
 * and felt shrubs, ferns, lupins and ivy round the island's rim, on the cliffs, at the trees' feet
 * and along the paths. Crystal levels get a small mining camp instead, the Cloud Sea urns and potted
 * shrubs; each world grows its own share of plants, the caverns' turned teal (the Mushroom forest
 * and the Cove have none). Everything keeps off every way the Driftlings go; it's seeded by the
 * island, so it's the same every visit (and the same as the web build's placer). Plants are one
 * MultiMesh per part, each carrying its colour drift.
 */
public partial class Homestead : Node3D
{
	sealed record Item(string Part, float X, float Z, float Rot = 0, float S = 1);

	static readonly Dictionary<string, float> Room = new()
	{
		["barrel"] = 0.42f, ["crate"] = 0.42f, ["crates_stack"] = 0.95f, ["woodpile"] = 1.0f, ["log_bench"] = 0.8f, ["stump_axe"] = 0.55f, ["flower_pot"] = 0.28f, ["flower_pot_b"] = 0.3f,
		["planter"] = 0.6f, ["bucket"] = 0.3f, ["cart"] = 0.95f, ["hay_bale"] = 0.55f, ["hay_bales"] = 1.1f, ["well"] = 1.0f, ["mailbox"] = 0.32f, ["washing_line"] = 1.55f, ["garden_patch"] = 1.3f,
		["picket_fence"] = 1.0f, ["urn"] = 0.48f, ["potted_shrub"] = 0.42f, ["pick_stump"] = 0.55f, ["crystal_crate"] = 0.42f, ["lupins"] = 0.35f, ["fern"] = 0.5f,
	};
	static readonly Item[] Yard = [new("woodpile", 0, -0.7f), new("crates_stack", -2.1f, -0.3f, 0.35f), new("barrel", 1.5f, -0.25f), new("barrel", 2.05f, 0.45f, 0, 0.9f), new("stump_axe", 0.45f, 1.25f, 2.2f), new("bucket", 1.35f, 1.2f), new("flower_pot", -1.15f, 0.95f)];
	static readonly Item[] Porch = [new("planter", 0, 0), new("flower_pot", -0.95f, 0.2f), new("flower_pot_b", 0.95f, 0.15f), new("barrel", 1.75f, -0.35f, 0, 0.95f), new("bucket", -1.65f, -0.2f)];
	static readonly Item[] Rest = [new("log_bench", 0, 0), new("planter", 1.5f, -0.55f, -0.35f), new("lupins", -1.25f, -0.25f), new("flower_pot_b", -1.0f, 0.55f)];
	static readonly Item[] Garden = [new("garden_patch", 0, 0), new("picket_fence", 0, -1.0f), new("washing_line", 0.4f, -2.6f, 0.12f), new("bucket", 1.7f, 0.75f), new("hay_bale", -2.0f, -0.6f, 1.2f)];
	static readonly Item[] Well = [new("well", 0, 0), new("bucket", 1.05f, 0.65f), new("flower_pot", -1.0f, 0.6f), new("lupins", 0.95f, -0.75f), new("log_bench", -0.3f, 1.6f, 0.2f, 0.9f)];
	static readonly Item[] Farm = [new("hay_bales", 0, 0), new("cart", 2.4f, 0.5f, 0.5f), new("hay_bale", -1.75f, 0.65f, 0.8f), new("crate", 1.35f, -1.15f, 0.3f)];
	static readonly Item[] Camp = [new("crates_stack", 0, -0.3f), new("crystal_crate", 1.45f, 0.25f, 0.4f), new("barrel", -1.4f, 0.2f), new("pick_stump", 0.55f, 1.35f), new("woodpile", -0.4f, -1.75f, 0, 0.9f), new("bucket", 2.05f, -0.5f)];
	static readonly Item[] Terrace = [new("urn", -1.3f, 0), new("potted_shrub", 0, -0.2f), new("urn", 1.3f, 0)];
	static readonly Item[] Dock = [new("crates_stack", 0, -0.2f), new("barrel", 1.55f, 0.2f), new("crate", -1.35f, 0.3f, 0.4f), new("potted_shrub", 0.8f, 1.25f), new("urn", -0.7f, 1.3f, 0, 0.9f)];

	sealed record Plant(float S0, float S1, bool Shadow, float Room);
	static readonly Dictionary<string, Plant> Plants = new()
	{
		["bush_a"] = new(0.95f, 1.5f, true, 0.62f), ["bush_b"] = new(0.9f, 1.4f, true, 0.55f), ["bush_c"] = new(0.9f, 1.4f, true, 0.68f),
		["fern"] = new(0.9f, 1.35f, false, 0.45f), ["lupins"] = new(0.9f, 1.3f, false, 0.3f), ["ivy_hang"] = new(0.8f, 1.1f, false, 1.0f), ["ivy_short"] = new(0.8f, 1.1f, false, 0.6f),
	};
	/**
	 * How lush each world's islands grow (shares of the Meadow's), and which plants. `Recolour` (0…1)
	 * turns the kit's greens into the world's own colour (the Crystal caverns' teal ferns and ivy).
	 */
	sealed record Green(float Rim, float Trees, float Paths, float Ivy, string[] Plants, string Tint, float Recolour);
	static readonly Dictionary<string, Green> Greens = new()
	{
		["meadow"] = new(1, 1, 1, 1, ["bush_a", "bush_c", "bush_b", "fern", "lupins"], "#ffffff", 0),
		["cloud"] = new(0.45f, 0.4f, 0.5f, 0.9f, ["bush_b", "bush_a", "lupins", "fern"], "#ffffff", 0),
		["crystal"] = new(0.4f, 0.6f, 0.4f, 0.6f, ["fern"], "#5fe0d8", 0.85f),
	};

	readonly Dictionary<string, List<(Transform3D t, Color c)>> _plants = [];
	public int Things { get; private set; }

	/** The homesteads of the level's world (null: a world without, the Mushroom forest's or the Cove's). */
	public static Homestead? Build(Node parent, LevelWorld w, Sim.PathLevel level, List<(string name, float x, float z, float r)> standing, IReadOnlyList<Vector3> homes, IReadOnlyList<Vector3> entrances)
	{
		if (!Greens.TryGetValue(w.Spec.World, out var green)) return null;
		var hs = new Homestead { Name = "Homestead" };
		parent.AddChild(hs);
		hs.Place(w, level, standing, homes, entrances, green, w.Spec.World);
		return hs;
	}

	static float Fbm(float x, float y, float z, int oct) => Decor.Fbm(x, y, z, oct);

	void Place(LevelWorld w, Sim.PathLevel level, List<(string name, float x, float z, float r)> standing, IReadOnlyList<Vector3> homes, IReadOnlyList<Vector3> entrances, Green green, string world)
	{
		var plantList = green.Plants;
		bool meadow = world == "meadow", crystal = world == "crystal", cloud = world == "cloud";
		var parts = Kits.Load("clutter");
		if (parts.Count == 0) return;
		var isl = w.Scenery.Island;
		float cx = (float)isl.Cx, cz = (float)isl.Cz, rx = (float)isl.Rx, rz = (float)isl.Rz;
		float W = w.Size.X, D = w.Size.Z;
		long seed = (long)Grotto.JsRound(cx * 113 + cz * 59) + 23;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		static float Lerp(float a, float b, float t) => a + (b - a) * t;
		float Slow(float x, float z, float k, float off) => MathF.Min(1, Fbm(x * k, off, z * k, 2) / 0.75f);
		float H(float x, float z) => w.HeightAt(x, z);
		bool OnLand(float x, float z) => w.OnLand(x, z);
		float Edge(float x, float z) => w.EdgeAt(x, z);
		// Distance to a ground path: the terrain's own map (all ground kinds), and the trails.
		float Pd(float x, float z) => MathF.Min(w.PathDist(x, z), w.TrailDist(x, z));
		var brookPts = new List<Vector3>();
		foreach (var b in w.Scenery.Brooks)
			foreach (var p in b) brookPts.Add(new Vector3((float)p.X, (float)p.Y, (float)p.Z));
		bool Brook(float x, float z) => brookPts.Any(p => (p.X - x) * (p.X - x) + (p.Z - z) * (p.Z - z) < 2.25f);
		var nodes = level.Nodes.Select(n => new Vector3(n.Pos.X / 1024f, n.Pos.Y / 1024f, n.Pos.Z / 1024f)).ToList();
		// Every way the Driftlings go, on a coarse grid; the ground paths as lines.
		const float WayCell = 2;
		var wayGrid = new Dictionary<long, List<Vector3>>();
		foreach (var e in level.Edges)
		{
			var line = new List<Vector3>();
			for (var qi = 0; qi < e.Pts.Length; qi++)
			{
				// (Every fourth point and the last, as landmarksOf() takes them.)
				if (qi % 4 != 0 && qi != e.Pts.Length - 1) continue;
				var q = e.Pts[qi];
				var p = new Vector3(q.X / 1024f, q.Y / 1024f, q.Z / 1024f);
				var k = (long)MathF.Floor(p.X / WayCell) * 4096 + (long)MathF.Floor(p.Z / WayCell);
				if (!wayGrid.TryGetValue(k, out var bucket)) wayGrid[k] = bucket = [];
				bucket.Add(p);
				line.Add(p);
			}
		}
		bool NearWay(float x, float z, float r)
		{
			long gx = (long)MathF.Floor(x / WayCell), gz = (long)MathF.Floor(z / WayCell);
			for (var i = -1; i <= 1; i++)
				for (var j = -1; j <= 1; j++)
					if (wayGrid.TryGetValue((gx + i) * 4096 + gz + j, out var b))
						foreach (var p in b) if ((p.X - x) * (p.X - x) + (p.Z - z) * (p.Z - z) < r * r) return true;
			return false;
		}
		bool NearNode(float x, float z, float r) => nodes.Any(n => MathF.Sqrt((n.X - x) * (n.X - x) + (n.Z - z) * (n.Z - z)) < r);
		bool Flat(float x, float z, float r, float tol)
		{
			var y = H(x, z);
			foreach (var (dx, dz) in new[] { (r, 0f), (-r, 0f), (0f, r), (0f, -r), (r * 0.7f, r * 0.7f), (-r * 0.7f, -r * 0.7f), (r * 0.7f, -r * 0.7f), (-r * 0.7f, r * 0.7f) })
				if (!OnLand(x + dx, z + dz) || MathF.Abs(H(x + dx, z + dz) - y) >= tol) return false;
			return true;
		}
		(float, float) TowardPath(float x, float z)
		{
			const float e = 0.6f;
			float gx = Pd(x + e, z) - Pd(x - e, z), gz = Pd(x, z + e) - Pd(x, z - e);
			var l = MathF.Sqrt(gx * gx + gz * gz);
			return l < 1e-4f ? (0, 1) : (-gx / l, -gz / l);
		}
		const float TakeCell = 3;
		var taken = new Dictionary<long, List<(float x, float z, float r)>>();
		void Take(float x, float z, float r)
		{
			var k = (long)MathF.Floor(x / TakeCell) * 4096 + (long)MathF.Floor(z / TakeCell);
			if (!taken.TryGetValue(k, out var b)) taken[k] = b = [];
			b.Add((x, z, r));
		}
		bool Free(float x, float z, float r)
		{
			long gx = (long)MathF.Floor(x / TakeCell), gz = (long)MathF.Floor(z / TakeCell);
			for (var i = -2; i <= 2; i++)
				for (var j = -2; j <= 2; j++)
					if (taken.TryGetValue((gx + i) * 4096 + gz + j, out var b))
						foreach (var f in b) if (MathF.Sqrt((f.x - x) * (f.x - x) + (f.z - z) * (f.z - z)) < f.r + r) return false;
			return true;
		}
		foreach (var s in standing) Take(s.x, s.z, s.r);
		foreach (var t in w.Scenery.Trees) Take((float)t.X, (float)t.Z, 0.9f);
		foreach (var hm in homes) Take(hm.X, hm.Z, 3.4f);
		foreach (var e in entrances) Take(e.X, e.Z, 2.6f);

		Node3D? Put(string part, float x, float z, float yaw, float s, float sink = 0.04f)
		{
			if (Kits.Part("clutter", part) is not { } p) return null;
			p.Position = new Vector3(x, H(x, z) - sink, z);
			p.Rotation = new Vector3(0, yaw, 0);
			p.Scale = Vector3.One * s;
			AddChild(p);
			Things++;
			return p;
		}
		bool RoomFor(float x, float z, float r, float? y0, float margin = 0.75f) =>
			OnLand(x, z) && !Brook(x, z) && Pd(x, z) > r + margin && !NearWay(x, z, r + 0.5f) && Free(x, z, r) && (y0 == null || MathF.Abs(H(x, z) - y0.Value) < 0.6f) && Flat(x, z, MathF.Max(0.3f, r * 0.8f), 0.4f);
		(float x, float z)? Cluster(Item[] recipe, float ax, float az, float minD, float maxD, float pathMin = 2, float pathMax = 6.5f)
		{
			for (var tries = 0; tries < 140; tries++)
			{
				float a = Rnd() * MathF.PI * 2, d = Lerp(minD, maxD, Rnd());
				float x = ax + MathF.Cos(a) * d, z = az + MathF.Sin(a) * d;
				var p0 = Pd(x, z);
				if (p0 < pathMin || p0 > pathMax || !OnLand(x, z) || NearNode(x, z, 2.6f)) continue;
				var (tx, tz) = TowardPath(x, z);
				var yaw = MathF.Atan2(tx, tz) + (Rnd() - 0.5f) * 0.3f;
				float c = MathF.Cos(yaw), s = MathF.Sin(yaw), y0 = H(x, z);
				var fits = new List<(Item it, float x, float z)>();
				foreach (var it in recipe)
				{
					float ix = x + it.X * c + it.Z * s, iz = z - it.X * s + it.Z * c;
					var r = Room.GetValueOrDefault(it.Part, 0.5f) * it.S;
					if (RoomFor(ix, iz, r, y0) && fits.All(f => MathF.Sqrt((f.x - ix) * (f.x - ix) + (f.z - iz) * (f.z - iz)) > r * 0.6f)) fits.Add((it, ix, iz));
				}
				if (fits.Count == 0 || fits[0].it != recipe[0] || fits.Count < (int)MathF.Ceiling(recipe.Length * 0.6f)) continue;
				foreach (var f in fits)
				{
					var sc = f.it.S * (0.94f + Rnd() * 0.12f);
					Put(f.it.Part, f.x, f.z, yaw + f.it.Rot + (Rnd() - 0.5f) * 0.25f, sc);
					Take(f.x, f.z, Room.GetValueOrDefault(f.it.Part, 0.5f) * sc);
				}
				return (x, z);
			}
			return null;
		}
		var area = MathF.PI * rx * rz;

		// ─── Homesteads ─────────────────────────────────────────────────────────────────────────
		foreach (var hm in homes.Take(2))
		{
			if (!meadow)
			{
				if (crystal) Cluster(Camp, hm.X, hm.Z, 4.2f, 8, 1.9f, 6);
				else if (cloud) Cluster(Dock, hm.X, hm.Z, 4.2f, 8, 1.9f, 6);
				continue;
			}
			Cluster(Yard, hm.X, hm.Z, 4.2f, 8, 1.9f, 6);
			for (var tries = 0; tries < 120; tries++)
			{
				float a = Rnd() * MathF.PI * 2, d = Lerp(3.8f, 9, Rnd());
				float x = hm.X + MathF.Cos(a) * d, z = hm.Z + MathF.Sin(a) * d;
				var p0 = Pd(x, z);
				if (p0 < 1.15f || p0 > 1.6f || NearNode(x, z, 3) || !RoomFor(x, z, 0.32f, null, 0.1f)) continue;
				var (tx, tz) = TowardPath(x, z);
				Put("mailbox", x, z, MathF.Atan2(tz, -tx), 1, 0.02f);
				Take(x, z, 0.45f);
				break;
			}
		}
		// By the level's cottages: pots, a planter and a barrel.
		if (meadow) foreach (var s in standing.Where(s => s.name == "cottage").Take(2)) Cluster(Porch, s.x, s.z, s.r + 0.9f, s.r + 2.6f, 1.6f, 6);
		var junctions = nodes.Where(n => !homes.Any(m => m.DistanceTo(n) < 1) && !entrances.Any(m => m.DistanceTo(n) < 1)).ToList();
		junctions.Sort((a, b) => MathF.Sqrt((a.X - cx) * (a.X - cx) + (a.Z - cz) * (a.Z - cz)).CompareTo(MathF.Sqrt((b.X - cx) * (b.X - cx) + (b.Z - cz) * (b.Z - cz))));
		var rests = 0;
		foreach (var j in junctions)
		{
			if (rests >= (area > 900 ? 2 : 1)) break;
			if (Cluster(meadow ? Rest : crystal ? Camp : Terrace, j.X, j.Z, 2.6f, 4.5f, 1.7f, 4) != null) rests++;
		}
		// Hay and a cart by the windmill.
		if (meadow) foreach (var s in standing.Where(s => s.name == "windmill_body").Take(1)) Cluster(Farm, s.x, s.z, s.r + 1.5f, s.r + 4.5f, 2, 8);
		// Out in the open meadow: a vegetable patch and its washing line, a well, more hay.
		if (meadow) foreach (var recipe in new[] { Garden, Well, Farm }.Take(Math.Max(1, Math.Min(3, (int)MathF.Round(area / 380)))))
			for (var tries = 0; tries < 6; tries++)
			{
				float x = cx + (Rnd() * 2 - 1) * rx * 0.8f, z = cz + (Rnd() * 2 - 1) * rz * 0.8f;
				if (Cluster(recipe, x, z, 0, 3, 3, 9) != null) break;
			}

		// ─── Greenery ───────────────────────────────────────────────────────────────────────────
		bool PlantAt(string part, float x, float z, float s, float? yaw = null, float sink = 0.07f, float? room = null, float sy = -1)
		{
			// (The yaw's draw comes first, as the web's default parameter does.)
			var y = yaw ?? Rnd() * MathF.PI * 2;
			if (!Kits.Load("clutter").ContainsKey(part)) return false;
			var hue = Math.Clamp(Slow(x, z, 0.09f, 3.7f) * 1.3f - 0.15f + (Rnd() - 0.5f) * 0.35f, 0, 1);
			var lit = 0.9f + Rnd() * 0.2f;
			var basis = Basis.FromEuler(new Vector3(0, y, 0)).Scaled(new Vector3(s, sy > 0 ? sy : s, s));
			if (!_plants.TryGetValue(part, out var list)) _plants[part] = list = [];
			list.Add((new Transform3D(basis, new Vector3(x, H(x, z) - sink, z)), new Color(hue, lit, 0, 0)));
			Take(x, z, room ?? Plants.GetValueOrDefault(part, new(0.8f, 1.1f, false, 0.5f)).Room * s);
			return true;
		}
		string KindAt(float x, float z)
		{
			var n = Slow(x, z, 0.21f, 11.3f);
			var k = (int)MathF.Floor(Math.Clamp((n - 0.2f) * 1.6f, 0, 0.999f) * plantList.Length);
			return Rnd() < 0.2f ? plantList[(int)MathF.Floor(Rnd() * plantList.Length)] : plantList[k];
		}
		float ScaleOf(string part, float x, float z)
		{
			var pl = Plants.GetValueOrDefault(part, new(0.8f, 1.1f, false, 0.5f));
			return Lerp(pl.S0, pl.S1, Rnd()) * Math.Clamp((Pd(x, z) - 0.8f) / 2.6f, 0.6f, 1);
		}
		List<T> Spread<T>(List<T> cands, Func<T, (float x, float z)> at, float gap, int max)
		{
			for (var i = cands.Count - 1; i > 0; i--)
			{
				var j = (int)MathF.Floor(Rnd() * (i + 1));
				(cands[i], cands[j]) = (cands[j], cands[i]);
			}
			var kept = new List<T>();
			foreach (var c in cands)
			{
				if (kept.Count >= max) break;
				var (x, z) = at(c);
				if (kept.All(k => { var (kx, kz) = at(k); return (kx - x) * (kx - x) + (kz - z) * (kz - z) > gap * gap; })) kept.Add(c);
			}
			return kept;
		}
		float RoomOf(string part) => Plants.GetValueOrDefault(part, new(0.8f, 1.1f, false, 0.5f)).Room;
		bool OkPlant(float x, float z, float r) => OnLand(x, z) && !Brook(x, z) && Pd(x, z) > r + 0.85f && !NearWay(x, z, r + 0.55f) && !NearNode(x, z, 2) && Free(x, z, r * 0.45f);

		const float Step = 0.55f;
		var rim = new List<(float x, float z, float e)>();
		var lips = new List<(float x, float z, float e, float nx, float nz)>();
		(float, float) Outward(float x, float z)
		{
			const float e = 0.8f;
			float gx = Edge(x + e, z) - Edge(x - e, z), gz = Edge(x, z + e) - Edge(x, z - e);
			var l = MathF.Sqrt(gx * gx + gz * gz);
			if (l == 0) l = 1;
			return (gx / l, gz / l);
		}
		for (var z = Step / 2; z < D; z += Step)
			for (var x = Step / 2; x < W; x += Step)
			{
				float jx = x + (Rnd() - 0.5f) * Step * 0.8f, jz = z + (Rnd() - 0.5f) * Step * 0.8f;
				var e = Edge(jx, jz);
				if (e > -0.05f || e < -3) continue;
				if (e < -0.55f && e > -1.9f) rim.Add((jx, jz, e));
				else if (e > -0.4f && e < -0.1f)
				{
					var (nx, nz) = Outward(jx, jz);
					lips.Add((jx, jz, e, nx, nz));
				}
			}
		float Thick(float x, float z) => Slow(x, z, 0.11f, 5.1f);
		var ivyKept = Spread(lips.Where(c => Thick(c.x + 40, c.z) > 0.3f).ToList(), c => (c.x, c.z), 1.7f, (int)Grotto.JsRound(80 * green.Ivy));
		foreach (var c in ivyKept)
		{
			if (Brook(c.x, c.z) || NearWay(c.x, c.z, 1.6f) || Pd(c.x, c.z) < 1.1f || !Free(c.x, c.z, 0.5f)) continue;
			var s = Lerp(0.85f, 1.1f, Rnd());
			var part = Rnd() < 0.7f ? "ivy_hang" : "ivy_short";
			var yaw = MathF.Atan2(c.nx, c.nz) + (Rnd() - 0.5f) * 0.2f;
			PlantStretched(part, c.x, c.z, s, yaw, 0.16f, 0.35f, () => s * Lerp(0.8f, 1.25f, Rnd()));
		}
		bool OkRim(float x, float z, float r) => Edge(x, z) < -0.45f && !Brook(x, z) && Pd(x, z) > r + 0.85f && !NearWay(x, z, r + 0.55f) && !NearNode(x, z, 2) && Free(x, z, r * 0.45f);
		var rimKept = Spread(rim.Where(c => Thick(c.x, c.z) > 0.28f).ToList(), c => (c.x, c.z), 1.5f, (int)Grotto.JsRound(200 * green.Rim));
		var shrubs = plantList.Where(p => p.StartsWith("bush")).ToArray();
		foreach (var c in rimKept)
		{
			var part = KindAt(c.x, c.z);
			if (!part.StartsWith("bush") && shrubs.Length > 0 && Rnd() < 0.75f) part = shrubs[(int)MathF.Floor(Slow(c.x, c.z, 0.3f, 2.2f) * shrubs.Length * 0.999f)];
			var s = ScaleOf(part, c.x, c.z) * (part.StartsWith("bush") ? 1.2f : 1);
			if (!OkRim(c.x, c.z, RoomOf(part) * s)) continue;
			PlantAt(part, c.x, c.z, s, null, 0.1f);
			for (int k = 0, n = Rnd() < 0.6f ? 2 : 1; k < n; k++)
			{
				float a = Rnd() * MathF.PI * 2, d = Lerp(0.75f, 1.15f, Rnd()) * s;
				float x = c.x + MathF.Cos(a) * d, z = c.z + MathF.Sin(a) * d;
				var sat = Rnd() < 0.35f ? "lupins" : Rnd() < 0.5f ? "fern" : plantList[(int)MathF.Floor(Rnd() * plantList.Length)];
				var ss = ScaleOf(sat, x, z) * 0.75f;
				if (OkRim(x, z, RoomOf(sat) * ss * 0.8f)) PlantAt(sat, x, z, ss, null, 0.08f);
			}
		}
		// The cliffs between tiers: plants on the upper lip, ivy down the face.
		var cliffs = new List<(float x, float z, float nx, float nz, float drop)>();
		for (var z = 1f; z < D; z += 0.9f)
			for (var x = 1f; x < W; x += 0.9f)
			{
				if (!OnLand(x, z)) continue;
				var y = H(x, z);
				(float nx, float nz, float drop, float face)? best = null;
				for (var kk = 0; kk < 8; kk++)
				{
					float dx = MathF.Cos(kk * MathF.PI / 4), dz = MathF.Sin(kk * MathF.PI / 4);
					for (var t = 0.25f; t <= 1.5f; t += 0.25f)
					{
						float qx = x + dx * t, qz = z + dz * t;
						if (!OnLand(qx, qz)) break;
						var drop = y - H(qx, qz);
						if (drop > 0.9f)
						{
							if (best == null || drop > best.Value.drop) best = (dx, dz, y - H(x + dx * (t + 1.2f), z + dz * (t + 1.2f)), t);
							break;
						}
					}
				}
				if (best is { } b && b.face <= 0.75f && b.drop > 0.9f && b.drop < 6) cliffs.Add((x, z, b.nx, b.nz, b.drop));
			}
		var cliffKept = Spread(cliffs, c => (c.x, c.z), 1.7f, (int)Grotto.JsRound(60 * green.Ivy));
		foreach (var c in cliffKept)
		{
			if (Brook(c.x, c.z) || NearWay(c.x, c.z, 1.5f) || Pd(c.x, c.z) < 1.2f || NearNode(c.x, c.z, 2.2f) || !Free(c.x, c.z, 0.45f)) continue;
			if (Thick(c.x - 30, c.z) > 0.5f || Rnd() < 0.3f)
			{
				var shortIvy = c.drop < 1.9f;
				var s = Lerp(0.85f, 1.05f, Rnd());
				var sy = MathF.Min(1.3f, c.drop * 0.85f / (shortIvy ? 1.3f : 2.4f));
				PlantAt(shortIvy ? "ivy_short" : "ivy_hang", c.x + c.nx * 0.35f, c.z + c.nz * 0.35f, s, MathF.Atan2(c.nx, c.nz) + (Rnd() - 0.5f) * 0.2f, 0.12f, 0.35f, sy);
			}
			else if (Rnd() < 0.6f)
			{
				var part = Rnd() < 0.5f ? "fern" : plantList[0];
				float bx = c.x - c.nx * 0.5f, bz = c.z - c.nz * 0.5f;
				var s = ScaleOf(part, bx, bz) * 0.8f;
				if (OkPlant(bx, bz, RoomOf(part) * s)) PlantAt(part, bx, bz, s);
			}
		}
		// At the trees' feet.
		foreach (var t in w.Scenery.Trees)
		{
			float x = (float)t.X, z = (float)t.Z;
			var n = (int)Grotto.JsRound((2 + Rnd() * 3) * green.Trees);
			for (int k = 0, tries = 0; k < n && tries < 16; tries++)
			{
				float a = Rnd() * MathF.PI * 2, d = Lerp(1.0f, 2.2f, Rnd());
				float px = x + MathF.Cos(a) * d, pz = z + MathF.Sin(a) * d;
				var part = Rnd() < 0.4f ? "fern" : KindAt(px, pz);
				var s = ScaleOf(part, px, pz) * 0.9f;
				if (!OkPlant(px, pz, RoomOf(part) * s)) continue;
				PlantAt(part, px, pz, s);
				k++;
			}
		}
		// Along the paths: now and then a fern, lupins or a small bush at the edge.
		foreach (var line in w.Trails)
			for (var i = 3; i + 3 < line.Count; i += 3)
			{
				if (Rnd() > 0.5f * green.Paths) continue;
				Vector3 p = line[i], q = line[i + 3];
				float tx = q.X - p.X, tz = q.Z - p.Z, l = MathF.Sqrt(tx * tx + tz * tz);
				if (l == 0) l = 1;
				float side = Rnd() < 0.5f ? -1 : 1, off = Lerp(1.45f, 2.1f, Rnd());
				float x = p.X - tz / l * off * side, z = p.Z + tx / l * off * side;
				var part = Rnd() < 0.45f ? "lupins" : Rnd() < 0.5f ? "fern" : KindAt(x, z);
				var s = Lerp(0.6f, 0.85f, Rnd());
				if (!OkPlant(x, z, RoomOf(part) * s * 0.8f)) continue;
				PlantAt(part, x, z, s);
			}

		// The plants: one MultiMesh per part and mesh, with their colour drift (greenery shader).
		var greenery = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/kit/greenery.gdshader") };
		// (Some of the kit's greens turned the world's own colour.)
		greenery.SetShaderParameter("tint", new Color(green.Tint));
		greenery.SetShaderParameter("recolour", green.Recolour);
		var count = 0;
		foreach (var (part, list) in _plants)
		{
			if (!parts.TryGetValue(part, out var proto)) continue;
			var shadow = Plants.GetValueOrDefault(part, new(0.8f, 1.1f, false, 0.5f)).Shadow;
			foreach (var (mesh, local, _) in Kits.MeshesOf(proto))
			{
				var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = mesh };
				Kits.Fill(mm, list.Count, i => list[i].t * local, i => list[i].c);
				AddChild(new MultiMeshInstance3D { Multimesh = mm, MaterialOverride = greenery, CastShadow = shadow ? GeometryInstance3D.ShadowCastingSetting.On : GeometryInstance3D.ShadowCastingSetting.Off });
			}
			count += list.Count;
		}
		GD.Print($"[homestead] {Things} things, {count} plants");

		// Stretched ivy: planted as any plant, then its height drawn out.
		void PlantStretched(string part, float x, float z, float s, float yaw, float sink, float room, Func<float> sy)
		{
			if (PlantAt(part, x, z, s, yaw, sink, room))
			{
				var list = _plants[part];
				var (t, c) = list[^1];
				var stretch = sy() / s;
				list[^1] = (new Transform3D(t.Basis.Scaled(new Vector3(1, stretch, 1)), t.Origin), c);
			}
		}
	}
}
