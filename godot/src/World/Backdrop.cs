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
	static readonly string[] Heroes = ["fi_castle", "fi_windmill", "fi_forest", "fi_castle", "fi_spire", "fi_windmill", "fi_forest", "fi_castle", "fi_windmill", "fi_temple"];
	static readonly string[] Small = ["fi_hut", "fi_pines", "fi_watch", "fi_rock_tree", "fi_shards", "fi_hut", "fi_shard", "fi_watch", "fi_pines", "fi_shards"];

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

	sealed class Kind
	{
		public Mesh Solid = null!;
		public Mesh? Window;
		public float Depth, Height, Half;
		public float LipAngle;
		public bool HasLip;
		public readonly List<(Transform3D t, Color custom)> At = [];
	}

	ShaderMaterial _solid = null!, _window = null!;

	public static Backdrop Build(Node parent, Vector3 center, Vector3 size, float sceneHaze, float day)
	{
		var b = new Backdrop { Name = "Backdrop" };
		parent.AddChild(b);
		var sea = new MeshInstance3D { Mesh = new PlaneMesh { Size = new Vector2(2200, 2200) }, Position = new Vector3(center.X, -30, center.Z), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		var seaMat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/cloud_sea.gdshader"), RenderPriority = -5 };
		seaMat.SetShaderParameter("centre", new Vector2(center.X, center.Z));
		sea.MaterialOverride = seaMat;
		b.AddChild(sea);

		var shader = GD.Load<Shader>("res://shaders/far_isle.gdshader");
		b._solid = new ShaderMaterial { Shader = shader };
		b._window = new ShaderMaterial { Shader = shader };
		b._window.SetShaderParameter("window", true);
		foreach (var m in new[] { b._solid, b._window })
		{
			m.SetShaderParameter("scene_haze", sceneHaze);
			m.SetShaderParameter("far_flat", 0.45f + 0.5f * day);
		}
		var wg = Mathf.SmoothStep(0.3f, 0.9f, day);
		b._window.SetShaderParameter("window_glow", 1 - wg);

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
			kinds[name] = k;
		}
		var reach = MathF.Sqrt(size.X * size.X + size.Z * size.Z) / 2;
		var ctr = new Vector3(center.X, 2, center.Z);
		uint s1 = 91, s2 = 313;
		float R() => (s1 = unchecked(s1 * 1664525 + 1013904223)) / 4294967296f;
		float Rv() => (s2 = unchecked(s2 * 1664525 + 1013904223)) / 4294967296f;
		float phase = 0;
		void Place(Kind kind, float a, float d, float y, float s)
		{
			var at = new Vector3(ctr.X + MathF.Cos(a) * d, ctr.Y + y, ctr.Z + MathF.Sin(a) * d);
			var facing = MathF.Atan2(-MathF.Sin(a), -MathF.Cos(a));
			phase = (phase + 0.618034f) % 1;
			var yaw = kind.HasLip ? kind.LipAngle - facing + (R() - 0.5f) * 0.9f : R() * MathF.PI * 2;
			float wide = 0.86f + Rv() * 0.32f, tall = 0.88f + Rv() * 0.28f, deep = 0.86f + Rv() * 0.32f;
			var basis = Basis.FromEuler(new Vector3(0, yaw, 0)).Scaled(new Vector3(s * wide, s * tall, s * deep));
			kind.At.Add((new Transform3D(basis, at), new Color(phase, at.Y, s, 0)));
		}
		foreach (var f in Featured)
			if (kinds.TryGetValue(Heroes[f.hero], out var kind)) Place(kind, MathF.Atan2(-MathF.Cos(f.yaw), -MathF.Sin(f.yaw)) + f.off, f.d, f.y, f.s);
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
				Place(kind, a, d, y, s);
			}
		}
		foreach (var (_, kind) in kinds)
		{
			if (kind.At.Count == 0) continue;
			foreach (var (mesh, mat) in new[] { (kind.Solid, b._solid), (kind.Window, b._window) })
			{
				if (mesh == null) continue;
				var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = mesh, InstanceCount = kind.At.Count };
				for (var i = 0; i < kind.At.Count; i++)
				{
					mm.SetInstanceTransform(i, kind.At[i].t);
					mm.SetInstanceCustomData(i, kind.At[i].custom);
				}
				b.AddChild(new MultiMeshInstance3D { Multimesh = mm, MaterialOverride = mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
			}
		}
		return b;
	}
}
