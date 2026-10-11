using System;
using System.Collections.Generic;
using Driftlings.Actors;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * The special mechanics of the later worlds, as they look and move in play: the Cloud Sea's
 * updrafts and gusts (Winds), the Mushroom Forest's spirit glass, bounce caps and lantern light
 * (ForestLinks), Coral Cove's tides and lagoons (Tides) and those in the water or waiting for it
 * (Wading). It answers the sim events these raise with the world's reactions (play/simEvents.ts):
 * puffs where a cap throws someone, the glass waking, the sea coming in and going out, splashes.
 * Only what a level has is built.
 */
public partial class Mechanics : Node3D
{
	const float Q = 1024;
	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	PathLevel _level = null!;
	Dirt _dirt = null!;
	/** Where Driftling i is drawn (the session's own). */
	Func<int, Vector3> _lem = null!;
	Winds? _winds;
	ForestLinks? _forest;
	Tides? _tides;
	Wading? _wading;

	/** `lem`: where the session draws Driftling i (made once); `air`: the links' drawn lines (the wind follows them). */
	public static Mechanics Build(Main main, PathLevel level, Func<int, Vector3> lem, AirPaths? air = null) => Build(main, main.Dirt, main.World.HeightAt, level, lem, air);

	/** The same, under any node (a teaching demo's little world, Teach/DemoIsland.cs). */
	public static Mechanics Build(Node parent, Dirt dirt, Func<float, float, float> ground, PathLevel level, Func<int, Vector3> lem, AirPaths? air = null)
	{
		var m = new Mechanics { Name = "Mechanics", _level = level, _dirt = dirt, _lem = lem };
		parent.AddChild(m);
		m._winds = Winds.Build(m, level, ground, air);
		m._forest = ForestLinks.Build(m, level);
		m._tides = Tides.Build(m, level, ground);
		if (m._tides != null) m._wading = Wading.Build(m, level, ground, m._tides);
		return m;
	}

	/** One sim event, as these mechanics' part of the world reacts to it. */
	public void Handle(SimEvent ev, PathSim sim)
	{
		switch (ev)
		{
			case BounceEvent b:
				// The cap squashes as it throws.
				_forest?.Bounced(sim.Lem.Edge[b.Id]);
				_dirt.Burst(_lem(b.Id), 18, 0.6f, new Color(0.6f, 1.0f, 0.95f));
				break;
			case LitEvent l:
				// A lantern wakes the spirit glass.
				_dirt.Burst(Middle(l.Edge) + new Vector3(0, 0.6f, 0), 60, 1.2f, new Color(0.6f, 0.9f, 1.0f));
				break;
			case TideEvent t when _tides != null:
				// The sea comes in over the sandbar (a big wash of spray), or goes out (a little).
				_dirt.Burst(_tides.MiddleOf(t.Edge) + new Vector3(0, 0.3f, 0), t.High ? 36 : 18, t.High ? 1.1f : 0.6f, new Color(0.75f, 1.0f, 0.98f));
				break;
			case WashEvent w:
				_dirt.Burst(_lem(w.Id) + new Vector3(0, 0.3f, 0), 26, 0.9f, new Color(0.7f, 1.0f, 0.98f));
				break;
			case PaddleEvent p:
				_dirt.Burst(_lem(p.Id) + new Vector3(0, 0.15f, 0), 12, 0.5f, new Color(0.7f, 1.0f, 0.98f));
				break;
			case AshoreEvent a:
				_dirt.Burst(_lem(a.Id) + new Vector3(0, 0.2f, 0), 10, 0.5f, new Color(1.0f, 0.92f, 0.75f));
				break;
		}
	}

	/** The middle of an edge, along its line. */
	Vector3 Middle(int e)
	{
		var E = _level.Edges[e];
		return V(PathSim.EdgePoint(E, E.Length / 2));
	}

	/** Each frame: the wind, the glass and its light, the water, the rings round those in it. */
	public void Update(PathSim sim, float dt, float now, bool still, IReadOnlyList<ActorPose> poses)
	{
		_winds?.Update(dt, still);
		_forest?.Update(sim, dt, now, still, poses);
		_tides?.Update(sim, dt, still);
		_wading?.Update(still, poses);
	}

	/**
	 * Where Driftling i is drawn this tick, by the water (path/pathView.ts): those waiting for low
	 * water gather in a little crowd on the shore facing out over it, and those in it bob on the
	 * surface (or ride it on a raft). `p` is its place on the path; `heading` may turn.
	 */
	public Vector3 Place(PathSim sim, int i, Vector3 p, ref float heading) => _wading != null ? _wading.Place(sim, i, p, ref heading) : p;

	/**
	 * A spot about `dist` off the path at node k for a prop that belongs to it (a kite post, a tide
	 * post), as path/spots.ts besidePath: clear of every path leaving the node, on firm ground near
	 * the path's height. `ground`: the island's height under (x, z), NaN off it.
	 */
	internal static Vector3 BesidePath(PathLevel level, int k, Func<float, float, float> ground, float dist)
	{
		var n = V(level.Nodes[k].Pos);
		var away = new List<Vector3>();
		foreach (var E in level.Edges)
		{
			if (E.A != k && E.B != k) continue;
			var q = V(PathSim.EdgePoint(E, E.A == k ? Math.Min(E.Length, 600) : Math.Max(0, E.Length - 600)));
			var d = new Vector3(q.X - n.X, 0, q.Z - n.Z);
			// A path straight up or down (a lift, an updraft) has no say.
			if (d.LengthSquared() > 0.01f) away.Add(d.Normalized());
		}
		var best = n;
		var bestScore = float.NegativeInfinity;
		for (var i = 0; i < 24; i++)
		{
			var ang = i / 24f * MathF.Tau;
			var d = new Vector3(MathF.Sin(ang), 0, MathF.Cos(ang));
			var at = n + d * dist;
			var h = ground(at.X, at.Z);
			var score = 1f;
			if (away.Count > 0)
			{
				score = float.PositiveInfinity;
				foreach (var w in away) score = MathF.Min(score, 1 - w.Dot(d));
			}
			score *= 2;
			var bad = float.IsNaN(h) || MathF.Abs(h - n.Y) > 0.7f;
			if (bad) score -= 10;
			if (score > bestScore)
			{
				bestScore = score;
				best = at with { Y = bad ? n.Y : MathF.Min(n.Y, h) - 0.02f };
			}
		}
		return best;
	}

	/**
	 * Tubes made one mesh, one draw: each part's vertices, normals and uvs, with its tag in UV2.x
	 * (which ribbon of a gust it is).
	 */
	internal static ArrayMesh Merge(List<(ArrayMesh mesh, float tag)> parts)
	{
		var pos = new List<Vector3>();
		var nor = new List<Vector3>();
		var uv = new List<Vector2>();
		var uv2 = new List<Vector2>();
		var idx = new List<int>();
		foreach (var (mesh, tag) in parts)
		{
			var a = mesh.SurfaceGetArrays(0);
			var p = a[(int)Mesh.ArrayType.Vertex].AsVector3Array();
			var o = pos.Count;
			pos.AddRange(p);
			nor.AddRange(a[(int)Mesh.ArrayType.Normal].AsVector3Array());
			uv.AddRange(a[(int)Mesh.ArrayType.TexUV].AsVector2Array());
			for (var k = 0; k < p.Length; k++) uv2.Add(new Vector2(tag, 0));
			foreach (var i in a[(int)Mesh.ArrayType.Index].AsInt32Array()) idx.Add(o + i);
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos.ToArray();
		arrays[(int)Mesh.ArrayType.Normal] = nor.ToArray();
		arrays[(int)Mesh.ArrayType.TexUV] = uv.ToArray();
		arrays[(int)Mesh.ArrayType.TexUV2] = uv2.ToArray();
		arrays[(int)Mesh.ArrayType.Index] = idx.ToArray();
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}
}
