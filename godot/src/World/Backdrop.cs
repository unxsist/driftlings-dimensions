using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * Other floating islands far off in the sky, all round the level's island, in layers from just
 * past its edges to the horizon, over a sea of clouds (apps/game/src/v2/world/backdrop.ts,
 * cloudSea.ts). The same seeded layout as the web build, one MultiMesh per kind of island.
 */
public partial class Backdrop : Node3D
{
	/** Which islands float round each open-sky world: the big ones, and the small far ones (the cave has none). */
	static readonly Dictionary<string, (string[] heroes, string[] small)> Pools = new()
	{
		["meadow"] = (["fi_castle", "fi_windmill", "fi_forest", "fi_castle", "fi_spire", "fi_windmill", "fi_forest", "fi_castle", "fi_windmill", "fi_temple"],
			["fi_hut", "fi_pines", "fi_watch", "fi_rock_tree", "fi_shards", "fi_hut", "fi_shard", "fi_watch", "fi_pines", "fi_shards"]),
		// The night forest: dark wooded isles and hamlets under the moon, every window lit.
		["mushroom"] = (["fi_forest", "fi_castle", "fi_spire", "fi_forest", "fi_windmill", "fi_forest", "fi_castle", "fi_spire", "fi_forest", "fi_windmill"],
			["fi_hut", "fi_pines", "fi_watch", "fi_rock_tree", "fi_shards", "fi_hut", "fi_pines", "fi_watch", "fi_shard", "fi_rock_tree"]),
		// The lagoon: palm islets, lighthouse rocks and sandbars, a hut here and there.
		["cove"] = (["fi_lighthouse", "fi_palms", "fi_sandbar", "fi_palms", "fi_forest", "fi_lighthouse", "fi_palms", "fi_sandbar", "fi_palms", "fi_windmill"],
			["fi_hut", "fi_rock_tree", "fi_shards", "fi_palms", "fi_shard", "fi_sandbar", "fi_rock_tree", "fi_shards"]),
		["cloud"] = (["fi_temple", "fi_spire", "fi_castle", "fi_temple", "fi_spire", "fi_windmill", "fi_temple", "fi_castle", "fi_spire", "fi_forest"],
			["fi_watch", "fi_rock_tree", "fi_shards", "fi_pines", "fi_watch", "fi_hut", "fi_shard", "fi_rock_tree", "fi_shards"]),
	};

	/** Each world's recolours of the kit (rock, grass, leaf, wall, roof, accent: colour and how far), and its haze. */
	static readonly Dictionary<string, ((string, float)[] tints, float haze)> Looks = new()
	{
		["meadow"] = ([("#c49a86", 0.15f), ("#94b244", 0), ("#78a640", 0), ("#f6e2bc", 0), ("#c4603e", 0), ("#ffffff", 0)], 0.72f),
		["mushroom"] = ([("#3a3a6a", 0.75f), ("#2a5a5a", 0.7f), ("#245a56", 0.7f), ("#9a8ab8", 0.6f), ("#8a3a8a", 0.55f), ("#5a4a7a", 0.5f)], 0.75f),
		["cove"] = ([("#d88a78", 0.6f), ("#f2d8a4", 0.75f), ("#5fa848", 0.3f), ("#fbeedc", 0.5f), ("#2fb4b0", 0.5f), ("#ffffff", 0)], 0.62f),
		["cloud"] = ([("#ead6bc", 0.7f), ("#b2d47a", 0.45f), ("#8cbc68", 0.3f), ("#fcf8f0", 0.9f), ("#e8bc5c", 0.55f), ("#ffffff", 0)], 0.6f),
	};
	static readonly string[] Surfaces = ["tint_rock", "tint_grass", "tint_leaf", "tint_wall", "tint_roof", "tint_accent"];

	sealed record Layer(int N, float D0, float D1, float Y0, float Y1, float High, float Hero, float H0, float H1, float S0, float S1);
	static readonly Layer[] Layers =
	[
		new(44, 10, 110, -30, -14, 0, 0.3f, 0.85f, 1.1f, 2.2f, 3.2f),
		new(34, 130, 260, -28, -6, 0.1f, 0.6f, 1.3f, 1.75f, 2.6f, 3.6f),
		new(40, 270, 450, -30, -14, 0.2f, 0.35f, 1.5f, 2.0f, 3.0f, 4.2f),
		new(20, 460, 640, -26, 0, 0.5f, 0.3f, 1.8f, 2.3f, 3.4f, 5.0f),
	];
	const float NearTallest = 16;
	static readonly (float yaw, float off, float d, float y, float s, int hero)[] Featured =
	[
		(0.2f, 0.02f, 270, 22, 1.5f, 0), (0.2f, -0.3f, 175, 4, 1.15f, 1), (0.2f, -0.42f, 230, 10, 1.35f, 7),
		(0.2f, 0.2f, 400, 44, 1.8f, 4), (0.2f, -0.12f, 520, 62, 2.1f, 7), (0.2f, 0.36f, 230, 12, 1.3f, 2),
		(0.8f, -0.5f, 150, -22, 1.3f, 3), (0.8f, 0.42f, 175, -20, 1.35f, 2),
	];

	/** One kind of far isle in the kit: its meshes, size, waterfalls, and every place it's put. */
	public sealed class Kind
	{
		public Mesh Solid = null!;
		public Mesh? Window;
		public float Depth, Height, Half;
		public float LipAngle;
		public bool HasLip;
		/** Its waterfalls: where each pours off the lip, and how wide. */
		public readonly List<(Vector3 at, float width)> Falls = [];
		public readonly List<(Transform3D t, Color custom)> At = [];
	}

	ShaderMaterial _solid = null!, _window = null!;
	/** Every far isle placed, for the mist to gather round (FarMist). */
	public readonly List<FarMist.Isle> Isles = [];

	/** A waterfall: a unit sheet hanging from its lip (y 0) down to 1 below, u across, v 1 at the lip. */
	static ArrayMesh FallMesh()
	{
		var a = new Godot.Collections.Array();
		a.Resize((int)Mesh.ArrayType.Max);
		a[(int)Mesh.ArrayType.Vertex] = new Vector3[] { new(-0.5f, 0, 0), new(0.5f, 0, 0), new(0.5f, -1, 0), new(-0.5f, -1, 0) };
		a[(int)Mesh.ArrayType.Normal] = new Vector3[] { Vector3.Back, Vector3.Back, Vector3.Back, Vector3.Back };
		a[(int)Mesh.ArrayType.TexUV] = new Vector2[] { new(0, 1), new(1, 1), new(1, 0), new(0, 0) };
		a[(int)Mesh.ArrayType.Index] = new[] { 0, 1, 2, 0, 2, 3 };
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, a);
		return m;
	}

	/** A world's far-isle materials (solid, windows): its tints, how hazy, how lit the windows. */
	public static (ShaderMaterial solid, ShaderMaterial window) Materials(string world, float sceneHaze, float day, float windowGlow)
	{
		var look = Looks[world];
		var shader = GD.Load<Shader>("res://shaders/far_isle.gdshader");
		var solid = new ShaderMaterial { Shader = shader };
		var window = new ShaderMaterial { Shader = shader };
		window.SetShaderParameter("window", true);
		foreach (var m in new[] { solid, window })
		{
			m.SetShaderParameter("scene_haze", sceneHaze);
			m.SetShaderParameter("far_flat", 0.45f + 0.5f * day);
			m.SetShaderParameter("haze_max", look.haze);
			for (var i = 0; i < Surfaces.Length; i++)
			{
				var c = WorldTheme.Lin(look.tints[i].Item1);
				m.SetShaderParameter(Surfaces[i], new Vector4(c.R, c.G, c.B, look.tints[i].Item2));
			}
		}
		window.SetShaderParameter("window_glow", windowGlow);
		return (solid, window);
	}

	/** The far-isle kit's kinds by name (fresh lists of places each call). */
	public static Dictionary<string, Kind> Kinds()
	{
		var kinds = new Dictionary<string, Kind>();
		var kit = Kits.Load("farisles", true);
		foreach (var (name, node) in kit)
		{
			if (node is not MeshInstance3D mi || name.EndsWith("_window")) continue;
			var aabb = mi.Mesh.GetAabb();
			var k = new Kind
			{
				Solid = mi.Mesh,
				Window = kit.TryGetValue(name + "_window", out var w) && w is MeshInstance3D wm ? wm.Mesh : null,
				Depth = -aabb.Position.Y,
				Height = aabb.End.Y,
				Half = MathF.Max(MathF.Max(-aabb.Position.X, aabb.End.X), MathF.Max(-aabb.Position.Z, aabb.End.Z)),
			};
			if (kit.TryGetValue(name + "_fall0", out var lip))
			{
				k.HasLip = true;
				k.LipAngle = MathF.Atan2(lip.Position.Z, lip.Position.X);
			}
			// (In the kit's order, as the web build reads them.)
			foreach (var (fn, f) in kit)
				if (fn.StartsWith(name + "_fall")) k.Falls.Add((f.Position, f.Scale.X));
			kinds[name] = k;
		}
		return kinds;
	}

	/** Every kind's places as MultiMeshes (solid, windows) under `parent`. */
	public static void Draw(Node parent, Dictionary<string, Kind> kinds, ShaderMaterial solid, ShaderMaterial window)
	{
		foreach (var (_, kind) in kinds)
		{
			if (kind.At.Count == 0) continue;
			foreach (var (mesh, mat) in new[] { (kind.Solid, solid), (kind.Window, window) })
			{
				if (mesh == null) continue;
				var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = mesh };
				Kits.Fill(mm, kind.At.Count, i => kind.At[i].t, i => kind.At[i].custom);
				parent.AddChild(new MultiMeshInstance3D { Multimesh = mm, MaterialOverride = mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
			}
		}
	}

	/** Waterfalls (transform, custom) as one MultiMesh under `parent`. */
	public static void DrawFalls(Node parent, List<(Transform3D t, Color custom)> falls, float sceneHaze, float hazeMax, float day)
	{
		if (falls.Count == 0) return;
		var fallMat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/far_fall.gdshader"), RenderPriority = 3 };
		fallMat.SetShaderParameter("scene_haze", sceneHaze);
		fallMat.SetShaderParameter("haze_max", hazeMax);
		fallMat.SetShaderParameter("far_day", day);
		var fm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = FallMesh() };
		Kits.Fill(fm, falls.Count, i => falls[i].t, i => falls[i].custom);
		parent.AddChild(new MultiMeshInstance3D { Name = "Falls", Multimesh = fm, MaterialOverride = fallMat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, CustomAabb = new Aabb(new Vector3(-1e5f, -1e5f, -1e5f), new Vector3(2e5f, 2e5f, 2e5f)) });
	}

	public static Backdrop Build(Node parent, string world, Vector3 center, Vector3 size, float sceneHaze, float day)
	{
		var b = new Backdrop { Name = "Backdrop" };
		parent.AddChild(b);
		var sea = new MeshInstance3D { Mesh = new PlaneMesh { Size = new Vector2(2200, 2200) }, Position = new Vector3(center.X, -30, center.Z), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		var seaMat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/cloud_sea.gdshader"), RenderPriority = -5 };
		seaMat.SetShaderParameter("centre", new Vector2(center.X, center.Z));
		sea.MaterialOverride = seaMat;
		b.AddChild(sea);

		// The cave floats no far isles.
		if (!Pools.TryGetValue(world, out var pool)) return b;
		var (Heroes, Small) = pool;
		var look = Looks[world];
		(b._solid, b._window) = Materials(world, sceneHaze, day, 1 - Mathf.SmoothStep(0.3f, 0.9f, day));
		var kinds = Kinds();
		var reach = MathF.Sqrt(size.X * size.X + size.Z * size.Z) / 2;
		var ctr = new Vector3(center.X, 2, center.Z);
		uint s1 = 91, s2 = 313;
		float R() => (s1 = unchecked(s1 * 1664525 + 1013904223)) / 4294967296f;
		float Rv() => (s2 = unchecked(s2 * 1664525 + 1013904223)) / 4294967296f;
		float phase = 0;
		var falls = new List<(Transform3D t, Color custom)>();
		void Place(Kind kind, float a, float d, float y, float s, int layer)
		{
			var at = new Vector3(ctr.X + MathF.Cos(a) * d, ctr.Y + y, ctr.Z + MathF.Sin(a) * d);
			var facing = MathF.Atan2(-MathF.Sin(a), -MathF.Cos(a));
			phase = (phase + 0.618034f) % 1;
			var yaw = kind.HasLip ? kind.LipAngle - facing + (R() - 0.5f) * 0.9f : R() * MathF.PI * 2;
			// Its waterfalls: white water down off the lip, square on to the viewer.
			var lens = new List<float>();
			foreach (var _ in kind.Falls) lens.Add(kind.Depth * (1.1f + R() * 0.6f));
			float wide = 0.86f + Rv() * 0.32f, tall = 0.88f + Rv() * 0.28f, deep = 0.86f + Rv() * 0.32f;
			var basis = Basis.FromEuler(new Vector3(0, yaw, 0)).Scaled(new Vector3(s * wide, s * tall, s * deep));
			var isle = new Transform3D(basis, at);
			var custom = new Color(phase, at.Y, s, 0);
			kind.At.Add((isle, custom));
			var ends = new List<Vector3>();
			for (var i = 0; i < kind.Falls.Count; i++)
			{
				var (fa, fw) = kind.Falls[i];
				var turn = MathF.PI / 2 - yaw - facing;
				var local = new Transform3D(Basis.FromEuler(new Vector3(0, turn, 0)).Scaled(new Vector3(fw * 0.75f, lens[i], 1)), fa);
				falls.Add((isle * local, custom));
				ends.Add(isle * new Vector3(fa.X, fa.Y - kind.Depth * 1.3f, fa.Z));
			}
			b.Isles.Add(new FarMist.Isle(at, kind.Half * s * wide, kind.Depth * s * tall, layer, ends, (kind.Falls.Count > 0 ? kind.Falls[0].width : 1) * s * 0.75f));
		}
		foreach (var f in Featured)
			if (kinds.TryGetValue(Heroes[f.hero], out var kind)) Place(kind, MathF.Atan2(-MathF.Cos(f.yaw), -MathF.Sin(f.yaw)) + f.off, f.d, f.y, f.s, -1);
		for (var li = 0; li < Layers.Length; li++)
		{
			var L = Layers[li];
			var turn = li * 1.1f + R() * 0.5f;
			int hi = li * 3, si = li * 2;
			for (var k = 0; k < L.N; k++)
			{
				var hero = R() < L.Hero;
				var name = "";
				Kind? kind = null;
				for (var tries = 0; tries < 12; tries++)
				{
					name = hero ? Heroes[hi++ % Heroes.Length] : Small[si++ % Small.Length];
					kinds.TryGetValue(name, out kind);
					if (kind != null && (li > 0 || kind.Height * (hero ? L.H1 : L.S1) < NearTallest)) break;
					kind = null;
				}
				if (kind == null) continue;
				var a = turn + k * 2.39996f + (R() - 0.5f) * 0.35f;
				var d = (li == 0 ? reach : 0) + L.D0 + R() * (L.D1 - L.D0);
				var high = R() < L.High;
				float y0 = high ? 8 : L.Y0, y1 = high ? 60 : L.Y1;
				var y = y0 + R() * (y1 - y0);
				var s = hero ? L.H0 + R() * (L.H1 - L.H0) : L.S0 + R() * (L.S1 - L.S0);
				if (li == 0 && name.StartsWith("fi_shard")) s *= 0.55f;
				Place(kind, a, d, y, s, li);
			}
		}
		Draw(b, kinds, b._solid, b._window);
		DrawFalls(b, falls, sceneHaze, look.haze, day);
		return b;
	}
}
