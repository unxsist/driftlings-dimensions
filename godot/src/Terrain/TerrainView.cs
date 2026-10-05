using System;
using System.Collections.Generic;
using Driftlings.World;
using Godot;

namespace Driftlings.Terrain;

/**
 * The island as drawn (apps/game/src/v2/terrain/terrain.ts): the mesher's chunks merged into a
 * few batches by area, in the terrain shader, with the level's path map and root.
 */
public partial class TerrainView : Node3D
{
	/** World units a batch spans along x and z. */
	const float BatchSize = 16;
	public ShaderMaterial Material { get; private set; } = null!;
	readonly List<MeshInstance3D> _batches = [];
	/** Triangle soup for picking the ground (world space). */
	public Vector3[] Faces { get; private set; } = [];

	public static TerrainView Build(Node parent, LevelWorld w)
	{
		var t = new TerrainView { Name = "Terrain" };
		parent.AddChild(t);
		t.Material = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/terrain.gdshader") };
		t.Material.SetShaderParameter("root_top", w.RootRim);
		t.Material.SetShaderParameter("root_depth", MathF.Max(4, w.RootRim - w.RootBottom));
		t.Material.SetShaderParameter("root_band", w.RootBand);
		t.SetPathMap(w);
		t.Rebuild(w.Chunks);
		return t;
	}

	void SetPathMap(LevelWorld w)
	{
		var px = new byte[w.Nx * w.Nz];
		for (var k = 0; k < px.Length; k++)
		{
			var d = w.PathD[k];
			px[k] = float.IsFinite(d) ? (byte)Math.Min(255, MathF.Round(d / 3 * 255)) : (byte)255;
		}
		var img = Image.CreateFromData(w.Nx, w.Nz, false, Image.Format.R8, px);
		Material.SetShaderParameter("path_map", ImageTexture.CreateFromImage(img));
		Material.SetShaderParameter("path_scale", new Vector2(1f / (w.Nx * LevelWorld.G), 1f / (w.Nz * LevelWorld.G)));
	}

	/** (Re)build the batches from the chunks' meshes. */
	public void Rebuild(List<ChunkMesh> chunks)
	{
		foreach (var b in _batches) b.QueueFree();
		_batches.Clear();
		var groups = new Dictionary<(int, int), List<ChunkMesh>>();
		foreach (var c in chunks)
		{
			if (c.Indices.Length == 0) continue;
			float sx = 0, sz = 0;
			var n = c.Positions.Length / 3;
			for (var v = 0; v < n; v++)
			{
				sx += c.Positions[v * 3];
				sz += c.Positions[v * 3 + 2];
			}
			var key = ((int)MathF.Floor(sx / n / BatchSize), (int)MathF.Floor(sz / n / BatchSize));
			if (!groups.TryGetValue(key, out var list)) groups[key] = list = [];
			list.Add(c);
		}
		var faces = new List<Vector3>();
		foreach (var (_, list) in groups)
		{
			int nv = 0, ni = 0;
			foreach (var c in list)
			{
				nv += c.Positions.Length / 3;
				ni += c.Indices.Length;
			}
			var pos = new Vector3[nv];
			var nor = new Vector3[nv];
			var mats = new float[nv * 4];
			var idx = new int[ni];
			int vo = 0, io = 0;
			foreach (var c in list)
			{
				var n = c.Positions.Length / 3;
				for (var v = 0; v < n; v++)
				{
					pos[vo + v] = new Vector3(c.Positions[v * 3], c.Positions[v * 3 + 1], c.Positions[v * 3 + 2]);
					nor[vo + v] = new Vector3(c.Normals[v * 3], c.Normals[v * 3 + 1], c.Normals[v * 3 + 2]);
				}
				Array.Copy(c.Mats, 0, mats, vo * 4, n * 4);
				// Godot's front faces wind clockwise; the mesher's wind counter-clockwise (three.js).
				for (var i = 0; i < c.Indices.Length; i += 3)
				{
					idx[io + i] = c.Indices[i] + vo;
					idx[io + i + 1] = c.Indices[i + 2] + vo;
					idx[io + i + 2] = c.Indices[i + 1] + vo;
				}
				vo += n;
				io += c.Indices.Length;
			}
			for (var i = 0; i < idx.Length; i++) faces.Add(pos[idx[i]]);
			var arrays = new Godot.Collections.Array();
			arrays.Resize((int)Mesh.ArrayType.Max);
			arrays[(int)Mesh.ArrayType.Vertex] = pos;
			arrays[(int)Mesh.ArrayType.Normal] = nor;
			arrays[(int)Mesh.ArrayType.Custom0] = mats;
			arrays[(int)Mesh.ArrayType.Index] = idx;
			var mesh = new ArrayMesh();
			var fmt = (Mesh.ArrayFormat)((long)Mesh.ArrayCustomFormat.RgbaFloat << (int)Mesh.ArrayFormat.FormatCustom0Shift);
			mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays, null, null, fmt);
			mesh.SurfaceSetMaterial(0, Material);
			var mi = new MeshInstance3D { Mesh = mesh, CastShadow = GeometryInstance3D.ShadowCastingSetting.On };
			AddChild(mi);
			_batches.Add(mi);
		}
		Faces = faces.ToArray();
	}

	/** Where a ray first meets the island (Möller–Trumbore over its triangles), or null. */
	public Vector3? Raycast(Vector3 from, Vector3 dir, float maxDist = 500)
	{
		var best = maxDist;
		Vector3? hit = null;
		var f = Faces;
		for (var i = 0; i < f.Length; i += 3)
		{
			var e1 = f[i + 1] - f[i];
			var e2 = f[i + 2] - f[i];
			var p = dir.Cross(e2);
			var det = e1.Dot(p);
			if (MathF.Abs(det) < 1e-8f) continue;
			var inv = 1 / det;
			var s = from - f[i];
			var u = s.Dot(p) * inv;
			if (u < 0 || u > 1) continue;
			var q = s.Cross(e1);
			var v = dir.Dot(q) * inv;
			if (v < 0 || u + v > 1) continue;
			var t = e2.Dot(q) * inv;
			if (t > 0 && t < best)
			{
				best = t;
				hit = from + dir * t;
			}
		}
		return hit;
	}
}
