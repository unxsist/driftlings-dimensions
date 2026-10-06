using System;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Ui;

/**
 * The end of a level (apps/game/src/v2/play/cards.ts, the results): a wooden board with how many
 * came home against how many were needed, the stars, the score's lines and the time, and Try
 * again.
 */
public partial class ResultsCard : CanvasLayer
{
	public event Action? Again, Levels;

	/** Its sprites built ahead (each is scaled on the CPU the first time), so the card comes up without a stall. */
	public static void Prepare()
	{
		UiKit.Nine("panel", new(92, 92), new(36, 36), new(40, 30));
		foreach (var c in new[] { "moss", "peach", "cream" }) UiKit.Pill(c, 52, 24, 6);
		GD.Load<Texture2D>("res://ui/star_on.png");
		GD.Load<Texture2D>("res://ui/star_off.png");
	}

	public static ResultsCard Show(Node parent, Score3 score, PathLevel level, int ticks)
	{
		var c = new ResultsCard { Name = "Results", Layer = 8 };
		parent.AddChild(c);
		var dim = new ColorRect { Color = new Color(0.27f, 0.12f, 0.35f, 0.45f), MouseFilter = Control.MouseFilterEnum.Stop };
		dim.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		c.AddChild(dim);
		var board = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(40, 30)));
		board.SetAnchorsPreset(Control.LayoutPreset.Center);
		board.GrowHorizontal = board.GrowVertical = Control.GrowDirection.Both;
		board.CustomMinimumSize = new Vector2(440, 0);
		c.AddChild(board);
		var v = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		v.AddThemeConstantOverride("separation", 10);
		board.AddChild(v);
		var title = UiKit.Text(score.Passed ? (score.Stars >= 3 ? "Wonderful!" : "Home they come!") : "Not quite…", 34, UiKit.InkStrong, "title", 600);
		title.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(title);
		var stars = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		stars.AddThemeConstantOverride("separation", 6);
		for (var i = 0; i < 3; i++)
		{
			var tex = GD.Load<Texture2D>(i < score.Stars ? "res://ui/star_on.png" : "res://ui/star_off.png");
			stars.AddChild(new TextureRect { Texture = tex, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(64, 64) });
		}
		v.AddChild(stars);
		var t = ticks / PathSim.TPS;
		var sub = UiKit.Text($"{score.Saved} of {level.Driftlings} home · {level.SaveQuota} needed · {t / 60}:{t % 60:00}", 17, UiKit.Ink2, "body", 800);
		sub.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(sub);
		foreach (var line in score.Lines)
		{
			var row = new HBoxContainer();
			var l = UiKit.Text(line.Label, 15, UiKit.Ink, "body", 700);
			l.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
			row.AddChild(l);
			row.AddChild(UiKit.Text(line.Points.ToString("N0"), 15, UiKit.InkStrong, "title", 600));
			v.AddChild(row);
		}
		var total = UiKit.Text(score.Total.ToString("N0"), 40, UiKit.InkStrong, "title", 600);
		total.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(total);
		var again = new Button { Text = "Try again", FocusMode = Control.FocusModeEnum.None, CustomMinimumSize = new Vector2(220, 52), SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter, MouseDefaultCursorShape = Control.CursorShape.PointingHand };
		var box = UiKit.Pill(score.Passed ? "moss" : "peach", 52, 28, 6);
		foreach (var k in new[] { "normal", "hover", "pressed" }) again.AddThemeStyleboxOverride(k, box);
		again.AddThemeFontOverride("font", UiKit.Font("title", 600));
		again.AddThemeFontSizeOverride("font_size", 22);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) again.AddThemeColorOverride(k, UiKit.Cream);
		again.Pressed += () => c.Again?.Invoke();
		var buttons = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		buttons.AddThemeConstantOverride("separation", 16);
		var levels = new Button { Text = "Levels", FocusMode = Control.FocusModeEnum.None, CustomMinimumSize = new Vector2(160, 52), MouseDefaultCursorShape = Control.CursorShape.PointingHand };
		var lbox = UiKit.Pill("cream", 52, 24, 6);
		foreach (var k in new[] { "normal", "hover", "pressed" }) levels.AddThemeStyleboxOverride(k, lbox);
		levels.AddThemeFontOverride("font", UiKit.Font("title", 600));
		levels.AddThemeFontSizeOverride("font_size", 22);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) levels.AddThemeColorOverride(k, UiKit.InkStrong);
		levels.Pressed += () => c.Levels?.Invoke();
		again.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		buttons.AddChild(levels);
		buttons.AddChild(again);
		v.AddChild(buttons);
		return c;
	}
}
