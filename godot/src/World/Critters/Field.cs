using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World.Critters;

/** Somewhere round which things should keep away (a rock, a trunk, a campfire): x, z, radius. */
public record struct Clearing(float X, float Z, float R);

/** Whether the opening view shows a spot. */
public delegate bool Seen(float x, float y, float z);

/** Something alive the critters' frame moves along (apps/game/src/v2/world/critters/ground.ts Life). */
public interface ILife
{
	void Update(float t, float dt);
	/**
	 * Before the first frame: move off any place that wants room, and bring some (every other one)
	 * into the opening view if they aren't in it.
	 */
	void Settle(Seen seen) { }
}

/** A brook, sampled evenly along its course (the water's surface), for paddlers and leapers. */
public sealed class Brook
{
	public readonly List<Vector3> Pts = [];
	public readonly List<Vector3> Dirs = [];
	public readonly float Length;
	public const float Step = 0.25f;

	public Brook(IReadOnlyList<(double X, double Y, double Z)> raw)
	{
		var src = raw.Select(p => new Vector3((float)p.X, (float)p.Y, (float)p.Z)).ToList();
		float total = 0;
		for (var i = 1; i < src.Count; i++) total += src[i].DistanceTo(src[i - 1]);
		Length = total;
		int seg = 0;
		float segStart = 0;
		for (var s = 0f; s <= total; s += Step)
		{
			while (seg < src.Count - 2 && segStart + src[seg + 1].DistanceTo(src[seg]) < s)
			{
				segStart += src[seg + 1].DistanceTo(src[seg]);
				seg++;
			}
			var a = src[seg];
			var b = seg + 1 < src.Count ? src[seg + 1] : a;
			var L = MathF.Max(1e-6f, b.DistanceTo(a));
			var k = MathF.Min(1, (s - segStart) / L);
			Pts.Add(a.Lerp(b, k));
			var d = b - a;
			d.Y = 0;
			Dirs.Add(d.Normalized());
		}
	}

	/** The water at distance s along, and the downstream direction there. */
	public Vector3 At(float s, out Vector3 dir)
	{
		var f = Math.Clamp(s / Step, 0, Pts.Count - 1.001f);
		var i = (int)MathF.Floor(f);
		var k = f - i;
		var j = Math.Min(i + 1, Pts.Count - 1);
		dir = Dirs[i].Lerp(Dirs[j], k).Normalized();
		return Pts[i].Lerp(Pts[j], k);
	}

	public Vector3 At(float s) => At(s, out _);

	/** How far (x, z) is from the water's centre line. */
	public float Dist(float x, float z)
	{
		var d = float.PositiveInfinity;
		foreach (var p in Pts) d = MathF.Min(d, (p.X - x) * (p.X - x) + (p.Z - z) * (p.Z - z));
		return MathF.Sqrt(d);
	}
}

/**
 * What the critters know of the island (apps/game/src/v2/world/critters/field.ts): the ground's
 * height, where land is, how far the paths and brooks are, what to keep clear of, and where the
 * Driftlings are this frame. Their wanderings never leave open ground.
 */
public sealed class Field
{
	public readonly List<Brook> Brooks;
	/** Ground taken by rocks, trunks, props and clutter (cells of Cell): walkers keep off it. */
	readonly HashSet<long> _taken = [];
	/** Places that want room (a campfire with friends round it). */
	public List<Clearing> Keep = [];
	/** Where the Driftlings are this frame. */
	public IReadOnlyList<Vector3> Driftlings = [];
	public readonly (float Cx, float Cz, float Rx, float Rz) Island;
	/** Roughly how high the island's land lies (for things in the sky). */
	public readonly float Top;
	long _seed;
	readonly LevelWorld _w;

	const float Cell = 0.5f;
	static long CellOf(float x, float z) => ((long)MathF.Floor(x / Cell) + 4096) * 8192 + ((long)MathF.Floor(z / Cell) + 4096);

	public Field(LevelWorld w)
	{
		_w = w;
		var isl = w.Scenery.Island;
		Island = ((float)isl.Cx, (float)isl.Cz, (float)isl.Rx, (float)isl.Rz);
		Brooks = w.Scenery.Brooks.Where(b => b.Count > 1).Select(b => new Brook(b)).ToList();
		_seed = (long)MathF.Round(Island.Cx * 97 + Island.Cz * 61) + 11;
		var top = float.NegativeInfinity;
		for (var i = 0; i < 64; i++)
		{
			float x = Island.Cx + (Rnd() * 2 - 1) * Island.Rx, z = Island.Cz + (Rnd() * 2 - 1) * Island.Rz;
			if (Land(x, z)) top = MathF.Max(top, H(x, z));
		}
		Top = float.IsFinite(top) ? top : H(Island.Cx, Island.Cz);
	}

	/** The island's own random numbers (the same island always starts the same). */
	public float Rnd() => (_seed = _seed * 16807 % 2147483647) / 2147483647f;

	public float H(float x, float z) => _w.GroundAt(x, z);
	public bool Land(float x, float z) => _w.OnLand(x, z);
	public float PathDist(float x, float z) => _w.PathDist(x, z);

	public float BrookDist(float x, float z)
	{
		var d = float.PositiveInfinity;
		foreach (var b in Brooks) d = MathF.Min(d, b.Dist(x, z));
		return d;
	}

	/** Level ground here (no cliff edge or steep bank within `r`). */
	public bool Flat(float x, float z, float r = 0.6f, float step = 0.35f)
	{
		var h = H(x, z);
		return MathF.Abs(H(x + r, z) - h) < step && MathF.Abs(H(x - r, z) - h) < step && MathF.Abs(H(x, z + r) - h) < step && MathF.Abs(H(x, z - r) - h) < step;
	}

	/** Open ground for a walker: on land, `clear` off the paths, out of the brooks, flat, and clear. */
	public bool Open(float x, float z, float clear = 1.6f)
	{
		if (_taken.Contains(CellOf(x, z)) || !Land(x, z) || PathDist(x, z) < clear || BrookDist(x, z) < 1.4f || !Flat(x, z)) return false;
		foreach (var o in Keep) if ((o.X - x) * (o.X - x) + (o.Z - z) * (o.Z - z) < o.R * o.R) return false;
		return true;
	}

	/** Mark round ground as taken (a rock, a trunk, a prop's footprint). */
	public void Block(Clearing c)
	{
		var r = (int)MathF.Ceiling(c.R / Cell);
		int i0 = (int)MathF.Floor(c.X / Cell), j0 = (int)MathF.Floor(c.Z / Cell);
		for (var i = -r; i <= r; i++)
			for (var j = -r; j <= r; j++)
			{
				float x = (i0 + i + 0.5f) * Cell, z = (j0 + j + 0.5f) * Cell;
				if ((x - c.X) * (x - c.X) + (z - c.Z) * (z - c.Z) <= (c.R + Cell * 0.5f) * (c.R + Cell * 0.5f)) _taken.Add(CellOf(x, z));
			}
	}

	/**
	 * Mark the ground under merged scenery as taken (the homesteads' clutter and greenery), a cell's
	 * margin round it; returns its high points (barrel and crate tops, a well's roof): perches.
	 */
	public List<Vector3> BlockUnder(Node3D root)
	{
		var top = new Dictionary<long, float>();
		void Note(Vector3 v)
		{
			var k = CellOf(v.X, v.Z);
			var h = v.Y - H(v.X, v.Z);
			if (h > 0.12f && h > (top.TryGetValue(k, out var had) ? had : -1)) top[k] = h;
		}
		void Walk(Node n, Transform3D t)
		{
			var here = n is Node3D n3 ? t * n3.Transform : t;
			if (n is MeshInstance3D mi && mi.Mesh != null)
				foreach (var v in Vertices(mi.Mesh)) Note(here * v);
			else if (n is MultiMeshInstance3D mmi && mmi.Multimesh?.Mesh is { } m)
			{
				var verts = Vertices(m).ToList();
				for (var i = 0; i < mmi.Multimesh.InstanceCount; i++)
				{
					var it = here * mmi.Multimesh.GetInstanceTransform(i);
					foreach (var v in verts) Note(it * v);
				}
			}
			foreach (var c in n.GetChildren()) Walk(c, here);
		}
		Walk(root, root.GetParent() is Node3D p ? p.GlobalTransform : Transform3D.Identity);
		var o = new List<Vector3>();
		foreach (var (k, h) in top)
		{
			long i = k / 8192 - 4096, j = k % 8192 - 4096;
			for (var a = -1; a <= 1; a++)
				for (var b = -1; b <= 1; b++) _taken.Add((i + a + 4096) * 8192 + (j + b + 4096));
			// A high point: a top above knee height that none of its neighbours tops.
			if (h < 0.45f || h > 2.2f) continue;
			var peak = true;
			for (var a = -1; a <= 1 && peak; a++)
				for (var b = -1; b <= 1; b++)
					if ((a != 0 || b != 0) && (top.TryGetValue((i + a + 4096) * 8192 + (j + b + 4096), out var nh) ? nh : 0) > h) peak = false;
			float x = (i + 0.5f) * Cell, z = (j + 0.5f) * Cell;
			if (peak) o.Add(new Vector3(x, H(x, z) + h, z));
		}
		return o;
	}

	static IEnumerable<Vector3> Vertices(Mesh m)
	{
		for (var s = 0; s < m.GetSurfaceCount(); s++)
			foreach (var v in m.SurfaceGetArrays(s)[(int)Mesh.ArrayType.Vertex].AsVector3Array()) yield return v;
	}

	/** A random open spot within r of (x, z) (null if none turns up). */
	public Vector2? Spot(float x, float z, float r, float clear = 1.6f, int tries = 24)
	{
		for (var k = 0; k < tries; k++)
		{
			var a = Rnd() * MathF.PI * 2;
			var d = MathF.Sqrt(Rnd()) * r;
			float px = x + MathF.Cos(a) * d, pz = z + MathF.Sin(a) * d;
			if (Open(px, pz, clear)) return new Vector2(px, pz);
		}
		return null;
	}

	/** A random open spot anywhere on the island. */
	public Vector2? Anywhere(float clear = 1.6f, int tries = 200)
	{
		for (var k = 0; k < tries; k++)
		{
			float x = Island.Cx + (Rnd() * 2 - 1) * Island.Rx, z = Island.Cz + (Rnd() * 2 - 1) * Island.Rz;
			if (Open(x, z, clear)) return new Vector2(x, z);
		}
		return null;
	}

	/** A random open spot the view shows (null if none turns up). */
	public Vector2? InView(Seen seen, float clear = 1.6f, int tries = 300)
	{
		for (var k = 0; k < tries; k++)
		{
			float x = Island.Cx + (Rnd() * 2 - 1) * Island.Rx, z = Island.Cz + (Rnd() * 2 - 1) * Island.Rz;
			if (Open(x, z, clear) && seen(x, H(x, z), z)) return new Vector2(x, z);
		}
		return null;
	}

	/** The nearest Driftling (on this storey) to a spot, or a place that wants room: how far, and where. */
	public (float d, float x, float z) Threat(float x, float y, float z)
	{
		float best = float.PositiveInfinity, bx = 0, bz = 0;
		for (var pi = 0; pi < Driftlings.Count; pi++)
		{
			var p = Driftlings[pi];
			if (MathF.Abs(p.Y - y) > 2.2f) continue;
			var d = (p.X - x) * (p.X - x) + (p.Z - z) * (p.Z - z);
			if (d < best)
			{
				best = d;
				bx = p.X;
				bz = p.Z;
			}
		}
		best = MathF.Sqrt(best);
		foreach (var o in Keep)
		{
			var d = MathF.Sqrt((o.X - x) * (o.X - x) + (o.Z - z) * (o.Z - z)) - o.R + 1.2f;
			if (d < best)
			{
				best = MathF.Max(0, d);
				bx = o.X;
				bz = o.Z;
			}
		}
		return (best, bx, bz);
	}

	/** Turn `from` toward `to` (radians) by at most `rate`. */
	public static float Turn(float from, float to, float rate) => from + Math.Clamp(AngleTo(from, to), -rate, rate);

	/** The shortest signed angle from a to b. */
	public static float AngleTo(float a, float b)
	{
		var d = b - a;
		while (d > MathF.PI) d -= MathF.PI * 2;
		while (d < -MathF.PI) d += MathF.PI * 2;
		return d;
	}

	/** Ease toward a goal at a rate (per second), frame-rate independent. */
	public static float Ease(float from, float to, float rate, float dt) => from + (to - from) * (1 - MathF.Exp(-rate * dt));
	public static float Smooth(float x) => x * x * (3 - 2 * x);

	/** Inside a place that wants room? */
	public bool Crowded(float x, float z) => Keep.Any(k => (k.X - x) * (k.X - x) + (k.Z - z) * (k.Z - z) < k.R * k.R);

	/** Should the i-th of a kind move before the first frame (it's somewhere it shouldn't be, or out of view)? */
	public bool Misplaced(Seen seen, int i, float x, float y, float z) => Crowded(x, z) || (i % 2 == 0 && !seen(x, y, z));
}

/**
 * When a moment comes round (the sky whale surfacing, a flock crossing): the first after `first`
 * seconds, then a `gap` after each one ends, every wait drawn from the island's own numbers.
 */
public sealed class Rhythm(Field f, (float, float) first, (float, float) gap)
{
	float _left = first.Item1 + f.Rnd() * (first.Item2 - first.Item1);

	public bool Due(float dt) => (_left -= dt) <= 0;
	public void Again() => _left = gap.Item1 + f.Rnd() * (gap.Item2 - gap.Item1);
	public void Later(float s) => _left = s;
}
