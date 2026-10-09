using System;
using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Create;

/**
 * Small felt-and-wood controls for the editor's panels (create/ui/widgets.ts): everything at
 * least 44 points to touch, labelled in plain words. Each returns its control; changes come back
 * through callbacks.
 */
public static class W
{
	/** A heading and its controls. */
	public static VBoxContainer Section(string title, params Control?[] kids)
	{
		var v = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		v.AddThemeConstantOverride("separation", 8);
		if (title != "")
		{
			var h = UiKit.Text(title, 19, UiKit.InkStrong, "title", 600);
			h.AutowrapMode = TextServer.AutowrapMode.WordSmart;
			v.AddChild(h);
		}
		foreach (var k in kids) if (k != null) v.AddChild(k);
		return v;
	}

	/** A line of help (`<b>` for bold). */
	public static RichTextLabel Note(string text, bool dim = false, Color? colour = null)
	{
		var r = UiKit.Rich(Words.Bb(text), dim ? 13 : 14, colour ?? (dim ? UiKit.InkSoft : UiKit.Ink2));
		return r;
	}

	/** A felt pill button. */
	public static Button Pill(string label, string colour, Action run, string? icon = null, float height = 46)
	{
		var b = UiKit.PillButton(label, colour, icon, height, fontSize: 16);
		b.Pressed += run;
		return b;
	}

	/** A row of buttons that wraps. */
	public static HFlowContainer Actions(params Control?[] kids)
	{
		var f = new HFlowContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		f.AddThemeConstantOverride("h_separation", 8);
		f.AddThemeConstantOverride("v_separation", 8);
		foreach (var k in kids) if (k != null) f.AddChild(k);
		return f;
	}

	/** A label (and a smaller line under it) on the left of a row. */
	static VBoxContainer Words2(string label, string? sub)
	{
		var v = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		v.AddThemeConstantOverride("separation", -2);
		var l = UiKit.Text(label, 16, UiKit.InkStrong, "title", 600);
		l.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		v.AddChild(l);
		if (!string.IsNullOrEmpty(sub))
		{
			var s = UiKit.Text(sub, 12, UiKit.InkSoft, "body", 700);
			s.AutowrapMode = TextServer.AutowrapMode.WordSmart;
			v.AddChild(s);
		}
		return v;
	}

	static HBoxContainer Row(string label, string? sub, params Control[] right)
	{
		var h = new HBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		h.AddThemeConstantOverride("separation", 8);
		h.AddChild(Words2(label, sub));
		foreach (var c in right)
		{
			c.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
			h.AddChild(c);
		}
		return h;
	}

	/** − value +: whole steps (or halves). */
	public static HBoxContainer Stepper(string label, double value, double min, double max, Action<double> change, double step = 1, Func<double, string>? fmt = null, string? sub = null)
	{
		fmt ??= v => Words.Num(v);
		var val = UiKit.Text(fmt(value), 18, UiKit.InkStrong, "title", 600);
		val.HorizontalAlignment = HorizontalAlignment.Center;
		val.CustomMinimumSize = new Vector2(52, 0);
		var v = value;
		void Set(double nv)
		{
			nv = Math.Round(Math.Clamp(nv, min, max) / step) * step;
			nv = Math.Round(nv * 100) / 100;
			if (nv == v) return;
			v = nv;
			val.Text = fmt(v);
			change(v);
		}
		var minus = UiKit.Disc("stone", "minus", 44);
		minus.TooltipText = Words.T("create.less", ("label", label));
		minus.Pressed += () => Set(v - step);
		var plus = UiKit.Disc("stone", "plus", 44);
		plus.TooltipText = Words.T("create.more", ("label", label));
		plus.Pressed += () => Set(v + step);
		return Row(label, sub, minus, val, plus);
	}

	/** A felt slider: live while dragging (`live`), settled when let go (`done`). */
	public static VBoxContainer Slider(string label, double value, double min, double max, double step, Func<double, string> fmt, Action<double>? live, Action<double> done, (string a, string b)? ends = null)
	{
		var v = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		v.AddThemeConstantOverride("separation", 0);
		var head = new HBoxContainer();
		var l = UiKit.Text(label, 16, UiKit.InkStrong, "title", 600);
		l.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		var val = UiKit.Text(fmt(value), 16, UiKit.Ink2, "title", 600);
		head.AddChild(l);
		head.AddChild(val);
		v.AddChild(head);
		var s = new EditSlider(value, min, max, step);
		s.Moved += x =>
		{
			val.Text = fmt(x);
			live?.Invoke(x);
		};
		s.Released += done;
		v.AddChild(s);
		if (ends is { } e)
		{
			var row = new HBoxContainer();
			var a = UiKit.Text(e.a, 11, UiKit.InkSoft, "body", 700);
			a.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
			row.AddChild(a);
			row.AddChild(UiKit.Text(e.b, 11, UiKit.InkSoft, "body", 700));
			v.AddChild(row);
		}
		return v;
	}

	/** A row of felt chips; one is picked. */
	public static HFlowContainer Chips(IReadOnlyList<(string id, string label, string colour)> options, string? value, Action<string> pick, float height = 40)
	{
		var f = new HFlowContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		f.AddThemeConstantOverride("h_separation", 6);
		f.AddThemeConstantOverride("v_separation", 6);
		foreach (var (id, label, colour) in options)
		{
			var on = id == value;
			var b = UiKit.PillButton(label, on ? colour : "cream", null, height, fontSize: 15);
			if (!on) b.SelfModulate = new Color(1, 1, 1, 0.85f);
			b.Pressed += () => pick(id);
			f.AddChild(b);
		}
		return f;
	}

	/** An on/off switch with a line saying what it means. */
	public static HBoxContainer Toggle(string label, string? sub, bool on, Action<bool> change)
	{
		var b = UiKit.PillButton(on ? Words.T("settings.on") : Words.T("settings.off"), on ? "moss" : "stone", null, 44, fontSize: 15);
		b.CustomMinimumSize = new Vector2(84, 44);
		b.Pressed += () => change(!on);
		return Row(label, sub, b);
	}

	static StyleBoxFlat FieldBox(bool focus) => new()
	{
		BgColor = new Color("#fff8ea"),
		BorderColor = focus ? new Color("#e0a040") : new Color("#c9a77c"),
		BorderWidthBottom = 2, BorderWidthTop = 2, BorderWidthLeft = 2, BorderWidthRight = 2,
		CornerRadiusBottomLeft = 14, CornerRadiusBottomRight = 14, CornerRadiusTopLeft = 14, CornerRadiusTopRight = 14,
		ContentMarginLeft = 14, ContentMarginRight = 14, ContentMarginTop = 8, ContentMarginBottom = 8,
	};

	static void Look(Control c)
	{
		c.AddThemeStyleboxOverride("normal", FieldBox(false));
		c.AddThemeStyleboxOverride("focus", FieldBox(true));
		c.AddThemeStyleboxOverride("read_only", FieldBox(false));
		c.AddThemeFontOverride("font", UiKit.Font("body", 700));
		c.AddThemeFontSizeOverride("font_size", 16);
		c.AddThemeColorOverride("font_color", UiKit.InkStrong);
		c.AddThemeColorOverride("font_placeholder_color", UiKit.InkSoft);
		c.AddThemeColorOverride("caret_color", UiKit.InkStrong);
	}

	/** A text field (or a few lines): kept when you leave it or press Enter; `check` may refuse it. */
	public static VBoxContainer Field(string label, string value, int max, Action<string> change, int lines = 0, string placeholder = "", Func<string, string?>? check = null)
	{
		var v = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		v.AddThemeConstantOverride("separation", 2);
		v.AddChild(UiKit.Text(label, 15, UiKit.InkStrong, "title", 600));
		var err = UiKit.Text("", 12, new Color("#c0392b"), "body", 800);
		err.Visible = false;
		void Commit(string text)
		{
			var problem = check?.Invoke(text);
			err.Text = problem ?? "";
			err.Visible = problem != null;
			if (problem == null && text != value) change(text);
		}
		if (lines > 0)
		{
			var t = new TextEdit { Text = value, PlaceholderText = placeholder, CustomMinimumSize = new Vector2(0, 26 * lines + 18), WrapMode = TextEdit.LineWrappingMode.Boundary, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
			Look(t);
			t.TextChanged += () =>
			{
				if (t.Text.Length > max) t.Text = t.Text[..max];
			};
			t.FocusExited += () => Commit(t.Text);
			v.AddChild(t);
		}
		else
		{
			var e = new LineEdit { Text = value, MaxLength = max, PlaceholderText = placeholder, CustomMinimumSize = new Vector2(0, 46), SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
			Look(e);
			e.TextSubmitted += x =>
			{
				Commit(x);
				e.ReleaseFocus();
			};
			e.FocusExited += () => Commit(e.Text);
			v.AddChild(e);
		}
		v.AddChild(err);
		return v;
	}

	/** A pick from a list (points, light points…). */
	public static HBoxContainer Choose(string label, string value, IReadOnlyList<(string id, string label)> options, Action<string> change, string? sub = null)
	{
		var o = new OptionButton { CustomMinimumSize = new Vector2(132, 44), FitToLongestItem = false };
		Look(o);
		o.AddThemeStyleboxOverride("hover", FieldBox(true));
		o.AddThemeStyleboxOverride("pressed", FieldBox(true));
		foreach (var k in new[] { "font_hover_color", "font_pressed_color", "font_focus_color" }) o.AddThemeColorOverride(k, UiKit.InkStrong);
		for (var i = 0; i < options.Count; i++)
		{
			o.AddItem(options[i].label, i);
			if (options[i].id == value) o.Selected = i;
		}
		var popup = o.GetPopup();
		popup.AddThemeFontOverride("font", UiKit.Font("body", 700));
		popup.AddThemeFontSizeOverride("font_size", 18);
		o.ItemSelected += i => change(options[(int)i].id);
		return Row(label, sub, o);
	}
}

/** A felt slider with a wooden knob, in steps: `Moved` while dragging, `Released` when let go. */
public partial class EditSlider : Control
{
	public event Action<double>? Moved, Released;
	double _v;
	readonly double _min, _max, _step;
	readonly NinePatchRect _track, _fill;
	readonly TextureRect _knob;
	bool _drag;

	public EditSlider(double v, double min, double max, double step)
	{
		(_v, _min, _max, _step) = (v, min, max, step);
		CustomMinimumSize = new Vector2(120, 44);
		SizeFlagsHorizontal = SizeFlags.ExpandFill;
		MouseDefaultCursorShape = CursorShape.PointingHand;
		_track = Ribbon("stone");
		_fill = Ribbon("moss");
		_knob = new TextureRect { Texture = UiKit.Sprite("knob", 34f / 202f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, Size = new Vector2(34, 34), MouseFilter = MouseFilterEnum.Ignore };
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
		var f = (float)((_v - _min) / Math.Max(1e-9, _max - _min));
		var w = Size.X - 34;
		_track.Position = new Vector2(0, Size.Y / 2 - 8);
		_track.Size = new Vector2(Size.X, 16);
		_fill.Position = _track.Position;
		_fill.Size = new Vector2(MathF.Max(16, f * w + 17), 16);
		_knob.Position = new Vector2(f * w, Size.Y / 2 - 17);
	}

	void SetAt(float x)
	{
		var v = _min + Math.Clamp((x - 17) / Math.Max(1, Size.X - 34), 0, 1) * (_max - _min);
		v = Math.Clamp(Math.Round((v - _min) / _step) * _step + _min, _min, _max);
		v = Math.Round(v * 1000) / 1000;
		if (Math.Abs(v - _v) < 1e-9) return;
		_v = v;
		Place();
		Moved?.Invoke(v);
	}

	public override void _GuiInput(InputEvent e)
	{
		switch (e)
		{
			case InputEventMouseButton { ButtonIndex: MouseButton.Left } b:
				if (b.Pressed)
				{
					_drag = true;
					SetAt(b.Position.X);
				}
				else if (_drag)
				{
					_drag = false;
					Released?.Invoke(_v);
				}
				AcceptEvent();
				break;
			case InputEventMouseMotion m when _drag:
				SetAt(m.Position.X);
				AcceptEvent();
				break;
		}
	}
}
