using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.Gfx;

/**
 * The warm-up (apps/game/src/v2/gfx/warmUp.ts). Godot builds a render pipeline the first time a
 * material is drawn a given way (lit, in the shadow pass, see-through…), and the frame waits for
 * it: in play that's a hitch, when a plank is laid, a signpost planted, or the camera turns to
 * something it hasn't looked at yet. So under the loading card, one of everything play can add is
 * held in front of the camera while the camera looks round the island from every side, above and
 * below, far and near.
 */
public static class WarmUp
{
	public static async Task Run(Main main)
	{
		var rig = main.Rig;
		var rack = new Node3D { Name = "WarmRack", Position = new Vector3(0, -0.4f, -6) };
		rig.Camera.AddChild(rack);
		var items = new List<Node3D>();
		items.AddRange(main.Driftlings.WarmModels());
		items.AddRange(main.Session.WarmModels());
		var x = -0.45f * items.Count;
		foreach (var n in items)
		{
			n.Position = new Vector3(x, 0, 0);
			rack.AddChild(n);
			x += 0.9f;
		}
		Ui.ResultsCard.Prepare();
		// A puff of dirt (its particles draw nothing until the first burst).
		var ahead = rig.Camera.GlobalPosition - rig.Camera.GlobalBasis.Z * 6;
		main.Dirt.Burst(ahead, 12, 0.2f);
		var (yaw, pitch, zoom, target) = (rig.Yaw, rig.PitchBias, rig.Zoom, rig.Target);
		// The opening view, round the island a quarter at a time, from below, and down close.
		(float yaw, float pitch, float zoom)[] views =
		[
			(yaw, pitch, zoom),
			(yaw + MathF.PI / 2, 0.1f, 0.05f),
			(yaw + MathF.PI, 0.1f, 0.05f),
			(yaw + MathF.PI * 1.5f, 0.1f, 0.05f),
			(yaw, -0.9f, 0),
			(yaw, pitch, 0.85f),
		];
		static double Pipes() => Performance.GetMonitor(Performance.Monitor.PipelineCompilationsDraw) + Performance.GetMonitor(Performance.Monitor.PipelineCompilationsSpecialization)
			+ Performance.GetMonitor(Performance.Monitor.PipelineCompilationsMesh) + Performance.GetMonitor(Performance.Monitor.PipelineCompilationsSurface);
		var t0 = Time.GetTicksMsec();
		var p0 = Pipes();
		var k = 0;
		foreach (var (y, p, z) in views)
		{
			// (Every other view, the island drawn all over with the cutaway window's twin.)
			main.Terrain.Warming = k++ % 2 == 1;
			rig.Yaw = y;
			rig.PitchBias = p;
			rig.Zoom = rig.ZoomGoal = z;
			rig.Step(0);
			main.Dirt.Burst(rig.Camera.GlobalPosition - rig.Camera.GlobalBasis.Z * 6, 4, 0.1f);
			for (var f = 0; f < 3; f++) await main.ToSignal(main.GetTree(), SceneTree.SignalName.ProcessFrame);
		}
		main.Terrain.Warming = false;
		GD.Print($"[warm] {Time.GetTicksMsec() - t0} ms, {Pipes() - p0} pipelines compiled");
		rack.QueueFree();
		rig.Yaw = yaw;
		rig.PitchBias = pitch;
		rig.Zoom = rig.ZoomGoal = zoom;
		rig.Target = rig.Goal = target;
		rig.Step(0);
	}
}
