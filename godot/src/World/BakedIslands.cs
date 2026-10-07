using System;
using System.IO;
using Godot;

namespace Driftlings.World;

/**
 * Islands baked ahead (the bake is most of a level's load: 0.3 s to a few seconds). The release
 * bakes every level into `res://data/baked/<name>.bake` (`--bake-islands`); a bake is the gzipped
 * field after a key: a hash of the level file and of the rules that baked it. A bake whose key
 * doesn't match (the file or the rules changed since) is never used: the island is baked again at
 * load, and kept in `user://baked/` for next time.
 */
public static class BakedIslands
{
	const string Shipped = "res://data/baked";
	const string Cache = "user://baked";

	/** A level's key: FNV-1a (64-bit) over its file and the rules' stamp. */
	public static ulong Key(string levelText)
	{
		var h = 14695981039346656037UL;
		// (RulesStamp: a hash of the rules' sources, made at build time: Driftlings.csproj.)
		foreach (var c in levelText + "\n" + RulesStamp.Hash)
		{
			h ^= c;
			h *= 1099511628211UL;
		}
		return h;
	}

	/** The baked field's bytes for this level, if a bake with the right key is shipped or cached. */
	public static byte[]? Find(string name, string levelText)
	{
		var key = Key(levelText);
		foreach (var dir in new[] { Shipped, Cache })
		{
			var path = $"{dir}/{name}.bake";
			if (!Godot.FileAccess.FileExists(path)) continue;
			var bytes = Godot.FileAccess.GetFileAsBytes(path);
			if (bytes.Length > 8 && BitConverter.ToUInt64(bytes, 0) == key) return bytes[8..];
		}
		return null;
	}

	/** Keep a bake (into the cache at runtime; into the project with `toProject`, for the release). */
	public static void Save(string name, string levelText, byte[] field, bool toProject = false)
	{
		var dir = toProject ? ProjectSettings.GlobalizePath(Shipped) : ProjectSettings.GlobalizePath(Cache);
		Directory.CreateDirectory(dir);
		using var f = File.Create(Path.Combine(dir, $"{name}.bake"));
		f.Write(BitConverter.GetBytes(Key(levelText)));
		f.Write(field);
	}
}
