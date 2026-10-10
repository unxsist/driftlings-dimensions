using System;
using Driftlings.Net;
using Driftlings.Sim;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Play;

/**
 * The ranking on the results card (apps/game/src/v2/play/ranking.ts): a passed run goes to the
 * community server (which plays it again before ranking it), and the card shows where it landed
 * on the level's board. Offline, the run waits in the queue and the card says so. The level's own
 * solution, and runs that didn't pass, aren't sent; the board still shows. The run's statistics
 * and a community island's play count go from here too (play3.ts onFinish).
 */
public static class Ranking
{
	public static void Fill(Card c, Main main, Score3 score, int ticks)
	{
		var key = Hub.Island.KeyOf(main.World?.Name);
		var session = main.Session;
		if (key == null || session == null) return;
		// (The level's own solution, or someone's run watched: not sent, not counted.)
		var solved = Watch.Solving;
		var send = score.Passed && !solved && session.Sim.Seed == 1 && Api.Writes;
		if (!solved)
		{
			LevelStats.Finished(session, score.Passed, score.Stars, ticks);
			// (A run that's sent counts its island's play on the server: counted here only when it isn't.)
			if (key.StartsWith("u:") && Api.Writes && !send) Quietly(Islands.RecordPlay(key[2..], score.Passed));
		}
		var slot = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		slot.AddThemeConstantOverride("separation", 8);
		var line = UiKit.Text(Words.T("rank.asking"), 15, UiKit.Ink2, "body", 800);
		line.HorizontalAlignment = HorizontalAlignment.Center;
		line.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		line.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		slot.AddChild(line);
		c.Body.AddChild(slot);
		var run = send
			? new Runs.Played(key, [.. session.Log], session.Sim.Seed, ticks, score.Saved, score.Total, main.World!.Gen.Compiled.Fingerprint)
			: null;
		Go(slot, line, run, key, solved);
	}

	static async void Go(VBoxContainer slot, Label line, Runs.Played? run, string key, bool solved)
	{
		try
		{
			if (run != null)
			{
				var out_ = await Runs.Submit(run);
				if (!GodotObject.IsInstanceValid(line)) return;
				if (out_.Queued)
				{
					line.Text = Words.T("rank.queued");
					return;
				}
				var r = out_.Result!;
				line.Text = r.Rank is not { } rank
					? Words.T("rank.notYet")
					: r.Improved
						? Words.T("rank.best", ("rank", rank), ("total", r.Total))
						: Words.T("rank.placed", ("rank", rank), ("total", r.Total), ("best", r.Best?.Score ?? r.Score));
			}
			else if (Api.Writes && Watch.Now == null) line.Text = solved ? Words.T("rank.solved") : Words.T("rank.notEnough");
			else line.Visible = false;
			LeaderboardResponse? board = null;
			try
			{
				board = await Runs.Board(key, true, 5);
			}
			catch (Exception)
			{
				board = null;
			}
			if (board is { Top.Count: > 0 } && GodotObject.IsInstanceValid(slot))
			{
				var list = BoardList.Make(board.Top, board.Me, board.Around ?? [], true);
				list.CustomMinimumSize = new Vector2(380, 0);
				list.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
				slot.AddChild(list);
			}
		}
		catch (Exception e)
		{
			if (!GodotObject.IsInstanceValid(line)) return;
			line.Visible = true;
			line.Text = e is ApiError { Code: "sim_outdated" } ? Words.T("rank.outdated") : Words.T("rank.away");
		}
	}

	static async void Quietly(System.Threading.Tasks.Task t)
	{
		try
		{
			await t;
		}
		catch (Exception)
		{
			/* a play count that didn't reach the server is no matter */
		}
	}
}
