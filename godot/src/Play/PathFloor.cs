using System;
using System.Collections.Generic;
using Driftlings.Field;
using Driftlings.Sim;
using Driftlings.Terrain;
using Godot;

namespace Driftlings.Play;

/** A slab of ground laid under a path, as the field's plank brush lays it (brush units: 64 a world unit; heading in Q14). */
public readonly record struct Slab(int X, int Y, int Z, int Fx, int Fz, int HalfLen, int HalfW, int HalfH, int Mat);

/**
 * Ground under every path a Driftling walks on its feet (path/pathFloor.ts). Here and there the
 * island as baked has none under a stretch of a path: Lantern Terraces' cave opens out of the cliff
 * right where its path runs, and Coral Crown's beach path crosses a dip of the sea's carve. A
 * walker there could only float over the gap or stop at its rim while the sim walked it on. So a
 * slab of the ground either side is laid under each such stretch, the path's own width, its top
 * just under the path: a terrain edit (only the chunks it touches mesh again), kept through
 * restarts and rewinds (LevelWorld.Lay), and ground the probe stands walkers on. Stretches still
 * inside rock (a tunnel or a wall not yet opened) are left alone. The sim never hears of any of it.
 */
public static class PathFloor
{
	const float Q = 1024;
	/** Brush units: 64 to a world unit. */
	const float B = 64;
	/** A slab's half width (the path's own width, and the walkers' sway), half thickness, and how far its top sits under the path's line. */
	const float HalfW = 0.7f, HalfH = 0.35f, Sink = 0.08f;
	/** How far a slab reaches past the bare stretch into the ground either side, and its longest piece. */
	const float Overlap = 0.45f, Piece = 1;

	/** Captures: `--pathfloor 0` lays none, to compare. */
	public static readonly bool Enabled = Main.Args.GetValueOrDefault("pathfloor") != "0";

	/** The slabs the level's walking paths need (none where the island has ground under them all). */
	public static List<Slab> Of(PathLevel level, GroundProbe probe)
	{
		var slabs = new List<Slab>();
		foreach (var E in level.Edges)
		{
			// Paths walked on the island's own ground (bridges, glass and the tide's bars have their own).
			if (E.Kind is not (EdgeKind.Walk or EdgeKind.Gate or EdgeKind.Door)) continue;
			var n = E.Pts.Length;
			Vector3 At(int k) => new(E.Pts[k].X / Q, E.Pts[k].Y / Q, E.Pts[k].Z / Q);
			// Bare: no ground within reach under the line, and open air over it (not an unopened tunnel).
			var bare = new bool[n];
			for (var k = 0; k < n; k++)
			{
				var p = At(k);
				bare[k] = probe.Floor(p.X, p.Y, p.Z, 0.4f, 0.6f) == null && probe.Density(p.X, p.Y + 0.5f, p.Z) < 0;
			}
			for (var k = 0; k < n; k++)
			{
				if (!bare[k]) continue;
				var j = k;
				while (j + 1 < n && bare[j + 1]) j++;
				// The ground the stretch leaves (its material, for the slab), and how far it runs.
				var g = At(Math.Max(0, k - 1));
				var gf = probe.Floor(g.X, g.Y, g.Z, 0.4f, 0.6f);
				var mat = gf is { } top ? probe.Material(g.X, top - 0.1f, g.Z) : (int)Mat.Soil;
				if (mat is (int)Mat.Air or (int)Mat.Crumble) mat = (int)Mat.Soil;
				float s0 = MathF.Max(0, E.Cum[k] / Q - Overlap), s1 = MathF.Min(E.Cum[n - 1] / Q, E.Cum[j] / Q + Overlap);
				var pieces = Math.Max(1, (int)MathF.Ceiling((s1 - s0) / Piece));
				for (var p = 0; p < pieces; p++)
				{
					Vector3 a = Point(E, s0 + (s1 - s0) * p / pieces), b = Point(E, s0 + (s1 - s0) * (p + 1) / pieces);
					float dx = b.X - a.X, dz = b.Z - a.Z, len = MathF.Sqrt(dx * dx + dz * dz);
					if (len == 0) len = 1;
					var y = MathF.Min(a.Y, b.Y) - Sink;
					slabs.Add(new Slab(
						(int)MathF.Round((a.X + b.X) / 2 * B), (int)MathF.Round((y - HalfH) * B), (int)MathF.Round((a.Z + b.Z) / 2 * B),
						(int)MathF.Round(dx / len * 16384), (int)MathF.Round(dz / len * 16384),
						(int)MathF.Round((len / 2 + 0.15f) * B), (int)MathF.Round(HalfW * B), (int)MathF.Round(HalfH * B), mat));
				}
				k = j;
			}
		}
		return slabs;
	}

	/** The point `s` units along an edge's samples (world units). */
	static Vector3 Point(PathEdge E, float s)
	{
		var want = s * Q;
		var k = 1;
		while (k < E.Cum.Length - 1 && E.Cum[k] < want) k++;
		float c0 = E.Cum[k - 1], c1 = E.Cum[k];
		var t = c1 > c0 ? Math.Clamp((want - c0) / (c1 - c0), 0, 1) : 0;
		QVec p = E.Pts[k - 1], q = E.Pts[k];
		return new Vector3((p.X + (q.X - p.X) * t) / Q, (p.Y + (q.Y - p.Y) * t) / Q, (p.Z + (q.Z - p.Z) * t) / Q);
	}
}
