using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Driftlings.Terrain;
using Godot;

namespace Driftlings.Play;

/**
 * The drawn line of a Driftling's trip along a link that leaves the ground (path/airPaths.ts): off
 * a cliff, up a lift, an updraft or a climbing rope, over a bounce cap, across a gust. The sim's own
 * line (a curve between its two ends) knows nothing of the rock it passes, so a floater would sink
 * into the cliff under the lip and a lift rider would rise through the edge of the ledge it's going
 * to. Each such link's line is reshaped once, when the level starts, from where the island is solid
 * (a GroundProbe):
 *   - off a lip: out past the cliff's face before falling, then down clear of it;
 *   - up a face: up clear of it (a climber with its hands on it), over the top only once above the
 *     lip, then onto the ledge;
 *   - across a gust: over the banks rather than through them.
 * Both ends stay where the sim's are, and a Driftling is drawn at the same share of the line as it
 * is of the sim's, so the timing is the sim's own. Only the drawing changes.
 */
public sealed class AirPaths
{
	const float Q = 1024;
	/** A body's half-depth: how far its middle keeps from a rock face; its half-width, beside one. */
	const float R = 0.3f, Side = 0.22f;
	/** Heights up the body (from the feet) that must stay out of the rock. */
	static readonly float[] Body = [0.12f, 0.5f, 0.9f];
	/** Each edge's shaped line (world units), or null where its walkers stay on the ground. */
	readonly Vector3[]?[] _lines;
	readonly PathLevel _level;

	/** Links whose walkers leave the ground for a while. */
	static bool Leaves(EdgeKind k) => k is EdgeKind.Drop or EdgeKind.Lift or EdgeKind.Updraft or EdgeKind.Climb or EdgeKind.Bounce or EdgeKind.Gust;

	/** Off the ground on its link (a fall, a lift, a climb…): drawn along the link's shaped line. */
	public static bool Flying(LState st) => st is LState.Fall or LState.Float or LState.Lift or LState.Climb or LState.Bounce or LState.Glide or LState.Soar;

	/** Captures: `--airpaths 0` keeps the sim's own lines, to compare. */
	public static readonly bool Enabled = Main.Args.GetValueOrDefault("airpaths") != "0";

	public AirPaths(PathLevel level, GroundProbe probe)
	{
		_level = level;
		_lines = new Vector3[]?[level.Edges.Length];
		for (var e = 0; e < level.Edges.Length; e++)
			if (Leaves(level.Edges[e].Kind)) _lines[e] = Shape(level.Edges[e], probe);
	}

	/** Whether edge e's walkers are drawn along a shaped line. */
	public bool Has(int e) => e >= 0 && e < _lines.Length && _lines[e] != null;

	/** Edge e's drawn line (world units), for the props drawn along it (ropes, columns of light, wind). */
	public Vector3[]? Line(int e) => e >= 0 && e < _lines.Length ? _lines[e] : null;

	/** The drawn point `s` (Q) along edge e, or null where it isn't shaped. */
	public Vector3? At(int e, int s)
	{
		if (Line(e) is not { } L) return null;
		var n = L.Length;
		var len = _level.Edges[e].Length;
		var f = Math.Clamp(len > 0 ? s / (float)len : 0, 0, 1) * (n - 1);
		var k = Math.Min(n - 2, (int)MathF.Floor(f));
		return L[k].Lerp(L[k + 1], f - k);
	}

	/** Where Driftling i of `sim` is drawn on its link if it's off the ground there (null: on its feet). */
	public Vector3? Of(PathSim sim, int i) => Flying((LState)sim.Lem.State[i]) ? At(sim.Lem.Edge[i], sim.Lem.S[i]) : null;

	/** One link's drawn line: the sim's, sampled finely, moved out of the rock. */
	static Vector3[] Shape(PathEdge E, GroundProbe probe)
	{
		var len = E.Length;
		var n = Math.Max(24, Math.Min(400, (int)MathF.Ceiling(len / Q / 0.08f)));
		QVec a = E.Pts[0], b = E.Pts[^1];
		float ax = a.X / Q, ay = a.Y / Q, az = a.Z / Q, by = b.Y / Q;
		float dx = b.X / Q - ax, dz = b.Z / Q - az;
		var flat = MathF.Sqrt(dx * dx + dz * dz);
		if (flat < 1e-3f) (dx, dz) = (0, 1);
		else (dx, dz) = (dx / flat, dz / flat);
		var h = new float[n];
		var y = new float[n];
		var side = new float[n];
		for (var k = 0; k < n; k++)
		{
			var p = PathSim.EdgePoint(E, (int)MathF.Round(len * (float)k / (n - 1)));
			float px = p.X / Q - ax, pz = p.Z / Q - az;
			h[k] = px * dx + pz * dz;
			side[k] = -px * dz + pz * dx;
			y[k] = p.Y / Q;
		}
		Vector3 Point(float hh, float yy, float ss) => new(ax + dx * hh - dz * ss, yy, az + dz * hh + dx * ss);
		// Whether a body standing at (hh, yy), `ss` to the side of the line, is in rock (with `margin` to spare).
		bool Blocked(float hh, float yy, float margin, float ss)
		{
			for (var o = 0; o < 5; o++)
			{
				float oh = o == 1 ? R : o == 2 ? -R : 0, os = o == 3 ? Side : o == 4 ? -Side : 0;
				var q = Point(hh + oh, yy, ss + os);
				foreach (var up in Body)
					if (probe.Density(q.X, yy + up, q.Z) > -margin) return true;
			}
			return false;
		}
		var rising = E.Kind is EdgeKind.Lift or EdgeKind.Updraft or EdgeKind.Climb or EdgeKind.Bounce && by > ay + 0.3f;
		var falling = E.Kind == EdgeKind.Drop && by < ay - 0.3f;
		float top = MathF.Max(ay, by), bottom = MathF.Min(ay, by);
		// A fall into the void: its far end isn't ground to land on (it hangs in the air past the
		// island, or in the bulge of the island's root far below the lip), so the end is shaped like
		// the rest and kept clear of the rock, and the line may be pushed further out past the root.
		float bx = b.X / Q, bz = b.Z / Q;
		var intoVoid = falling && !(probe.Floor(bx, by, bz, 0.3f, 0.45f) != null && probe.Density(bx, by + 0.5f, bz) < 0);
		var last = intoVoid ? n : n - 1;
		// Lifts and updrafts: in to the column (a lift's light stands halfway across; an updraft's
		// vent a step out), straight up it to just over the top, then across onto the ledge.
		if (rising && E.Kind is EdgeKind.Lift or EdgeKind.Updraft)
		{
			const float hop = 0.35f;
			var H = h[n - 1];
			var hr = E.Kind == EdgeKind.Lift ? H * 0.5f : MathF.Min(0.9f, H * 0.35f);
			static float Ease(float t) => t * t * (3 - 2 * t);
			for (var k = 1; k < n - 1; k++)
			{
				var u = k / (float)(n - 1);
				if (u < 0.12f)
				{
					h[k] = hr * Ease(u / 0.12f);
					y[k] = ay + 0.15f * (u / 0.12f);
				}
				else if (u < 0.8f)
				{
					h[k] = hr;
					y[k] = ay + 0.15f + (by + hop - ay - 0.15f) * Ease((u - 0.12f) / 0.68f);
				}
				else
				{
					var t = (u - 0.8f) / 0.2f;
					h[k] = hr + (H - hr) * Ease(t);
					y[k] = by + hop * MathF.Cos(t * MathF.PI * 0.5f);
				}
				side[k] *= u < 0.12f ? 1 - u / 0.12f : 0;
			}
		}
		// Out of the rock: rising, back toward the open side under the face (a climber hugs it);
		// falling, out past the face of the cliff it leaves.
		var way = rising ? -1 : 1;
		var reach = intoVoid ? 12 : falling ? 6 : 3;
		for (var k = 1; k < last; k++)
		{
			if (y[k] >= top - 0.02f && !falling) continue;
			if (y[k] <= bottom + 0.02f && rising) continue;
			var climbing = E.Kind == EdgeKind.Climb && y[k] > ay + 0.04f && y[k] < by - 0.04f;
			if (Blocked(h[k], y[k], 8, side[k]))
			{
				// Step by step along the way out until the body's clear, or off to one side (a lift
				// beside a cliff that runs along it): as far as three units, six for a fall past an
				// island's root, twelve into the void (a root can bulge out a long way under the lip).
				for (var d = 0.04f; d <= reach; d += 0.04f)
				{
					if (!Blocked(h[k] + way * d, y[k], 8, side[k]))
					{
						h[k] += way * d;
						break;
					}
					if (climbing || d > 1.2f) continue;
					if (!Blocked(h[k], y[k], 8, side[k] + d))
					{
						side[k] += d;
						break;
					}
					if (!Blocked(h[k], y[k], 8, side[k] - d))
					{
						side[k] -= d;
						break;
					}
				}
			}
			else if (climbing)
			{
				// A climber out in the open pulls in to the face ahead, hands on the rock (if it's in reach).
				for (var d = 0.04f; d <= 3; d += 0.04f)
				{
					if (!Blocked(h[k] - way * d, y[k], 8, side[k])) continue;
					h[k] -= way * (d - 0.04f);
					break;
				}
			}
		}
		// Into the void, a faller never drifts back in under the island (its end hangs below the
		// root): once out past the lip, it stays at least that far out.
		if (intoVoid)
			for (var k = 1; k < n; k++) h[k] = MathF.Max(h[k], h[k - 1]);
		// Smooth the line without letting it back into the rock: a few passes of easing each point
		// toward its neighbours, kept only where the body stays clear.
		for (var pass = 0; pass < 6; pass++)
			for (var k = 1; k < last; k++)
			{
				// (The end of a fall into the void has no neighbour after it: it eases toward the one before.)
				var k1 = Math.Min(n - 1, k + 1);
				var end = k1 == k;
				var want = end ? (h[k - 1] + h[k] * 3) / 4 : (h[k - 1] + h[k] * 2 + h[k1]) / 4;
				var wy = end ? y[k] : (y[k - 1] + y[k] * 2 + y[k1]) / 4;
				var ws = end ? (side[k - 1] + side[k] * 3) / 4 : (side[k - 1] + side[k] * 2 + side[k1]) / 4;
				if (!Blocked(want, wy, 8, ws) || Blocked(h[k], y[k], 8, side[k]))
				{
					h[k] = want;
					y[k] = wy;
					side[k] = ws;
				}
			}
		// Last: feet never below the ground they pass over (the edges of a gust's banks, a lip's grass).
		for (var k = 1; k < n - 1; k++)
		{
			var q = Point(h[k], y[k], side[k]);
			if (probe.Floor(q.X, y[k], q.Z, 0.35f, 0.05f) is { } f && f > y[k]) y[k] = f;
		}
		var line = new Vector3[n];
		for (var k = 0; k < n; k++) line[k] = Point(h[k], y[k], side[k]);
		// The ends exactly where the sim's are (but for a fall into the void: it ends where it fell, clear).
		line[0] = new Vector3(ax, ay, az);
		if (!intoVoid) line[n - 1] = new Vector3(bx, by, bz);
		return line;
	}
}
