using System;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Play;

/**
 * Pointing at things (apps/game/src/v2/play/aim.ts): the Driftling or junction arrow a click
 * would go to. A mouse aims where it hovers; a finger where it lands (a touch screen has no
 * hover). With the guide in hand on a touch screen, the first tap near a junction opens its
 * arrows and the next picks a way. Two quick taps in one spot follow a Driftling, or look at the
 * spot on the ground.
 */
public sealed class Aim
{
	/** The last pointer was a finger: there's no hover, so aim where it lands. */
	public bool TouchMode;
	/** On a touch screen, the junction a tap opened stays open for the next tap (-1: none). */
	public int TouchJunction = -1;
	/** A junction held open whatever the pointer does (the first lesson's coach; -1: none). */
	public int HoldJunction = -1;
	/** Where the pointer is (points). */
	public Vector2 Pointer = new(-100, -100);
	ulong _lastTap;
	Vector2 _lastTapAt;

	/** When the player last picked a skill (seconds of engine time): its how-to shows for a moment. */
	public double PickedAt = double.NegativeInfinity;

	/** A skill was picked: a junction opened by a tap closes, and the shelf says how to use it. */
	public void SkillPicked()
	{
		TouchJunction = -1;
		PickedAt = Time.GetTicksMsec() / 1000.0;
	}

	/**
	 * Where the junctions' arrows should open toward this frame: the pointer, or on a touch screen
	 * between taps, the junction a tap opened (or nowhere).
	 */
	public Vector2 ArrowsToward(Junctions j, Camera3D cam)
	{
		// (A junction held open by the first lesson's coach: its arrows stay out whatever the pointer does.)
		if (HoldJunction >= 0 && j.ScreenOf(cam, HoldJunction) is { } held) return held;
		if (!TouchMode) return Pointer;
		if (TouchJunction >= 0 && j.ScreenOf(cam, TouchJunction) is { } at) return at;
		return new Vector2(-1e5f, -1e5f);
	}

	/** A finger landed: aim there; near a junction with the guide in hand, the first tap opens it. Returns whether it opened one. */
	public bool FingerDown(Vector2 at, Junctions j, Camera3D cam, float zoom, bool guideInHand)
	{
		TouchMode = true;
		Pointer = at;
		if (!guideInHand) return false;
		var near = j.Near(cam, at, MathF.Max(90, 170 * zoom + 60));
		if (near == TouchJunction) return false;
		TouchJunction = near;
		return near >= 0;
	}

	/** A tap ended; true if it was the second of two quick taps in one spot (a double-tap). */
	public bool Tapped(Vector2 at)
	{
		var now = Time.GetTicksMsec();
		if (now - _lastTap < 320 && at.DistanceTo(_lastTapAt) < 40)
		{
			_lastTap = 0;
			return true;
		}
		_lastTap = now;
		_lastTapAt = at;
		return false;
	}

	/**
	 * The Driftling a click would go to: the one nearest the pointer within a generous reach
	 * (along its body, foot to head, never less than 44 points, more when zoomed in), preferring
	 * those that can take the skill in hand. -1: none.
	 */
	public int Pick(PathSim sim, System.Collections.Generic.IReadOnlyList<Actors.ActorPose> poses, Camera3D cam, Skill? selected, int hovered)
	{
		var best = -1;
		var bestScore = float.PositiveInfinity;
		var m = Pointer;
		for (var i = 0; i < poses.Count; i++)
		{
			if (!poses[i].Shown) continue;
			var st = (LState)sim.Lem.State[i];
			if (st is LState.Exiting or LState.Saved or LState.Dead) continue;
			var p = poses[i].Pos;
			Vector3 foot = p + new Vector3(0, 0.1f, 0), head = p + new Vector3(0, 0.95f, 0);
			if (cam.IsPositionBehind(foot)) continue;
			Vector2 f = cam.UnprojectPosition(foot), h = cam.UnprojectPosition(head);
			var s = h - f;
			var len2 = s.LengthSquared();
			if (len2 < 1e-6f) len2 = 1;
			var t = Math.Clamp((m - f).Dot(s) / len2, 0, 1);
			var d = (f + s * t).DistanceTo(m);
			var reach = MathF.Max(44, MathF.Sqrt(len2) * 1.1f);
			var score = d / reach;
			if (score > 1) continue;
			if (selected is { } sk && !sim.CanAssign(i, sk) && !(st == LState.Guide && sk == Skill.Guide)) score += 0.6f;
			if (i == hovered) score -= 0.15f;
			if (score < bestScore)
			{
				bestScore = score;
				best = i;
			}
		}
		return best;
	}
}
