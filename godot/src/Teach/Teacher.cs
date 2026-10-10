using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Driftlings.Levels;
using Driftlings.World;
using Godot;

namespace Driftlings.Teaching;

/**
 * The teaching demos on a page (apps/game/src/v2/teach/teacher.ts, demoStage.ts): a little world of
 * its own (a SubViewport with its own World3D: sky, sun, haze and the game's post chain, and the
 * demo island on show), and the demo windows open on it (the intro card's, How it works' on top).
 * Only the top window plays, and the little world is drawn only while one is up; the one under it
 * takes over again when the top one closes. Islands are kept built while they're among the last
 * few shown (the intro's carousel and the library go back and forth).
 *
 * The game's materials read a few global uniforms (the world's palette, its fog and clouds): while
 * a demo shows they're its world's, and the level's come back when the last window closes. (The
 * game sits paused under a card meanwhile, dimmed.)
 */
public partial class Teacher : Node
{
	/** Demo islands kept built. */
	const int Keep = 4;
	/** The window's picture is never drawn wider than this (pixels). */
	const int MaxWidth = 1000;

	Main _main = null!;
	SubViewport _view = null!;
	readonly Dictionary<string, Task<DemoIsland>> _islands = [];
	readonly List<string> _used = [];
	readonly List<DemoWindow> _windows = [];
	DemoIsland? _shown;
	DemoRun? _run;
	WorldShell? _shell;
	/** Bumped whenever another demo is asked for (a slower build mustn't win). */
	int _ask;
	/** The level's look has been swapped for a demo's (to put back). */
	bool _swapped;
	bool _odd;
	float _now;
	/** Drawn at least once since the demo went on: the window may show it. */
	public bool Drawn { get; private set; }

	/** The page's teacher, made the first time it's wanted. */
	public static Teacher Of(Main main)
	{
		if (main.GetNodeOrNull<Teacher>("Teacher") is { } t) return t;
		t = new Teacher { Name = "Teacher", _main = main };
		main.AddChild(t);
		return t;
	}

	public override void _Ready()
	{
		_view = new SubViewport
		{
			Name = "DemoView",
			OwnWorld3D = true,
			Size = new Vector2I(640, 360),
			RenderTargetUpdateMode = SubViewport.UpdateMode.Disabled,
			ScreenSpaceAA = Viewport.ScreenSpaceAAEnum.Smaa,
			HandleInputLocally = false,
			GuiDisableInput = true,
		};
		AddChild(_view);
	}

	public override void _ExitTree()
	{
		// Islands not on show are out of the tree: nothing else would free them.
		foreach (var t in _islands.Values)
			if (t.IsCompletedSuccessfully && IsInstanceValid(t.Result) && !t.Result.IsInsideTree()) t.Result.Free();
		_islands.Clear();
	}

	/** The picture the windows show. */
	public Texture2D Picture => _view.GetTexture();
	/** The run on show (the still frames' step buttons read it). */
	public DemoRun? Run => _run;
	public DemoWindow? Top => _windows.Count > 0 ? _windows[^1] : null;

	/** The demos a level's intro card will show (built ahead, while the level loads). */
	public static List<string> IntroDemos(LevelSpec spec)
	{
		var keys = new List<string>();
		foreach (var l in Ui.Lesson.OfLevel(spec))
			if (!Ui.Progress.HasSeen(l.Id))
				foreach (var k in l.Demos) if (DemoIslands.Has(k) && !keys.Contains(k)) keys.Add(k);
		return keys;
	}

	/**
	 * Under a level's loading card: build the demos its intro card will show (all of the level's for
	 * a capture's `--card intro`). None for the title island, the first lesson or a scripted run.
	 */
	public static async Task PrepareFor(Main main, string name)
	{
		if (Main.Title || name == Prologue.File) return;
		var card = Main.Args.GetValueOrDefault("card");
		List<string> keys;
		if (card == "intro")
		{
			keys = [];
			foreach (var l in Ui.Lesson.OfLevel(main.World.Spec)) foreach (var k in l.Demos) if (DemoIslands.Has(k) && !keys.Contains(k)) keys.Add(k);
		}
		else if (card != null || Ui.Settings.Scripted || Main.Args.ContainsKey("solve") || Driftlings.Play.Watch.Coming) return;
		else keys = IntroDemos(main.World.Spec);
		if (keys.Count == 0) return;
		var t0 = Time.GetTicksMsec();
		try
		{
			await Of(main).Prepare(keys, Main.Args.GetValueOrDefault("warm", "1") != "0");
			GD.Print($"[teach] {keys.Count} demos ready in {Time.GetTicksMsec() - t0} ms");
		}
		catch (Exception e)
		{
			// (A demo that won't build leaves its window dark; the level plays on.)
			GD.PushError($"[teach] the intro's demos failed: {e}");
		}
	}

	/**
	 * Build these demos now (under the loading card), and draw each once at a few moments through its
	 * run with everything that can turn up in it, so nothing compiles when the card shows them.
	 */
	public async Task Prepare(List<string> keys, bool warm)
	{
		_warming = true;
		try
		{
			foreach (var k in keys)
			{
				var isl = await Island(k);
				if (!warm) continue;
				Show(isl);
				var run = _run!;
				_view.Size = new Vector2I(480, 270);
				for (var i = 0; i < run.Frames.Count; i++)
				{
					run.StepFrames(i - run.Frame);
					_shown!.Place();
					run.Update(0, _now);
					_view.RenderTargetUpdateMode = SubViewport.UpdateMode.Once;
					for (var f = 0; f < 2; f++) await ToSignal(GetTree(), SceneTree.SignalName.ProcessFrame);
				}
			}
		}
		finally
		{
			_warming = false;
			Hide();
		}
	}

	/** Drawing the demos built ahead, under the loading card (the frames' own logic waits). */
	bool _warming;

	/** A demo island, built once (and kept while it's among the last few used). */
	Task<DemoIsland> Island(string key)
	{
		if (!_islands.TryGetValue(key, out var t))
		{
			t = BuildIsland(key);
			_islands[key] = t;
		}
		_used.Remove(key);
		_used.Insert(0, key);
		for (var i = _used.Count - 1; i >= Keep; i--)
		{
			var old = _used[i];
			// (Never the one on show.)
			if (_shown?.Key == old) continue;
			_used.RemoveAt(i);
			if (_islands.Remove(old, out var gone)) Drop(gone);
		}
		return t;
	}

	async Task<DemoIsland> BuildIsland(string key)
	{
		var isl = await DemoIsland.Build(_view, key);
		// (Built in the little world, so everything in it is ready; out of it until it's shown.)
		_view.RemoveChild(isl);
		return isl;
	}

	async void Drop(Task<DemoIsland> t)
	{
		try
		{
			var isl = await t;
			if (IsInstanceValid(isl) && isl != _shown) isl.QueueFree();
		}
		catch (Exception)
		{
			// (It never got built: nothing to free.)
		}
	}

	/** Put this demo on (for the window on top). */
	public async void Play(string key)
	{
		var ask = ++_ask;
		Drawn = false;
		if (!DemoIslands.Has(key))
		{
			_run = null;
			return;
		}
		try
		{
			var isl = await Island(key);
			if (ask != _ask || Top == null) return;
			Show(isl);
		}
		catch (OperationCanceledException)
		{
		}
		catch (Exception e)
		{
			GD.PushError($"[teach] demo {key} failed: {e}");
		}
	}

	/** This island on show: in the little world with its world's sky and light, its run from the top. */
	void Show(DemoIsland isl)
	{
		if (_shown != isl)
		{
			if (_shown != null && _shown.IsInsideTree()) _view.RemoveChild(_shown);
			_shown = isl;
			_view.AddChild(isl);
		}
		isl.Camera.Current = true;
		// The world's sky, sun and air, as a level's shell (this sets the demo's look in the globals).
		DropShell();
		_shell = WorldShell.Build(_view, isl.Theme, isl.World.Size, isl.Tod, isl.Weather);
		KitLife.SetLook(isl.Theme);
		_swapped = true;
		Dress(_shell);
		_run = new DemoRun(isl);
		Drawn = false;
	}

	/** The demo's shell graded as the game is (the player's settings), with no tilt-shift and lighter work. */
	void Dress(WorldShell shell)
	{
		var env = shell.Env.Environment;
		env.SsaoEnabled = false;
		shell.Sun.DirectionalShadowMaxDistance = 60;
		shell.Sun.DirectionalShadowMode = DirectionalLight3D.ShadowMode.Orthogonal;
		shell.SetHaze(0.6f);
		var post = shell.Post;
		var game = _main.Shell?.Post;
		post.Tilt = 0;
		if (game == null) return;
		post.Vibrance = game.Vibrance;
		post.Contrast = game.Contrast;
		post.Warmth = game.Warmth;
		post.Exposure = game.Exposure;
		post.Vignette = game.Vignette * 0.5f;
		post.Bloom = game.Bloom;
	}

	/** The last demo's sky and air out of the little world (one environment in it at a time). */
	void DropShell()
	{
		if (_shell == null) return;
		_view.RemoveChild(_shell);
		_shell.QueueFree();
		_shell = null;
	}

	/** Nothing on show: the little world stops drawing, and the level's look comes back. */
	void Hide()
	{
		_ask++;
		_run = null;
		if (_shown != null && _shown.IsInsideTree()) _view.RemoveChild(_shown);
		_shown = null;
		DropShell();
		_view.RenderTargetUpdateMode = SubViewport.UpdateMode.Disabled;
		Drawn = false;
		RestoreLook();
	}

	/** The level's own palette, fog and kit look in the globals again. */
	void RestoreLook()
	{
		if (!_swapped || _main.Shell == null) return;
		_swapped = false;
		var shell = _main.Shell;
		shell.Theme.Apply();
		KitLife.SetLook(shell.Theme);
		shell.SetTimeOfDay(shell.Tod);
	}

	/** A window opens on top: it plays now. */
	public void Open(DemoWindow w)
	{
		_windows.Add(w);
		Play(w.Key);
	}

	/** A window closes: the one under it (if any) plays again. */
	public void Close(DemoWindow w)
	{
		var was = Top;
		_windows.Remove(w);
		if (was != w) return;
		if (Top is { } under) Play(under.Key);
		else Hide();
	}

	/** The top window's demo changed. */
	public void Changed(DemoWindow w)
	{
		if (w == Top) Play(w.Key);
	}

	/** The top window's size in pixels: the little world draws at it (less on the low tier). */
	public void SizeFor(Vector2 pixels)
	{
		var k = Gfx.Quality.Starting() == Gfx.Tier.Low || Ui.Settings.Current.Graphics.Preset == "low" ? 0.6f : 1;
		var w = MathF.Min(MaxWidth, pixels.X * k);
		var size = new Vector2I(Math.Max(16, (int)MathF.Round(w)), Math.Max(16, (int)MathF.Round(w * pixels.Y / MathF.Max(1, pixels.X))));
		if (_view.Size != size) _view.Size = size;
		if (_shown != null) _shown.Aspect = size.X / (float)size.Y;
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Teacher");
		var dt = MathF.Min((float)delta, 0.1f);
		_now += dt;
		if (_warming) return;
		var top = Top;
		if (top == null || _run == null || !top.IsVisibleInTree())
		{
			_view.RenderTargetUpdateMode = SubViewport.UpdateMode.Disabled;
			return;
		}
		_shown!.Place();
		var draw = _run.Update(dt, _now);
		// Every other frame on the low tier (the picture holds in between).
		_odd = !_odd;
		var low = Ui.Settings.Current.Graphics.Preset == "low";
		if (low && _odd && Drawn && !_run.Still) draw = false;
		_view.RenderTargetUpdateMode = draw || !Drawn ? SubViewport.UpdateMode.Once : SubViewport.UpdateMode.Disabled;
		// (The picture shown from the frame after its first draw.)
		if (draw) Drawn = true;
	}
}
