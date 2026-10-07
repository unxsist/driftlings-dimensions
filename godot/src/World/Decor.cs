using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The island's scenery (apps/game/src/v2/world/dressing.ts, decor.ts, themeDecor.ts): its trees,
 * rocks, the Meadow's scatter (boulders, hives, sheep, reeds, a windmill), grass and flowers.
 * Placement follows the web build's seeds and rules, so the same things stand in the same spots.
 */
public partial class Decor : Node3D
{
	readonly List<(Node3D crown, float seed)> _crowns = [];
	readonly List<Node3D> _sails = [];
	public Grass? Grass { get; private set; }
	/** What stands where (x, z, room), for whatever's placed next to keep clear of. */
	public readonly List<(string name, float x, float z, float r)> Placed = [];

	public static Decor Build(Node parent, LevelWorld w, WorldTheme theme, Vector3 sunDir, IReadOnlyList<Vector3> homes, IReadOnlyList<Vector3> portals)
	{
		var d = new Decor { Name = "Decor" };
		parent.AddChild(d);
		d.Trees(w);
		d.Rocks(w);
		d.Scatter(w, homes, portals);
		d.Grass = Grass.Build(d, w, w.GrassPlan ?? PlanGrass(w), 1 / 1.5f, sunDir);
		d.Flowers(w, theme, d.Grass.Roots);
		return d;
	}

	/** Where the grass grows: everywhere grassy but the brooks, shorter along the trails (plain C#, off the main thread). */
	public static Grass.Plan PlanGrass(LevelWorld w)
	{
		var brooks = new List<Vector3>();
		foreach (var b in w.Scenery.Brooks)
			foreach (var p in b) brooks.Add(new Vector3((float)p.X, (float)p.Y, (float)p.Z));
		var brookDist = LevelWorld.NearestOn(brooks);
		bool Exclude(float x, float y, float z) => brookDist(x, z) < 1.5f;
		float HeightScale(float x, float z) => Math.Clamp((w.TrailDist(x, z) - 0.6f) / 1.3f, 0, 1);
		return Grass.Scatter(w, Grass.Densest * float.Parse(Main.Args.GetValueOrDefault("grass", "1"), System.Globalization.CultureInfo.InvariantCulture), Exclude, HeightScale);
	}

	void Trees(LevelWorld w)
	{
		var src = Kits.Load("tree", true);
		var proto = new Node3D { Name = "tree" };
		foreach (var (_, p) in src) proto.AddChild(p.Duplicate());
		// Rich, dappled canopy and leaf cards (world/props.ts).
		var leaves = Stage.Mat("leaves");
		leaves.SetShaderParameter("emission_tint", new Vector3(1f, 0.578f, 0.144f) * 0.05f);
		Stage.Restyle(proto, (n, m) =>
		{
			if (n == "leaves")
			{
				leaves.SetShaderParameter("leaf_map", m.AlbedoTexture);
				return leaves;
			}
			if (n != "canopy") return null;
			var c = Stage.Mat("canopy");
			c.SetShaderParameter("tint", m.AlbedoColor);
			return c;
		});
		var treeH = Kits.HeightOf(proto);
		foreach (var t in w.Scenery.Trees)
		{
			float x = (float)t.X, z = (float)t.Z, h = (float)t.Height, rot = (float)t.Rot, seed = t.Seed;
			var tree = (Node3D)proto.Duplicate();
			tree.Position = new Vector3(x, w.GroundAt(x, z) - 0.15f, z);
			tree.Scale = Vector3.One * (h / treeH);
			tree.Rotation = new Vector3(0, rot, 0);
			AddChild(tree);
			foreach (var c in tree.GetChildren())
				if (c is Node3D n && (n.Name.ToString().StartsWith("canopy") || n.Name.ToString().StartsWith("leaves"))) _crowns.Add((n, seed));
		}
		// (The pattern never joins the scene, so nothing else would free it.)
		proto.Free();
	}

	void Rocks(LevelWorld w)
	{
		var src = Kits.Load("rocks");
		var protos = new List<Node3D>(src.Values);
		if (protos.Count == 0) return;
		long rs = 7;
		float Rr() => (rs = rs * 16807 % 2147483647) / 2147483647f;
		var byKind = new Dictionary<int, List<Transform3D>>();
		foreach (var r in w.Scenery.Rocks)
		{
			float x = (float)r.X, z = (float)r.Z, sc = (float)r.Scale;
			var k = (int)MathF.Floor(Rr() * protos.Count);
			var rot = Rr() * 6.28f;
			if (!byKind.TryGetValue(k, out var l)) byKind[k] = l = [];
			l.Add(new Transform3D(Basis.FromEuler(new Vector3(0, rot, 0)).Scaled(Vector3.One * sc), new Vector3(x, w.GroundAt(x, z) - 0.08f, z)));
			Placed.Add(("rock", x, z, sc * 0.9f));
		}
		foreach (var (k, at) in byKind) AddChild(Kits.Instance(protos[k], at, true));
	}

	sealed record Rule(string[] Parts, float Per100, float Clear, float S0, float S1);

	/** The Meadow's scatter (themeDecor.ts SCATTER.meadow). */
	static readonly Rule[] Meadow =
	[
		new(["boulder_a", "boulder_b"], 0.9f, 2.2f, 0.8f, 1.3f),
		new(["beehive_skep", "beehive_box", "sheep", "sheep"], 0.35f, 2.6f, 0.9f, 1.1f),
		new(["reeds", "stepping_stones"], 0.3f, 2, 0.9f, 1.2f),
		new(["windmill_body"], 0.06f, 4, 1, 1),
	];

	void Scatter(LevelWorld w, IReadOnlyList<Vector3> homes, IReadOnlyList<Vector3> portals)
	{
		var isl = w.Scenery.Island;
		float cx = (float)isl.Cx, cz = (float)isl.Cz, rx = (float)isl.Rx, rz = (float)isl.Rz;
		var area = MathF.PI * rx * rz;
		long seed = (long)MathF.Round(cx * 131 + cz * 71) + 7;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var placed = new List<(float x, float z, float r)>();
		foreach (var h in homes) placed.Add((h.X, h.Z, 4));
		foreach (var e in portals) placed.Add((e.X, e.Z, 2.6f));
		float? Fits(float x, float z, float clear, float room)
		{
			if (!w.OnLand(x, z)) return null;
			if (w.TrailDist(x, z) < clear) return null;
			foreach (var p in placed) if (MathF.Sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)) < p.r + room) return null;
			var h = w.HeightAt(x, z);
			foreach (var (dx, dz) in new[] { (1.2f, 0f), (-1.2f, 0f), (0f, 1.2f), (0f, -1.2f) })
				if (MathF.Abs(w.HeightAt(x + dx, z + dz) - h) > 0.8f || float.IsNaN(w.HeightAt(x + dx, z + dz))) return null;
			return h;
		}
		foreach (var s in Meadow)
		{
			var want = Math.Max(s.Parts.Length > 3 ? 2 : 0, (int)MathF.Round(area / 100 * s.Per100));
			for (int k = 0, tries = 0; k < want && tries < want * 60; tries++)
			{
				float x = cx + (Rnd() * 2 - 1) * rx, z = cz + (Rnd() * 2 - 1) * rz;
				if (Fits(x, z, s.Clear, s.Clear * 0.6f) is not { } h) continue;
				var name = s.Parts[(int)MathF.Floor(Rnd() * s.Parts.Length)];
				if (Kits.Part("meadow", name) is not { } o) continue;
				if (name == "windmill_body" && Kits.Load("meadow").TryGetValue("windmill_hub", out var hub) && Kits.Part("meadow", "windmill_blades") is { } blades)
				{
					blades.Position = hub.Position;
					o.AddChild(blades);
					_sails.Add(blades);
				}
				var sc = s.S0 + Rnd() * (s.S1 - s.S0);
				o.Scale = Vector3.One * sc;
				o.Position = new Vector3(x, h - 0.05f, z);
				o.Rotation = new Vector3(0, Rnd() * MathF.PI * 2, 0);
				AddChild(o);
				placed.Add((x, z, s.Clear * 0.6f));
				Placed.Add((name, x, z, s.Clear * 0.6f));
				k++;
			}
		}
	}

	/** Value noise (packages/field/src/bake.ts), for where the flowers drift. */
	static float VNoise(float x, float y, float z)
	{
		static float H(int i, int j, int k)
		{
			var n = unchecked(i * 374761393 + j * 668265263 + k * 1274126177);
			n = unchecked((int)((uint)(n ^ (int)((uint)n >> 13)) * 1274126177u));
			return (uint)(n ^ (int)((uint)n >> 16)) / 4294967296f;
		}
		int xi = (int)MathF.Floor(x), yi = (int)MathF.Floor(y), zi = (int)MathF.Floor(z);
		float xf = x - xi, yf = y - yi, zf = z - zi;
		float u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), ww = zf * zf * (3 - 2 * zf);
		static float L(float a, float b, float t) => a + (b - a) * t;
		return L(
			L(L(H(xi, yi, zi), H(xi + 1, yi, zi), u), L(H(xi, yi + 1, zi), H(xi + 1, yi + 1, zi), u), v),
			L(L(H(xi, yi, zi + 1), H(xi + 1, yi, zi + 1), u), L(H(xi, yi + 1, zi + 1), H(xi + 1, yi + 1, zi + 1), u), v),
			ww);
	}

	public static float Fbm(float x, float y, float z, int oct)
	{
		float s = 0, a = 0.5f, f = 1;
		for (var i = 0; i < oct; i++)
		{
			s += a * VNoise(x * f, y * f, z * f);
			f *= 2.03f;
			a *= 0.5f;
		}
		return s;
	}

	static float Frac(float v) => ((v % 1) + 1) % 1;

	/** Wild flowers among the grass: mostly white daisies and buttercups, a few bells. */
	void Flowers(LevelWorld w, WorldTheme theme, List<Vector3> roots)
	{
		var src = Kits.Load("flowers");
		string[] names = ["flower_a", "flower_b", "flower_c"];
		var at = new List<Transform3D>[] { [], [], [] };
		int Kind(float drift)
		{
			var u = Frac(drift * 97);
			return u < 0.5f ? 0 : u < 0.82f ? 1 : 2;
		}
		for (var i = 0; i < roots.Count; i += 7)
		{
			var p = roots[i];
			var drift = Fbm(p.X * 0.13f, 0, p.Z * 0.13f, 3);
			var near = w.TrailDist(p.X, p.Z);
			var chance = near < 1.0f ? 0 : ((drift > 0.56f ? (drift - 0.56f) * 5 : 0) + (near < 2.1f ? 0.35f : 0)) * theme.FlowerK;
			if (Frac(p.X * 928.37f + p.Z * 311.9f) >= chance) continue;
			var s = (1.1f + Frac(p.X * 17.3f) * 0.9f) * theme.FlowerSize;
			var rot = (p.X * 13.1f + p.Z * 7.3f) % 6.28f;
			at[Kind(drift)].Add(new Transform3D(Basis.FromEuler(new Vector3(0, rot, 0)).Scaled(Vector3.One * s), p));
		}
		var tint = new Dictionary<string, string> { ["bell_blue"] = "#f08cb4" };
		for (var k = 0; k < 3; k++)
		{
			if (at[k].Count == 0 || !src.TryGetValue(names[k], out var proto)) continue;
			var proto2 = (Node3D)proto.Duplicate();
			// Petals glow faintly so they catch the bloom at golden hour (the Meadow's bells are pink).
			foreach (var (mesh, _, _) in Kits.MeshesOf(proto2))
				for (var sI = 0; sI < mesh.GetSurfaceCount(); sI++)
				{
					if (mesh.SurfaceGetMaterial(sI) is not StandardMaterial3D m || m.ResourceName == "stem") continue;
					if (tint.TryGetValue(m.ResourceName, out var hex)) m.AlbedoColor = new Color(hex);
					m.EmissionEnabled = true;
					m.Emission = m.AlbedoColor;
					m.EmissionEnergyMultiplier = 0.12f;
				}
			AddChild(Kits.Instance(proto2, at[k], false));
			proto2.Free();
		}
	}

	public override void _Process(double delta)
	{
		var t = (float)Time.GetTicksMsec() / 1000f;
		foreach (var (c, s) in _crowns)
		{
			var ax = MathF.Sin(t * 0.9f + s) * 0.012f + MathF.Sin(t * 2.3f + s * 2) * 0.004f;
			var az = MathF.Cos(t * 0.7f + s * 1.3f) * 0.01f;
			c.Rotation = new Vector3(ax, 0, az);
		}
		foreach (var b in _sails) b.RotateObjectLocal(Vector3.Back, (float)delta * 0.6f);
	}
}
