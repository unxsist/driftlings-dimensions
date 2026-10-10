using System;
using System.Collections.Generic;
using Driftlings.Net;
using Driftlings.Sim;
using Godot;
using Input = Driftlings.Sim.Input;

namespace Driftlings.Play;

/**
 * Watching someone's ranked run, from a leaderboard's row (the server keeps each player's best:
 * `GET /api/replays/<level>/<player>`): the level opens, and the run plays itself in it as the
 * level's own solution does (`PlaySession.PlaySolution`), straight in, no intro card. What's watched
 * never counts: no stars, no best, no run sent. A restart hands the level back to the player. Back
 * from it goes where the row was.
 */
public static class Watch
{
	/** A run to watch: its level (`c:<file>` or `u:<code>`), whose it is, its inputs, and the level it was played on. */
	public sealed record Run(string LevelKey, string Name, IReadOnlyList<Input> Inputs, string Fingerprint);

	/** The run to play once its level is up. */
	static Run? _pending;
	/** The run playing now (null: the player's own play). */
	public static Run? Now { get; private set; }
	/** The hub's board it was picked from (null: it came from an island's sheet, or nowhere). */
	static string? _board;

	/** Play that doesn't count: the level's own solution (`--solve`), or someone's run being watched. */
	public static bool Solving => Main.Args.ContainsKey("solve") || Now != null;

	/**
	 * Fetch a row's run and open its level to watch it (`board`: the hub's board it's on, to come
	 * back to). `failed` gets why not, in the player's words.
	 */
	public static async void Start(SceneTree tree, string levelKey, BoardRow row, string? board, Action<string> failed)
	{
		try
		{
			var r = await Runs.RankedRun(levelKey, row.PlayerId);
			if (r.SimVersion != Sim.Version.SIM_VERSION.ToString())
			{
				failed(Ui.Words.T("watch.failed"));
				return;
			}
			Replay replay;
			try
			{
				replay = ReplayCodec.Decode(r.Replay);
			}
			catch (Exception)
			{
				failed(Ui.Words.T("watch.failed"));
				return;
			}
			// (Ranked runs are played on the level's own seed: one on another can't be shown as it went.)
			if (replay.Seed != 1)
			{
				failed(Ui.Words.T("watch.failed"));
				return;
			}
			var run = new Run(levelKey, r.Name != "" ? r.Name : row.Name, replay.Inputs, r.Fingerprint);
			if (levelKey.StartsWith("u:"))
			{
				var d = await Islands.Get(levelKey[2..]);
				(_pending, _board) = (run, null);
				Hub.Island.Play(tree, d);
			}
			else if (levelKey.StartsWith("c:") && Array.IndexOf(Levels.Campaign.CAMPAIGN3, levelKey[2..]) >= 0)
			{
				(_pending, _board) = (run, board);
				Main.Picked = levelKey[2..];
				Main.Args.Remove("level");
				tree.ChangeSceneToFile("res://scenes/main.tscn");
			}
			else failed(Ui.Words.T("watch.failed"));
		}
		catch (Exception e)
		{
			GD.Print($"[watch] {levelKey} {row.PlayerId}: {e.Message}");
			failed(e is ApiError { Code: "not_found" } ? Ui.Words.T("watch.failed") : Ui.Words.T("watch.away"));
		}
	}

	/** Whether a level about to load is to be watched (it isn't marked as played). */
	public static bool Coming => _pending != null;

	/**
	 * The level is up (Main): if it's the one a run was fetched for, the run plays in it. True if
	 * it does. A level that has changed since the run was played can't show it.
	 */
	public static bool Begin(Main main)
	{
		Now = null;
		if (_pending is not { } w)
		{
			_board = null;
			return false;
		}
		_pending = null;
		if (Hub.Island.KeyOf(main.World.Name) != w.LevelKey) return false;
		if (main.World.Gen.Compiled.Fingerprint != w.Fingerprint)
		{
			main.Session.Tell(Ui.Words.T("watch.failed"), 5);
			return false;
		}
		main.Session.PlaySolution(w.Inputs);
		Now = w;
		main.Session.Tell(Ui.Words.T("watch.playing", ("name", w.Name)), 6);
		return true;
	}

	/** The player takes the level back (a restart): from here on it's their own play. */
	public static void Stop() => Now = null;

	/** Back from a run watched from the hub's boards: to that board. False if it wasn't. */
	public static bool Back(SceneTree tree)
	{
		if (_board is not { } board) return false;
		_board = null;
		Now = null;
		Hub.HubPage.Want = ("boards", board);
		tree.ChangeSceneToFile("res://scenes/community.tscn");
		return true;
	}
}
