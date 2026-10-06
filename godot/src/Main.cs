using System;
using System.Collections.Generic;
using Driftlings.Gfx;
using Driftlings.Terrain;
using Driftlings.World;
using Godot;

namespace Driftlings;

/**
 * The slice's entry point: a level in play. Command-line options after `--`:
 *   --level <name>      the level file (first-steps)
 *   --tod <0..1>        time of day
 *   --zoom, --yaw, --pitch   the camera (the level's opening view unset); --focus x,z where it looks
 *   --warm 0            skip the warm-up (captures); --alloc-check, --hitch-ms <ms>: the hitch log
 *   --solve             play the level's own solution; --bot plays it through the pointer
 *   --speed <1|2|4>     start at this speed
 *   --shot <png>        capture: save a frame and quit (--frames N, --at <seconds of play>)
 */
public partial class Main : Node3D
{
	public static Dictionary<string, string> Args { get; } = ParseArgs();
	/** The level the menu picked (the command line's `--level` wins). */
	public static string? Picked;
	Ui.StatsOverlay? _stats;
	public Tools.HitchLog Hitches { get; private set; } = null!;
	int _quality;
	public LevelWorld World { get; private set; } = null!;
	public WorldShell Shell { get; private set; } = null!;
	public TerrainView Terrain { get; private set; } = null!;
	public CameraRig Rig { get; private set; } = null!;
	public Stage Stage { get; private set; } = null!;
	public Decor Decor { get; private set; } = null!;
	public Actors.DriftlingView Driftlings { get; private set; } = null!;
	/** Puffs and clumps thrown up by what happens in play. */
	public Dirt Dirt { get; private set; } = null!;
	public Play.PlaySession Session { get; private set; } = null!;

	static Dictionary<string, string> ParseArgs()
	{
		var d = new Dictionary<string, string>();
		var a = OS.GetCmdlineUserArgs();
		for (var i = 0; i < a.Length; i++)
		{
			if (!a[i].StartsWith("--")) continue;
			var k = a[i][2..];
			d[k] = i + 1 < a.Length && !a[i + 1].StartsWith("--") ? a[++i] : "1";
		}
		return d;
	}

	/** The level is built and warmed: play runs, the keys work. */
	bool _live;

	public override void _Ready()
	{
		// A plain launch starts at the level menu; scripts and captures name their level.
		if (Picked == null && !Args.ContainsKey("level") && !Args.ContainsKey("shot") && !Args.ContainsKey("bot"))
		{
			CallDeferred(MethodName.ToMenu);
			return;
		}
		Load(Args.GetValueOrDefault("level", Picked ?? "first-steps"));
	}

	SignalAwaiter Frame() => ToSignal(GetTree(), SceneTree.SignalName.ProcessFrame);

	/**
	 * Load a level behind the loading card (ui/loading.ts): the island grown, baked and meshed and
	 * its grass scattered on a worker thread, then the scene built a piece a frame, then everything
	 * that can appear in play drawn once under the card (Gfx/WarmUp.cs), so nothing compiles mid-game.
	 */
	async void Load(string name)
	{
		try
		{
			var t0 = Time.GetTicksMsec();
			var card = Ui.LoadingCard.Show(this, Title(name));
			await Frame();
			var text = LevelText(name);
			World = await System.Threading.Tasks.Task.Run(() =>
			{
				var w = LevelWorld.Generate(name, text);
				var tg = Time.GetTicksMsec();
				w.GrassPlan = Decor.PlanGrass(w);
				GD.Print($"[level] grass planned in {Time.GetTicksMsec() - tg} ms");
				return w;
			});
			var (tg, tb, tm) = World.Timings;
			GD.Print($"[level] {name}: generated {tg} ms, baked {tb} ms, meshed {tm} ms ({World.Chunks.Count} chunks); fingerprint {World.Gen.Compiled.Fingerprint}");
			card.Stage("Raising the sky…");
			await Frame();
			var tod = (float)(World.SpecNumber("decor", "tod") ?? WorldTheme.Meadow.Tod);
			// Daytime worlds sit in the golden hour at the latest (world/shell.ts).
			if (tod > 0.3f) tod = MathF.Min(tod, 0.5f);
			if (Args.TryGetValue("tod", out var ts)) tod = float.Parse(ts, System.Globalization.CultureInfo.InvariantCulture);
			Shell = WorldShell.Build(this, WorldTheme.Meadow, World.Size, tod);
			Terrain = TerrainView.Build(this, World);
			Water.Build(this, World);
			AddChild(Dirt = new Dirt());
			await Frame();
			Backdrop.Build(this, new Vector3(World.Size.X / 2, 12, World.Size.Z / 2), World.Size, 0.85f * Shell.Theme.Haze * 0.5625f, Shell.Day);
			Stage = Stage.Build(this, World.Level);
			card.Stage("Growing the meadow…");
			await Frame();
			// The level's landmarks (world/village.ts landmarksOf): its homes and its entrance, as nodes.
			Vector3 NodeAt(int n) => new(World.Level.Nodes[n].Pos.X / 1024f, World.Level.Nodes[n].Pos.Y / 1024f, World.Level.Nodes[n].Pos.Z / 1024f);
			var homes = new List<Vector3>();
			for (var n = 0; n < World.Level.Nodes.Length; n++) if (World.Level.Nodes[n].Exit) homes.Add(NodeAt(n));
			List<Vector3> entrances = [NodeAt(World.Level.EntranceNode)];
			Decor = Decor.Build(this, World, Shell.Theme, Shell.SunDir, homes, entrances);
			await Frame();
			if (!Args.ContainsKey("nohomestead")) Homestead.Build(this, World, World.Level, Decor.Placed, homes, entrances);
			card.Stage("Waking the Driftlings…");
			await Frame();

			Rig = new CameraRig { Name = "Rig" };
			AddChild(Rig);
			float Arg(string k, float d) => Args.TryGetValue(k, out var v) ? float.Parse(v, System.Globalization.CultureInfo.InvariantCulture) : d;
			Rig.Yaw = Arg("yaw", (float)(World.SpecNumber("view", "yaw") ?? 0.8));
			Rig.PitchBias = Arg("pitch", 0.12f + (float)(World.SpecNumber("view", "pitch") ?? 0));
			Rig.Zoom = Rig.ZoomGoal = Arg("zoom", (float)(World.SpecNumber("view", "zoom") ?? 0.28));
			// The level's own focus, else the island's middle (play3.ts `overview`).
			var isl = World.Scenery.Island;
			var focus = World.ViewFocus ?? new Vector2((float)isl.Cx, (float)isl.Cz);
			// (`--focus x,z`: look somewhere else, for captures.)
			if (Args.TryGetValue("focus", out var fs) && fs.Split(',') is [var fx, var fz])
				focus = new Vector2(float.Parse(fx, System.Globalization.CultureInfo.InvariantCulture), float.Parse(fz, System.Globalization.CultureInfo.InvariantCulture));
			var fy = World.HeightAt(focus.X, focus.Y);
			Rig.SetOverview(new Vector3(focus.X, float.IsNaN(fy) ? 14 : fy, focus.Y));
			Rig.Step(0);

			Driftlings = Actors.DriftlingView.Create(this, World.Level.Driftlings);
			Session = Play.PlaySession.Attach(this, World.Level, World.Spec.Name, World.Spec.Hint ?? "");
			Session.ProcessMode = ProcessModeEnum.Disabled;
			// Everything that can turn up in play, drawn once under the card.
			// (`--warm 0`: not for captures, which don't mind a first-frame stall.)
			if (Args.GetValueOrDefault("warm", "1") != "0") await Gfx.WarmUp.Run(this);
			// The opening view kept clear of the HUD at this window's size (`--frame 0` leaves the level's own).
			if (!Args.ContainsKey("zoom") && Args.GetValueOrDefault("frame", "1") != "0") FrameOpening();
			Session.ProcessMode = ProcessModeEnum.Inherit;
			GD.Print($"[level] ready in {Time.GetTicksMsec() - t0} ms");
			_live = true;
			card.Close();
			if (Args.ContainsKey("solve")) Session.PlaySolution(Levels.Plan.RunSolution(World.Gen.Compiled).Inputs);
			Hitches = Tools.HitchLog.Attach(this, name);
			if (Args.ContainsKey("shot") || Args.ContainsKey("bot")) AddChild(new Tools.Capture());
			else AddChild(_stats = new Ui.StatsOverlay { Hitches = Hitches });
		}
		catch (Exception e)
		{
			GD.PushError($"[level] {name} failed to load: {e}");
		}
	}

	/** "first-steps" → "First Steps", for the loading card (the file's own name comes with the file). */
	static string Title(string file)
	{
		var words = file.Split('-');
		for (var i = 0; i < words.Length; i++) if (words[i].Length > 0) words[i] = char.ToUpperInvariant(words[i][0]) + words[i][1..];
		return string.Join(' ', words);
	}

	/**
	 * A level file: from godot/data (scripts/port/sync-data.sh, what an export carries), else straight
	 * from packages/levels3/levels in a checkout.
	 */
	static string LevelText(string name)
	{
		var res = $"res://data/levels/{name}.level.json5";
		if (Godot.FileAccess.FileExists(res)) return Godot.FileAccess.GetFileAsString(res);
		var repo = System.IO.Path.Combine(ProjectSettings.GlobalizePath("res://"), "..", "packages", "levels3", "levels", $"{name}.level.json5");
		return System.IO.File.ReadAllText(repo);
	}

	/** Once the HUD has laid itself out: move the opening view clear of it. */
	void FrameOpening()
	{
		var sights = new List<Play.OpeningView.Sight>();
		if (Stage.Entrance is { } e)
		{
			var at = Stage.Entrance.Core - new Vector3(0, 2.35f, 0);
			sights.Add(new(at, true, true));
			sights.Add(new(at + new Vector3(0, 2.4f, 0), true));
		}
		foreach (var (_, h) in Stage.Homes)
		{
			sights.Add(new(h.Hub, false));
			sights.Add(new(h.Hub + new Vector3(0, 3, 0), false));
		}
		var pose = Play.OpeningView.Frame(new(Rig.Target, Rig.Yaw, Rig.PitchBias, Rig.Zoom), sights, Session.Hud.KeepOut(), GetViewport().GetVisibleRect().Size);
		Rig.SetOverview(pose.Focus);
		Rig.Zoom = Rig.ZoomGoal = pose.Zoom;
		Rig.Step(0);
	}

	void ToMenu() => GetTree().ChangeSceneToFile("res://scenes/menu.tscn");

	public static void ToggleFullscreen()
	{
		var full = DisplayServer.WindowGetMode() is DisplayServer.WindowMode.Fullscreen or DisplayServer.WindowMode.ExclusiveFullscreen;
		DisplayServer.WindowSetMode(full ? DisplayServer.WindowMode.Windowed : DisplayServer.WindowMode.Fullscreen);
	}

	/**
	 * F4: a step down in quality, round again after low (the web's presets in spirit): high is
	 * everything; medium drops SSAO, halves the grass and the shadow distance; low drops the post
	 * chain's blurs, shadows and most of the grass.
	 */
	void CycleQuality()
	{
		_quality = (_quality + 1) % 3;
		var env = Shell.Env.Environment;
		var grass = Decor.Grass?.Multimesh;
		env.SsaoEnabled = _quality == 0;
		Shell.Sun.ShadowEnabled = _quality < 2;
		Shell.Sun.DirectionalShadowMaxDistance = _quality == 0 ? 140 : 80;
		Shell.Post.Tilt = _quality < 2 ? 0.6f : 0;
		Shell.Post.Bloom = _quality < 2;
		if (grass != null) grass.VisibleInstanceCount = _quality == 0 ? -1 : (int)(grass.InstanceCount * (_quality == 1 ? 0.5f : 0.25f));
		GetViewport().ScreenSpaceAA = _quality < 2 ? Viewport.ScreenSpaceAAEnum.Smaa : Viewport.ScreenSpaceAAEnum.Fxaa;
		if (_stats != null) _stats.Quality = _quality switch { 0 => "high", 1 => "medium", _ => "low" };
	}

	public override void _UnhandledInput(InputEvent e)
	{
		if (!_live) return;
		if (e is not InputEventKey { Pressed: true, Echo: false } k) return;
		switch (k.Keycode)
		{
			case Key.F3 when _stats != null: _stats.Visible = !_stats.Visible; break;
			case Key.F4: CycleQuality(); break;
			case Key.F11: ToggleFullscreen(); break;
			case Key.Escape when !Args.ContainsKey("level"): GetTree().ChangeSceneToFile("res://scenes/menu.tscn"); break;
		}
	}

	float _life;
	static readonly StringName LifeClock = "life_clock";

	public override void _Process(double delta)
	{
		if (!_live) return;
		// One clock for the world's life (the grass's wind, the kits' sway).
		_life += MathF.Min((float)delta, 0.1f);
		RenderingServer.GlobalShaderParameterSet(LifeClock, _life);
		// Close up, bright things fill the frame and heavy bloom would veil everything: ease it off.
		var zc = Math.Clamp((Rig.Zoom - 0.6f) / 0.35f, 0, 1);
		Shell.Post.Close = zc * zc * (3 - 2 * zc);

	}
}
