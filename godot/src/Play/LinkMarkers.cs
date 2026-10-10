using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Play;

/**
 * Felt markers at the start of every link that asks something of the Driftlings
 * (apps/game/src/v2/path/linkMarkers.ts): a little wooden stake beside the path with a felt badge
 * on top, showing the skill the link needs (the same felt and icon as the skill's disc on the
 * shelf) or the mechanic it is (a drop, a gate, a crumbling bridge…). A drop too high to land
 * from shows the umbrella on warning-coral felt. Badges turn to face the camera and grow a little
 * as it pulls back; a link a skill opens for good loses its marker. Two draws in all.
 */
public partial class LinkMarkers : Node3D
{
	const float Q = 1024;
	/** The atlas: square cells, this many pixels each, this many to a row. */
	const int Cell = 128, Row = 8;
	/** The badge's radius and how high it stands on its stake (world units, before the zoom's scale). */
	const float Disc = 0.34f, Stake = 0.8f;

	/** Links a skill opens for good: once open, their markers go. */
	static readonly HashSet<EdgeKind> Opens = [EdgeKind.Bridge, EdgeKind.Tunnel, EdgeKind.Dig, EdgeKind.Blast, EdgeKind.Spirit];

	/** The mechanics' felt (play/texts.ts MECH_COLOR). */
	static readonly Dictionary<string, string> MechFelt = new()
	{
		["stone-lift"] = "lilac", ["spirit"] = "teal", ["bounce"] = "rose", ["cart"] = "butter", ["gust"] = "sky", ["crumble"] = "lilac", ["gate"] = "butter",
		["light"] = "gold", ["door"] = "lilac", ["rune"] = "teal", ["updraft"] = "sky", ["tide"] = "teal", ["lagoon"] = "sky", ["drop"] = "rose",
	};

	/** Line icons for the mechanics, stitched in cream on their felt (teach/demos.ts MECH_ICON). */
	static readonly Dictionary<string, string> MechIcon = new()
	{
		["drop"] = "<path d=\"M3 7h8v13\"/><path d=\"M16.5 6v10m-3.2-3.2 3.2 3.2 3.2-3.2\"/>",
		["crumble"] = "<path d=\"M2.5 10h7.5l-1 2.2\"/><path d=\"M14 10h7.5\"/><path d=\"M11.5 15l.8 2.6M15.5 13.6l1 1.8M8.3 16.5l-.8 2.8\"/>",
		["gate"] = "<path d=\"M4.5 20V7.5M19.5 20V7.5\"/><path d=\"M4.5 11h15M4.5 16h15M9.5 11v5M14.5 11v5\"/>",
		["stone-lift"] = "<path d=\"M5 17.5h14l-2.2 3H7.2z\"/><path d=\"M12 13.5V4m-3.2 3.2L12 4l3.2 3.2\"/>",
		["cart"] = "<path d=\"M3.5 8.5h17l-2.3 7.5H5.8z\"/><circle cx=\"8.5\" cy=\"19\" r=\"1.7\"/><circle cx=\"15.5\" cy=\"19\" r=\"1.7\"/>",
		["rune"] = "<circle cx=\"12\" cy=\"12\" r=\"8\"/><path d=\"M12 7.6c2.6 0 4.4 1.8 4.4 4.3s-2 3.9-4.3 3.9-3.3-1.4-3.3-3 1.1-2.4 2.6-2.4\"/>",
		["gust"] = "<path d=\"M3 9h10.5a2.8 2.8 0 1 0-2.8-2.8\"/><path d=\"M3 13.5h14.5a2.8 2.8 0 1 1-2.8 2.8\"/><path d=\"M3 18h6\"/>",
		["bounce"] = "<path d=\"M3 20h18\"/><path d=\"M4.5 17c1.6-9 5.4-9 7.5 0 2.1-9 5.9-9 7.5 0\"/>",
		["tide"] = "<path d=\"M3 13.5c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M3 18c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M6 9.5c2-2.4 10-2.4 12 0\"/>",
	};

	static readonly HashSet<string> Skills = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite", "raft"];

	/** What a link asks of a Driftling (or shows it): a skill, or a mechanic. */
	static (string thing, bool danger)? ThingOf(PathEdge E) => E.Kind switch
	{
		EdgeKind.Bridge => ("builder", false),
		EdgeKind.Tunnel => ("basher", false),
		EdgeKind.Dig => ("digger", false),
		EdgeKind.Blast => ("bomber", false),
		EdgeKind.Climb => ("climber", false),
		EdgeKind.Updraft => ("kite", false),
		EdgeKind.Spirit => ("lantern", false),
		EdgeKind.Lagoon => ("raft", false),
		EdgeKind.Gust => ("floater", false),
		EdgeKind.Lift => (E.Power != null ? "prism" : E.Stone ? "stone-lift" : "wisp", false),
		EdgeKind.Door => ("prism", false),
		// A drop too high to land from needs an umbrella (on warning felt); a low one is just a drop.
		EdgeKind.Drop => (E.Drop ?? 0) > PathSim.SPLAT_HEIGHT ? ("floater", true) : ("drop", false),
		EdgeKind.Crumble => ("crumble", false),
		EdgeKind.Gate => ("gate", false),
		EdgeKind.Rune => ("rune", false),
		EdgeKind.Bounce => ("bounce", false),
		EdgeKind.Cart => ("cart", false),
		EdgeKind.Tide => ("tide", false),
		_ => null,
	};

	sealed class Mark
	{
		public int Edge;
		public string Key = "";
		public Vector3 Foot;
		public float Show = 1;
		/** Where its badge is now, and how big. */
		public Vector3 Top;
		public float Size;
	}

	readonly List<Mark> _marks = [];
	PathLevel _level = null!;
	MultiMeshInstance3D _discs = null!, _stakes = null!;
	float[] _discBuf = [], _stakeBuf = [];

	/** `height`: the island's height under (x, z) (NaN off it); `edge`: how far inside its rim (negative inside). */
	public static LinkMarkers Build(Node parent, PathLevel level, Func<float, float, float> height, Func<float, float, float> edge)
	{
		var lm = new LinkMarkers { Name = "LinkMarkers", _level = level };
		for (var e = 0; e < level.Edges.Length; e++)
		{
			var E = level.Edges[e];
			if (ThingOf(E) is not { } what) continue;
			int[] ends = E.OneWay ? [E.A] : [E.A, E.B];
			foreach (var n in ends)
			{
				var atA = n == E.A;
				var p = E.Pts[atA ? 0 : E.Pts.Length - 1];
				var q = E.Pts[atA ? Math.Min(E.Pts.Length - 1, 4) : Math.Max(0, E.Pts.Length - 5)];
				float dx = q.X - p.X, dz = q.Z - p.Z;
				var l = MathF.Sqrt(dx * dx + dz * dz);
				if (l == 0) l = 1;
				dx /= l;
				dz /= l;
				// Beside the path, before the link starts, on open ground: the first of a few spots
				// either side that's on the island at about the path's height, else the path's edge.
				float px = p.X / Q, py = p.Y / Q, pz = p.Z / Q;
				Vector3? foot = null;
				foreach (var (back, side) in new[] { (0.3f, 0.9f), (0.3f, -0.9f), (0.8f, 1.0f), (0.8f, -1.0f), (0f, 1.3f), (0f, -1.3f), (1.2f, 0.7f), (1.2f, -0.7f) })
				{
					float x = px - dx * back + dz * side, z = pz - dz * back - dx * side;
					var h = height(x, z);
					if (float.IsNaN(h) || h < py - 0.6f || h > py + 0.5f || edge(x, z) > -0.4f) continue;
					foot = new Vector3(x, h, z);
					break;
				}
				lm._marks.Add(new Mark { Edge = e, Key = what.thing + (what.danger ? "!" : ""), Foot = foot ?? new Vector3(px - dx * 0.6f + dz * 0.5f, py, pz - dz * 0.6f - dx * 0.5f) });
			}
		}
		parent.AddChild(lm);
		lm.Make();
		return lm;
	}

	/** Every badge painted into one atlas, and the two MultiMeshes. */
	void Make()
	{
		var kinds = new List<string>();
		foreach (var m in _marks) if (!kinds.Contains(m.Key)) kinds.Add(m.Key);
		var rows = Math.Max(1, (kinds.Count + Row - 1) / Row);
		var atlas = Image.CreateEmpty(Cell * Row, Cell * rows, false, Image.Format.Rgba8);
		for (var c = 0; c < kinds.Count; c++)
		{
			var key = kinds[c];
			var danger = key.EndsWith('!');
			var thing = key.TrimEnd('!');
			var skill = Skills.Contains(thing);
			var felt = danger ? "coral" : skill ? Ui.Hud.FeltOf(thing) : MechFelt.GetValueOrDefault(thing, "sky");
			var at = new Vector2I(c % Row * Cell, c / Row * Cell);
			if (Load($"res://ui/kit/disc_{felt}.webp") is { } disc)
			{
				disc.Resize(Cell, Cell, Image.Interpolation.Lanczos);
				atlas.BlendRect(disc, new Rect2I(0, 0, Cell, Cell), at);
			}
			Image? icon = null;
			var s = skill ? 0.74f : 0.56f;
			var size = (int)(Cell * s);
			if (skill) icon = Load($"res://ui/kit/icon_{thing}.webp");
			else if (MechIcon.TryGetValue(thing, out var path))
			{
				icon = new Image();
				var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#fffaf0\" stroke-width=\"2.3\" stroke-linecap=\"round\" stroke-linejoin=\"round\">{path}</svg>";
				if (icon.LoadSvgFromString(svg, size / 24f) != Error.Ok) icon = null;
			}
			if (icon == null) continue;
			icon.Convert(Image.Format.Rgba8);
			icon.Resize(size, size, Image.Interpolation.Lanczos);
			atlas.BlendRect(icon, new Rect2I(0, 0, size, size), at + new Vector2I((Cell - size) / 2, (Cell - size) / 2));
		}
		atlas.GenerateMipmaps();
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/badge.gdshader") };
		mat.SetShaderParameter("atlas", ImageTexture.CreateFromImage(atlas));
		mat.SetShaderParameter("cell", new Vector2(1f / Row, 1f / rows));
		var n = Math.Max(1, _marks.Count);
		var discs = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = Circle(28), InstanceCount = n };
		_discs = new MultiMeshInstance3D { Multimesh = discs, MaterialOverride = mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, CustomAabb = Everywhere };
		var stakes = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = World.Shapes.Cylinder(0.035f, 0.045f, 1), InstanceCount = n };
		_stakes = new MultiMeshInstance3D { Multimesh = stakes, MaterialOverride = new StandardMaterial3D { AlbedoColor = new Color("#7a5232"), Roughness = 0.9f }, CustomAabb = Everywhere };
		_discBuf = new float[n * 16];
		_stakeBuf = new float[n * 12];
		// Each badge's cell in the atlas never changes.
		for (var i = 0; i < _marks.Count; i++)
		{
			var c = kinds.IndexOf(_marks[i].Key);
			_discBuf[i * 16 + 12] = c % Row / (float)Row;
			_discBuf[i * 16 + 13] = c / Row / (float)rows;
		}
		AddChild(_discs);
		AddChild(_stakes);
		Visible = _marks.Count > 0;
	}

	static readonly Aabb Everywhere = new(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f));

	static Image? Load(string path)
	{
		if (GD.Load<Texture2D>(path) is not { } t) return null;
		var img = t.GetImage();
		if (img.IsCompressed()) img.Decompress();
		img.Convert(Image.Format.Rgba8);
		return img;
	}

	/** A disc of radius 1 in the XY plane, facing +z, its uv across it (image rows down). */
	static ArrayMesh Circle(int segments)
	{
		var pos = new Vector3[segments + 1];
		var nor = new Vector3[segments + 1];
		var uv = new Vector2[segments + 1];
		var idx = new int[segments * 3];
		pos[0] = Vector3.Zero;
		uv[0] = new Vector2(0.5f, 0.5f);
		for (var i = 0; i <= segments; i++) nor[i] = Vector3.Back;
		for (var i = 0; i < segments; i++)
		{
			var a = (float)i / segments * MathF.Tau;
			pos[i + 1] = new Vector3(MathF.Cos(a), MathF.Sin(a), 0);
			uv[i + 1] = new Vector2((MathF.Cos(a) + 1) / 2, 1 - (MathF.Sin(a) + 1) / 2);
			idx[i * 3] = 0;
			idx[i * 3 + 1] = i + 1;
			idx[i * 3 + 2] = (i + 1) % segments + 1;
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos;
		arrays[(int)Mesh.ArrayType.Normal] = nor;
		arrays[(int)Mesh.ArrayType.TexUV] = uv;
		arrays[(int)Mesh.ArrayType.Index] = idx;
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	/** Each frame: gone where a link is open for good, turned to the camera, sized for the zoom. */
	public void Update(PathSim sim, Camera3D camera, float dt, bool still, float now)
	{
		if (_marks.Count == 0) return;
		var k = still ? 1 : MathF.Min(1, dt * 5);
		var eye = camera.GlobalPosition;
		for (var i = 0; i < _marks.Count; i++)
		{
			var m = _marks[i];
			var want = Opens.Contains(_level.Edges[m.Edge].Kind) && sim.Open[m.Edge] != 0 ? 0 : 1;
			m.Show += (want - m.Show) * k;
			var s = m.Show * Math.Clamp(eye.DistanceTo(m.Foot + new Vector3(0, Stake, 0)) / 13, 0.85f, 2.3f);
			var top = new Vector3(m.Foot.X, m.Foot.Y + Stake * s, m.Foot.Z);
			(m.Top, m.Size) = (top, Disc * s);
			// Facing the camera (turning only about the upright), with a breath of a sway.
			var face = MathF.Atan2(eye.X - top.X, eye.Z - top.Z);
			var sway = still ? 0 : MathF.Sin(now * 1.3f + i * 1.7f) * 0.05f;
			var b = new Basis(Vector3.Up, face) * new Basis(Vector3.Back, sway) * Basis.FromScale(Vector3.One * Disc * s);
			Write(_discBuf, i * 16, b, top);
			var stake = Basis.FromScale(new Vector3(MathF.Max(0.001f, s), Stake * s + 0.05f, MathF.Max(0.001f, s)));
			Write(_stakeBuf, i * 12, stake, m.Foot + new Vector3(0, -0.05f + (Stake * s + 0.05f) / 2, 0));
		}
		_discs.Multimesh.Buffer = _discBuf;
		_stakes.Multimesh.Buffer = _stakeBuf;
	}

	/** The marker whose badge is under `at` on screen (a little past its rim), or -1. */
	public int Pick(Camera3D cam, Vector2 at)
	{
		if (!Visible) return -1;
		var best = -1;
		var bd = float.MaxValue;
		for (var i = 0; i < _marks.Count; i++)
		{
			var m = _marks[i];
			if (m.Show < 0.5f || cam.IsPositionBehind(m.Top)) continue;
			var c = cam.UnprojectPosition(m.Top);
			var rim = cam.UnprojectPosition(m.Top + cam.GlobalBasis.Y * m.Size);
			var reach = MathF.Max(22, c.DistanceTo(rim) * 1.3f);
			var d = c.DistanceTo(at);
			if (d < reach && d < bd) (best, bd) = (i, d);
		}
		return best;
	}

	/** How many markers there are. */
	public int Count => _marks.Count;

	/** Where marker i's badge tops out, in the world (its tip goes over it). */
	public Vector3 TopOf(int i) => _marks[i].Top + new Vector3(0, _marks[i].Size, 0);

	/** What marker i shows: the skill or mechanic, and whether it warns of a fall. */
	public (string thing, bool danger) ThingAt(int i) => (_marks[i].Key.TrimEnd('!'), _marks[i].Key.EndsWith('!'));

	static void Write(float[] buf, int o, Basis b, Vector3 p)
	{
		buf[o] = b.X.X; buf[o + 1] = b.Y.X; buf[o + 2] = b.Z.X; buf[o + 3] = p.X;
		buf[o + 4] = b.X.Y; buf[o + 5] = b.Y.Y; buf[o + 6] = b.Z.Y; buf[o + 7] = p.Y;
		buf[o + 8] = b.X.Z; buf[o + 9] = b.Y.Z; buf[o + 10] = b.Z.Z; buf[o + 11] = p.Z;
	}
}
