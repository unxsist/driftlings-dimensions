using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Driftlings.Sim;

namespace Driftlings.Net;

/**
 * Ranked runs and leaderboards (apps/game/src/v2/net/runs.ts, standings.ts). A finished run goes to
 * the server, which plays it again and ranks its score; while the server is out of reach it waits
 * in the queue (Queue.cs).
 */
public static class Runs
{
	/** A finished run: its level (`c:<file>` or `u:<code>`), every input in tick order, and how it ended. */
	public sealed record Played(string LevelKey, IReadOnlyList<Input> Inputs, long Seed, int Ticks, int Saved, long Score, string Fingerprint);

	/** What became of a run: ranked now (`Result`), or waiting for the server (`Queued`). */
	public sealed record Outcome(bool Queued, RunResponse? Result);

	/** The request body for a run (also what the queue keeps). */
	public static RunRequest Request(Played r) => new()
	{
		LevelKey = r.LevelKey,
		Replay = ReplayCodec.Encode(new Replay(Sim.Version.SIM_VERSION, r.Seed, r.Ticks, [.. r.Inputs])),
		Claimed = new ClaimedResult { Saved = r.Saved, Score = r.Score, Ticks = r.Ticks },
		SimVersion = Sim.Version.SIM_VERSION.ToString(),
		Fingerprint = r.Fingerprint,
	};

	/**
	 * Send a finished run to be ranked. Offline (or the server can't be reached) it's queued and
	 * `Queued` comes back; an outdated game throws ApiError `sim_outdated`.
	 */
	public static async Task<Outcome> Submit(Played r)
	{
		var body = Request(r);
		if (await Health.Status() == ServerStatus.Offline)
		{
			Queue.Add(body);
			return new Outcome(true, null);
		}
		try
		{
			return new Outcome(false, await Account.Authed("POST", "/api/runs", NetJson.Default.RunResponse, Api.Body(body, NetJson.Default.RunRequest)));
		}
		catch (OfflineError)
		{
			Health.MarkOffline();
			Queue.Add(body);
			return new Outcome(true, null);
		}
	}

	/** A level key in a path (the colon stays readable: `/api/leaderboard/c:first-steps`). */
	static string KeyPath(string key) => Uri.EscapeDataString(key).Replace("%3A", ":").Replace("%3a", ":");

	/** A level's board: the top `limit`, plus the player's row and (with `aroundMe`) their neighbours. */
	public static Task<LeaderboardResponse> Board(string levelKey, bool aroundMe = true, int limit = 0, CancellationToken cancel = default)
	{
		var q = new List<string>();
		if (limit > 0) q.Add($"limit={limit}");
		if (aroundMe) q.Add("around=me");
		var qs = q.Count > 0 ? "?" + string.Join('&', q) : "";
		return Account.MaybeAuthed("GET", $"/api/leaderboard/{KeyPath(levelKey)}{qs}", NetJson.Default.LeaderboardResponse, null, new CallOptions(Cancel: cancel));
	}

	/** A ranked run to watch (decode its replay with `ReplayCodec`). */
	public static Task<ReplayResponse> RankedRun(string levelKey, string playerId) =>
		Account.MaybeAuthed("GET", $"/api/replays/{KeyPath(levelKey)}/{Uri.EscapeDataString(playerId)}", NetJson.Default.ReplayResponse);

	/** Every campaign level's board size and the player's place on it, and the overall and world boards'. */
	public static Task<StandingsIndexResponse> StandingsIndex(CancellationToken cancel = default) =>
		Account.MaybeAuthed("GET", "/api/standings", NetJson.Default.StandingsIndexResponse, null, new CallOptions(Cancel: cancel));

	/** A board over many levels ("overall" or "world:<id>"): the top `limit`, plus the player's row and neighbours. */
	public static Task<StandingsResponse> Standings(string scope, bool aroundMe = true, int limit = 0, CancellationToken cancel = default)
	{
		var q = new List<string>();
		if (limit > 0) q.Add($"limit={limit}");
		if (aroundMe) q.Add("around=me");
		var qs = q.Count > 0 ? "?" + string.Join('&', q) : "";
		var path = scope == "overall" ? "/api/standings/overall" : $"/api/standings/world/{Uri.EscapeDataString(scope[6..])}";
		return Account.MaybeAuthed("GET", path + qs, NetJson.Default.StandingsResponse, null, new CallOptions(Cancel: cancel));
	}
}
