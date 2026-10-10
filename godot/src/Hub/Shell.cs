using System;
using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * The community screen's shell (hub/shell.ts, hub.css): the galaxy's sunset sky, a log beam
 * across the top with the Menu plank, the title sign and the account chip hanging from it on
 * ropes, lanterns at the beam's ends, and below, felt folder tabs on a felt board in a frame of
 * lashed logs, flowers at its feet. Laid out in points: wide (1440 × 900), a tablet either way
 * round (1180 × 820, 820 × 1180), and anything between.
 */
public partial class Shell : Control
{
	/** The tabs' row, the board's own area (what's shown on it goes in here), and the hung pieces. */
	public HBoxContainer Tabs { get; private set; } = null!;
	public MarginContainer Board { get; private set; } = null!;
	public Control Header { get; private set; } = null!;
	public Button Back { get; private set; } = null!;
	public AccountChip Chip { get; private set; } = null!;

	Control _beam = null!, _frame = null!, _box = null!;
	PanelContainer _sign = null!;
	readonly List<Control> _lanterns = [];
	Sprite2D _flowerL = null!, _flowerR = null!;

	/** Wide enough for the full beam (lanterns, roomy tabs). */
	public bool Wide => GetViewportRect().Size.X > 1000;

	public static Shell Build(Control parent, string title, string back)
	{
		var s = new Shell { MouseFilter = MouseFilterEnum.Ignore, Name = "Shell" };
		s.SetAnchorsPreset(LayoutPreset.FullRect);
		parent.AddChild(s);
		s.Make(title, back);
		return s;
	}

	void Make(string title, string back)
	{
		// The sky: the galaxy's sunset over its clouds, a violet wash over it.
		var sky = new TextureRect { Texture = GD.Load<Texture2D>("res://ui/hub_sky.webp"), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered, MouseFilter = MouseFilterEnum.Ignore };
		sky.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(sky);
		var wash = new TextureRect
		{
			Texture = new GradientTexture2D
			{
				Gradient = new Gradient { Colors = [new Color(88 / 255f, 52 / 255f, 150 / 255f, 0.32f), new Color(1, 168 / 255f, 140 / 255f, 0.12f), new Color(120 / 255f, 70 / 255f, 150 / 255f, 0.3f)], Offsets = [0, 0.55f, 1] },
				FillFrom = Vector2.Zero, FillTo = new Vector2(0, 1), Width = 4, Height = 64,
			},
			ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = MouseFilterEnum.Ignore,
		};
		wash.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(wash);

		// The frame: tabs tucked under the top log, the felt board inside the logs.
		_frame = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Name = "Frame" };
		((VBoxContainer)_frame).AddThemeConstantOverride("separation", -30);
		AddChild(_frame);
		Tabs = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, ZIndex = 1, CustomMinimumSize = new Vector2(0, 64), MouseFilter = MouseFilterEnum.Ignore };
		Tabs.AddThemeConstantOverride("separation", 6);
		_frame.AddChild(Tabs);
		_box = new Control { SizeFlagsVertical = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
		_frame.AddChild(_box);
		var paper = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(0, 0)));
		paper.MouseFilter = MouseFilterEnum.Ignore;
		paper.SetAnchorsPreset(LayoutPreset.FullRect);
		(paper.OffsetLeft, paper.OffsetTop, paper.OffsetRight, paper.OffsetBottom) = (10, 14, -10, -12);
		_box.AddChild(paper);
		Board = new MarginContainer { MouseFilter = MouseFilterEnum.Ignore, Name = "Board" };
		Board.SetAnchorsPreset(LayoutPreset.FullRect);
		// (Inside the logs, which cover the paper's rim.)
		foreach (var (k, v) in new[] { ("margin_left", 50), ("margin_right", 50), ("margin_top", 62), ("margin_bottom", 44) }) Board.AddThemeConstantOverride(k, v);
		_box.AddChild(Board);
		var logs = new Panel { MouseFilter = MouseFilterEnum.Ignore, ZIndex = 2 };
		logs.AddThemeStyleboxOverride("panel", Logs());
		logs.SetAnchorsPreset(LayoutPreset.FullRect);
		_box.AddChild(logs);
		_flowerL = Flower(true);
		_flowerR = Flower(false);

		// The beam and what hangs from it.
		Header = new Control { MouseFilter = MouseFilterEnum.Ignore, Name = "Header" };
		Header.SetAnchorsPreset(LayoutPreset.FullRect);
		AddChild(Header);
		_beam = new NinePatchRect { Texture = UiKit.Sprite("beam", 40f / 190f), PatchMarginLeft = 21, PatchMarginRight = 21, MouseFilter = MouseFilterEnum.Ignore };
		_beam.SetAnchorsPreset(LayoutPreset.TopWide);
		(_beam.OffsetLeft, _beam.OffsetRight, _beam.OffsetTop, _beam.OffsetBottom) = (-40, 40, 4, 44);
		Header.AddChild(_beam);
		Back = Plank(back);
		Header.AddChild(Back);
		_sign = UiKit.Panel(UiKit.Sign(26, 6));
		_sign.MouseFilter = MouseFilterEnum.Ignore;
		var t = UiKit.Text(title, 34, UiKit.InkStrong, "title", 600);
		t.HorizontalAlignment = HorizontalAlignment.Center;
		t.AddThemeColorOverride("font_shadow_color", new Color(1, 0.94f, 0.82f, 0.75f));
		t.AddThemeConstantOverride("shadow_offset_y", 1);
		_sign.AddChild(t);
		_sign.RotationDegrees = -0.6f;
		Header.AddChild(_sign);
		Chip = new AccountChip();
		Header.AddChild(Chip);
		Hang.On(Back, _beam, "22%,78%", "8", 22, 0.4f);
		Hang.On(_sign, _beam, "16%,84%", "12", 12, 0.25f);
		Hang.On(Chip, _beam, "22%,78%", "14", 22, 0.4f);
		_lanterns.Add(Hang.Lantern(Header, _beam, 46 + 40, 14, 40));
		_lanterns.Add(Hang.Lantern(Header, _beam, -46 - 40, 32, 36));
		Fit();
		GetViewport().SizeChanged += Fit;
		Back.Resized += Fit;
		Chip.Resized += Fit;
		_sign.Resized += Fit;
	}

	public override void _ExitTree() => GetViewport().SizeChanged -= Fit;

	/** The frame of lashed logs (sp-frame): drawn over the board's edge, its middle open. */
	static StyleBoxTexture Logs()
	{
		var k = 48f / 175f;
		var m = MathF.Round(175 * k);
		return new StyleBoxTexture
		{
			Texture = UiKit.Sprite("frame", k), DrawCenter = false,
			TextureMarginTop = m, TextureMarginBottom = m, TextureMarginLeft = m, TextureMarginRight = m,
		};
	}

	/** The Menu plank (sp-pbtn): a little wooden board with an arrow. */
	static Button Plank(string text)
	{
		var b = new Button
		{
			Text = text, FocusMode = FocusModeEnum.None, MouseDefaultCursorShape = CursorShape.PointingHand,
			Icon = UiKit.Sprite("icon_back", 26f / 256f), CustomMinimumSize = new Vector2(0, 52),
		};
		var box = UiKit.Nine("plank", new(56, 60), new(18, 22), new(18, 6));
		foreach (var k in new[] { "normal", "hover", "pressed", "focus", "disabled" }) b.AddThemeStyleboxOverride(k, box);
		b.AddThemeFontOverride("font", UiKit.Font("title", 600));
		b.AddThemeFontSizeOverride("font_size", 20);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_hover_pressed_color" }) b.AddThemeColorOverride(k, UiKit.InkStrong);
		b.AddThemeConstantOverride("h_separation", 8);
		b.MouseEntered += () =>
		{
			b.SelfModulate = new Color(1.1f, 1.06f, 0.98f);
			Audio.Sound.Me?.Sfx("uiHover");
		};
		b.MouseExited += () => b.SelfModulate = Colors.White;
		b.Pressed += () => Audio.Sound.Me?.Sfx("uiClick");
		return b;
	}

	Sprite2D Flower(bool left)
	{
		var f = new Sprite2D { Texture = UiKit.Sprite("bloom", 0.5f), ZIndex = 4 };
		f.Scale = new Vector2(left ? -1 : 1, 1) * (92f / f.Texture.GetWidth());
		AddChild(f);
		return f;
	}

	/** One of the hub's felt folder tabs: its felt, an icon and its name; the open one stands taller and glows. */
	public static Button Tab(string text, string icon, string felt)
	{
		var b = new Button { Text = text, FocusMode = FocusModeEnum.None, MouseDefaultCursorShape = CursorShape.PointingHand, SizeFlagsVertical = SizeFlags.ShrinkEnd, ClipText = false };
		b.Icon = LineIcons.Get(icon, 21, "#fffaf0", 2.4f);
		b.SetMeta("felt", felt);
		b.SetMeta("icon", icon);
		b.AddThemeFontOverride("font", UiKit.Font("title", 600));
		b.AddThemeFontSizeOverride("font_size", 19);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_hover_pressed_color", "font_disabled_color" }) b.AddThemeColorOverride(k, new Color("#fffaf0"));
		b.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.6f));
		b.AddThemeConstantOverride("outline_size", 5);
		b.AddThemeConstantOverride("h_separation", 8);
		b.MouseEntered += () => Audio.Sound.Me?.Sfx("uiHover");
		b.Pressed += () => Audio.Sound.Me?.Sfx("uiClick");
		return b;
	}

	/** Show a tab as open (taller, glowing) or not, roomy or tight (no icons) for the width there is. */
	public static void PaintTab(Button b, bool on, bool tight, bool dim)
	{
		var felt = (string)b.GetMeta("felt");
		var k = 0.3f;
		var tex = UiKit.Sprite($"tab_{felt}", k);
		// (Past the tab's stitched sides, then its own padding.)
		var pad = 14 + (tight ? 6 : 14);
		var box = new StyleBoxTexture
		{
			Texture = tex,
			TextureMarginTop = MathF.Round(64 * k), TextureMarginBottom = MathF.Round(8 * k), TextureMarginLeft = MathF.Round(72 * k), TextureMarginRight = MathF.Round(72 * k),
			// (The bottom margin keeps the words clear of the log over the tab's foot.)
			ContentMarginLeft = pad, ContentMarginRight = pad, ContentMarginTop = 4, ContentMarginBottom = on ? 24 : 20,
		};
		foreach (var s in new[] { "normal", "hover", "pressed", "focus", "disabled" }) b.AddThemeStyleboxOverride(s, box);
		b.CustomMinimumSize = new Vector2(0, on ? 72 : 64);
		b.AddThemeFontSizeOverride("font_size", tight ? 17 : 19);
		b.Icon = tight ? null : LineIcons.Get((string)b.GetMeta("icon"), 21, "#fffaf0", 2.4f);
		b.Modulate = on ? new Color(1.08f, 1.06f, 1.0f) : dim ? new Color(0.92f, 0.9f, 0.88f, 0.55f) : new Color(0.93f, 0.91f, 0.9f);
	}

	/** Lay it out for the screen as it is. */
	void Fit()
	{
		var size = GetViewportRect().Size;
		var wide = size.X > 1000;
		var pad = wide ? Math.Clamp(size.X * 0.06f, 36, 90) : 8;
		var top = wide ? 128f : 118f;
		var side = Math.Clamp(size.X * 0.024f, 8, 34);
		var frameW = MathF.Min(1320, size.X - side * 2);
		_frame.Position = new Vector2((size.X - frameW) / 2, top - 10);
		_frame.Size = new Vector2(frameW, size.Y - top + 10 - 10);
		Tabs.AddThemeConstantOverride("separation", wide ? 6 : 3);
		foreach (var l in _lanterns) l.Visible = wide;
		Back.Position = new Vector2(pad + (wide ? 36 : 4), Back.Position.Y);
		Back.Size = Back.GetCombinedMinimumSize();
		_sign.Size = _sign.GetCombinedMinimumSize();
		_sign.CustomMinimumSize = new Vector2(wide ? 300 : 0, 0);
		_sign.Position = new Vector2((size.X - _sign.Size.X) / 2, _sign.Position.Y);
		Chip.Size = Chip.GetCombinedMinimumSize();
		Chip.Position = new Vector2(size.X - pad - (wide ? 36 : 4) - Chip.Size.X, Chip.Position.Y);
		var fy = _frame.Position.Y + _frame.Size.Y;
		_flowerL.Position = new Vector2(_frame.Position.X + 40, fy - 22);
		_flowerR.Position = new Vector2(_frame.Position.X + frameW - 40, fy - 22);
	}
}
