using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * Coral Cove's water (apps/game/src/v2/path/tides.ts): a turquoise lagoon over each tide crossing
 * and lagoon, drawn over the island's own sandy ground. A tide's water rises over the sandbar and
 * sinks off it on the sim's own cycle (World/TideWater.cs), so it floods exactly when the
 * Driftlings find it flooded. The water is clear over the sand and deepens to teal, with foam
 * lapping wherever it meets the shore, caustics in the shallows and the sun glinting on it;
 * striped tide posts mark each crossing's shores and buoys bob on the deep water. The ripples stand
 * still with reduced motion; the tide itself never does (it's the game's clock).
 */
public partial class Tides : Node3D
{
	const float Q = 1024;
	/** The water grid's cell (world units). */
	const float Cell = 0.36f;
	/** Water thins out over this distance from the island's rim (it never hangs over the edge). */
	const float Rim = 1.8f;

	sealed class Pool
	{
		public TideWater.Body Body = null!;
		public MeshInstance3D Mesh = null!;
		/** Low spots in it (buoys bob there) and points on it (glints). */
		public List<Vector3> Deep = [], Spots = [];
		public float Level;
	}

	PathLevel _level = null!;
	/** The level's bodies of water, and each edge's (or -1). */
	public List<TideWater.Body> Bodies { get; private set; } = [];
	public short[] BodyOf { get; private set; } = [];
	readonly List<Pool> _pools = [];
	GlowParticles? _glints;
	(int pool, Vector3 p, float phase)[] _glintAt = [];
	readonly List<(Node3D o, int pool, int k)> _buoys = [];
	/** Seconds of ripple motion (frozen with reduced motion). */
	float _clock;

	/** The level's water, or null if it has none. */
	public static Tides? Build(Node parent, PathLevel level, Func<float, float, float> ground)
	{
		var bodies = TideWater.Bodies(level);
		if (bodies.Count == 0) return null;
		var t = new Tides { Name = "Tides", _level = level, Bodies = bodies, BodyOf = TideWater.BodyOfEdge(level, bodies) };
		parent.AddChild(t);
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/tide_water.gdshader"), RenderPriority = 2 };
		var surfaces = t.Surfaces(bodies, ground);
		for (var bi = 0; bi < bodies.Count; bi++)
		{
			if (surfaces[bi] is not { } built) continue;
			var mesh = new MeshInstance3D
			{
				Name = "Water",
				Mesh = built.mesh,
				MaterialOverride = mat,
				CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
				// (It rides up and down with the tide: never culled by its resting box.)
				ExtraCullMargin = 2,
			};
			t.AddChild(mesh);
			t._pools.Add(new Pool { Body = bodies[bi], Mesh = mesh, Deep = built.deep, Spots = built.spots, Level = bodies[bi].MidY });
		}
		t.Dress(ground);
		return t;
	}

	/** Tide posts on both shores of every crossing, buoys on the deep water, glints on it all. */
	void Dress(Func<float, float, float> ground)
	{
		var level = _level;
		foreach (var E in level.Edges)
		{
			if (E.Kind != EdgeKind.Tide) continue;
			foreach (var n in new[] { E.A, E.B })
			{
				var at = Mechanics.BesidePath(level, n, ground, 1.15f);
				var far = level.Nodes[n == E.A ? E.B : E.A].Pos;
				if (Kits.Part("cove", "tide_post") is not { } post) break;
				post.Position = at;
				post.Rotation = new Vector3(0, MathF.Atan2(far.X / Q - at.X, far.Z / Q - at.Z), 0);
				AddChild(post);
			}
		}
		for (var k = 0; k < _pools.Count; k++)
			for (var j = 0; j < Math.Min(2, _pools[k].Deep.Count); j++)
			{
				if (Kits.Part("cove", "buoy") is not { } buoy) break;
				buoy.Position = _pools[k].Deep[j];
				buoy.Rotation = new Vector3(0, j * 2.1f + k, 0);
				AddChild(buoy);
				_buoys.Add((buoy, k, j));
			}
		// Glints on the water (fewer on the low preset).
		var per = Ui.Settings.Current.Graphics.Preset == "low" ? 6 : 18;
		var rnd = new Random(29);
		var at2 = new List<(int, Vector3, float)>();
		for (var k = 0; k < _pools.Count; k++)
		{
			var spots = _pools[k].Spots;
			for (var j = 0; j < per && spots.Count > 0; j++) at2.Add((k, spots[j * 7919 % spots.Count], rnd.NextSingle() * 10));
		}
		_glintAt = [.. at2];
		_glints = new GlowParticles(Math.Max(1, _glintAt.Length)) { Name = "Glints" };
		// (Over the water, which draws after the island's other see-through things.)
		if (_glints.MaterialOverride is ShaderMaterial gm) gm.RenderPriority = 3;
		AddChild(_glints);
	}

	/**
	 * Every body's water surface at its highest: a grid over the ground the water can reach, flooded
	 * out from the body's own paths through every spot low enough to be under water at its high tide
	 * (so a basin fills, and the dunes round it hold the water in). All the bodies flood at once, so
	 * a spot belongs to whichever reaches it first: two lagoons never stack two waters.
	 */
	List<(ArrayMesh mesh, List<Vector3> deep, List<Vector3> spots)?> Surfaces(List<TideWater.Body> bodies, Func<float, float, float> g)
	{
		float minX = float.PositiveInfinity, minZ = float.PositiveInfinity, maxX = float.NegativeInfinity, maxZ = float.NegativeInfinity;
		foreach (var b in bodies)
		{
			minX = MathF.Min(minX, b.MinX);
			minZ = MathF.Min(minZ, b.MinZ);
			maxX = MathF.Max(maxX, b.MaxX);
			maxZ = MathF.Max(maxZ, b.MaxZ);
		}
		int i0 = (int)MathF.Floor(minX / Cell), j0 = (int)MathF.Floor(minZ / Cell);
		int nx = (int)MathF.Ceiling(maxX / Cell) - i0 + 1, nz = (int)MathF.Ceiling(maxZ / Cell) - j0 + 1;
		float X(int i) => (i0 + i) * Cell;
		float Z(int j) => (j0 + j) * Cell;
		var floor = new float[nx * nz];
		var rim = new float[nx * nz];
		Array.Fill(floor, float.NaN);
		for (var j = 0; j < nz; j++)
			for (var i = 0; i < nx; i++)
			{
				float x = X(i), z = Z(j), h = g(x, z);
				if (float.IsNaN(h)) continue;
				floor[j * nx + i] = h;
				// How far in from the island's rim (the water thins out towards it).
				var r = Rim;
				for (var k = 1; k <= 6 && r == Rim; k++)
				{
					var d = k / 6f * Rim;
					for (var a = 0; a < 8; a++)
						if (float.IsNaN(g(x + MathF.Cos(a * 0.785f) * d, z + MathF.Sin(a * 0.785f) * d)))
						{
							r = d - Rim / 6;
							break;
						}
				}
				rim[j * nx + i] = r;
			}
		// Flood out from every body's paths at once, through the low ground (breadth first).
		var owner = new short[nx * nz];
		Array.Fill(owner, (short)-1);
		var front = new List<int>();
		bool Low(int k, int b) => !float.IsNaN(floor[k]) && floor[k] < bodies[b].HighY + 0.04f;
		bool InBox(TideWater.Body b, int i, int j) => X(i) >= b.MinX && X(i) <= b.MaxX && Z(j) >= b.MinZ && Z(j) <= b.MaxZ;
		for (var bi = 0; bi < bodies.Count; bi++)
			foreach (var e in bodies[bi].Edges)
				foreach (var p in _level.Edges[e].Pts)
				{
					// (Rounded as JavaScript's Math.round does: halves up.)
					int i = (int)MathF.Floor(p.X / Q / Cell + 0.5f) - i0, j = (int)MathF.Floor(p.Z / Q / Cell + 0.5f) - j0;
					if (i < 0 || j < 0 || i >= nx || j >= nz || !InBox(bodies[bi], i, j)) continue;
					var k = j * nx + i;
					if (owner[k] < 0 && Low(k, bi))
					{
						owner[k] = (short)bi;
						front.Add(k);
					}
				}
		(int, int)[] steps = [(1, 0), (-1, 0), (0, 1), (0, -1)];
		while (front.Count > 0)
		{
			var next = new List<int>();
			foreach (var k in front)
			{
				int i = k % nx, j = (k - i) / nx, bi = owner[k];
				foreach (var (di, dj) in steps)
				{
					int a = i + di, c = j + dj;
					if (a < 0 || c < 0 || a >= nx || c >= nz) continue;
					var m = c * nx + a;
					if (owner[m] >= 0 || !Low(m, bi) || !InBox(bodies[bi], a, c)) continue;
					owner[m] = (short)bi;
					next.Add(m);
				}
			}
			front = next;
		}
		var result = new List<(ArrayMesh, List<Vector3>, List<Vector3>)?>();
		for (var bi = 0; bi < bodies.Count; bi++)
		{
			var b = bodies[bi];
			var pos = new List<Vector3>();
			var under = new List<Vector2>();
			var idx = new List<int>();
			var vid = new Dictionary<int, int>();
			int Vert(int k)
			{
				if (vid.TryGetValue(k, out var v)) return v;
				vid[k] = v = pos.Count;
				pos.Add(new Vector3(X(k % nx), 0, Z(k / nx)));
				under.Add(new Vector2(floor[k], rim[k] / Rim));
				return v;
			}
			var deep = new List<Vector3>();
			var spots = new List<Vector3>();
			for (var j = 0; j < nz - 1; j++)
				for (var i = 0; i < nx - 1; i++)
				{
					int[] ks = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1];
					// A quad with a corner in this body's water (its others may be the shore it laps),
					// and none in another's.
					bool mine = false, other = false, gap = false;
					float top = float.NegativeInfinity, rimMax = float.NegativeInfinity;
					foreach (var k in ks)
					{
						mine |= owner[k] == bi;
						other |= owner[k] >= 0 && owner[k] != bi;
						gap |= float.IsNaN(floor[k]);
						top = MathF.Max(top, floor[k]);
						rimMax = MathF.Max(rimMax, rim[k]);
					}
					if (!mine || other || gap || rimMax <= 0) continue;
					int a = Vert(ks[0]), r = Vert(ks[1]), d = Vert(ks[2]), e = Vert(ks[3]);
					idx.AddRange([a, d, r, r, d, e]);
					float x = X(i) + Cell / 2, z = Z(j) + Cell / 2;
					if (top < b.LowY - 0.25f && (i * 31 + j * 17) % 23 == 0) deep.Add(new Vector3(x, top, z));
					if (top < b.MidY && (i * 13 + j * 7) % 5 == 0) spots.Add(new Vector3(x, top, z));
				}
			if (idx.Count == 0)
			{
				result.Add(null);
				continue;
			}
			var nor = new Vector3[pos.Count];
			Array.Fill(nor, Vector3.Up);
			var arrays = new Godot.Collections.Array();
			arrays.Resize((int)Mesh.ArrayType.Max);
			arrays[(int)Mesh.ArrayType.Vertex] = pos.ToArray();
			arrays[(int)Mesh.ArrayType.Normal] = nor;
			arrays[(int)Mesh.ArrayType.TexUV2] = under.ToArray();
			arrays[(int)Mesh.ArrayType.Index] = idx.ToArray();
			var mesh = new ArrayMesh();
			mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
			result.Add((mesh, deep, spots));
		}
		return result;
	}

	/** The water's height in body `k` now. */
	public float LevelOf(int k) => k >= 0 && k < _pools.Count ? _pools[k].Level : float.NaN;

	/** Each frame: the water to the tide's height (at the sim's tick), ripples, glints, buoys. */
	public void Update(PathSim sim, float dt, bool still)
	{
		if (!still) _clock += dt;
		var tick = Math.Max(0, sim.Tick);
		foreach (var p in _pools)
		{
			p.Level = TideWater.Level(p.Body, tick);
			p.Mesh.Position = new Vector3(0, p.Level, 0);
		}
		var now = _clock;
		foreach (var (o, pool, k) in _buoys)
		{
			var lv = _pools[pool].Level;
			o.Position = o.Position with { Y = lv + (still ? 0 : MathF.Sin(now * 1.7f + k * 2) * 0.05f) };
			o.Rotation = o.Rotation with { Z = still ? 0 : MathF.Sin(now * 1.3f + k) * 0.12f };
		}
		if (_glints == null) return;
		var P = _glints.Pos;
		var C = _glints.Col;
		for (var i = 0; i < _glintAt.Length; i++)
		{
			var (pool, s, phase) = _glintAt[i];
			var lv = _pools[pool].Level;
			var wet = lv > s.Y + 0.05f;
			var tw = still ? 0.5f : MathF.Pow(MathF.Max(0, MathF.Sin(now * 2.3f + phase * 3.1f)), 6);
			P[i * 4] = s.X + MathF.Sin(phase) * 0.3f;
			P[i * 4 + 1] = lv + 0.03f;
			P[i * 4 + 2] = s.Z + MathF.Cos(phase) * 0.3f;
			P[i * 4 + 3] = 0.14f + tw * 0.12f;
			C[i * 4] = 2.4f;
			C[i * 4 + 1] = 2.2f;
			C[i * 4 + 2] = 1.8f;
			C[i * 4 + 3] = wet ? tw * 0.9f : 0;
		}
		_glints.Commit(_glintAt.Length);
	}

	/** The middle of a tide crossing (for its spray). */
	public Vector3 MiddleOf(int e)
	{
		var E = _level.Edges[e];
		var p = E.Pts[E.Pts.Length / 2];
		return new Vector3(p.X / Q, p.Y / Q, p.Z / Q);
	}
}
