using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/** How the sign's clock speaks of par (play/texts.ts parText): not at all, "★ by 0:45", or "par 0:45". */
public enum ParWords { None, Star, Par }

/** What the HUD shows, refreshed every frame by the play session. */
public sealed class HudState
{
	public string World = Words.T($"world.{Driftlings.World.WorldTheme.Current.Id}.name").ToUpperInvariant();
	public string Level = "";
	public float Seconds;
	public float Par;
	public int Saved, Quota, Out, Total, Lost;
	/** How the clock speaks of par. */
	public ParWords ParWords = ParWords.Par;
	/** The first press of nuke: a second one sets it off. */
	public bool NukeArmed;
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
		// (What follows the world goes under the HUD's own pieces.)
		h.Marks = HudMarks.Build(root);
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
		h.Plaque(root);
		h.BannerPill(root);
		h.HowChip(root);
		h.MarkerTipPill(root);
		h.Relabel();
		h.Refresh(s);
		h.Fit();
		h.GetViewport().SizeChanged += h.Fit;
		Words.Changed += h.Relabel;
		Settings.Changed += h.OnSettings;
		return h;
	}

	public override void _ExitTree()
	{
		Words.Changed -= Relabel;
		Settings.Changed -= OnSettings;
	}

	/** The badges and counts over the world (the cursor's skill, the target's, fuses, what each carries). */
	public HudMarks Marks { get; private set; } = null!;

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
		// The level's hint, whenever it's wanted: a click on the sign's name says it again.
		names.MouseFilter = Control.MouseFilterEnum.Stop;
		names.GuiInput += e =>
		{
			if (e is not InputEventMouseButton { ButtonIndex: MouseButton.Left, Pressed: true } || !_hasHint) return;
			names.AcceptEvent();
			Say(_levelHint, _lastNow, 9);
		};
		_names = names;
		top.AddChild(names);
		var clockBox = UiKit.Panel(UiKit.Tag());
		var cv = new VBoxContainer();
		cv.AddThemeConstantOverride("separation", -6);
		_clock = UiKit.Text("0:00", 19, UiKit.InkStrong, "title", 600);
		_clock.HorizontalAlignment = HorizontalAlignment.Center;
		_par = UiKit.Text("", 10, UiKit.InkSoft, "body", 700);
		_par.HorizontalAlignment = HorizontalAlignment.Center;
		cv.AddChild(_clock);
		// Par: "★ by 0:45" in the first levels (a star to aim for), else "par 0:45".
		var parRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = Control.MouseFilterEnum.Ignore };
		parRow.AddThemeConstantOverride("separation", 2);
		_star = new TextureRect
		{
			Texture = GD.Load<Texture2D>("res://ui/star_on.png"), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
			CustomMinimumSize = new Vector2(11, 11), MouseFilter = Control.MouseFilterEnum.Ignore, SizeFlagsVertical = Control.SizeFlags.ShrinkCenter, Visible = false,
		};
		parRow.AddChild(_star);
		parRow.AddChild(_par);
		cv.AddChild(parRow);
		clockBox.AddChild(cv);
		clockBox.SizeFlagsVertical = Control.SizeFlags.ShrinkBegin;
		top.AddChild(clockBox);
		v.AddChild(top);
		_heads = new HBoxContainer();
		_heads.AddThemeConstantOverride("separation", 4);
		v.AddChild(_heads);
		// One row of at most ten heads; with a bigger quota each head is a share of it.
		var heads = Math.Min(10, s.Quota);
		_headShare = s.Quota / (float)Math.Max(1, heads);
		for (var i = 0; i < heads; i++)
		{
			var p = UiKit.Picture("head_ghost", 34);
			_heads.AddChild(p);
			_headPics.Add(p);
		}
		var foot = new HBoxContainer();
		foot.AddThemeConstantOverride("separation", 6);
		_home = UiKit.Text("", 14, UiKit.Ink, "title", 600);
		// Once the quota's met, a tick (and how many more than needed).
		_ok = UiKit.Text("", 14, UiKit.Ok, "title", 600);
		_ok.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		_out = UiKit.Text("", 12, UiKit.InkSoft, "body", 800);
		foot.AddChild(_home);
		foot.AddChild(_ok);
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
		home.Pressed += () => Home?.Invoke();
		row.AddChild(home);
		_topDiscs.AddRange([gear, map, _play, home]);
		(_gear, _map, _homeDisc) = (gear, map, home);
		Hover(shelf);
	}

	bool Waiting = true;

	/** Each skill's felt colour (ui/kit.ts SKILL_FELT: the shelf's discs, the link markers). */
	public static readonly Dictionary<string, string> Felt = new()
	{
		["guide"] = "peach", ["builder"] = "sage", ["basher"] = "rose", ["digger"] = "sky", ["floater"] = "teal", ["climber"] = "butter",
		["bomber"] = "pink", ["wisp"] = "slate", ["lantern"] = "coral", ["prism"] = "lilac", ["kite"] = "cobalt", ["raft"] = "moss",
	};
	/** The colour-blind-safe set (ui/kit.ts SKILL_FELT_SAFE): kept apart by lightness too. */
	public static readonly Dictionary<string, string> FeltSafe = new()
	{
		["guide"] = "butter", ["builder"] = "peach", ["basher"] = "pink", ["digger"] = "sky", ["floater"] = "teal", ["climber"] = "stone",
		["bomber"] = "coral", ["wisp"] = "lilac", ["lantern"] = "gold", ["prism"] = "slate", ["kite"] = "peach", ["raft"] = "sky",
	};
	/** Each felt's colour (ui/kit.ts FELT_HEX), for rings and badges. */
	static readonly Dictionary<string, Color> FeltHex = new()
	{
		["cream"] = new("#f9e6c8"), ["sage"] = new("#86cc3e"), ["moss"] = new("#3f9a22"), ["rose"] = new("#ff5d7a"), ["pink"] = new("#ff6fc4"),
		["sky"] = new("#3eabff"), ["lilac"] = new("#a65cf2"), ["butter"] = new("#ffcc22"), ["peach"] = new("#ff9a45"), ["coral"] = new("#ff5638"),
		["teal"] = new("#14c9b8"), ["stone"] = new("#e6d0ae"), ["slate"] = new("#6c78f0"), ["gold"] = new("#ffbe12"), ["cobalt"] = new("#2f66e0"),
	};
	/** The shelf's order (hud/lanternHud.ts ORDER): the skills a level has, in this order. */
	public static readonly string[] Order = ["guide", "builder", "basher", "digger", "floater", "bomber", "climber", "wisp", "lantern", "prism", "kite", "raft"];
	/** A skill's felt, in the player's colour set (Settings › Accessibility › Colour-safe). */
	public static string FeltOf(string skill) => (Settings.Current.Access.ColorSafe ? FeltSafe : Felt).GetValueOrDefault(skill, "peach");
	/** A skill's colour (the hover ring, in its felt's). */
	public static Color ColourOf(string skill) => FeltHex.GetValueOrDefault(FeltOf(skill), Colors.White);
	readonly Dictionary<string, TextureRect> _rings = [];
	/** Each skill's "?" (How it works at that skill) and its key cap (shown under the pointer). */
	readonly Dictionary<string, (TextureButton how, Control key, Label keyText)> _extras = [];
	float _discSize;
	/** "How it works" for a skill: a long press or a right click on its disc, or its "?". */
	public event Action<string>? SkillInfo;
	/** A disc held down half a second opens How it works (and the press then doesn't pick it too). */
	Timer _hold = null!;
	string _holdSkill = "";
	bool _longPressed;

	void SkillShelf(Control root, HudState s)
	{
		var shelf = UiKit.Panel(UiKit.Sign(16, 12));
		shelf.SizeFlagsVertical = Control.SizeFlags.ShrinkEnd;
		root.AddChild(shelf);
		_skillPanel = shelf;
		_hold = new Timer { OneShot = true, WaitTime = 0.5 };
		_hold.Timeout += () =>
		{
			_longPressed = true;
			SkillInfo?.Invoke(_holdSkill);
		};
		AddChild(_hold);
		// One skill gets the big disc; more share the shelf.
		var big = s.Skills.Count <= 2;
		float ringSize = big ? 112 : 84, discSize = big ? 92 : 70;
		_discSize = discSize;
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
			var b = UiKit.Disc(FeltOf(skill), skill, discSize);
			b.Position = new Vector2((ringSize - discSize) / 2, (ringSize - discSize) / 2);
			b.Pressed += () =>
			{
				if (_longPressed) _longPressed = false;
				else PickSkill?.Invoke(skill);
			};
			b.ButtonDown += () =>
			{
				_longPressed = false;
				_holdSkill = skill;
				_hold.Start();
			};
			b.ButtonUp += () => _hold.Stop();
			// A right click: how the skill works.
			b.GuiInput += e =>
			{
				if (e is not InputEventMouseButton { ButtonIndex: MouseButton.Right, Pressed: true }) return;
				_hold.Stop();
				b.AcceptEvent();
				SkillInfo?.Invoke(skill);
			};
			ring.AddChild(b);
			// Its number key at the top left, while the pointer's on it (a touch screen has none).
			var key = new PanelContainer { MouseFilter = Control.MouseFilterEnum.Ignore, Visible = false, Position = b.Position + new Vector2(-2, -2) };
			key.AddThemeStyleboxOverride("panel", new StyleBoxFlat
			{
				BgColor = new Color("#ead2a8"), CornerRadiusTopLeft = 6, CornerRadiusTopRight = 6, CornerRadiusBottomLeft = 6, CornerRadiusBottomRight = 6,
				BorderColor = new Color(110 / 255f, 80 / 255f, 45 / 255f, 0.3f), BorderWidthBottom = 2,
				ShadowColor = new Color(60 / 255f, 35 / 255f, 20 / 255f, 0.35f), ShadowSize = 2, ShadowOffset = new Vector2(0, 1),
				ContentMarginLeft = 5, ContentMarginRight = 5,
			});
			var keyText = UiKit.Text("", 12, UiKit.Ink2, "body", 800);
			keyText.HorizontalAlignment = HorizontalAlignment.Center;
			keyText.VerticalAlignment = VerticalAlignment.Center;
			keyText.CustomMinimumSize = new Vector2(10, 20);
			key.AddChild(keyText);
			ring.AddChild(key);
			// The little "?" on the disc: its live demo (How it works, open at this skill).
			var hs = Words.Touch ? 30f : MathF.Max(24, discSize * 0.3f);
			var how = new TextureButton
			{
				TextureNormal = UiKit.Sprite("disc_cream", hs / 256f), IgnoreTextureSize = true, StretchMode = TextureButton.StretchModeEnum.KeepAspectCentered,
				CustomMinimumSize = new Vector2(hs, hs), Size = new Vector2(hs, hs), FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand,
				Position = b.Position + new Vector2(discSize * 1.06f - hs, -discSize * 0.04f),
				Modulate = new Color(1, 1, 1, Words.Touch ? 0.85f : 0.72f),
			};
			var q = UiKit.Text("?", (int)MathF.Max(13, discSize * 0.16f + 2), UiKit.InkStrong, "title", 700);
			q.SetAnchorsPreset(Control.LayoutPreset.FullRect);
			q.HorizontalAlignment = HorizontalAlignment.Center;
			q.VerticalAlignment = VerticalAlignment.Center;
			how.AddChild(q);
			how.Pressed += () =>
			{
				Audio.Sound.Me?.Sfx("uiClick");
				SkillInfo?.Invoke(skill);
			};
			ring.AddChild(how);
			void Lit(bool on)
			{
				how.Modulate = new Color(1, 1, 1, on ? 1 : Words.Touch ? 0.85f : 0.72f);
				key.Visible = on && !Words.Touch;
			}
			b.MouseEntered += () => Lit(true);
			b.MouseExited += () =>
			{
				Lit(false);
				_hold.Stop();
			};
			how.MouseEntered += () => Lit(true);
			how.MouseExited += () => Lit(false);
			_extras[skill] = (how, key, keyText);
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
		_releaseCap = UiKit.Text("", 8, UiKit.InkSoft, "body", 800);
		_releaseCap.HorizontalAlignment = HorizontalAlignment.Center;
		kv.AddChild(_rate);
		kv.AddChild(_releaseCap);
		knob.AddChild(kv);
		row.AddChild(knob);
		var plus = UiKit.Disc("stone", "plus", 40);
		plus.Pressed += () => Quicker?.Invoke();
		row.AddChild(plus);
		(_minus, _plus, _knob) = (minus, plus, knob);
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
			// (Nuke's first press lights it: a glow round it until the second, or until it cools.)
			if (icon == "nuke")
			{
				_nukeGlow = UiKit.Picture("ring_gold", 66);
				_nukeGlow.Position = new Vector2(-8, -8);
				_nukeGlow.Visible = false;
				holder.AddChild(_nukeGlow);
			}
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
		var (speed, speedTag) = Btn("peach", "speed", () => Faster?.Invoke(), "1x");
		var (rewind, rewindTag) = Btn("moss", "rewind", () => Rewind?.Invoke(), "3");
		(_speed, _speedTag, _rewind, _rewindTag) = (speed, speedTag!, rewind, rewindTag!);
		_restart = Btn("lilac", "restart", () => Restart?.Invoke()).Item1;
		_nuke = Btn("rose", "nuke", () => Nuke?.Invoke()).Item1;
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
		_levelHint = hint;
		_hint = UiKit.Text(hint, 15, UiKit.InkStrong, "body", 700);
		_hint.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		_hint.HorizontalAlignment = HorizontalAlignment.Center;
		_hint.CustomMinimumSize = new Vector2(560, 0);
		_hintBox.AddChild(_hint);
		root.AddChild(_hintBox);
	}

	void LetOutButton(Control root)
	{
		var b = new Button { Icon = UiKit.Sprite("icon_play", 30f / 256f), FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand };
		var box = UiKit.Pill("moss", 56, 30, 6);
		b.AddThemeStyleboxOverride("normal", box);
		b.AddThemeStyleboxOverride("hover", box);
		b.AddThemeStyleboxOverride("pressed", box);
		b.AddThemeFontOverride("font", UiKit.Font("title", 600));
		b.AddThemeFontSizeOverride("font_size", 26);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) b.AddThemeColorOverride(k, UiKit.Cream);
		// (Placed over the shelf each frame: see Column.)
		b.CustomMinimumSize = new Vector2(363, 56);
		b.Pressed += () => LetOut?.Invoke();
		root.AddChild(b);
		_letOut = _letOutButton = b;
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

	/** The level's hint in another language (the sign's name says it again, and its tooltip). */
	public void Retitle(string hint)
	{
		_levelHint = hint;
		_hasHint = hint.Trim() != "";
		_shownHint = null;
		_names.TooltipText = _hasHint ? hint : "";
		_names.MouseDefaultCursorShape = _hasHint ? Control.CursorShape.Help : Control.CursorShape.Arrow;
	}

	// ─── Words said for a moment (hud/lanternHud.ts hint(), banner(), status()) ───

	string _levelHint = "", _sayText = "";
	float _sayUntil = -1, _lastNow, _quietSince = -1;
	(string text, float seconds)? _next;
	string? _shownHint;

	/**
	 * Say `text` in the hint pill for `seconds` (a warning, the tide's rule, the level's hint again).
	 * With `after`, whatever it's saying has its say first: this follows once it's gone.
	 */
	public void Say(string text, float now, float seconds, bool after = false)
	{
		if (after && _shownHint != null)
		{
			_next = (text, seconds);
			return;
		}
		_next = null;
		_sayText = text;
		_sayUntil = now + seconds;
	}

	PanelContainer _banner = null!;
	Label _bannerText = null!;
	float _bannerAt = -9;

	void BannerPill(Control root)
	{
		_banner = UiKit.Panel(UiKit.Pill("butter", 58, 26, 6));
		_banner.MouseFilter = Control.MouseFilterEnum.Ignore;
		_banner.Visible = false;
		_bannerText = UiKit.Text("", 30, UiKit.InkStrong, "title", 600);
		_bannerText.HorizontalAlignment = HorizontalAlignment.Center;
		_banner.AddChild(_bannerText);
		root.AddChild(_banner);
	}

	/** A word of cheer in the middle of the screen, for a moment: a new one takes the place of the last. */
	public void Banner(string text)
	{
		_bannerText.Text = text;
		_banner.ResetSize();
		_banner.PivotOffset = _banner.Size / 2;
		_bannerAt = _lastNow;
		_banner.Visible = true;
	}

	/** The banner's flight (lh-banner): it springs up tilted, hangs, and lifts away fading. */
	void FlyBanner(float now)
	{
		if (!_banner.Visible) return;
		var p = (now - _bannerAt) / 2.3f;
		if (p >= 1 || p < 0)
		{
			_banner.Visible = false;
			return;
		}
		float scale, tilt, lift, alpha;
		if (p < 0.15f)
		{
			var k = p / 0.15f;
			// (An overshoot, as cubic-bezier(0.3, 1.5, 0.5, 1) has.)
			var e = 1 + 2.2f * MathF.Pow(k - 1, 3) + 1.2f * MathF.Pow(k - 1, 2);
			(scale, tilt, lift, alpha) = (0.6f + 0.45f * e, -4 + 2 * e, 0.3f + 0.2f * e, k);
		}
		else
		{
			var k = (p - 0.15f) / 0.85f;
			(scale, tilt, lift, alpha) = (1.05f - 0.1f * k, -2, 0.5f + 0.2f * k, p < 0.8f ? 1 : 1 - (p - 0.8f) / 0.2f);
		}
		if (Settings.Current.Access.ReduceMotion) (scale, tilt, lift) = (1, -2, 0.5f);
		var view = GetViewport().GetVisibleRect().Size;
		var size = _banner.Size;
		_banner.Scale = new Vector2(scale, scale);
		_banner.RotationDegrees = tilt;
		_banner.Position = new Vector2(view.X / 2 - size.X / 2, view.Y * 0.32f - size.Y * lift);
		_banner.Modulate = new Color(1, 1, 1, alpha);
	}

	PanelContainer _plaque = null!;
	Label _plaqueText = null!;
	StyleBoxTexture _plaqueCream = null!, _plaqueSage = null!, _plaqueRose = null!;
	string? _plaqueWant, _plaqueShown;
	int _plaqueTone = 9;
	float _plaqueAlpha;

	void Plaque(Control root)
	{
		(_plaqueCream, _plaqueSage, _plaqueRose) = (UiKit.Pill("cream", 44, 18, 7), UiKit.Pill("sage", 44, 18, 7), UiKit.Pill("rose", 44, 18, 7));
		_plaque = UiKit.Panel(_plaqueCream);
		_plaque.MouseFilter = Control.MouseFilterEnum.Ignore;
		_plaque.Modulate = new Color(1, 1, 1, 0);
		_plaque.Visible = false;
		_plaqueText = UiKit.Text("", 17, UiKit.InkStrong, "title", 600);
		_plaqueText.AddThemeConstantOverride("shadow_offset_y", 1);
		_plaque.AddChild(_plaqueText);
		root.AddChild(_plaque);
	}

	/**
	 * One line of guidance above the shelf: what the skill in hand will do, or why it can't (`tone`
	 * 1: it will, on sage felt; -1: it can't, on rose; 0: a how-to, on cream). Null: none.
	 * (Pass the same string while nothing changes: it's compared by reference.)
	 */
	public void Status(string? text, int tone)
	{
		_plaqueWant = text;
		if (text == null || (ReferenceEquals(text, _plaqueShown) && tone == _plaqueTone)) return;
		_plaqueShown = text;
		if (tone != _plaqueTone)
		{
			_plaqueTone = tone;
			_plaque.AddThemeStyleboxOverride("panel", tone < 0 ? _plaqueRose : tone > 0 ? _plaqueSage : _plaqueCream);
			_plaqueText.AddThemeColorOverride("font_color", tone == 0 ? UiKit.InkStrong : Colors.White);
			_plaqueText.AddThemeColorOverride("font_shadow_color", tone < 0 ? new Color(110 / 255f, 30 / 255f, 30 / 255f, 0.55f) : tone > 0 ? new Color(30 / 255f, 70 / 255f, 20 / 255f, 0.55f) : new Color(0, 0, 0, 0));
		}
		_plaqueText.Text = text;
		// One line, as wide as the screen allows (an ellipsis past that).
		_plaqueText.TextOverrunBehavior = TextServer.OverrunBehavior.NoTrimming;
		_plaqueText.CustomMinimumSize = Vector2.Zero;
		_plaque.ResetSize();
		var room = GetViewport().GetVisibleRect().Size.X - 32;
		if (_plaque.Size.X > room)
		{
			_plaqueText.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
			_plaqueText.CustomMinimumSize = new Vector2(room - 32, 0);
			_plaque.ResetSize();
		}
	}

	/**
	 * What stands over the shelf (the web's `.shelf .over`), from the shelf up: "Let them out", then
	 * the line of guidance (fading in and out in 0.25 s), and the hint pill no lower than either.
	 * Over the shelf is over whichever of the HUD's bottom pieces is under them (upright, the release
	 * and play rows as well where they reach), so nothing stands on another at any size.
	 */
	void Column(float dt)
	{
		var want = _plaqueWant != null ? 1f : 0f;
		_plaqueAlpha = want > _plaqueAlpha ? MathF.Min(want, _plaqueAlpha + dt / 0.25f) : MathF.Max(want, _plaqueAlpha - dt / 0.25f);
		_plaque.Visible = _plaqueAlpha > 0;
		if (_plaque.Visible) _plaque.Modulate = new Color(1, 1, 1, _plaqueAlpha);
		var view = GetViewport().GetVisibleRect().Size;
		var shelf = _skillPanel.GetGlobalRect();
		var cx = shelf.GetCenter().X;
		var half = MathF.Max(MathF.Max(_letOut.Visible ? _letOut.Size.X : 0, _plaque.Visible ? _plaque.Size.X : 0), _howChip.Visible ? _howChip.Size.X : 0) / 2;
		var top = shelf.Position.Y;
		Span<Rect2> sides = [_ratePanel.GetGlobalRect(), _controlsPanel.GetGlobalRect()];
		foreach (var r in sides)
			if (r.Size.X > 0 && r.Position.X < cx + half && r.End.X > cx - half) top = MathF.Min(top, r.Position.Y);
		top -= 10;
		float X(float w) => Math.Clamp(cx - w / 2, 16, MathF.Max(16, view.X - 16 - w));
		if (_letOut.Visible)
		{
			var size = _letOut.Size;
			_letOut.Position = new Vector2(X(size.X), top - size.Y);
			top -= size.Y + 8;
		}
		if (_howChip.Visible)
		{
			var size = _howChip.Size;
			_howChip.Position = new Vector2(X(size.X), top - size.Y);
			top -= size.Y + 8;
		}
		if (_plaque.Visible)
		{
			var size = _plaque.Size;
			_plaque.Position = new Vector2(X(size.X), top - size.Y);
			top -= size.Y + 8;
		}
		if (_hintBox.Visible)
		{
			// (In the middle of the screen, as it was, unless that's lower than what's over the shelf.)
			var size = _hintBox.Size;
			_hintBox.Position = new Vector2(view.X / 2 - size.X / 2, MathF.Min(view.Y / 2 - 10, top - 2 - size.Y));
		}
	}

	// ─── Words in the player's language, and the keys as they have them ───

	Control _names = null!, _knob = null!;
	TextureRect _star = null!, _nukeGlow = null!;
	Label _ok = null!, _releaseCap = null!;
	TextureButton _gear = null!, _map = null!, _homeDisc = null!, _minus = null!, _plus = null!, _speed = null!, _rewind = null!, _restart = null!, _nuke = null!;
	Button _letOutButton = null!;
	float _headShare = 1;
	bool _colourSafe = Settings.Current.Access.ColorSafe;

	/** How a key reads on a keycap (named keys in the player's language). */
	static string KeyCap(string k) => k switch
	{
		" " => Words.T("settings.k.space"),
		"escape" => Words.T("settings.k.esc"),
		"enter" => Words.T("settings.k.enter"),
		"tab" => Words.T("settings.k.tab"),
		"-" => "−",
		"=" => "+",
		"up" => "↑",
		"down" => "↓",
		"left" => "←",
		"right" => "→",
		"" => "",
		_ => k.Length == 1 ? k.ToUpperInvariant() : char.ToUpperInvariant(k[0]) + k[1..],
	};

	/**
	 * A button's words with the key Settings › Controls has for `action` (the tables name the
	 * default, `shown`, in brackets at the end: "Fast forward (F)").
	 */
	static string WithKey(string words, string action, string shown)
	{
		var cap = KeyCap(Settings.Current.Controls.Keys.GetValueOrDefault(action, ""));
		if (cap == "" || cap == shown) return words;
		var open = words.LastIndexOf('(');
		var at = words.LastIndexOf(shown, StringComparison.Ordinal);
		return open < 0 || at < open ? words : words[..at] + cap + words[(at + shown.Length)..];
	}

	/** Every word on the HUD again (a new language, a key rebound), and what each button says on hover. */
	void Relabel()
	{
		_gear.TooltipText = Words.T("hud.settings");
		_map.TooltipText = Words.T("hud.map");
		_homeDisc.TooltipText = Words.T("hud.home");
		_knob.TooltipText = WithKey(WithKey(Words.T("hud.rate"), "rateDown", "−"), "rateUp", "+");
		_minus.TooltipText = Words.T("hud.slower");
		_plus.TooltipText = Words.T("hud.faster");
		_speed.TooltipText = WithKey(Words.T("hud.speed"), "speed", "F");
		_rewind.TooltipText = WithKey(Words.T("hud.rewind"), "rewind", "Z");
		_restart.TooltipText = WithKey(Words.T("hud.restart"), "restart", "R");
		_nuke.TooltipText = WithKey(Words.T("hud.nuke"), "nuke", "N");
		_releaseCap.Text = Words.T("hud.release").ToUpperInvariant();
		_howText.Text = _howChip.TooltipText = Words.T("how.chip");
		_letOutButton.Text = " " + Words.T("ready.go");
		var i = 0;
		foreach (var (skill, (b, _)) in _skills)
		{
			i++;
			var key = KeyCap(Settings.Current.Controls.Keys.GetValueOrDefault($"skill{i}", ""));
			var title = Words.T($"skill.{skill}.title");
			b.TooltipText = key != "" ? $"{title} ({key})" : title;
			if (_extras.TryGetValue(skill, out var x))
			{
				x.how.TooltipText = Words.T("how.skill", ("name", Words.T($"skill.{skill}.name")));
				x.keyText.Text = key;
			}
		}
		Retitle(_levelHint);
		// (The counts and the clock are said again on the next refresh.)
		_shownSaved = _shownOut = _shownLost = _shownParState = -1;
		_shownPlay = null;
	}

	/** Settings changed: the skills' felts (colour-safe or not), and the keys the buttons name. */
	void OnSettings(Settings s)
	{
		if (s.Access.ColorSafe != _colourSafe)
		{
			_colourSafe = s.Access.ColorSafe;
			foreach (var (skill, (b, _)) in _skills) b.TextureNormal = UiKit.Sprite($"disc_{FeltOf(skill)}", _discSize / 256f);
			Marks.Recolour();
		}
		Relabel();
	}

	// What's on show, so a frame where nothing changed formats no text (no garbage a frame).
	int _shownSecond = -1, _shownPar = -1, _shownParState = -1, _shownSaved = -1, _shownOut = -1, _shownLost = -1, _shownRate = -1, _shownSpeed = -1, _shownRewinds = -1;
	string _shownLevel = "", _shownPicked = "";
	bool? _shownPlay, _shownNuke;
	readonly Dictionary<string, int> _shownLeft = [];
	Texture2D? _headHome, _headGhost, _iconPlay, _iconPause;

	public void Refresh(HudState s, float now = 0)
	{
		var dt = Math.Clamp(now - _lastNow, 0, 0.25f);
		_lastNow = now;
		if (_shownLevel != s.Level) _title.Text = _shownLevel = s.Level;
		if ((int)MathF.Floor(s.Seconds) != _shownSecond) _clock.Text = Clock(_shownSecond = (int)MathF.Floor(s.Seconds));
		// Cozy: the clock counts up toward par (for the stars) and never runs out. Nothing's said of
		// par while they wait at the portal, and once it's passed the clock says there's no rush.
		var parState = s.ParWords == ParWords.None || s.Waiting || s.Par <= 0 ? 0 : s.Seconds <= s.Par ? 1 : 2;
		if (parState != _shownParState || (int)MathF.Floor(s.Par) != _shownPar)
		{
			_shownParState = parState;
			var time = Clock(_shownPar = (int)MathF.Floor(s.Par));
			_par.Text = parState == 0 ? "" : parState == 2 ? Words.T("hud.noRush") : s.ParWords == ParWords.Star ? Words.T("hud.starBy", ("time", time)) : Words.T("hud.par", ("time", time));
			_star.Visible = parState == 1 && s.ParWords == ParWords.Star;
		}
		if (s.Saved != _shownSaved || s.Out != _shownOut || s.Lost != _shownLost)
		{
			(_shownSaved, _shownOut, _shownLost) = (s.Saved, s.Out, s.Lost);
			_home.Text = Words.Plain(Words.T("hud.count", ("n", s.Saved), ("quota", s.Quota)));
			var extra = s.Saved - s.Quota;
			_ok.Text = extra > 0 ? $"✓ +{extra}" : extra == 0 ? "✓" : "";
			var sub = s.Out < s.Total ? Words.T("hud.out", ("n", s.Out), ("total", s.Total)) : Words.T("hud.allOut");
			_out.Text = s.Lost > 0 ? $"{sub} · {Words.T("hud.lost", ("n", s.Lost))}" : sub;
			_headHome ??= UiKit.Sprite("head_home", 34f / 256f);
			_headGhost ??= UiKit.Sprite("head_ghost", 34f / 256f);
			var lit = (int)MathF.Floor(s.Saved / _headShare + 1e-4f);
			for (var i = 0; i < _headPics.Count; i++) _headPics[i].Texture = i < lit ? _headHome : _headGhost;
		}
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
			_play.TooltipText = Words.T(play ? "hud.play" : "hud.pause");
		}
		if (s.Speed != _shownSpeed) _speedTag.Text = $"{_shownSpeed = s.Speed}x";
		if (s.Rewinds != _shownRewinds) _rewindTag.Text = (_shownRewinds = s.Rewinds).ToString();
		if (_shownNuke != s.NukeArmed)
		{
			_shownNuke = s.NukeArmed;
			_nukeGlow.Visible = s.NukeArmed;
			_nuke.SelfModulate = s.NukeArmed ? new Color(1.18f, 1.06f, 0.92f) : Colors.White;
		}
		// The hint pill: a word said for a moment, else the level's own hint while it's up; a word
		// waiting its turn follows a moment after the pill has gone.
		var text = now < _sayUntil ? _sayText : !Quiet && (s.Waiting || now < _hintUntil) && _hasHint && Settings.Current.Gameplay.Hints ? _levelHint : null;
		if (text == null && _next is { } next)
		{
			if (_quietSince < 0) _quietSince = now;
			if (now - _quietSince >= 1.1f)
			{
				Say(next.text, now, next.seconds);
				text = _sayText;
			}
		}
		if (text != null) _quietSince = -1;
		if (!ReferenceEquals(text, _shownHint))
		{
			_shownHint = text;
			if (text != null) _hint.Text = text;
		}
		_hintBox.Visible = text != null;
		Column(dt);
		FlyBanner(now);
	}
}
