using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * Little meshes made in code, as three.js's geometries make them: tubes along a smooth curve
 * (ropes, vines, rails), flat rings, and plain materials shared by colour.
 */
public static class Shapes
{
	/**
	 * A tube of radius `r` along a smooth curve through `pts` (three's TubeGeometry on a
	 * centripetal Catmull-Rom): `segments` rings of `radial` sides, frames carried along the curve;
	 * uv.x runs along it (0..1), uv.y round it.
	 */
	public static ArrayMesh Tube(List<Vector3> pts, int segments, float r, int radial)
	{
		var curve = new CatmullRom(pts);
		var pos = new List<Vector3>();
		var nor = new List<Vector3>();
		var uv = new List<Vector2>();
		var idx = new List<int>();
		var t0 = curve.TangentAt(0);
		// A first normal at right angles to the tangent, then carried along (parallel transport).
		var n = MathF.Abs(t0.Y) < 0.9f ? t0.Cross(Vector3.Up).Normalized() : t0.Cross(Vector3.Right).Normalized();
		var prevT = t0;
		for (var i = 0; i <= segments; i++)
		{
			var u = (float)i / segments;
			var p = curve.PointAt(u);
			var t = curve.TangentAt(u);
			var axis = prevT.Cross(t);
			if (axis.LengthSquared() > 1e-10f) n = n.Rotated(axis.Normalized(), MathF.Acos(Math.Clamp(prevT.Dot(t), -1, 1)));
			prevT = t;
			var b = t.Cross(n).Normalized();
			for (var j = 0; j <= radial; j++)
			{
				var a = (float)j / radial * MathF.Tau;
				var d = n * MathF.Cos(a) + b * MathF.Sin(a);
				pos.Add(p + d * r);
				nor.Add(d);
				uv.Add(new Vector2(u, (float)j / radial));
			}
		}
		for (var i = 0; i < segments; i++)
			for (var j = 0; j < radial; j++)
			{
				int a = i * (radial + 1) + j, c = a + radial + 1;
				idx.AddRange([a, a + 1, c, c, a + 1, c + 1]);
			}
		return Build(pos.ToArray(), nor.ToArray(), uv.ToArray(), idx.ToArray());
	}

	/** A flat ring in the XZ plane (three's RingGeometry laid down), uv planar across it. */
	public static ArrayMesh Ring(float inner, float outer, int segments)
	{
		var pos = new Vector3[(segments + 1) * 2];
		var nor = new Vector3[pos.Length];
		var uv = new Vector2[pos.Length];
		var idx = new List<int>();
		for (var i = 0; i <= segments; i++)
		{
			var a = (float)i / segments * MathF.Tau;
			float c = MathF.Cos(a), s = MathF.Sin(a);
			for (var k = 0; k < 2; k++)
			{
				var rr = k == 0 ? inner : outer;
				pos[i * 2 + k] = new Vector3(c * rr, 0, s * rr);
				nor[i * 2 + k] = Vector3.Up;
				uv[i * 2 + k] = new Vector2((c * rr / outer + 1) / 2, (s * rr / outer + 1) / 2);
			}
			if (i < segments)
			{
				var o = i * 2;
				idx.AddRange([o, o + 2, o + 1, o + 1, o + 2, o + 3]);
			}
		}
		return Build(pos, nor, uv, idx.ToArray());
	}

	static ArrayMesh Build(Vector3[] pos, Vector3[] nor, Vector2[]? uv, int[] idx)
	{
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos;
		arrays[(int)Mesh.ArrayType.Normal] = nor;
		if (uv != null) arrays[(int)Mesh.ArrayType.TexUV] = uv;
		arrays[(int)Mesh.ArrayType.Index] = idx;
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	/** A cylinder standing on its middle (three's CylinderGeometry: top and bottom radius, height). */
	public static CylinderMesh Cylinder(float top, float bottom, float height, int sides = 6) =>
		new() { TopRadius = top, BottomRadius = bottom, Height = height, RadialSegments = sides, Rings = 1 };
}
