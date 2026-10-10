using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World;

/**
 * The Crystal Caverns, lived in (apps/game/src/v2/world/crystalDecor.ts): gem clusters in clumps of
 * the logo's colours, glowing plants along the way, a miners' camp by the Driftlings' home (a tent,
 * a campfire with a kettle, tools, a cart on a rail spur), a dwarf's door near where they set out,
 * a gem arch over a path, lantern lines across the paths near home, a fall of light, a crystal
 * pool, geodes, ore, bats asleep under a ledge and bats on the wing, glow-worm threads hanging off
 * the rims, glowing flowers along them, crystals growing out of the cliffs, and cut gems floating
 * in the air.
 *
 * Everything keeps off the paths (and every other way the Driftlings go), the junctions and the
 * cliffs' lips, and is seeded by the island, as the web's placer is, draw for draw: the same things
 * stand in the same spots. What never moves is one MultiMesh per part, in the kits' live cavern
 * materials (KitLife); bats and floating gems move in their shader (cavern_moved.gdshader). A
 * handful of small lights: the campfire (it flickers), a lantern line, the fall of light, the
 * dwarf's window, and a crystal glow or two.
 */
public partial class Caverns : Node3D
{
	/** What the caverns put down (the homesteads keep clear of it). */
	public readonly List<(string name, float x, float z, float r)> Own = [];

	/** Lights for the whole cave decor. */
	const int MaxLights = 8;
	const double BaseY = 14;

	/** Gem parts by colour family, for clumps that hold together. */
	static readonly (string[] big, string[] small, string light)[] Clumps =
	[
		(["amethyst_cluster", "crystal:crystal_cluster_c"], ["citrine_cluster", "amethyst_cluster", "crystal:crystal_cluster_c"], "#a35cff"),
		(["aquamarine_cluster", "crystal:crystal_cluster_b"], ["aquamarine_cluster", "amethyst_cluster", "citrine_cluster"], "#3ee0ff"),
		(["rose_quartz_cluster", "crystal:crystal_cluster_a"], ["rose_quartz_cluster", "aquamarine_cluster", "citrine_cluster"], "#ff5cb8"),
		(["citrine_cluster", "amethyst_cluster"], ["citrine_cluster", "rose_quartz_cluster"], "#ffbe3a"),
	];
	static readonly string[] PlantNames = ["cave_mushrooms", "glow_ferns", "crystal:glow_mushrooms", "crystal_flowers", "crystal:glow_moss", "glow_ferns", "cave_mushrooms"];
	/** Small things: no shadows (they'd cost more than they show). */
	static readonly HashSet<string> Small = ["gem_pebbles", "crystal_flowers", "glow_threads", "glow_ferns", "cave_mushrooms", "crystal:glow_moss", "crystal:glow_mushrooms", "citrine_cluster"];

	/** The campfire's light (it flickers) and embers. */
	OmniLight3D? _fireLight;
	GlowParticles? _embers;
	Vector3 _fire;
	readonly float[] _emberSeeds = new float[26];
	float _t;

	public static Caverns? Build(Node parent, LevelWorld w, Landmarks marks, IReadOnlyList<(string name, float x, float z, float r)> standing)
	{
		if (Kits.Load("caverns").Count == 0) return null;
		var c = new Caverns { Name = "Caverns" };
		parent.AddChild(c);
		c.Make(w, marks, standing);
		return c;
	}

	/** Room on the island: what's level, what's clear of the paths and of everything placed. */
	sealed class Ground
	{
		const double WayCell = 2;
		readonly LevelWorld _w;
		public readonly List<(double x, double z, double r)> Taken = [];
		public readonly List<Vector3> Nodes;
		readonly Dictionary<long, List<Vector3>> _ways = [];
		readonly Caverns _owner;

		public Ground(LevelWorld w, Landmarks marks, Caverns owner)
		{
			_w = w;
			_owner = owner;
			Nodes = marks.Nodes;
			foreach (var t in w.Scenery.Trees) Taken.Add((t.X, t.Z, 1.7));
			foreach (var p in marks.Ways)
			{
				var k = (long)Math.Floor(p.X / WayCell) * 4096 + (long)Math.Floor(p.Z / WayCell);
				if (!_ways.TryGetValue(k, out var b)) _ways[k] = b = [];
				b.Add(p);
			}
		}

		/** Height, or just under the island's base off it (the web's def.heightAt). */
		public double H(double x, double z)
		{
			var h = _w.Gen.Terrain.HeightAt(x, z);
			return double.IsNaN(h) ? BaseY - 3 : h;
		}

		/** Distance to any way the Driftlings go: the walks, cart tracks, gates and doors, bridges, climbs, drops and lifts. */
		public double Path(double x, double z)
		{
			double d = _w.TrailDist((float)x, (float)z);
			var cell = (double)_w.Size.X / _w.Nx;
			long ix = (long)Math.Floor(x / cell), iz = (long)Math.Floor(z / cell);
			if (ix >= 0 && iz >= 0 && ix < _w.Nx && iz < _w.Nz) d = Math.Min(d, _w.PathD[iz * _w.Nx + ix]);
			long gx = (long)Math.Floor(x / WayCell), gz = (long)Math.Floor(z / WayCell);
			for (var i = -2; i <= 2; i++)
				for (var j = -2; j <= 2; j++)
					if (_ways.TryGetValue((gx + i) * 4096 + gz + j, out var b))
						foreach (var p in b) d = Math.Min(d, Math.Sqrt((p.X - x) * (p.X - x) + (p.Z - z) * (p.Z - z)));
			return d;
		}

		public bool Land(double x, double z) => !double.IsNaN(_w.Gen.Terrain.HeightAt(x, z)) && _w.Gen.Terrain.EdgeAt(x, z) < -1.2;

		public bool Flat(double x, double z, double r, double tol)
		{
			var h = H(x, z);
			foreach (var (dx, dz) in new[] { (r, 0.0), (-r, 0.0), (0.0, r), (0.0, -r), (r * 0.7, r * 0.7), (-r * 0.7, -r * 0.7), (r * 0.7, -r * 0.7), (-r * 0.7, r * 0.7) })
				if (!Land(x + dx, z + dz) || !(Math.Abs(H(x + dx, z + dz) - h) < tol)) return false;
			return true;
		}

		public bool NearNode(double x, double z, double r) => Nodes.Exists(n => Math.Sqrt((n.X - x) * (n.X - x) + (n.Z - z) * (n.Z - z)) < r);

		public bool Free(double x, double z, double r)
		{
			foreach (var t in Taken) if (!(Math.Sqrt((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z)) > t.r + r)) return false;
			return true;
		}

		public void Take(double x, double z, double r, string name = "caverns")
		{
			Taken.Add((x, z, r));
			_owner.Own.Add((name, (float)x, (float)z, (float)r));
		}

		/** Room for a prop of radius r: on land, level, `clear` beyond its edge from any path, off the junctions. */
		public bool Fits(double x, double z, double r, double clear = 0.7, double tol = 0.6) =>
			Land(x, z) && Path(x, z) > r + clear && !NearNode(x, z, r + 2) && Free(x, z, r) && Flat(x, z, Math.Max(0.5, r * 0.8), tol);

		/** Which way the nearest path lies from here (a unit vector in x, z). */
		public (double, double) TowardPath(double x, double z)
		{
			const double e = 0.6;
			double gx = Path(x + e, z) - Path(x - e, z), gz = Path(x, z + e) - Path(x, z - e);
			var l = Math.Sqrt(gx * gx + gz * gz);
			if (l == 0) l = 1;
			return (-gx / l, -gz / l);
		}
	}

	static double Hypot(double x, double z) => Math.Sqrt(x * x + z * z);

	void Make(LevelWorld w, Landmarks marks, IReadOnlyList<(string name, float x, float z, float r)> standing)
	{
		var cav = Kits.Load("caverns");
		var cry = Kits.Load("crystal");
		var isl = w.Scenery.Island;
		double cx = isl.Cx, cz = isl.Cz, rx = isl.Rx, rz = isl.Rz;
		long seed = (long)Grotto.JsRound(cx * 53 + cz * 29) + 5;
		double Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647.0;
		T Pick<T>(T[] a) => a[(int)Math.Floor(Rnd() * a.Length)];
		var ground = new Ground(w, marks, this);
		double H(double x, double z) => ground.H(x, z);
		foreach (var f in standing) ground.Taken.Add((f.x, f.z, f.r));
		var homes = marks.Homes;
		Vector3? start = marks.Entrances.Count > 0 ? marks.Entrances[0] : null;
		foreach (var h in homes) ground.Taken.Add((h.X, h.Z, 3.4));
		if (start is { } s0) ground.Taken.Add((s0.X, s0.Z, 2.6));
		var lights = new List<(Vector3 at, string color, float k, float reach)>();
		/** Where the set pieces went (printed, for looking at them). */
		var spots = new Dictionary<string, (double x, double z)>();
		void Mark(string what, double x, double z) => spots.TryAdd(what, (x, z));
		var area = Math.PI * rx * rz;

		// What stands, by part ("name" from the caverns kit, "crystal:name" from the crystal one).
		var still = new Dictionary<string, List<Transform3D>>();
		bool Has(string name)
		{
			var i = name.IndexOf(':');
			return i < 0 ? cav.ContainsKey(name) : name[..i] == "crystal" && cry.ContainsKey(name[(i + 1)..]);
		}
		void Stand(string name, Transform3D t)
		{
			if (!still.TryGetValue(name, out var l)) still[name] = l = [];
			l.Add(t);
		}
		void Put(string name, double x, double z, double yaw, double scale = 1, double sink = 0.06, double? y = null)
		{
			if (!Has(name)) return;
			Stand(name, new Transform3D(new Basis(Vector3.Up, (float)yaw).Scaled(Vector3.One * (float)scale), new Vector3((float)x, (float)((y ?? H(x, z)) - sink), (float)z)));
		}
		/** Try spots from `gen` until one fits (or give up). */
		(double x, double z)? Find(int tries, Func<(double, double)> gen, Func<double, double, bool> ok)
		{
			for (var k = 0; k < tries; k++)
			{
				var (x, z) = gen();
				if (ok(x, z)) return (x, z);
			}
			return null;
		}
		(double, double) Anywhere()
		{
			var x = cx + (Rnd() * 2 - 1) * rx * 1.15;
			var z = cz + (Rnd() * 2 - 1) * rz * 1.15;
			return (x, z);
		}
		Func<(double, double)> Around(double ax, double az, double r0, double r1) => () =>
		{
			double a = Rnd() * Math.PI * 2, d = r0 + Rnd() * (r1 - r0);
			return (ax + Math.Cos(a) * d, az + Math.Sin(a) * d);
		};
		static double Face(double x, double z, double tx, double tz) => Math.Atan2(tx - x, tz - z);

		// Path samples with their direction (for things that stand across a path).
		var samples = new List<(Vector3 p, Vector3 t)>();
		foreach (var line in w.Trails)
			for (var i = 2; i + 2 < line.Count; i += 2)
			{
				var t = line[i + 2] - line[i - 2];
				t.Y = 0;
				if (t.LengthSquared() < 1e-4f) continue;
				samples.Add((line[i], t.Normalized()));
			}
		/** Something standing across a path (its two feet `half` either side): the arch, the lantern lines. */
		((double x, double z) a, (double x, double z) b, double y, double yaw)? Across((Vector3 p, Vector3 t) s, double half, double footR)
		{
			var (p, t) = s;
			double nx = -t.Z, nz = t.X;
			var a = (x: p.X + nx * half, z: p.Z + nz * half);
			var b = (x: p.X - nx * half, z: p.Z - nz * half);
			foreach (var (x, z) in new[] { a, b })
				if (!(ground.Land(x, z) && ground.Path(x, z) > half - 0.35 && ground.Free(x, z, footR))) return null;
			// The path runs straight through (no bend into a foot), level from foot to foot.
			if (ground.Path(p.X + t.X * 2, p.Z + t.Z * 2) > 0.6 || ground.Path(p.X - t.X * 2, p.Z - t.Z * 2) > 0.6) return null;
			double ha = H(a.x, a.z), hb = H(b.x, b.z), hp = H(p.X, p.Z);
			if (Math.Abs(ha - hb) > 0.5 || Math.Abs(hp - (ha + hb) / 2) > 0.6) return null;
			if (ground.NearNode(p.X, p.Z, 4)) return null;
			return (a, b, Math.Min(ha, hb), Math.Atan2(t.X, t.Z));
		}

		// ─── The miners' camp, by home ────────────────────────────────────────────────────────────
		var anchor = homes.Count > 0 ? homes[0] : new Vector3((float)cx, (float)H(cx, cz), (float)cz);
		Vector3? fire = null;
		// Round the fire: the tent (its door to the fire), the tools, a lantern; each has a few places
		// it may go (forward f toward the path, r to the right), the first that fits wins. (The
		// homesteads bring the camp's crates, barrels and woodpile by home.)
		(string name, double R, (double f, double r)[] at)[] ring =
		[
			("miner_tent", 1.45, [(-3, -0.4), (-2.6, 2.4), (-2.6, -2.4), (-1, 3.2), (-1, -3.2)]),
			("pickaxe_rack", 0.85, [(0.4, 2.8), (0.4, -2.8), (-3.2, 1.6), (-3.2, -1.6)]),
			("crystal_lantern", 0.45, [(1.2, -2.0), (1.2, 2.0), (-1.6, 1.4), (-1.6, -1.4)]),
			("gem_pebbles", 0.45, [(1.3, 1.1), (1.3, -1.1), (-1.2, 0.2)]),
		];
		List<(string name, double x, double z, double R)> CampLayout(double x0, double z0, double fx, double fz)
		{
			var outs = new List<(string name, double x, double z, double R)>();
			foreach (var it in ring)
				foreach (var (f, r) in it.at)
				{
					double x = x0 + fx * f - fz * r, z = z0 + fz * f + fx * r;
					if (!ground.Fits(x, z, it.R, 0.5, 0.6) || outs.Exists(o => Hypot(o.x - x, o.z - z) < o.R + it.R) || Hypot(x - x0, z - z0) < it.R + 1.1) continue;
					outs.Add((it.name, x, z, it.R));
					break;
				}
			return outs;
		}
		(double x0, double z0, double fx, double fz, List<(string name, double x, double z, double R)> items)? camp = null;
		for (var tries = 0; tries < 700 && (camp == null || camp.Value.items.Count < ring.Length); tries++)
		{
			var (x0, z0) = tries < 450 ? Around(anchor.X, anchor.Z, 4.5, 14)() : Anywhere();
			var pd = ground.Path(x0, z0);
			if (pd < 2.4 || pd > 9 || !ground.Fits(x0, z0, 1.1, 0.8, 0.5)) continue;
			var (tx, tz) = ground.TowardPath(x0, z0);
			foreach (var turn in new[] { 0, 0.6, -0.6, 1.3, -1.3 })
			{
				double fx = tx * Math.Cos(turn) - tz * Math.Sin(turn), fz = tx * Math.Sin(turn) + tz * Math.Cos(turn);
				var items = CampLayout(x0, z0, fx, fz);
				if (!items.Exists(i => i.name == "miner_tent")) continue;
				if (camp == null || items.Count > camp.Value.items.Count) camp = (x0, z0, fx, fz, items);
			}
		}
		if (camp is { } cp)
		{
			var (x0, z0, fx, fz, _) = cp;
			Put("campfire_kettle", x0, z0, Rnd() * Math.PI * 2, 1, 0.04);
			ground.Take(x0, z0, 1.3);
			fire = new Vector3((float)x0, (float)H(x0, z0), (float)z0);
			Mark("camp", x0, z0);
			lights.Add((fire.Value + new Vector3(0, 0.7f, 0), "#ffa04a", 5, 7.5f));
			foreach (var it in cp.items)
			{
				Put(it.name, it.x, it.z, Face(it.x, it.z, x0, z0));
				ground.Take(it.x, it.z, it.R);
			}
			// A cart on a short spur of rail beside the camp, if there's room.
			foreach (var (f, r) in new[] { (-0.6, 4.4), (-0.6, -4.4), (0.8, 4.6), (0.8, -4.6), (-4.6, 2.2), (-4.6, -2.2) })
			{
				double sx = x0 + fx * f - fz * r, sz = z0 + fz * f + fx * r;
				double ux = -fx, uz = -fz; // the spur runs away from the path
				var pts = Enumerable.Range(0, 4).Select(k => (x: sx + ux * k, z: sz + uz * k)).ToArray();
				if (!pts.All(p => ground.Fits(p.x, p.z, 0.75, 0.5, 0.45))) continue;
				var yaw = Math.Atan2(-uz, ux); // the kit's rails run along X
				var y = pts.Min(p => H(p.x, p.z));
				Put("crystal:rail", sx + ux * 1, sz + uz * 1, yaw, 1, 0.02, y);
				Put("rail_buffer", sx + ux * 2.5, sz + uz * 2.5, yaw, 1, 0.02, y);
				Put("crystal:mine_cart", sx + ux * 1.15, sz + uz * 1.15, yaw, 1, -0.13, y);
				foreach (var (x, z) in pts) ground.Take(x, z, 0.75);
				break;
			}
		}

		// ─── A dwarf's door near where the Driftlings set out ─────────────────────────────────────
		var doorAnchor = start ?? new Vector3((float)cx, 0, (float)cz);
		var doorAt = Find(900, Around(doorAnchor.X, doorAnchor.Z, 4, 15), (x, z) => ground.Path(x, z) < 6.5 && ground.Fits(x, z, 1.8, 1.0, 0.7))
			?? Find(600, Anywhere, (x, z) => ground.Path(x, z) < 7 && ground.Fits(x, z, 1.8, 1.0, 0.7));
		if (doorAt is var (dx0, dz0))
		{
			var (tx, tz) = ground.TowardPath(dx0, dz0);
			var yaw = Math.Atan2(tx, tz) + (Rnd() - 0.5) * 0.4;
			Put("dwarf_door", dx0, dz0, yaw, 1.05, 0.1);
			Mark("door", dx0, dz0);
			ground.Take(dx0, dz0, 2.0);
			// The dwarf's yard: barrels on one side of the door, crates on the other.
			(string name, double R, (double f, double r)[] offsets)[] yard =
			[
				("barrels", 0.8, [(0.5, 2.7), (-1.0, 2.6), (0.9, 3.5), (-1.0, -2.6)]),
				("crate_stack", 0.85, [(0.2, -2.8), (-1.0, -2.7), (0.8, -3.6), (-1.0, 2.7)]),
			];
			foreach (var (name, R, offsets) in yard)
				foreach (var (f, r) in offsets)
				{
					double bx = dx0 + tx * f - tz * r, bz = dz0 + tz * f + tx * r;
					if (!ground.Fits(bx, bz, R, 0.4, 0.6)) continue;
					Put(name, bx, bz, yaw + (Rnd() - 0.5) * 0.6);
					ground.Take(bx, bz, R);
					break;
				}
			lights.Add((new Vector3((float)(dx0 + tx * 1.4), (float)(H(dx0, dz0) + 1.1), (float)(dz0 + tz * 1.4)), "#ffb04a", 3, 5.5f));
		}

		// ─── Across the paths: a gem arch, lantern lines near home ───────────────────────────────
		var byHome = samples.OrderBy(s => s.p.DistanceTo(anchor)).ToList();
		var arches = 0;
		var archWant = area > 1400 ? 2 : 1;
		var shuffled = new List<(Vector3 p, Vector3 t)>(samples);
		JsSort.Shuffle(shuffled, Rnd);
		foreach (var s in shuffled)
		{
			if (arches >= archWant) break;
			if (s.p.DistanceTo(anchor) < 6 || (start is { } st && s.p.DistanceTo(st) < 5)) continue;
			if (Across(s, 1.75, 0.65) is not { } fit) continue;
			Put("gem_arch", s.p.X, s.p.Z, fit.yaw, 1, 0.12, fit.y);
			foreach (var (x, z) in new[] { fit.a, fit.b }) ground.Take(x, z, 0.8);
			ground.Take(s.p.X, s.p.Z, 1.2);
			arches++;
			Mark("arch", s.p.X, s.p.Z);
		}
		var lines = new List<Vector3>();
		foreach (var s in byHome)
		{
			if (lines.Count >= 2) break;
			var d = s.p.DistanceTo(anchor);
			if (d < 3 || d > 24 || lines.Exists(l => l.DistanceTo(s.p) < 8)) continue;
			if (Across(s, 2.3, 0.45) is not { } fit) continue;
			Put("lantern_line", s.p.X, s.p.Z, fit.yaw, 1, 0.05, fit.y);
			foreach (var (x, z) in new[] { fit.a, fit.b }) ground.Take(x, z, 0.6);
			lines.Add(s.p);
			if (lines.Count == 1) lights.Add((new Vector3(s.p.X, (float)(fit.y + 1.4), s.p.Z), "#ffc070", 3.2f, 6.5f));
		}

		// ─── Set pieces: a fall of light, a crystal pool, geodes, ore, a bat roost, stalagmites ──
		(double x, double z, double tx, double tz)? Piece(string name, double R, (double lo, double hi) near, (double lo, double hi) scale, double clear = 0.9, double tol = 0.6, double sink = 0.08)
		{
			var spot = Find(700, Anywhere, (x, z) =>
			{
				var pd = ground.Path(x, z);
				return pd > near.lo && pd < near.hi && ground.Fits(x, z, R, clear, tol);
			});
			if (spot is not var (x, z)) return null;
			var (tx, tz) = ground.TowardPath(x, z);
			var yaw = Math.Atan2(tx, tz) + (Rnd() - 0.5) * 0.7;
			Put(name, x, z, yaw, scale.lo + Rnd() * (scale.hi - scale.lo), sink);
			ground.Take(x, z, R);
			Mark(name.Replace("crystal:", ""), x, z);
			return (x, z, tx, tz);
		}
		if (Piece("light_fall", 1.6, (2.6, 10), (1.05, 1.2), 1, 0.5, 0.1) is { } fall)
			lights.Add((new Vector3((float)(fall.x + fall.tx * 0.9), (float)(H(fall.x, fall.z) + 0.8), (float)(fall.z + fall.tz * 0.9)), "#5ae8ff", 4, 6.5f));
		Piece("crystal_pool", 1.4, (2.4, 9), (1, 1.15), 0.8, 0.35, 0.1);
		Piece("geode_open", 1.2, (2.0, 9), (0.95, 1.2));
		if (area > 900) Piece("crystal:geode", 1.0, (2.0, 9), (1, 1.2));
		Piece("bat_roost", 1.3, (2.6, 11), (1.1, 1.3));
		for (var k = 0; k < Math.Max(1, Grotto.JsRound(area / 700)); k++) Piece("ore_vein_rock", 1.0, (1.8, 10), (0.9, 1.25));
		for (var k = 0; k < Math.Max(2, Grotto.JsRound(area / 450)); k++)
			Piece(Pick(new[] { "mossy_stalagmite", "crystal:stalagmite_a", "mossy_stalagmite", "crystal:stalagmite_b" }), 0.9, (2.2, 12), (0.9, 1.3));
		if (area > 700) Piece("crystal_spire", 1.6, (3.5, 14), (0.95, 1.15), 1, 0.7);

		// ─── Gem clumps: a big cluster and a few small ones round it, all one colour family ─────
		var clumpSpots = new List<(double x, double z, string light)>();
		var clumps = Math.Max(4, Grotto.JsRound(area / 100 * 0.75));
		for (var k = 0; k < clumps; k++)
		{
			var fam = Clumps[k % Clumps.Length];
			// The first few are heroes: big, out in the open, each pooling its colour on the ground.
			var hero = k < 4;
			if (Find(300, Anywhere, (x, z) => ground.Path(x, z) > (hero ? 3.2 : 2.2) && ground.Fits(x, z, hero ? 1.1 : 0.9, 1.2, 0.7)) is not var (x, z)) continue;
			var big = Pick(fam.big);
			var yaw = Rnd() * Math.PI * 2;
			Put(big, x, z, yaw, hero ? 1.9 + Rnd() * 0.6 : 1.3 + Rnd() * 0.6, 0.08);
			ground.Take(x, z, 0.8);
			clumpSpots.Add((x, z, fam.light));
			var n = 2 + (int)Math.Floor(Rnd() * 3);
			for (int j = 0, tries = 0; j < n && tries < 40; tries++)
			{
				double a = Rnd() * Math.PI * 2, d = 1.0 + Rnd() * 1.1;
				double sx = x + Math.Cos(a) * d, sz = z + Math.Sin(a) * d;
				if (!ground.Fits(sx, sz, 0.45, 0.8, 0.6)) continue;
				var small = Pick(fam.small);
				var sy = Rnd() * Math.PI * 2;
				Put(small, sx, sz, sy, 0.55 + Rnd() * 0.45, 0.06);
				ground.Take(sx, sz, 0.45);
				j++;
			}
			if (Rnd() < 0.7)
			{
				var a = Rnd() * Math.PI * 2;
				double sx = x + Math.Cos(a) * 1.6, sz = z + Math.Sin(a) * 1.6;
				if (ground.Fits(sx, sz, 0.45, 0.5, 0.6))
				{
					var py = Rnd() * Math.PI * 2;
					Put("gem_pebbles", sx, sz, py, 0.9 + Rnd() * 0.4, 0.02);
					ground.Take(sx, sz, 0.4);
				}
			}
		}
		// Coloured light pooling round a few of the clumps.
		foreach (var c in clumpSpots.Take(4)) lights.Add((new Vector3((float)c.x, (float)(H(c.x, c.z) + 1.5), (float)c.z), c.light, 3.6f, 7.5f));

		// ─── Along the way: glowing plants and lanterns by the paths, singles in the open ───────
		var plants = Grotto.JsRound(area / 100 * 1.5);
		for (int k = 0, tries = 0; k < plants && tries < plants * 60; tries++)
		{
			var (x, z) = Anywhere();
			var pd = ground.Path(x, z);
			// Mostly close by the paths (where the Driftlings walk past them).
			if (pd > (k % 3 == 0 ? 9 : 3.2) || !ground.Fits(x, z, 0.4, 0.75, 0.5)) continue;
			var name = Pick(PlantNames);
			var yaw = Rnd() * Math.PI * 2;
			Put(name, x, z, yaw, 0.85 + Rnd() * 0.5, 0.04);
			ground.Take(x, z, 0.5);
			k++;
		}
		var singles = Grotto.JsRound(area / 100 * 0.6);
		for (int k = 0, tries = 0; k < singles && tries < singles * 60; tries++)
		{
			var (x, z) = Anywhere();
			if (!ground.Fits(x, z, 0.5, 1.0, 0.6)) continue;
			var name = Pick(new[] { "citrine_cluster", "rose_quartz_cluster", "aquamarine_cluster", "amethyst_cluster", "gem_pebbles", "crystal:crystal_cluster_c" });
			var yaw = Rnd() * Math.PI * 2;
			Put(name, x, z, yaw, 0.6 + Rnd() * 0.6, 0.05);
			ground.Take(x, z, 0.5);
			k++;
		}
		var lamps = 0;
		shuffled = new List<(Vector3 p, Vector3 t)>(samples);
		JsSort.Shuffle(shuffled, Rnd);
		foreach (var s in shuffled)
		{
			if (lamps >= Math.Max(2, Grotto.JsRound(area / 500))) break;
			var side = Rnd() < 0.5 ? 1 : -1;
			double x = s.p.X - s.t.Z * 1.6 * side, z = s.p.Z + s.t.X * 1.6 * side;
			if (ground.Path(x, z) < 1.2 || !ground.Fits(x, z, 0.35, 0.8, 0.5) || ground.NearNode(x, z, 3)) continue;
			// The lamp hangs toward the path.
			Put("crystal_lantern", x, z, Face(x, z, s.p.X, s.p.Z) - Math.PI / 2, 1, 0.04);
			ground.Take(x, z, 2.5);
			lamps++;
		}

		// ─── The rims: glowing flowers and gems along them, glow-worm threads hanging off ──────
		var rims = new List<(double x, double z, double dx, double dz)>();
		double sizeX = w.Size.X, sizeZ = w.Size.Z;
		var dirs = Enumerable.Range(0, 8).Select(k => (Math.Cos(k / 8.0 * Math.PI * 2), Math.Sin(k / 8.0 * Math.PI * 2))).ToArray();
		for (var z = 0.5; z < sizeZ; z += 1.1)
			for (var x = 0.5; x < sizeX; x += 1.1)
			{
				if (!ground.Land(x, z)) continue;
				var h = H(x, z);
				foreach (var (dx, dz) in dirs)
				{
					if (!(H(x + dx * 2.6, z + dz * 2.6) < h - 2.5)) continue;
					rims.Add((x, z, dx, dz));
					break;
				}
			}
		JsSort.Shuffle(rims, Rnd);
		var rimPlaced = new List<(double x, double z)>();
		string[] rimParts = ["crystal_flowers", "gem_pebbles", "crystal_flowers", "crystal:glow_moss", "citrine_cluster", "rose_quartz_cluster", "crystal_flowers"];
		var rimWant = Grotto.JsRound(area / 100 * 1.1);
		foreach (var r in rims)
		{
			if (rimPlaced.Count >= rimWant) break;
			if (rimPlaced.Exists(p => Hypot(p.x - r.x, p.z - r.z) < 2.6)) continue;
			if (ground.Path(r.x, r.z) < 1.4 || ground.NearNode(r.x, r.z, 2.6) || !ground.Free(r.x, r.z, 0.4) || !ground.Flat(r.x, r.z, 0.4, 0.4)) continue;
			var name = rimParts[rimPlaced.Count % rimParts.Length];
			var yaw = Rnd() * Math.PI * 2;
			Put(name, r.x, r.z, yaw, name.EndsWith("cluster") ? 0.55 + Rnd() * 0.3 : 0.9 + Rnd() * 0.4, 0.04);
			ground.Take(r.x, r.z, 0.4);
			rimPlaced.Add((r.x, r.z));
		}
		/** The lip out from a rim spot: walked out until the ground drops away. */
		(double x, double z) Lip((double x, double z, double dx, double dz) r, double h)
		{
			double ex = r.x, ez = r.z;
			for (var k = 0; k < 40; k++)
			{
				double nx = ex + r.dx * 0.1, nz = ez + r.dz * 0.1;
				if (H(nx, nz) < h - 1.2) break;
				ex = nx;
				ez = nz;
			}
			return (ex, ez);
		}
		// Glow-worm threads: hung just past the lip, where nothing walks below.
		var hung = new List<(double x, double z)>();
		var threadWant = Math.Min(12, Grotto.JsRound(area / 110));
		foreach (var r in rims)
		{
			if (hung.Count >= threadWant) break;
			var h = H(r.x, r.z);
			var (ex, ez) = Lip(r, h);
			double hx = ex + r.dx * 0.28, hz = ez + r.dz * 0.28;
			if (hung.Exists(p => Hypot(p.x - hx, p.z - hz) < 4.5)) continue;
			if (ground.Path(hx, hz) < 1.6 || ground.NearNode(hx, hz, 2.5)) continue;
			// Below: the void, or ground well below the threads (and no path down there).
			if (H(hx + r.dx * 0.3, hz + r.dz * 0.3) > h - 3) continue;
			Put("glow_threads", hx, hz, Math.Atan2(r.dx, r.dz), 0.85 + Rnd() * 0.4, -0.02, h);
			hung.Add((hx, hz));
		}

		// ─── Crystals growing out of the cliff faces (the concept's glowing veins in dark rock) ───
		if (w.Chunks.Count > 0)
		{
			var walls = new MeshRay(2);
			foreach (var ch in w.Chunks) walls.AddTriangles(ch.Positions, ch.Indices);
			var grown = new List<Vector3>();
			string[] cliff = ["amethyst_cluster", "aquamarine_cluster", "rose_quartz_cluster", "citrine_cluster", "crystal:crystal_cluster_c", "aquamarine_cluster", "amethyst_cluster"];
			var want = Math.Min(26, Grotto.JsRound(area / 55));
			foreach (var r in rims)
			{
				if (grown.Count >= want) break;
				var h = H(r.x, r.z);
				var (ex, ez) = Lip(r, h);
				var depth = 0.9 + Rnd() * 2.2;
				var from = new Vector3((float)(ex + r.dx * 3), (float)(h - depth), (float)(ez + r.dz * 3));
				if (walls.Cast(from, new Vector3((float)-r.dx, 0, (float)-r.dz), 5) is not { } hit) continue;
				var n = hit.normal;
				if (n.X * r.dx + n.Z * r.dz < 0.3 || Math.Abs(n.Y) > 0.75) continue;
				var p = hit.point;
				if (grown.Exists(g => g.DistanceTo(p) < 2.6)) continue;
				// Nothing walks into them: a path at the cliff's foot keeps its distance.
				double ox = p.X + n.X * 1.1, oz = p.Z + n.Z * 1.1;
				if (H(ox, oz) > p.Y - 2.2 && ground.Path(ox, oz) < 1.6) continue;
				if (ground.NearNode(p.X, p.Z, 2.2)) continue;
				var name = Pick(cliff);
				if (!Has(name)) continue;
				var dir = new Vector3(n.X, n.Y + 0.55f, n.Z).Normalized();
				var q = CavernMoves.FromUnitVectors(Vector3.Up, dir) * new Quaternion(Vector3.Up, (float)(Rnd() * Math.PI * 2));
				var sc = 0.75 + Rnd() * 0.6;
				Stand(name, new Transform3D(new Basis(q).Scaled(Vector3.One * (float)sc), p - n * 0.22f));
				grown.Add(p);
			}
		}

		// ─── What never moves: one MultiMesh per part (in the kits' live cavern materials) ───────
		var count = 0;
		foreach (var (name, at) in still)
		{
			var i = name.IndexOf(':');
			var (kit, part) = i < 0 ? ("caverns", name) : (name[..i], name[(i + 1)..]);
			if (Props.Assemble(kit, part) is not { } proto) continue;
			var small = Small.Contains(name);
			void Walk(Node n, Transform3D t)
			{
				var here = n is Node3D n3 && n != proto ? t * n3.Transform : t;
				if (n is MeshInstance3D mi && mi.Mesh != null)
				{
					var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = mi.Mesh };
					Kits.Fill(mm, at.Count, k => at[k] * here);
					var shadow = !small && mi.CastShadow != GeometryInstance3D.ShadowCastingSetting.Off;
					AddChild(new MultiMeshInstance3D { Name = part, Multimesh = mm, CastShadow = shadow ? GeometryInstance3D.ShadowCastingSetting.On : GeometryInstance3D.ShadowCastingSetting.Off });
				}
				foreach (var c in n.GetChildren()) Walk(c, here);
			}
			Walk(proto, Transform3D.Identity);
			proto.Free();
			count += at.Count;
		}

		// ─── Lights ─────────────────────────────────────────────────────────────────────────────
		foreach (var l in lights.Take(MaxLights))
		{
			var o = new OmniLight3D { LightColor = new Color(l.color), LightEnergy = l.k / MathF.PI, OmniRange = l.reach, OmniAttenuation = 1.6f, Position = l.at };
			AddChild(o);
			if (fire is { } fp && l.at.X == fp.X && l.at.Z == fp.Z) _fireLight = o;
		}

		// ─── Bats on the wing and gems in the air (moved in their shader) ────────────────────────
		var moves = new CavernMoves(new Vector2((float)cx, (float)cz));
		var batAt = new List<Transform3D>();
		var batCustom = new List<Color>();
		var batN = area > 900 ? 3 : 2;
		for (int k = 0, tries = 0; k < batN && tries < 200; tries++)
		{
			var (x, z) = Anywhere();
			if (!ground.Land(x, z)) continue;
			var y = H(x, z) + 5 + Rnd() * 4;
			double r = 2.5 + Rnd() * 4, sp = 0.55 + Rnd() * 0.4, ph = Rnd() * 6.28, dir = Rnd() < 0.5 ? 1 : -1;
			batAt.Add(new Transform3D(Basis.Identity, new Vector3((float)x, (float)y, (float)z)));
			batCustom.Add(new Color((float)r, (float)sp, (float)ph, (float)dir));
			k++;
		}
		var groundMid = (float)H(cx, cz);
		var reach = (float)Math.Max(rx, rz);
		if (cav.TryGetValue("bat", out var bat) && batAt.Count > 0)
			AddChild(moves.Copies(bat, batAt, batCustom, CavernMoves.Motion.Fly, Cube(new Vector3((float)cx, groundMid + 7, (float)cz), reach + 12)));
		string[] gemKinds = ["floating_gem_a", "floating_gem_b", "floating_gem_c"];
		var gemSpots = new List<(double x, double y, double z, double p, double s, string kind)>();
		foreach (var c in clumpSpots.Take(6))
		{
			var gx = c.x + (Rnd() - 0.5);
			var gy = H(c.x, c.z) + 2.3 + Rnd() * 0.8;
			var gz = c.z + (Rnd() - 0.5);
			double p = Rnd() * 6.28, s = 0.9 + Rnd() * 0.5;
			gemSpots.Add((gx, gy, gz, p, s, Pick(gemKinds)));
		}
		foreach (var r in rims.Take(40))
		{
			if (gemSpots.Count >= 14) break;
			var d = 1.6 + Rnd() * 2.2;
			double x = r.x + r.dx * d, z = r.z + r.dz * d;
			if (gemSpots.Exists(g => Hypot(g.x - x, g.z - z) < 4)) continue;
			var y = H(r.x, r.z) + 0.6 + Rnd() * 2.2;
			double p = Rnd() * 6.28, s = 1 + Rnd() * 0.7;
			gemSpots.Add((x, y, z, p, s, Pick(gemKinds)));
		}
		foreach (var kind in gemKinds)
		{
			var mine = gemSpots.Where(g => g.kind == kind).ToList();
			if (!cav.TryGetValue(kind, out var src) || mine.Count == 0) continue;
			AddChild(moves.Copies(src, mine.Select(g => new Transform3D(Basis.Identity, new Vector3((float)g.x, (float)g.y, (float)g.z))).ToList(),
				mine.Select(g => new Color((float)g.p, (float)g.s, 0, 0)).ToList(), CavernMoves.Motion.Hover, Cube(new Vector3((float)cx, groundMid, (float)cz), reach + 10)));
		}

		// ─── The campfire's embers ──────────────────────────────────────────────────────────────
		if (fire is { } fe)
		{
			_fire = fe;
			for (var i = 0; i < _emberSeeds.Length; i++) _emberSeeds[i] = (float)(i * 0.6180339 % 1);
			AddChild(_embers = new GlowParticles(_emberSeeds.Length));
		}

		var where = string.Join(", ", spots.Select(kv => $"{kv.Key} {kv.Value.x:0.#},{kv.Value.z:0.#}"));
		GD.Print($"[caverns] {count} things, {batAt.Count} bats, {gemSpots.Count} gems, {Math.Min(lights.Count, MaxLights)} lights; {where}");
	}

	static Aabb Cube(Vector3 centre, float r) => new(centre - Vector3.One * r, Vector3.One * 2 * r);

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Caverns");
		// (The fire and its embers hold still with reduced motion.)
		if (!Ui.Settings.Current.Access.ReduceMotion) _t += MathF.Min((float)delta, 0.1f);
		var t = _t;
		if (_fireLight != null) _fireLight.LightEnergy = (5 + MathF.Sin(t * 13) * 0.6f + MathF.Sin(t * 7.3f) * 0.8f) / MathF.PI;
		if (_embers == null) return;
		var P = _embers.Pos;
		var C = _embers.Col;
		for (var i = 0; i < _embers.Count; i++)
		{
			var life = (t * 0.32f + _emberSeeds[i]) % 1;
			var a = i * 2.4f + t * 0.6f;
			int o = i * 4;
			P[o] = _fire.X + MathF.Cos(a) * 0.15f * (1 + life * 2);
			P[o + 1] = _fire.Y + 0.45f + life * 2.8f;
			P[o + 2] = _fire.Z + MathF.Sin(a) * 0.15f * (1 + life * 2);
			P[o + 3] = 0.03f + (1 - life) * 0.025f;
			C[o] = 1;
			C[o + 1] = 0.6f + life * 0.2f;
			C[o + 2] = 0.25f;
			C[o + 3] = (1 - life) * 0.9f;
		}
		_embers.Commit();
	}
}
