using System;
using Driftlings.Ui;
using Driftlings.World;
using Godot;

namespace Driftlings.Gfx;

/**
 * The graphics, put into effect (apps/game/src/v2/ui/applySettings.ts and the web's presets):
 * how many pixels the 3D is drawn at (then scaled up with FSR 1 to the window), anti-aliasing,
 * shadows, ambient occlusion, bloom, tilt-shift, the grade, grass, haze and wind. The settings'
 * preset is a tier; the ladder (QualityLadder) steps it down on measured frame times until the
 * player picks one. Everything applies live, as the settings board changes it.
 */
public enum Tier { Low, Medium, High, Ultra }

public static class Quality
{
	/** Most pixels the 3D is drawn at, per tier (megapixels; Ultra: the window's own). */
	static readonly float[] Megapixels = [1.5f, 2.6f, 4.2f, float.MaxValue];

	/**
	 * The game's own grade, under the player's colour settings (ui/applySettings.ts GRADE); haze
	 * scales each world's own: 0.5625 keeps the Meadow's where it was.
	 */
	public const float GradeSaturation = 0.3f, GradeContrast = 1.1f, GradeVignette = 0.85f, GradeExposure = 1.02f, GradeHaze = 0.5625f, GradeTilt = 0.6f;

	public static string Name(Tier t) => t.ToString().ToLowerInvariant();

	/** The settings' preset as a tier (custom: as high). */
	public static Tier TierOf(string preset) => preset switch
	{
		"low" => Tier.Low,
		"medium" => Tier.Medium,
		"ultra" => Tier.Ultra,
		_ => Tier.High,
	};

	public static readonly StringName Wind = "wind";

	/** A capture or a script (`--shot`, `--bot`, `--quality`): its tier is fixed, never stepped down. */
	public static bool Scripted => (Main.Args.ContainsKey("shot") || Main.Args.ContainsKey("bot") || Main.Args.ContainsKey("quality")) && !Main.Args.ContainsKey("auto-quality");

	/**
	 * The tier a level starts on: `--quality <tier>`, else the settings' preset (scripts play on the
	 * defaults: high). What's made once for a level, like particle counts, is made for it.
	 */
	public static Tier Starting() =>
		Main.Args.TryGetValue("quality", out var qs) && Enum.TryParse<Tier>(qs, true, out var qt) ? qt : TierOf(Settings.Current.Graphics.Preset);

	/** Put the graphics settings into effect on a level in play. */
	public static void Apply(Main main, Settings.GraphicsSet g)
	{
		ApplyView(main.GetViewport(), g);
		ApplyShell(main.Shell, g);
		RenderingServer.GlobalShaderParameterSet(Wind, g.Wind);
		// Grass: the setting's share of the world's own (the grass was scattered at the densest).
		if (main.Decor.Grass?.Multimesh is { } grass)
			grass.VisibleInstanceCount = (int)(grass.InstanceCount * Math.Clamp(g.Grass / 1.5f, 0, 1));
	}

	/** How the 3D is drawn into the window: the render scale (under the tier's pixel budget), anti-aliasing, the frame cap. */
	public static void ApplyView(Viewport vp, Settings.GraphicsSet g)
	{
		var tier = TierOf(g.Preset);
		var px = DisplayServer.WindowGetSize();
		var mp = px.X * (float)px.Y / 1e6f;
		// The render scale under the tier's pixel budget (high-resolution screens draw fewer).
		var scale = MathF.Min(g.RenderScale, MathF.Sqrt(Megapixels[(int)tier] / MathF.Max(0.1f, mp)));
		scale = Math.Clamp(scale, 0.35f, 1);
		// FSR 1 when drawing below the window's pixels: sharper than a plain stretch, nearly free.
		vp.Scaling3DMode = scale < 0.999f ? Viewport.Scaling3DModeEnum.Fsr : Viewport.Scaling3DModeEnum.Bilinear;
		vp.Scaling3DScale = scale;
		vp.ScreenSpaceAA = g.Antialias switch
		{
			"fxaa" => Viewport.ScreenSpaceAAEnum.Fxaa,
			"smaa" => Viewport.ScreenSpaceAAEnum.Smaa,
			_ => Viewport.ScreenSpaceAAEnum.Disabled,
		};
		vp.Msaa3D = g.Antialias == "msaa" ? Viewport.Msaa.Msaa4X : Viewport.Msaa.Disabled;
		vp.UseTaa = g.Antialias == "taa";
		Engine.MaxFps = g.FpsCap;
	}

	/** A world's shell (a level's, Create's): its shading, shadows, haze and look. */
	public static void ApplyShell(WorldShell shell, Settings.GraphicsSet g)
	{
		shell.Env.Environment.SsaoEnabled = g.Ao;
		ApplyShadows(shell.Sun, g);
		ApplyLook(shell.Post, g, shell.Theme.BloomK);
		shell.SetHaze(g.Haze * GradeHaze);
	}

	/** A sun's shadows, as the settings have them. */
	public static void ApplyShadows(DirectionalLight3D sun, Settings.GraphicsSet g)
	{
		sun.ShadowEnabled = g.Shadows != "off";
		sun.DirectionalShadowMaxDistance = g.Shadows is "high" or "ultra" ? 140 : 80;
		RenderingServer.DirectionalShadowAtlasSetSize(g.Shadows switch { "ultra" => 8192, "high" => 4096, "medium" => 2048, _ => 1024 }, true);
	}

	/**
	 * The look, from the player's sliders over the fixed grade: tilt-shift (at most `maxTilt`: the
	 * galaxy keeps its own gentle blur as the most), bloom (the world's share `bloomK`), vignette,
	 * colour and brightness.
	 */
	public static void ApplyLook(PostChain post, Settings.GraphicsSet g, float bloomK = 1, float maxTilt = float.MaxValue)
	{
		post.Tilt = g.Dof == "off" ? 0 : MathF.Min(maxTilt, g.DofStrength * GradeTilt);
		post.Bloom = g.Bloom > 0 && !Main.Args.ContainsKey("noglow");
		post.BloomStrength = g.Bloom * bloomK;
		post.Vignette = g.Vignette * GradeVignette;
		post.Vibrance = g.Saturation + GradeSaturation;
		post.Contrast = g.Contrast * GradeContrast;
		post.Warmth = g.Warmth;
		post.Exposure = g.Exposure * GradeExposure;
	}
}

/**
 * Steps the preset down while the game can't hold its frames (gfx/autoQuality.ts): after the level
 * has settled, every few seconds, if the median frame is over 22 ms (under 45 fps) or the 99th
 * percentile over 40 ms, one tier down, and it's remembered. Never up, never below low, and never
 * once the player has picked graphics themselves.
 */
public partial class QualityLadder : Node
{
	Main _main = null!;
	double _clock;
	double _nextLook = 4;
	public Tier Tier => Quality.TierOf(Settings.Current.Graphics.Preset);
	public bool Auto { get; private set; }

	public static QualityLadder Attach(Main main, bool auto)
	{
		var q = new QualityLadder { Name = "Quality", _main = main, Auto = auto };
		main.AddChild(q);
		Quality.Apply(main, Settings.Current.Graphics);
		Settings.Changed += q.OnSettings;
		return q;
	}

	public override void _ExitTree() => Settings.Changed -= OnSettings;

	void OnSettings(Settings s)
	{
		if (s.Graphics.Chosen) Auto = false;
		Quality.Apply(_main, s.Graphics);
	}

	/** F4: the next preset down, round to ultra after low; the player's choice from then on. */
	public void Cycle()
	{
		var next = Tier == Tier.Low ? Tier.Ultra : Tier - 1;
		Settings.Update(s =>
		{
			Settings.ApplyPreset(s.Graphics, Quality.Name(next));
			s.Graphics.Chosen = true;
		});
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Quality");
		if (!Auto || Tier == Tier.Low || _main.Hitches == null) return;
		_clock += delta;
		if (_clock < _nextLook) return;
		_nextLook = _clock + 3;
		var h = _main.Hitches;
		if (h.Percentile(0.5) <= 22.2f && h.Percentile(0.99) <= 40) return;
		var down = Tier - 1;
		GD.Print($"[quality] stepping down to {Quality.Name(down)} (median {h.Percentile(0.5):0.0} ms, p99 {h.Percentile(0.99):0.0} ms)");
		Tools.HitchLog.Note($"quality {Quality.Name(down)}");
		Settings.Update(s => Settings.ApplyPreset(s.Graphics, Quality.Name(down)));
		h.ResetWindow();
		// Give the new tier a moment before judging it.
		_nextLook = _clock + 4;
	}
}
