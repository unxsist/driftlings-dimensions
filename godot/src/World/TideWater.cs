using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Sim;

namespace Driftlings.World;

/**
 * Coral Cove's water as the renderer sees it (apps/game/src/v2/path/tideWater.ts): the bodies of
 * water the level's tide crossings and lagoons lie in, and how high each stands at any moment. A
 * tide's level follows its sim cycle exactly: it crosses the sandbar's top at the very ticks the sim
 * floods and drains it, so what you see is what the Driftlings get. Pure functions of the level and
 * the (fractional) tick.
 */
public static class TideWater
{
	const float Q = 1024;
	/** How far the water stands over the sandbar at high tide, and under it at low tide. */
	public const float High = 0.34f, Low = 0.4f;
	/** The water just covers the bar as it floods (and just uncovers it as it drains). */
	const float Mid = 0.05f;
	/** Still water stands this far over a lagoon path's lowest point. */
	const float LagoonDepth = 0.42f;
	/** Water spreads this far beyond its paths (world units), wherever the ground is low enough. */
	public const float Reach = 10;

	/** One body of water: its paths, the tide setting its level (null: still), its heights and bounds. */
	public sealed class Body
	{
		public List<int> Edges = [];
		public TideCycle? Cycle;
		public int TideEdge = -1;
		/** World y: the sandbar's top, and the water at its lowest, at the bar, at its highest. */
		public float Bar, LowY, MidY, HighY;
		public float MinX, MinZ, MaxX, MaxZ;
	}

	/**
	 * The water bodies of a level: one for each tide crossing (each keeps its own tide), with the
	 * lagoons near it joining it; lagoons far from any tide make still bodies of their own.
	 */
	public static List<Body> Bodies(PathLevel level)
	{
		Body BoxOf(int k)
		{
			float x0 = float.PositiveInfinity, z0 = float.PositiveInfinity, x1 = float.NegativeInfinity, z1 = float.NegativeInfinity;
			foreach (var p in level.Edges[k].Pts)
			{
				x0 = MathF.Min(x0, p.X / Q);
				x1 = MathF.Max(x1, p.X / Q);
				z0 = MathF.Min(z0, p.Z / Q);
				z1 = MathF.Max(z1, p.Z / Q);
			}
			return new Body { Edges = [k], MinX = x0 - Reach, MinZ = z0 - Reach, MaxX = x1 + Reach, MaxZ = z1 + Reach };
		}
		static bool Overlap(Body a, Body b) => !(a.MinX > b.MaxX - 4 || b.MinX > a.MaxX - 4 || a.MinZ > b.MaxZ - 4 || b.MinZ > a.MaxZ - 4);
		static (float, float) Centre(Body a) => ((a.MinX + a.MaxX) / 2, (a.MinZ + a.MaxZ) / 2);
		static void Join(Body a, Body b)
		{
			a.Edges.AddRange(b.Edges);
			a.MinX = MathF.Min(a.MinX, b.MinX);
			a.MinZ = MathF.Min(a.MinZ, b.MinZ);
			a.MaxX = MathF.Max(a.MaxX, b.MaxX);
			a.MaxZ = MathF.Max(a.MaxZ, b.MaxZ);
		}
		var tides = new List<Body>();
		var stills = new List<Body>();
		for (var k = 0; k < level.Edges.Length; k++)
			if (level.Edges[k].Kind == EdgeKind.Tide) tides.Add(BoxOf(k));
		for (var k = 0; k < level.Edges.Length; k++)
		{
			if (level.Edges[k].Kind != EdgeKind.Lagoon) continue;
			var r = BoxOf(k);
			var (cx, cz) = Centre(r);
			// The nearest tide it overlaps, else a still lagoon it overlaps, else a new one.
			Body? best = null;
			var bd = float.PositiveInfinity;
			foreach (var t in tides)
			{
				if (!Overlap(r, t)) continue;
				var (tx, tz) = Centre(t);
				var d = MathF.Sqrt((tx - cx) * (tx - cx) + (tz - cz) * (tz - cz));
				if (d < bd)
				{
					best = t;
					bd = d;
				}
			}
			var still = best == null ? stills.FirstOrDefault(o => Overlap(o, r)) : null;
			if (best != null) Join(best, r);
			else if (still != null) Join(still, r);
			else stills.Add(r);
		}
		float Lowest(int k)
		{
			var y = float.PositiveInfinity;
			foreach (var p in level.Edges[k].Pts) y = MathF.Min(y, p.Y / Q);
			return y;
		}
		var all = tides.Concat(stills).ToList();
		foreach (var b in all)
		{
			b.TideEdge = b.Edges.FirstOrDefault(k => level.Edges[k].Kind == EdgeKind.Tide, -1);
			if (b.TideEdge >= 0)
			{
				var bar = Lowest(b.TideEdge);
				b.Cycle = level.Edges[b.TideEdge].Tide ?? new TideCycle(960, 480, 0);
				b.Bar = bar;
				b.LowY = bar - Low;
				b.MidY = bar + Mid;
				b.HighY = bar + High;
			}
			else
			{
				var floor = b.Edges.Min(Lowest);
				var s = floor + LagoonDepth;
				b.Bar = floor;
				b.LowY = b.MidY = b.HighY = s;
			}
		}
		return all;
	}

	/**
	 * The water's height (world y) at a fractional tick. A tide's: from the bar (as it drains) down
	 * to its lowest and back while dry, then from the bar up to its highest and back while flooded.
	 */
	public static float Level(Body b, double tick)
	{
		if (b.Cycle is not { } c) return b.MidY;
		var at = PathSim.TideAt(c, (int)Math.Floor(tick)) + (tick - Math.Floor(tick));
		if (at < c.Dry) return b.MidY - (b.MidY - b.LowY) * (float)Math.Sin(Math.PI * at / c.Dry);
		return b.MidY + (b.HighY - b.MidY) * (float)Math.Sin(Math.PI * (at - c.Dry) / Math.Max(1, c.Period - c.Dry));
	}

	/** How far through the tide's cycle it is, 0 … 1 from the moment it last drained (null: still water). */
	public static double? Fraction(Body b, double tick) =>
		b.Cycle is { } c ? (PathSim.TideAt(c, (int)Math.Floor(tick)) + (tick - Math.Floor(tick))) / c.Period : null;

	/** Each edge's water body (or -1). */
	public static short[] BodyOfEdge(PathLevel level, List<Body> bodies)
	{
		var o = new short[level.Edges.Length];
		Array.Fill(o, (short)-1);
		for (var k = 0; k < bodies.Count; k++)
			foreach (var e in bodies[k].Edges) o[e] = (short)k;
		return o;
	}

	/** Where the tide can reach (nothing grows there): within a body's bounds and below its high water. */
	public static Func<float, float, float, bool> UnderWater(PathLevel level, Func<float, float, float> ground)
	{
		var bodies = Bodies(level);
		if (bodies.Count == 0) return (_, _, _) => false;
		return (x, y, z) => bodies.Any(b => x > b.MinX && x < b.MaxX && z > b.MinZ && z < b.MaxZ && (float.IsNaN(y) ? ground(x, z) : y) < b.HighY + 0.08f);
	}
}
