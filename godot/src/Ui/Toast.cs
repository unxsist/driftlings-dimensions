using Godot;

namespace Driftlings.Ui;

/** A short felt note at the foot of the screen ("Link copied"), gone after a moment (hub/dom.ts toast). */
public partial class Toast : CanvasLayer
{
	PanelContainer _pill = null!;
	Label _text = null!;
	Tween? _tween;
	(string text, bool warn)? _waiting;

	static Toast? _me;

	/** Say it (cream for good news, peach for a warning). It stays over every screen. */
	public static void Show(Node near, string text, bool warn = false)
	{
		if (_me == null || !IsInstanceValid(_me))
		{
			_me = new Toast { Layer = 60, Name = "Toast", _waiting = (text, warn) };
			near.GetTree().Root.CallDeferred(Node.MethodName.AddChild, _me);
			return;
		}
		if (_me.IsNodeReady()) _me.Say(text, warn);
		else _me._waiting = (text, warn);
	}

	public override void _Ready()
	{
		var root = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
		root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		AddChild(root);
		_pill = UiKit.Panel(UiKit.Pill("cream", 56, 22, 8));
		_pill.MouseFilter = Control.MouseFilterEnum.Ignore;
		_pill.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
		_pill.GrowHorizontal = Control.GrowDirection.Both;
		_pill.GrowVertical = Control.GrowDirection.Begin;
		_pill.OffsetBottom = -22;
		_text = UiKit.Text("", 17, UiKit.InkStrong, "title", 600);
		_text.HorizontalAlignment = HorizontalAlignment.Center;
		_pill.AddChild(_text);
		root.AddChild(_pill);
		_pill.Modulate = new Color(1, 1, 1, 0);
		if (_waiting is { } w) Say(w.text, w.warn);
		_waiting = null;
	}

	void Say(string text, bool warn)
	{
		_text.Text = text;
		_pill.AddThemeStyleboxOverride("panel", UiKit.Pill(warn ? "peach" : "cream", 56, 22, 8));
		_pill.ResetSize();
		_tween?.Kill();
		_tween = CreateTween();
		_tween.TweenProperty(_pill, "modulate:a", 1f, 0.25f);
		_tween.TweenInterval(2.6f);
		_tween.TweenProperty(_pill, "modulate:a", 0f, 0.3f);
	}

	public override void _ExitTree()
	{
		if (_me == this) _me = null;
	}
}
