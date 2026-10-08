using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The Blender prop kits (godot/assets/models/<kit>.glb, from apps/game/public/assets by
 * scripts/port/models.mjs): named parts, each with its pivot at the base centre. Loaded once,
 * copied per use (apps/game/src/v2/world/kits.ts).
 */
public static class Kits
{
	static readonly Dictionary<string, Dictionary<string, Node3D>> Cache = [];

	/**
	 * A kit's parts by name. `keepPlaces`: a model whose parts are laid out together (the portal,
	 * the home, the tree) keeps where they stand; a kit's parts each pivot at the origin.
	 */
	public static Dictionary<string, Node3D> Load(string kit, bool keepPlaces = false)
	{
		var key = keepPlaces ? kit + "@placed" : kit;
		if (Cache.TryGetValue(key, out var have)) return have;
		var parts = new Dictionary<string, Node3D>();
		var scene = GD.Load<PackedScene>($"res://assets/models/{kit}.glb");
		if (scene != null)
		{
			var root = scene.Instantiate<Node3D>();
			foreach (var c in root.GetChildren())
			{
				if (c is not Node3D n) continue;
				root.RemoveChild(n);
				Prepare(n, kit);
				// Parts pivot at the origin; marker empties (a windmill's hub) keep where they are.
				if (!keepPlaces && !n.Name.ToString().EndsWith("_hub")) n.Position = Vector3.Zero;
				parts[n.Name] = n;
			}
			root.Free();
		}
		Cache[key] = parts;
		return parts;
	}

	/**
	 * Free every loaded part (they're never in the scene tree, so nothing else would): when a level
	 * closes. Godot objects left in static caches are torn down after the engine at exit, which
	 * crashes the exported build.
	 */
	public static void Release()
	{
		foreach (var (_, parts) in Cache)
			foreach (var (_, p) in parts)
				if (GodotObject.IsInstanceValid(p)) p.Free();
		Cache.Clear();
		Done.Clear();
		KitLife.Release();
	}

	/** A fresh copy of a kit's part, or null if the kit hasn't one. */
	public static Node3D? Part(string kit, string name) => Load(kit).TryGetValue(name, out var p) ? (Node3D)p.Duplicate() : null;

	/** Meshes already made over (a kit can use one mesh in several parts). */
	static readonly HashSet<Mesh> Done = [];

	/**
	 * Shadows on, the baked AO in the vertex colours multiplied in, glowing bits a little hotter;
	 * the living felt and glow put on (KitLife), and the Crystal Caverns' kits baked down to a few
	 * shared materials (KitLife.BakeCavern).
	 */
	static void Prepare(Node n, string kit)
	{
		if (n is MeshInstance3D mi && mi.Mesh is ArrayMesh am)
		{
			mi.CastShadow = GeometryInstance3D.ShadowCastingSetting.On;
			if (Done.Add(am))
			{
				if (kit is "crystal" or "caverns") KitLife.BakeCavern(am);
				for (var s = 0; s < am.GetSurfaceCount(); s++)
				{
					if (am.SurfaceGetMaterial(s) is not StandardMaterial3D m) continue;
					if (KitLife.Liven(m) is { } live)
					{
						am.SurfaceSetMaterial(s, live);
						continue;
					}
					if ((am.SurfaceGetFormat(s) & Mesh.ArrayFormat.FormatColor) != 0) m.VertexColorUseAsAlbedo = true;
					if (m.EmissionEnabled && m.Emission.R + m.Emission.G + m.Emission.B > 0.05f)
					{
						m.EmissionEnergyMultiplier = MathF.Max(m.EmissionEnergyMultiplier, 2.2f);
						KitLife.NoteCap(m);
					}
				}
			}
		}
		foreach (var c in n.GetChildren()) Prepare(c, kit);
	}

	/** Every mesh under a part, with its transform relative to the part. */
	public static List<(Mesh mesh, Transform3D local, Material? over)> MeshesOf(Node3D proto)
	{
		var list = new List<(Mesh, Transform3D, Material?)>();
		void Walk(Node n, Transform3D t)
		{
			var here = n is Node3D n3 && n != proto ? t * n3.Transform : t;
			if (n is MeshInstance3D mi && mi.Mesh != null) list.Add((mi.Mesh, here, mi.MaterialOverride));
			foreach (var c in n.GetChildren()) Walk(c, here);
		}
		Walk(proto, Transform3D.Identity);
		return list;
	}

	/**
	 * A MultiMesh's instances written in one call (its buffer), not one engine call each: thousands
	 * of those are a visible stall at load. `custom` needs the MultiMesh's custom data on.
	 */
	public static void Fill(MultiMesh mm, int count, Func<int, Transform3D> at, Func<int, Color>? custom = null)
	{
		mm.InstanceCount = count;
		var stride = custom != null ? 16 : 12;
		var b = new float[count * stride];
		for (var i = 0; i < count; i++)
		{
			var t = at(i);
			var o = i * stride;
			b[o] = t.Basis.X.X; b[o + 1] = t.Basis.Y.X; b[o + 2] = t.Basis.Z.X; b[o + 3] = t.Origin.X;
			b[o + 4] = t.Basis.X.Y; b[o + 5] = t.Basis.Y.Y; b[o + 6] = t.Basis.Z.Y; b[o + 7] = t.Origin.Y;
			b[o + 8] = t.Basis.X.Z; b[o + 9] = t.Basis.Y.Z; b[o + 10] = t.Basis.Z.Z; b[o + 11] = t.Origin.Z;
			if (custom == null) continue;
			var c = custom(i);
			b[o + 12] = c.R; b[o + 13] = c.G; b[o + 14] = c.B; b[o + 15] = c.A;
		}
		if (count > 0) mm.Buffer = b;
	}

	/**
	 * Many copies of a part, one MultiMesh per mesh in it. `restyle` swaps a surface's material
	 * (null keeps it): the meshes are copied for it, the kit's own stay as they are.
	 */
	public static Node3D Instance(Node3D proto, IReadOnlyList<Transform3D> at, bool shadows, Func<Material, Material?>? restyle = null)
	{
		var g = new Node3D { Name = proto.Name + "s" };
		foreach (var (src, local, over) in MeshesOf(proto))
		{
			var mesh = src;
			if (restyle != null)
			{
				mesh = (Mesh)src.Duplicate();
				for (var s = 0; s < mesh.GetSurfaceCount(); s++)
					if (mesh.SurfaceGetMaterial(s) is { } m && restyle(m) is { } to) mesh.SurfaceSetMaterial(s, to);
			}
			var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = mesh };
			Fill(mm, at.Count, i => at[i] * local);
			g.AddChild(new MultiMeshInstance3D { Multimesh = mm, MaterialOverride = over, CastShadow = shadows ? GeometryInstance3D.ShadowCastingSetting.On : GeometryInstance3D.ShadowCastingSetting.Off });
		}
		return g;
	}

	/** A part's height (its meshes' bounds, y). */
	public static float HeightOf(Node3D proto)
	{
		float lo = float.MaxValue, hi = float.MinValue;
		foreach (var (mesh, local, _) in MeshesOf(proto))
		{
			var b = local * mesh.GetAabb();
			lo = MathF.Min(lo, b.Position.Y);
			hi = MathF.Max(hi, b.End.Y);
		}
		return hi > lo ? hi - lo : 1;
	}
}
