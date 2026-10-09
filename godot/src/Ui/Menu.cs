using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The test build's front page, until the galaxy comes: every campaign level, world by world, each
 * with the stars the player has won on it, and a settings button. (The web build's title island
 * and galaxy come later.)
 */
public partial class Menu : Control
{
	/** The worlds in campaign order, each with its felt. */
	static readonly (string id, string felt)[] Worlds = [("meadow", "moss"), ("crystal", "lilac"), ("cloud", "sky"), ("mushroom", "pink"), ("cove", "coral")];

	public override void _Ready()
	{
		SetAnchorsPreset(LayoutPreset.FullRect);
		Audio.Sound.Me?.SetWorld("title");
		var grad = new TextureRect { Texture = new GradientTexture2D { Gradient = new Gradient { Colors = [new Color("#8a74c8"), new Color("#f2b48f"), new Color("#ffe2b0")], Offsets = [0, 0.65f, 1] }, FillFrom = new Vector2(0, 0), FillTo = new Vector2(0, 1) }, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = MouseFilterEnum.Ignore };
		grad.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(grad);
		var col = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		col.SetAnchorsPreset(LayoutPreset.FullRect);
		col.OffsetTop = 16;
		col.OffsetBottom = -12;
		col.AddThemeConstantOverride("separation", 10);
		AddChild(col);
		var top = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		top.AddThemeConstantOverride("separation", 24);
		var logo = new TextureRect { Texture = GD.Load<Texture2D>("res://ui/logo_driftlings.webp"), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(320, 110) };
		top.AddChild(logo);
		var gear = UiKit.Disc("cream", "gear", 72);
		gear.TooltipText = Words.T("settings.title");
		gear.Pressed += () => SettingsBoard.Open(this, Rebuild);
		top.AddChild(gear);
		var map = UiKit.Disc("lilac", "planet", 72);
		map.TooltipText = Words.T("menu.galaxy");
		map.Pressed += () => GetTree().ChangeSceneToFile("res://scenes/galaxy.tscn");
		top.AddChild(map);
		col.AddChild(top);

		var board = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(26, 20)));
		board.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
		board.SizeFlagsVertical = SizeFlags.ExpandFill;
		board.CustomMinimumSize = new Vector2(MathF.Min(1100, GetViewportRect().Size.X - 24), 0);
		col.AddChild(board);
		var scroll = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled };
		board.AddChild(scroll);
		var list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
		list.AddThemeConstantOverride("separation", 8);
		scroll.AddChild(list);
		var campaign = Driftlings.Levels.Campaign.CAMPAIGN3;
		var first = true;
		foreach (var (world, felt) in Worlds)
		{
			var head = UiKit.Panel(UiKit.Pill(felt, 40, 18, 2));
			head.SizeFlagsHorizontal = SizeFlags.ShrinkBegin;
			var hl = UiKit.Text(Words.T($"world.{world}.name"), 20, new Color("#fffaf0"), "title", 600);
			hl.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.55f));
			hl.AddThemeConstantOverride("outline_size", 4);
			head.AddChild(hl);
			list.AddChild(head);
			var flow = new HFlowContainer();
			flow.AddThemeConstantOverride("h_separation", 8);
			flow.AddThemeConstantOverride("v_separation", 8);
			list.AddChild(flow);
			var n = 0;
			foreach (var file in campaign)
			{
				if (WorldOf(file) != world) continue;
				n++;
				var stars = Progress.BestOf(file)?.Stars ?? 0;
				var name = Words.LevelName(file, Title(file));
				var b = UiKit.PillButton($"{n}. {name}  {new string('★', stars)}{new string('☆', 3 - stars)}", first ? "gold" : "cream", null, 46, first, 17);
				b.CustomMinimumSize = new Vector2(250, 46);
				b.Alignment = HorizontalAlignment.Left;
				b.FocusMode = FocusModeEnum.All;
				b.Pressed += () => Play(file);
				flow.AddChild(b);
				if (first) b.CallDeferred(Control.MethodName.GrabFocus);
				first = false;
			}
		}
		var keys = UiKit.Text("Space let out / pause · 1–9 skills · F speed · R restart · N N nuke · drag orbit · right-drag pan · wheel zoom\nH path hints · F3 stats · F4 quality · F11 fullscreen · M mute · Esc back here", 14, UiKit.InkStrong, "body", 800);
		keys.HorizontalAlignment = HorizontalAlignment.Center;
		col.AddChild(keys);
		var ver = UiKit.Text($"{ProjectSettings.GetSetting("application/config/version")} · Godot {Engine.GetVersionInfo()["string"]} · {RenderingServer.GetCurrentRenderingMethod()} · {RenderingServer.GetVideoAdapterName()}", 12, UiKit.Ink2, "body", 700);
		ver.HorizontalAlignment = HorizontalAlignment.Center;
		col.AddChild(ver);
	}

	/** The menu again (after the language changes, say). */
	void Rebuild()
	{
		foreach (var c in GetChildren()) c.QueueFree();
		CallDeferred(MethodName._Ready);
	}

	static readonly System.Text.RegularExpressions.Regex WorldLine = new("world:\\s*['\"](\\w+)['\"]");

	/** Which world a level is in (its file's `world`). */
	public static string WorldOf(string file)
	{
		var res = $"res://data/levels/{file}.level.json5";
		var text = Godot.FileAccess.FileExists(res) ? Godot.FileAccess.GetFileAsString(res) : System.IO.File.ReadAllText(System.IO.Path.Combine(ProjectSettings.GlobalizePath("res://"), "..", "packages", "levels3", "levels", $"{file}.level.json5"));
		var m = WorldLine.Match(text);
		return m.Success ? m.Groups[1].Value : "meadow";
	}

	static string Title(string file) => string.Join(' ', Array.ConvertAll(file.Split('-'), w => w.Length > 0 ? char.ToUpperInvariant(w[0]) + w[1..] : w));

	void Play(string file)
	{
		Main.Picked = file;
		// The level shows its own loading card while it grows.
		GetTree().ChangeSceneToFile("res://scenes/main.tscn");
	}

	int _frame;

	/** `--menu-shot <png>`: a picture of the menu, then quit (for the review). */
	public override void _Process(double delta)
	{
		if (!Main.Args.TryGetValue("menu-shot", out var path) || ++_frame < 20) return;
		GetViewport().GetTexture().GetImage().SavePng(path);
		GetTree().Quit();
	}

	public override void _UnhandledInput(InputEvent e)
	{
		if (e is InputEventKey { Pressed: true, Keycode: Key.F11 }) Main.ToggleFullscreen();
	}
}
