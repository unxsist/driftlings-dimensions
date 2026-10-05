using System;
using System.Collections.Generic;
using Driftlings.Gfx;
using Godot;

namespace Driftlings.Play;

/**
 * The opening view, kept clear of the HUD (apps/game/src/v2/play/openingView.ts). A level's
 * opening view is set by eye at one window size; at another the sign, the buttons, the shelf or
 * "Let them out" can sit over the portal or home. This finds the smallest change that shows them
 * in the open: the focus moved a little across or up the screen, and only where that isn't
 * enough, the camera pulled back a touch.
 */
public static class OpeningView
{
	public readonly record struct Pose(Vector3 Focus, float Yaw, float PitchBias, float Zoom);
	public readonly record struct Sight(Vector3 At, bool Must, bool Low = false);

	const float Air = 24;
	static readonly float[] Edge = [0.07f, 0.06f], EdgeMin = [64, 44];
	const float Pan = 30, StepK = 2, Fine = 0.5f, Back = 0.2f, BackStep = 0.0125f, BackCost = 160;
	const float OffHome = 0.4f, HomeCap = 160, Kept = 300, Hidden = 1000;

	/** Where the rig's camera, at this pose, puts a world point on a W×H screen (behind: off the back). */
	static (float x, float y, bool behind) Project(Vector3 p, Vector3 focus, float yaw, float pitchBias, float zoom, float W, float H)
	{
		var dist = Mathf.Lerp(78f, 4.2f, MathF.Pow(zoom, 0.7f));
		var pitch = Mathf.Lerp(0.62f, 0.16f, zoom) + pitchBias;
		var fov = Mathf.DegToRad(Mathf.Lerp(30f, 42f, zoom));
		var eye = new Vector3(focus.X + MathF.Sin(yaw) * MathF.Cos(pitch) * dist, focus.Y + MathF.Sin(pitch) * dist, focus.Z + MathF.Cos(yaw) * MathF.Cos(pitch) * dist);
		var target = new Vector3(focus.X, focus.Y + Mathf.Lerp(0f, 0.5f, zoom), focus.Z);
		var basis = Basis.LookingAt(target - eye, Vector3.Up);
		var v = basis.Inverse() * (p - eye);
		if (v.Z >= 0) return (0, 0, true);
		var t = MathF.Tan(fov / 2);
		var nx = v.X / -v.Z / (t * W / H);
		var ny = v.Y / -v.Z / t;
		return ((nx + 1) * 0.5f * W, (1 - ny) * 0.5f * H, false);
	}

	public static Pose Frame(Pose b, List<Sight> sights, List<Rect2> keepOut, Vector2 screen)
	{
		if (sights.Count == 0) return b;
		float W = screen.X, H = screen.Y;
		float ex = MathF.Max(EdgeMin[0], W * Edge[0]), ey = MathF.Max(EdgeMin[1], H * Edge[1]);
		var boxes = keepOut.ConvertAll(r => (l: r.Position.X - Air, t: r.Position.Y - Air, r: r.End.X + Air, b: r.End.Y + Air));
		var band = 0f;
		foreach (var bx in boxes) if (bx.t < H * 0.3f) band = MathF.Max(band, bx.b);
		float OffBy(float x, float y) => MathF.Max(0, MathF.Max(MathF.Max(ex - x, x - (W - ex)), MathF.Max(ey - y, y - (H - ey))));
		var kept = new bool[sights.Count];
		for (var k = 0; k < sights.Count; k++)
		{
			var (x, y, behind) = Project(sights[k].At, b.Focus, b.Yaw, b.PitchBias, b.Zoom, W, H);
			kept[k] = !sights[k].Must && !behind && OffBy(x, y) == 0;
		}
		float HiddenAt(float fx, float fz, float zoom)
		{
			var focus = new Vector3(fx, b.Focus.Y, fz);
			var cost = 0f;
			for (var k = 0; k < sights.Count; k++)
			{
				var s = sights[k];
				var (x, y, behind) = Project(s.At, focus, b.Yaw, b.PitchBias, zoom, W, H);
				var off = behind ? 2000 : OffBy(x, y);
				cost += s.Must ? off * Hidden : MathF.Min(off, HomeCap) * OffHome + (kept[k] && off > 0 ? Kept : 0);
				if (behind) continue;
				foreach (var bx in boxes)
					if (x > bx.l && x < bx.r && y > bx.t && y < bx.b) cost += MathF.Min(MathF.Min(x - bx.l, bx.r - x), MathF.Min(y - bx.t, bx.b - y)) * Hidden;
				if (s.Low && y < band) cost += (band - y) * Hidden;
			}
			return cost;
		}
		float x0 = b.Focus.X, z0 = b.Focus.Z;
		var start = HiddenAt(x0, z0, b.Zoom);
		if (start == 0) return b;
		float rx = MathF.Cos(b.Yaw), rz = -MathF.Sin(b.Yaw), ux = -MathF.Sin(b.Yaw), uz = -MathF.Cos(b.Yaw);
		var best = (cost: start, a: 0f, u: 0f, zoom: b.Zoom);
		void Look(float a, float u, float back, float zoom)
		{
			var fee = MathF.Sqrt(a * a + u * u) + back * BackCost;
			if (fee >= best.cost) return;
			var cost = HiddenAt(x0 + rx * a + ux * u, z0 + rz * a + uz * u, zoom) + fee;
			if (cost < best.cost) best = (cost, a, u, zoom);
		}
		for (var back = 0f; back <= Back + 1e-6f; back += BackStep)
		{
			var zoom = MathF.Max(0.06f, b.Zoom - back);
			for (var a = -Pan; a <= Pan; a += StepK)
				for (var u = -Pan; u <= Pan; u += StepK) Look(a, u, back, zoom);
			var (ba, bu) = (best.a, best.u);
			for (var a = ba - StepK; a <= ba + StepK; a += Fine)
				for (var u = bu - StepK; u <= bu + StepK; u += Fine) Look(a, u, back, zoom);
			if (best.cost < (back + BackStep) * BackCost) break;
		}
		return b with { Focus = new Vector3(x0 + rx * best.a + ux * best.u, b.Focus.Y, z0 + rz * best.a + uz * best.u), Zoom = best.zoom };
	}
}
