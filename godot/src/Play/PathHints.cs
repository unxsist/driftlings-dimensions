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
 * Calm by design: thin thread on the ground, and nothing moves with reduced motion.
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
	string _routeKey = "", _waysKey = "";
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

	/** Marks every `step` units along a leg (from `start` in), each with its heading and distance. */
	float Along(Leg leg, float start, float from, Action<Vector3, float, float> put, float step)
	{
		var E = _level.Edges[leg.Edge];
		var len = E.Length / Q;
		var deck = E.Kind is EdgeKind.Bridge or EdgeKind.Crumble or EdgeKind.Spirit;
		for (var d = start; d < len - 0.35f; d += step)
		{
			var s = leg.Dir > 0 ? d : len - d;
			var p = PathSim.EdgePoint(E, (int)MathF.Round(s * Q));
			var q = PathSim.EdgePoint(E, (int)MathF.Round(Math.Clamp(s + leg.Dir * 0.2f, 0, len) * Q));
			float x = p.X / Q, z = p.Z / Q, py = p.Y / Q;
			var y = (deck ? py : _ground(x, py, z)) + 0.035f;
			put(new Vector3(x, y, z), MathF.Atan2(q.X - p.X, q.Z - p.Z), from + d);
		}
		return from + len;
	}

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
			_routeKey = _waysKey = "";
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
		if (sim.Tick - _lastTick >= 15 || sim.Tick < _lastTick || _builtMode != mode)
		{
			_lastTick = sim.Tick;
			var (legs, end) = Flow.Crowd(sim);
			var key = $"{mode}|{end}|{string.Join(",", legs.ConvertAll(l => l.Edge * l.Dir))}";
			if (key != _routeKey)
			{
				_routeKey = key;
				_builtMode = mode;
				DrawRoute(legs, end == RouteEnd.Fall, (mode == PathHintMode.Full ? 1.15f : 1.7f) * MathF.Max(1, _scale * 0.7f));
			}
		}
		// Where each way out of the junction under the pointer leads.
		var wkey = preview < 0 ? "" : $"{preview}|{hot}|{_routeKey}";
		if (wkey == _waysKey) return;
		_waysKey = wkey;
		_ways.Begin();
		if (preview >= 0)
			foreach (var e in Flow.EdgesAt(preview))
			{
				var E = _level.Edges[e];
				if (E.OneWay && E.A != preview) continue;
				var (legs, end) = Flow.Route(sim, preview, e, true);
				var glow = e == hot ? 1 : hot >= 0 ? 0.15f : 0.45f;
				var at = 0f;
				var total = 0f;
				foreach (var l in legs) total += _level.Edges[l.Edge].Length / Q;
				for (var li = 0; li < legs.Count; li++)
				{
					if (!Foot.Contains(_level.Edges[legs[li].Edge].Kind)) break;
					at = Along(legs[li], li == 0 ? 1.6f : 0.3f, at, (p, yaw, d) => _ways.Put(p + new Vector3(0, 0.01f, 0), yaw, d, end == RouteEnd.Fall && total - d < 4 ? -glow : glow, 1.15f), 0.8f * MathF.Max(1, _scale * 0.7f));
				}
			}
		_ways.End();
	}

	bool _still;

	void DrawRoute(List<Leg> legs, bool falls, float step)
	{
		_route.Begin();
		var at = 0f;
		var total = 0f;
		foreach (var l in legs) total += _level.Edges[l.Edge].Length / Q;
		foreach (var leg in legs)
		{
			var E = _level.Edges[leg.Edge];
			if (!Foot.Contains(E.Kind))
			{
				at += E.Length / Q;
				continue;
			}
			at = Along(leg, 0.6f, at, (p, yaw, d) => _route.Put(p, yaw, d, falls && total - d < 5 ? -0.6f : 0), step);
		}
		_route.End();
	}
}
