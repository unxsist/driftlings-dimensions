using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/** What the HUD shows, refreshed every frame by the play session. */
public sealed class HudState
{
	public string World = Words.T($"world.{Driftlings.World.WorldTheme.Current.Id}.name").ToUpperInvariant();
	public string Level = "";
	public float Seconds;
	public float Par;
	public int Saved, Quota, Out, Total;
	/** Skills by name: how many are left. */
	public List<(string skill, int left)> Skills = [];
	public string Picked = "guide";
	public int Rate = 50;
	public int Speed = 1;
	public bool Paused;
	public bool Waiting = true;
	public int Rewinds = 3;
}

/**
 * The play HUD (apps/game/src/v2/hud/lanternHud.ts), in the felt and wood sprites: the level's
 * sign (name, clock against par, the heads still to bring home), the shelf of round buttons, the
 * skill shelf, the release rate, the speed, rewind, restart and nuke buttons, the hint, and the
 * big "Let them out" while the Driftlings wait at the portal.
 */
public partial class Hud : CanvasLayer
{
	public event Action? LetOut, Pause, Faster, Restart, Nuke, Slower, Quicker, Rewind, Home;
	/** The gear (settings) and the map (the galaxy); unheard, the gear opens the settings board itself. */
	public event Action? OpenSettings, Map;
	public event Action<string>? PickSkill;

	Label _title = null!, _clock = null!, _par = null!, _home = null!, _out = null!, _rate = null!, _hint = null!;
	HBoxContainer _heads = null!;
	readonly List<TextureRect> _headPics = [];
	Control _letOut = null!;
	TextureButton _play = null!;
	HBoxContainer _skillRow = null!;
	readonly Dictionary<string, (TextureButton b, Label n)> _skills = [];
	PanelContainer _hintBox = null!;
	Label _speedTag = null!, _rewindTag = null!;
	float _hintUntil;
	/** The level has a hint to show (an island from Create may have none). */
	bool _hasHint;
	public bool Hovering { get; private set; }
	/** The first lesson's coach speaks here: the let-out button waits for its word, and the hint keeps quiet. */
	public bool HoldLetOut, Quiet;
	/** Where the let-out button is (the coach points at it). */
	public Rect2 LetOutRect => _letOut.GetGlobalRect();
	/** The HUD's pieces, for the opening view to keep clear of. */
	readonly List<Control> _pieces = [];

	/** Where the HUD's pieces are on screen. */
	public List<Rect2> KeepOut()
	{
		var list = new List<Rect2>();
		foreach (var c in _pieces) if (c.Visible) list.Add(c.GetGlobalRect());
		return list;
	}

	public static Hud Build(Node parent, HudState s, string hint)
	{
		var h = new Hud { Name = "Hud", Layer = 5 };
		parent.AddChild(h);
		var root = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
		root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		h.AddChild(root);
		h.Beam(root);
		h.SignBoard(root, s);
		h.TopShelf(root);
		// The bottom row: release rate, the skill shelf, the speed and restart buttons.
		var bottom = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = Control.MouseFilterEnum.Ignore };
		bottom.AddThemeConstantOverride("separation", 22);
		bottom.SetAnchorsPreset(Control.LayoutPreset.BottomWide);
		bottom.GrowVertical = Control.GrowDirection.Begin;
		bottom.OffsetBottom = -14 - Lifetime.SafeBottom;
		root.AddChild(bottom);
		h.RatePanel(bottom, s);
		h.SkillShelf(bottom, s);
		h.ControlsPanel(bottom);
		h._bottom = bottom;
		// On an upright tablet the release and play controls sit on a row above the skills.
		h._stack = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.End, MouseFilter = Control.MouseFilterEnum.Ignore, Visible = false };
		h._stack.AddThemeConstantOverride("separation", 6);
		h._stack.SetAnchorsPreset(Control.LayoutPreset.BottomWide);
		h._stack.GrowVertical = Control.GrowDirection.Begin;
		h._stack.OffsetBottom = -12 - Lifetime.SafeBottom;
		h._stack.OffsetLeft = 8;
		h._stack.OffsetRight = -8;
		root.AddChild(h._stack);
		h._stackTop = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		h._stack.AddChild(h._stackTop);
		h.Hint(root, hint);
		h.LetOutButton(root);
		h.Refresh(s);
		h.Fit();
		h.GetViewport().SizeChanged += h.Fit;
		return h;
	}

	HBoxContainer _bottom = null!, _stackTop = null!;
	VBoxContainer _stack = null!;
	Control _ratePanel = null!, _skillPanel = null!, _controlsPanel = null!, _sign = null!, _lantern2 = null!;
	readonly List<TextureButton> _topDiscs = [];
	bool? _narrow;


	/**
	 * Fit the screen (hud/lanternHud.css): on a smaller window (a tablet on its side) smaller corner
	 * discs; on an upright tablet the release and play controls on a row above the skill shelf, the
	 * sign further left and the middle lantern gone.
	 */
	void Fit()
	{
		var w = GetViewport().GetVisibleRect().Size.X;
		var kd = w <= 1000 ? 72f : w <= 1100 ? 84f : 88f;
		foreach (var d in _topDiscs) d.CustomMinimumSize = new Vector2(kd, kd);
		_lantern2.Visible = w > 960;
		_sign.Position = new Vector2(w <= 1000 ? 40 : 68, _sign.Position.Y);
		var narrow = w <= 1000;
		if (_narrow == narrow) return;
		_narrow = narrow;
		foreach (var c in new[] { _ratePanel, _skillPanel, _controlsPanel }) c.GetParent()?.RemoveChild(c);
		if (narrow)
		{
			_stackTop.AddChild(_ratePanel);
			_stackTop.AddChild(new Control { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Ignore });
			_stackTop.AddChild(_controlsPanel);
			_skillPanel.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
			_stack.AddChild(_skillPanel);
		}
		else
		{
			foreach (var c in _stackTop.GetChildren()) if (c is Control { SizeFlagsHorizontal: Control.SizeFlags.ExpandFill } gap) gap.QueueFree();
			_bottom.AddChild(_ratePanel);
			_bottom.AddChild(_skillPanel);
			_bottom.AddChild(_controlsPanel);
		}
		_stack.Visible = narrow;
		_bottom.Visible = !narrow;
	}

	Control _beam = null!;

	void Beam(Control root)
	{
		var beam = new NinePatchRect { Texture = UiKit.Sprite("beam", 62f / 190f), PatchMarginLeft = 32, PatchMarginRight = 32, MouseFilter = Control.MouseFilterEnum.Ignore };
		beam.SetAnchorsPreset(Control.LayoutPreset.TopWide);
		beam.OffsetTop = -18;
		beam.OffsetBottom = 44;
		root.AddChild(beam);
		_beam = beam;
		// Three lanterns on their own ropes from the beam.
		Hang.Lantern(root, beam, 16, 22, 44);
		_lantern2 = Hang.Lantern(root, beam, 520, 46, 38);
		Hang.Lantern(root, beam, -12, 128, 42);
	}

	void SignBoard(Control root, HudState s)
	{
		var signBox = UiKit.Sign(24, 12);
		(signBox.ContentMarginTop, signBox.ContentMarginRight) = (20, 20);
		var sign = UiKit.Panel(signBox);
		sign.Position = new Vector2(68, 36);
		_sign = sign;
		sign.CustomMinimumSize = new Vector2(294, 140);
		root.AddChild(sign);
		var v = new VBoxContainer();
		v.AddThemeConstantOverride("separation", 2);
		sign.AddChild(v);
		var top = new HBoxContainer();
		var names = new VBoxContainer();
		names.AddThemeConstantOverride("separation", -4);
		var world = UiKit.Text(s.World, 11, UiKit.InkSoft, "body", 800);
		world.AddThemeConstantOverride("outline_size", 0);
		names.AddChild(world);
		_title = UiKit.Text(s.Level, 26, UiKit.InkStrong, "title", 600);
		names.AddChild(_title);
		names.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		top.AddChild(names);
		var clockBox = UiKit.Panel(UiKit.Tag());
		var cv = new VBoxContainer();
		cv.AddThemeConstantOverride("separation", -6);
		_clock = UiKit.Text("0:00", 19, UiKit.InkStrong, "title", 600);
		_clock.HorizontalAlignment = HorizontalAlignment.Center;
		_par = UiKit.Text("par 0:45", 10, UiKit.InkSoft, "body", 700);
		_par.HorizontalAlignment = HorizontalAlignment.Center;
		cv.AddChild(_clock);
		cv.AddChild(_par);
		clockBox.AddChild(cv);
		clockBox.SizeFlagsVertical = Control.SizeFlags.ShrinkBegin;
		top.AddChild(clockBox);
		v.AddChild(top);
		_heads = new HBoxContainer();
		_heads.AddThemeConstantOverride("separation", 4);
		v.AddChild(_heads);
		for (var i = 0; i < s.Quota; i++)
		{
			var p = UiKit.Picture("head_ghost", 34);
			_heads.AddChild(p);
			_headPics.Add(p);
		}
		var foot = new HBoxContainer();
		_home = UiKit.Text("", 14, UiKit.Ink, "title", 600);
		_home.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		_out = UiKit.Text("", 12, UiKit.InkSoft, "body", 800);
		foot.AddChild(_home);
		foot.AddChild(_out);
		v.AddChild(foot);
		Hover(sign);
		// It hangs from the beam, flowers tucked under one corner and a sprig over the other.
		// (Eyelets in the frame, clear of the words under them.)
		Hang.On(sign, _beam, "42,-42", "12", 18, 0.35f);
		var bloom = new Sprite2D { Texture = UiKit.Sprite("bloom", 0.5f), ZIndex = 1 };
		bloom.Scale = Vector2.One * (96f / bloom.Texture.GetWidth());
		var sprig = new Sprite2D { Texture = UiKit.Sprite("sprig", 0.5f), ZIndex = 1, RotationDegrees = -16 };
		sprig.Scale = Vector2.One * (56f / sprig.Texture.GetWidth());
		sign.AddChild(bloom);
		sign.AddChild(sprig);
		void Tuck()
		{
			bloom.Position = new Vector2(-58 + 48, sign.Size.Y + 52 - 96 / 1.42f / 2);
			sprig.Position = new Vector2(sign.Size.X + 42 - 28, 4 + 56 / 1.6f / 2);
		}
		sign.Resized += Tuck;
		Tuck();
	}

	void TopShelf(Control root)
	{
		var shelf = UiKit.Panel(UiKit.Shelf(26, 8));
		shelf.SetAnchorsPreset(Control.LayoutPreset.TopRight);
		shelf.GrowHorizontal = Control.GrowDirection.Begin;
		shelf.OffsetRight = -75;
		shelf.OffsetTop = 50;
		root.AddChild(shelf);
		Hang.On(shelf, _beam, "27,-27", "50%", 78, 0.3f, endKnot: true);
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 4);
		shelf.AddChild(row);
		var gear = UiKit.Disc("cream", "gear", 88);
		gear.TooltipText = Words.T("settings.title");
		gear.Pressed += () =>
		{
			if (OpenSettings != null) OpenSettings();
			else SettingsBoard.Open(this);
		};
		row.AddChild(gear);
		var map = UiKit.Disc("moss", "map", 88);
		map.Pressed += () => (Map ?? Home)?.Invoke();
		row.AddChild(map);
		_play = UiKit.Disc("sky", "play", 88);
		_play.Pressed += () => (Waiting ? LetOut : Pause)?.Invoke();
		row.AddChild(_play);
		var home = UiKit.Disc("rose", "home", 88);
		home.TooltipText = "Back to the levels (Esc)";
		home.Pressed += () => Home?.Invoke();
		row.AddChild(home);
		_topDiscs.AddRange([gear, map, _play, home]);
		Hover(shelf);
	}

	bool Waiting = true;

	/** Each skill's felt (ui/kit.ts SKILL_FELT). */
	/** Each skill's felt colour (the shelf's discs, the link markers). */
	public static readonly Dictionary<string, string> Felt = new()
	{
		["guide"] = "peach", ["builder"] = "sage", ["basher"] = "rose", ["digger"] = "sky", ["floater"] = "teal", ["climber"] = "butter",
		["bomber"] = "pink", ["wisp"] = "slate", ["lantern"] = "coral", ["prism"] = "lilac", ["kite"] = "cobalt", ["raft"] = "moss",
	};
	readonly Dictionary<string, TextureRect> _rings = [];

	void SkillShelf(Control root, HudState s)
	{
		var shelf = UiKit.Panel(UiKit.Sign(16, 12));
		shelf.SizeFlagsVertical = Control.SizeFlags.ShrinkEnd;
		root.AddChild(shelf);
		_skillPanel = shelf;
		// One skill gets the big disc; more share the shelf.
		var big = s.Skills.Count <= 2;
		float ringSize = big ? 112 : 84, discSize = big ? 92 : 70;
		_skillRow = new HBoxContainer();
		_skillRow.AddThemeConstantOverride("separation", 12);
		shelf.AddChild(_skillRow);
		foreach (var (skill, left) in s.Skills)
		{
			var col = new VBoxContainer();
			col.AddThemeConstantOverride("separation", -10);
			var ring = new Control { CustomMinimumSize = new Vector2(ringSize, ringSize) };
			var glow = UiKit.Picture("ring_gold", ringSize);
			ring.AddChild(glow);
			_rings[skill] = glow;
			var b = UiKit.Disc(Felt.GetValueOrDefault(skill, "peach"), skill, discSize);
			b.Position = new Vector2((ringSize - discSize) / 2, (ringSize - discSize) / 2);
			b.TooltipText = $"{char.ToUpper(skill[0])}{skill[1..]} ({s.Skills.FindIndex(x => x.skill == skill) + 1})";
			b.Pressed += () => PickSkill?.Invoke(skill);
			ring.AddChild(b);
			col.AddChild(ring);
			var tag = UiKit.Panel(UiKit.Tag());
			tag.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
			var n = UiKit.Text(left.ToString(), 17, UiKit.InkStrong, "title", 600);
			n.HorizontalAlignment = HorizontalAlignment.Center;
			tag.AddChild(n);
			col.AddChild(tag);
			_skillRow.AddChild(col);
			_skills[skill] = (b, n);
		}
		Hover(shelf);
	}

	void RatePanel(Control root, HudState s)
	{
		var p = UiKit.Panel(UiKit.Sign(14, 10));
		p.SizeFlagsVertical = Control.SizeFlags.ShrinkEnd;
		root.AddChild(p);
		_ratePanel = p;
		var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		row.AddThemeConstantOverride("separation", 4);
		p.AddChild(row);
		var minus = UiKit.Disc("stone", "minus", 40);
		minus.Pressed += () => Slower?.Invoke();
		row.AddChild(minus);
		var knob = new Control { CustomMinimumSize = new Vector2(60, 60) };
		knob.AddChild(UiKit.Picture("knob", 60));
		var kv = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		kv.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		kv.AddThemeConstantOverride("separation", -6);
		_rate = UiKit.Text("50", 20, UiKit.InkStrong, "title", 600);
		_rate.HorizontalAlignment = HorizontalAlignment.Center;
		var cap = UiKit.Text("RELEASE", 8, UiKit.InkSoft, "body", 800);
		cap.HorizontalAlignment = HorizontalAlignment.Center;
		kv.AddChild(_rate);
		kv.AddChild(cap);
		knob.AddChild(kv);
		row.AddChild(knob);
		var plus = UiKit.Disc("stone", "plus", 40);
		plus.Pressed += () => Quicker?.Invoke();
		row.AddChild(plus);
		Hover(p);
	}

	void ControlsPanel(Control root)
	{
		var p = UiKit.Panel(UiKit.Sign(12, 10));
		p.SizeFlagsVertical = Control.SizeFlags.ShrinkEnd;
		root.AddChild(p);
		_controlsPanel = p;
		var grid = new GridContainer { Columns = 2 };
		grid.AddThemeConstantOverride("h_separation", 6);
		grid.AddThemeConstantOverride("v_separation", 4);
		p.AddChild(grid);
		(TextureButton, Label?) Btn(string colour, string icon, Action act, string? tag = null)
		{
			var holder = new Control { CustomMinimumSize = new Vector2(52, 52) };
			var b = UiKit.Disc(colour, icon, 50);
			b.Pressed += act;
			holder.AddChild(b);
			Label? l = null;
			if (tag != null)
			{
				var t = UiKit.Panel(UiKit.Tag());
				t.Position = new Vector2(30, 34);
				t.Scale = Vector2.One * 0.8f;
				l = UiKit.Text(tag, 11, UiKit.InkStrong, "title", 600);
				t.AddChild(l);
				holder.AddChild(t);
			}
			grid.AddChild(holder);
			return (b, l);
		}
		_speedTag = Btn("peach", "speed", () => Faster?.Invoke(), "1x").Item2!;
		_rewindTag = Btn("moss", "rewind", () => Rewind?.Invoke(), "3").Item2!;
		Btn("lilac", "restart", () => Restart?.Invoke());
		Btn("rose", "nuke", () => Nuke?.Invoke());
		Hover(p);
	}

	void Hint(Control root, string hint)
	{
		_hintBox = UiKit.Panel(UiKit.Pill("cream", 44, 26, 8));
		_hintBox.SetAnchorsPreset(Control.LayoutPreset.Center);
		_hintBox.GrowHorizontal = Control.GrowDirection.Both;
		_hintBox.OffsetTop = -10;
		_hintBox.CustomMinimumSize = new Vector2(600, 0);
		_hintBox.MouseFilter = Control.MouseFilterEnum.Ignore;
		_hasHint = hint.Trim() != "";
		_hint = UiKit.Text(hint, 15, UiKit.InkStrong, "body", 700);
		_hint.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		_hint.HorizontalAlignment = HorizontalAlignment.Center;
		_hint.CustomMinimumSize = new Vector2(560, 0);
		_hintBox.AddChild(_hint);
		root.AddChild(_hintBox);
	}

	void LetOutButton(Control root)
	{
		var b = new Button { Text = " Let them out", Icon = UiKit.Sprite("icon_play", 30f / 256f), FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand };
		var box = UiKit.Pill("moss", 56, 30, 6);
		b.AddThemeStyleboxOverride("normal", box);
		b.AddThemeStyleboxOverride("hover", box);
		b.AddThemeStyleboxOverride("pressed", box);
		b.AddThemeFontOverride("font", UiKit.Font("title", 600));
		b.AddThemeFontSizeOverride("font_size", 26);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) b.AddThemeColorOverride(k, UiKit.Cream);
		b.SetAnchorsPreset(Control.LayoutPreset.Center);
		b.GrowHorizontal = Control.GrowDirection.Both;
		b.OffsetTop = 203;
		b.OffsetBottom = 259;
		b.OffsetLeft = -180;
		b.OffsetRight = 183;
		b.Pressed += () => LetOut?.Invoke();
		root.AddChild(b);
		_letOut = b;
		Hover(b);
	}

	/** Pointer over the HUD: the world below doesn't take the click. */
	void Hover(Control c)
	{
		_pieces.Add(c);
		c.MouseEntered += () => Hovering = true;
		c.MouseExited += () => Hovering = false;
	}

	static string Clock(int t)
	{
		return $"{t / 60}:{t % 60:00}";
	}

	/** Show the level's hint for a while (a few seconds; 0: until hidden). */
	public void ShowHint(float now, float seconds) => _hintUntil = seconds > 0 ? now + seconds : float.MaxValue;
	public void HideHint() => _hintUntil = 0;

	// What's on show, so a frame where nothing changed formats no text (no garbage a frame).
	int _shownSecond = -1, _shownPar = -1, _shownSaved = -1, _shownOut = -1, _shownRate = -1, _shownSpeed = -1, _shownRewinds = -1;
	string _shownLevel = "", _shownPicked = "";
	bool? _shownPlay;
	readonly Dictionary<string, int> _shownLeft = [];
	Texture2D? _headHome, _headGhost, _iconPlay, _iconPause;

	public void Refresh(HudState s, float now = 0)
	{
		if (_shownLevel != s.Level) _title.Text = _shownLevel = s.Level;
		if ((int)MathF.Floor(s.Seconds) != _shownSecond) _clock.Text = Clock(_shownSecond = (int)MathF.Floor(s.Seconds));
		if ((int)MathF.Floor(s.Par) != _shownPar) _par.Text = $"par {Clock(_shownPar = (int)MathF.Floor(s.Par))}";
		if (s.Saved != _shownSaved)
		{
			_shownSaved = s.Saved;
			_home.Text = $"{s.Saved} of {s.Quota} home";
			_headHome ??= UiKit.Sprite("head_home", 34f / 256f);
			_headGhost ??= UiKit.Sprite("head_ghost", 34f / 256f);
			for (var i = 0; i < _headPics.Count; i++) _headPics[i].Texture = i < s.Saved ? _headHome : _headGhost;
		}
		if (s.Out != _shownOut) _out.Text = $"{_shownOut = s.Out}/{s.Total} out";
		if (s.Rate != _shownRate) _rate.Text = (_shownRate = s.Rate).ToString();
		if (_shownPicked != s.Picked)
		{
			_shownPicked = s.Picked;
			foreach (var (skill, ring) in _rings) ring.Visible = skill == s.Picked;
		}
		foreach (var (skill, left) in s.Skills)
			if (_skills.TryGetValue(skill, out var e) && (!_shownLeft.TryGetValue(skill, out var was) || was != left))
			{
				_shownLeft[skill] = left;
				e.n.Text = left.ToString();
				e.b.Modulate = left > 0 ? Colors.White : new Color(1, 1, 1, 0.55f);
			}
		Waiting = s.Waiting;
		_letOut.Visible = s.Waiting && !HoldLetOut;
		var play = s.Waiting || s.Paused;
		if (_shownPlay != play)
		{
			_shownPlay = play;
			_iconPlay ??= UiKit.IconFor(_play, "play");
			_iconPause ??= UiKit.IconFor(_play, "pause");
			UiKit.SetIcon(_play, play ? _iconPlay : _iconPause);
		}
		if (s.Speed != _shownSpeed) _speedTag.Text = $"{_shownSpeed = s.Speed}x";
		if (s.Rewinds != _shownRewinds) _rewindTag.Text = (_shownRewinds = s.Rewinds).ToString();
		// (Settings › Gameplay › Tips off: no hint.)
		_hintBox.Visible = !Quiet && Settings.Current.Gameplay.Hints && (s.Waiting || now < _hintUntil) && _hasHint;
	}
}
