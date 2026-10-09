using System;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Play;

/**
 * The level's leaderboard on its intro card (apps/game/src/v2/play/introBoard.ts), before the
 * Driftlings set out: one stitched line with the player's own place (or how many are on it) and a
 * way to the whole board in the community hub. It shows only once there's something to say:
 * offline, or if anything goes wrong, it isn't there at all.
 */
public static class IntroBoard
{
	public static void Mount(Card c, Node parent)
	{
		var key = Hub.Island.KeyOf((parent as Main)?.World?.Name);
		if (key == null) return;
		var box = Patch.Make(new Color(1, 0.98f, 0.93f, 0.5f), 18, 0, 0);
		box.Seam = new Color(160 / 255f, 120 / 255f, 80 / 255f, 0.38f);
		if (box.GetThemeStylebox("panel") is StyleBoxFlat b) (b.ContentMarginLeft, b.ContentMarginRight, b.ContentMarginTop, b.ContentMarginBottom) = (14, 8, 3, 3);
		box.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		box.CustomMinimumSize = new Vector2(MathF.Min(450, 520), 0);
		box.Visible = false;
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 8);
		box.AddChild(row);
		row.AddChild(BoardList.Star(18));
		row.AddChild(UiKit.Text(Words.T("sheet.board"), 16, UiKit.InkStrong, "title", 600));
		var note = UiKit.Text("", 13, UiKit.Ink2, "body", 700);
		note.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		note.VerticalAlignment = VerticalAlignment.Center;
		note.ClipText = true;
		note.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		row.AddChild(note);
		var all = new Button { Text = Words.T("board.seeAll") + " ›", Flat = true, FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand, CustomMinimumSize = new Vector2(0, 40) };
		all.AddThemeFontOverride("font", UiKit.Font("body", 800));
		all.AddThemeFontSizeOverride("font_size", 14);
		foreach (var k in new[] { "font_color", "font_pressed_color" }) all.AddThemeColorOverride(k, new Color("#6e3a22"));
		all.AddThemeColorOverride("font_hover_color", UiKit.InkStrong);
		all.Pressed += () => SeeAll(c, key);
		row.AddChild(all);
		c.Body.AddChild(box);
		Fill(box, note, key);
	}

	/** Where the whole board is: the hub's leaderboards for a campaign level, its sheet for an island. */
	static void SeeAll(Card c, string key)
	{
		var tree = c.GetTree();
		if (key.StartsWith("u:")) Hub.Island.Leave(tree);
		else
		{
			Hub.HubPage.Want = ("boards", key);
			tree.ChangeSceneToFile("res://scenes/community.tscn");
		}
	}

	static async void Fill(Control box, Label note, string key)
	{
		try
		{
			if (await Health.Status() != ServerStatus.Online) return;
			var b = await Runs.Board(key, true, 1);
			if (!GodotObject.IsInstanceValid(box)) return;
			note.Text = b.Top.Count == 0 ? Words.T("sheet.noScores")
				: b.Me != null ? Words.T("board.youOf", ("rank", Words.Num(b.Me.Rank)), ("total", Words.Num(b.Total)))
				: Words.T("sheet.players", ("n", b.Total));
			box.Visible = true;
		}
		catch (Exception)
		{
			// (Out of reach: the card says nothing of it.)
		}
	}
}
