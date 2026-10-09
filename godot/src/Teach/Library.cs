using System;
using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * "How it works" (apps/game/src/v2/teach/library.ts): a felt card listing every skill and mechanic,
 * those met so far with their live demo (the rest greyed until the campaign brings them), opened
 * from the pause menu and the intro card. Side by side on a wide screen (the lessons down the side,
 * the one picked with its demo beside them); stacked on an upright one (the demo on top, the lessons
 * under it). Escape or Enter closes it; up and down go through the lessons met.
 */
public partial class Library : Node
{
	Card _card = null!;
	Teacher _teacher = null!;
	List<Lesson> _lessons = [];
	HashSet<string> _open = [];
	readonly List<Button> _items = [];
	Label _name = null!;
	RichTextLabel _text = null!;
	DemoWindow? _win;
	/** The lessons' list: a finger drags it (a tablet's list), the wheel and its wooden bar still work. */
	DragScroll _scroll = null!;
	GridContainer _grid = null!;
	Control _show = null!, _side = null!;
	Label _count = null!;
	int _picked = -1;
	bool _wide;

	static readonly StyleBoxFlat On = new()
	{
		BgColor = new Color(1, 214 / 255f, 140 / 255f, 0.55f),
		BorderColor = new Color(214 / 255f, 150 / 255f, 70 / 255f, 0.5f),
		BorderWidthLeft = 2, BorderWidthTop = 2, BorderWidthRight = 2, BorderWidthBottom = 2,
		CornerRadiusTopLeft = 14, CornerRadiusTopRight = 14, CornerRadiusBottomLeft = 14, CornerRadiusBottomRight = 14,
	};
	static readonly StyleBoxFlat Hover = new()
	{
		BgColor = new Color(1, 236 / 255f, 200 / 255f, 0.45f),
		CornerRadiusTopLeft = 14, CornerRadiusTopRight = 14, CornerRadiusBottomLeft = 14, CornerRadiusBottomRight = 14,
	};
	static readonly StyleBoxEmpty Plain = new();

	/**
	 * Open it over `parent` (the game pauses under it: the caller's part). `at`: the lesson to open
	 * at; `open`: lessons open whether met or not (the level's own); `under`: a card it covers (hidden
	 * meanwhile). `closed` is heard once it's gone.
	 */
	public static Card Open(Node parent, Teacher teacher, string? at, IEnumerable<string> open, Action closed, Card? under = null)
	{
		var c = Card.Open(parent, Words.T("lib.title"), 900, 9);
		var lib = new Library { Name = "Library", _card = c, _teacher = teacher, _lessons = Lesson.All(), _open = [.. open] };
		c.AddChild(lib);
		lib.Build();
		if (under != null) under.Visible = false;
		c.Button(Words.T("lib.lesson"), "sky", "book", () => Prologue.Go(parent.GetTree()));
		c.Button(Words.T("lib.back"), "gold", "back", () => { }, true);
		c.OnKey(Key.Escape, () => { });
		c.OnKey(Key.Enter, () => { });
		c.Closed += () =>
		{
			if (under != null && IsInstanceValid(under)) under.Visible = true;
			Audio.Sound.Me?.Sfx("uiBack");
			closed();
		};
		// Where to open: the lesson asked for if it's open, else the first that is.
		var start = lib._lessons.FindIndex(l => l.Thing == at && lib.Unlocked(l));
		if (start < 0) start = lib._lessons.FindIndex(lib.Unlocked);
		if (start >= 0) lib.Pick(start, false);
		else lib.Nothing();
		return c;
	}

	bool Unlocked(Lesson l) => l.Seen || _open.Contains(l.Id);

	void Build()
	{
		var view = _card.GetViewport().GetVisibleRect().Size;
		_wide = view.X >= 760 && view.X > view.Y;
		// The picked lesson: its name, its demo, its words.
		var show = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsVertical = Control.SizeFlags.ShrinkBegin };
		show.AddThemeConstantOverride("separation", 6);
		_name = UiKit.Text("", 24, UiKit.InkStrong, "title", 600);
		_name.HorizontalAlignment = HorizontalAlignment.Center;
		show.AddChild(_name);
		_win = new DemoWindow(_teacher, []);
		show.AddChild(_win);
		_text = UiKit.Rich("", 15, UiKit.InkStrong);
		_text.HorizontalAlignment = HorizontalAlignment.Center;
		show.AddChild(_text);
		_show = show;
		// The lessons, met or not.
		var side = new VBoxContainer();
		side.AddThemeConstantOverride("separation", 4);
		var met = 0;
		foreach (var l in _lessons) if (Unlocked(l)) met++;
		_count = UiKit.Text(Words.T("lib.count", ("n", met), ("total", _lessons.Count)), 13, UiKit.Ink2, "body", 800);
		side.AddChild(_count);
		_scroll = new DragScroll { SizeFlagsVertical = Control.SizeFlags.ExpandFill };
		side.AddChild(_scroll);
		_grid = new GridContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		_grid.AddThemeConstantOverride("h_separation", 6);
		_grid.AddThemeConstantOverride("v_separation", 6);
		_scroll.AddChild(_grid);
		for (var i = 0; i < _lessons.Count; i++) _grid.AddChild(Item(i));
		_side = side;
		if (_wide)
		{
			var row = new HBoxContainer();
			row.AddThemeConstantOverride("separation", 20);
			side.CustomMinimumSize = new Vector2(300, 0);
			_grid.Columns = 3;
			row.AddChild(side);
			row.AddChild(show);
			_card.Body.AddChild(row);
		}
		else
		{
			_card.Body.AddChild(show);
			_card.Body.AddChild(side);
		}
		show.Resized += Fit;
		_card.Body.Resized += Fit;
	}

	/** The list as tall as the demo beside it (wide), or the room left under the demo (stacked). */
	void Fit()
	{
		var view = _card.GetViewport().GetVisibleRect().Size;
		if (_wide)
		{
			// (From the demo column's own height, never the row's: that grows with the list.)
			var h = MathF.Max(240, _show.GetCombinedMinimumSize().Y - _count.Size.Y - 4);
			if (MathF.Abs(_scroll.CustomMinimumSize.Y - h) > 12) _scroll.CustomMinimumSize = new Vector2(0, h);
			return;
		}
		_grid.Columns = Math.Max(3, (int)((_card.Body.Size.X + 6) / 90));
		// (The card's room under the beam, less its sign, its buttons and the demo.)
		var room = view.Y - 96 - 16 - 60 + 18 - 48 - 70 - 24;
		var left = MathF.Max(150, room - _show.GetCombinedMinimumSize().Y - _count.Size.Y - 12);
		// (Not for a few points: the card's own scrollbar coming and going would set it swinging.)
		if (MathF.Abs(_scroll.CustomMinimumSize.Y - left) > 12) _scroll.CustomMinimumSize = new Vector2(0, left);
	}

	Button Item(int i)
	{
		var l = _lessons[i];
		var open = Unlocked(l);
		// (The press passes on to the list, so a finger can drag it from anywhere.)
		var b = new Button { Flat = false, FocusMode = Control.FocusModeEnum.None, CustomMinimumSize = new Vector2(84, 86), MouseFilter = Control.MouseFilterEnum.Pass, MouseDefaultCursorShape = open ? Control.CursorShape.PointingHand : Control.CursorShape.Arrow };
		foreach (var k in new[] { "normal", "pressed", "focus", "disabled" }) b.AddThemeStyleboxOverride(k, Plain);
		b.AddThemeStyleboxOverride("hover", open ? Hover : Plain);
		var col = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
		col.AddThemeConstantOverride("separation", 2);
		col.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		var badge = Cards.Badge(l, 54);
		badge.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		col.AddChild(badge);
		var name = UiKit.Text(open ? l.Name : Words.T("lib.notYet"), 13, open ? UiKit.Ink2 : UiKit.Ink2, "body", 800);
		name.HorizontalAlignment = HorizontalAlignment.Center;
		name.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		name.CustomMinimumSize = new Vector2(80, 0);
		col.AddChild(name);
		b.AddChild(col);
		if (open) b.Pressed += () =>
		{
			// (A drag through the list isn't a pick.)
			if (!_scroll.Dragged) Pick(i);
		};
		else
		{
			// Not met yet: greyed, a question mark over a faint badge.
			b.TooltipText = Words.T("lib.later");
			b.Modulate = new Color(0.82f, 0.8f, 0.78f, 0.55f);
			badge.Modulate = new Color(0.6f, 0.6f, 0.6f, 0.3f);
			var q = UiKit.Text("?", 22, UiKit.Ink2, "title", 700);
			q.HorizontalAlignment = HorizontalAlignment.Center;
			q.VerticalAlignment = VerticalAlignment.Center;
			q.SetAnchorsPreset(Control.LayoutPreset.FullRect);
			badge.AddChild(q);
		}
		_items.Add(b);
		return b;
	}

	void Pick(int i, bool sound = true)
	{
		var l = _lessons[i];
		if (!Unlocked(l)) return;
		if (sound) Audio.Sound.Me?.Sfx("uiClick");
		_picked = i;
		for (var k = 0; k < _items.Count; k++)
		{
			var on = k == i;
			_items[k].AddThemeStyleboxOverride("normal", on ? On : Plain);
			_items[k].AddThemeStyleboxOverride("hover", on ? On : Unlocked(_lessons[k]) ? Hover : Plain);
			if (on) _items[k].GetChild<VBoxContainer>(0).GetChild<Label>(1).AddThemeColorOverride("font_color", UiKit.InkStrong);
			else _items[k].GetChild<VBoxContainer>(0).GetChild<Label>(1).AddThemeColorOverride("font_color", UiKit.Ink2);
		}
		_name.Text = l.Name;
		_text.Text = Words.Bb($"<b>{l.Name}</b> {l.Text}");
		var entries = new List<DemoWindow.Entry>();
		foreach (var k in l.Demos) if (DemoIslands.Has(k)) entries.Add(DemoWindow.EntryOf(k));
		_win!.Visible = entries.Count > 0;
		_win.SetEntries(entries);
		_scroll.EnsureControlVisible(_items[i]);
	}

	/** Nothing met yet: a word to play a level first. */
	void Nothing()
	{
		_name.Text = Words.T("lib.nothing");
		_text.Text = Words.T("lib.playFirst");
		_win!.Visible = false;
	}

	public override void _Input(InputEvent e)
	{
		// Up and down go through the lessons met (while it's the card on top).
		if (e is not InputEventKey { Pressed: true } k || k.Keycode is not (Key.Up or Key.Down) || _picked < 0) return;
		GetViewport().SetInputAsHandled();
		var d = k.Keycode == Key.Down ? 1 : -1;
		var n = _lessons.Count;
		for (var s = 1; s <= n; s++)
		{
			var j = ((_picked + d * s) % n + n) % n;
			if (!Unlocked(_lessons[j])) continue;
			Pick(j);
			break;
		}
	}
}
