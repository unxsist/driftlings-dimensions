using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Godot;

namespace Driftlings.Ui;

/**
 * The settings board (apps/game/src/v2/ui/settingsPanel.ts): felt folder tabs on a frame of lashed
 * logs, a cream felt board in two columns with sewn header plaques, stitched sliders with wooden
 * leaf knobs, felt On/Off toggles, rows of felt choices and wooden keycaps. Changes show at once
 * (so you see and hear them); Apply keeps them, Back (or Escape) puts things as they were. On a
 * narrow screen (a tablet held upright) the two columns stack. On a tablet it's the short board:
 * one column of what matters there (no keys, no graphics details), five tabs.
 */
public partial class SettingsBoard : CanvasLayer
{
	sealed record Tab(string Id, string Icon, string Felt);
	static readonly Tab[] Tabs =
	[
		new("graphics", "eye", "sky"), new("audio", "sound", "pink"), new("controls", "controller", "lilac"),
		new("gameplay", "leaf", "moss"), new("access", "person", "butter"), new("account", "driftling", "teal"),
	];
	static readonly string[] Fill = ["moss", "rose", "sky", "butter", "lilac", "peach"];
	static readonly string[] PlayKeys = ["pause", "speed", "rewind", "restart", "nuke", "rateDown", "rateUp", "menu"];
	static readonly string[] AudioKeys = ["mute", "volUp", "volDown", "musicToggle", "ambienceToggle"];
	static string _lastTab = "graphics";
	/** A tablet's board: the short one (`--touch` shows it elsewhere, for captures). */
	static bool Short => Words.Touch;
	static IEnumerable<Tab> Shown => Short ? Tabs.Where(t => t.Id != "controls") : Tabs;

	Settings _original = null!;
	string _tab = _lastTab;
	string? _listening;
	Action? _onClose;
	Control _root = null!;
	HBoxContainer _tabRow = null!;
	ScrollContainer? _scroll;
	int _fill;
	bool _closing;

	public static SettingsBoard Open(Node parent, Action? onClose = null, string? tab = null)
	{
		var b = new SettingsBoard { Name = "Settings", Layer = 20, _onClose = onClose, _original = Settings.Current.Clone() };
		if (tab != null) b._tab = tab;
		if (!Shown.Any(t => t.Id == b._tab)) b._tab = "graphics";
		parent.AddChild(b);
		b.Build();
		Words.Changed += b.Render;
		return b;
	}

	public override void _ExitTree()
	{
		Words.Changed -= Render;
		if (_snugging) GetTree().ProcessFrame -= Snug;
	}

	void Build()
	{
		_root = new Control { MouseFilter = Control.MouseFilterEnum.Stop };
		_root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		AddChild(_root);
		Render();
	}

	/** Close: keep the changes (Apply) or put things as they were (Back). */
	void Close(bool keep)
	{
		if (_closing) return;
		_closing = true;
		if (!keep) Settings.Put(_original);
		_onClose?.Invoke();
		QueueFree();
	}

	public override void _Input(InputEvent e)
	{
		if (_closing || e is not InputEventKey { Pressed: true, Echo: false } k) return;
		// (Typing in a field: the keys are its.)
		if (_listening == null && k.Keycode != Key.Escape && GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit) return;
		GetViewport().SetInputAsHandled();
		if (_listening != null)
		{
			if (k.Keycode != Key.Escape)
			{
				var name = Settings.KeyName(k.Keycode);
				// A key can only do one thing: whatever had it gives it up.
				var keys = Settings.Current.Controls.Keys;
				foreach (var a in keys.Keys.ToList()) if (keys[a] == name) keys[a] = "";
				keys[_listening] = name;
				Settings.Update(_ => { });
			}
			_listening = null;
			Render();
			return;
		}
		if (k.Keycode == Key.Escape) Close(false);
	}

	// ─── Reading and writing a setting by its path ("graphics.renderScale") ───

	// Safe when trimmed: the settings live in this assembly, which the build keeps whole
	// (TrimmerRootAssembly in Driftlings.csproj).
	[System.Diagnostics.CodeAnalysis.UnconditionalSuppressMessage("Trimming", "IL2075", Justification = "The Driftlings assembly is a trimmer root.")]
	static (object owner, PropertyInfo prop) Find(string path)
	{
		object o = Settings.Current;
		var parts = path.Split('.');
		for (var i = 0; i < parts.Length - 1; i++) o = o.GetType().GetProperty(Pascal(parts[i]))!.GetValue(o)!;
		return (o, o.GetType().GetProperty(Pascal(parts[^1]))!);
	}

	static string Pascal(string s) => char.ToUpperInvariant(s[0]) + s[1..];
	static object Get(string path)
	{
		var (o, p) = Find(path);
		return p.GetValue(o)!;
	}

	static readonly HashSet<string> LookKeys = ["renderScale", "antialias", "shadows", "ao", "bloom", "dof", "dofStrength", "vignette", "grass"];

	void Set(string path, object v)
	{
		Settings.Update(s =>
		{
			var (o, p) = Find(path);
			p.SetValue(o, Convert.ChangeType(v, p.PropertyType, System.Globalization.CultureInfo.InvariantCulture));
			// Touching a graphics detail makes the preset "custom"; picking a preset sets them all.
			var key = path.Split('.')[^1];
			if (path.StartsWith("graphics.") && LookKeys.Contains(key)) s.Graphics.Preset = "custom";
			if (path == "graphics.preset" && (string)v != "custom") Settings.ApplyPreset(s.Graphics, (string)v);
			if (path.StartsWith("graphics.")) s.Graphics.Chosen = true;
		});
	}

	// ─── Drawing it ───

	void Render()
	{
		var scroll = _scroll != null && IsInstanceValid(_scroll) ? _scroll.ScrollVertical : 0;
		foreach (var c in _root.GetChildren()) c.QueueFree();
		_fill = 0;
		var view = _root.GetViewportRect().Size;
		var narrow = view.X < 900;
		var dim = new ColorRect { Color = new Color(0.18f, 0.09f, 0.2f, 0.55f), MouseFilter = Control.MouseFilterEnum.Stop };
		dim.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		dim.GuiInput += e => { if (e is InputEventMouseButton { Pressed: true }) Close(false); };
		_root.AddChild(dim);
		var w = MathF.Min(Short ? 780 : 1080, view.X - 24);
		var h = MathF.Min(Short ? 760 : 720, view.Y - 24);
		var frame = new VBoxContainer { Position = new Vector2((view.X - w) / 2, (view.Y - h) / 2), Size = new Vector2(w, h), CustomMinimumSize = new Vector2(w, h) };
		// The tabs tuck under the top log (it's drawn after them, over their feet).
		frame.AddThemeConstantOverride("separation", -26);
		_root.AddChild(frame);

		// Felt folder tabs: every one named when they fit, else just the open one.
		var tabs = Shown.ToArray();
		var named = w >= tabs.Length * 168;
		_tabRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		_tabRow.AddThemeConstantOverride("separation", named ? 6 : 3);
		foreach (var t in tabs)
		{
			var on = t.Id == _tab;
			var b = new Button
			{
				Text = named || (on && w >= 480) ? Words.T($"settings.tab.{t.Id}") : "",
				Icon = LineIcons.Get(t.Icon, 22, "#fffaf0", 2.7f),
				FocusMode = Control.FocusModeEnum.None,
				MouseDefaultCursorShape = Control.CursorShape.PointingHand,
				CustomMinimumSize = new Vector2(named || on ? 0 : 66, on ? 70 : 62),
				SizeFlagsVertical = Control.SizeFlags.ShrinkEnd,
			};
			var box = TabBox(t.Felt);
			foreach (var k in new[] { "normal", "hover", "pressed", "focus" }) b.AddThemeStyleboxOverride(k, box);
			b.AddThemeFontOverride("font", UiKit.Font("title", 600));
			b.AddThemeFontSizeOverride("font_size", 18);
			foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) b.AddThemeColorOverride(k, new Color("#fffaf0"));
			b.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.55f));
			b.AddThemeConstantOverride("outline_size", 4);
			// The open one stands taller and brighter; the rest a touch muted.
			b.Modulate = on ? new Color(1.08f, 1.06f, 1.02f) : new Color(0.9f, 0.88f, 0.86f);
			b.Pressed += () =>
			{
				_tab = _lastTab = t.Id;
				_listening = null;
				if (_scroll != null) _scroll.ScrollVertical = 0;
				Render();
			};
			_tabRow.AddChild(b);
		}
		frame.AddChild(_tabRow);

		// The board in its frame of logs.
		var logs = new PanelContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill };
		logs.AddThemeStyleboxOverride("panel", Frame());
		frame.AddChild(logs);
		var board = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(16, 18)));
		logs.AddChild(board);
		_scroll = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled, SizeFlagsVertical = Control.SizeFlags.ExpandFill };
		board.AddChild(_scroll);
		var cols = narrow || Short ? (BoxContainer)new VBoxContainer() : new HBoxContainer();
		cols.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		cols.AddThemeConstantOverride("separation", narrow ? 14 : 26);
		_scroll.AddChild(cols);
		var left = Column(cols);
		var right = Short ? left : Column(cols);
		if (Short) FillShort(left);
		else FillTab(left, right);
		CallDeferred(MethodName.RestoreScroll, scroll);
		// The short board is as tall as its tab needs (measured once its words have their width).
		if (Short)
		{
			frame.Modulate = Colors.Transparent;
			_frame = frame;
			_cols = cols;
			_snugIn = 2;
			if (!_snugging) GetTree().ProcessFrame += Snug;
			_snugging = true;
		}

		// Back, defaults, peek and Apply under the frame.
		var foot = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		foot.AddThemeConstantOverride("separation", 12);
		var back = UiKit.PillButton(Words.T("settings.back"), "cream", "back", 48);
		back.Pressed += () => Close(false);
		foot.AddChild(back);
		var reset = UiKit.PillButton(Words.T("settings.resetTab"), "stone", null, 40, fontSize: 15);
		reset.Pressed += () =>
		{
			var fresh = Settings.DefaultsOf(_tab);
			Settings.Update(s => typeof(Settings).GetProperty(Pascal(_tab))!.SetValue(s, fresh));
			Render();
		};
		if (_tab != "account") foot.AddChild(reset);
		var peek = UiKit.PillButton(Words.T("settings.peek"), "stone", null, 40, fontSize: 15);
		peek.Icon = LineIcons.Get("eye", 20, "#4a3526");
		peek.ButtonDown += () => frame.Modulate = new Color(1, 1, 1, 0.08f);
		peek.ButtonUp += () => frame.Modulate = Colors.White;
		if (!Short) foot.AddChild(peek);
		var apply = UiKit.PillButton(Words.T("settings.apply"), "moss", "check", 48, true);
		apply.Pressed += () => Close(true);
		foot.AddChild(apply);
		frame.AddChild(foot);
	}

	void RestoreScroll(int v) { if (_scroll != null) _scroll.ScrollVertical = v; }

	VBoxContainer? _frame;
	Control? _cols;
	/** Frames until the short board is measured (its words wrap a frame after they're laid out). */
	int _snugIn;
	bool _snugging;

	/** Fit the short board's height to what its tab shows, then show it. */
	void Snug()
	{
		if (--_snugIn > 0) return;
		GetTree().ProcessFrame -= Snug;
		_snugging = false;
		if (_frame == null || _cols == null || _scroll == null || !IsInstanceValid(_frame)) return;
		var view = _root.GetViewportRect().Size;
		var chrome = _frame.Size.Y - _scroll.Size.Y;
		var h = Math.Clamp(chrome + _cols.GetCombinedMinimumSize().Y + 8, 420, MathF.Min(760, view.Y - 24));
		_frame.CustomMinimumSize = new Vector2(_frame.Size.X, h);
		_frame.Size = _frame.CustomMinimumSize;
		// (Its top stays put from tab to tab, so the tabs don't move under the finger.)
		_frame.Position = new Vector2(_frame.Position.X, Math.Clamp((view.Y - 560) / 2, 12, view.Y - 12 - h));
		_frame.Modulate = Colors.White;
	}

	static VBoxContainer Column(Container cols)
	{
		var c = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		c.AddThemeConstantOverride("separation", 6);
		cols.AddChild(c);
		return c;
	}

	static StyleBoxTexture TabBox(string felt)
	{
		var k = 22f / 64f;
		var tex = UiKit.Sprite($"tab_{felt}", k);
		return new StyleBoxTexture
		{
			Texture = tex,
			TextureMarginTop = 22, TextureMarginBottom = MathF.Round(8 * k), TextureMarginLeft = MathF.Round(72 * k), TextureMarginRight = MathF.Round(72 * k),
			// (The bottom margin keeps the words clear of the log over the tab's foot.)
			ContentMarginLeft = 18, ContentMarginRight = 18, ContentMarginTop = 6, ContentMarginBottom = 24,
		};
	}

	static StyleBoxTexture Frame()
	{
		var k = 66f / 175f;
		var tex = UiKit.Sprite("frame", k);
		var m = MathF.Round(175 * k);
		return new StyleBoxTexture
		{
			Texture = tex, DrawCenter = false,
			TextureMarginTop = m, TextureMarginBottom = m, TextureMarginLeft = m, TextureMarginRight = m,
			ContentMarginTop = 30, ContentMarginBottom = 30, ContentMarginLeft = 30, ContentMarginRight = 30,
		};
	}

	string Felt => Tabs.First(t => t.Id == _tab).Felt;

	/** A sewn header plaque: the tab's felt with an icon and the title. */
	void Head(VBoxContainer col, string icon, string title)
	{
		var p = UiKit.Panel(UiKit.Pill(Felt, 44, 18, 4));
		p.SizeFlagsHorizontal = Control.SizeFlags.ShrinkBegin;
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 8);
		var light = Felt is "butter" or "cream" or "gold" or "peach";
		row.AddChild(new TextureRect { Texture = LineIcons.Get(icon, 22, light ? "#4a3526" : "#fffaf0", 2.4f), StretchMode = TextureRect.StretchModeEnum.KeepCentered });
		var l = UiKit.Text(title, 20, light ? UiKit.InkStrong : new Color("#fffaf0"), "title", 600);
		if (!light)
		{
			l.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.55f));
			l.AddThemeConstantOverride("outline_size", 4);
		}
		row.AddChild(l);
		p.AddChild(row);
		col.AddChild(p);
	}

	/** A row: icon, words (label and subline), its control, and a value. */
	static HBoxContainer Row(VBoxContainer col, string icon, string label, string sub, Control control, Label? value = null, bool stack = false)
	{
		var strip = UiKit.Panel(UiKit.Pill("cream", 40, 12, 4));
		strip.SelfModulate = new Color(1, 1, 1, 0.65f);
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 10);
		row.AddChild(new TextureRect { Texture = LineIcons.Get(icon, 20), StretchMode = TextureRect.StretchModeEnum.KeepCentered, CustomMinimumSize = new Vector2(22, 22) });
		var words = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsStretchRatio = 1 };
		words.AddThemeConstantOverride("separation", -2);
		var l = UiKit.Text(label, 17, UiKit.InkStrong, "title", 600);
		l.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		words.AddChild(l);
		if (sub != "")
		{
			var s = UiKit.Text(sub, 12, UiKit.InkSoft, "body", 700);
			s.AutowrapMode = TextServer.AutowrapMode.WordSmart;
			words.AddChild(s);
		}
		row.AddChild(words);
		if (!stack) row.AddChild(control);
		if (value != null) row.AddChild(value);
		if (stack)
		{
			var v = new VBoxContainer();
			v.AddChild(row);
			v.AddChild(control);
			strip.AddChild(v);
		}
		else strip.AddChild(row);
		col.AddChild(strip);
		return row;
	}

	void SliderRow(VBoxContainer col, string icon, string label, string key, float min, float max, Func<float, string> fmt, string sub = "")
	{
		var v = Convert.ToSingle(Get(key));
		var value = UiKit.Text(fmt(v), 16, UiKit.InkStrong, "title", 600);
		value.CustomMinimumSize = new Vector2(56, 0);
		value.HorizontalAlignment = HorizontalAlignment.Right;
		var s = new FeltSlider(v, min, max, Fill[_fill++ % Fill.Length]);
		s.Changed += x =>
		{
			Set(key, MathF.Round(x * 1000) / 1000);
			value.Text = fmt(x);
		};
		Row(col, icon, label, sub, s, value);
	}

	void ToggleRow(VBoxContainer col, string icon, string label, string key, string sub = "")
	{
		var on = (bool)Get(key);
		var b = UiKit.PillButton(on ? Words.T("settings.on") : Words.T("settings.off"), on ? "moss" : "stone", null, 40, fontSize: 16);
		b.CustomMinimumSize = new Vector2(92, 40);
		b.Pressed += () =>
		{
			Set(key, !(bool)Get(key));
			Render();
		};
		Row(col, icon, label, sub, b);
	}

	void ChoiceRow(VBoxContainer col, string icon, string label, string key, (string id, string name)[] options, string sub = "")
	{
		var now = Convert.ToString(Get(key), System.Globalization.CultureInfo.InvariantCulture);
		var flow = new HFlowContainer { Alignment = FlowContainer.AlignmentMode.End, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		flow.AddThemeConstantOverride("h_separation", 4);
		flow.AddThemeConstantOverride("v_separation", 4);
		foreach (var (id, name) in options)
		{
			var b = UiKit.PillButton(name, id == now ? "moss" : "stone", null, 36, fontSize: 14);
			b.Pressed += () =>
			{
				Set(key, key == "graphics.fpsCap" ? int.Parse(id) : id);
				Render();
			};
			flow.AddChild(b);
		}
		var stack = options.Length > 3 || options.Sum(o => o.name.Length) > 18;
		Row(col, icon, label, sub, flow, stack: stack);
	}

	void KeyRows(VBoxContainer col, IEnumerable<string> actions)
	{
		foreach (var a in actions)
		{
			var keys = Settings.Current.Controls.Keys;
			var cap = new Button
			{
				Text = _listening == a ? Words.T("settings.pressKey") : keys.GetValueOrDefault(a, "") is { Length: > 0 } k ? KeyLabel(k) : "—",
				FocusMode = Control.FocusModeEnum.None,
				CustomMinimumSize = new Vector2(48, 36),
				MouseDefaultCursorShape = Control.CursorShape.PointingHand,
			};
			var box = UiKit.Nine("keycap", new(52, 52), new(13, 13), new(10, 4));
			foreach (var s in new[] { "normal", "hover", "pressed" }) cap.AddThemeStyleboxOverride(s, box);
			cap.AddThemeFontOverride("font", UiKit.Font("title", 600));
			cap.AddThemeFontSizeOverride("font_size", 16);
			foreach (var s in new[] { "font_color", "font_hover_color", "font_pressed_color" }) cap.AddThemeColorOverride(s, UiKit.InkStrong);
			cap.Pressed += () =>
			{
				_listening = a;
				Render();
			};
			var strip = UiKit.Panel(UiKit.Pill("cream", 40, 12, 3));
			strip.SelfModulate = new Color(1, 1, 1, 0.65f);
			var row = new HBoxContainer();
			var l = UiKit.Text(Words.T($"settings.key.{a}"), 15, UiKit.InkStrong, "body", 800);
			l.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
			row.AddChild(l);
			row.AddChild(cap);
			strip.AddChild(row);
			col.AddChild(strip);
		}
	}

	/** How a key reads on a keycap (named keys in the player's language). */
	static string KeyLabel(string k) => k switch
	{
		" " => Words.T("settings.k.space"),
		"escape" => Words.T("settings.k.esc"),
		"enter" => Words.T("settings.k.enter"),
		"tab" => Words.T("settings.k.tab"),
		"up" => "↑",
		"down" => "↓",
		"left" => "←",
		"right" => "→",
		_ => k.Length == 1 ? k.ToUpperInvariant() : char.ToUpperInvariant(k[0]) + k[1..],
	};

	void Note(VBoxContainer col, string text)
	{
		var l = UiKit.Rich(Words.Bb(text), 14, UiKit.InkSoft);
		col.AddChild(l);
	}

	static string Pct(float v) => Words.Pct(v);
	static string Times(float v) => $"{Words.Num(v, 1)}×";
	static string Signed(float v) => $"{(v >= 0 ? "+" : "")}{MathF.Round(v * 100)}";

	/** The short board, on a tablet: what matters there, in one column. */
	void FillShort(VBoxContainer col)
	{
		var off = Words.T("settings.off");
		string T(string k) => Words.T(k);
		switch (_tab)
		{
			case "graphics":
				Head(col, "spark", T("settings.g.quality"));
				ChoiceRow(col, "star", T("settings.g.preset"), "graphics.preset", [("low", T("settings.g.low")), ("medium", T("settings.g.medium")), ("high", T("settings.g.high")), ("ultra", T("settings.g.ultra"))]);
				ChoiceRow(col, "ff", T("settings.g.fpsCap"), "graphics.fpsCap", [("30", "30"), ("60", "60"), ("0", off)]);
				Head(col, "sun", T("settings.g.colour"));
				SliderRow(col, "sun", T("settings.g.brightness"), "graphics.exposure", 0.6f, 1.6f, Pct);
				break;
			case "audio":
				Head(col, "sound", T("settings.a.head"));
				SliderRow(col, "sound", T("settings.a.master"), "audio.master", 0, 1, Pct);
				SliderRow(col, "music", T("settings.a.music"), "audio.music", 0, 1, Pct);
				SliderRow(col, "spark", T("settings.a.sfx"), "audio.sfx", 0, 1, Pct);
				SliderRow(col, "voice", T("settings.a.voices"), "audio.voices", 0, 1, Pct);
				SliderRow(col, "wind", T("settings.a.ambience"), "audio.ambience", 0, 1, Pct);
				ToggleRow(col, "headphones", T("settings.a.spatial"), "audio.spatial", T("settings.a.spatialSub"));
				break;
			case "gameplay":
				Head(col, "leaf", T("settings.p.play"));
				ChoiceRow(col, "driftling", T("settings.p.start"), "gameplay.startLevels", [("ready", T("settings.p.start.ready")), ("now", T("settings.p.start.now"))], T("settings.p.startSub"));
				ChoiceRow(col, "map", T("settings.p.pathHints"), "gameplay.pathHints", [("full", T("settings.p.pathHints.full")), ("subtle", T("settings.p.pathHints.subtle")), ("off", T("settings.p.pathHints.off"))], T("settings.p.pathHintsSub"));
				ToggleRow(col, "eye", T("settings.p.slowmo"), "gameplay.aimSlowmo", T("settings.p.slowmoSub"));
				ToggleRow(col, "book", T("settings.p.tips"), "gameplay.hints", T("settings.p.tipsSub"));
				LessonRow(col);
				ChoiceRow(col, "voice", T("settings.p.languageRow"), "gameplay.language", Words.Locales.Select(l => (l, Words.LocaleNames[l])).ToArray());
				break;
			default:
				// Accessibility and the account: the same as everywhere, in one column.
				FillTab(col, col);
				break;
		}
	}

	/** The first lesson again (the settings as they are now are kept). */
	void LessonRow(VBoxContainer col)
	{
		var lesson = UiKit.PillButton(Words.T("settings.p.lessonGo"), "sky", null, 40, fontSize: 16);
		lesson.Pressed += () =>
		{
			var tree = GetTree();
			Close(true);
			Teaching.Prologue.Go(tree);
		};
		Row(col, "book", Words.T("settings.p.lesson"), Words.T("settings.p.lessonSub"), lesson);
	}

	void FillTab(VBoxContainer left, VBoxContainer right)
	{
		var off = Words.T("settings.off");
		string T(string k) => Words.T(k);
		switch (_tab)
		{
			case "graphics":
				Head(left, "spark", T("settings.g.quality"));
				ChoiceRow(left, "star", T("settings.g.preset"), "graphics.preset", [("low", T("settings.g.low")), ("medium", T("settings.g.medium")), ("high", T("settings.g.high")), ("ultra", T("settings.g.ultra")), ("custom", T("settings.g.custom"))]);
				SliderRow(left, "eye", T("settings.g.renderScale"), "graphics.renderScale", 0.5f, 1, Pct, T("settings.g.renderScaleSub"));
				ChoiceRow(left, "eye", T("settings.g.aa"), "graphics.antialias", [("off", off), ("fxaa", "FXAA"), ("smaa", "SMAA"), ("msaa", "MSAA 4×"), ("taa", "TAA")], T("settings.g.aaSub"));
				ChoiceRow(left, "planet", T("settings.g.shadows"), "graphics.shadows", [("off", off), ("low", T("settings.g.low")), ("medium", T("settings.g.med")), ("high", T("settings.g.high")), ("ultra", T("settings.g.ultra"))]);
				ToggleRow(left, "eye", T("settings.g.ao"), "graphics.ao", T("settings.g.aoSub"));
				ChoiceRow(left, "ff", T("settings.g.fpsCap"), "graphics.fpsCap", [("0", off), ("30", "30"), ("60", "60"), ("120", "120")]);
				ChoiceRow(left, "ff", T("settings.g.stats"), "graphics.stats", [("off", off), ("fps", "FPS"), ("full", T("settings.g.full"))], T("settings.g.statsSub"));
				Head(left, "leaf", T("settings.g.world"));
				SliderRow(left, "leaf", T("settings.g.grass"), "graphics.grass", 0.2f, 1.5f, Pct, T("settings.g.grassSub"));
				SliderRow(left, "wind", T("settings.g.wind"), "graphics.wind", 0, 2, Pct, T("settings.g.windSub"));
				SliderRow(left, "planet", T("settings.g.haze"), "graphics.haze", 0, 1.6f, Pct, T("settings.g.hazeSub"));
				Head(right, "spark", T("settings.g.look"));
				ChoiceRow(right, "eye", T("settings.g.dof"), "graphics.dof", [("tilt", T("settings.g.tilt")), ("off", off)], T("settings.g.dofSub"));
				SliderRow(right, "eye", T("settings.g.blur"), "graphics.dofStrength", 0, 2, Pct);
				SliderRow(right, "spark", T("settings.g.bloom"), "graphics.bloom", 0, 1.5f, Pct, T("settings.g.bloomSub"));
				SliderRow(right, "eye", T("settings.g.vignette"), "graphics.vignette", 0, 1, Pct);
				Head(right, "sun", T("settings.g.colour"));
				SliderRow(right, "sun", T("settings.g.brightness"), "graphics.exposure", 0.6f, 1.6f, Pct);
				SliderRow(right, "spark", T("settings.g.saturation"), "graphics.saturation", -0.5f, 0.8f, Signed);
				SliderRow(right, "eye", T("settings.g.contrast"), "graphics.contrast", 0.7f, 1.4f, Pct);
				SliderRow(right, "sun", T("settings.g.warmth"), "graphics.warmth", -0.2f, 0.3f, Signed);
				break;
			case "audio":
				Head(left, "sound", T("settings.a.head"));
				SliderRow(left, "sound", T("settings.a.master"), "audio.master", 0, 1, Pct);
				SliderRow(left, "music", T("settings.a.music"), "audio.music", 0, 1, Pct);
				SliderRow(left, "spark", T("settings.a.sfx"), "audio.sfx", 0, 1, Pct);
				SliderRow(left, "voice", T("settings.a.voices"), "audio.voices", 0, 1, Pct);
				SliderRow(left, "wind", T("settings.a.ambience"), "audio.ambience", 0, 1, Pct);
				ToggleRow(left, "mute", T("settings.a.quiet"), "audio.muteInBackground", T("settings.a.quietSub"));
				ToggleRow(left, "headphones", T("settings.a.spatial"), "audio.spatial", T("settings.a.spatialSub"));
				ToggleRow(left, "bell", T("settings.a.menuSounds"), "audio.menuSounds", T("settings.a.menuSoundsSub"));
				Head(right, "keys", T("settings.a.keys"));
				KeyRows(right, AudioKeys);
				Note(right, T("settings.a.note"));
				break;
			case "controls":
				Head(left, "eye", T("settings.c.camera"));
				ChoiceRow(left, "planet", T("settings.c.style"), "controls.camera.scheme", [("orbit", T("settings.c.orbit")), ("strategy", T("settings.c.strategy")), ("glade", T("settings.c.glade"))]);
				Note(left, T($"settings.c.help.{Settings.Current.Controls.Camera.Scheme}"));
				SliderRow(left, "restart", T("settings.c.turnSpeed"), "controls.camera.rotate", 0.3f, 2.5f, Times);
				SliderRow(left, "plus", T("settings.c.zoomSpeed"), "controls.camera.zoom", 0.3f, 2.5f, Times);
				SliderRow(left, "map", T("settings.c.panSpeed"), "controls.camera.pan", 0.3f, 2.5f, Times);
				ToggleRow(left, "eye", T("settings.c.invert"), "controls.camera.invertY");
				ToggleRow(left, "map", T("settings.c.edgePan"), "controls.camera.edgePan", T("settings.c.edgePanSub"));
				Head(right, "keys", T("settings.c.keys"));
				KeyRows(right, Settings.DefaultKeys.Keys.Where(a => !AudioKeys.Contains(a)));
				var resetKeys = UiKit.PillButton(T("settings.c.reset"), "stone", null, 36, fontSize: 14);
				resetKeys.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
				resetKeys.Pressed += () =>
				{
					Settings.Update(s => s.Controls.Keys = new(Settings.DefaultKeys));
					Render();
				};
				Note(right, T("settings.c.note"));
				right.AddChild(resetKeys);
				break;
			case "gameplay":
				Head(left, "leaf", T("settings.p.play"));
				ChoiceRow(left, "driftling", T("settings.p.start"), "gameplay.startLevels", [("ready", T("settings.p.start.ready")), ("now", T("settings.p.start.now"))], T("settings.p.startSub"));
				ToggleRow(left, "eye", T("settings.p.slowmo"), "gameplay.aimSlowmo", T("settings.p.slowmoSub"));
				ChoiceRow(left, "map", T("settings.p.pathHints"), "gameplay.pathHints", [("full", T("settings.p.pathHints.full")), ("subtle", T("settings.p.pathHints.subtle")), ("off", T("settings.p.pathHints.off"))], T("settings.p.pathHintsSub"));
				ToggleRow(left, "map", T("settings.p.defaults"), "gameplay.showDefaults", T("settings.p.defaultsSub"));
				ToggleRow(left, "book", T("settings.p.tips"), "gameplay.hints", T("settings.p.tipsSub"));
				ToggleRow(left, "pause", T("settings.p.away"), "gameplay.autoPause", T("settings.p.awaySub"));
				ToggleRow(left, "ff", T("settings.p.fast"), "gameplay.fastStart");
				LessonRow(left);
				Head(right, "voice", T("settings.p.language"));
				ChoiceRow(right, "voice", T("settings.p.languageRow"), "gameplay.language", Words.Locales.Select(l => (l, Words.LocaleNames[l])).ToArray());
				Head(right, "keys", T("settings.p.keys"));
				KeyRows(right, PlayKeys);
				Note(right, T("settings.p.note"));
				break;
			case "account":
				// Your account (the hub chip's pane) and the statistics' switch.
				Head(left, "driftling", T("settings.acc.you"));
				left.AddChild(Hub.AccountPane.ForSettings());
				Head(left, "lock", T("settings.priv.title"));
				ToggleRow(left, "eye", T("settings.priv.share"), "privacy.shareStats", T("settings.priv.shareSub"));
				Note(left, T("settings.priv.note"));
				Head(right, "planet", T("settings.acc.community"));
				Note(right, T("settings.acc.note1"));
				Note(right, T("settings.acc.note2"));
				// Progress and islands made in the web game, brought in from the website's file.
				Head(right, "star", T("save.title"));
				Note(right, T("save.note"));
				var bring = UiKit.PillButton(T("save.bring"), "sky", null, 44, fontSize: 16);
				bring.SizeFlagsHorizontal = Control.SizeFlags.ShrinkBegin;
				bring.Pressed += () => BrowserSave.Pick(this);
				right.AddChild(bring);
				break;
			case "access":
				Head(left, "person", T("settings.x.comfort"));
				SliderRow(left, "plus", T("settings.x.uiScale"), "access.uiScale", 0.8f, 1.4f, Pct);
				ToggleRow(left, "wind", T("settings.x.motion"), "access.reduceMotion", T("settings.x.motionSub"));
				ToggleRow(left, "nuke", T("settings.x.shake"), "access.screenShake");
				ToggleRow(left, "eye", T("settings.x.contrast"), "access.highContrast", T("settings.x.contrastSub"));
				ToggleRow(left, "star", T("settings.x.colourSafe"), "access.colorSafe", T("settings.x.colourSafeSub"));
				Head(right, "eye", T("settings.x.preview"));
				var discs = new HFlowContainer { Alignment = FlowContainer.AlignmentMode.Center };
				foreach (var s in new[] { "guide", "builder", "basher", "digger", "floater", "bomber" }) discs.AddChild(UiKit.Picture($"disc_{Hud.FeltOf(s)}", 56));
				right.AddChild(discs);
				Note(right, T("settings.x.previewNote"));
				break;
		}
	}
}

/**
 * A felt slider: a stitched stone ribbon, the coloured felt filled up to the value, and a wooden
 * leaf knob. Drag it, click along it, or use the arrow keys.
 */
public partial class FeltSlider : Control
{
	public event Action<float>? Changed;
	float _v;
	readonly float _min, _max;
	readonly NinePatchRect _track, _fill;
	readonly TextureRect _knob;
	bool _drag;

	public FeltSlider(float v, float min, float max, string felt)
	{
		_v = v;
		_min = min;
		_max = max;
		CustomMinimumSize = new Vector2(150, 30);
		SizeFlagsHorizontal = SizeFlags.ExpandFill;
		SizeFlagsVertical = SizeFlags.ShrinkCenter;
		MouseDefaultCursorShape = CursorShape.PointingHand;
		FocusMode = FocusModeEnum.Click;
		_track = Ribbon("stone");
		_fill = Ribbon(felt);
		_knob = new TextureRect { Texture = UiKit.Sprite("knob", 30f / 202f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, Size = new Vector2(30, 30), MouseFilter = MouseFilterEnum.Ignore };
		AddChild(_track);
		AddChild(_fill);
		AddChild(_knob);
		Resized += Place;
	}

	static NinePatchRect Ribbon(string felt)
	{
		var k = 8f / 81f;
		return new NinePatchRect
		{
			Texture = UiKit.Sprite($"pill_{felt}", k),
			PatchMarginLeft = (int)MathF.Round(82 * k), PatchMarginRight = (int)MathF.Round(82 * k),
			PatchMarginTop = (int)MathF.Round(81 * k), PatchMarginBottom = (int)MathF.Round(81 * k),
			MouseFilter = MouseFilterEnum.Ignore,
		};
	}

	void Place()
	{
		var f = (_v - _min) / (_max - _min);
		var w = Size.X - 30;
		_track.Position = new Vector2(0, Size.Y / 2 - 8);
		_track.Size = new Vector2(Size.X, 16);
		_fill.Position = _track.Position;
		_fill.Size = new Vector2(MathF.Max(16, f * w + 16), 16);
		_knob.Position = new Vector2(f * w, Size.Y / 2 - 15);
	}

	void SetValue(float v)
	{
		var step = (_max - _min) / 100;
		v = Math.Clamp(MathF.Round(Math.Clamp(v, _min, _max) / step) * step, _min, _max);
		if (MathF.Abs(v - _v) < 1e-5f) return;
		_v = v;
		Place();
		Changed?.Invoke(v);
	}

	float At(float x) => _min + Math.Clamp((x - 15) / (Size.X - 30), 0, 1) * (_max - _min);

	public override void _GuiInput(InputEvent e)
	{
		switch (e)
		{
			case InputEventMouseButton { ButtonIndex: MouseButton.Left } b:
				_drag = b.Pressed;
				if (b.Pressed) SetValue(At(b.Position.X));
				AcceptEvent();
				break;
			case InputEventMouseMotion m when _drag:
				SetValue(At(m.Position.X));
				AcceptEvent();
				break;
			case InputEventScreenTouch t:
				_drag = t.Pressed;
				if (t.Pressed) SetValue(At(t.Position.X));
				AcceptEvent();
				break;
			case InputEventScreenDrag d:
				SetValue(At(d.Position.X));
				AcceptEvent();
				break;
			case InputEventKey { Pressed: true } k when k.Keycode is Key.Left or Key.Right or Key.Up or Key.Down:
				SetValue(_v + (k.Keycode is Key.Right or Key.Up ? 1 : -1) * (_max - _min) / 20);
				AcceptEvent();
				break;
		}
	}
}
