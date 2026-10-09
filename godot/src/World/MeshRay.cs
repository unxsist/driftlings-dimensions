using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * Rays cast at triangles as three.js's Raycaster casts them at meshes (the web's dressing finds
 * the grotto's roof and the island's cliff faces this way): the nearest hit, and its face's normal
 * as three reports it (the face's own normal in the mesh's space, turned by the mesh's transform).
 * A single-sided set is hit only from the front. No physics, so it works while the level loads.
 */
public sealed class MeshRay
{
	readonly List<(Vector3 a, Vector3 b, Vector3 c, Vector3 normal, bool cull)> _tris = [];
	/** Triangles by grid cell (x, z), when a cell size is given: rays then test only their cells. */
	readonly Dictionary<long, List<int>>? _grid;
	readonly float _cell;

	public MeshRay(float cell = 0)
	{
		_cell = cell;
		if (cell > 0) _grid = [];
	}

	public int Count => _tris.Count;

	/**
	 * A Godot mesh at `xf`, single-sided. (Its front faces are found from its vertex normals, as
	 * the importer may have turned the glTF's winding round.)
	 */
	public void AddMesh(Mesh mesh, Transform3D xf)
	{
		for (var s = 0; s < mesh.GetSurfaceCount(); s++)
		{
			var arrays = mesh.SurfaceGetArrays(s);
			var pos = arrays[(int)Mesh.ArrayType.Vertex].AsVector3Array();
			var nor = arrays[(int)Mesh.ArrayType.Normal].AsVector3Array();
			var idx = arrays[(int)Mesh.ArrayType.Index].VariantType == Variant.Type.Nil ? null : arrays[(int)Mesh.ArrayType.Index].AsInt32Array();
			var n = idx?.Length ?? pos.Length;
			// Which way round the faces wind: the way most agree with their vertices' normals.
			var vote = 0;
			for (var i = 0; i + 2 < n; i += 3)
			{
				int i0 = idx?[i] ?? i, i1 = idx?[i + 1] ?? i + 1, i2 = idx?[i + 2] ?? i + 2;
				var g = (pos[i1] - pos[i0]).Cross(pos[i2] - pos[i0]);
				vote += g.Dot(nor[i0] + nor[i1] + nor[i2]) >= 0 ? 1 : -1;
			}
			var flip = vote < 0;
			for (var i = 0; i + 2 < n; i += 3)
			{
				int i0 = idx?[i] ?? i, i1 = idx?[i + 1] ?? i + 1, i2 = idx?[i + 2] ?? i + 2;
				if (flip) (i1, i2) = (i2, i1);
				var local = (pos[i1] - pos[i0]).Cross(pos[i2] - pos[i0]).Normalized();
				Add(xf * pos[i0], xf * pos[i1], xf * pos[i2], (xf.Basis * local).Normalized(), true);
			}
		}
	}

	/** Triangles in world space as they come (a terrain chunk: three's winding), either side hit. */
	public void AddTriangles(float[] positions, int[] indices)
	{
		Vector3 P(int k) => new(positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]);
		for (var i = 0; i + 2 < indices.Length; i += 3)
		{
			Vector3 a = P(indices[i]), b = P(indices[i + 1]), c = P(indices[i + 2]);
			Add(a, b, c, (b - a).Cross(c - a).Normalized(), false);
		}
	}

	long Key(int gx, int gz) => (long)gx * 1_000_003 + gz;

	void Add(Vector3 a, Vector3 b, Vector3 c, Vector3 normal, bool cull)
	{
		var k = _tris.Count;
		_tris.Add((a, b, c, normal, cull));
		if (_grid == null) return;
		int x0 = (int)MathF.Floor(MathF.Min(a.X, MathF.Min(b.X, c.X)) / _cell), x1 = (int)MathF.Floor(MathF.Max(a.X, MathF.Max(b.X, c.X)) / _cell);
		int z0 = (int)MathF.Floor(MathF.Min(a.Z, MathF.Min(b.Z, c.Z)) / _cell), z1 = (int)MathF.Floor(MathF.Max(a.Z, MathF.Max(b.Z, c.Z)) / _cell);
		for (var gx = x0; gx <= x1; gx++)
			for (var gz = z0; gz <= z1; gz++)
			{
				if (!_grid.TryGetValue(Key(gx, gz), out var l)) _grid[Key(gx, gz)] = l = [];
				l.Add(k);
			}
	}

	/**
	 * The nearest hit along the ray within `far` (dir: a unit vector), with the hit face's normal;
	 * null if none. With a grid, `far` must be finite.
	 */
	public (Vector3 point, Vector3 normal)? Cast(Vector3 from, Vector3 dir, float far = float.PositiveInfinity)
	{
		var best = far;
		(Vector3, Vector3)? hit = null;
		void Test(int k)
		{
			var (a, b, c, normal, cull) = _tris[k];
			if (Intersect(from, dir, a, b, c, cull) is { } t && t <= best)
			{
				best = t;
				hit = (from + dir * t, normal);
			}
		}
		if (_grid == null)
		{
			for (var k = 0; k < _tris.Count; k++) Test(k);
			return hit;
		}
		var end = from + dir * far;
		int x0 = (int)MathF.Floor(MathF.Min(from.X, end.X) / _cell), x1 = (int)MathF.Floor(MathF.Max(from.X, end.X) / _cell);
		int z0 = (int)MathF.Floor(MathF.Min(from.Z, end.Z) / _cell), z1 = (int)MathF.Floor(MathF.Max(from.Z, end.Z) / _cell);
		var seen = new HashSet<int>();
		for (var gx = x0; gx <= x1; gx++)
			for (var gz = z0; gz <= z1; gz++)
				if (_grid.TryGetValue(Key(gx, gz), out var l))
					foreach (var k in l)
						if (seen.Add(k)) Test(k);
		return hit;
	}

	/** three's Ray.intersectTriangle: the distance along the ray, or null (from behind, with culling). */
	static float? Intersect(Vector3 o, Vector3 d, Vector3 a, Vector3 b, Vector3 c, bool cull)
	{
		Vector3 e1 = b - a, e2 = c - a, n = e1.Cross(e2);
		var ddn = d.Dot(n);
		float sign;
		if (ddn > 0)
		{
			if (cull) return null;
			sign = 1;
		}
		else if (ddn < 0)
		{
			sign = -1;
			ddn = -ddn;
		}
		else return null;
		var diff = o - a;
		var ddqxe2 = sign * d.Dot(diff.Cross(e2));
		if (ddqxe2 < 0) return null;
		var dde1xq = sign * d.Dot(e1.Cross(diff));
		if (dde1xq < 0) return null;
		if (ddqxe2 + dde1xq > ddn) return null;
		var qdn = -sign * diff.Dot(n);
		if (qdn < 0) return null;
		return qdn / ddn;
	}
}
