using System;
using Godot;

namespace Driftlings.Ui;

/** F3: the frame rate and what a frame costs (gfx/stats.ts), for judging the port on real hardware. */
public partial class StatsOverlay : CanvasLayer
{
	Label _l = null!;
	double _acc;
	int _frames;
	double _worst;
	public string Quality = "high";
	public Tools.HitchLog? Hitches;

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
		_acc += delta;
		_frames++;
		_worst = Math.Max(_worst, delta);
		if (_acc < 0.5) return;
		var fps = _frames / _acc;
		_l.Text = $"{fps:0} fps · {1000 / fps:0.0} ms (worst {_worst * 1000:0})\n" +
			$"draws {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalDrawCallsInFrame)} · tris {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalPrimitivesInFrame) / 1000}k · vram {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.VideoMemUsed) / 1048576} MB\n" +
			(Hitches is { } h ? $"hitches {h.SlowFrames} (worst {h.Worst * 1000:0} ms) · GCs {h.Collections} · pipelines {h.PipelinesInPlay}\n" : "") +
			$"{DisplayServer.WindowGetSize().X}×{DisplayServer.WindowGetSize().Y} · scale {DisplayServer.ScreenGetScale():0.#} · quality {Quality} (F4)\n" +
			$"{RenderingServer.GetCurrentRenderingMethod()} · {RenderingServer.GetVideoAdapterName()}";
		_acc = 0;
		_frames = 0;
		_worst = 0;
	}
}
