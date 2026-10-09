using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Play;

/**
 * The junctions, where the guide is played (apps/game/src/v2/path/branchArrows.ts). Faint golden
 * chevrons always show which way each junction sends people by default. With the guide in hand,
 * every junction you could post at breathes a soft ring; bring the pointer near one and it opens
 * into big arrows, one per way out. Click an arrow: a signpost is planted there (glowing until
 * the next walker takes it up as its guide). Click the signpost to pull it up.
 */
public partial class Junctions : Node3D
{
	const float Q = 1024;
	public readonly List<int> Nodes = [];
	sealed class Arrow
	{
		public int Node, Edge;
		public MeshInstance3D Mesh = null!;
		public StandardMaterial3D Mat = null!;
		public Vector3 At;
		public float Show;
	}
	readonly List<Arrow> _arrows = [];
	readonly Dictionary<int, (MeshInstance3D mesh, StandardMaterial3D mat)> _rings = [];
	readonly Dictionary<int, Node3D> _posts = [];
	readonly Dictionary<int, Vector3> _pos = [];
	readonly Node3D _cues = new() { Name = "Cues" };
	/** The default ways' cues shown (when the path hints are off). */
	public bool Cues { set => _cues.Visible = value; }

	/** Where a junction is on screen (null: behind the camera). */
	public Vector2? ScreenOf(Camera3D cam, int node) => _pos.TryGetValue(node, out var p) && !cam.IsPositionBehind(p) ? cam.UnprojectPosition(p) : null;

	/** The junction the pointer is near (within `reach` points on screen: its arrows' reach), or -1. */
	public int Near(Camera3D cam, Vector2 mouse, float reach = 180)
	{
		var best = -1;
		var bestD = reach;
		foreach (var (n, p) in _pos)
		{
			if (cam.IsPositionBehind(p)) continue;
			var d = cam.UnprojectPosition(p).DistanceTo(mouse);
			if (d < bestD)
			{
				bestD = d;
				best = n;
			}
		}
		return best;
	}
	PathLevel _level = null!;

	static ArrayMesh ArrowMesh(float len, float w)
	{
		// A flat chevron-ish arrow pointing +z, lying on the ground.
		Vector2[] o = [new(-w * 0.35f, 0), new(w * 0.35f, 0), new(w * 0.35f, len * 0.55f), new(w, len * 0.55f), new(0, len), new(-w, len * 0.55f), new(-w * 0.35f, len * 0.55f)];
		var tris = Geometry2D.TriangulatePolygon(o);
		var verts = new Vector3[tris.Length];
		for (var i = 0; i < tris.Length; i++) verts[i] = new Vector3(o[tris[i]].X, 0, o[tris[i]].Y);
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = verts;
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	public static Junctions Build(Node parent, PathLevel level)
	{
		var j = new Junctions { Name = "Junctions", _level = level };
		parent.AddChild(j);
		var degree = new Dictionary<int, int>();
		foreach (var e in level.Edges)
		{
			degree[e.A] = degree.GetValueOrDefault(e.A) + 1;
			degree[e.B] = degree.GetValueOrDefault(e.B) + 1;
		}
		foreach (var (n, d) in degree)
			if (d >= 3 && !level.Nodes[n].Exit) j.Nodes.Add(n);
		var big = ArrowMesh(1.15f, 0.62f);
		var small = ArrowMesh(0.55f, 0.32f);
		foreach (var n in j.Nodes)
		{
			var at = V(level.Nodes[n].Pos);
			j._pos[n] = at;
			var ringMat = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = new Color(1, 0.85f, 0.5f, 0), Transparency = BaseMaterial3D.TransparencyEnum.Alpha, BlendMode = BaseMaterial3D.BlendModeEnum.Add, NoDepthTest = false };
			var ring = new MeshInstance3D { Mesh = new TorusMesh { InnerRadius = 1.05f, OuterRadius = 1.2f, Rings = 48, RingSegments = 6 }, MaterialOverride = ringMat, Position = at + new Vector3(0, 0.08f, 0), Scale = new Vector3(1, 0.1f, 1), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
			j.AddChild(ring);
			j._rings[n] = (ring, ringMat);
			foreach (var e in EdgesAt(level, n))
			{
				var E = level.Edges[e];
				var dir = Departing(level, e, n);
				var yaw = MathF.Atan2(dir.X, dir.Z);
				var mat = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = new Color(1, 0.86f, 0.55f, 0), Transparency = BaseMaterial3D.TransparencyEnum.Alpha, CullMode = BaseMaterial3D.CullModeEnum.Disabled, EmissionEnabled = true, Emission = new Color(1, 0.7f, 0.3f), EmissionEnergyMultiplier = 0.6f };
				var pos = at + dir * 1.25f + new Vector3(0, 0.12f, 0);
				var mi = new MeshInstance3D { Mesh = big, MaterialOverride = mat, Position = pos, Rotation = new Vector3(0, yaw, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
				j.AddChild(mi);
				j._arrows.Add(new Arrow { Node = n, Edge = e, Mesh = mi, Mat = mat, At = pos });
			}
		}
		// Default cues: a soft chevron a little way along each default way out (only without path
		// hints, which say it better: play/session.ts showDefaults).
		j.AddChild(j._cues);
		var cue = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = new Color(1, 0.85f, 0.54f, 0.26f), Transparency = BaseMaterial3D.TransparencyEnum.Alpha, BlendMode = BaseMaterial3D.BlendModeEnum.Add, CullMode = BaseMaterial3D.CullModeEnum.Disabled };
		foreach (var (n, map) in level.Defaults)
		{
			var seen = new HashSet<int>();
			foreach (var (_, outE) in map)
			{
				if (!seen.Add(outE)) continue;
				var dir = Departing(level, outE, n);
				for (var k = 0; k < 2; k++)
				{
					var p = V(level.Nodes[n].Pos) + dir * (1.6f + k * 0.55f) + new Vector3(0, 0.1f, 0);
					j._cues.AddChild(new MeshInstance3D { Mesh = small, MaterialOverride = cue, Position = p, Rotation = new Vector3(0, MathF.Atan2(dir.X, dir.Z), 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
				}
			}
		}
		return j;
	}

	static IEnumerable<int> EdgesAt(PathLevel level, int n)
	{
		for (var e = 0; e < level.Edges.Length; e++)
			if (level.Edges[e].A == n || level.Edges[e].B == n) yield return e;
	}

	/** The way an edge leaves node n (flat, normalised): a little way along it. */
	public static Vector3 Departing(PathLevel level, int e, int n)
	{
		var E = level.Edges[e];
		var len = E.Length;
		var fromA = E.A == n;
		var a = V(PathSim.EdgePoint(E, fromA ? 0 : len));
		var b = V(PathSim.EdgePoint(E, fromA ? Math.Min(len, 1536) : Math.Max(0, len - 1536)));
		var d = new Vector3(b.X - a.X, 0, b.Z - a.Z);
		return d.LengthSquared() > 1e-6f ? d.Normalized() : Vector3.Forward;
	}

	/** Where an arrow lies (for a scripted player). */
	public Vector3? ArrowAt(int node, int edge)
	{
		foreach (var a in _arrows) if (a.Node == node && a.Edge == edge) return a.At;
		return null;
	}

	/** A signpost at node n pointing along edge e (glowing while it waits for its guide). */
	public void Post(int n, int e)
	{
		Unpost(n);
		var g = Signpost();
		g.Position = _pos[n];
		var dir = Departing(_level, e, n);
		g.Rotation = new Vector3(0, MathF.Atan2(dir.X, dir.Z) - MathF.PI / 2, 0);
		// Off to the side of the path, so the guide and the walkers pass it.
		g.Position += new Vector3(-dir.Z, 0, dir.X) * 0.9f;
		AddChild(g);
		_posts[n] = g;
	}

	/** A signpost from the Meadow kit: the post, and its arrow on top. */
	static Node3D Signpost()
	{
		var g = new Node3D();
		if (World.Kits.Part("meadow", "signpost_post") is { } post) g.AddChild(post);
		if (World.Kits.Part("meadow", "signpost_arrow") is { } arrow)
		{
			arrow.Position = new Vector3(0, 1.05f, 0);
			g.AddChild(arrow);
		}
		return g;
	}

	/** One of each thing drawn here (an arrow, a ring, a cue, a signpost), for the warm-up. */
	public IEnumerable<Node3D> WarmModels()
	{
		var seen = new HashSet<string>();
		foreach (var c in GetChildren())
			if (c is MeshInstance3D { MaterialOverride: BaseMaterial3D m } mi && seen.Add($"{m.BlendMode}{m.CullMode}{m.EmissionEnabled}"))
			{
				var d = (MeshInstance3D)mi.Duplicate();
				d.Visible = true;
				d.Rotation = Vector3.Zero;
				yield return d;
			}
		yield return Signpost();
	}

	public void Unpost(int n)
	{
		if (_posts.Remove(n, out var g)) g.QueueFree();
	}

	public void Clear()
	{
		foreach (var n in new List<int>(_posts.Keys)) Unpost(n);
	}

	/** What's under the pointer: an arrow (node, edge), a signpost (node, -1), or null. */
	public (int node, int edge)? Pick(Camera3D cam, Vector2 mouse, bool guideInHand)
	{
		if (!guideInHand) return null;
		(int, int)? best = null;
		var bestD = 46f;
		foreach (var a in _arrows)
		{
			if (a.Show < 0.3f || cam.IsPositionBehind(a.At)) continue;
			var d = cam.UnprojectPosition(a.At).DistanceTo(mouse);
			if (d < bestD)
			{
				bestD = d;
				best = (a.Node, a.Edge);
			}
		}
		foreach (var (n, _) in _posts)
		{
			var p = _pos[n] + new Vector3(0, 1, 0);
			if (cam.IsPositionBehind(p)) continue;
			var d = cam.UnprojectPosition(p).DistanceTo(mouse);
			if (d < bestD * 0.8f)
			{
				bestD = d;
				best = (n, -1);
			}
		}
		return best;
	}

	/** Each frame: rings breathe while the guide is in hand, arrows open near the pointer. */
	public void Update(Camera3D cam, Vector2 mouse, bool guideInHand, (int node, int edge)? hot, float now, float dt)
	{
		foreach (var (n, (ring, mat)) in _rings)
		{
			var near = !cam.IsPositionBehind(_pos[n]) && cam.UnprojectPosition(_pos[n]).DistanceTo(mouse) < 180;
			var a = guideInHand ? (near ? 0.15f : 0.35f + 0.15f * MathF.Sin(now * 2.4f)) : 0;
			mat.AlbedoColor = mat.AlbedoColor with { A = a };
		}
		foreach (var a in _arrows)
		{
			var near = guideInHand && !cam.IsPositionBehind(_pos[a.Node]) && cam.UnprojectPosition(_pos[a.Node]).DistanceTo(mouse) < 180;
			a.Show += ((near ? 1 : 0) - a.Show) * MathF.Min(1, dt * 10);
			var isHot = hot is { } h && h.node == a.Node && h.edge == a.Edge;
			a.Mat.AlbedoColor = (isHot ? new Color(1, 0.95f, 0.7f) : new Color(1, 0.84f, 0.5f)) with { A = a.Show * (isHot ? 1 : 0.8f) };
			var s = 1 + (isHot ? 0.15f : 0) + 0.04f * MathF.Sin(now * 5);
			a.Mesh.Scale = Vector3.One * s * (0.6f + 0.4f * a.Show);
			a.Mesh.Visible = a.Show > 0.02f;
		}
	}
}
