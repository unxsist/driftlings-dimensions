using System;
using System.Collections.Generic;
using Driftlings.Sim;

namespace Driftlings.Play;

/** One stretch of a route: edge `Edge` walked from its A end (dir 1) or its B end (-1). */
public readonly record struct Leg(int Edge, int Dir);

/** How a route ends. */
public enum RouteEnd { Home, Fall, Stuck, Loop, Junction, Link }

/**
 * Where a plain Driftling (no kit, no umbrella, no rope) goes from here, as the sim would send it
 * (apps/game/src/v2/path/flow.ts): the guide or signpost at each junction, else the junction's
 * default, else the straightest open way, else back the way it came. Read from the sim's state
 * now, never changing it. For the path hints: the crowd's route from the portal, and where each
 * way out of a junction leads.
 */
public sealed class Flow
{
	readonly PathLevel _level;
	readonly List<int>[] _at;
	/** Nodes where three or more paths meet. */
	public readonly bool[] Junction;

	public Flow(PathLevel level)
	{
		_level = level;
		_at = new List<int>[level.Nodes.Length];
		for (var n = 0; n < _at.Length; n++) _at[n] = [];
		for (var e = 0; e < level.Edges.Length; e++)
		{
			_at[level.Edges[e].A].Add(e);
			_at[level.Edges[e].B].Add(e);
		}
		Junction = new bool[level.Nodes.Length];
		for (var n = 0; n < _at.Length; n++) Junction[n] = _at[n].Count >= 3 && !level.Nodes[n].Exit;
	}

	/** Whether a plain walker may set off along edge e from node n now (and which way). */
	public int Open(PathSim sim, int e, int n)
	{
		var E = _level.Edges[e];
		var dir = E.A == n ? 1 : -1;
		if (dir < 0 && E.OneWay) return 0;
		switch (E.Kind)
		{
			case EdgeKind.Bridge or EdgeKind.Tunnel or EdgeKind.Dig or EdgeKind.Blast when sim.Open[e] == 0: return 0;
			case EdgeKind.Climb or EdgeKind.Updraft or EdgeKind.Lagoon or EdgeKind.Gust: return 0;
			case EdgeKind.Lift: return E.Power != null ? (sim.Powered(E.Power) ? dir : 0) : E.Stone ? dir : 0;
			case EdgeKind.Rune when E.Power != null && !sim.Powered(E.Power): return 0;
			case EdgeKind.Spirit or EdgeKind.Crumble or EdgeKind.Gate or EdgeKind.Door when sim.Open[e] == 0: return 0;
		}
		return dir;
	}

	/** The way out of node n a plain walker takes, having come along `inc` (-1: none). */
	public int? Next(PathSim sim, int n, int inc)
	{
		bool Usable(int e) => e != inc && Open(sim, e, n) != 0;
		// A guide standing here, or a signpost waiting for one.
		var g = sim.GuideAt(n);
		int pointed = g >= 0 ? sim.Lem.GEdge[g] : sim.Posts[n];
		if (pointed >= 0 && (Usable(pointed) || (pointed == inc && Open(sim, inc, n) != 0))) return pointed;
		if (inc >= 0 && _level.Defaults.TryGetValue(n, out var dm) && dm.TryGetValue(inc, out var d) && Usable(d)) return d;
		int? best = null;
		var bestDot = double.NegativeInfinity;
		var (tx, tz) = inc >= 0 ? DirAt(inc, n, true) : (0, 0);
		foreach (var e in _at[n])
		{
			if (!Usable(e)) continue;
			var (ox, oz) = DirAt(e, n, false);
			var dot = tx * ox + tz * oz;
			if (dot > bestDot)
			{
				best = e;
				bestDot = dot;
			}
		}
		if (best != null) return best;
		return inc >= 0 && Open(sim, inc, n) != 0 ? inc : null;
	}

	/** The flat direction of edge e at node n: arriving there or leaving it. */
	(double x, double z) DirAt(int e, int n, bool arriving)
	{
		var E = _level.Edges[e];
		var p = E.Pts;
		var k = p.Length;
		var (from, to) = E.A == n ? (p[0], p[Math.Min(k - 1, 3)]) : (p[k - 1], p[Math.Max(0, k - 4)]);
		double x = to.X - from.X, z = to.Z - from.Z;
		if (arriving) (x, z) = (-x, -z);
		var l = Math.Sqrt(x * x + z * z);
		if (l == 0) l = 1;
		return (x / l, z / l);
	}

	/**
	 * The route from node n setting off along edge e (or, with e = -1, as a walker arriving there
	 * would choose). `stopAt`: end at the next junction or link a skill must open.
	 */
	public (List<Leg> legs, RouteEnd end) Route(PathSim sim, int n, int e, bool stopAt = false)
	{
		var legs = new List<Leg>();
		var seen = new HashSet<(int, int)>();
		var node = n;
		int? edge = e >= 0 ? e : Next(sim, n, -1);
		for (var guard = 0; guard < 400; guard++)
		{
			if (edge is not int ed) return (legs, RouteEnd.Stuck);
			var E = _level.Edges[ed];
			var dir = Open(sim, ed, node);
			if (dir == 0) return (legs, RouteEnd.Link);
			if (!seen.Add((ed, dir))) return (legs, RouteEnd.Loop);
			legs.Add(new Leg(ed, dir));
			if (E.Kind == EdgeKind.Drop && (E.Drop ?? 0) > PathSim.SPLAT_HEIGHT) return (legs, RouteEnd.Fall);
			var far = dir > 0 ? E.B : E.A;
			if (_level.Nodes[far].Exit) return (legs, RouteEnd.Home);
			if (stopAt && Junction[far]) return (legs, RouteEnd.Junction);
			node = far;
			edge = Next(sim, node, ed);
			if (stopAt && edge is int nx && Open(sim, nx, node) == 0) return (legs, RouteEnd.Link);
		}
		return (legs, RouteEnd.Loop);
	}

	/** The crowd's route from the portal, as things stand. */
	public (List<Leg> legs, RouteEnd end) Crowd(PathSim sim) => Route(sim, _level.EntranceNode, _level.EntranceEdge);

	/** The edges at node n. */
	public List<int> EdgesAt(int n) => _at[n];
}
