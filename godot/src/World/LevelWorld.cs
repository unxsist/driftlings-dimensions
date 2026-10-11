using System;
using System.Collections.Generic;
using System.Diagnostics;
using Driftlings.Field;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Levels.Gen;
using Driftlings.Sim;
using Godot;

namespace Driftlings.World;

/** One terrain chunk's surface (the mesher's output): positions, normals, material weights. */
public sealed class ChunkMesh
{
	/** Which chunk of the field (x + Cx·(z + Cz·y)). */
	public int Index;
	public float[] Positions = [];
	public float[] Normals = [];
	/** Per vertex: soil, stone, wood, sand. */
	public float[] Mats = [];
	public int[] Indices = [];
}

/**
 * A level as the renderer needs it, generated in C# from its file (rules/: the same generator,
 * bit for bit, as levels3's): the island's size and maps (heights, the distance to its edge and
 * to the nearest path), its root, its scenery, the baked field's chunk meshes, and the level the
 * sim plays.
 */
public sealed class LevelWorld
{
	/** Grid cell size of the generator's maps (world units). */
	public const float G = 0.25f;
	public string Name = "";
	public Generated Gen = null!;
	public LevelSpec Spec => Gen.Spec;
	public PathLevel Level => Gen.Level;
	public Levels.Decor Scenery => Gen.Decor;
	public Vector3 Size;
	public int Nx, Nz;
	public float[] H = [];
	public float[] Edge = [];
	public float[] PathD = [];
	public float RootRim, RootBottom, RootBand;
	public List<ChunkMesh> Chunks = [];
	/** The island as it stands in play (carved by diggers, bashers, bombs), and as baked. */
	public DensityField Field = null!;
	public byte[] Pristine = [];
	/** Worn trails along every path on the ground (play3.ts `trails`). */
	public readonly List<List<Vector3>> Trails = [];
	/** Distance across the ground to the nearest trail point (world/nearest.ts). */
	public Func<float, float, float> TrailDist = (_, _) => float.PositiveInfinity;
	/** Where the grass grows, worked out with the rest off the main thread (Decor.PlanGrass). */
	public Grass.Plan? GrassPlan;
	/** How long each stage took (ms): generate, bake, mesh. */
	public (long gen, long bake, long mesh) Timings;

	/** The island baked here, gzipped (null: it came baked, BakedIslands.Find), to keep for next time. */
	public byte[]? FreshBake;

	/** A level from its file; `baked`: its field as baked ahead (BakedIslands), to skip the bake. */
	public static LevelWorld Generate(string name, string text, byte[]? baked = null)
	{
		var sw = Stopwatch.StartNew();
		var gen = LevelGen.Generate(text);
		return From(name, gen, baked, sw);
	}

	/**
	 * A level already generated (Create grows half-made levels loosely: Create/Loose.cs), its
	 * island baked (or `baked`) and meshed.
	 */
	public static LevelWorld From(string name, Generated gen, byte[]? baked = null, Stopwatch? sw = null)
	{
		var w = new LevelWorld { Name = name, Gen = gen };
		sw ??= Stopwatch.StartNew();
		var tGen = sw.ElapsedMilliseconds;
		DensityField field;
		if (baked != null) field = FieldBytes.Deserialize(baked);
		else
		{
			field = LevelGen.Bake(w.Gen);
			w.FreshBake = FieldBytes.Serialize(field);
		}
		var tBake = sw.ElapsedMilliseconds;
		var meshes = Mesher.MeshField(field);
		var tMesh = sw.ElapsedMilliseconds;
		w.Timings = (tGen, tBake - tGen, tMesh - tBake);
		foreach (var (ci, m) in meshes)
			if (m.Indices.Length > 0) w.Chunks.Add(new ChunkMesh { Index = ci, Positions = m.Positions, Normals = m.Normals, Mats = m.Mats, Indices = m.Indices });
		w.Field = field;
		w.Pristine = FieldBytes.Serialize(field, false);
		var t = w.Gen.Terrain;
		w.Size = new Vector3(t.Size.X, t.Size.Y, t.Size.Z);
		w.Nx = t.Nx;
		w.Nz = t.Nz;
		w.H = t.H;
		w.Edge = t.Edge;
		w.PathD = t.PathD;
		w.RootRim = (float)t.Root.Rim;
		w.RootBottom = (float)t.Root.Bottom;
		w.RootBand = (float)t.Root.Band;
		var pts = new List<Vector3>();
		foreach (var e in w.Gen.Compiled.Edges)
		{
			if (e.Kind is not (EdgeKind.Walk or EdgeKind.Tunnel or EdgeKind.Blast) || e.Cave) continue;
			var line = new List<Vector3>();
			foreach (var p in e.Pts) line.Add(new Vector3((float)p.X, (float)p.Y, (float)p.Z));
			w.Trails.Add(line);
			pts.AddRange(line);
		}
		w.TrailDist = NearestOn(pts);
		return w;
	}

	/**
	 * The distance (across the ground) from anywhere to the nearest of `pts` (world/nearest.ts):
	 * a grid of cells, searched in rings out from the question's own.
	 */
	public static Func<float, float, float> NearestOn(List<Vector3> pts, float cell = 2)
	{
		if (pts.Count == 0) return (_, _) => float.PositiveInfinity;
		double x0 = double.MaxValue, z0 = double.MaxValue, x1 = double.MinValue, z1 = double.MinValue;
		foreach (var p in pts)
		{
			x0 = Math.Min(x0, p.X);
			z0 = Math.Min(z0, p.Z);
			x1 = Math.Max(x1, p.X);
			z1 = Math.Max(z1, p.Z);
		}
		int nx = (int)Math.Floor((x1 - x0) / cell) + 1, nz = (int)Math.Floor((z1 - z0) / cell) + 1;
		int CellOf(double x, double z) => (int)Math.Floor((x - x0) / cell) + (int)Math.Floor((z - z0) / cell) * nx;
		var start = new int[nx * nz + 1];
		foreach (var p in pts) start[CellOf(p.X, p.Z) + 1]++;
		for (var c = 0; c < nx * nz; c++) start[c + 1] += start[c];
		var fill = (int[])start.Clone();
		var xs = new double[pts.Count];
		var zs = new double[pts.Count];
		foreach (var p in pts)
		{
			var k = fill[CellOf(p.X, p.Z)]++;
			xs[k] = p.X;
			zs[k] = p.Z;
		}
		return (x, z) =>
		{
			int cx = (int)Math.Floor((x - x0) / cell), cz = (int)Math.Floor((z - z0) / cell);
			var last = Math.Max(Math.Max(cx, nx - 1 - cx), Math.Max(cz, nz - 1 - cz));
			var best = double.PositiveInfinity;
			void Visit(int gx, int gz)
			{
				if (gx < 0 || gz < 0 || gx >= nx || gz >= nz) return;
				var c = gx + gz * nx;
				for (var k = start[c]; k < start[c + 1]; k++) best = Math.Min(best, (xs[k] - x) * (xs[k] - x) + (zs[k] - z) * (zs[k] - z));
			}
			for (var r = 0; r <= last; r++)
			{
				if (r == 0) Visit(cx, cz);
				else
				{
					for (var gx = cx - r; gx <= cx + r; gx++)
					{
						Visit(gx, cz - r);
						Visit(gx, cz + r);
					}
					for (var gz = cz - r + 1; gz <= cz + r - 1; gz++)
					{
						Visit(cx - r, gz);
						Visit(cx + r, gz);
					}
				}
				if (best <= (r * cell) * (r * cell)) break;
			}
			return (float)Math.Sqrt(best);
		};
	}

	/**
	 * Carve spheres out of the island (brush units, 64 a world unit; `smash` breaks crumbly walls),
	 * and the chunks that changed, meshed again.
	 */
	public List<ChunkMesh> Carve(IEnumerable<(Vector3 at, float r, bool smash)> spheres)
	{
		foreach (var (at, r, smash) in spheres)
			Brushes.CarveSphere(Field, (int)MathF.Round(at.X * 64), (int)MathF.Round(at.Y * 64) - Field.Oy * Brushes.SUB, (int)MathF.Round(at.Z * 64), (int)MathF.Round(r * 64), 0, smash);
		return Remesh(Field.TakeDirty());
	}

	/**
	 * Lay slabs of ground under bare paths (Play/PathFloor.cs: brush units, as the field's plank
	 * brush takes them) into the island for good: restarts and rewinds keep them. Returns the chunks
	 * that changed, meshed again.
	 */
	public List<ChunkMesh> Lay(IReadOnlyList<Play.Slab> slabs)
	{
		if (slabs.Count == 0) return [];
		foreach (var s in slabs)
			Brushes.AddPlank(Field, s.X, s.Y - Field.Oy * Brushes.SUB, s.Z, s.Fx, s.Fz, s.HalfLen, s.HalfW, s.HalfH, s.Mat);
		var changed = Remesh(Field.TakeDirty());
		Pristine = FieldBytes.Serialize(Field, false);
		return changed;
	}

	List<ChunkMesh> Remesh(IEnumerable<int> chunks)
	{
		var list = new List<ChunkMesh>();
		foreach (var ci in chunks)
		{
			var m = Field.Quiet(ci) ? MeshData.Empty : Mesher.MeshChunk(Field.Extract(ci));
			list.Add(new ChunkMesh { Index = ci, Positions = m.Positions, Normals = m.Normals, Mats = m.Mats, Indices = m.Indices });
		}
		return list;
	}

	/** Back to the island as baked (a restart): the chunks carved since, meshed again. */
	public List<ChunkMesh> Reset()
	{
		Field = FieldBytes.Deserialize(Pristine);
		var changed = Remesh(_carved);
		_carved.Clear();
		return changed;
	}

	readonly HashSet<int> _carved = [];
	/** Note chunks carved (so a restart knows which to put back). */
	public void Noted(IEnumerable<ChunkMesh> chunks)
	{
		foreach (var c in chunks) _carved.Add(c.Index);
	}

	/** Land height at (x, z), smoothly blended within a tier (NaN off the island). */
	public float HeightAt(float x, float z) => (float)Gen.Terrain.HeightAt(x, z);

	/** Height, or just under the island's base off it (path/levelWorld.ts). */
	public float GroundAt(float x, float z)
	{
		var h = HeightAt(x, z);
		return float.IsNaN(h) ? 14 - 3 : h;
	}

	/** Distance to the island's edge (negative inside). */
	/**
	 * Where a ray first meets the island's ground (its height map), if it does within `reach`:
	 * marched in half-unit steps, then narrowed down.
	 */
	public Vector3? RayGround(Vector3 from, Vector3 dir, float reach = 300)
	{
		dir = dir.Normalized();
		var prev = from;
		for (var t = 0.5f; t < reach; t += 0.5f)
		{
			var p = from + dir * t;
			var h = HeightAt(p.X, p.Z);
			if (!float.IsNaN(h) && p.Y <= h)
			{
				Vector3 lo = prev, hi = p;
				for (var k = 0; k < 8; k++)
				{
					var mid = (lo + hi) / 2;
					var hm = HeightAt(mid.X, mid.Z);
					if (!float.IsNaN(hm) && mid.Y <= hm) hi = mid;
					else lo = mid;
				}
				return hi;
			}
			prev = p;
		}
		return null;
	}

	public float EdgeAt(float x, float z) => (float)Gen.Terrain.EdgeAt(x, z);
	public float PathDist(float x, float z) => (float)Gen.Terrain.PathDist(x, z);
	public bool OnLand(float x, float z) => !float.IsNaN(HeightAt(x, z)) && EdgeAt(x, z) < -1.2f;

	/** A number from the level's file (`decor.tod`, `view.yaw`…), or null. */
	public double? SpecNumber(string obj, string key) => (Spec.Raw[obj] as JsObject)?[key]?.AsNumber;

	/** The level's opening view focus ([x, z]), if it has one. */
	public Vector2? ViewFocus => (Spec.Raw["view"] as JsObject)?["focus"] is JsArray f && f[0]?.AsNumber is { } x && f[1]?.AsNumber is { } z ? new Vector2((float)x, (float)z) : null;
}
