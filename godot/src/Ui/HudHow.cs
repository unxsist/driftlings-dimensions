using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The HUD's teaching bits (hud/lanternHud.ts setHow, nudgeHow, markerTip): the "How it works" chip
 * over the shelf, with the badges of what the level asks, for someone stuck; and the name of the
 * link marker pointed at, by it in the world, with what a click there offers.
 */
public partial class Hud
{
	Button _howChip = null!;
	HBoxContainer _howBadges = null!;
	Label _howText = null!;
	Action<int>? _howPick;
	Tween? _nudge;

	PanelContainer _tip = null!;
	Label _tipName = null!, _tipSub = null!;
	(string? name, string? sub) _tipShown;
	static readonly Color TipDanger = new("#c4523c");

	void HowChip(Control root)
	{
		var b = new Button { FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand, Visible = false };
		var box = UiKit.Pill("cream", 44, 10, 4);
		foreach (var k in new[] { "normal", "hover", "pressed" }) b.AddThemeStyleboxOverride(k, box);
		var row = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		row.AddThemeConstantOverride("separation", 8);
		row.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		row.OffsetLeft = 8;
		row.OffsetRight = -14;
		_howBadges = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, SizeFlagsVertical = Control.SizeFlags.ShrinkCenter };
		_howBadges.AddThemeConstantOverride("separation", 3);
		row.AddChild(_howBadges);
		_howText = UiKit.Text(Words.T("how.chip"), 15, UiKit.InkStrong, "title", 600);
		_howText.VerticalAlignment = VerticalAlignment.Center;
		_howText.SizeFlagsVertical = Control.SizeFlags.Fill;
		row.AddChild(_howText);
		b.AddChild(row);
		b.Pressed += () => _howPick?.Invoke(0);
		root.AddChild(b);
		_howChip = b;
		Hover(b);
	}

	/**
	 * The "How it works" chip, with a badge for each lesson (null or none: no chip). `pick` opens
	 * How it works at lesson k (the chip itself: the first).
	 */
	public void SetHow(List<Lesson>? lessons, Action<int>? pick = null)
	{
		_howPick = pick;
		_nudge?.Kill();
		_howChip.Rotation = 0;
		foreach (var c in _howBadges.GetChildren()) c.QueueFree();
		_howChip.Visible = lessons is { Count: > 0 };
		if (!_howChip.Visible) return;
		for (var k = 0; k < lessons!.Count; k++)
		{
			var badge = Cards.Badge(lessons[k], 28);
			badge.TooltipText = lessons[k].Name;
			var at = k;
			badge.MouseFilter = Control.MouseFilterEnum.Stop;
			badge.GuiInput += e =>
			{
				if (e is not InputEventMouseButton { ButtonIndex: MouseButton.Left, Pressed: false }) return;
				badge.AcceptEvent();
				_howPick?.Invoke(at);
			};
			_howBadges.AddChild(badge);
		}
		_howText.Text = Words.T("how.chip");
		_howChip.TooltipText = Words.T("how.chip");
		var w = _howText.GetCombinedMinimumSize().X + lessons.Count * 31 + 30;
		_howChip.CustomMinimumSize = new Vector2(w, 44);
		_howChip.ResetSize();
	}

	/** Draw the eye to the chip for a moment (after a restart from a real try): twice, gently (not for reduced motion). */
	public void NudgeHow()
	{
		if (!_howChip.Visible || Settings.Current.Access.ReduceMotion) return;
		_nudge?.Kill();
		_howChip.PivotOffset = _howChip.Size / 2;
		_nudge = _howChip.CreateTween().SetLoops(2);
		_nudge.TweenProperty(_howChip, "rotation_degrees", -2f, 0.36f).SetTrans(Tween.TransitionType.Back).SetEase(Tween.EaseType.Out);
		_nudge.TweenProperty(_howChip, "rotation_degrees", 1.5f, 0.36f).SetTrans(Tween.TransitionType.Sine);
		_nudge.TweenProperty(_howChip, "rotation_degrees", 0f, 0.48f).SetTrans(Tween.TransitionType.Sine);
	}

	void MarkerTipPill(Control root)
	{
		_tip = UiKit.Panel(UiKit.Pill("cream", 40, 16, 4));
		_tip.MouseFilter = Control.MouseFilterEnum.Ignore;
		_tip.Visible = false;
		var v = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		v.AddThemeConstantOverride("separation", -4);
		_tipName = UiKit.Text("", 16, UiKit.InkStrong, "title", 600);
		_tipName.HorizontalAlignment = HorizontalAlignment.Center;
		_tipSub = UiKit.Text("", 13, UiKit.Ink2, "body", 800);
		_tipSub.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(_tipName);
		v.AddChild(_tipSub);
		_tip.AddChild(v);
		root.AddChild(_tip);
		// (Under the HUD's own pieces: it belongs to the world.)
		root.MoveChild(_tip, 1);
	}

	/**
	 * A link marker's name and what pointing at it offers, over it on screen (`at`: its badge's top;
	 * null: no tip). The words are set when they change (`name` compared by reference), never every frame.
	 */
	public void MarkerTip(Vector2? at, string? name = null, string? sub = null, bool danger = false)
	{
		_tip.Visible = at != null;
		if (at is not { } p) return;
		if (!ReferenceEquals(name, _tipShown.name) || !ReferenceEquals(sub, _tipShown.sub))
		{
			_tipShown = (name, sub);
			_tipName.Text = name ?? "";
			_tipSub.Text = sub ?? "";
			_tipName.AddThemeColorOverride("font_color", danger ? TipDanger : UiKit.InkStrong);
			_tip.ResetSize();
		}
		var size = _tip.Size;
		_tip.Position = new Vector2(MathF.Round(p.X - size.X / 2), MathF.Round(p.Y - size.Y - 22));
	}
}
