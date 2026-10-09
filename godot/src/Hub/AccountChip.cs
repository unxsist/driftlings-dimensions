using System;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * The account chip in the hub's corner (hub/accountChip.ts): this device's cozy name on a cream
 * felt pill with a Driftling's head; a tap opens your account under it (AccountPane): rename, and
 * links to keep it on other devices. A tap outside, or Escape, closes it.
 */
public partial class AccountChip : PanelContainer
{
	Label _name = null!;
	TextureRect _head = null!;
	CanvasLayer? _pop;
	bool _over;

	public AccountChip()
	{
		Name = "AccountChip";
		MouseFilter = MouseFilterEnum.Stop;
		MouseDefaultCursorShape = CursorShape.PointingHand;
		AddThemeStyleboxOverride("panel", UiKit.Pill("cream", 58, 16, 4));
		var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
		row.AddThemeConstantOverride("separation", 8);
		AddChild(row);
		_head = UiKit.Picture("head_home", 38);
		_head.SizeFlagsVertical = SizeFlags.ShrinkCenter;
		row.AddChild(_head);
		_name = UiKit.Text(Words.T("acct.guest"), 18, UiKit.InkStrong, "title", 600);
		_name.ClipText = true;
		_name.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		_name.VerticalAlignment = VerticalAlignment.Center;
		row.AddChild(_name);
		row.AddChild(Look.Icon("caret", 18, "#6e3a22", 2.4f));
		TooltipText = Words.T("acct.yours");
		MouseEntered += () =>
		{
			_over = true;
			Glow();
			Audio.Sound.Me?.Sfx("uiHover");
		};
		MouseExited += () =>
		{
			_over = false;
			Glow();
		};
		Resized += () => PivotOffset = new Vector2(Size.X / 2, -40);
	}

	public override void _EnterTree()
	{
		Account.Changed += OnAccount;
		Paint();
	}

	public override void _ExitTree() => Account.Changed -= OnAccount;

	void OnAccount(Account.Notice? notice)
	{
		Paint();
		if (notice != null) AccountPane.Tell(this, notice);
	}

	void Paint()
	{
		var p = Account.Player;
		_name.Text = p?.Name ?? Words.T("acct.guest");
		// (A short name keeps the chip small; a long one is trimmed at the chip's widest.)
		_name.CustomMinimumSize = new Vector2(MathF.Min(UiKit.Font("title", 600).GetStringSize(_name.Text, HorizontalAlignment.Left, -1, 18).X + 2, Narrow ? 0 : 200), 0);
		_name.Visible = !Narrow;
		// A linked account's head glows a little.
		_head.Modulate = p?.Linked == true ? new Color(1.1f, 1.08f, 0.95f) : Colors.White;
		ResetSize();
	}

	bool Narrow => IsInsideTree() && GetViewportRect().Size.X <= 700;

	void Glow()
	{
		var on = _over || _pop != null;
		SelfModulate = on ? new Color(1.1f, 1.07f, 0.96f) : Colors.White;
		RotationDegrees = on && !Settings.Current.Access.ReduceMotion ? -2 : 0;
	}

	public override void _GuiInput(InputEvent e)
	{
		if (e is InputEventMouseButton { ButtonIndex: MouseButton.Left, Pressed: false } && GetGlobalRect().HasPoint(((InputEventMouseButton)e).GlobalPosition))
		{
			Audio.Sound.Me?.Sfx("uiClick");
			Toggle(_pop == null);
			AcceptEvent();
		}
	}

	/** Open your account under the chip, or close it. */
	public void Toggle(bool open)
	{
		if (!open)
		{
			_pop?.QueueFree();
			_pop = null;
			Glow();
			return;
		}
		if (_pop != null) return;
		_pop = new CanvasLayer { Layer = 12, Name = "Account" };
		AddChild(_pop);
		var catcher = new Control { MouseFilter = MouseFilterEnum.Stop };
		catcher.SetAnchorsPreset(LayoutPreset.FullRect);
		catcher.GuiInput += ev =>
		{
			if (ev is InputEventMouseButton { Pressed: true }) Toggle(false);
		};
		_pop.AddChild(catcher);
		var view = GetViewportRect().Size;
		var w = MathF.Min(384, view.X - 24);
		var panel = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(22, 22)));
		var r = GetGlobalRect();
		panel.Position = new Vector2(Math.Clamp(r.End.X + 12 - w, 12, view.X - 12 - w), r.End.Y + 6);
		panel.CustomMinimumSize = new Vector2(w, 0);
		panel.AddChild(new AccountPane());
		// (Its words change as the account does: it fits them each time.)
		panel.MinimumSizeChanged += () => panel.ResetSize();
		_pop.AddChild(panel);
		Glow();
	}

	public override void _UnhandledKeyInput(InputEvent e)
	{
		if (_pop != null && e is InputEventKey { Pressed: true, Keycode: Key.Escape })
		{
			Toggle(false);
			GetViewport().SetInputAsHandled();
		}
	}

	/** The popover is open (Escape is the chip's, not the page's). */
	public bool Open => _pop != null;
}
