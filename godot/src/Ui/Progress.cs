using System;
using System.Collections.Generic;
using System.Text.Json;
using Godot;

namespace Driftlings.Ui;

/**
 * The player's progress (apps/game/src/v2/ui/progress.ts), kept in user://progress.json: the best
 * result per level, the last level played, and what the player has been introduced to already
 * ("skill:builder", "mech:gust", "world:meadow").
 */
public static class Progress
{
	public sealed record Best(int Stars, long Score, int Saved);

	sealed class Data
	{
		public Dictionary<string, Best> Levels { get; set; } = [];
		public string? Last { get; set; }
		public List<string> Seen { get; set; } = [];
	}

	const string File = "user://progress.json";
	static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, WriteIndented = true };
	static Data? _data;
	/** Every level open (`--unlock-all`, the web's `?unlockAll`). */
	public static bool UnlockAll => Main.Args.ContainsKey("unlock-all");

	static Data D
	{
		get
		{
			if (_data != null) return _data;
			try
			{
				var text = Godot.FileAccess.FileExists(File) ? Godot.FileAccess.GetFileAsString(File) : "";
				_data = text != "" ? JsonSerializer.Deserialize<Data>(text, Json) ?? new() : new();
			}
			catch (Exception e)
			{
				GD.PushWarning($"[progress] couldn't read it: {e.Message}");
				_data = new();
			}
			return _data;
		}
	}

	static void Save()
	{
		using var f = Godot.FileAccess.Open(File, Godot.FileAccess.ModeFlags.Write);
		f?.StoreString(JsonSerializer.Serialize(D, Json));
	}

	public static Best? BestOf(string level) => D.Levels.TryGetValue(level, out var b) ? b : null;
	public static string? LastPlayed => D.Last;

	public static void MarkPlayed(string level)
	{
		D.Last = level;
		Save();
	}

	/** Record a finished run; true if it's a new best score (with a star). */
	public static bool Record(string level, Best r)
	{
		var b = BestOf(level);
		var better = b == null || r.Score > b.Score;
		if (r.Stars > 0 || better) D.Levels[level] = new(Math.Max(b?.Stars ?? 0, r.Stars), Math.Max(b?.Score ?? 0, r.Score), Math.Max(b?.Saved ?? 0, r.Saved));
		Save();
		return better && r.Stars > 0;
	}

	/** A level is open if it's the first, or the one before it has a star. */
	public static bool Unlocked(IReadOnlyList<string> order, string level)
	{
		var k = -1;
		for (var i = 0; i < order.Count; i++) if (order[i] == level) k = i;
		if (k <= 0 || UnlockAll) return true;
		return (BestOf(order[k - 1])?.Stars ?? 0) > 0;
	}

	public static bool HasSeen(string key) => D.Seen.Contains(key);

	public static void MarkSeen(IEnumerable<string> keys)
	{
		foreach (var k in keys) if (!D.Seen.Contains(k)) D.Seen.Add(k);
		Save();
	}
}
