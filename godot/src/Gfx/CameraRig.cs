using System;
using Godot;

namespace Driftlings.Gfx;

/**
 * One zoom scalar (0 = overview, 1 = down among the Driftlings) drives distance, pitch, field of
 * view and how strong the miniature effect is (apps/game/src/v2/gfx/cameraRig.ts). Drag orbits;
 * the target eases to a focus.
 */
public partial class CameraRig : Node3D
{
	public Camera3D Camera { get; } = new() { Near = 0.1f, Far = 2000, Current = true };
	public Vector3 Target;
	public Vector3 Goal;
	public float Yaw = 1.15f;
	public float PitchBias;
	public float? PitchBiasGoal;
	public float Zoom = 0.2f;
	public float ZoomGoal = 0.2f;
	Vector3 _overview;

	public override void _Ready() => AddChild(Camera);

	public void SetOverview(Vector3 p)
	{
		_overview = p;
		Goal = p;
		Target = p;
	}

	public void FocusOn(Vector3? p) => Goal = p ?? _overview;

	float _shake;
	float _shakeTime;

	/** A jolt (a bomb going off): the camera shakes a moment, easing out, unless the player has turned shaking or motion off. */
	public void Shake(float amount)
	{
		var a = Ui.Settings.Current.Access;
		if (!a.ScreenShake || a.ReduceMotion) return;
		_shake = MathF.Max(_shake, amount);
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("CameraRig");
		Step((float)delta);
	}

	public void Step(float dt)
	{
		var k = 1 - MathF.Exp(-dt * 28);
		Zoom += (ZoomGoal - Zoom) * (1 - MathF.Exp(-dt * 22));
		if (PitchBiasGoal is { } pg)
		{
			PitchBias += (pg - PitchBias) * (1 - MathF.Exp(-dt * 3));
			if (MathF.Abs(pg - PitchBias) < 1e-4f)
			{
				PitchBias = pg;
				PitchBiasGoal = null;
			}
		}
		Target = Target.Lerp(Goal, k);
		Place(Camera, Target, Yaw, PitchBias, Zoom);
		if (_shake > 0.001f)
		{
			_shakeTime += dt;
			_shake *= MathF.Exp(-dt * 6);
			var d = Mathf.Lerp(78f, 4.2f, MathF.Pow(Zoom, 0.7f)) * 0.012f * _shake;
			Camera.GlobalPosition += new Vector3(MathF.Sin(_shakeTime * 47), MathF.Sin(_shakeTime * 61 + 1), MathF.Sin(_shakeTime * 53 + 2)) * d;
		}
	}

	/** Where the rig puts a camera looking at `target` from `yaw`, tilted by `pitchBias`, at `zoom`. */
	public static void Place(Camera3D c, Vector3 target, float yaw, float pitchBias, float zoom)
	{
		var dist = Mathf.Lerp(78f, 4.2f, MathF.Pow(zoom, 0.7f));
		var pitch = Mathf.Lerp(0.62f, 0.16f, zoom) + pitchBias;
		c.Fov = Mathf.Lerp(30f, 42f, zoom);
		c.GlobalPosition = new Vector3(
			target.X + MathF.Sin(yaw) * MathF.Cos(pitch) * dist,
			target.Y + MathF.Sin(pitch) * dist,
			target.Z + MathF.Cos(yaw) * MathF.Cos(pitch) * dist);
		c.LookAt(new Vector3(target.X, target.Y + Mathf.Lerp(0f, 0.5f, zoom), target.Z), Vector3.Up);
	}

	/** The world ray under a screen point. */
	public (Vector3 from, Vector3 dir) RayAt(Vector2 screen) => (Camera.ProjectRayOrigin(screen), Camera.ProjectRayNormal(screen));
}
