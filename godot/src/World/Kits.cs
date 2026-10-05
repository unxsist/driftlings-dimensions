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
				Prepare(n);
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
	}

	/** A fresh copy of a kit's part, or null if the kit hasn't one. */
	public static Node3D? Part(string kit, string name) => Load(kit).TryGetValue(name, out var p) ? (Node3D)p.Duplicate() : null;

	/** Shadows on, the baked AO in the vertex colours multiplied in, glowing bits a little hotter. */
	static void Prepare(Node n)
	{
		if (n is MeshInstance3D mi && mi.Mesh != null)
		{
			mi.CastShadow = GeometryInstance3D.ShadowCastingSetting.On;
			for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
			{
				if (mi.Mesh.SurfaceGetMaterial(s) is not StandardMaterial3D m) continue;
				var hasColour = mi.Mesh is ArrayMesh am && (am.SurfaceGetFormat(s) & Mesh.ArrayFormat.FormatColor) != 0;
				if (hasColour) m.VertexColorUseAsAlbedo = true;
				if (m.EmissionEnabled && m.Emission.R + m.Emission.G + m.Emission.B > 0.05f) m.EmissionEnergyMultiplier = MathF.Max(m.EmissionEnergyMultiplier, 2.2f);
			}
		}
		foreach (var c in n.GetChildren()) Prepare(c);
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

	/** Many copies of a part, one MultiMesh per mesh in it. */
	public static Node3D Instance(Node3D proto, IReadOnlyList<Transform3D> at, bool shadows)
	{
		var g = new Node3D { Name = proto.Name + "s" };
		foreach (var (mesh, local, over) in MeshesOf(proto))
		{
			var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = mesh, InstanceCount = at.Count };
			for (var i = 0; i < at.Count; i++) mm.SetInstanceTransform(i, at[i] * local);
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
