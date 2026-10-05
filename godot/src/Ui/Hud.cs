using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/** What the HUD shows, refreshed every frame by the play session. */
public sealed class HudState
{
	public string World = "THE MEADOW";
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
	public event Action? LetOut, Pause, Faster, Restart, Nuke, Slower, Quicker, Rewind;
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
	public bool Hovering { get; private set; }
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
		h.SkillShelf(root, s);
		h.RatePanel(root, s);
		h.ControlsPanel(root);
		h.Hint(root, hint);
		h.LetOutButton(root);
		h.Refresh(s);
		return h;
	}

	void Beam(Control root)
	{
		var beam = new NinePatchRect { Texture = UiKit.Sprite("beam", 62f / 190f), PatchMarginLeft = 32, PatchMarginRight = 32, MouseFilter = Control.MouseFilterEnum.Ignore };
		beam.SetAnchorsPreset(Control.LayoutPreset.TopWide);
		beam.OffsetTop = -18;
		beam.OffsetBottom = 44;
		root.AddChild(beam);
		foreach (var (x, y, right) in new[] { (20f, 40f, false), (645f, 60f, false), (24f, 140f, true) })
		{
			var l = UiKit.Picture("lantern", 64);
			l.Size = new Vector2(40, 66);
			l.CustomMinimumSize = new Vector2(40, 66);
			l.Texture = UiKit.Sprite("lantern", 66f / 390f);
			if (right)
			{
				l.SetAnchorsPreset(Control.LayoutPreset.TopRight);
				l.OffsetLeft = -x - 40;
				l.OffsetRight = -x;
			}
			else l.Position = new Vector2(x, y - 30);
			l.OffsetTop = y - 30;
			root.AddChild(l);
		}
	}

	void SignBoard(Control root, HudState s)
	{
		var sign = UiKit.Panel(UiKit.Sign(20, 14));
		sign.Position = new Vector2(68, 36);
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
	}

	void TopShelf(Control root)
	{
		var shelf = UiKit.Panel(UiKit.Shelf(26, 8));
		shelf.SetAnchorsPreset(Control.LayoutPreset.TopRight);
		shelf.GrowHorizontal = Control.GrowDirection.Begin;
		shelf.OffsetRight = -75;
		shelf.OffsetTop = 50;
		root.AddChild(shelf);
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 4);
		shelf.AddChild(row);
		row.AddChild(UiKit.Disc("cream", "gear", 88));
		row.AddChild(UiKit.Disc("moss", "map", 88));
		_play = UiKit.Disc("sky", "play", 88);
		_play.Pressed += () => (Waiting ? LetOut : Pause)?.Invoke();
		row.AddChild(_play);
		row.AddChild(UiKit.Disc("rose", "home", 88));
		Hover(shelf);
	}

	bool Waiting = true;

	void SkillShelf(Control root, HudState s)
	{
		var shelf = UiKit.Panel(UiKit.Sign(16, 12));
		shelf.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
		shelf.GrowHorizontal = Control.GrowDirection.Both;
		shelf.GrowVertical = Control.GrowDirection.Begin;
		shelf.OffsetBottom = -13;
		shelf.OffsetLeft = 20;
		shelf.OffsetRight = 20;
		root.AddChild(shelf);
		_skillRow = new HBoxContainer();
		_skillRow.AddThemeConstantOverride("separation", 12);
		shelf.AddChild(_skillRow);
		foreach (var (skill, left) in s.Skills)
		{
			var col = new VBoxContainer();
			col.AddThemeConstantOverride("separation", -10);
			var ring = new Control { CustomMinimumSize = new Vector2(112, 112) };
			var glow = UiKit.Picture("ring_gold", 112);
			ring.AddChild(glow);
			var b = UiKit.Disc("peach", skill, 92);
			b.Position = new Vector2(10, 10);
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
		p.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
		p.GrowVertical = Control.GrowDirection.Begin;
		p.OffsetLeft = -270;
		p.OffsetRight = -95;
		p.OffsetBottom = -18;
		root.AddChild(p);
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
		p.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
		p.GrowVertical = Control.GrowDirection.Begin;
		p.OffsetLeft = 135;
		p.OffsetRight = 270;
		p.OffsetBottom = -18;
		root.AddChild(p);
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

	static string Clock(float s)
	{
		var t = (int)MathF.Floor(s);
		return $"{t / 60}:{t % 60:00}";
	}

	/** Show the level's hint for a while (a few seconds; 0: until hidden). */
	public void ShowHint(float now, float seconds) => _hintUntil = seconds > 0 ? now + seconds : float.MaxValue;
	public void HideHint() => _hintUntil = 0;

	public void Refresh(HudState s, float now = 0)
	{
		_title.Text = s.Level;
		_clock.Text = Clock(s.Seconds);
		_par.Text = $"par {Clock(s.Par)}";
		_home.Text = $"{s.Saved} of {s.Quota} home";
		_out.Text = $"{s.Out}/{s.Total} out";
		for (var i = 0; i < _headPics.Count; i++)
		{
			var want = i < s.Saved ? "head_home" : "head_ghost";
			_headPics[i].Texture = UiKit.Sprite(want, 34f / 256f);
		}
		_rate.Text = s.Rate.ToString();
		foreach (var (skill, left) in s.Skills)
			if (_skills.TryGetValue(skill, out var e))
			{
				e.n.Text = left.ToString();
				e.b.Modulate = left > 0 ? Colors.White : new Color(1, 1, 1, 0.55f);
			}
		Waiting = s.Waiting;
		_letOut.Visible = s.Waiting;
		UiKit.SetIcon(_play, s.Waiting || s.Paused ? "play" : "pause");
		_speedTag.Text = $"{s.Speed}x";
		_rewindTag.Text = s.Rewinds.ToString();
		_hintBox.Visible = s.Waiting || now < _hintUntil;
	}
}
