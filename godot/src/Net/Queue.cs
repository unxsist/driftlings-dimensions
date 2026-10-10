using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Driftlings.Net;

/**
 * Runs that couldn't reach the server wait here (apps/game/src/v2/net/queue.ts; in user://net.json)
 * and go up when it's back: at the next start, and whenever the community is found again. The
 * queue is capped; runs the server can never accept are dropped rather than retried forever.
 */
public static class Queue
{
	/** At most this many runs wait; the oldest go first when it's full. */
	public const int Cap = 40;
	/** A run that keeps failing on the server's side is given up after this many tries. */
	const int MaxTries = 5;

	/** The server will never take these, however often we ask. */
	static readonly string[] NonRetryable = ["sim_outdated", "score_mismatch", "level_mismatch", "bad_replay", "run_unfinished", "bad_request", "too_large", "not_found", "forbidden", "banned"];

	/** What a flush did. */
	public sealed record Flushed(List<(QueuedRun entry, RunResponse result)> Sent, List<(QueuedRun entry, string code)> Dropped, int Left);

	static Task<Flushed>? _flushing;
	static readonly Random Rng = new();

	public static IReadOnlyList<QueuedRun> Waiting => NetStore.Data.Queue;

	/** Put a run in the queue for later. */
	public static QueuedRun Add(RunRequest run)
	{
		var at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
		var entry = new QueuedRun { Id = $"{Base36(at)}-{Base36(Rng.NextInt64(36L * 36 * 36 * 36 * 36 * 36))}", Run = run, At = at };
		var list = NetStore.Data.Queue;
		list.Add(entry);
		if (list.Count > Cap) list.RemoveRange(0, list.Count - Cap);
		NetStore.Save();
		return entry;
	}

	/** Runs that waited somewhere else (a browser save brought in) joined to these: oldest first, none twice. How many came. */
	public static int Join(IEnumerable<QueuedRun> runs)
	{
		var list = NetStore.Data.Queue;
		var added = 0;
		foreach (var r in runs)
		{
			if (list.Exists(x => x.Id == r.Id)) continue;
			list.Add(r);
			added++;
		}
		if (added == 0) return 0;
		list.Sort((a, b) => a.At.CompareTo(b.At));
		if (list.Count > Cap) list.RemoveRange(0, list.Count - Cap);
		NetStore.Save();
		return added;
	}

	static string Base36(long v)
	{
		const string digits = "0123456789abcdefghijklmnopqrstuvwxyz";
		if (v == 0) return "0";
		var s = "";
		for (; v > 0; v /= 36) s = digits[(int)(v % 36)] + s;
		return s;
	}

	/** Send every waiting run, oldest first. Stops at the first sign the server is out of reach. */
	public static Task<Flushed> Flush()
	{
		return _flushing ??= Go();

		static async Task<Flushed> Go()
		{
			var sent = new List<(QueuedRun, RunResponse)>();
			var dropped = new List<(QueuedRun, string)>();
			try
			{
				foreach (var entry in NetStore.Data.Queue.ToArray())
				{
					try
					{
						var result = await Account.Authed("POST", "/api/runs", NetJson.Default.RunResponse, Api.Body(entry.Run, NetJson.Default.RunRequest));
						sent.Add((entry, result));
						Remove(entry.Id);
					}
					catch (OfflineError)
					{
						Health.MarkOffline();
						break;
					}
					catch (ApiError e) when (Array.IndexOf(NonRetryable, e.Code) >= 0)
					{
						dropped.Add((entry, e.Code));
						Remove(entry.Id);
					}
					catch (ApiError e) when (e.Code is "rate_limited" or "quota")
					{
						break;
					}
					catch (Exception)
					{
						// Something else on the server's side: try again another time, but not forever.
						Bump(entry.Id);
					}
				}
			}
			finally
			{
				_flushing = null;
			}
			return new Flushed(sent, dropped, NetStore.Data.Queue.Count);
		}
	}

	static void Remove(string id)
	{
		NetStore.Data.Queue.RemoveAll(q => q.Id == id);
		NetStore.Save();
	}

	static void Bump(string id)
	{
		var q = NetStore.Data.Queue.Find(x => x.Id == id);
		if (q == null) return;
		if (++q.Tries >= MaxTries) NetStore.Data.Queue.Remove(q);
		NetStore.Save();
	}
}
