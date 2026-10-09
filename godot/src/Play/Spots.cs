using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Play;

/** Places for the props that belong to a path (apps/game/src/v2/path/spots.ts). */
public static class Spots
{
	const float Q = 1024;

	/** A Q-unit point as a world position. */
	public static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	/**
	 * A spot about `dist` off the path at node k for a prop that belongs to it (a prism pedestal, a
	 * rune stone): clear of every path leaving the node, on firm ground near the path's height, and
	 * leaning toward `toward` (a direction, or zero) when there's a choice. `ground`: the island's
	 * height under (x, z), NaN off it.
	 */
	public static Vector3 BesidePath(PathLevel level, int k, Func<float, float, float> ground, float dist, Vector3 toward = default)
	{
		var n = V(level.Nodes[k].Pos);
		var away = new List<Vector3>();
		foreach (var E in level.Edges)
		{
			if (E.A != k && E.B != k) continue;
			var q = V(PathSim.EdgePoint(E, E.A == k ? Math.Min(E.Length, 600) : Math.Max(0, E.Length - 600)));
			var d = new Vector3(q.X - n.X, 0, q.Z - n.Z);
			// A path straight up or down (a lift, an updraft) has no say.
			if (d.LengthSquared() > 0.01f) away.Add(d.Normalized());
		}
		var best = n;
		var bestScore = float.NegativeInfinity;
		for (var i = 0; i < 24; i++)
		{
			var ang = i / 24f * MathF.Tau;
			var d = new Vector3(MathF.Sin(ang), 0, MathF.Cos(ang));
			var at = n + d * dist;
			var h = ground(at.X, at.Z);
			var clear = 1f;
			if (away.Count > 0)
			{
				clear = float.PositiveInfinity;
				foreach (var w in away) clear = MathF.Min(clear, 1 - w.Dot(d));
			}
			var score = clear * 2 + d.Dot(toward) * 0.6f;
			var firm = !float.IsNaN(h) && MathF.Abs(h - n.Y) <= 0.7f;
			if (!firm) score -= 10;
			if (score > bestScore)
			{
				bestScore = score;
				best = at with { Y = firm ? MathF.Min(n.Y, h) - 0.02f : n.Y };
			}
		}
		return best;
	}

	/** Give this part its own copy of the material called `name` (every one, unset), to dim and brighten on its own. */
	public static List<StandardMaterial3D> OwnGlow(Node3D part, string? name = null)
	{
		var own = new List<StandardMaterial3D>();
		void Walk(Node n)
		{
			if (n is MeshInstance3D mi && mi.Mesh != null)
				for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
				{
					if (mi.Mesh.SurfaceGetMaterial(s) is not StandardMaterial3D m || (name != null && m.ResourceName != name)) continue;
					var c = (StandardMaterial3D)m.Duplicate();
					mi.SetSurfaceOverrideMaterial(s, c);
					own.Add(c);
				}
			foreach (var c in n.GetChildren()) Walk(c);
		}
		Walk(part);
		return own;
	}

	/** Put the same materials on another copy of a part (both glow as one). */
	public static void Share(Node3D part, List<StandardMaterial3D> mats)
	{
		var k = 0;
		void Walk(Node n)
		{
			if (n is MeshInstance3D mi && mi.Mesh != null)
				for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
					if (mats.Count > 0) mi.SetSurfaceOverrideMaterial(s, mats[Math.Min(k++, mats.Count - 1)]);
			foreach (var c in n.GetChildren()) Walk(c);
		}
		Walk(part);
	}

	/**
	 * A little light (the web's LocalLight: colour, intensity, reach, decay), without shadows. three's
	 * intensity ÷ π is Godot's energy; one at nothing is switched off (it costs nothing then).
	 */
	public static OmniLight3D Lamp(string hex, float intensity, float range, float decay, Vector3 at)
	{
		var l = new OmniLight3D { LightColor = new Color(hex), OmniRange = range, OmniAttenuation = decay, Position = at, ShadowEnabled = false };
		Shine(l, intensity);
		return l;
	}

	/** Set a lamp's intensity (three's units). */
	public static void Shine(OmniLight3D l, float intensity)
	{
		l.LightEnergy = intensity / MathF.PI;
		l.Visible = intensity > 0.01f;
	}

	/** Shadows off for everything under a part (things that only glow). */
	public static void NoShadows(Node n)
	{
		if (n is GeometryInstance3D g) g.CastShadow = GeometryInstance3D.ShadowCastingSetting.Off;
		foreach (var c in n.GetChildren()) NoShadows(c);
	}
}
