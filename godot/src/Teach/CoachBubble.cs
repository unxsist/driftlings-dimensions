using System;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * The coach's felt speech bubble (apps/game/src/v2/teach/coach.css): a Driftling's face, the words,
 * "Skip the lesson" and (where the step waits on it) "Next", and a little felt point toward what
 * it's about. It sits above that point, or below it when there's no room up there (under the HUD's
 * beam), or floats free near the top when it points at nothing. A fresh line arrives with a hop.
 */
public partial class CoachBubble : Control
{
	public event Action? Skip, Next;
	PanelContainer _panel = null!;
	Label _text = null!;
	Button _next = null!;
	Panel _tail = null!;
	float _hop = 1;

	public bool HasNext
	{
		set => _next.Visible = value;
	}

	public override void _Ready()
	{
		MouseFilter = MouseFilterEnum.Ignore;
		// The tail first: under the felt, so only its point shows.
		var felt = new StyleBoxFlat
		{
			BgColor = new Color("#f6e2c1"),
			BorderColor = new Color(160 / 255f, 120 / 255f, 80 / 255f, 0.45f),
			BorderWidthRight = 2, BorderWidthBottom = 2,
			ShadowColor = new Color(50 / 255f, 30 / 255f, 15 / 255f, 0.18f), ShadowSize = 4, ShadowOffset = new Vector2(3, 3),
		};
		_tail = new Panel { Size = new Vector2(24, 24), PivotOffset = new Vector2(12, 12), RotationDegrees = 45, MouseFilter = MouseFilterEnum.Ignore };
		_tail.AddThemeStyleboxOverride("panel", felt);
		AddChild(_tail);
		_panel = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(26, 26), new(16, 12)));
		AddChild(_panel);
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 10);
		_panel.AddChild(row);
		var face = UiKit.Picture("head_home", 44);
		face.SizeFlagsVertical = SizeFlags.ShrinkBegin;
		row.AddChild(face);
		var col = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
		col.AddThemeConstantOverride("separation", 4);
		row.AddChild(col);
		_text = UiKit.Text("", 17, UiKit.InkStrong, "body", 800);
		_text.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		_text.SizeFlagsHorizontal = SizeFlags.ExpandFill;
		col.AddChild(_text);
		var acts = new HBoxContainer();
		acts.AddThemeConstantOverride("separation", 10);
		col.AddChild(acts);
		var skip = new LinkButton { Text = Words.T("coach.skip"), Underline = LinkButton.UnderlineMode.Always, FocusMode = FocusModeEnum.None, CustomMinimumSize = new Vector2(0, 44), MouseDefaultCursorShape = CursorShape.PointingHand };
		skip.AddThemeFontOverride("font", UiKit.Font("body", 800));
		skip.AddThemeFontSizeOverride("font_size", 14);
		skip.AddThemeColorOverride("font_color", UiKit.InkSoft);
		skip.AddThemeColorOverride("font_hover_color", UiKit.InkStrong);
		skip.AddThemeColorOverride("font_pressed_color", UiKit.InkStrong);
		skip.Pressed += () => Skip?.Invoke();
		acts.AddChild(skip);
		acts.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore });
		_next = UiKit.PillButton(Words.T("coach.next"), "moss", "play", 48, false, 19);
		_next.IconAlignment = HorizontalAlignment.Right;
		_next.Visible = false;
		_next.Pressed += () => Next?.Invoke();
		acts.AddChild(_next);
	}

	/** New words (with a little hop, unless the player wants things still). */
	public void Say(string text)
	{
		_text.Text = text;
		_hop = Settings.Current.Access.ReduceMotion ? 1 : 0;
	}

	/**
	 * Place it by `point` (screen points; null: it floats free under the beam), kept on screen. Above
	 * the point, or below it when there's no room up there.
	 */
	public void PlaceAt(Vector2? point, Vector2 view)
	{
		var w = MathF.Min(400, view.X - 24);
		_panel.CustomMinimumSize = new Vector2(w, 0);
		_panel.Size = new Vector2(w, 0);
		var h = _panel.GetCombinedMinimumSize().Y;
		Vector2 at;
		var below = false;
		if (point is { } p)
		{
			// Above the point, or below it when there's no room up there (under the HUD's beam).
			below = p.Y - h - 18 < 120;
			var x = Math.Clamp(p.X - w / 2, 12, MathF.Max(12, view.X - w - 12));
			var y = below ? MathF.Min(view.Y - h - 12, p.Y + 40) : p.Y - h - 18;
			at = new Vector2(x, y);
			_tail.Visible = true;
			var tx = Math.Clamp(p.X - x, 24, w - 24);
			_tail.Position = new Vector2(tx - 12, below ? -11 : h - 13);
		}
		else
		{
			at = new Vector2((view.X - w) / 2, MathF.Min(view.Y * 0.2f, 170));
			_tail.Visible = false;
		}
		// A fresh line hops in.
		_hop = MathF.Min(1, _hop + (float)GetProcessDeltaTime() / 0.45f);
		var e = 1 - MathF.Pow(1 - _hop, 3);
		Position = new Vector2(MathF.Round(at.X), MathF.Round(at.Y + 8 * (1 - e)));
		_panel.Position = Vector2.Zero;
		Modulate = new Color(1, 1, 1, 0.4f + 0.6f * e);
	}
}

/**
 * The ring on what to press (coach.css .coach-ring): stitched butter felt round it, glowing and
 * breathing softly (still, with reduced motion).
 */
public partial class CoachRing : Control
{
	float _r = 44, _t;
	static readonly Color Butter = new("#ffcc22");

	public CoachRing() => MouseFilter = MouseFilterEnum.Ignore;

	public void Put(Vector2 at, float r)
	{
		Position = at;
		if (MathF.Abs(r - _r) > 0.1f)
		{
			_r = r;
			QueueRedraw();
		}
	}

	public override void _Process(double delta)
	{
		if (!Visible) return;
		if (!Settings.Current.Access.ReduceMotion) _t += (float)delta;
		var k = 0.5f - 0.5f * MathF.Cos(_t / 2.6f * MathF.Tau);
		Scale = Vector2.One * (1 + 0.1f * k);
		Modulate = new Color(1, 1, 1, 0.9f + 0.1f * k);
	}

	public override void _Draw()
	{
		// The glow round it, a pale halo, then the stitches.
		for (var i = 0; i < 4; i++) DrawArc(Vector2.Zero, _r + 2 + i * 3, 0, MathF.Tau, 64, new Color(1, 0.8f, 0.13f, 0.12f), 4, true);
		DrawArc(Vector2.Zero, _r + 4.5f, 0, MathF.Tau, 64, new Color(1, 0.98f, 0.92f, 0.55f), 3, true);
		var n = (int)MathF.Round(_r * MathF.Tau / 12);
		for (var k = 0; k < n; k++)
		{
			var a0 = k * MathF.Tau / n;
			DrawArc(Vector2.Zero, _r, a0, a0 + MathF.Tau / n * 0.6f, 6, Butter, 4, true);
		}
	}
}
