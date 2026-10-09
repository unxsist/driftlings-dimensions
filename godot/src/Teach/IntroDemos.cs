using System;
using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * The intro card's live demos (apps/game/src/v2/play/cards.ts showIntro onSlot): every new thing's
 * demos one after another (a skill's own, then the link it works on), in a window of their own
 * beside the words on a wide screen, or between the goal and "New here" when stacked. The "New
 * here" line of the demo on show lights up, and a click on a line shows its demo.
 */
public static class IntroDemos
{
	static readonly StyleBoxFlat Lit = new()
	{
		BgColor = new Color(1, 214 / 255f, 140 / 255f, 0.5f),
		BorderColor = new Color(214 / 255f, 150 / 255f, 70 / 255f, 0.45f),
		BorderWidthLeft = 2, BorderWidthTop = 2, BorderWidthRight = 2, BorderWidthBottom = 2,
		CornerRadiusTopLeft = 12, CornerRadiusTopRight = 12, CornerRadiusBottomLeft = 12, CornerRadiusBottomRight = 12,
		ContentMarginLeft = 6, ContentMarginRight = 6, ContentMarginTop = 2, ContentMarginBottom = 2,
	};
	static readonly StyleBoxFlat Dark = new()
	{
		BgColor = new Color(1, 1, 1, 0),
		ContentMarginLeft = 6, ContentMarginRight = 6, ContentMarginTop = 2, ContentMarginBottom = 2,
	};

	/**
	 * Put the demos of `fresh` on the card (`rows`: its "New here" lines, in the same order). Returns
	 * the lesson of the demo on show (How it works opens at it), or null if there are no demos.
	 */
	public static Func<string?>? Mount(Card c, List<Control> rows, List<Lesson> fresh, Teacher teacher)
	{
		var shows = new List<(DemoWindow.Entry entry, int lesson)>();
		for (var li = 0; li < fresh.Count; li++)
			foreach (var k in fresh[li].Demos)
				if (DemoIslands.Has(k)) shows.Add((DemoWindow.EntryOf(k), li));
		if (shows.Count == 0) return null;
		var entries = shows.ConvertAll(s => s.entry);
		var win = new DemoWindow(teacher, entries, caption: false);
		// The lines in felt patches that light up (the card shows at most a few: the rest are counted).
		var patches = new List<PanelContainer>();
		for (var k = 0; k < rows.Count; k++)
		{
			var row = rows[k];
			var at = row.GetIndex();
			var parent = row.GetParent();
			parent.RemoveChild(row);
			var patch = new PanelContainer { MouseFilter = Control.MouseFilterEnum.Stop };
			patch.AddThemeStyleboxOverride("panel", Dark);
			patch.AddChild(row);
			parent.AddChild(patch);
			parent.MoveChild(patch, at);
			var first = shows.FindIndex(s => s.lesson == k);
			if (first >= 0)
			{
				patch.MouseDefaultCursorShape = Control.CursorShape.PointingHand;
				patch.GuiInput += e =>
				{
					if (e is InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) win.Select(first);
				};
			}
			patches.Add(patch);
		}
		void Light(int i)
		{
			for (var k = 0; k < patches.Count; k++) patches[k].AddThemeStyleboxOverride("panel", k == shows[i].lesson ? Lit : Dark);
		}
		win.Changed += Light;
		Light(0);

		var view = c.GetViewport().GetVisibleRect().Size;
		var body = c.Body;
		if (view.X >= 760 && view.X > view.Y)
		{
			// Side by side: the card wider, the window in a column of its own beside the words.
			c.Width = MathF.Min(1000, view.X - 32);
			var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
			row.AddThemeConstantOverride("separation", 24);
			var pic = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsStretchRatio = 1.2f };
			pic.AddChild(win);
			var words = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
			words.AddThemeConstantOverride("separation", 8);
			foreach (var n in body.GetChildren())
			{
				body.RemoveChild(n);
				words.AddChild(n);
			}
			row.AddChild(pic);
			row.AddChild(words);
			body.AddChild(row);
		}
		else
		{
			// Stacked: the window between the goal and "New here".
			var sep = -1;
			foreach (var n in body.GetChildren())
				if (n is HSeparator)
				{
					sep = n.GetIndex();
					break;
				}
			body.AddChild(win);
			if (sep >= 0) body.MoveChild(win, sep);
		}
		return () => win.IsInsideTree() ? fresh[shows[win.Index].lesson].Thing : null;
	}
}
