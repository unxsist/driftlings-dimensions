using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Play;

/** How the paths are hinted (the web build's Settings › Gameplay › Path hints). */
public enum PathHintMode { Full, Subtle, Off }

/**
 * Hints in the world for reading the paths, stitched like the felt the world is made of
 * (apps/game/src/v2/path/pathHints.ts):
 *   - chevrons along the way the crowd will go from the portal as things stand (signposts, opened
 *     links and all), a slow swell running along them toward where it ends; if it ends in a fall,
 *     the last stretch turns warning coral;
 *   - with full hints, a running stitch along every path a Driftling can walk;
 *   - pointing at a junction (or one of its arrows, guide in hand): each way out traced to where
 *     it leads, the way under the pointer brightest.
 * Never two marks on one spot: a stretch walked there and back keeps each way to its own side (a
 * lane each, like a two-way lane), and the crowd's route steps aside where a junction's ways are
 * traced over it. Calm by design: thin thread on the ground, and nothing moves with reduced motion.
 */
public partial class PathHints : Node3D
{
	const float Q = 1024;
	/** Paths a Driftling walks on its feet: the ones that get stitches and chevrons. */
	static readonly HashSet<EdgeKind> Foot = [EdgeKind.Walk, EdgeKind.Tunnel, EdgeKind.Blast, EdgeKind.Gate, EdgeKind.Door, EdgeKind.Bridge, EdgeKind.Crumble, EdgeKind.Spirit, EdgeKind.Tide];
	/** Most marks any one layer holds. */
	const int Max = 1400;

	/** One layer of hints: a flat felt-thread mark repeated along paths, one draw. */
	sealed class Stitches
	{
		public readonly MultiMeshInstance3D Node;
		public readonly ShaderMaterial Mat;
		public float Opacity;
		public float Scale = 1;
		readonly float[] _buf = new float[Max * 16];
		int _n;

		public Stitches(Mesh mark, string tint, string warm)
		{
			Mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/stitch.gdshader") };
			Mat.SetShaderParameter("tint", new Color(tint));
			Mat.SetShaderParameter("warm", new Color(warm));
			var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = mark, InstanceCount = Max, VisibleInstanceCount = 0 };
			Node = new MultiMeshInstance3D { Multimesh = mm, MaterialOverride = Mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)) };
		}

		public void Begin() => _n = 0;

		/** One mark at p, pointing along heading `yaw`, `phase` units along the way. */
		public void Put(Vector3 p, float yaw, float phase, float glow, float size = 1)
		{
			if (_n >= Max) return;
			var k = size * Scale;
			float c = MathF.Cos(yaw) * k, s = MathF.Sin(yaw) * k;
			var o = _n * 16;
			// Basis: a turn of `yaw` about the upright, scaled by k (rows of the 3×4).
			_buf[o] = c; _buf[o + 1] = 0; _buf[o + 2] = s; _buf[o + 3] = p.X;
			_buf[o + 4] = 0; _buf[o + 5] = k; _buf[o + 6] = 0; _buf[o + 7] = p.Y;
			_buf[o + 8] = -s; _buf[o + 9] = 0; _buf[o + 10] = c; _buf[o + 11] = p.Z;
			_buf[o + 12] = phase; _buf[o + 13] = glow; _buf[o + 14] = 0; _buf[o + 15] = 0;
			_n++;
		}

		public void End()
		{
			Node.Multimesh.Buffer = _buf;
			Node.Multimesh.VisibleInstanceCount = _n;
		}
	}

	PathLevel _level = null!;
	Func<float, float, float, float> _ground = null!;
	public Flow Flow { get; private set; } = null!;
	Stitches _route = null!, _network = null!, _ways = null!;
	float _scale = 1;
	string _routeKey = "";
	/** What the ways were traced for: the junction, the way under the pointer, the route. */
	int _waysAt = -1, _waysHot = -1;
	string? _waysRoute = "";
	int _lastTick = -999;
	PathHintMode? _builtMode;

	/** A chevron lying flat, pointing +z: two short stitched strokes. */
	static ArrayMesh Chevron() => Flat([new(0, 0.1f), new(0.17f, -0.055f), new(0.12f, -0.095f), new(0, 0.02f), new(-0.12f, -0.095f), new(-0.17f, -0.055f)], 1.3f);

	/** A running stitch: one short dash along +z. */
	static ArrayMesh Dash() => Flat([new(-0.022f, -0.085f), new(0.022f, -0.085f), new(0.022f, 0.085f), new(-0.022f, 0.085f)], 1);

	/** A flat shape on the ground from its outline (x across, y along +z), scaled across and along by `k`. */
	static ArrayMesh Flat(Vector2[] outline, float k)
	{
		var tris = Geometry2D.TriangulatePolygon(outline);
		var pos = new Vector3[outline.Length];
		var nor = new Vector3[outline.Length];
		for (var i = 0; i < outline.Length; i++)
		{
			pos[i] = new Vector3(outline[i].X * k, 0, outline[i].Y * k);
			nor[i] = Vector3.Up;
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos;
		arrays[(int)Mesh.ArrayType.Normal] = nor;
		arrays[(int)Mesh.ArrayType.Index] = tris;
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	/** `ground`: the island's top under (x, z) near height y. */
	public static PathHints Build(Node parent, PathLevel level, Func<float, float, float, float> ground)
	{
		var h = new PathHints { Name = "PathHints", _level = level, _ground = ground, Flow = new Flow(level) };
		var chev = Chevron();
		h._route = new Stitches(chev, "#fff0c8", "#ffc95c");
		h._network = new Stitches(Dash(), "#f6e2bc", "#f6e2bc");
		h._ways = new Stitches(chev, "#fff6e0", "#ffd35c");
		h.AddChild(h._network.Node);
		h.AddChild(h._route.Node);
		h.AddChild(h._ways.Node);
		parent.AddChild(h);
		h.DrawNetwork();
		return h;
	}

	/** A running stitch along every path a Driftling can walk (shown with full hints). */
	void DrawNetwork()
	{
		_network.Begin();
		for (var e = 0; e < _level.Edges.Length; e++)
		{
			if (!Foot.Contains(_level.Edges[e].Kind)) continue;
			Along(new Leg(e, 1), 0.5f, 0, (p, yaw, _) => _network.Put(p, yaw, 0, 0), 0.45f * MathF.Max(1, _scale * 0.75f));
		}
		_network.End();
	}

	/**
	 * Marks every `step` units along a leg (from `start` in), each with its heading and distance;
	 * `lane` units to the right of the way it goes (a stretch walked both ways: one side each).
	 */
	float Along(Leg leg, float start, float from, Action<Vector3, float, float> put, float step, float lane = 0)
	{
		var E = _level.Edges[leg.Edge];
		var len = E.Length / Q;
		var deck = E.Kind is EdgeKind.Bridge or EdgeKind.Crumble or EdgeKind.Spirit;
		for (var d = start; d < len - 0.35f; d += step)
		{
			var s = leg.Dir > 0 ? d : len - d;
			var p = PathSim.EdgePoint(E, (int)MathF.Round(s * Q));
			var q = PathSim.EdgePoint(E, (int)MathF.Round(Math.Clamp(s + leg.Dir * 0.2f, 0, len) * Q));
			var yaw = MathF.Atan2(q.X - p.X, q.Z - p.Z);
			// (Right of the heading (sin, cos) is (-cos, sin).)
			float x = p.X / Q - MathF.Cos(yaw) * lane, z = p.Z / Q + MathF.Sin(yaw) * lane, py = p.Y / Q;
			var y = (deck ? py : _ground(x, py, z)) + 0.035f;
			put(new Vector3(x, y, z), yaw, from + d);
		}
		return from + len;
	}

	/** The edges a route walks both ways (out to a dead end and back, round a loop and back). */
	static HashSet<int> BothWays(List<Leg> legs)
	{
		var both = new HashSet<int>();
		for (var i = 0; i < legs.Count; i++)
			for (var j = i + 1; j < legs.Count; j++)
				if (legs[i].Edge == legs[j].Edge && legs[i].Dir != legs[j].Dir) both.Add(legs[i].Edge);
		return both;
	}

	/** How far a lane sits off the path's middle, and how big its marks are. */
	float Lane => 0.19f * MathF.Max(1, _scale * 0.8f);
	const float LaneSize = 0.78f;

	static readonly StringName OpacityName = "opacity", FlowSpeed = "flow_speed";

	/**
	 * Each frame. `preview`: a junction the pointer is at (-1: none), and `hot` the way out under
	 * it (-1: none); with the guide in hand (`armed`) the preview is brighter.
	 */
	public void Update(PathSim sim, float dt, PathHintMode mode, bool still, int preview, int hot, bool armed, float zoom)
	{
		// Marks grown for the zoom (laid again when it's changed enough to tell).
		var scale = 1 + 1.3f * MathF.Pow(MathF.Max(0, 1 - zoom), 1.5f);
		if (MathF.Abs(scale - _scale) > _scale * 0.08f)
		{
			_scale = _route.Scale = _network.Scale = _ways.Scale = scale;
			DrawNetwork();
			_routeKey = "";
			_waysRoute = null;
			_lastTick = -999;
		}
		Visible = mode != PathHintMode.Off;
		if (mode == PathHintMode.Off) return;
		var k = still ? 1 : MathF.Min(1, dt * 4);
		void Ease(Stitches s, float want)
		{
			var was = s.Opacity;
			s.Opacity += (want - s.Opacity) * k;
			if (MathF.Abs(s.Opacity - was) > 1e-4f) s.Mat.SetShaderParameter(OpacityName, s.Opacity);
			// Nothing drawn where nothing shows.
			s.Node.Visible = s.Opacity > 0.004f;
		}
		Ease(_route, mode == PathHintMode.Full ? 0.85f : 0.62f);
		Ease(_network, mode == PathHintMode.Full ? 0.28f : 0);
		Ease(_ways, preview >= 0 ? (armed ? 0.95f : 0.7f) : 0);
		if (still != _still)
		{
			_still = still;
			foreach (var s in new[] { _route, _network, _ways }) s.Mat.SetShaderParameter(FlowSpeed, still ? 0 : 0.3f);
		}
		// The crowd's route: worked out again now and then (signposts, links opened).
		var redraw = false;
		if (sim.Tick - _lastTick >= 15 || sim.Tick < _lastTick || _builtMode != mode)
		{
			_lastTick = sim.Tick;
			var (legs, end) = Flow.Crowd(sim);
			var key = $"{mode}|{end}|{string.Join(",", legs.ConvertAll(l => l.Edge * l.Dir))}";
			if (key != _routeKey)
			{
				_routeKey = key;
				_builtMode = mode;
				_routeLegs = legs;
				_routeFalls = end == RouteEnd.Fall;
				redraw = true;
			}
		}
		// Where each way out of the junction under the pointer leads.
		if (preview < 0) hot = -1;
		if (preview != _waysAt || hot != _waysHot || !ReferenceEquals(_routeKey, _waysRoute))
		{
			(_waysAt, _waysHot, _waysRoute) = (preview, hot, _routeKey);
			var traced = DrawWays(sim, preview, hot);
			// The route steps aside where the ways are traced (they say the same, and more).
			if (!traced.SetEquals(_traced))
			{
				_traced = traced;
				redraw = true;
			}
		}
		if (redraw) DrawRoute((mode == PathHintMode.Full ? 1.15f : 1.7f) * MathF.Max(1, _scale * 0.7f));
	}

	List<Leg> _routeLegs = [];
	bool _routeFalls;
	/** The edges a junction's ways are traced along now (the route leaves them to the ways). */
	HashSet<int> _traced = [];

	/** Each way out of junction `at` (-1: none) traced to where it leads; the edges it traced. */
	HashSet<int> DrawWays(PathSim sim, int at, int hot)
	{
		var traced = new HashSet<int>();
		_ways.Begin();
		if (at >= 0)
			foreach (var e in Flow.EdgesAt(at))
			{
				var E = _level.Edges[e];
				if (E.OneWay && E.A != at) continue;
				var (legs, end) = Flow.Route(sim, at, e, true);
				var glow = e == hot ? 1 : hot >= 0 ? 0.15f : 0.45f;
				var d0 = 0f;
				var total = 0f;
				foreach (var l in legs) total += _level.Edges[l.Edge].Length / Q;
				for (var li = 0; li < legs.Count; li++)
				{
					// Traced out to where it turns back (the way back is plain to see).
					if (!Foot.Contains(_level.Edges[legs[li].Edge].Kind) || !traced.Add(legs[li].Edge)) break;
					d0 = Along(legs[li], li == 0 ? 1.6f : 0.3f, d0, (p, yaw, d) => _ways.Put(p + new Vector3(0, 0.01f, 0), yaw, d, end == RouteEnd.Fall && total - d < 4 ? -glow : glow, 1.15f), 0.8f * MathF.Max(1, _scale * 0.7f));
				}
			}
		_ways.End();
		return traced;
	}

	bool _still;

	void DrawRoute(float step)
	{
		var legs = _routeLegs;
		var total = 0f;
		foreach (var l in legs) total += _level.Edges[l.Edge].Length / Q;
		var both = BothWays(legs);
		_route.Begin();
		var at = 0f;
		foreach (var leg in legs)
		{
			var E = _level.Edges[leg.Edge];
			if (!Foot.Contains(E.Kind) || _traced.Contains(leg.Edge))
			{
				at += E.Length / Q;
				continue;
			}
			var two = both.Contains(leg.Edge);
			at = Along(leg, 0.6f, at, (p, yaw, d) => _route.Put(p, yaw, d, _routeFalls && total - d < 5 ? -0.6f : 0, two ? LaneSize : 1), step, two ? Lane : 0);
		}
		_route.End();
	}
}
