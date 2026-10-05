using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The test build's front page: the Meadow's levels to pick from, each with how far the port has
 * got with it, and the keys. (The web build's menu and galaxy aren't part of the slice.)
 */
public partial class Menu : Control
{
	/** The Meadow's levels in campaign order, and how much of each the port draws. */
	static readonly (string file, string name, string note)[] Levels =
	[
		("first-steps", "First Steps", "The slice: everything it needs is ported."),
		("mind-the-gap", "Mind the Gap", "Builders: planks are laid; no building animation yet."),
		("up-and-over", "Up and Over", "Floaters and climbers: no umbrella or climbing animation yet."),
		("brookside-stroll", "Brookside Stroll", "The brook's water isn't drawn yet."),
		("three-hollows", "Three Hollows", "Guides, basher, builder, floaters: bashing carves the island."),
		("crumbling-crossing", "Crumbling Crossing", "Crumbling bridges aren't drawn yet."),
		("garden-gate", "Garden Gate", "The gate and its switch aren't drawn yet."),
		("wisp-lights", "Wisp Lights", "Wisps' light columns aren't drawn yet."),
		("knock-and-dig", "Knock and Dig", "Bomber and digger: blasts and digs carve; no explosion effect yet."),
		("lantern-terraces", "Lantern Terraces", "Many skills: expect missing visuals."),
	];

	public override void _Ready()
	{
		SetAnchorsPreset(LayoutPreset.FullRect);
		var bg = new ColorRect { Color = new Color("#b99ad8"), MouseFilter = MouseFilterEnum.Ignore };
		bg.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(bg);
		var grad = new TextureRect { Texture = new GradientTexture2D { Gradient = new Gradient { Colors = [new Color("#8a74c8"), new Color("#f2b48f"), new Color("#ffe2b0")], Offsets = [0, 0.65f, 1] }, FillFrom = new Vector2(0, 0), FillTo = new Vector2(0, 1) }, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = MouseFilterEnum.Ignore };
		grad.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(grad);

		var col = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		col.SetAnchorsPreset(LayoutPreset.FullRect);
		col.AddThemeConstantOverride("separation", 14);
		AddChild(col);
		var logo = new TextureRect { Texture = GD.Load<Texture2D>("res://ui/logo_driftlings.webp"), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(0, 150) };
		col.AddChild(logo);
		var sub = UiKit.Text("Godot test build · the Meadow", 22, UiKit.Cream, "title", 600);
		sub.HorizontalAlignment = HorizontalAlignment.Center;
		sub.AddThemeColorOverride("font_outline_color", UiKit.InkStrong);
		sub.AddThemeConstantOverride("outline_size", 8);
		col.AddChild(sub);

		var board = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(34, 24)));
		board.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
		board.CustomMinimumSize = new Vector2(720, 0);
		col.AddChild(board);
		var list = new VBoxContainer();
		list.AddThemeConstantOverride("separation", 6);
		board.AddChild(list);
		for (var i = 0; i < Levels.Length; i++)
		{
			var (file, name, note) = Levels[i];
			var row = new HBoxContainer();
			row.AddThemeConstantOverride("separation", 14);
			var b = new Button { Text = $"{i + 1}. {name}", FocusMode = FocusModeEnum.All, CustomMinimumSize = new Vector2(260, 44), MouseDefaultCursorShape = CursorShape.PointingHand, Alignment = HorizontalAlignment.Left };
			var box = UiKit.Pill(i == 0 ? "moss" : "cream", 44, 20, 4);
			var hot = UiKit.Pill(i == 0 ? "sage" : "butter", 44, 20, 4);
			b.AddThemeStyleboxOverride("normal", box);
			b.AddThemeStyleboxOverride("hover", hot);
			b.AddThemeStyleboxOverride("focus", hot);
			b.AddThemeStyleboxOverride("pressed", hot);
			b.AddThemeFontOverride("font", UiKit.Font("title", 600));
			b.AddThemeFontSizeOverride("font_size", 19);
			var fc = i == 0 ? UiKit.Cream : UiKit.InkStrong;
			foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color", "font_focus_color" }) b.AddThemeColorOverride(k, fc);
			b.Pressed += () => Play(file);
			row.AddChild(b);
			var n = UiKit.Text(note, 14, i == 0 ? UiKit.Ok : UiKit.Ink2, "body", 700);
			n.SizeFlagsHorizontal = SizeFlags.ExpandFill;
			n.VerticalAlignment = VerticalAlignment.Center;
			n.AutowrapMode = TextServer.AutowrapMode.WordSmart;
			row.AddChild(n);
			list.AddChild(row);
			if (i == 0) b.CallDeferred(Control.MethodName.GrabFocus);
		}
		var keys = UiKit.Text("Space let out / pause · 1–9 skills · F speed · R restart · N N nuke · drag orbit · right-drag pan · wheel zoom\nF3 stats · F4 quality · F11 fullscreen · Esc back here", 14, UiKit.InkStrong, "body", 800);
		keys.HorizontalAlignment = HorizontalAlignment.Center;
		col.AddChild(keys);
		var ver = UiKit.Text($"{ProjectSettings.GetSetting("application/config/version")} · Godot {Engine.GetVersionInfo()["string"]} · {RenderingServer.GetCurrentRenderingMethod()} · {RenderingServer.GetVideoAdapterName()}", 12, UiKit.Ink2, "body", 700);
		ver.HorizontalAlignment = HorizontalAlignment.Center;
		col.AddChild(ver);
	}

	void Play(string file)
	{
		Main.Picked = file;
		// A frame for the loading line to show, then the level (generating takes a second or two).
		var cover = new ColorRect { Color = new Color(0.27f, 0.12f, 0.35f, 0.55f) };
		cover.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(cover);
		var l = UiKit.Text("Planting the island…", 30, UiKit.Cream, "title", 600);
		l.SetAnchorsPreset(LayoutPreset.Center);
		l.GrowHorizontal = GrowDirection.Both;
		cover.AddChild(l);
		GetTree().CreateTimer(0.1).Timeout += () => GetTree().ChangeSceneToFile("res://scenes/main.tscn");
	}

	int _frame;

	public override void _ExitTree() => UiKit.Release();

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
