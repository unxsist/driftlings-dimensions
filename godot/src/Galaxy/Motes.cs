using System;
using Godot;

namespace Driftlings.Galaxy;

/**
 * Glowing quads animated on the GPU (apps/game/src/v2/galaxy/atmosphere.ts motes): each world's
 * motes (fireflies, crystal sparkles, spores…), the stars, the comet ring, shooting stars, chimney
 * smoke. One MultiMesh per set; each instance's numbers ride in its transform and colour
 * (shaders/galaxy/motes.gdshaderinc reads them back).
 */
public static class Motes
{
	public enum Motion { Wander, Rise, Fall, Sparkle, Drift, Orbit, Meteor, Smoke }

	public sealed record Set(int Count, Func<int, Func<float>, Vector3> At, (float, float) Size, string[] Colours, Motion Motion,
		float Speed = 1, float Amp = 1, float Alpha = 1, bool Flare = false, bool Additive = true, int Seed = 1, float MeteorSeed = 0);

	static Shader? _add, _mix;

	public static MultiMeshInstance3D Make(Set o)
	{
		long seed = o.Seed;
		float R() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		// (The web build uses the hex values as they are, unconverted: so do we.)
		var cols = Array.ConvertAll(o.Colours, h => new Color(h));
		var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseColors = true, Mesh = new QuadMesh { Size = Vector2.One }, InstanceCount = o.Count };
		var buf = new float[o.Count * 16];
		for (var i = 0; i < o.Count; i++)
		{
			var p = o.At(i, R);
			var size = o.Size.Item1 + R() * (o.Size.Item2 - o.Size.Item1);
			var c = cols[(int)MathF.Floor(R() * cols.Length)];
			var a = o.Alpha * (0.6f + R() * 0.4f);
			float ph = R() * 100, rate = 0.6f + R() * 0.8f, rnd = R(), order = i / (float)o.Count;
			var b = i * 16;
			// Rows of the 3 × 4 transform: basis columns (size, ph, rate) and (rnd, order, 0); the origin.
			buf[b] = size; buf[b + 1] = rnd; buf[b + 2] = 0; buf[b + 3] = p.X;
			buf[b + 4] = ph; buf[b + 5] = order; buf[b + 6] = 0; buf[b + 7] = p.Y;
			buf[b + 8] = rate; buf[b + 9] = 0; buf[b + 10] = 0; buf[b + 11] = p.Z;
			buf[b + 12] = c.R; buf[b + 13] = c.G; buf[b + 14] = c.B; buf[b + 15] = a;
		}
		if (o.Count > 0) mm.Buffer = buf;
		var mat = new ShaderMaterial { Shader = o.Additive ? _add ??= GD.Load<Shader>("res://shaders/galaxy/motes_add.gdshader") : _mix ??= GD.Load<Shader>("res://shaders/galaxy/motes.gdshader"), RenderPriority = 5 };
		mat.SetShaderParameter("motion", (int)o.Motion);
		mat.SetShaderParameter("speed", o.Speed);
		mat.SetShaderParameter("amp", o.Amp);
		mat.SetShaderParameter("flare", o.Flare);
		mat.SetShaderParameter("meteor_seed", o.MeteorSeed);
		return new MultiMeshInstance3D
		{
			Multimesh = mm,
			MaterialOverride = mat,
			CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
			CustomAabb = new Aabb(new Vector3(-1e5f, -1e5f, -1e5f), new Vector3(2e5f, 2e5f, 2e5f)),
		};
	}

	/** Twinkling stars across the upper sky (a few big ones with flares). */
	public static MultiMeshInstance3D[] Stars(float alpha, int n)
	{
		Func<int, Func<float>, Vector3> OnSky(float rad, float lo) => (_, r) =>
		{
			var y = lo + r() * (1 - lo);
			var a = r() * MathF.PI * 2;
			var s = MathF.Sqrt(1 - y * y);
			return new Vector3(MathF.Cos(a) * s * rad, y * rad, MathF.Sin(a) * s * rad);
		};
		string[] tint = ["#fff4dc", "#ffffff", "#dfe8ff", "#5ae0ff", "#ffe0f0"];
		return
		[
			Make(new Set(n, OnSky(1150, 0.06f), (2.2f, 4.5f), tint, Motion.Sparkle, 1.2f, 0, alpha, Seed: 3)),
			Make(new Set((int)MathF.Round(n / 12f), OnSky(1100, 0.12f), (9, 16), tint, Motion.Sparkle, 0.7f, 0, alpha, Flare: true, Seed: 5)),
		];
	}
}
