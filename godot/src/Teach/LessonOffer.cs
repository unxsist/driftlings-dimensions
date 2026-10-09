using System;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * The first lesson, offered gently on the way into the campaign's first level from the galaxy
 * (apps/game/src/v2/galaxy/lessonOffer.ts; the main menu's Play already leads someone new there): a
 * little felt card over the dimmed map, a Driftling's head peeking over its top. "Play the first
 * lesson" goes to the lesson's islet (which goes on to the level after); "Straight to …" counts it
 * skipped, as the lesson's own Skip does, and goes to the level; Escape or a tap beside the card
 * just closes it.
 */
public partial class LessonOffer : CanvasLayer
{
	string _level = "";
	PanelContainer _card = null!;
	Control _stack = null!;
	float _t;

	/**
	 * On the way into `level` from the galaxy: offer the lesson if it's the one for it (true: the
	 * offer is up, and the way in waits on it).
	 */
	public static bool Offer(Node parent, string level)
	{
		if (!Prologue.Offered(level)) return false;
		Show(parent, level);
		return true;
	}

	/** The offer, whoever it's for (`--offer`, for captures). */
	public static void Show(Node parent, string level) => parent.AddChild(new LessonOffer { Name = "LessonOffer", Layer = 7, _level = level });

	public override void _Ready()
	{
		var root = new Control { MouseFilter = Control.MouseFilterEnum.Stop };
		root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		root.GuiInput += e =>
		{
			if (e is InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) Close();
		};
		AddChild(root);
		var g = new Gradient();
		g.SetColor(0, new Color(60 / 255f, 35 / 255f, 60 / 255f, 0.12f));
		g.SetColor(1, new Color(46 / 255f, 22 / 255f, 50 / 255f, 0.55f));
		var dim = new TextureRect { Texture = new GradientTexture2D { Gradient = g, Fill = GradientTexture2D.FillEnum.Radial, FillFrom = new Vector2(0.5f, 0.5f), FillTo = new Vector2(1.1f, 1.1f), Width = 64, Height = 64 }, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = Control.MouseFilterEnum.Ignore };
		dim.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		root.AddChild(dim);
		var centre = new CenterContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		centre.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		root.AddChild(centre);
		// A Driftling's head peeking over the card's top edge.
		var stack = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		stack.AddThemeConstantOverride("separation", -12);
		centre.AddChild(stack);
		var head = UiKit.Picture("head_home", 60);
		head.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		head.ZIndex = 1;
		stack.AddChild(head);
		_card = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(30, 30), new(22, 18)));
		_card.CustomMinimumSize = new Vector2(MathF.Min(480, GetViewport().GetVisibleRect().Size.X - 32), 0);
		stack.AddChild(_card);
		_stack = stack;
		var col = new VBoxContainer();
		col.AddThemeConstantOverride("separation", 8);
		_card.AddChild(col);
		var title = UiKit.Text(Words.T("galaxy.lessonTitle"), 28, UiKit.InkStrong, "title", 600);
		title.HorizontalAlignment = HorizontalAlignment.Center;
		title.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		col.AddChild(title);
		var text = UiKit.Text(Words.T("galaxy.lessonText"), 16, UiKit.Ink2, "body", 700);
		text.HorizontalAlignment = HorizontalAlignment.Center;
		text.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		col.AddChild(text);
		var acts = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		acts.AddThemeConstantOverride("separation", 8);
		col.AddChild(acts);
		var go = UiKit.PillButton(Words.T("galaxy.lessonGo"), "moss", "play", 52, true);
		go.CustomMinimumSize = new Vector2(MathF.Min(300, _card.CustomMinimumSize.X - 44), 52);
		go.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		go.Pressed += () => Prologue.Go(GetTree());
		acts.AddChild(go);
		var name = Words.LevelName(_level, LevelSpecName(_level));
		var skip = UiKit.PillButton(Words.T("galaxy.lessonSkip", ("name", name)), "cream", null, 46, false, 17);
		skip.CustomMinimumSize = go.CustomMinimumSize with { Y = 46 };
		skip.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		skip.Pressed += () =>
		{
			Prologue.MarkDone();
			Prologue.Play(GetTree(), _level);
		};
		acts.AddChild(skip);
		stack.Resized += () => stack.PivotOffset = new Vector2(stack.Size.X / 2, 0);
	}

	static string LevelSpecName(string level) => Levels.LevelSpec.Parse(Main.LevelText(level)).Name;

	void Close()
	{
		Audio.Sound.Me?.Sfx("uiBack");
		QueueFree();
	}

	public override void _Input(InputEvent e)
	{
		if (e is not InputEventKey { Pressed: true, Echo: false, Keycode: Key.Escape }) return;
		GetViewport().SetInputAsHandled();
		Close();
	}

	public override void _Process(double delta)
	{
		// It swings in (still, with reduced motion).
		if (Settings.Current.Access.ReduceMotion) return;
		_t += (float)delta;
		var k = MathF.Exp(-5 * _t);
		_stack.Rotation = -0.05f * k * MathF.Cos(8 * _t);
		_stack.Modulate = new Color(1, 1, 1, MathF.Min(1, _t / 0.3f));
	}
}
