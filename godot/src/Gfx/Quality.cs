using System;
using Godot;

namespace Driftlings.Gfx;

/**
 * The graphics tiers, as a table of knobs (gfx/autoQuality.ts and the web's presets, plus what a
 * native build can do that the web can't): how many pixels the 3D is drawn at (then scaled up
 * with FSR 1 to the window), SSAO, shadows, bloom and tilt-shift, the grass's share, the
 * anti-aliasing. A tier is a ceiling: the ladder (QualityLadder) steps down from it on measured
 * frame times. The tier is kept per machine (user://graphics.cfg), never in a save.
 */
public enum Tier { Low, Medium, High, Ultra }

public static class Quality
{
	/** Most pixels the 3D is drawn at, per tier (megapixels; Ultra: the window's own). */
	static readonly float[] Megapixels = [1.5f, 2.6f, 4.2f, float.MaxValue];
	const string File = "user://graphics.cfg";

	public static string Name(Tier t) => t.ToString().ToLowerInvariant();

	/** The tier this machine last settled on (High the first time, as the web starts). */
	public static Tier Saved()
	{
		var cfg = new ConfigFile();
		if (cfg.Load(File) != Error.Ok) return Tier.High;
		return Enum.TryParse<Tier>((string)cfg.GetValue("graphics", "tier", "High"), out var t) ? t : Tier.High;
	}

	/** Keep the tier, and whether the player chose it (then the ladder leaves it alone). */
	public static void Save(Tier t, bool chosen)
	{
		var cfg = new ConfigFile();
		cfg.Load(File);
		cfg.SetValue("graphics", "tier", t.ToString());
		cfg.SetValue("graphics", "chosen", chosen);
		cfg.Save(File);
	}

	/** A capture or a script (`--shot`, `--bot`, `--quality`): its tier is fixed, never stepped down. */
	public static bool Scripted => (Main.Args.ContainsKey("shot") || Main.Args.ContainsKey("bot") || Main.Args.ContainsKey("quality")) && !Main.Args.ContainsKey("auto-quality");

	/**
	 * The tier a level starts on: `--quality <tier>`, else High for scripts, else this machine's own.
	 * (What's made once for a level, like particle counts, is made for it.)
	 */
	public static Tier Starting() =>
		Main.Args.TryGetValue("quality", out var qs) && Enum.TryParse<Tier>(qs, true, out var qt) ? qt : Scripted ? Tier.High : Saved();

	public static bool Chosen()
	{
		var cfg = new ConfigFile();
		return cfg.Load(File) == Error.Ok && (bool)cfg.GetValue("graphics", "chosen", false);
	}

	/** Put a tier into effect on a level in play. */
	public static void Apply(Main main, Tier t)
	{
		var vp = main.GetViewport();
		var px = DisplayServer.WindowGetSize();
		var mp = px.X * (float)px.Y / 1e6f;
		var scale = MathF.Min(1, MathF.Sqrt(Megapixels[(int)t] / MathF.Max(0.1f, mp)));
		// FSR 1 when drawing below the window's pixels: sharper than a plain stretch, nearly free.
		vp.Scaling3DMode = scale < 0.999f ? Viewport.Scaling3DModeEnum.Fsr : Viewport.Scaling3DModeEnum.Bilinear;
		vp.Scaling3DScale = scale;
		vp.ScreenSpaceAA = t >= Tier.Medium ? Viewport.ScreenSpaceAAEnum.Smaa : Viewport.ScreenSpaceAAEnum.Fxaa;
		var shell = main.Shell;
		shell.Env.Environment.SsaoEnabled = t >= Tier.High;
		shell.Sun.ShadowEnabled = t >= Tier.Medium;
		shell.Sun.DirectionalShadowMaxDistance = t >= Tier.High ? 140 : 80;
		shell.Post.Tilt = t >= Tier.Medium ? 0.6f : 0;
		shell.Post.Bloom = t >= Tier.Medium && !Main.Args.ContainsKey("noglow");
		if (main.Decor.Grass?.Multimesh is { } grass)
			grass.VisibleInstanceCount = t >= Tier.High ? -1 : (int)(grass.InstanceCount * (t == Tier.Medium ? 0.5f : 0.25f));
		RenderingServer.DirectionalShadowAtlasSetSize(t == Tier.Ultra ? 8192 : t == Tier.High ? 4096 : 2048, true);
	}
}

/**
 * Steps the tier down while the game can't hold its frames (gfx/autoQuality.ts): after the level
 * has settled, every few seconds, if the median frame is over 22 ms (under 45 fps) or the 99th
 * percentile over 40 ms, one tier down, and it's remembered. Never up, never below Low, and never
 * once the player has picked a tier with F4.
 */
public partial class QualityLadder : Node
{
	Main _main = null!;
	double _clock;
	double _nextLook = 4;
	public Tier Tier { get; private set; }
	public bool Auto { get; private set; }

	public static QualityLadder Attach(Main main, Tier start, bool auto)
	{
		var q = new QualityLadder { Name = "Quality", _main = main, Tier = start, Auto = auto };
		main.AddChild(q);
		Quality.Apply(main, start);
		return q;
	}

	/** F4: the next tier down, round to Ultra after Low; the player's choice from then on. */
	public void Cycle()
	{
		Tier = Tier == Tier.Low ? Tier.Ultra : Tier - 1;
		Auto = false;
		Quality.Apply(_main, Tier);
		Quality.Save(Tier, true);
	}

	public override void _Process(double delta)
	{
		if (!Auto || Tier == Tier.Low || _main.Hitches == null) return;
		_clock += delta;
		if (_clock < _nextLook) return;
		_nextLook = _clock + 3;
		var h = _main.Hitches;
		if (h.Percentile(0.5) <= 22.2f && h.Percentile(0.99) <= 40) return;
		Tier--;
		GD.Print($"[quality] stepping down to {Quality.Name(Tier)} (median {h.Percentile(0.5):0.0} ms, p99 {h.Percentile(0.99):0.0} ms)");
		Tools.HitchLog.Note($"quality {Quality.Name(Tier)}");
		Quality.Apply(_main, Tier);
		Quality.Save(Tier, false);
		h.ResetWindow();
		// Give the new tier a moment before judging it.
		_nextLook = _clock + 4;
	}
}
