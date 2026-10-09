using System;
using System.Collections.Generic;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Galaxy;

/**
 * A shrine's leaderboard on the galaxy's shrine card (apps/game/src/v2/galaxy/shrineBoard.ts),
 * beside its stars and best: the top three and the player's own place. Asked for once the pointer
 * rests on a shrine a moment, and kept a minute, so sweeping across the map sends nothing. It
 * shows once it has something to show: out of reach, the card says nothing of it.
 */
public static class ShrineBoard
{
	const ulong FreshMs = 60_000, AwayMs = 15_000;
	const double RestSeconds = 0.22;
	static readonly Dictionary<string, (ulong at, LeaderboardResponse? board)> Cache = [];

	/** Add the board for `level` (a campaign file) to the shrine card being drawn for it. */
	public static void Fill(VBoxContainer card, string level)
	{
		var box = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		box.AddThemeConstantOverride("separation", 3);
		card.AddChild(box);
		// (The card fits this shrine's words, however tall the last one's board made it.)
		Fit(box);
		if (Cache.TryGetValue(level, out var hit) && Time.GetTicksMsec() - hit.at < (hit.board != null ? FreshMs : AwayMs))
		{
			Paint(box, hit.board);
			return;
		}
		Rest(box, level);
	}

	static async void Rest(VBoxContainer box, string level)
	{
		await box.ToSignal(box.GetTree().CreateTimer(RestSeconds), SceneTreeTimer.SignalName.Timeout);
		// (Moved on to another shrine meanwhile: nothing asked.)
		if (!GodotObject.IsInstanceValid(box) || !box.IsInsideTree()) return;
		LeaderboardResponse? board = null;
		try
		{
			if (await Health.Status() == ServerStatus.Online) board = await Runs.Board($"c:{level}", true, 3);
		}
		catch (Exception)
		{
			board = null;
		}
		Cache[level] = (Time.GetTicksMsec(), board);
		if (GodotObject.IsInstanceValid(box)) Paint(box, board);
	}

	static void Fit(Control box)
	{
		if (box.GetParent()?.GetParent() is Control card) card.CallDeferred(Control.MethodName.ResetSize);
	}

	static void Paint(VBoxContainer box, LeaderboardResponse? b)
	{
		Fit(box);
		if (b == null)
		{
			box.QueueFree();
			return;
		}
		if (b.Top.Count == 0)
		{
			box.AddChild(Line(Words.T("board.emptyShort")));
			return;
		}
		var list = BoardList.Make(b.Top, b.Me, [], true);
		list.CustomMinimumSize = new Vector2(230, 0);
		box.AddChild(list);
		box.AddChild(Line(b.Me != null ? Words.T("board.youOf", ("rank", Words.Num(b.Me.Rank)), ("total", Words.Num(b.Total))) : Words.T("sheet.players", ("n", b.Total))));
	}

	static Label Line(string text)
	{
		var l = UiKit.Text(text, 13, UiKit.Ink2, "body", 800);
		l.HorizontalAlignment = HorizontalAlignment.Center;
		return l;
	}
}
