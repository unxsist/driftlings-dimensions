using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * A felt card over the game (apps/game/src/v2/hud/lanternHud.ts hudCard, ui/hang.ts): a wooden
 * title sign over a felt board, hanging from the HUD's log beam on two ropes, swinging in as it
 * opens. Its words go in a fold that scrolls when the card is taller than the screen; its buttons
 * (`Actions`) stay in sight under them. Keys close it (`OnKey`), and so do its buttons.
 */
public partial class Card : CanvasLayer
{
	/** The card's words and pictures (they scroll if there's too much). */
	public VBoxContainer Body { get; private set; } = null!;
	/** A row of buttons under the words, always in sight. */
	public HBoxContainer Actions { get; private set; } = null!;
	/** Heard once, when it has closed. */
	public event Action? Closed;
	readonly Dictionary<Key, Action> _keys = [];

	Control _hang = null!, _card = null!;
	PanelContainer _title = null!, _board = null!;
	ScrollContainer _fold = null!;
	TextureRect _ropeL = null!, _ropeR = null!, _eyeL = null!, _eyeR = null!;
	float _t;
	bool _closing;
	float _width;

	/** How wide it is at most (a card with a live demo beside its words is wider). */
	public float Width { get => _width; set => _width = value; }

	/** Where the HUD's beam hangs its cards from, and the card's widest. */
	const float Top = 96, Wide = 560;

	public static Card Open(Node parent, string title, float width = Wide, int layer = 8)
	{
		var c = new Card { Name = "Card", Layer = layer, _width = width };
		parent.AddChild(c);
		c.Build(title);
		return c;
	}

	void Build(string title)
	{
		var root = new Control { MouseFilter = Control.MouseFilterEnum.Stop };
		root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		AddChild(root);
		// A soft dusk over the game, lighter in the middle.
		var dim = new TextureRect { Texture = Dusk(), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = Control.MouseFilterEnum.Ignore };
		dim.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		root.AddChild(dim);
		_hang = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
		_hang.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		root.AddChild(_hang);
		_ropeL = Rope();
		_ropeR = Rope();
		_hang.AddChild(_ropeL);
		_hang.AddChild(_ropeR);

		var card = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		card.AddThemeConstantOverride("separation", -18);
		_card = card;
		_hang.AddChild(card);
		_title = UiKit.Panel(UiKit.Sign(24, 4));
		_title.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		_title.ZIndex = 1;
		var tl = UiKit.Text(title, 30, UiKit.InkStrong, "title", 600);
		tl.HorizontalAlignment = HorizontalAlignment.Center;
		tl.AddThemeColorOverride("font_shadow_color", new Color(1, 0.96f, 0.88f, 0.85f));
		tl.AddThemeConstantOverride("shadow_offset_y", 1);
		_title.AddChild(tl);
		card.AddChild(_title);
		_board = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(18, 24)));
		card.AddChild(_board);
		var inside = new VBoxContainer();
		inside.AddThemeConstantOverride("separation", 10);
		_board.AddChild(inside);
		_fold = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled, FollowFocus = true };
		inside.AddChild(_fold);
		Body = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		Body.AddThemeConstantOverride("separation", 8);
		_fold.AddChild(Body);
		Actions = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		Actions.AddThemeConstantOverride("separation", 10);
		inside.AddChild(Actions);
		_eyeL = Eye();
		_eyeR = Eye();
		_hang.AddChild(_eyeL);
		_hang.AddChild(_eyeR);
		Layout();
	}

	static GradientTexture2D? _dusk;
	static GradientTexture2D Dusk()
	{
		if (_dusk != null) return _dusk;
		var g = new Gradient();
		g.SetColor(0, new Color(60 / 255f, 35 / 255f, 60 / 255f, 0.12f));
		g.SetColor(1, new Color(46 / 255f, 22 / 255f, 50 / 255f, 0.5f));
		return _dusk = new GradientTexture2D { Gradient = g, Fill = GradientTexture2D.FillEnum.Radial, FillFrom = new Vector2(0.5f, 0.5f), FillTo = new Vector2(1.1f, 1.1f), Width = 64, Height = 64 };
	}

	static TextureRect Rope() => new()
	{
		Texture = UiKit.Sprite("rope", 7f / 31f),
		StretchMode = TextureRect.StretchModeEnum.Tile,
		ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
		MouseFilter = Control.MouseFilterEnum.Ignore,
	};

	static TextureRect Eye() => new()
	{
		Texture = UiKit.Sprite("eyelet", 16f / 92f),
		ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
		CustomMinimumSize = new Vector2(16, 16),
		MouseFilter = Control.MouseFilterEnum.Ignore,
		ZIndex = 2,
	};

	/** A button that closes the card and then does `then`. */
	public Button Button(string text, string colour, string? icon, Action then, bool glow = false, Container? into = null)
	{
		var b = UiKit.PillButton(text, colour, icon, 54, glow);
		b.Pressed += () => Close(then);
		(into ?? Actions).AddChild(b);
		return b;
	}

	/** A key that closes the card and then does `then`. */
	public void OnKey(Key key, Action then) => _keys[key] = then;

	/** A line of text in the card's body. */
	public Label Line(string text, int size = 15, Color? colour = null, string family = "body", int weight = 800, bool italic = false)
	{
		var l = UiKit.Text(text, size, colour ?? UiKit.Ink2, family, weight);
		l.HorizontalAlignment = HorizontalAlignment.Center;
		l.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		l.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		if (italic) l.AddThemeFontOverride("font", UiKit.Font(family, weight, italic: true));
		Body.AddChild(l);
		return l;
	}

	/**
	 * A line of words with a little markup (`<b>`, `<i>`, `<br>` from the tables), centred, wrapping,
	 * in the body font (bold in Fredoka).
	 */
	public RichTextLabel Rich(string html, int size = 15, Color? colour = null, Container? into = null, bool italic = false)
	{
		var r = UiKit.Rich(Words.Bb(html), size, colour ?? UiKit.Ink2, italic);
		r.HorizontalAlignment = HorizontalAlignment.Center;
		(into ?? Body).AddChild(r);
		return r;
	}

	/** Close the card (it swings away), then do `then`. */
	public void Close(Action? then = null)
	{
		if (_closing) return;
		_closing = true;
		var tw = CreateTween();
		tw.TweenProperty(_card, "modulate:a", 0f, 0.2f);
		tw.Parallel().TweenProperty(_ropeL, "modulate:a", 0f, 0.2f);
		tw.Parallel().TweenProperty(_ropeR, "modulate:a", 0f, 0.2f);
		tw.Parallel().TweenProperty(_eyeL, "modulate:a", 0f, 0.2f);
		tw.Parallel().TweenProperty(_eyeR, "modulate:a", 0f, 0.2f);
		tw.TweenCallback(Callable.From(() =>
		{
			Closed?.Invoke();
			QueueFree();
		}));
		then?.Invoke();
	}

	public override void _Input(InputEvent e)
	{
		if (_closing || e is not InputEventKey { Pressed: true, Echo: false } k) return;
		// Another card is open over this one: the keys are its.
		if (GetParent()?.GetChildren() is { } kids)
			foreach (var n in kids)
				if (n is Card c && c != this && !c._closing && c.Layer >= Layer && c.GetIndex() > GetIndex()) return;
		var key = k.Keycode == Key.KpEnter ? Key.Enter : k.Keycode;
		if (!_keys.TryGetValue(key, out var then)) return;
		GetViewport().SetInputAsHandled();
		Close(then);
	}

	/** Size and place it: centred under the beam, the fold no taller than the screen allows. */
	void Layout()
	{
		var view = _hang.GetViewportRect().Size;
		var w = MathF.Min(_width, view.X - 32);
		_card.CustomMinimumSize = new Vector2(w, 0);
		_card.Size = new Vector2(w, 0);
		_title.CustomMinimumSize = new Vector2(MathF.Min(w * 0.92f, MathF.Max(w * 0.68f, 0)), 0);
		// The fold: as tall as its words, at most what's left of the screen.
		var titleH = _title.GetCombinedMinimumSize().Y;
		var actionsH = Actions.GetChildCount() > 0 ? Actions.GetCombinedMinimumSize().Y + 10 : 0;
		var room = view.Y - Top - 16 - titleH + 18 - 48 - actionsH;
		_fold.CustomMinimumSize = new Vector2(0, MathF.Max(80, MathF.Min(Body.GetCombinedMinimumSize().Y, room)));
		var h = _card.GetCombinedMinimumSize().Y;
		// Centred in the room under the beam (but never above its top).
		var y = MathF.Max(Top, Top + (view.Y - Top - 16 - h) / 2);
		_card.Position = new Vector2((view.X - w) / 2, y);
		_card.PivotOffset = new Vector2(w / 2, 0);
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Card");
		Layout();
		_t += (float)delta;
		var still = Settings.Current.Access.ReduceMotion;
		// Swinging in on its ropes, settling.
		var a = still ? 0 : 0.07f * MathF.Exp(-4.5f * _t) * MathF.Cos(9 * _t);
		_card.Rotation = a;
		var drop = still ? 0 : -60 * MathF.Exp(-9 * _t);
		var p = _card.Position;
		_card.Position = new Vector2(p.X, p.Y + drop);
		// The eyelets on the sign (it swings with the card), and the ropes from the beam down to them.
		var sign = _title.GetGlobalTransformWithCanvas();
		var tw = _title.Size.X;
		foreach (var (rope, eye, k) in new[] { (_ropeL, _eyeL, 0.19f), (_ropeR, _eyeR, 0.81f) })
		{
			var at = sign * new Vector2(tw * k, 22);
			eye.Position = at - new Vector2(8, 8);
			rope.Position = new Vector2(at.X - 3.5f, 30);
			rope.Size = new Vector2(7, MathF.Max(0, at.Y - 30));
		}
	}
}
