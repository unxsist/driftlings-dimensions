using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;
using Driftlings.Js;
using Godot;

namespace Driftlings.Create;

/** A clear the maker kept: the run that proves the island can be done (and its score). */
public sealed class KeptClear
{
	/** The run as a replay string (ReplayCodec). */
	public string Replay { get; set; } = "";
	public int Saved { get; set; }
	public int Total { get; set; }
	public long Score { get; set; }
	public int Stars { get; set; }
	public int Ticks { get; set; }
	/** The level's gameplay key when it was played (Editor.ClearKey): the clear holds while it's unchanged. */
	public string Key { get; set; } = "";
	public long At { get; set; }
}

/** Where an island was shared. */
public sealed class Shared
{
	public string Code { get; set; } = "";
	public string Url { get; set; } = "";
	public long At { get; set; }
	public string Key { get; set; } = "";
}

/**
 * One of the player's islands (create/drafts.ts Island): a draft, maybe with a kept clear and
 * where it was shared. The spec is kept as its JSON text (the rules read it back exactly, key
 * order and all); its picture is a WebP beside it.
 */
public sealed class IslandRecord
{
	public string Id { get; set; } = "";
	public string Spec { get; set; } = "";
	public KeptClear? Clear { get; set; }
	public long Created { get; set; }
	public long Updated { get; set; }
	public Shared? Published { get; set; }

	[JsonIgnore]
	JsObject? _spec;

	/** The spec as a tree (read once). */
	[JsonIgnore]
	public JsObject Tree
	{
		get => _spec ??= Create.Spec.Parse(Spec);
		set
		{
			_spec = value;
			Spec = Create.Spec.Write(value);
		}
	}
}

/** The drafts' JSON, made at build time (no reflection: safe for trimmed, ahead-of-time builds). */
[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, WriteIndented = true, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(IslandRecord))]
internal sealed partial class DraftJson : JsonSerializerContext;

/**
 * The player's islands, kept in `user://create/` (one `<id>.json` each, its picture `<id>.webp`)
 * and which was open last. Scripted runs (captures) keep nothing: they work in memory.
 */
public static class Drafts
{
	const string Dir = "user://create";
	static readonly Dictionary<string, IslandRecord> Memory = [];
	static bool Keep => !Ui.Settings.Scripted;

	public static long Now => (long)(Time.GetUnixTimeFromSystem() * 1000);

	static string PathOf(string id, string ext) => $"{Dir}/{id}.{ext}";

	public static List<IslandRecord> List()
	{
		var all = new Dictionary<string, IslandRecord>(Memory);
		if (Keep && DirAccess.Open(Dir) is { } d)
			foreach (var f in d.GetFiles())
				if (f.EndsWith(".json") && f[..^5] is var id && !all.ContainsKey(id) && Get(id) is { } rec) all[id] = rec;
		var list = new List<IslandRecord>(all.Values);
		list.Sort((a, b) => b.Updated.CompareTo(a.Updated));
		return list;
	}

	public static IslandRecord? Get(string id)
	{
		if (Memory.TryGetValue(id, out var m)) return m;
		if (!Keep || !Godot.FileAccess.FileExists(PathOf(id, "json"))) return null;
		try
		{
			var rec = JsonSerializer.Deserialize(Godot.FileAccess.GetFileAsString(PathOf(id, "json")), DraftJson.Default.IslandRecord);
			if (rec != null) Memory[id] = rec;
			return rec;
		}
		catch (Exception e)
		{
			GD.PushWarning($"[create] couldn't read the island {id}: {e.Message}");
			return null;
		}
	}

	/** Keep an island (written to a temporary file, then moved over the old one). */
	public static void Put(IslandRecord rec)
	{
		Memory[rec.Id] = rec;
		if (!Keep) return;
		DirAccess.MakeDirRecursiveAbsolute(Dir);
		var tmp = PathOf(rec.Id, "json.tmp");
		using (var f = Godot.FileAccess.Open(tmp, Godot.FileAccess.ModeFlags.Write))
			f?.StoreString(JsonSerializer.Serialize(rec, DraftJson.Default.IslandRecord));
		DirAccess.RenameAbsolute(tmp, PathOf(rec.Id, "json"));
	}

	public static void Delete(string id)
	{
		Memory.Remove(id);
		Pictures.Remove(id);
		if (!Keep) return;
		DirAccess.RemoveAbsolute(PathOf(id, "json"));
		DirAccess.RemoveAbsolute(PathOf(id, "webp"));
	}

	static readonly Dictionary<string, Texture2D?> Pictures = [];

	/** An island's picture (null: not pictured yet; its first test takes one). */
	public static Texture2D? Picture(string id)
	{
		if (Pictures.TryGetValue(id, out var t)) return t;
		var path = PathOf(id, "webp");
		Texture2D? tex = null;
		if (Godot.FileAccess.FileExists(path))
		{
			var img = new Image();
			if (img.LoadWebpFromBuffer(Godot.FileAccess.GetFileAsBytes(path)) == Error.Ok) tex = ImageTexture.CreateFromImage(img);
		}
		return Pictures[id] = tex;
	}

	/** The picture's bytes (WebP), to upload. */
	public static byte[]? PictureBytes(string id) => Keep && Godot.FileAccess.FileExists(PathOf(id, "webp")) ? Godot.FileAccess.GetFileAsBytes(PathOf(id, "webp")) : null;

	public static void PutPicture(string id, Image img)
	{
		Pictures[id] = ImageTexture.CreateFromImage(img);
		if (!Keep) return;
		DirAccess.MakeDirRecursiveAbsolute(Dir);
		img.SaveWebp(PathOf(id, "webp"), true, 0.82f);
	}

	/** Which island was open last (to come back to it). */
	public static string? Last
	{
		get => Keep && Godot.FileAccess.FileExists($"{Dir}/last") ? Godot.FileAccess.GetFileAsString($"{Dir}/last").Trim() : null;
		set
		{
			if (!Keep || value == null) return;
			DirAccess.MakeDirRecursiveAbsolute(Dir);
			using var f = Godot.FileAccess.Open($"{Dir}/last", Godot.FileAccess.ModeFlags.Write);
			f?.StoreString(value);
		}
	}

	/** A fresh id for a new island: letters and digits, safe as a level id. */
	public static string NewId()
	{
		const string a = "abcdefghjkmnpqrstuvwxyz23456789";
		var s = "isle-";
		for (var k = 0; k < 8; k++) s += a[Random.Shared.Next(a.Length)];
		return s;
	}

	/** The skills a new island starts with in each world (its own signature skill among them). */
	static JsObject StartSkills(string world) => world switch
	{
		"crystal" => new JsObject().Set("guide", 2).Set("prism", 1),
		"cloud" => new JsObject().Set("guide", 2).Set("floater", 2),
		"mushroom" => new JsObject().Set("guide", 2).Set("lantern", 1),
		"cove" => new JsObject().Set("guide", 2).Set("raft", 2),
		_ => new JsObject().Set("guide", 2).Set("builder", 1),
	};

	/**
	 * A cozy start (drafts.ts templateSpec): the portal, a gently bending path and the lantern-tree
	 * home, with a meadow beside it, in the chosen world. Everything else is the maker's.
	 */
	public static JsObject Template(string world, string id)
	{
		string start = Ops.IdWord("start"), home = Ops.IdWord("home");
		return new JsObject()
			.Set("format", 2)
			.Set("id", id)
			.Set("name", Ui.Words.T($"world.{world}.myIsland"))
			.Set("world", world)
			.Set("meta", new JsObject().Set("about", ""))
			.Set("hint", "")
			.Set("driftlings", 10)
			.Set("quota", 7)
			.Set("release", 2)
			.Set("time", 300)
			.Set("par", 60)
			.Set("stars", new JsArray().Add(7000).Add(9000))
			.Set("skills", StartSkills(world))
			.Set("nodes", new JsObject()
				.Set(start, new JsObject().Set("at", Spec.Pair(12, 24)).Set("h", 0).Set("entrance", true))
				.Set(home, new JsObject().Set("at", Spec.Pair(38, 24)).Set("h", 0.5).Set("exit", true)))
			.Set("edges", new JsArray().Add(new JsObject().Set("from", start).Set("to", home).Set("via", new JsArray().Add(Spec.Pair(19, 21.5)).Add(Spec.Pair(29, 26.5)))))
			.Set("lands", new JsArray().Add(new JsObject().Set("at", Spec.Pair(24, 33)).Set("r", 5).Set("h", 0.4)))
			.Set("decor", new JsObject().Set("auto", "full"));
	}

	/** A new island in a world, kept. */
	public static IslandRecord Make(string world)
	{
		var id = NewId();
		var rec = new IslandRecord { Id = id, Created = Now, Updated = Now };
		rec.Tree = Template(world, id);
		Put(rec);
		return rec;
	}
}
