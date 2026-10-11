using System;
using System.Collections.Generic;
using Driftlings.World;
using Godot;

namespace Driftlings.Terrain;

/**
 * The island as drawn (apps/game/src/v2/terrain/terrain.ts): the mesher's chunks merged into a
 * few batches by area, in the terrain shader, with the level's path map and root. Batches the
 * cutaway window can reach draw with its twin that opens it (CutAround); every other one solid.
 */
public partial class TerrainView : Node3D
{
	/** World units a batch spans along x and z. */
	const float BatchSize = 16;
	public ShaderMaterial Material { get; private set; } = null!;
	/** The same surface with the cutaway window in it (shaders/terrain_cut.gdshader). */
	ShaderMaterial _cut = null!;
	readonly List<MeshInstance3D> _batches = [];
	/** Each batch's bounds, and those drawing with the window this frame. */
	readonly Dictionary<MeshInstance3D, Aabb> _boxes = [];
	readonly HashSet<MeshInstance3D> _cutting = [];

	public static TerrainView Build(Node parent, LevelWorld w)
	{
		var t = new TerrainView { Name = "Terrain" };
		parent.AddChild(t);
		t.Material = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/terrain.gdshader") };
		t._cut = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/terrain_cut.gdshader") };
		foreach (var m in new[] { t.Material, t._cut })
		{
			m.SetShaderParameter("root_top", w.RootRim);
			m.SetShaderParameter("root_depth", MathF.Max(4, w.RootRim - w.RootBottom));
			m.SetShaderParameter("root_band", w.RootBand);
		}
		t.SetPathMap(w);
		t.Rebuild(w.Chunks, (w.Field.Cx, w.Field.Cy, w.Field.Cz));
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
		var tex = ImageTexture.CreateFromImage(img);
		foreach (var m in new[] { Material, _cut })
		{
			m.SetShaderParameter("path_map", tex);
			m.SetShaderParameter("path_scale", new Vector2(1f / (w.Nx * LevelWorld.G), 1f / (w.Nz * LevelWorld.G)));
		}
	}

	/** Every chunk's current mesh, and the batch each draws in. */
	readonly Dictionary<int, ChunkMesh> _chunks = [];
	readonly Dictionary<(int, int, int), MeshInstance3D> _byBatch = [];
	(int cx, int cy, int cz) _dims;

	/** A chunk's batch: 2×2×2 chunks (as terrain.ts batches them). */
	(int, int, int) BatchOf(int ci)
	{
		var (cx, _, cz) = _dims;
		int x = ci % cx, y = ci / (cx * cz), z = ci / cx % cz;
		return (x / 2, y / 2, z / 2);
	}

	/** Build every batch from the chunks' meshes. */
	public void Rebuild(List<ChunkMesh> chunks, (int, int, int) dims)
	{
		_dims = dims;
		foreach (var b in _batches) b.QueueFree();
		_batches.Clear();
		_boxes.Clear();
		_cutting.Clear();
		_byBatch.Clear();
		_chunks.Clear();
		foreach (var c in chunks) _chunks[c.Index] = c;
		var keys = new HashSet<(int, int, int)>();
		foreach (var c in chunks) keys.Add(BatchOf(c.Index));
		foreach (var k in keys) BuildBatch(k);
	}

	/** Chunks meshed again (a carve, a restart): their batches rebuilt. */
	public void Update(List<ChunkMesh> changed)
	{
		var keys = new HashSet<(int, int, int)>();
		foreach (var c in changed)
		{
			if (c.Indices.Length == 0) _chunks.Remove(c.Index);
			else _chunks[c.Index] = c;
			keys.Add(BatchOf(c.Index));
		}
		foreach (var k in keys) BuildBatch(k);
	}

	void BuildBatch((int, int, int) key)
	{
		if (_byBatch.Remove(key, out var old))
		{
			_batches.Remove(old);
			_boxes.Remove(old);
			_cutting.Remove(old);
			old.QueueFree();
		}
		var list = new List<ChunkMesh>();
		foreach (var (ci, c) in _chunks) if (BatchOf(ci) == key) list.Add(c);
		if (list.Count == 0) return;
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
		_boxes[mi] = mesh.GetAabb();
		_byBatch[key] = mi;
	}

	/** The warm-up: every batch with the window's twin (so it's compiled before play), then as the window has it. */
	public bool Warming;

	/**
	 * Each frame, before drawing (Gfx/Cutaway.cs): the batches the cutaway window can reach (the
	 * tube of `radius` from the camera toward the focus, above the focus) draw with its twin, every
	 * other batch solid. Same picture: a shader that can discard skips early depth, so the island
	 * under the grass isn't all shaded twice.
	 */
	public void CutAround(Vector3 camera, Vector3 focus, float radius, bool on)
	{
		foreach (var mi in _batches)
		{
			var box = _boxes[mi];
			var cut = Warming || (on && box.End.Y > focus.Y + 0.1f && TubeReaches(box, camera, focus, radius + 0.25f));
			if (cut == _cutting.Contains(mi)) continue;
			mi.MaterialOverride = cut ? _cut : null;
			if (cut) _cutting.Add(mi);
			else _cutting.Remove(mi);
		}
	}

	/** Whether the segment from `a` toward `b` (its first 93%) comes within `r` of a box. */
	static bool TubeReaches(Aabb box, Vector3 a, Vector3 b, float r)
	{
		// The distance from a point on the segment to the box is convex along it: a ternary search.
		float lo = 0, hi = 0.93f;
		for (var k = 0; k < 24; k++)
		{
			float m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
			if (Distance(box, a.Lerp(b, m1)) <= Distance(box, a.Lerp(b, m2))) hi = m2;
			else lo = m1;
		}
		return Distance(box, a.Lerp(b, (lo + hi) / 2)) < r;
	}

	static float Distance(Aabb box, Vector3 p) => (p.Clamp(box.Position, box.End) - p).Length();
}
