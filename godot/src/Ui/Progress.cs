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

	internal sealed class Data
	{
		public Dictionary<string, Best> Levels { get; set; } = [];
		public string? Last { get; set; }
		public List<string> Seen { get; set; } = [];
	}

	const string File = "user://progress.json";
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
				_data = text != "" ? JsonSerializer.Deserialize(text, SaveJson.Default.Data) ?? new() : new();
			}
			catch (Exception e)
			{
				// (A damaged file is kept aside, never written over: it may yet be mended by hand.)
				GD.PushWarning($"[progress] couldn't read it, kept it as {File}.bad: {e.Message}");
				DirAccess.RenameAbsolute(ProjectSettings.GlobalizePath(File), ProjectSettings.GlobalizePath(File + ".bad"));
				_data = new();
			}
			_data.Levels ??= [];
			_data.Seen ??= [];
			return _data;
		}
	}

	/** Keep it: written to a temporary file, then moved over the old one (a crash mid-write loses nothing). */
	static void Save()
	{
		var tmp = File + ".tmp";
		using (var f = Godot.FileAccess.Open(tmp, Godot.FileAccess.ModeFlags.Write))
		{
			if (f == null) return;
			f.StoreString(JsonSerializer.Serialize(D, SaveJson.Default.Data));
		}
		DirAccess.RenameAbsolute(ProjectSettings.GlobalizePath(tmp), ProjectSettings.GlobalizePath(File));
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

	/**
	 * Progress from elsewhere (a browser save, Ui/BrowserSave.cs) joined to this: each level's
	 * better result (stars, score and saved, each the higher), everything met in either, and the
	 * last level played if this game has none yet. How many levels and lessons it added to.
	 */
	public static (int levels, int seen) Merge(IReadOnlyDictionary<string, Best> levels, IEnumerable<string> seen, string? last)
	{
		int nl = 0, ns = 0;
		foreach (var (level, r) in levels)
		{
			var b = BestOf(level);
			var next = new Best(Math.Max(b?.Stars ?? 0, r.Stars), Math.Max(b?.Score ?? 0, r.Score), Math.Max(b?.Saved ?? 0, r.Saved));
			if (next == b) continue;
			D.Levels[level] = next;
			nl++;
		}
		foreach (var k in seen)
			if (!D.Seen.Contains(k))
			{
				D.Seen.Add(k);
				ns++;
			}
		if (D.Last == null && last != null) D.Last = last;
		Save();
		return (nl, ns);
	}
}
