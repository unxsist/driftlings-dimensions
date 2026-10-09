using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Sim;
using Godot;
using Input = Driftlings.Sim.Input;

namespace Driftlings.Create;

/**
 * Testing an island (create/test.ts): the level plays in the game's own play scene (Main), from
 * its spec in memory, on the very island the editor grew (its bake is handed over, so nothing is
 * baked again). Every run that finishes is kept; leaving play (the HUD's map or home, the results
 * card) comes back to the editor, which offers the best passing run as the clear.
 */
public static class TestRun
{
	/** A finished run: its replay and how it went. */
	public sealed record Run(string Replay, int Saved, int Total, long Score, int Stars, int Ticks, bool Passed);

	/** An island out for a test: which, its spec as text, and the runs so far. */
	public sealed class Handoff(string id, string text)
	{
		public readonly string Id = id;
		public readonly string Text = text;
		public readonly List<Run> Runs = [];
	}

	/** Coming back from a test: the island, and its best passing run (null: none passed). */
	public sealed record Return(string Id, Run? Best);

	/** The island in play now (null: play is the campaign's). */
	public static Handoff? Active { get; private set; }
	/** Just back from a test (the editor reads it once). */
	public static Return? Back;

	public static bool Testing => Active != null;

	/** The level text Main plays under this name, while it's a test. */
	public static string? TextFor(string name) => Active is { } a && a.Id == name ? a.Text : null;

	/** The island's own name, for the loading card, while it's a test. */
	public static string? NameFor(string name) => TextFor(name) is { } t ? Spec.Parse(t)["name"]?.AsString : null;

	/** Off to play: the island current, its picture taken, the draft kept, its bake handed over. */
	public static async void Start(Editor ed)
	{
		if (Active != null) return;
		await ed.Settle();
		if (ed.Island.Current is not { } grown) return;
		ed.Save();
		// A fresh picture for My islands while we're at it.
		if (await Snapshot.Take(ed, 320, 180) is { } pic) Drafts.PutPicture(ed.Record.Id, pic);
		var text = Spec.Write(ed.Spec);
		World.BakedIslands.Save(ed.Record.Id, text, grown.Bake);
		Active = new Handoff(ed.Record.Id, text);
		Main.Picked = ed.Record.Id;
		ed.Away = true;
		ed.GetTree().ChangeSceneToFile("res://scenes/main.tscn");
	}

	/** A run finished in play (PlaySession calls this at the end of every run). */
	public static void Finished(PathLevel level, PathSim sim, IReadOnlyList<Input> inputs, Score3 score)
	{
		if (Active == null) return;
		var replay = ReplayCodec.Encode(new Replay(Sim.Version.SIM_VERSION, 1, sim.Tick, [.. inputs]));
		Active.Runs.Add(new Run(replay, score.Saved, level.Driftlings, score.Total, score.Stars, sim.Tick, score.Passed));
	}

	/** Leave play for the editor (what the HUD's map and home do while testing). */
	public static void Leave(SceneTree tree)
	{
		if (Active is not { } a) return;
		var best = a.Runs.Where(r => r.Passed).OrderByDescending(r => r.Score).FirstOrDefault();
		Back = new Return(a.Id, best);
		Active = null;
		Main.Picked = null;
		tree.ChangeSceneToFile("res://scenes/create.tscn");
	}
}

/**
 * A picture of the island for its card (create/publish.ts snapshot): the camera framed on the whole
 * island from a pleasant angle, the editor's markings and boards hidden, a few frames drawn, then
 * the frame copied, cropped to 16:9 and scaled down.
 */
public static class Snapshot
{
	public static async System.Threading.Tasks.Task<Image?> Take(Editor ed, int w = 480, int h = 270)
	{
		var rig = ed.Rig;
		var keep = (rig.Goal, rig.Target, rig.Yaw, rig.PitchBias, rig.Zoom, rig.ZoomGoal);
		ed.Away = true;
		ed.Overlay.Visible = false;
		ed.Labels.Visible = false;
		ed.Ui.Visible = false;
		ed.Props.HideGhost();
		Image? img = null;
		try
		{
			ed.FrameIsland(true, true);
			rig.Yaw = 0.8f;
			rig.PitchBias = 0.05f;
			var b = Geometry.Bounds(ed.Spec, 4);
			for (var k = 0; k < 6; k++)
			{
				var g = rig.Goal;
				g.Y = b.y;
				rig.Goal = rig.Target = g;
				rig.Zoom = rig.ZoomGoal;
				await ed.ToSignal(RenderingServer.Singleton, RenderingServer.SignalName.FramePostDraw);
			}
			img = ed.GetViewport().GetTexture().GetImage();
		}
		catch (Exception e)
		{
			GD.PushWarning($"[create] snapshot: {e.Message}");
		}
		finally
		{
			(rig.Goal, rig.Target, rig.Yaw, rig.PitchBias, rig.Zoom, rig.ZoomGoal) = keep;
			ed.Overlay.Visible = true;
			ed.Labels.Visible = true;
			ed.Ui.Visible = true;
			ed.Away = false;
		}
		if (img == null) return null;
		// Crop the middle to 16:9, then scale down.
		int sw = img.GetWidth(), sh = img.GetHeight();
		int cw = Math.Min(sw, sh * 16 / 9), ch = Math.Min(sh, sw * 9 / 16);
		var crop = img.GetRegion(new Rect2I((sw - cw) / 2, (sh - ch) / 2, cw, ch));
		crop.Resize(w, h, Image.Interpolation.Lanczos);
		return crop;
	}
}
