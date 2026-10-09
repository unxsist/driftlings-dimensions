using System;
using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * A live demo window in a card (apps/game/src/v2/teach/demoWindow.ts): a felt-framed 16:9 window
 * the teacher's little world is drawn into, a caption under it, and with several demos, arrows and
 * dots to go through them (or a swipe, or the arrow keys). With reduced motion the demo holds still
 * frames, with buttons to step through them. It plays while it's the top window; it hands the
 * picture back to the window under it when it goes.
 */
public partial class DemoWindow : VBoxContainer
{
	/** One demo: which island, and what it says under the picture. */
	public readonly record struct Entry(string Key, string Caption);

	readonly Teacher _teacher;
	List<Entry> _entries;
	readonly bool _caption;
	/** Heard when the demo on show changes (the intro card lights its "New here" line). */
	public event Action<int>? Changed;
	public int Index { get; private set; }
	public string Key => _entries.Count > 0 ? _entries[Index].Key : "";

	Control _slot = null!;
	TextureRect _pic = null!;
	ShaderMaterial _mat = null!;
	Label? _cap;
	HBoxContainer _nav = null!;
	readonly List<Dot> _dots = [];
	Label? _at;
	bool _still;
	int _shownFrame = -1;
	static readonly StringName Size_ = "size", FadeName = "fade";
	Vector2 _shownSize;
	float _fade;

	public static Entry EntryOf(string key) => new(key, DemoIslands.Caption(key));

	/** `caption: false`: no caption under it (the intro card's lit "New here" line says it). */
	public DemoWindow(Teacher teacher, List<Entry> entries, bool caption = true)
	{
		_teacher = teacher;
		_entries = entries;
		_caption = caption;
		AddThemeConstantOverride("separation", 6);
		SizeFlagsHorizontal = SizeFlags.ExpandFill;
		Build();
	}

	void Build()
	{
		_slot = new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Stop };
		_slot.Resized += Fit;
		_slot.GuiInput += Swipe;
		AddChild(_slot);
		_mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/ui/demo_window.gdshader") };
		_pic = new TextureRect
		{
			Texture = _teacher.Picture,
			ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
			StretchMode = TextureRect.StretchModeEnum.Scale,
			Material = _mat,
			MouseFilter = MouseFilterEnum.Ignore,
		};
		_pic.SetAnchorsPreset(LayoutPreset.FullRect);
		_slot.AddChild(_pic);
		if (_caption)
		{
			_cap = UiKit.Text("", 15, UiKit.Ink2, "body", 700);
			_cap.HorizontalAlignment = HorizontalAlignment.Center;
			_cap.AutowrapMode = TextServer.AutowrapMode.WordSmart;
			_cap.SizeFlagsHorizontal = SizeFlags.ExpandFill;
			AddChild(_cap);
		}
		_nav = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		_nav.AddThemeConstantOverride("separation", 10);
		AddChild(_nav);
		Nav();
	}

	/** The arrows and dots (several demos), and the still frames' steps (reduced motion). */
	void Nav()
	{
		foreach (var c in _nav.GetChildren()) c.QueueFree();
		_dots.Clear();
		_at = null;
		_still = Settings.Current.Access.ReduceMotion;
		var n = _entries.Count;
		if (n > 1)
		{
			_nav.AddChild(Arrow(Words.T("demo.prev"), false, () => Select(Index - 1)));
			var dots = new HBoxContainer();
			dots.AddThemeConstantOverride("separation", 2);
			for (var k = 0; k < n; k++)
			{
				var at = k;
				var d = new Dot { TooltipText = Words.T("demo.dot", ("k", k + 1), ("n", n)) };
				d.Pressed += () => Select(at);
				dots.AddChild(d);
				_dots.Add(d);
			}
			_nav.AddChild(dots);
			_nav.AddChild(Arrow(Words.T("demo.next"), true, () => Select(Index + 1)));
		}
		if (_still)
		{
			_nav.AddChild(Arrow(Words.T("demo.earlier"), false, () => Step(-1)));
			_at = UiKit.Text("", 14, UiKit.Ink2, "body", 800);
			_at.CustomMinimumSize = new Vector2(48, 0);
			_at.HorizontalAlignment = HorizontalAlignment.Center;
			_nav.AddChild(_at);
			_nav.AddChild(Arrow(Words.T("demo.later"), true, () => Step(1)));
		}
		_nav.Visible = _nav.GetChildCount() > 0 || n > 1 || _still;
		_shownFrame = -1;
		Lit();
	}

	static TextureButton Arrow(string label, bool forward, Action then)
	{
		var b = UiKit.Disc("cream", "back", 44);
		b.TooltipText = label;
		if (forward && b.GetNodeOrNull<TextureRect>("Icon") is { } ic) ic.FlipH = true;
		b.Pressed += then;
		return b;
	}

	void Step(int k) => _teacher.Run?.StepFrames(k);

	/** Show demo `i` (wrapping round). */
	public void Select(int i, bool sound = true)
	{
		var n = _entries.Count;
		if (n == 0) return;
		Index = ((i % n) + n) % n;
		if (sound) Audio.Sound.Me?.Sfx("uiClick");
		Lit();
		Changed?.Invoke(Index);
		_teacher.Changed(this);
	}

	/** Other demos in it (the library picking another lesson). */
	public void SetEntries(List<Entry> entries, int i = 0)
	{
		_entries = entries;
		Index = 0;
		Nav();
		Select(i, false);
	}

	void Lit()
	{
		if (_entries.Count == 0) return;
		if (_cap != null) _cap.Text = _entries[Index].Caption;
		_slot.TooltipText = _caption ? "" : _entries[Index].Caption;
		for (var k = 0; k < _dots.Count; k++) _dots[k].On = k == Index;
	}

	/** The window keeps its shape: as tall as 9/16 of its width. */
	void Fit()
	{
		var h = MathF.Round(_slot.Size.X * 9 / 16);
		// (Within a scrollbar's width of the shape it has, it keeps it: a card's fold that scrolls
		// only because of the window would otherwise flip its scrollbar on and off, frame after frame.)
		var now = _slot.CustomMinimumSize.Y;
		if (now > 0 && MathF.Abs(h - now) < 10) return;
		_slot.CustomMinimumSize = new Vector2(0, h);
	}

	Vector2 _down;
	bool _pressed;

	/** Swipes on the window go through the demos (touch screens). */
	void Swipe(InputEvent e)
	{
		if (e is not InputEventMouseButton { ButtonIndex: MouseButton.Left } mb) return;
		if (mb.Pressed)
		{
			_down = mb.Position;
			_pressed = true;
			return;
		}
		if (!_pressed) return;
		_pressed = false;
		var d = mb.Position - _down;
		if (_entries.Count > 1 && MathF.Abs(d.X) > 40 && MathF.Abs(d.X) > MathF.Abs(d.Y) * 1.5f) Select(Index + (d.X < 0 ? 1 : -1));
	}

	public override void _Input(InputEvent e)
	{
		// The arrow keys go through the demos, while this window is on top.
		if (_entries.Count < 2 || _teacher.Top != this || !IsVisibleInTree()) return;
		if (e is not InputEventKey { Pressed: true, Echo: false } k || k.Keycode is not (Godot.Key.Left or Godot.Key.Right)) return;
		GetViewport().SetInputAsHandled();
		Select(Index + (k.Keycode == Godot.Key.Right ? 1 : -1));
	}

	public override void _EnterTree() => _teacher.Open(this);

	public override void _ExitTree() => _teacher.Close(this);

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("DemoWindow");
		if (_teacher.Top != this || !IsVisibleInTree()) return;
		if (_still != Settings.Current.Access.ReduceMotion) Nav();
		var size = _slot.Size;
		if (size.X < 32) return;
		if (size != _shownSize)
		{
			_shownSize = size;
			_mat.SetShaderParameter(Size_, size);
		}
		// The little world draws at the window's own pixels (inside its frame).
		var scale = (Vector2)DisplayServer.WindowGetSize() / GetViewport().GetVisibleRect().Size;
		_teacher.SizeFor((size - new Vector2(14, 14)) * scale);
		var fade = _teacher.Drawn && _teacher.Run != null ? _teacher.Run.Fade : 0;
		if (MathF.Abs(fade - _fade) > 0.002f)
		{
			_fade = fade;
			_mat.SetShaderParameter(FadeName, fade);
		}
		if (_at != null && _teacher.Run is { } run && run.Frame != _shownFrame)
		{
			_shownFrame = run.Frame;
			_at.Text = run.Frames.Count > 0 ? $"{run.Frame + 1} / {run.Frames.Count}" : "";
		}
	}

	/** A dot for one demo: lit for the one on show. */
	sealed partial class Dot : Button
	{
		bool _on;
		public bool On
		{
			set
			{
				_on = value;
				QueueRedraw();
			}
		}

		public Dot()
		{
			Flat = true;
			FocusMode = FocusModeEnum.None;
			CustomMinimumSize = new Vector2(26, 44);
			MouseDefaultCursorShape = CursorShape.PointingHand;
		}

		public override void _Draw()
		{
			var c = Size / 2;
			if (_on)
			{
				DrawCircle(c, 10, new Color(1, 0.75f, 0.35f, 0.35f));
				DrawCircle(c, 7.5f, UiKit.Glow);
			}
			else DrawCircle(c, 6, new Color(110 / 255f, 58 / 255f, 34 / 255f, 0.28f));
		}
	}
}
