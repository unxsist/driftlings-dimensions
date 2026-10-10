using System;
using Godot;

namespace Driftlings.Ui;

/**
 * The frame rate and what a frame costs (gfx/stats.ts), for judging the port on real hardware, as
 * Settings › Graphics › Performance stats has it: off, the frame rate, or everything (F3 steps
 * through them).
 */
public partial class StatsOverlay : CanvasLayer
{
	Label _l = null!;
	double _acc;
	int _frames;
	double _worst;
	public Tools.HitchLog? Hitches;
	public Gfx.QualityLadder? Ladder;

	public override void _Ready()
	{
		Layer = 20;
		var p = UiKit.Panel(new StyleBoxFlat { BgColor = new Color(0.16f, 0.08f, 0.05f, 0.72f), ContentMarginLeft = 10, ContentMarginRight = 10, ContentMarginTop = 6, ContentMarginBottom = 6, CornerRadiusBottomLeft = 8, CornerRadiusBottomRight = 8, CornerRadiusTopLeft = 8, CornerRadiusTopRight = 8 });
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		p.Position = new Vector2(8, 190);
		_l = UiKit.Text("", 13, new Color("#ffe8c8"), "body", 700);
		p.AddChild(_l);
		AddChild(p);
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("StatsOverlay");
		var mode = Settings.Current.Graphics.Stats;
		var show = mode != "off";
		if (Visible != show) Visible = show;
		if (!show) return;
		_acc += delta;
		_frames++;
		_worst = Math.Max(_worst, delta);
		if (_acc < 0.5) return;
		var fps = _frames / _acc;
		_l.Text = mode == "fps" ? $"{fps:0} fps · {1000 / fps:0.0} ms" : $"{fps:0} fps · {1000 / fps:0.0} ms (worst {_worst * 1000:0})\n" +
			$"draws {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalDrawCallsInFrame)} · tris {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalPrimitivesInFrame) / 1000}k · vram {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.VideoMemUsed) / 1048576} MB\n" +
			(Hitches is { } h ? $"p50 {h.Percentile(0.5):0.0} ms · p99 {h.Percentile(0.99):0.0} ms · hitches {h.SlowFrames} (worst {h.Worst * 1000:0} ms)\nGCs {h.Collections} · pipelines in play {h.PipelinesInPlay} · loaded in {h.LoadMs} ms\n" : "") +
			$"{DisplayServer.WindowGetSize().X}×{DisplayServer.WindowGetSize().Y} · scale {DisplayServer.ScreenGetScale():0.#} · quality {(Ladder is { } q ? Gfx.Quality.Name(q.Tier) + (q.Auto ? " auto" : "") : "?")} (F4) · 3D at {GetViewport().Scaling3DScale * 100:0}%\n" +
			$"{RenderingServer.GetCurrentRenderingMethod()} · {RenderingServer.GetVideoAdapterName()}";
		_acc = 0;
		_frames = 0;
		_worst = 0;
	}

	/** F3: off, the frame rate, everything, off again (kept in the settings). */
	public static void Step() => Settings.Update(s => s.Graphics.Stats = s.Graphics.Stats switch { "off" => "fps", "fps" => "full", _ => "off" });
}
