using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The Crystal Caverns' kit parts that move or hide (world/grotto.ts, world/crystalDecor.ts): many
 * copies of a part as one MultiMesh per mesh, each copy's numbers in its custom data, the kit's
 * shared cavern materials swapped for their kind in shaders/kit/cavern_moved.gdshader, which moves
 * them. (The web merges the copies and keeps the numbers per vertex; the drawing is the same.)
 */
public sealed class CavernMoves(Vector2 centre)
{
	/** How the copies move (the shader's `motion`). */
	public enum Motion { Hang = 1, Sink = 2, Drift = 3, Fly = 4, Hover = 5 }

	/** The kinds KitLife.BakeCavern gives the kits' materials (the shader's `kind`). */
	static readonly Dictionary<string, int> Kinds = new()
	{
		["cavern_felt"] = 0, ["cavern_gem"] = 1, ["cavern_soft"] = 2, ["cavern_bead"] = 3, ["cavern_fire"] = 4, ["cavern_lamp"] = 5,
	};

	Shader? _shader;
	readonly Dictionary<(int, Motion), ShaderMaterial> _made = [];

	/** The moving stand-in for a kit material (null: it keeps its own). */
	public Material? Restyle(Material src, Motion motion)
	{
		if (!Kinds.TryGetValue(src.ResourceName, out var kind)) return null;
		if (_made.TryGetValue((kind, motion), out var had)) return had;
		_shader ??= GD.Load<Shader>("res://shaders/kit/cavern_moved.gdshader");
		var m = new ShaderMaterial { Shader = _shader, ResourceName = $"{src.ResourceName}_{motion.ToString().ToLowerInvariant()}" };
		m.SetShaderParameter("kind", kind);
		m.SetShaderParameter("motion", (int)motion);
		m.SetShaderParameter("centre", centre);
		_made[(kind, motion)] = m;
		return m;
	}

	/** Copies of `proto` at `at`, each with its numbers `custom`; `bounds`: where they may go (for culling). */
	public Node3D Copies(Node3D proto, IReadOnlyList<Transform3D> at, IReadOnlyList<Color> custom, Motion motion, Aabb? bounds = null)
	{
		var g = new Node3D { Name = proto.Name + "s" };
		foreach (var (src, local, _) in Kits.MeshesOf(proto))
		{
			var mesh = (Mesh)src.Duplicate();
			for (var s = 0; s < mesh.GetSurfaceCount(); s++)
				if (mesh.SurfaceGetMaterial(s) is { } m && Restyle(m, motion) is { } to) mesh.SurfaceSetMaterial(s, to);
			var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = mesh };
			Kits.Fill(mm, at.Count, i => at[i] * local, i => custom[i]);
			var mi = new MultiMeshInstance3D { Multimesh = mm, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
			if (bounds is { } b) mi.CustomAabb = b;
			g.AddChild(mi);
		}
		return g;
	}

	/** three's Quaternion.setFromUnitVectors (its own pick of a turn when the two are opposite). */
	public static Quaternion FromUnitVectors(Vector3 from, Vector3 to)
	{
		var r = (double)from.Dot(to) + 1;
		double x, y, z;
		if (r < 2.220446049250313e-16)
		{
			r = 0;
			if (Math.Abs(from.X) > Math.Abs(from.Z)) (x, y, z) = (-from.Y, from.X, 0);
			else (x, y, z) = (0, -from.Z, from.Y);
		}
		else
		{
			x = from.Y * to.Z - from.Z * to.Y;
			y = from.Z * to.X - from.X * to.Z;
			z = from.X * to.Y - from.Y * to.X;
		}
		var l = Math.Sqrt(x * x + y * y + z * z + r * r);
		return new Quaternion((float)(x / l), (float)(y / l), (float)(z / l), (float)(r / l));
	}
}
