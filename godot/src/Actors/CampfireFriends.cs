using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Actors;

/**
 * Driftlings gathered round a campfire (apps/game/src/v2/actors/campfireFriends.ts): a little
 * circle facing the flames, each idling at its own pace and now and then looking round, waving,
 * yawning or cheering. `open` is the side left free (toward the camera, in radians round the
 * fire), so nobody hides the fire.
 */
public partial class CampfireFriends : Node3D
{
	sealed class Friend
	{
		public AnimationPlayer Player = null!;
		public string Current = "idle";
		public float Next, Until;
		public int Seed;
	}

	/** What friends do round a fire now and then, and for how long (seconds). */
	static readonly (string clip, float len)[] Moods = [("idle_look", 3.2f), ("wave", 2.4f), ("idle_yawn", 3), ("cheer", 2.2f), ("shrug", 1.8f)];

	readonly List<Friend> _friends = [];
	float _t;

	public CampfireFriends(DriftlingView kind, Vector3 fire, Func<float, float, float> ground, int count = 4, float r = 1.5f, float open = 0)
	{
		Name = "Friends";
		for (var k = 0; k < count; k++)
		{
			// Spread over the far three-quarters of the circle, leaving the camera's side open.
			var a = open + MathF.PI * 0.42f + k / (float)Math.Max(1, count - 1) * MathF.PI * 1.16f;
			float x = fire.X + MathF.Sin(a) * r, z = fire.Z + MathF.Cos(a) * r;
			var (root, player) = kind.Spare();
			root.Position = new Vector3(x, ground(x, z), z);
			// Facing the flames (the model looks along +z).
			root.Rotation = new Vector3(0, MathF.Atan2(fire.X - x, fire.Z - z), 0);
			AddChild(root);
			if (player.HasAnimation("idle"))
			{
				player.Play("idle");
				player.Seek(k * 0.83f % (float)player.GetAnimation("idle").Length, true);
			}
			_friends.Add(new Friend { Player = player, Next = 2 + k * 2.7f, Seed = k });
		}
	}

	void Play(Friend f, string clip)
	{
		if (f.Current == clip || !f.Player.HasAnimation(clip)) return;
		f.Player.Play(clip, 0.4f);
		f.Current = clip;
	}

	public override void _Process(double delta)
	{
		// (Reduced motion: they stand quietly, no waving or cheering.)
		var still = Ui.Settings.Current.Access.ReduceMotion;
		foreach (var f in _friends) f.Player.SpeedScale = still ? 0 : 1;
		if (still) return;
		_t += MathF.Min((float)delta, 0.1f);
		foreach (var f in _friends)
		{
			if (f.Current == "idle" && _t > f.Next)
			{
				var (mood, len) = Moods[(f.Seed * 3 + (int)MathF.Floor(_t / 5)) % Moods.Length];
				Play(f, mood);
				f.Until = _t + len;
			}
			else if (f.Current != "idle" && _t > f.Until)
			{
				Play(f, "idle");
				f.Next = _t + 5 + (f.Seed * 7 + (int)MathF.Floor(_t)) % 8;
			}
		}
	}
}
