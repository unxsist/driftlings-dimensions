using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World.Critters;

/**
 * The critter kit (apps/game/src/v2/world/critters/kit.ts; tools/blender/props_critters.py →
 * critters.glb): every creature baked into one mesh with its colours per vertex, and each vertex
 * told which joint moves it and round which pivot. shaders/critter.gdshader poses the joints from a
 * few numbers per instance, so a whole herd of a kind is one MultiMesh and every kind one shader.
 */
public static class Kit
{
	/** The joints a part can hang on (the Blender parts' `<kind>__<joint>` names). */
	static readonly Dictionary<string, int> Joint = new() { ["body"] = 0, ["head"] = 1, ["wing_l"] = 2, ["wing_r"] = 3, ["leg_f"] = 4, ["leg_b"] = 5, ["tail"] = 6, ["ear_l"] = 7, ["ear_r"] = 8 };

	/** A kind's baked shape, and half its largest extent (for spacing them out). */
	public sealed record Shape(string Name, ArrayMesh Mesh, float Radius);

	static Dictionary<string, Shape>? _kinds;
	static ShaderMaterial? _material;

	/** One material for every critter (felt, posed in the vertex shader). */
	public static ShaderMaterial Material => _material ??= new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/critter.gdshader") };

	/** The kit's kinds by name (baked once; empty if the kit isn't there). */
	public static Dictionary<string, Shape> Kinds
	{
		get
		{
			if (_kinds != null) return _kinds;
			_kinds = [];
			var scene = GD.Load<PackedScene>("res://assets/models/critters.glb");
			if (scene == null) return _kinds;
			var root = scene.Instantiate<Node3D>();
			var kinds = new Dictionary<string, Dictionary<string, Node3D>>();
			foreach (var c in root.GetChildren())
			{
				if (c is not Node3D n) continue;
				var name = n.Name.ToString();
				var cut = name.IndexOf("__", StringComparison.Ordinal);
				var (kind, joint) = cut < 0 ? (name, "body") : (name[..cut], name[(cut + 2)..]);
				if (!Joint.ContainsKey(joint)) continue;
				if (!kinds.TryGetValue(kind, out var parts)) kinds[kind] = parts = [];
				parts[joint] = n;
			}
			foreach (var (kind, parts) in kinds) _kinds[kind] = Bake(kind, parts);
			root.Free();
			return _kinds;
		}
	}

	public static void Release()
	{
		_kinds = null;
		_material = null;
	}

	static float Lum(Color c) => 0.2126f * c.R + 0.7152f * c.G + 0.0722f * c.B;

	/** Every mesh under a node, with its transform relative to the kit's root. */
	static IEnumerable<(MeshInstance3D mi, Transform3D t)> Meshes(Node3D n, Transform3D parent)
	{
		var t = parent * n.Transform;
		if (n is MeshInstance3D mi && mi.Mesh != null) yield return (mi, t);
		foreach (var c in n.GetChildren())
			if (c is Node3D k)
				foreach (var x in Meshes(k, t)) yield return x;
	}

	static Shape Bake(string kind, Dictionary<string, Node3D> parts)
	{
		// Tinted materials ("t_…") take the instance's colour; their own colours set only how light
		// or dark each is next to the kind's main (brightest) one.
		var main = 0f;
		foreach (var n in parts.Values)
			foreach (var (mi, _) in Meshes(n, Transform3D.Identity))
				for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
					if (mi.Mesh.SurfaceGetMaterial(s) is StandardMaterial3D m && m.ResourceName.StartsWith("t_")) main = MathF.Max(main, Lum(m.AlbedoColor.SrgbToLinear()));
		var pos = new List<Vector3>();
		var nor = new List<Vector3>();
		var col = new List<float>();
		var j1 = new List<float>();
		var j2 = new List<float>();
		var idx = new List<int>();
		Vector3 lo = new(float.MaxValue, float.MaxValue, float.MaxValue), hi = -lo;
		foreach (var (joint, node) in parts)
		{
			var pivot = joint == "body" ? Vector3.Zero : node.Position;
			// Ears ride on the head (when there is one).
			var parent = joint is "ear_l" or "ear_r" && parts.ContainsKey("head") ? "head" : "body";
			var ppivot = parent == "head" ? parts["head"].Position : Vector3.Zero;
			foreach (var (mi, t) in Meshes(node, Transform3D.Identity))
			{
				var mesh = mi.Mesh;
				for (var s = 0; s < mesh.GetSurfaceCount(); s++)
				{
					var mat = mi.GetSurfaceOverrideMaterial(s) as StandardMaterial3D ?? mesh.SurfaceGetMaterial(s) as StandardMaterial3D;
					var tinted = mat?.ResourceName.StartsWith("t_") ?? false;
					var albedo = (mat?.AlbedoColor ?? Colors.White).SrgbToLinear();
					var e = mat != null && mat.EmissionEnabled ? mat.Emission.SrgbToLinear() : Colors.Black;
					var glow = MathF.Max(e.R, MathF.Max(e.G, e.B)) * (mat?.EmissionEnergyMultiplier ?? 1);
					var shade = tinted ? Lum(albedo) / (main > 0 ? main : 1) : 1;
					var a = mesh.SurfaceGetArrays(s);
					var P = a[(int)Mesh.ArrayType.Vertex].AsVector3Array();
					var N = a[(int)Mesh.ArrayType.Normal].AsVector3Array();
					var C = a[(int)Mesh.ArrayType.Color].VariantType == Variant.Type.PackedColorArray ? a[(int)Mesh.ArrayType.Color].AsColorArray() : null;
					var I = a[(int)Mesh.ArrayType.Index].VariantType == Variant.Type.PackedInt32Array ? a[(int)Mesh.ArrayType.Index].AsInt32Array() : null;
					var b0 = pos.Count;
					for (var i = 0; i < P.Length; i++)
					{
						var v = t * P[i];
						pos.Add(v);
						nor.Add((t.Basis * N[i]).Normalized());
						lo = lo.Min(v);
						hi = hi.Max(v);
						var ao = C != null && i < C.Length ? C[i].R : 1;
						if (tinted) col.AddRange([shade * ao, shade * ao, shade * ao, glow]);
						else col.AddRange([albedo.R * ao, albedo.G * ao, albedo.B * ao, glow]);
						j1.AddRange([pivot.X, pivot.Y, pivot.Z, Joint[joint] + (tinted ? 32 : 0)]);
						j2.AddRange([ppivot.X, ppivot.Y, ppivot.Z, Joint[parent]]);
					}
					if (I != null)
						foreach (var k in I) idx.Add(b0 + k);
					else
						for (var k = 0; k < P.Length; k++) idx.Add(b0 + k);
				}
			}
		}
		var arr = new Godot.Collections.Array();
		arr.Resize((int)Mesh.ArrayType.Max);
		arr[(int)Mesh.ArrayType.Vertex] = pos.ToArray();
		arr[(int)Mesh.ArrayType.Normal] = nor.ToArray();
		arr[(int)Mesh.ArrayType.Custom0] = col.ToArray();
		arr[(int)Mesh.ArrayType.Custom1] = j1.ToArray();
		arr[(int)Mesh.ArrayType.Custom2] = j2.ToArray();
		arr[(int)Mesh.ArrayType.Index] = idx.ToArray();
		const int rgbaFloat = (int)Mesh.ArrayCustomFormat.RgbaFloat;
		var flags = (Mesh.ArrayFormat)((rgbaFloat << (int)Mesh.ArrayFormat.FormatCustom0Shift) | (rgbaFloat << (int)Mesh.ArrayFormat.FormatCustom1Shift) | (rgbaFloat << (int)Mesh.ArrayFormat.FormatCustom2Shift));
		var am = new ArrayMesh();
		am.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arr, null, null, flags);
		if (lo.X > hi.X) lo = hi = Vector3.Zero;
		return new Shape(kind, am, (hi - lo).Length() / 2);
	}
}
