using System;
using Godot;

namespace Driftlings.Ui;

/**
 * A list that scrolls as a finger (or a mouse) drags it, and glides on a little when let go, as
 * a tablet's lists do; the wheel and the scrollbar still work. Things in it that can be tapped
 * are `Pressable`s, which let the press pass on to it, and don't count a drag as a tap.
 */
public partial class DragScroll : ScrollContainer
{
	/** How far a press moves before it's a drag (points). */
	const float Slop = 10;

	bool _down, _dragging;
	Vector2 _from;
	float _startH, _startV;
	Vector2 _last;
	ulong _lastAt;
	Vector2 _velocity;

	/** The last press became a drag (a tap it isn't), until the next press. */
	public bool Dragged { get; private set; }

	public DragScroll()
	{
		// (A press passes on up, so a list inside a list drags whichever way the finger goes.)
		MouseFilter = MouseFilterEnum.Pass;
		HorizontalScrollMode = ScrollMode.Disabled;
		ScrollDeadzone = 1000;
	}

	public override void _Ready()
	{
		SetProcess(false);
		// A thin wooden scrollbar (the web's `scrollbar-color: #c8ad86`), for a mouse; a finger drags the list.
		foreach (ScrollBar bar in new ScrollBar[] { GetVScrollBar(), GetHScrollBar() })
		{
			var track = new StyleBoxFlat { BgColor = Colors.Transparent, ContentMarginLeft = 4, ContentMarginRight = 4, ContentMarginTop = 4, ContentMarginBottom = 4 };
			var grab = new StyleBoxFlat { BgColor = new Color("#c8ad86"), CornerRadiusTopLeft = 4, CornerRadiusTopRight = 4, CornerRadiusBottomLeft = 4, CornerRadiusBottomRight = 4 };
			var lit = (StyleBoxFlat)grab.Duplicate();
			lit.BgColor = new Color("#b0905f");
			bar.AddThemeStyleboxOverride("scroll", track);
			bar.AddThemeStyleboxOverride("scroll_focus", track);
			bar.AddThemeStyleboxOverride("grabber", grab);
			bar.AddThemeStyleboxOverride("grabber_highlight", lit);
			bar.AddThemeStyleboxOverride("grabber_pressed", lit);
		}
	}

	public override void _GuiInput(InputEvent e)
	{
		if (e is InputEventMouseButton { ButtonIndex: MouseButton.Left } mb)
		{
			if (mb.Pressed)
			{
				_down = true;
				_dragging = Dragged = false;
				_from = _last = mb.GlobalPosition;
				_lastAt = Time.GetTicksMsec();
				_startH = ScrollHorizontal;
				_startV = ScrollVertical;
				_velocity = Vector2.Zero;
				SetProcess(false);
			}
			else
			{
				if (_dragging)
				{
					AcceptEvent();
					// A quick flick glides on (never for reduced motion).
					if (_velocity.Length() > 80 && !Settings.Current.Access.ReduceMotion && Time.GetTicksMsec() - _lastAt < 80) SetProcess(true);
				}
				_down = _dragging = false;
			}
		}
		else if (e is InputEventMouseMotion mm && _down)
		{
			var d = mm.GlobalPosition - _from;
			var vertical = VerticalScrollMode != ScrollMode.Disabled;
			if (!_dragging && (vertical ? MathF.Abs(d.Y) : MathF.Abs(d.X)) > Slop) _dragging = Dragged = true;
			if (!_dragging) return;
			if (vertical) ScrollVertical = (int)(_startV - d.Y);
			if (HorizontalScrollMode != ScrollMode.Disabled) ScrollHorizontal = (int)(_startH - d.X);
			var now = Time.GetTicksMsec();
			var dt = MathF.Max(1, now - _lastAt) / 1000f;
			_velocity = _velocity.Lerp((_last - mm.GlobalPosition) / dt, 0.5f);
			_last = mm.GlobalPosition;
			_lastAt = now;
			AcceptEvent();
		}
	}

	public override void _Process(double delta)
	{
		var dt = (float)delta;
		if (VerticalScrollMode != ScrollMode.Disabled) ScrollVertical += (int)(_velocity.Y * dt);
		if (HorizontalScrollMode != ScrollMode.Disabled) ScrollHorizontal += (int)(_velocity.X * dt);
		_velocity *= MathF.Exp(-4 * dt);
		if (_velocity.Length() < 20) SetProcess(false);
	}

	/** Stop gliding (the list changed under it). */
	public void Halt()
	{
		_velocity = Vector2.Zero;
		SetProcess(false);
	}
}

/**
 * Something to tap in a list (a card, a board's row): it lifts a little under the pointer, sinks
 * when pressed, and says `Tapped` when the press ends on it without having become a drag.
 */
public partial class Pressable : Patch
{
	public event Action? Tapped;
	bool _pressed, _over;
	/** How much it grows under the pointer (a card tilts a touch too). */
	public float Lift = 1.02f;
	public bool Tilt;

	public Pressable()
	{
		MouseFilter = MouseFilterEnum.Pass;
		MouseDefaultCursorShape = CursorShape.PointingHand;
		FocusMode = FocusModeEnum.None;
		Resized += () => PivotOffset = Size / 2;
		MouseEntered += () =>
		{
			_over = true;
			Rest();
			Audio.Sound.Me?.Sfx("uiHover");
		};
		MouseExited += () =>
		{
			_over = false;
			Rest();
		};
	}

	/** As it stands now: lifted and glowing under the pointer (still for reduced motion), else plain. */
	void Rest()
	{
		var still = Settings.Current.Access.ReduceMotion;
		Modulate = _over ? new Color(1.06f, 1.04f, 1.0f) : Colors.White;
		Scale = Vector2.One * (_over && !still ? Lift : 1);
		Rotation = _over && Tilt && !still ? Mathf.DegToRad(-0.5f) : 0;
	}

	public override void _GuiInput(InputEvent e)
	{
		if (e is not InputEventMouseButton { ButtonIndex: MouseButton.Left } mb) return;
		if (mb.Pressed)
		{
			_pressed = true;
			Scale = Vector2.One * 0.98f;
			return;
		}
		Rest();
		if (!_pressed) return;
		_pressed = false;
		if (Dragged() || !GetGlobalRect().HasPoint(mb.GlobalPosition)) return;
		Audio.Sound.Me?.Sfx("uiClick");
		Tapped?.Invoke();
	}

	/** Whether any list it's in was dragged by this press. */
	bool Dragged()
	{
		for (var n = GetParent(); n != null; n = n.GetParent())
			if (n is DragScroll { Dragged: true }) return true;
		return false;
	}
}
