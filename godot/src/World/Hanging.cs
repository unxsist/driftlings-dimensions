using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World;

/**
 * Life hanging under the island (apps/game/src/v2/world/roots.ts): tree roots dangling from the
 * root's belly, ivy spilling over the rim and down its cliffs, beards of moss, a few trickles of
 * water, and each world's own: glowing crystal drips in the Crystal Caverns, shelf fungi on the
 * Mushroom forest's rock, coral on the Coral Cove's ledges and shells stuck to its faces.
 *
 * The spots come from the terrain's own mesh (downward faces under the rim, cliff faces just under
 * the lip), picked by a hash of where they are, so a level always grows the same, as on the web.
 * Every kind is one MultiMesh, its strands built and swayed in the vertex shader
 * (shaders/hanging/).
 */
public partial class Hanging : Node3D
{
	readonly record struct Spot(Vector3 P, Vector3 N);
	/** One strand: where, turned how, and (length, radius, bend, phase). */
	readonly record struct Strand(float X, float Y, float Z, float Yaw, float Len, float Rad, float Bend, float Phase);

	enum Kind { Root, Ivy, Crystal, Shelf, Coral, Shell, Water }

	/** `rimIvy`: ivy over the rim and down the cliffs too (off where the homestead hangs its own). */
	public static Hanging Build(Node parent, LevelWorld w, WorldTheme theme, bool rimIvy)
	{
		var g = new Hanging { Name = "Hanging" };
		parent.AddChild(g);
		g.Grow(w, theme, rimIvy);
		return g;
	}

	void Grow(LevelWorld w, WorldTheme theme, bool rimIvy)
	{
		var rimY = w.RootRim;
		var (under, rim, face, ledge) = FindSpots(w, rimY);
		var isl = w.Scenery.Island;
		var R = (float)Math.Max(isl.Rx, isl.Rz);
		bool crystal = theme.Id == "crystal", mushroom = theme.Id == "mushroom", cloud = theme.Id == "cloud", cove = theme.Id == "cove";
		var depth = MathF.Max(4, w.RootRim - w.RootBottom);

		// Tree roots from the belly: long ones out near the rim, shorter deeper in.
		var roots = new List<Strand>();
		var k = 0;
		foreach (var s in Pick(under, (int)MathF.Round(R * (crystal ? 2.5f : cove ? 3 : 5)), 1.0f, 11))
		{
			var h = Hash(s.P.X, s.P.Y, s.P.Z, 3);
			var high = 1 - Math.Clamp((rimY - s.P.Y - depth * 0.1f) / (depth * 0.6f), 0, 1);
			roots.Add(new(s.P.X, s.P.Y + 0.2f, s.P.Z, h * 6.28f, (1.5f + Hash(s.P.X, k, s.P.Z, 5) * 5) * (0.5f + high * 0.8f), 0.06f + h * h * 0.12f, 0.6f + Hash(k, s.P.Y, 1, 7) * 1.4f, h * 40));
			k++;
		}
		// Ivy over the rim and down the cliffs, and beards of moss under the belly.
		var ivy = new List<Strand>();
		if (rimIvy)
		{
			k = 0;
			foreach (var s in Pick(rim, (int)MathF.Round(R * (cove ? 5 : cloud ? 14 : 20)), cove ? 0.8f : 0.36f, 13))
			{
				var kk = k++;
				var o = new Vector3(s.N.X, 0, s.N.Z).Normalized();
				var h = Hash(s.P.X, s.P.Z, kk, 17);
				var below = SpotBelow(w, s.P, o);
				var room = s.P.Y - (below ?? -1e9f) - 0.4f;
				var len = MathF.Min(room, (1.2f + h * h * 5) * (mushroom ? 0.7f : 1));
				if (len < 0.6f) continue;
				ivy.Add(new(s.P.X + o.X * 0.15f, s.P.Y + 0.45f, s.P.Z + o.Z * 0.15f, MathF.Atan2(o.X, o.Z), len, 0.03f, 0.3f, h * 40));
			}
		}
		k = 0;
		foreach (var s in Pick(under, (int)MathF.Round(R * 3), 0.9f, 19))
		{
			var h = Hash(s.P.X, k++, s.P.Z, 23);
			ivy.Add(new(s.P.X, s.P.Y + 0.15f, s.P.Z, h * 6.28f, 0.7f + h * 2, 0.03f, (h - 0.5f) * 0.6f, h * 40));
		}
		if (roots.Count > 0) Add(roots, StrandMesh(5, 12, 0, 0), Kind.Root, theme);
		if (ivy.Count > 0) Add(ivy, StrandMesh(3, 10, 26, 0.34f), Kind.Ivy, theme);

		// Glowing crystal drips under the Crystal Caverns' islands.
		if (crystal)
		{
			var drips = new List<Strand>();
			k = 0;
			foreach (var s in Pick(under, (int)MathF.Round(R * 2.6f), 1.4f, 29))
			{
				var h = Hash(s.P.X, s.P.Y, k++, 31);
				drips.Add(new(s.P.X, s.P.Y + 0.25f, s.P.Z, h * 6.28f, 0.5f + h * 1.6f, 0.12f + h * 0.14f, 0, h * 40));
			}
			if (drips.Count > 0) Add(drips, CrystalMesh(), Kind.Crystal, theme);
		}
		// Shelf fungi on the Mushroom forest's rock faces, in little tiers.
		if (mushroom)
		{
			var caps = new List<Strand>();
			k = 0;
			foreach (var s in Pick(face, (int)MathF.Round(R * 2.5f), 0.9f, 37))
			{
				var o = new Vector3(s.N.X, 0, s.N.Z).Normalized();
				var h = Hash(s.P.X, k++, s.P.Z, 41);
				for (var j = 0; j < 1 + (int)MathF.Floor(h * 2.99f); j++)
					caps.Add(new(s.P.X - o.X * 0.05f, s.P.Y + j * 0.32f, s.P.Z - o.Z * 0.05f, MathF.Atan2(o.X, o.Z) + (j - 1) * 0.3f, 0, (0.24f + h * 0.22f) * (1 - j * 0.22f), 0, h * 40));
			}
			if (caps.Count > 0) Add(caps, ShelfMesh(), Kind.Shelf, theme);
		}
		// Coral on the Coral Cove's ledges, shells stuck to its rock faces.
		if (cove)
		{
			var coral = new List<Strand>();
			var shells = new List<Strand>();
			k = 0;
			foreach (var s in Pick(ledge, (int)MathF.Round(R * 4), 0.8f, 59))
			{
				var kk = k++;
				var h = Hash(s.P.X, kk, s.P.Z, 61);
				for (var j = 0; j < 3 + (int)MathF.Floor(h * 3); j++)
				{
					var hj = Hash(kk, j, s.P.Y, 67);
					coral.Add(new(s.P.X + (hj - 0.5f) * 0.3f, s.P.Y - 0.05f, s.P.Z + (h - 0.5f) * 0.3f, h * 6.28f + j * 1.25f, -(0.5f + hj * 0.8f) * (0.8f + h * 0.6f), 0.07f + hj * 0.05f, 1.4f, h * 40));
				}
			}
			k = 0;
			foreach (var s in Pick(face, (int)MathF.Round(R * 3), 0.9f, 71))
			{
				var o = new Vector3(s.N.X, 0, s.N.Z).Normalized();
				var h = Hash(s.P.X, k++, s.P.Z, 73);
				shells.Add(new(s.P.X - o.X * 0.03f, s.P.Y, s.P.Z - o.Z * 0.03f, MathF.Atan2(o.X, o.Z), 0, 0.12f + h * 0.12f, 0, h * 40));
			}
			if (coral.Count > 0) Add(coral, StrandMesh(5, 6, 0, 0), Kind.Coral, theme);
			if (shells.Count > 0) Add(shells, ShelfMesh(), Kind.Shell, theme);
		}
		// A few trickles of water falling from the belly, catching the light.
		var trickles = new List<Strand>();
		k = 0;
		foreach (var s in Pick(under.Where(s => rimY - s.P.Y < depth * 0.45f).ToList(), Math.Max(2, (int)MathF.Round(R / 5)), 6, 43))
		{
			var kk = k++;
			trickles.Add(new(s.P.X, s.P.Y + 0.2f, s.P.Z, Hash(kk, 1, 2, 47) * 3.14f, 9 + Hash(s.P.X, 3, s.P.Z, 53) * 10, 0.06f, 0, kk * 13));
		}
		if (trickles.Count > 0) Add(trickles, StrandMesh(2, 12, 0, 0, true), Kind.Water, theme);
	}

	static Shader? _solid, _water;

	void Add(List<Strand> list, ArrayMesh mesh, Kind kind, WorldTheme theme)
	{
		var water = kind == Kind.Water;
		var mat = new ShaderMaterial { Shader = water ? _water ??= GD.Load<Shader>("res://shaders/hanging/hanging_water.gdshader") : _solid ??= GD.Load<Shader>("res://shaders/hanging/hanging.gdshader") };
		if (!water) mat.SetShaderParameter("KIND", (int)kind);
		mat.SetShaderParameter("blossom", theme.Id == "meadow" ? 1f : 0f);
		if (water) mat.RenderPriority = 2;
		var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = mesh };
		Kits.Fill(mm, list.Count,
			i => new Transform3D(new Basis(Vector3.Up, list[i].Yaw), new Vector3(list[i].X, list[i].Y, list[i].Z)),
			i => new Color(list[i].Len, list[i].Rad, list[i].Bend, list[i].Phase));
		AddChild(new MultiMeshInstance3D
		{
			Name = kind.ToString(),
			Multimesh = mm,
			MaterialOverride = mat,
			CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
			// Built in the shader, they reach well past their spots: never culled.
			CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)),
		});
	}

	/** A repeatable hash of a spot (0 … 1), in doubles as the web build works it out. */
	static float Hash(double x, double y, double z, double k)
	{
		var s = Math.Sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 4.581) * 43758.5453;
		return (float)(s - Math.Floor(s));
	}

	/** The ground (world y) out past a cliff spot, or null over the void. */
	static float? SpotBelow(LevelWorld w, Vector3 p, Vector3 o)
	{
		float x = p.X + o.X * 1.3f, z = p.Z + o.Z * 1.3f;
		return w.OnLand(x, z) ? w.HeightAt(x, z) : null;
	}

	/**
	 * Spots on the rock from the terrain mesh: `under` faces down under the rim (the root's belly),
	 * `rim` faces out just under the lip of the land, `face` faces out lower on the root, `ledge`
	 * faces up on the root's ledges.
	 */
	static (List<Spot> under, List<Spot> rim, List<Spot> face, List<Spot> ledge) FindSpots(LevelWorld w, float rimY)
	{
		List<Spot> under = [], rim = [], face = [], ledge = [];
		foreach (var c in w.Chunks)
		{
			float[] P = c.Positions, Nn = c.Normals, M = c.Mats;
			for (var v = 0; v < P.Length / 3; v += 3)
			{
				// Stone only (not the builders' planks or the sand of a brook).
				if (M[v * 4 + 1] + M[v * 4] < 0.8f) continue;
				float x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
				float nx = Nn[v * 3], ny = Nn[v * 3 + 1], nz = Nn[v * 3 + 2];
				var s = new Spot(new Vector3(x, y, z), new Vector3(nx, ny, nz));
				if (ny < -0.55f && y < rimY - 0.6f) under.Add(s);
				else if (ny > 0.55f && y < rimY - 1.5f) ledge.Add(s);
				else if (MathF.Abs(ny) < 0.45f)
				{
					var land = w.HeightAt(x - nx * 0.7f, z - nz * 0.7f);
					var below = land - y;
					if (below > 0.45f && below < 1.6f && w.OnLand(x - nx * 1.5f, z - nz * 1.5f)) rim.Add(s);
					else if (y < rimY - 1.5f && y > rimY - 9) face.Add(s);
				}
			}
		}
		return (under, rim, face, ledge);
	}

	/** Up to `want` of the spots, spread out (no two within `gap`), chosen by their hash. */
	static List<Spot> Pick(List<Spot> spots, int want, float gap, int k)
	{
		// (OrderBy is a stable sort, as JavaScript's is: equal hashes keep their order.)
		var ranked = spots.Select(s => (s, h: Hash(s.P.X, s.P.Y, s.P.Z, k))).OrderBy(r => r.h);
		var o = new List<Spot>();
		var taken = new Dictionary<(int, int), List<Vector3>>();
		(int, int) Key(float x, float z) => ((int)MathF.Floor(x / gap), (int)MathF.Floor(z / gap));
		foreach (var (s, _) in ranked)
		{
			if (o.Count >= want) break;
			var near = false;
			for (var dz = -1; dz <= 1 && !near; dz++)
				for (var dx = -1; dx <= 1 && !near; dx++)
					if (taken.TryGetValue(Key(s.P.X + dx * gap, s.P.Z + dz * gap), out var l))
						foreach (var q in l)
							if (q.DistanceSquaredTo(s.P) < gap * gap) near = true;
			if (near) continue;
			var kk = Key(s.P.X, s.P.Z);
			if (!taken.TryGetValue(kk, out var here)) taken[kk] = here = [];
			here.Add(s.P);
			o.Add(s);
		}
		return o;
	}

	/** Mesh arrays for the strand shader: the ring (VERTEX), normal, how far along (UV.x), leaf corner ((UV2, UV.y)). */
	sealed class Builder
	{
		public readonly List<Vector3> Ring = [], Normal = [];
		public readonly List<Vector2> Uv = [], Uv2 = [];
		public readonly List<int> Index = [];

		public int Add(float t, Vector3 ring, Vector3 leaf, Vector3 n)
		{
			Ring.Add(ring);
			Normal.Add(n);
			Uv.Add(new Vector2(t, leaf.Z));
			Uv2.Add(new Vector2(leaf.X, leaf.Y));
			return Ring.Count - 1;
		}

		public ArrayMesh Mesh()
		{
			var a = new Godot.Collections.Array();
			a.Resize((int)Godot.Mesh.ArrayType.Max);
			a[(int)Godot.Mesh.ArrayType.Vertex] = Ring.ToArray();
			a[(int)Godot.Mesh.ArrayType.Normal] = Normal.ToArray();
			a[(int)Godot.Mesh.ArrayType.TexUV] = Uv.ToArray();
			a[(int)Godot.Mesh.ArrayType.TexUV2] = Uv2.ToArray();
			a[(int)Godot.Mesh.ArrayType.Index] = Index.ToArray();
			var m = new ArrayMesh();
			m.AddSurfaceFromArrays(Godot.Mesh.PrimitiveType.Triangles, a);
			return m;
		}
	}

	/**
	 * A strand: a thin tube (`sides` round, `segs` long) from its spot (t = 0) to its end (t = 1),
	 * narrowing as it goes, with `leaves` small leaf cards along it. `flat`: crossed ribbons (water).
	 */
	static ArrayMesh StrandMesh(int sides, int segs, int leaves, float leaf, bool flat = false)
	{
		var b = new Builder();
		if (flat)
		{
			for (var r = 0; r < 2; r++)
			{
				var bas = b.Ring.Count;
				for (var s = 0; s <= segs; s++)
				{
					float t = s / (float)segs, wd = 1 - t * 0.4f;
					var dir = r == 1 ? new Vector3(0, 0, wd) : new Vector3(wd, 0, 0);
					var n = r == 1 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
					b.Add(t, dir, Vector3.Zero, n);
					b.Add(t, -dir, Vector3.Zero, n);
				}
				for (var s = 0; s < segs; s++)
				{
					var a = bas + s * 2;
					b.Index.AddRange([a, a + 1, a + 2, a + 1, a + 3, a + 2]);
				}
			}
			return b.Mesh();
		}
		for (var s = 0; s <= segs; s++)
		{
			float t = s / (float)segs, wd = 1 - t * 0.8f;
			for (var k = 0; k < sides; k++)
			{
				var a = k / (float)sides * MathF.PI * 2;
				b.Add(t, new Vector3(MathF.Cos(a) * wd, 0, MathF.Sin(a) * wd), Vector3.Zero, new Vector3(MathF.Cos(a), 0, MathF.Sin(a)));
			}
		}
		for (var s = 0; s < segs; s++)
			for (var k = 0; k < sides; k++)
			{
				int a = s * sides + k, c = s * sides + (k + 1) % sides;
				b.Index.AddRange([a, c, a + sides, c, c + sides, a + sides]);
			}
		// Leaves: small diamond cards angled down and out, turning round the stem as it goes.
		for (var i = 0; i < leaves; i++)
		{
			float t = (i + 0.6f) / leaves, a = i * 2.4f, sz = leaf * (0.75f + i * 37 % 10 / 20f);
			float dx = MathF.Cos(a), dz = MathF.Sin(a);
			var dir = new Vector3(dx * 0.85f, -0.45f, dz * 0.85f);
			var side = new Vector3(-dz, 0, dx);
			var n = dir.Cross(side);
			Vector3 At(float f, float g) => new(dir.X * f * sz + side.X * g * sz, dir.Y * f * sz, dir.Z * f * sz + side.Z * g * sz);
			var b0 = b.Add(t, Vector3.Zero, At(0.05f, 0), n);
			var b1 = b.Add(t, Vector3.Zero, At(0.5f, 0.32f), n);
			var b2 = b.Add(t, Vector3.Zero, At(1, 0), n);
			var b3 = b.Add(t, Vector3.Zero, At(0.5f, -0.32f), n);
			b.Index.AddRange([b0, b1, b2, b0, b2, b3]);
		}
		return b.Mesh();
	}

	/** A hanging crystal: a long six-sided point (t from its root to its tip). */
	static ArrayMesh CrystalMesh()
	{
		var b = new Builder();
		(float t, float w)[] prof = [(0, 0.55f), (0.15f, 1), (0.7f, 0.7f), (1, 0)];
		for (var k = 0; k < 6; k++)
		{
			float a0 = k / 6f * MathF.PI * 2, a1 = (k + 1) / 6f * MathF.PI * 2, am = (a0 + a1) / 2;
			var n = new Vector3(MathF.Cos(am), 0.25f, MathF.Sin(am));
			for (var j = 0; j < prof.Length - 1; j++)
			{
				var (t0, w0) = prof[j];
				var (t1, w1) = prof[j + 1];
				var bas = b.Ring.Count;
				foreach (var (t, wd, a) in new[] { (t0, w0, a0), (t0, w0, a1), (t1, w1, a1), (t1, w1, a0) })
					b.Add(t, new Vector3(MathF.Cos(a) * wd, 0, MathF.Sin(a) * wd), Vector3.Zero, n);
				b.Index.AddRange([bas, bas + 1, bas + 2, bas, bas + 2, bas + 3]);
			}
		}
		return b.Mesh();
	}

	/** A shelf fungus: a half disc standing out from the rock (+z), a little domed. */
	static ArrayMesh ShelfMesh()
	{
		var b = new Builder();
		const int S = 9;
		b.Add(0, new Vector3(0, 0.06f, 0), Vector3.Zero, Vector3.Up);
		for (var k = 0; k <= S; k++)
		{
			var a = k / (float)S * MathF.PI;
			foreach (var (r, y, ny) in new[] { (1f, 0f, 0.6f), (0.92f, -0.08f, -1f) })
				b.Add(0, new Vector3(MathF.Cos(a) * r, y, MathF.Sin(a) * r * 0.75f), Vector3.Zero, new Vector3(MathF.Cos(a) * 0.4f, ny, MathF.Sin(a) * 0.4f));
		}
		for (var k = 0; k < S; k++)
		{
			int a = 1 + k * 2, c = a + 2;
			b.Index.AddRange([0, a, c, a, a + 1, c, c, a + 1, c + 1]);
		}
		return b.Mesh();
	}
}
