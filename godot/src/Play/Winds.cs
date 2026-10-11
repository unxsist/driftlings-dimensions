using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * The Cloud Sea's winds (apps/game/src/v2/path/updrafts.ts, and the gusts of path/linkProps.ts):
 *   updrafts: a round wind vent in the ground at the foot, pale ribbons of wind spiralling up from
 *     it along the way the kite-bearers ride, motes rising in it, and a kite post with its
 *     streamers beside the top, so the way up reads from afar;
 *   gusts: pale ribbons of wind streaming across the gap.
 * Every draft's ribbons are one draw, every gust's another. The wind runs on the world's life
 * clock, so it stands still with reduced motion.
 */
public partial class Winds : Node3D
{
	const float Q = 1024;
	/** Where the wind leaves the vent, above its pivot (`vent_hub`). */
	const float VentHub = 0.24f;
	const int Ribbons = 5;
	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	/** Each updraft's line, from the vent up to its top (the motes rise along it). */
	readonly List<Vector3[]> _drafts = [];
	GlowParticles? _motes;
	float[] _life = [];
	int _perDraft;

	/** The level's winds, or null if it has none. */
	public static Winds? Build(Node parent, PathLevel level, Func<float, float, float> ground, AirPaths? air = null)
	{
		var any = false;
		foreach (var E in level.Edges) any |= E.Kind is EdgeKind.Updraft or EdgeKind.Gust;
		if (!any) return null;
		var w = new Winds { Name = "Winds" };
		parent.AddChild(w);
		w.Updrafts(level, ground, air);
		w.Gusts(level);
		return w;
	}

	void Updrafts(PathLevel level, Func<float, float, float> ground, AirPaths? air)
	{
		var ribbons = new List<(ArrayMesh, float)>();
		for (var e = 0; e < level.Edges.Length; e++)
		{
			var E = level.Edges[e];
			if (E.Kind != EdgeKind.Updraft) continue;
			// Along the line the riders are drawn on (AirPaths: up the column, then over).
			var all = new List<Vector3>();
			if (air?.Line(e) is { } line)
				for (var k = 0; k < line.Length; k++)
				{
					if (k % 3 == 0 || k == line.Length - 1) all.Add(line[k]);
				}
			else foreach (var q in E.Pts) all.Add(V(q));
			var a = all[0];
			// The vent sits where the wind leaves the path (a step out from the node, which may hold
			// a lift's pedestal too), and the wind rises from there.
			var k0 = all.FindIndex(p => MathF.Sqrt((p.X - a.X) * (p.X - a.X) + (p.Z - a.Z) * (p.Z - a.Z)) >= 0.9f);
			if (k0 < 0 || all[k0].Y - a.Y > 1.5f) k0 = 0;
			var pts = all.GetRange(k0, all.Count - k0);
			var top = pts[^1];
			var foot = pts[0] with { Y = a.Y };
			// Sharing its foot with a lift (whose pedestal stands on the node): the vent steps aside.
			var shared = false;
			foreach (var o in level.Edges) shared |= o != E && o.Kind == EdgeKind.Lift && (o.A == E.A || o.B == E.A);
			if (shared && k0 == 0)
			{
				var d = new Vector3(top.X - a.X, 0, top.Z - a.Z);
				if (d.LengthSquared() < 0.01f) d = new Vector3(1, 0, 0);
				foot += d.Normalized() * 1.35f;
			}
			pts[0] = foot;
			_drafts.Add([.. pts]);
			// The kite post beside the top, its streamers flying out away from the edge.
			var post = Mechanics.BesidePath(level, E.B, ground, 1.25f);
			var yaw = MathF.Atan2(top.X - post.X, top.Z - post.Z);
			if (Kits.Part("cloud", "updraft_vent") is { } vent)
			{
				vent.Position = foot - new Vector3(0, 0.03f, 0);
				AddChild(vent);
			}
			if (Kits.Part("cloud", "kite_post") is { } kp)
			{
				kp.Position = post;
				kp.Rotation = new Vector3(0, yaw + MathF.PI / 2, 0);
				AddChild(kp);
			}
			// Spiralling ribbons, wider as they rise, from the vent to a little over the top.
			var path = new CatmullRom([.. pts, top + new Vector3(0, 1.2f, 0)]);
			const int n = 48;
			for (var k = 0; k < Ribbons; k++)
			{
				var ring = new List<Vector3>();
				for (var j = 0; j <= n; j++)
				{
					var u = j / (float)n;
					var c = path.PointAt(u);
					var ang = k / (float)Ribbons * MathF.Tau + u * MathF.Tau * 1.2f;
					var r = 0.42f + u * 0.38f + MathF.Sin(u * 9 + k) * 0.05f;
					ring.Add(new Vector3(c.X + MathF.Cos(ang) * r, c.Y + VentHub + MathF.Sin(u * 7 + k * 2) * 0.05f, c.Z + MathF.Sin(ang) * r));
				}
				ribbons.Add((Shapes.Tube(ring, 96, 0.03f + (k % 2) * 0.012f, 4), k));
			}
		}
		if (_drafts.Count == 0) return;
		// Pale wind: dashes running up each ribbon, broken up across the world (#e9f6ff × 1.7).
		var mat = Wind(WorldTheme.Lin("#e9f6ff") * 1.7f, 26, 4.2f, 0, 1, 0.7f, 0.1f, 0.7f, 0.85f);
		AddChild(new MeshInstance3D { Name = "Updrafts", Mesh = Mechanics.Merge(ribbons), MaterialOverride = mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		// Motes rising in each draft (fewer on the low preset).
		_perDraft = Ui.Settings.Current.Graphics.Preset == "low" ? 10 : 26;
		_motes = new GlowParticles(_drafts.Count * _perDraft) { Name = "DraftMotes" };
		_life = new float[_motes.Count];
		var rnd = new Random(23);
		for (var i = 0; i < _life.Length; i++) _life[i] = rnd.NextSingle();
		AddChild(_motes);
	}

	/** Wind: pale ribbons streaming across the gap, each a little apart from the next and faster. */
	void Gusts(PathLevel level)
	{
		var ribbons = new List<(ArrayMesh, float)>();
		foreach (var E in level.Edges)
		{
			if (E.Kind != EdgeKind.Gust) continue;
			var pts = new List<Vector3>();
			foreach (var q in E.Pts) pts.Add(V(q));
			for (var k = 0; k < Ribbons; k++)
			{
				float dy = -0.3f + k * 0.35f, side = (k - 2) * 0.35f;
				var line = new List<Vector3>();
				for (var j = 0; j < pts.Count; j++)
				{
					Vector3 q = pts[Math.Min(pts.Count - 1, j + 1)], r = pts[Math.Max(0, j - 1)];
					var d = new Vector3(q.X - r.X, 0, q.Z - r.Z).Normalized();
					line.Add(pts[j] + new Vector3(-d.Z, 0, d.X) * (side + MathF.Sin(j * 1.3f + k) * 0.15f) + new Vector3(0, dy + 0.6f, 0));
				}
				ribbons.Add((Shapes.Tube(line, 48, 0.055f, 5), k));
			}
		}
		if (ribbons.Count == 0) return;
		// #dff1ff × 1.6, each ribbon's dashes 0.4 faster than the last and offset by its number.
		var mat = Wind(WorldTheme.Lin("#dff1ff") * 1.6f, 14, 3.2f, 0.4f, 0, 0.75f, 0.08f, 1, 1);
		AddChild(new MeshInstance3D { Name = "Gusts", Mesh = Mechanics.Merge(ribbons), MaterialOverride = mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
	}

	static ShaderMaterial Wind(Color colour, float dashes, float speed, float step, float worldly, float dashK, float floorK, float ends, float scale)
	{
		var m = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/wind.gdshader"), RenderPriority = 3 };
		m.SetShaderParameter("colour", new Vector3(colour.R, colour.G, colour.B));
		m.SetShaderParameter("dashes", dashes);
		m.SetShaderParameter("speed", speed);
		m.SetShaderParameter("speed_step", step);
		m.SetShaderParameter("worldly", worldly);
		m.SetShaderParameter("dash_k", dashK);
		m.SetShaderParameter("floor_k", floorK);
		m.SetShaderParameter("ends", ends);
		m.SetShaderParameter("scale", scale);
		return m;
	}

	/** The motes rising up each draft (they hang where they are with reduced motion). */
	public void Update(float dt, bool still)
	{
		if (_motes == null) return;
		var P = _motes.Pos;
		var C = _motes.Col;
		for (var i = 0; i < _motes.Count; i++)
		{
			var pts = _drafts[i / _perDraft];
			if (!still) _life[i] = (_life[i] + dt * 0.32f) % 1;
			var l = _life[i];
			var f = l * (pts.Length - 1);
			var j = (int)MathF.Floor(f);
			var t = f - j;
			Vector3 a = pts[j], b = pts[Math.Min(pts.Length - 1, j + 1)];
			var ang = i * 2.39f + l * 7;
			var r = 0.15f + (i * 0.37f % 0.55f);
			P[i * 4] = a.X + (b.X - a.X) * t + MathF.Cos(ang) * r;
			P[i * 4 + 1] = a.Y + (b.Y - a.Y) * t + VentHub + l * 0.8f;
			P[i * 4 + 2] = a.Z + (b.Z - a.Z) * t + MathF.Sin(ang) * r;
			P[i * 4 + 3] = 0.05f;
			C[i * 4] = 1.6f;
			C[i * 4 + 1] = 1.9f;
			C[i * 4 + 2] = 2.2f;
			C[i * 4 + 3] = MathF.Sin(l * MathF.PI) * 0.6f;
		}
		_motes.Commit();
	}
}
