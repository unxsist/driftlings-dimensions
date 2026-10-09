using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * Instanced grass (apps/game/src/v2/world/grass.ts): blades scattered over the island's grassy
 * triangles, drawn as one MultiMesh, bent by the wind and parted by Driftlings in the shader.
 */
public partial class Grass : MultiMeshInstance3D
{
	const int Segments = 5;
	public const int MaxTramplers = 32;
	/** Blades a square unit at the densest setting (the web's 150 × 1.5); the Meadow draws 1 ÷ 1.5 of it. */
	public const float Densest = 225;
	ShaderMaterial _mat = null!;
	readonly Godot.Collections.Array<Vector4> _feet = [];
	readonly Godot.Collections.Array<Vector4> _holes = [];
	int _holeN;
	/** Where the blades stand (x, y, z), for the flowers to grow among them. */
	public List<Vector3> Roots { get; } = [];

	static ArrayMesh BladeMesh()
	{
		var pos = new List<Vector3>();
		var idx = new List<int>();
		for (var i = 0; i <= Segments; i++)
		{
			var t = (float)i / Segments;
			var w = 0.5f * MathF.Sqrt(1 - t * 0.92f);
			pos.Add(new Vector3(-w, t, 0));
			pos.Add(new Vector3(w, t, 0));
			if (i < Segments)
			{
				var a = i * 2;
				idx.AddRange([a, a + 2, a + 1, a + 1, a + 2, a + 3]);
			}
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos.ToArray();
		arrays[(int)Mesh.ArrayType.Index] = idx.ToArray();
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	/**
	 * Scatter blades over grassy terrain triangles (up-facing, soil), area-weighted, as the web
	 * build does, shuffled so any leading share is spread evenly. Plain C#: it runs off the main
	 * thread while the level loads.
	 */
	public static Plan Scatter(LevelWorld w, float density, Func<float, float, float, bool> exclude, Func<float, float, float> heightScale)
	{
		var blades = new List<float>();
		var shapes = new List<float>();
		uint seed = 12345;
		float Rnd() => (seed = unchecked(seed * 1664525 + 1013904223)) / 4294967296f;
		foreach (var m in w.Chunks)
		{
			float[] P = m.Positions, N = m.Normals, M = m.Mats;
			var I = m.Indices;
			for (var k = 0; k < I.Length; k += 3)
			{
				int a = I[k], b = I[k + 1], c = I[k + 2];
				var ny = (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) / 3;
				var soil = (M[a * 4] + M[b * 4] + M[c * 4]) / 3;
				if (soil < 0.7f || ny < 0.25f) continue;
				var steep = ny < 0.72f;
				if (steep) continue;
				float ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
				float ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
				float vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
				var cx = uy * vz - uz * vy;
				var cy = uz * vx - ux * vz;
				var cz = ux * vy - uy * vx;
				var area = 0.5f * MathF.Sqrt(cx * cx + cy * cy + cz * cz);
				var n = area * density * Mathf.SmoothStep(0.72f, 0.9f, ny);
				while (n > 0)
				{
					if (n < 1 && Rnd() > n) break;
					n -= 1;
					float r1 = Rnd(), r2 = Rnd();
					if (r1 + r2 > 1)
					{
						r1 = 1 - r1;
						r2 = 1 - r2;
					}
					float x = ax + ux * r1 + vx * r2, y = ay + uy * r1 + vy * r2, z = az + uz * r1 + vz * r2;
					if (exclude(x, y, z)) continue;
					var clump = MathF.Sin(x * 0.9f) * MathF.Sin(z * 1.1f) * 0.5f + 0.5f;
					var hs = heightScale(x, z);
					if (hs < 0.08f && Rnd() < 0.7f) continue;
					blades.AddRange([x, y - 0.02f, z, Rnd() * MathF.PI * 2]);
					shapes.AddRange([(0.14f + Rnd() * 0.14f + clump * 0.16f) * MathF.Max(0.2f, hs), 0.08f + Rnd() * 0.05f, 0.1f + Rnd() * 0.3f, Rnd()]);
				}
			}
		}
		// Shuffle (deterministically) so a leading share is spread evenly.
		var total = blades.Count / 4;
		uint s2 = 777;
		float Rnd2() => (s2 = unchecked(s2 * 1664525 + 1013904223)) / 4294967296f;
		for (var i = total - 1; i > 0; i--)
		{
			var j = (int)MathF.Floor(Rnd2() * (i + 1));
			for (var k = 0; k < 4; k++)
			{
				(blades[i * 4 + k], blades[j * 4 + k]) = (blades[j * 4 + k], blades[i * 4 + k]);
				(shapes[i * 4 + k], shapes[j * 4 + k]) = (shapes[j * 4 + k], shapes[i * 4 + k]);
			}
		}
		return new Plan(blades.ToArray(), shapes.ToArray());
	}

	/**
	 * The plan with the bare spots cleared (world/dressing.ts `unbare`): blades there shorter by how
	 * much grows, and most of those that would be next to nothing left out.
	 */
	static Plan Unbare(Plan plan, IReadOnlyList<(float x, float z, float r, float k)> bare)
	{
		var blades = new List<float>(plan.Blades.Length);
		var shapes = new List<float>(plan.Shapes.Length);
		for (var i = 0; i < plan.Total; i++)
		{
			float x = plan.Blades[i * 4], z = plan.Blades[i * 4 + 2];
			var k = 1f;
			foreach (var b in bare) k = MathF.Min(k, MathF.Max(b.k, MathF.Min(1, (MathF.Sqrt((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z)) - b.r) / 0.4f)));
			if (k < 0.08f && (i * 2654435761u >> 16) % 10 < 7) continue;
			for (var c = 0; c < 4; c++)
			{
				blades.Add(plan.Blades[i * 4 + c]);
				shapes.Add(c == 0 && k < 1 ? plan.Shapes[i * 4] * MathF.Max(0.2f, k) : plan.Shapes[i * 4 + c]);
			}
		}
		return new Plan(blades.ToArray(), shapes.ToArray());
	}

	/** Where every blade stands (x, y, z, turn) and its shape, four floats each. */
	public sealed record Plan(float[] Blades, float[] Shapes)
	{
		public int Total => Blades.Length / 4;
	}

	/**
	 * The grass as drawn: `share` of the plan's blades. `bare`: spots the grass keeps off (a village's
	 * pond, a frog's clearing: x, z, radius, and how much still grows there), growing back over 0.4.
	 */
	public static Grass Build(Node parent, LevelWorld w, Plan plan, float share, Vector3 sunDir, IReadOnlyList<(float x, float z, float r, float k)>? bare = null)
	{
		if (bare is { Count: > 0 }) plan = Unbare(plan, bare);
		var (blades, shapes, total) = (plan.Blades, plan.Shapes, plan.Total);
		var count = Math.Min(total, (int)(total * share));
		var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = BladeMesh() };
		var g = new Grass { Name = "Grass", Multimesh = mm, CastShadow = ShadowCastingSetting.Off };
		Kits.Fill(mm, count, i => new Transform3D(Basis.Identity, new Vector3(blades[i * 4], blades[i * 4 + 1], blades[i * 4 + 2])), i => new Color(shapes[i * 4], shapes[i * 4 + 1], shapes[i * 4 + 2], shapes[i * 4 + 3]));
		for (var i = 0; i < total; i++) g.Roots.Add(new Vector3(blades[i * 4], blades[i * 4 + 1], blades[i * 4 + 2]));
		// The blades' bounds: the whole island (the shader moves them from their roots).
		g.CustomAabb = new Aabb(Vector3.Zero, w.Size + new Vector3(0, 10, 0));
		g._mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/grass.gdshader") };
		g._mat.SetShaderParameter("sun_dir", sunDir);
		for (var i = 0; i < MaxTramplers; i++)
		{
			g._feet.Add(new Vector4(0, -999, 0, 0));
			g._holes.Add(new Vector4(0, -999, 0, 0));
		}
		g._mat.SetShaderParameter("tramplers", g._feet);
		g._mat.SetShaderParameter("holes", g._holes);
		g.MaterialOverride = g._mat;
		parent.AddChild(g);
		GD.Print($"[grass] {count} of {total} blades");
		return g;
	}

	/** Where the Driftlings walking are this frame (the buds and butterflies notice them too). */
	public IReadOnlyList<Vector3> Feet { get; private set; } = [];

	/** Others the grass bends round besides the Driftlings (the critters on the ground). */
	public Func<IReadOnlyList<Vector3>, IReadOnlyList<Vector3>>? Also;

	public void SetTramplers(IReadOnlyList<Vector3> feet)
	{
		Feet = feet;
		if (Also != null) feet = Also(feet);
		var n = Math.Min(MaxTramplers, feet.Count);
		for (var i = 0; i < n; i++) _feetNow[i] = new Vector4(feet[i].X, feet[i].Y, feet[i].Z, 1);
		if (n == 0 && _feetShown == 0) return;
		_feetShown = n;
		_mat.SetShaderParameter(Tramplers, _feetNow);
		_mat.SetShaderParameter(TramplerCount, n);
	}
	static readonly StringName Tramplers = "tramplers", TramplerCount = "trampler_count";
	readonly Vector4[] _feetNow = new Vector4[MaxTramplers];
	int _feetShown = -1;

	/** Forget every crater (a restart). */
	public void ClearHoles()
	{
		for (var i = 0; i < MaxTramplers; i++) _holes[i] = new Vector4(0, -999, 0, 0);
		_holeN = 0;
		_mat.SetShaderParameter("holes", _holes);
		_mat.SetShaderParameter("hole_count", 0);
	}

	/** A crater the blades round it fall into. */
	public void AddHole(Vector3 p, float r)
	{
		_holes[_holeN % MaxTramplers] = new Vector4(p.X, p.Y, p.Z, r);
		_holeN++;
		_mat.SetShaderParameter("holes", _holes);
		_mat.SetShaderParameter("hole_count", Math.Min(_holeN, MaxTramplers));
	}
}
