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
 *   --shot <png>        capture: save a frame and quit (--frames N, --at <seconds of play>,
 *                       --follow <i> keeps the camera on Driftling i)
 *   --hints <full|subtle|off>   the path hints; --preview <node> traces a junction's ways
 *   --clean             no HUD (stills for the website); with --title, no menu (--room x,y,w,h frames it)
 *   --clip <dir>        footage: once ready (--at, --frames), every frame to <dir>/f0000.png for
 *                       --clip-frames N (run Godot with --fixed-fps 30); --orbit <rad/s> turns the
 *                       camera meanwhile; --sway <k> speeds the title's sway
 *   --rewind-at <seconds>       rewind once, then (with --solve: the solution stops there)
 *   --galaxy            start at the galaxy (--world <id> flies to a world)
 *   --hub               start at the community hub; --ugc <code> plays a community island (Hub/HubPage.cs)
 *   --import-save <file>   bring a browser save in at the start (Ui/BrowserSave.cs)
 *   --watch <level key>    watch the top run on that board (Play/Watch.cs)
 *   captures: --mouse x,y holds the pointer there; --key <name>[@frame] presses a key; --tip <i>
 *                       points at link marker i; --code-open opens the account's code field;
 *                       --files-list shows the iPad's file list in place of the system's dialog
 */
public partial class Main : Node3D
{
	public static Dictionary<string, string> Args { get; } = ParseArgs();
	/** The level the menu picked (the command line's `--level` wins). */
	public static string? Picked;
	Ui.StatsOverlay? _stats;
	public Tools.HitchLog Hitches { get; private set; } = null!;
	public Gfx.QualityLadder Quality { get; private set; } = null!;
	public LevelWorld World { get; private set; } = null!;
	public WorldShell Shell { get; private set; } = null!;
	public TerrainView Terrain { get; private set; } = null!;
	public CameraRig Rig { get; private set; } = null!;
	public Stage Stage { get; private set; } = null!;
	public Decor Decor { get; private set; } = null!;
	public Actors.DriftlingView Driftlings { get; private set; } = null!;
	/** Puffs and clumps thrown up by what happens in play. */
	public Dirt Dirt { get; private set; } = null!;
	/** Fireflies, motes, butterflies and buds. */
	public Air Air { get; private set; } = null!;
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

	/** The title island under the main menu: it plays itself (Play/TitleView.cs frames it). */
	public static bool Title { get; private set; }

	/** The level is built and warmed: play runs, the keys work. */
	bool _live;

	public override void _Ready()
	{
		Title = false;
		// The release's tools: bake every island ahead, or check the bakes shipped are all current.
		if (Args.ContainsKey("bake-islands") || Args.ContainsKey("check-islands"))
		{
			BakeIslands(Args.ContainsKey("bake-islands"));
			return;
		}
		if (Args.ContainsKey("galaxy"))
		{
			CallDeferred(MethodName.ToGalaxy);
			return;
		}
		if (Hub.HubPage.Starts(this)) return;
		// `--create`: start in the island editor (Create/Editor.cs), unless an island is out for a test.
		if (Args.ContainsKey("create") && !Create.TestRun.Testing)
		{
			CallDeferred(MethodName.ToCreate);
			return;
		}
		// A plain launch opens on the main menu over the title island; scripts and captures name their level.
		if ((Picked == null && !Args.ContainsKey("level") && !Args.ContainsKey("shot") && !Args.ContainsKey("bot") && !Create.TestRun.Testing) || Args.ContainsKey("title"))
		{
			Title = true;
			Load("title-island");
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
			// (The menu's Continue goes back to the last campaign level played; scripted runs leave it.)
			if (!Ui.Settings.Scripted && !global::Driftlings.Play.Watch.Coming && Levels.Campaign.CAMPAIGN3.Contains(name)) Ui.Progress.MarkPlayed(name);
			var card = Ui.LoadingCard.Show(this, Title ? Ui.Words.T("page.menu") : Create.TestRun.NameFor(name) ?? Ui.Words.LevelName(name, TitleOf(name)));
			await Frame();
			var text = LevelText(name);
			var baked = BakedIslands.Find(name, text);
			World = await System.Threading.Tasks.Task.Run(() =>
			{
				var w = LevelWorld.Generate(name, text, baked);
				var tg = Time.GetTicksMsec();
				w.GrassPlan = Decor.PlanGrass(w);
				GD.Print($"[level] grass planned in {Time.GetTicksMsec() - tg} ms");
				return w;
			});
			if (World.FreshBake is { } fresh) BakedIslands.Save(name, text, fresh);
			var (tg, tb, tm) = World.Timings;
			GD.Print($"[level] {name}: generated {tg} ms, {(baked != null ? "came baked" : "baked")} {tb} ms, meshed {tm} ms ({World.Chunks.Count} chunks); fingerprint {World.Gen.Compiled.Fingerprint}");
			card.Stage(Ui.Words.T("load.growing"));
			await Frame();
			var theme = WorldTheme.Of(World.Spec.World);
			var weather = World.Spec.Raw["weather"] as Js.JsObject;
			var tod = (float)(World.SpecNumber("decor", "tod") ?? theme.Tod);
			// Daytime worlds sit in the golden hour at the latest (world/shell.ts); night stays night,
			// and a level's own time of day is kept as it is.
			if (!theme.Night && tod > 0.3f) tod = MathF.Min(tod, 0.5f);
			if (weather?["tod"]?.AsNumber is { } wt) tod = (float)wt;
			if (Args.TryGetValue("tod", out var ts)) tod = float.Parse(ts, System.Globalization.CultureInfo.InvariantCulture);
			Shell = WorldShell.Build(this, theme, World.Size, tod, weather);
			KitLife.SetLook(theme);
			Audio.Sound.Me?.SetWorld(theme.Id);
			Terrain = TerrainView.Build(this, World);
			Water.Build(this, World);
			AddChild(Dirt = new Dirt());
			await Frame();
			var backdrop = Backdrop.Build(this, theme.Id, new Vector3(World.Size.X / 2, 12, World.Size.Z / 2), World.Size, Shell.Haze, Shell.Day);
			// The mist between the island and the far isles (the cave: its own violet haze round the island).
			var reach = MathF.Sqrt(World.Size.X * World.Size.X + World.Size.Z * World.Size.Z) / 2;
			var mist = await FarMist.Build(this, theme.Id, backdrop.Isles, new Vector3(World.Size.X / 2, 2, World.Size.Z / 2), reach);
			Stage = Stage.Build(this, World.Level);
			card.Stage(Ui.Words.T("load.planting"));
			await Frame();
			// The level's landmarks (world/village.ts landmarksOf): its homes and its entrance, as nodes.
			Vector3 NodeAt(int n) => new(World.Level.Nodes[n].Pos.X / 1024f, World.Level.Nodes[n].Pos.Y / 1024f, World.Level.Nodes[n].Pos.Z / 1024f);
			var homes = new List<Vector3>();
			for (var n = 0; n < World.Level.Nodes.Length; n++) if (World.Level.Nodes[n].Exit) homes.Add(NodeAt(n));
			List<Vector3> entrances = [NodeAt(World.Level.EntranceNode)];
			Decor = Decor.Build(this, World, Shell.Theme, Shell.SunDir, homes, entrances);
			await Frame();
			var homestead = !Args.ContainsKey("nohomestead") && theme.Id != "mushroom";
			Node3D? steads = homestead ? Homestead.Build(this, World, World.Level, Decor.Placed, homes, entrances) : null;
			// Roots and the world's own life under the island; ivy over the rim where no homestead hangs its own.
			Hanging.Build(this, World, theme, !homestead);
			Decor.SetDay(Shell.Day);
			Air = Air.Build(this, World, Shell, Decor);
			card.Stage(Ui.Words.T("load.waking"));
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
			Cutaway.Attach(this, Rig, Terrain);
			// (The island and its root kept clear of the mist: its middle and reach, from the root's tip up.)
			var floor = World.RootBottom + 1;
			mist.SetIsland(new Vector3(World.Size.X / 2, (12 + floor) / 2, World.Size.Z / 2), MathF.Max(reach * 0.72f, (12 - floor) / 2 + 8));
			mist.Watch(Rig.Camera, () => Shell.SunDir);

			// The island's creatures and drifting things, and swifts circling high over open-sky worlds.
			if (!Args.ContainsKey("nocritters")) global::Driftlings.World.Critters.Critters.Build(this, World, theme, Decor.Features, Decor.FlowerSpots, homes, steads, Rig.Camera);
			global::Driftlings.World.Critters.Swifts.Build(this, new Vector3(World.Size.X / 2, 12, World.Size.Z / 2), theme.Swifts);
			// Dressed for their world; the first four outfit lamps spill light (none on the low tier).
			Driftlings = Actors.DriftlingView.Create(this, World.Level.Driftlings, World.Spec.World, Gfx.Quality.Starting() == Gfx.Tier.Low ? 0 : 4, World.Level.Skills.Has(Sim.Skill.Prism));
			Session = Play.PlaySession.Attach(this, World.Level, Ui.Words.LevelName(World.Name, World.Spec.Name), Ui.Words.LevelHint(World.Name, World.Spec.Hint ?? ""));
			Session.ProcessMode = ProcessModeEnum.Disabled;
			// The intro card's live demos, built and drawn once under the card (Teach/Teacher.cs).
			await Teaching.Teacher.PrepareFor(this, name);
			// Everything that can turn up in play, drawn once under the card.
			// (`--warm 0`: not for captures, which don't mind a first-frame stall.)
			if (Args.GetValueOrDefault("warm", "1") != "0") await Gfx.WarmUp.Run(this);
			// The opening view kept clear of the HUD at this window's size (`--frame 0` leaves the level's own).
			if (Title) StartTitle();
			else if (!Args.ContainsKey("zoom") && Args.GetValueOrDefault("frame", "1") != "0") FrameOpening();
			Session.ProcessMode = ProcessModeEnum.Inherit;
			GD.Print($"[level] ready in {Time.GetTicksMsec() - t0} ms");
			_live = true;
			card.Close();
			if (Args.ContainsKey("solve")) Session.PlaySolution(Levels.Plan.RunSolution(World.Gen.Compiled).Inputs);
			// (Someone's ranked run, picked on a board to watch: Play/Watch.cs.)
			else global::Driftlings.Play.Watch.Begin(this);
			Hitches = Tools.HitchLog.Attach(this, name);
			Hitches.LoadMs = (long)(Time.GetTicksMsec() - t0);
			// The graphics tier: this machine's own (`--quality <tier>` for captures, which never step down).
			var scripted = (Args.ContainsKey("shot") || Args.ContainsKey("bot") || Args.ContainsKey("quality")) && !Args.ContainsKey("auto-quality");
			if (Args.TryGetValue("quality", out var qs)) Ui.Settings.ApplyPreset(Ui.Settings.Current.Graphics, qs.ToLowerInvariant());
			Quality = Gfx.QualityLadder.Attach(this, !scripted && !Ui.Settings.Current.Graphics.Chosen);
			// (`--card pause|intro`: a card over the level, for captures.)
			if (Args.TryGetValue("card", out var cardName) && !Title) ShowCard(cardName);
			// The first lesson's islet: its coach, not an intro card (Teach/Coach.cs).
			else if (name == Teaching.Prologue.File) Teaching.Coach.Attach(this);
			// A level opens on its intro card (scripted runs, a test out of Create and the title island go straight in).
			else if (!Title && !Ui.Settings.Scripted && !global::Driftlings.Play.Watch.Solving && !Create.TestRun.Testing) Session.ShowIntro(IntroOf());
			// (No intro card, and "Start levels: now": no waiting at the portal.)
			else if (!Title && !Ui.Settings.Scripted && Ui.Settings.Current.Gameplay.StartLevels == "now") Session.LetOut();
			if (Args.ContainsKey("shot") || Args.ContainsKey("bot") || Args.ContainsKey("clip")) AddChild(new Tools.Capture());
			// (Frame rate and costs as Settings › Graphics › Performance stats says; F3 steps through.)
			else AddChild(_stats = new Ui.StatsOverlay { Hitches = Hitches, Ladder = Quality });
		}
		catch (Exception e)
		{
			GD.PushError($"[level] {name} failed to load: {e}");
		}
	}

	/**
	 * `--bake-islands`: every level file's island baked into res://data/baked (for the release);
	 * `--check-islands`: every one there and current (the release checks its build with it).
	 */
	void BakeIslands(bool bake)
	{
		var dir = DirAccess.Open("res://data/levels");
		var missing = 0;
		var count = 0;
		foreach (var file in dir?.GetFiles() ?? [])
		{
			if (!file.EndsWith(".level.json5")) continue;
			var name = file[..^".level.json5".Length];
			var text = Godot.FileAccess.GetFileAsString($"res://data/levels/{file}");
			count++;
			if (bake)
			{
				var w = LevelWorld.Generate(name, text);
				BakedIslands.Save(name, text, w.FreshBake!, true);
			}
			else if (BakedIslands.Find(name, text) == null)
			{
				missing++;
				GD.PrintErr($"[islands] {name}: no current bake");
			}
		}
		missing += Teaching.DemoIslands.Bake(bake, ref count);
		GD.Print(bake ? $"[islands] baked {count}" : $"[islands] {count - missing} of {count} current");
		GetTree().Quit(missing > 0 ? 1 : 0);
	}

	/** "first-steps" → "First Steps", for the loading card (the file's own name comes with the file). */
	static string TitleOf(string file)
	{
		if (Hub.Island.TitleOf(file) is { } island) return island;
		var words = file.Split('-');
		for (var i = 0; i < words.Length; i++) if (words[i].Length > 0) words[i] = char.ToUpperInvariant(words[i][0]) + words[i][1..];
		return string.Join(' ', words);
	}

	/**
	 * A level file: from godot/data (scripts/port/sync-data.sh, what an export carries), else straight
	 * from packages/levels3/levels in a checkout.
	 */
	public static string LevelText(string name)
	{
		if (Hub.Island.TextOf(name) is { } island) return island;
		// An island out of Create for a test plays from its spec in memory.
		if (Create.TestRun.TextFor(name) is { } testing) return testing;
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

	/** A card over the level (for now, as captures ask for it). */
	void ShowCard(string which)
	{
		var spec = World.Spec;
		var world = Ui.Words.T($"world.{Shell.Theme.Id}.name");
		if (which.StartsWith("settings"))
		{
			// (`--card settings:audio`: open at a tab.)
			Ui.SettingsBoard.Open(this, null, which.Contains(':') ? which.Split(':')[1] : null);
			return;
		}
		if (which == "how")
		{
			Session.ShowHow(Args.GetValueOrDefault("lesson"));
			return;
		}
		if (which == "pause")
		{
			Ui.Cards.Pause(this, () => { }, () => { }, () => { }, () => { }, () => { });
			return;
		}
		var inWorld = new List<string>();
		foreach (var n in Levels.Campaign.CAMPAIGN3) if (n == World.Name || WorldOfLevel(n) == spec.World) inWorld.Add(n);
		var par = (int)MathF.Round(World.Level.ParTime / 60f);
		var fresh = Ui.Lesson.OfLevel(spec);
		var story = Ui.Words.Has($"world.{spec.World}.story") ? Ui.Words.T($"world.{spec.World}.story") : null;
		Ui.Cards.Intro(this, world, Math.Max(1, inWorld.IndexOf(World.Name) + 1), Ui.Words.LevelName(World.Name, spec.Name), World.Level.Driftlings, World.Level.SaveQuota,
			Ui.Words.T("intro.par", ("par", Ui.Words.Clock(par))), Ui.Words.LevelHint(World.Name, spec.Hint ?? ""), story, fresh, () => { }, () => { }, (c, rows) => Teaching.IntroDemos.Mount(c, rows, fresh, Teaching.Teacher.Of(this)), Ui.Cards.CalmLine(World.Name));
	}

	/**
	 * The level's intro card (play/cards.ts showIntro): its world and number in it, the world's
	 * story the first time, the goal and par, the hint, and what's new to the player.
	 */
	Ui.Cards.IntroWords IntroOf()
	{
		var spec = World.Spec;
		var inWorld = new List<string>();
		foreach (var n in Levels.Campaign.CAMPAIGN3) if (n == World.Name || WorldOfLevel(n) == spec.World) inWorld.Add(n);
		var par = (int)MathF.Round(World.Level.ParTime / 60f);
		var fresh = Ui.Lesson.OfLevel(spec).FindAll(l => !Ui.Progress.HasSeen(l.Id));
		var keys = fresh.ConvertAll(l => l.Id);
		var story = !Ui.Progress.HasSeen($"world:{spec.World}") && Ui.Words.Has($"world.{spec.World}.story") ? Ui.Words.T($"world.{spec.World}.story") : null;
		keys.Add($"world:{spec.World}");
		return new(Ui.Words.T($"world.{Shell.Theme.Id}.name"), Math.Max(1, inWorld.IndexOf(World.Name) + 1), Ui.Words.LevelName(World.Name, spec.Name), World.Level.Driftlings, World.Level.SaveQuota,
			Ui.Words.T("intro.par", ("par", Ui.Words.Clock(par))), Ui.Words.LevelHint(World.Name, spec.Hint ?? ""), story, fresh, keys, Ui.Cards.CalmLine(World.Name));
	}

	/** Which world a level file is in (read from its text). */
	static string WorldOfLevel(string name)
	{
		var m = System.Text.RegularExpressions.Regex.Match(LevelText(name), "world:\\s*['\"](\\w+)['\"]");
		return m.Success ? m.Groups[1].Value : "meadow";
	}

	/** Play another level: the scene starts again on it. */
	public void Go(string level)
	{
		Picked = level;
		Args.Remove("level");
		GetTree().ReloadCurrentScene();
	}

	void ToMenu() => GetTree().ChangeSceneToFile("res://scenes/menu.tscn");

	/**
	 * The main menu over the title island (menu.ts): Driftlings stroll from the portal over the
	 * brook to the lantern-tree home, friends sit round a crackling campfire, the camera sways,
	 * and the menu's logo and signpost stand over it, the island framed in the room they leave.
	 */
	void StartTitle()
	{
		Session.StartDemo();
		// The campfire glade: by the portal, in the path's curve (the level's clearing).
		var fireAt = new Vector3(29.3f, World.GroundAt(29.3f, 21.5f), 21.5f);
		AddChild(new Campfire(fireAt) { Scale = Vector3.One * 1.5f });
		// Friends round the fire, the camera's side left open so the flames show.
		AddChild(new Actors.CampfireFriends(Driftlings, fireAt, World.GroundAt, 4, 1.7f, -0.6f));
		var subjects = new List<Node3D>();
		foreach (var (_, h) in Stage.Homes) subjects.Add(h);
		if (Stage.Entrance is { } portal) subjects.Add(portal);
		var view = new Play.TitleView(Rig, subjects, [new Aabb(fireAt + new Vector3(-2.1f, -0.1f, -2.1f), new Vector3(4.2f, 1.2f, 4.2f))], Shell.Post);
		AddChild(view);
		// (`--clean`, for the website's footage: no menu, the island framed in `--room x,y,w,h`, shares
		// of the screen; unset, its lower middle.)
		if (Play.PlaySession.Clean)
		{
			var r = Args.TryGetValue("room", out var rs) ? Array.ConvertAll(rs.Split(','), v => float.Parse(v, System.Globalization.CultureInfo.InvariantCulture)) : [0.12f, 0.3f, 0.76f, 0.64f];
			void FitRoom()
			{
				var size = GetViewport().GetVisibleRect().Size;
				view.Fit(new Rect2(r[0] * size.X, r[1] * size.Y, r[2] * size.X, r[3] * size.Y));
			}
			Callable.From(FitRoom).CallDeferred();
			return;
		}
		var menu = new Ui.Menu { Overlay = true };
		menu.Fitted += (logo, way, stacked) =>
		{
			// The room the menu leaves the island: under the logo, or (if roomier) between the logo and
			// the signpost; stacked, everywhere under the logo.
			var size = GetViewport().GetVisibleRect().Size;
			const float m = 16;
			var under = new Rect2(m, logo.End.Y + m, (stacked ? size.X - m : way.Position.X - m) - m, size.Y - m - (logo.End.Y + m));
			if (stacked) view.Fit(under);
			else view.Fit(under, new Rect2(logo.End.X + m, m, way.Position.X - m - (logo.End.X + m), size.Y - 2 * m));
		};
		var layer = new CanvasLayer { Name = "Menu", Layer = 3 };
		layer.AddChild(menu);
		AddChild(layer);
	}

	void ToGalaxy() => GetTree().ChangeSceneToFile("res://scenes/galaxy.tscn");

	void ToCreate() => GetTree().ChangeSceneToFile("res://scenes/create.tscn");

	public static void ToggleFullscreen()
	{
		var full = DisplayServer.WindowGetMode() is DisplayServer.WindowMode.Fullscreen or DisplayServer.WindowMode.ExclusiveFullscreen;
		DisplayServer.WindowSetMode(full ? DisplayServer.WindowMode.Windowed : DisplayServer.WindowMode.Fullscreen);
	}

	public override void _UnhandledInput(InputEvent e)
	{
		if (!_live) return;
		if (e is not InputEventKey { Pressed: true, Echo: false } k) return;
		switch (k.Keycode)
		{
			case Key.F3: Ui.StatsOverlay.Step(); break;
			case Key.F4: Quality.Cycle(); break;
			case Key.F11: ToggleFullscreen(); break;
		}
		// The menu key (Escape): the pause menu (the cards and the settings board take their own Escape first).
		if (Ui.Settings.ActionOf(k.Keycode) == "menu") Session.ShowPause();
	}

	float _life;
	int _pointTick;
	static readonly StringName LifeClock = "life_clock", CavernClock = "cavern_clock";

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Main");
		if (!_live) return;
		// One clock for the world's life (the grass's wind, the kits' sway).
		// (Everything that sways, drifts or glows in waves stands still while the player wants no motion.)
		if (!Ui.Settings.Current.Access.ReduceMotion) _life += MathF.Min((float)delta, 0.1f);
		RenderingServer.GlobalShaderParameterSet(LifeClock, _life);
		RenderingServer.GlobalShaderParameterSet(CavernClock, _life);
		// Close up, bright things fill the frame and heavy bloom would veil everything: ease it off.
		var zc = Math.Clamp((Rig.Zoom - 0.6f) / 0.35f, 0, 1);
		Shell.Post.Close = zc * zc * (3 - 2 * zc);
		// The fireflies drift toward what the pointer is on (looked up every third frame).
		if (++_pointTick % 3 == 0)
		{
			var m = GetViewport().GetMousePosition();
			Air.Pointer = World.RayGround(Rig.Camera.ProjectRayOrigin(m), Rig.Camera.ProjectRayNormal(m));
		}

	}
}
