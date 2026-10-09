using System;
using Driftlings.Js;
using Godot;

namespace Driftlings.Create;

/**
 * Finding what's under the pointer (create/pick.ts): handles by their distance on screen (28 points
 * with a mouse, 44 under a finger), paths by the distance to their line on screen, props by their
 * bounding spheres, and the ground by a ray onto the island (or, out over the sky, onto a level
 * plane).
 */
public sealed class Picker(Editor ed)
{
	Camera3D Cam => ed.Rig.Camera;

	/** A world point on screen (points), and whether it's in front of the camera. */
	public (Vector2 at, bool front) ToScreen(Vector3 p) => (Cam.UnprojectPosition(p), !Cam.IsPositionBehind(p));

	/** The nearest handle of these kinds within reach of a point on screen. */
	public Hit? Handle(Vector2 at, ReadOnlySpan<HitKind> kinds, bool touch)
	{
		var reach = touch ? 44f : 28f;
		Hit? best = null;
		var bestD = float.PositiveInfinity;
		foreach (var h in ed.Overlay.Handles)
		{
			if (kinds.IndexOf(h.Hit.Kind) < 0) continue;
			var (s, front) = ToScreen(h.At);
			if (!front) continue;
			// Higher-ranked handles win ties: they count as a little closer.
			var d = s.DistanceTo(at) - h.Rank * 3;
			if (d < reach && d < bestD)
			{
				bestD = d;
				best = h.Hit;
			}
		}
		return best;
	}

	/** The nearest path within reach on screen, and the point on it under the pointer. */
	public (int index, Vector3 at)? Edge(Vector2 at, bool touch, Func<int, bool>? filter = null)
	{
		var reach = touch ? 26f : 16f;
		var s = ed.Spec;
		(int, Vector3)? best = null;
		var bestD = reach;
		var edges = Spec.Edges(s);
		for (var k = 0; k < edges.Count; k++)
		{
			if (edges[k] is not JsObject e || (filter != null && !filter(k))) continue;
			var pts = Geometry.EdgePoints(s, e);
			Vector2 prev = default;
			var prevOk = false;
			for (var i = 0; i < pts.Length; i += 2)
			{
				var (q, front) = ToScreen(pts[i]);
				if (prevOk && front)
				{
					var v = q - prev;
					var l2 = v.LengthSquared();
					if (l2 == 0) l2 = 1;
					var t = Math.Clamp((at - prev).Dot(v) / l2, 0, 1);
					var d = (at - prev - v * t).Length();
					if (d < bestD)
					{
						bestD = d;
						var a = pts[Math.Max(0, i - 2)];
						best = (k, a.Lerp(pts[i], t));
					}
				}
				prev = q;
				prevOk = front;
			}
		}
		return best;
	}

	/** The nearest prop the pointer's ray passes through. */
	public int? Prop(Vector2 at)
	{
		var from = Cam.ProjectRayOrigin(at);
		var dir = Cam.ProjectRayNormal(at);
		int? best = null;
		var bestT = float.PositiveInfinity;
		var n = Spec.Count(ed.Spec, "props");
		for (var i = 0; i < n; i++)
		{
			if (ed.Props.Sphere(i) is not { } sp) continue;
			var oc = from - sp.c;
			var b = oc.Dot(dir);
			var c = oc.LengthSquared() - sp.r * sp.r;
			var disc = b * b - c;
			if (disc < 0) continue;
			var t = -b - MathF.Sqrt(disc);
			if (t < 0) t = -b + MathF.Sqrt(disc);
			if (t < 0 || t >= bestT) continue;
			bestT = t;
			best = i;
		}
		return best;
	}

	/** The island under a point on screen; out over the sky, the level plane at height y0 instead. */
	public (Vector3 p, bool onIsland)? Ground(Vector2 at, float y0)
	{
		if (ed.Island.Current?.World is { } w && w.RayGround(Cam.ProjectRayOrigin(at), Cam.ProjectRayNormal(at)) is { } g) return (g, true);
		return Plane(at, y0);
	}

	/** Where the pointer's ray meets the level plane at height y0. */
	public (Vector3 p, bool onIsland)? Plane(Vector2 at, float y0)
	{
		var from = Cam.ProjectRayOrigin(at);
		var dir = Cam.ProjectRayNormal(at);
		if (MathF.Abs(dir.Y) < 1e-5f) return null;
		var t = (y0 - from.Y) / dir.Y;
		if (t < 0) return null;
		return (from + dir * t, false);
	}

	/**
	 * Where the pointer's ray meets an upright plane through `at` that faces the camera (the height
	 * knobs: drag a knob up and down its stalk).
	 */
	public Vector3? Upright(Vector2 at, Vector3 through)
	{
		var from = Cam.ProjectRayOrigin(at);
		var dir = Cam.ProjectRayNormal(at);
		var n = Cam.GlobalPosition - through;
		n.Y = 0;
		if (n.LengthSquared() < 1e-6f) n = new Vector3(0, 0, 1);
		n = n.Normalized();
		var den = n.Dot(dir);
		if (MathF.Abs(den) < 1e-6f) return null;
		var t = n.Dot(through - from) / den;
		return t < 0 ? null : from + dir * t;
	}
}
