using System;
using System.Collections.Generic;
using Driftlings.Actors;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * The Mushroom Forest's mechanics (apps/game/src/v2/path/linkProps.ts, world/spirit.ts):
 *   spirit bridges: a ribbon of aurora glass over the gap, faint and shimmering until a lantern
 *     wakes it, then firm and glowing; a spirit post on each bank with a glass orb over the path
 *     that brightens with it;
 *   bounce caps: a springy mushroom where the throw begins, squashing as it throws someone;
 *   lantern light: a few warm lights that follow whoever carries a lantern.
 */
public partial class ForestLinks : Node3D
{
	const float Q = 1024;
	/** Real lights for this many lantern-bearers at once (the sim counts more). */
	const int Lights = 4;
	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	sealed class Spirit
	{
		public int Edge;
		public float Lit;
		public ShaderMaterial Glass = null!;
		public StandardMaterial3D Orb = null!;
	}

	readonly List<Spirit> _spirits = [];
	readonly List<(int edge, Node3D cap)> _caps = [];
	float[] _squash = [];
	readonly List<OmniLight3D> _lights = [];
	static readonly StringName Lit = "lit";

	/** The level's forest mechanics, or null if it has none. */
	public static ForestLinks? Build(Node parent, PathLevel level)
	{
		var lanterns = level.Skills.Has(Skill.Lantern);
		var any = lanterns;
		foreach (var E in level.Edges) any |= E.Kind is EdgeKind.Spirit or EdgeKind.Bounce;
		if (!any) return null;
		var f = new ForestLinks { Name = "ForestLinks" };
		parent.AddChild(f);
		for (var e = 0; e < level.Edges.Length; e++)
		{
			var E = level.Edges[e];
			if (E.Kind == EdgeKind.Spirit) f.SpiritBridge(e, E);
			else if (E.Kind == EdgeKind.Bounce && Kits.Part("mushroom", "bounce_mushroom") is { } cap)
			{
				// A squat springy mushroom where the throw begins (held in a group that squashes).
				var g = new Node3D { Name = "BounceCap", Position = V(E.Pts[0]) };
				g.AddChild(cap);
				f.AddChild(g);
				f._caps.Add((e, g));
			}
		}
		f._squash = new float[f._caps.Count];
		if (lanterns)
			for (var k = 0; k < Lights; k++)
			{
				// (Always there, dark until someone carries a lantern: lights coming and going recompile nothing.)
				var l = new OmniLight3D { Name = "LanternLight", LightColor = new Color("#ffcf82"), LightEnergy = 0, OmniRange = 7, OmniAttenuation = 1.6f, ShadowEnabled = false };
				f._lights.Add(l);
				f.AddChild(l);
			}
		return f;
	}

	/** Spirit glass: a ribbon over the gap, faint until a lantern wakes it; posts and orbs at its ends. */
	void SpiritBridge(int e, PathEdge E)
	{
		var pts = new List<Vector3>();
		foreach (var q in E.Pts) pts.Add(V(q));
		var s = new Spirit
		{
			Edge = e,
			Glass = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/spirit_glass.gdshader"), RenderPriority = 2 },
			Orb = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = OrbColour(0) },
		};
		AddChild(new MeshInstance3D { Name = "SpiritGlass", Mesh = Ribbon(pts, 1.5f), MaterialOverride = s.Glass, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		Vector3 a = pts[0], b = pts[^1];
		var side = new Vector3(b.X - a.X, 0, b.Z - a.Z).Normalized();
		var across = new Vector3(-side.Z, 0, side.X);
		var orb = new SphereMesh { Radius = 0.14f, Height = 0.28f, RadialSegments = 12, Rings = 8 };
		foreach (var end in new[] { a, b })
		{
			if (Kits.Part("mushroom", "spirit_post") is { } post)
			{
				post.Position = end + across * 0.95f;
				AddChild(post);
			}
			AddChild(new MeshInstance3D { Mesh = orb, MaterialOverride = s.Orb, Position = end + new Vector3(0, 1.3f, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		}
		_spirits.Add(s);
	}

	/** The orb's glow: #9fe8ff, brighter (past white, for the bloom) the more the glass is lit. */
	static Color OrbColour(float lit)
	{
		var k = lit * 2.5f + 0.6f;
		var c = WorldTheme.Lin("#9fe8ff");
		return new Color(c.R * k, c.G * k, c.B * k).LinearToSrgb();
	}

	/**
	 * A flat ribbon of `width` following a line of points (uv.x along it, one every four units;
	 * uv.y across), a touch over the path.
	 */
	static ArrayMesh Ribbon(List<Vector3> pts, float width)
	{
		var pos = new Vector3[pts.Count * 2];
		var uv = new Vector2[pos.Length];
		var nor = new Vector3[pos.Length];
		var idx = new List<int>();
		var run = 0f;
		for (var k = 0; k < pts.Count; k++)
		{
			Vector3 p = pts[k], q = pts[Math.Min(pts.Count - 1, k + 1)], r = pts[Math.Max(0, k - 1)];
			var d = new Vector3(q.X - r.X, 0, q.Z - r.Z).Normalized();
			var side = new Vector3(-d.Z, 0, d.X) * (width / 2);
			if (k > 0) run += p.DistanceTo(pts[k - 1]);
			pos[k * 2] = p + side + new Vector3(0, 0.02f, 0);
			pos[k * 2 + 1] = p - side + new Vector3(0, 0.02f, 0);
			uv[k * 2] = new Vector2(run / 4, 0);
			uv[k * 2 + 1] = new Vector2(run / 4, 1);
			nor[k * 2] = nor[k * 2 + 1] = Vector3.Up;
			if (k > 0) idx.AddRange([(k - 1) * 2, k * 2, (k - 1) * 2 + 1, (k - 1) * 2 + 1, k * 2, k * 2 + 1]);
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos;
		arrays[(int)Mesh.ArrayType.Normal] = nor;
		arrays[(int)Mesh.ArrayType.TexUV] = uv;
		arrays[(int)Mesh.ArrayType.Index] = idx.ToArray();
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	/** A bounce cap squashes as it throws someone (on the sim's bounce events). */
	public void Bounced(int edge)
	{
		for (var k = 0; k < _caps.Count; k++)
			if (_caps[k].edge == edge) _squash[k] = 1;
	}

	/** Each frame: the glass waking (or fading) with the sim, the caps' squash, the lanterns' light. */
	public void Update(PathSim sim, float dt, float now, bool still, IReadOnlyList<ActorPose> poses)
	{
		foreach (var s in _spirits)
		{
			var want = sim.Open[s.Edge] != 0 ? 1 : 0;
			var lit = s.Lit + (want - s.Lit) * MathF.Min(1, dt * 2);
			if (MathF.Abs(lit - s.Lit) < 1e-4f) continue;
			s.Lit = lit;
			s.Glass.SetShaderParameter(Lit, lit);
			s.Orb.AlbedoColor = OrbColour(lit);
		}
		for (var k = 0; k < _caps.Count; k++)
		{
			_squash[k] *= MathF.Exp(-dt * 6);
			var sq = still ? 0 : MathF.Sin(now * 20) * _squash[k] * 0.25f;
			_caps[k].cap.Scale = new Vector3(1 + sq, 1 - sq * 1.4f, 1 + sq);
		}
		if (_lights.Count == 0) return;
		// Lantern-bearers light their surroundings: the first few, a light each, flickering a little.
		var n = 0;
		for (var i = 0; i < poses.Count && n < _lights.Count; i++)
		{
			var p = poses[i];
			if (!p.Shown || (p.Flags & PathSim.FLAG_LANTERN) == 0) continue;
			var l = _lights[n];
			l.Position = p.Pos + new Vector3(0, 1.2f, 0);
			l.LightEnergy = (3.2f + (still ? 0 : MathF.Sin(now * 9 + n) * 0.25f)) / MathF.PI;
			n++;
		}
		for (var k = n; k < _lights.Count; k++) _lights[k].LightEnergy = 0;
	}
}
