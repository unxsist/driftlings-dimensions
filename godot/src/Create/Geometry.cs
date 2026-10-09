using System;
using System.Collections.Generic;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;
using Godot;
using static Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * The shapes of a level's paths as the game will make them (create/geometry.ts), worked out even
 * while the level is half-made: every path's points (a quarter unit apart, world units), as
 * compile() bakes them. Cached per path, so a drag only re-bakes the paths it touches.
 */
public static class Geometry
{
	static readonly Dictionary<string, Vector3[]> Cache = [];
	static readonly Vector3[] None = [];

	/** Kinds whose path runs on the ground (slope matters there). */
	public static readonly string[] GroundKinds = ["walk", "tunnel", "blast", "cart", "gate", "door"];
	/** Slope bands: fine to walk, steep (it'll look like a ramp), too steep (make it a climb or a drop). */
	public const float Steep = 0.32f, TooSteep = 0.62f;

	public static bool OnGround(string kind) => Array.IndexOf(GroundKinds, kind) >= 0;

	public static EdgeKind KindOf(string kind) => Names.TryParseKind(kind, out var k) ? k : EdgeKind.Walk;

	public static Vector3[] EdgePoints(JsObject s, JsObject e)
	{
		if (Node(s, From(e)) is not { } A || Node(s, To(e)) is not { } B) return None;
		var kind = Kind(e);
		var (ax, az) = At(A);
		var (bx, bz) = At(B);
		double ha = H(A), hb = H(B);
		var key = $"{kind}|{ax},{az},{ha}|{bx},{bz},{hb}|{e["via"]}";
		if (Cache.TryGetValue(key, out var pts)) return pts;
		var a = new V3(ax, BaseY + ha, az);
		var b = new V3(bx, BaseY + hb, bz);
		if (a == b) pts = [new Vector3((float)a.X, (float)a.Y, (float)a.Z), new Vector3((float)b.X, (float)b.Y, (float)b.Z)];
		else
		{
			try
			{
				var k = KindOf(kind);
				var q = Graph.BakeEdge(0, 1, k, Compiler.EdgeShape(k, a, b, ViaList(e))).Pts;
				pts = new Vector3[q.Length];
				for (var i = 0; i < q.Length; i++) pts[i] = new Vector3(q[i].X / 1024f, q[i].Y / 1024f, q[i].Z / 1024f);
			}
			catch (Exception)
			{
				pts = [new Vector3((float)a.X, (float)a.Y, (float)a.Z), new Vector3((float)b.X, (float)b.Y, (float)b.Z)];
			}
		}
		if (Cache.Count > 4000) Cache.Clear();
		Cache[key] = pts;
		return pts;
	}

	public static Vector3[] EdgePoints(JsObject s, int k) => Edge(s, k) is { } e ? EdgePoints(s, e) : None;

	/** Where a point stands (world units). */
	public static Vector3? NodePos(JsObject s, string name)
	{
		if (Node(s, name) is not { } n) return null;
		var (x, z) = At(n);
		return new Vector3((float)x, BaseY + (float)H(n), (float)z);
	}

	/** A beacon's or a point's position (light points). */
	public static Vector3? LightPos(JsObject s, string name)
	{
		if (Obj(s, "beacons")?[name] is JsObject b)
		{
			var (x, z) = At(b);
			return new Vector3((float)x, BaseY + (float)Num(b, "h"), (float)z);
		}
		return NodePos(s, name);
	}

	/** A bend's height: its own, or the smooth blend the game gives it (and whether it's its own). */
	public static (float h, bool own) ViaHeight(JsObject s, int k, int i)
	{
		var e = Edge(s, k)!;
		var v = Via(e)![i] as JsArray;
		if (v is { Count: > 2 } && v[2]?.AsNumber is { } h) return ((float)h, true);
		var (vx, vz) = XZ(v);
		var best = float.PositiveInfinity;
		var y = BaseY;
		foreach (var p in EdgePoints(s, e))
		{
			var d = (p.X - (float)vx) * (p.X - (float)vx) + (p.Z - (float)vz) * (p.Z - (float)vz);
			if (d < best)
			{
				best = d;
				y = p.Y;
			}
		}
		return (y - BaseY, false);
	}

	/** How many paths meet at a point. */
	public static int Degree(JsObject s, string n)
	{
		var c = 0;
		foreach (var v in Edges(s))
			if (v is JsObject e)
			{
				if (From(e) == n) c++;
				if (To(e) == n) c++;
			}
		return c;
	}

	/** Steepness along a path: rise over run across about a unit, at each point. */
	public static float[] Slopes(Vector3[] pts)
	{
		var o = new float[pts.Length];
		for (var k = 0; k < pts.Length; k++)
		{
			Vector3 a = pts[Math.Max(0, k - 2)], b = pts[Math.Min(pts.Length - 1, k + 2)];
			var run = new Vector2(b.X - a.X, b.Z - a.Z).Length();
			o[k] = run < 0.05f ? 0 : MathF.Abs(b.Y - a.Y) / run;
		}
		return o;
	}

	/** The worst slope on a path, for the checklist. */
	public static float WorstSlope(JsObject s, JsObject e)
	{
		if (!OnGround(Kind(e))) return 0;
		var w = 0f;
		foreach (var v in Slopes(EdgePoints(s, e))) w = MathF.Max(w, v);
		return w;
	}

	/** Nearest point on a line of points (x, z only): distance, the stretch before it, the share along and the point. */
	public static (float d, int k, float t, Vector3 p) NearestOn(Vector3[] pts, float x, float z)
	{
		(float d, int k, float t, Vector3 p) best = (float.PositiveInfinity, 0, 0, pts.Length > 0 ? pts[0] : Vector3.Zero);
		var cum = new float[pts.Length];
		var len = 0f;
		for (var k = 1; k < pts.Length; k++) cum[k] = len += new Vector2(pts[k].X - pts[k - 1].X, pts[k].Z - pts[k - 1].Z).Length();
		for (var k = 0; k < pts.Length - 1; k++)
		{
			Vector3 a = pts[k], b = pts[k + 1];
			float vx = b.X - a.X, vz = b.Z - a.Z, l2 = vx * vx + vz * vz;
			if (l2 == 0) l2 = 1e-9f;
			var t = Math.Clamp(((x - a.X) * vx + (z - a.Z) * vz) / l2, 0, 1);
			float px = a.X + vx * t, pz = a.Z + vz * t;
			var d = new Vector2(x - px, z - pz).Length();
			if (d < best.d) best = (d, k, len > 0 ? (cum[k] + MathF.Sqrt(l2) * t) / len : 0, new Vector3(px, a.Y + (b.Y - a.Y) * t, pz));
		}
		return best;
	}

	/** A point a share `t` of the way along a line of points. */
	public static Vector3 PointAlong(Vector3[] pts, float t)
	{
		if (pts.Length < 2) return pts.Length > 0 ? pts[0] : Vector3.Zero;
		var len = 0f;
		for (var k = 1; k < pts.Length; k++) len += pts[k].DistanceTo(pts[k - 1]);
		var want = t * len;
		var run = 0f;
		for (var k = 1; k < pts.Length; k++)
		{
			var l = pts[k].DistanceTo(pts[k - 1]);
			if (run + l >= want) return pts[k - 1].Lerp(pts[k], (want - run) / MathF.Max(1e-6f, l));
			run += l;
		}
		return pts[^1];
	}

	/** Length across the ground. */
	public static float PathLen(Vector3[] pts)
	{
		var l = 0f;
		for (var k = 1; k < pts.Length; k++) l += new Vector2(pts[k].X - pts[k - 1].X, pts[k].Z - pts[k - 1].Z).Length();
		return l;
	}

	/** The level's footprint (x, z bounds of everything placed), with a margin, and its mean height. */
	public static (float x0, float x1, float z0, float z1, float y) Bounds(JsObject s, float margin = 4)
	{
		float x0 = float.PositiveInfinity, x1 = float.NegativeInfinity, z0 = float.PositiveInfinity, z1 = float.NegativeInfinity, y = 0;
		var n = 0;
		void See(double x, double z, double r = 0)
		{
			x0 = MathF.Min(x0, (float)(x - r));
			x1 = MathF.Max(x1, (float)(x + r));
			z0 = MathF.Min(z0, (float)(z - r));
			z1 = MathF.Max(z1, (float)(z + r));
		}
		foreach (var (_, v) in Nodes(s).Entries)
		{
			if (v is not JsObject o) continue;
			var (x, z) = At(o);
			See(x, z);
			if (!Flag(o, "void"))
			{
				y += (float)H(o);
				n++;
			}
		}
		foreach (var v in Edges(s))
			if (v is JsObject e)
				foreach (var p in ViaList(e)) See(p.X, p.Z);
		if (List(s, "lands") is { } lands)
			foreach (var v in lands.Items)
				if (v is JsObject l)
				{
					var (x, z) = At(l);
					See(x, z, Num(l, "r"));
				}
		if (!float.IsFinite(x0)) return (0, 40, 0, 40, BaseY);
		return (x0 - margin, x1 + margin, z0 - margin, z1 + margin, BaseY + (n > 0 ? y / n : 0));
	}
}
