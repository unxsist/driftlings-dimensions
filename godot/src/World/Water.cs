using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The level's brooks (path/levelWorld.ts extras, world/water.ts makeStream): each a ribbon along
 * its channel that spills over the island's rim as a waterfall, with mist streaming down it.
 */
public static class Water
{
	public static void Build(Node parent, LevelWorld w)
	{
		foreach (var b in w.Scenery.Brooks)
		{
			if (b.Count < 2) continue;
			var pts = new List<Vector3>();
			foreach (var p in b) pts.Add(new Vector3((float)p.X, (float)p.Y, (float)p.Z));
			// Spill over the edge: a falling ribbon off the island's rim.
			var last = pts[^1];
			var prev = pts[^2];
			var dir = new Vector3(last.X - prev.X, 0, last.Z - prev.Z).Normalized();
			for (var k = 1; k <= 8; k++)
			{
				var q = last + dir * (0.6f + MathF.Sqrt(k) * 0.9f);
				pts.Add(new Vector3(q.X, last.Y - MathF.Pow(k, 1.8f) * 0.45f, q.Z));
			}
			var edgeT = (float)b.Count / pts.Count;
			parent.AddChild(Stream(pts, t => t < edgeT ? 0.95f : 0.95f + (t - edgeT) * 5, edgeT));
			parent.AddChild(new Mist(90, rnd =>
			{
				var k = rnd.NextSingle();
				var q = last + dir * (1.5f + k * 2);
				return new Vector3(q.X, last.Y - k * 12, q.Z);
			}));
		}
	}

	/** A ribbon down a smooth curve through `points`: uv.x across, uv.y along the flow (world units). */
	static MeshInstance3D Stream(List<Vector3> points, Func<float, float> halfWidth, float edgeT)
	{
		var curve = new CatmullRom(points);
		const int N = 260;
		var pos = new Vector3[(N + 1) * 2];
		var nor = new Vector3[(N + 1) * 2];
		var uvs = new Vector2[(N + 1) * 2];
		var idx = new int[N * 6];
		var along = 0f;
		var prev = curve.PointAt(0);
		for (var i = 0; i <= N; i++)
		{
			var t = (float)i / N;
			var p = curve.PointAt(t);
			along += p.DistanceTo(prev);
			prev = p;
			var tan = curve.TangentAt(t);
			var side = new Vector3(-tan.Z, 0, tan.X).Normalized();
			var hw = halfWidth(t);
			pos[i * 2] = new Vector3(p.X - side.X * hw, p.Y, p.Z - side.Z * hw);
			pos[i * 2 + 1] = new Vector3(p.X + side.X * hw, p.Y, p.Z + side.Z * hw);
			nor[i * 2] = nor[i * 2 + 1] = Vector3.Up;
			uvs[i * 2] = new Vector2(0, along);
			uvs[i * 2 + 1] = new Vector2(1, along);
			if (i < N)
			{
				var a = i * 2;
				// (Godot winds front faces the other way round from three.js.)
				idx[i * 6] = a; idx[i * 6 + 1] = a + 1; idx[i * 6 + 2] = a + 2;
				idx[i * 6 + 3] = a + 1; idx[i * 6 + 4] = a + 3; idx[i * 6 + 5] = a + 2;
			}
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos;
		arrays[(int)Mesh.ArrayType.Normal] = nor;
		arrays[(int)Mesh.ArrayType.TexUV] = uvs;
		arrays[(int)Mesh.ArrayType.Index] = idx;
		var mesh = new ArrayMesh();
		mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/water.gdshader"), RenderPriority = 2 };
		mat.SetShaderParameter("edge_t", edgeT);
		mat.SetShaderParameter("total_len", along);
		return new MeshInstance3D { Name = "Brook", Mesh = mesh, MaterialOverride = mat, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
	}
}

/**
 * three.js's CatmullRomCurve3, centripetal, open: a smooth curve through points, walked by arc
 * length (getPointAt, getTangentAt) from a table of 200 lengths, as three's Curve does.
 */
public sealed class CatmullRom
{
	readonly List<Vector3> _p;
	readonly float[] _lengths = new float[201];

	public CatmullRom(List<Vector3> points)
	{
		_p = points;
		var last = Point(0);
		for (var i = 1; i <= 200; i++)
		{
			var q = Point(i / 200f);
			_lengths[i] = _lengths[i - 1] + q.DistanceTo(last);
			last = q;
		}
	}

	/** On the curve at parameter t (0..1, not by length). */
	public Vector3 Point(float t)
	{
		var l = _p.Count;
		var p = (l - 1) * t;
		var i = (int)MathF.Floor(p);
		var weight = p - i;
		if (weight == 0 && i == l - 1)
		{
			i = l - 2;
			weight = 1;
		}
		var p0 = i > 0 ? _p[i - 1] : _p[0] - _p[1] + _p[0];
		var p1 = _p[i];
		var p2 = _p[i + 1];
		var p3 = i + 2 < l ? _p[i + 2] : _p[l - 1] - _p[l - 2] + _p[l - 1];
		var dt0 = MathF.Pow(p0.DistanceSquaredTo(p1), 0.25f);
		var dt1 = MathF.Pow(p1.DistanceSquaredTo(p2), 0.25f);
		var dt2 = MathF.Pow(p2.DistanceSquaredTo(p3), 0.25f);
		if (dt1 < 1e-4f) dt1 = 1;
		if (dt0 < 1e-4f) dt0 = dt1;
		if (dt2 < 1e-4f) dt2 = dt1;
		return new Vector3(
			Calc(p0.X, p1.X, p2.X, p3.X, dt0, dt1, dt2, weight),
			Calc(p0.Y, p1.Y, p2.Y, p3.Y, dt0, dt1, dt2, weight),
			Calc(p0.Z, p1.Z, p2.Z, p3.Z, dt0, dt1, dt2, weight));
	}

	static float Calc(float x0, float x1, float x2, float x3, float dt0, float dt1, float dt2, float t)
	{
		var t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
		var t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
		float c0 = x1, c1 = t1, c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2, c3 = 2 * x1 - 2 * x2 + t1 + t2;
		return c0 + c1 * t + c2 * t * t + c3 * t * t * t;
	}

	/** The parameter at a share u of the curve's length. */
	float UtoT(float u)
	{
		var target = u * _lengths[200];
		int lo = 0, hi = 200;
		while (lo <= hi)
		{
			var mid = (lo + hi) / 2;
			var c = _lengths[mid] - target;
			if (c < 0) lo = mid + 1;
			else if (c > 0) hi = mid - 1;
			else
			{
				hi = mid;
				break;
			}
		}
		var i = Math.Max(0, hi);
		if (_lengths[i] == target || i >= 200) return i / 200f;
		var seg = _lengths[i + 1] - _lengths[i];
		return (i + (target - _lengths[i]) / seg) / 200f;
	}

	public Vector3 PointAt(float u) => Point(UtoT(u));

	public Vector3 TangentAt(float u)
	{
		var t = UtoT(u);
		var a = MathF.Max(0, t - 0.0001f);
		var b = MathF.Min(1, t + 0.0001f);
		return (Point(b) - Point(a)).Normalized();
	}
}
