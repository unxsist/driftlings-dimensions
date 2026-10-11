using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.World;

/**
 * Signposts at the junctions (apps/game/src/v2/path/signposts.ts, docs/art/ref/props-attributes.png):
 * a post with a lantern on top beside each junction and one arrow board per way out, each pointing
 * along its path, so a junction reads at a glance. The other lantern spots (the ends, marked spots)
 * get a lantern post. Where they stand is the level's own (`Decor.Lanterns`, from the rules); they
 * come from the Blender kits (props_meadow.py, props_crystal.py). The posts are one draw per mesh;
 * the boards stir in the breeze (still with reduced motion), and the first few lanterns light the
 * ground round them (none on the low tier).
 */
public partial class Signposts : Node3D
{
	const float Q = 1024;
	/** The boards, and each one's place and number on its post (for its creak). */
	readonly List<(MultiMesh mm, Transform3D local)> _boards = [];
	readonly List<(Transform3D at, int k)> _arrows = [];

	/** Captures: `--signposts 0` leaves them out, to compare. */
	static readonly bool Enabled = Main.Args.GetValueOrDefault("signposts") != "0";

	/** The level's signposts and lantern posts, or null (none, or no kit). */
	public static Signposts? Build(Node parent, LevelWorld w, WorldTheme theme, bool lights)
	{
		var spots = w.Scenery.Lanterns;
		if (!Enabled || spots.Count == 0) return null;
		var crystal = theme.Id == "crystal";
		var kit = Kits.Load(crystal ? "crystal" : "meadow");
		if (!kit.TryGetValue(crystal ? "crystal_signpost_post" : "signpost_post", out var post) || !kit.TryGetValue(crystal ? "crystal_signpost_arrow" : "signpost_arrow", out var arrow)) return null;
		kit.TryGetValue("lantern_post", out var lantern);
		var s = new Signposts { Name = "Signposts" };
		parent.AddChild(s);
		var level = w.Level;
		var nodes = w.Gen.Compiled.NodePos;
		var degree = new int[level.Nodes.Length];
		foreach (var e in level.Edges)
		{
			degree[e.A]++;
			degree[e.B]++;
		}
		var top = Kits.HeightOf(post);
		var posts = new List<Transform3D>();
		var lanterns = new List<Transform3D>();
		var lit = 0;
		foreach (var (x0, y0, z0) in spots)
		{
			float x = (float)x0, y = (float)y0, z = (float)z0;
			// Which node is this spot beside?
			int n = -1;
			var best = 3.0;
			for (var k = 0; k < nodes.Length; k++)
			{
				var d = Math.Sqrt((nodes[k].X - x) * (nodes[k].X - x) + (nodes[k].Z - z) * (nodes[k].Z - z));
				if (d < best)
				{
					best = d;
					n = k;
				}
			}
			if (n < 0 || degree[n] < 3)
			{
				if (lantern != null) lanterns.Add(new Transform3D(new Basis(Vector3.Up, (x * 7 + z * 3) % 6.28f), new Vector3(x, y - 0.05f, z)));
				continue;
			}
			posts.Add(new Transform3D(Basis.Identity, new Vector3(x, y - 0.05f, z)));
			// One board per way out (not up the one-way links' far ends).
			var k2 = 0;
			for (var e = 0; e < level.Edges.Length; e++)
			{
				var E = level.Edges[e];
				if (!(E.A == n || (E.B == n && !E.OneWay))) continue;
				var h = Heading(level, e, n);
				s._arrows.Add((new Transform3D(new Basis(Vector3.Up, h - MathF.PI / 2), new Vector3(x, y + top * 0.62f - k2 * 0.3f, z)), k2));
				k2++;
			}
			if (lights && lit < 6)
			{
				s.AddChild(new OmniLight3D { LightColor = new Color(crystal ? "#9fe8ff" : "#ffbf72"), LightEnergy = 2.4f / MathF.PI, OmniRange = 6, OmniAttenuation = 1.6f, Position = new Vector3(x, y + top - 0.25f, z), ShadowEnabled = false });
				lit++;
			}
		}
		if (posts.Count > 0) s.AddChild(Kits.Instance(post, posts, true));
		if (lantern != null && lanterns.Count > 0) s.AddChild(Kits.Instance(lantern, lanterns, true));
		// The boards: one draw per mesh, each board placed (and stirred) by hand.
		foreach (var (mesh, local, over) in Kits.MeshesOf(arrow))
		{
			var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = mesh, InstanceCount = s._arrows.Count };
			s.AddChild(new MultiMeshInstance3D { Name = "Boards", Multimesh = mm, MaterialOverride = over, CastShadow = GeometryInstance3D.ShadowCastingSetting.On });
			s._boards.Add((mm, local));
		}
		s.Creak(0);
		return s;
	}

	/** The heading (radians, 0 = +z) leaving node n along edge e (path/pathView.ts departHeading). */
	static float Heading(PathLevel level, int e, int n)
	{
		var E = level.Edges[e];
		var p = E.Pts;
		var k = p.Length;
		QVec a = E.A == n ? p[0] : p[k - 1], b = E.A == n ? p[Math.Min(k - 1, 4)] : p[Math.Max(0, k - 5)];
		return MathF.Atan2(b.X - a.X, b.Z - a.Z);
	}

	/** A faint creak: the boards stir in the breeze. */
	void Creak(float t)
	{
		foreach (var (mm, local) in _boards)
			for (var i = 0; i < _arrows.Count; i++)
			{
				var (at, k) = _arrows[i];
				mm.SetInstanceTransform(i, at * new Transform3D(new Basis(Vector3.Back, MathF.Sin(t * 0.9f + k * 1.7f) * 0.015f), Vector3.Zero) * local);
			}
	}

	float _t;

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Signposts");
		if (Ui.Settings.Current.Access.ReduceMotion || _arrows.Count == 0) return;
		_t += (float)delta;
		Creak(_t);
	}
}
