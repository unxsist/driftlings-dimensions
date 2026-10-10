using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Driftlings.Create;
using Driftlings.Levels;
using Godot;

namespace Driftlings.Ui;

/**
 * A browser save brought in: the file the game's website offers (`driftlings-browser-save.json`)
 * with what the web game kept in the browser, joined to this game's own. Its shape:
 *   { "driftlings": "browser-save", "v": 1, "saved": "<ISO date>",
 *     "storage": { "<localStorage key>": "<its raw string>", … },
 *     "drafts": [ <each Create island as the web's IndexedDB kept it> ] }
 * What comes along: each level's better result (ui/progress.ts `driftlings.progress`), the lessons
 * met (`driftlings.seen`), the last level played, the islands made (create/drafts.ts; new ids
 * where they'd clash, none twice), and the community account (`driftlings.net.token`, with the
 * runs that waited for the server) if this game has no linked account of its own. Settings stay
 * this device's. Read with JsonDocument, by hand: nothing here needs reflection (the iPad's build
 * is trimmed), and a value it can't make sense of is passed over, never a reason to fail.
 */
public static class BrowserSave
{
	/** The file's name on the website. */
	public const string FileName = "driftlings-browser-save.json";
	/** Bigger than any real save (drafts and all): not one. */
	const long MaxBytes = 32 << 20;

	/** What a save holds that this game can use. */
	public sealed class Contents
	{
		public readonly Dictionary<string, Progress.Best> Levels = [];
		public readonly List<string> Seen = [];
		public string? Last;
		public string? Token;
		public readonly List<Net.QueuedRun> Queue = [];
		public readonly List<IslandRecord> Drafts = [];
	}

	/** What bringing it in did. */
	public sealed record Outcome(int Levels, int Lessons, int Islands, bool Account, bool KeptAccount);

	/** Read a browser save's text; null if it isn't one. */
	public static Contents? Read(string text)
	{
		try
		{
			using var doc = JsonDocument.Parse(text, new JsonDocumentOptions { AllowTrailingCommas = true, CommentHandling = JsonCommentHandling.Skip, MaxDepth = 256 });
			var root = doc.RootElement;
			if (root.ValueKind != JsonValueKind.Object || Str(root, "driftlings") != "browser-save") return null;
			if (!root.TryGetProperty("v", out var v) || !v.TryGetInt32(out var version) || version < 1) return null;
			var c = new Contents();
			if (root.TryGetProperty("storage", out var storage) && storage.ValueKind == JsonValueKind.Object)
			{
				// (Saves from before the code was renamed kept `lr.*` keys: ui/saves.ts moves them, so may we.)
				string? Key(string name) => Str(storage, "driftlings." + name) ?? Str(storage, "lr." + name);
				if (Key("progress") is { } progress) ReadProgress(progress, c);
				if (Key("seen") is { } seen) ReadSeen(seen, c);
				if (Str(storage, "driftlings.net.token") is { Length: > 0 and <= 512 } token) c.Token = token.Trim();
				if (Str(storage, "driftlings.net.queue") is { } queue) ReadQueue(queue, c);
			}
			if (root.TryGetProperty("drafts", out var drafts) && drafts.ValueKind == JsonValueKind.Array)
				foreach (var d in drafts.EnumerateArray())
					if (Draft(d) is { } rec) c.Drafts.Add(rec);
			return c;
		}
		catch (Exception e)
		{
			GD.Print($"[save] not a browser save: {e.Message}");
			return null;
		}
	}

	/** A string property, or null. */
	static string? Str(JsonElement o, string name) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;

	/** A whole number property (a JavaScript number, so maybe written with a fraction), or `or`. */
	static long Num(JsonElement o, string name, long or = 0)
	{
		if (o.ValueKind != JsonValueKind.Object || !o.TryGetProperty(name, out var p) || p.ValueKind != JsonValueKind.Number) return or;
		if (p.TryGetInt64(out var l)) return l;
		return p.TryGetDouble(out var d) && double.IsFinite(d) && Math.Abs(d) < 9e15 ? (long)Math.Round(d) : or;
	}

	/** A text kept as JSON inside the save (localStorage holds strings). */
	static JsonDocument? Inner(string text)
	{
		try
		{
			return JsonDocument.Parse(text);
		}
		catch (JsonException)
		{
			return null;
		}
	}

	/** `{ levels: { <file>: { stars, score, saved } }, last }`. */
	static void ReadProgress(string text, Contents c)
	{
		using var doc = Inner(text);
		if (doc?.RootElement is not { ValueKind: JsonValueKind.Object } p) return;
		if (p.TryGetProperty("levels", out var levels) && levels.ValueKind == JsonValueKind.Object)
			foreach (var l in levels.EnumerateObject())
			{
				if (!LevelName(l.Name) || l.Value.ValueKind != JsonValueKind.Object) continue;
				var best = new Progress.Best((int)Math.Clamp(Num(l.Value, "stars"), 0, 3), Math.Max(0, Num(l.Value, "score")), (int)Math.Clamp(Num(l.Value, "saved"), 0, 10_000));
				if (best.Stars > 0 || best.Score > 0 || best.Saved > 0) c.Levels[l.Name] = best;
			}
		if (Str(p, "last") is { } last && LevelName(last)) c.Last = last;
	}

	/** A level's file name ("first-steps"). */
	static bool LevelName(string s) => s.Length is > 0 and <= 64 && s.All(ch => ch is >= 'a' and <= 'z' or >= '0' and <= '9' or '-' or '_');

	/** `["skill:builder", "mech:gust", "world:meadow", …]`. */
	static void ReadSeen(string text, Contents c)
	{
		using var doc = Inner(text);
		if (doc?.RootElement is not { ValueKind: JsonValueKind.Array } a) return;
		foreach (var e in a.EnumerateArray())
			if (e.ValueKind == JsonValueKind.String && e.GetString() is { Length: > 0 and <= 80 } k && !c.Seen.Contains(k)) c.Seen.Add(k);
	}

	/** The runs that waited for the server: `[{ id, run, at, tries }]` (net/queue.ts). */
	static void ReadQueue(string text, Contents c)
	{
		using var doc = Inner(text);
		if (doc?.RootElement is not { ValueKind: JsonValueKind.Array } a) return;
		foreach (var e in a.EnumerateArray())
		{
			if (Str(e, "id") is not { Length: > 0 and <= 64 } id || !e.TryGetProperty("run", out var run) || run.ValueKind != JsonValueKind.Object) continue;
			try
			{
				if (run.Deserialize(Net.NetJson.Default.RunRequest) is { LevelKey.Length: > 0, Replay.Length: > 0 } r)
					c.Queue.Add(new Net.QueuedRun { Id = id, Run = r, At = Num(e, "at"), Tries = (int)Math.Clamp(Num(e, "tries"), 0, 100) });
			}
			catch (JsonException)
			{
				/* not a run we can send */
			}
		}
	}

	/** One of the web's islands (create/drafts.ts Island), as this game keeps one; null if it can't be read. */
	static IslandRecord? Draft(JsonElement d)
	{
		try
		{
			if (d.ValueKind != JsonValueKind.Object || !d.TryGetProperty("spec", out var specEl) || specEl.ValueKind != JsonValueKind.Object) return null;
			var spec = Spec.Parse(specEl.GetRawText());
			if (Validator.Validate(spec).Any(p => p.Code is "shape" or "world" or "format")) return null;
			var now = Drafts.Now;
			var rec = new IslandRecord
			{
				Id = Str(d, "id") is { } id && LevelName(id) ? id : Drafts.NewId(),
				Created = Num(d, "created", now),
				Updated = Num(d, "updated", now),
			};
			spec.Set("id", rec.Id);
			rec.Tree = spec;
			if (d.TryGetProperty("clear", out var cl) && cl.ValueKind == JsonValueKind.Object && Str(cl, "replay") is { Length: > 0 } replay)
				rec.Clear = new KeptClear
				{
					Replay = replay, Saved = (int)Num(cl, "saved"), Total = (int)Num(cl, "total"), Score = Num(cl, "score"), Stars = (int)Num(cl, "stars"),
					Ticks = (int)Num(cl, "ticks"), Key = Str(cl, "key") ?? "", At = Num(cl, "at"),
				};
			if (d.TryGetProperty("published", out var pub) && pub.ValueKind == JsonValueKind.Object && Str(pub, "code") is { Length: > 0 } code)
				rec.Published = new Shared { Code = code, Url = Str(pub, "url") ?? "", At = Num(pub, "at"), Key = Str(pub, "key") ?? "" };
			return rec;
		}
		catch (Exception e)
		{
			GD.Print($"[save] an island that couldn't be read: {e.Message}");
			return null;
		}
	}

	/** An island's spec as text, its id aside (to tell the same island under another id). */
	static string Body(IslandRecord r)
	{
		var s = Spec.Clone(r.Tree);
		s.Set("id", "");
		return Spec.Write(s);
	}

	/** Join the islands to Create's: each once (one already here is passed over), new ids where they'd clash. */
	static int JoinDrafts(List<IslandRecord> drafts)
	{
		var have = new HashSet<string>(Drafts.List().Select(Body));
		var added = 0;
		foreach (var rec in drafts)
		{
			var tree = rec.Tree;
			Ops.KeepOnMap(tree);
			rec.Tree = tree;
			if (!have.Add(Body(rec))) continue;
			if (Drafts.Get(rec.Id) != null)
			{
				rec.Id = Drafts.NewId();
				tree.Set("id", rec.Id);
				rec.Tree = tree;
			}
			Drafts.Put(rec);
			added++;
		}
		return added;
	}

	/**
	 * Bring a browser save in from a file: everything joined, and the account taken on if it can be.
	 * Null if the file isn't a browser save we can read.
	 */
	public static async Task<Outcome?> Bring(string path)
	{
		string text;
		try
		{
			var info = new System.IO.FileInfo(path);
			if (!info.Exists || info.Length > MaxBytes) return null;
			text = await System.IO.File.ReadAllTextAsync(path);
		}
		catch (Exception e)
		{
			GD.Print($"[save] couldn't read {path}: {e.Message}");
			return null;
		}
		if (Read(text) is not { } c) return null;
		var (levels, lessons) = Progress.Merge(c.Levels, c.Seen, c.Last);
		var islands = JoinDrafts(c.Drafts);
		var account = false;
		var kept = false;
		if (c.Token != null && Net.Api.Writes)
		{
			account = await Net.Account.Adopt(c.Token);
			kept = !account && Net.Account.Player?.Linked == true;
			// (The runs that waited in the browser are that account's: they go up as it, now this game's.)
			if (account && c.Queue.Count > 0 && Net.Queue.Join(c.Queue) > 0 && await Net.Health.Status() == Net.ServerStatus.Online) _ = Net.Queue.Flush();
		}
		GD.Print($"[save] brought in {levels} levels, {lessons} lessons, {islands} islands{(account ? ", the account" : "")} from {path}");
		return new Outcome(levels, lessons, islands, account, kept);
	}

	/** What to tell the player of it. */
	public static string Said(Outcome o)
	{
		var what = new List<string>();
		if (o.Levels > 0) what.Add(Ui.Words.T("save.levels", ("n", o.Levels)));
		if (o.Lessons > 0) what.Add(Ui.Words.T("save.lessons", ("n", o.Lessons)));
		if (o.Islands > 0) what.Add(Ui.Words.T("save.islands", ("n", o.Islands)));
		var said = what.Count > 0 ? Ui.Words.T("save.done", ("what", Ui.Words.List(what))) : o.Account ? "" : Ui.Words.T("save.nothing");
		if (o.Account) said = (said + " " + Ui.Words.T("save.account")).Trim();
		else if (o.KeptAccount) said += " " + Ui.Words.T("save.keptAccount");
		return said;
	}

	/** Ask for the file, bring it in, and say what came along (Settings › Account's button). */
	public static void Pick(Node near)
	{
		FilePick.Open(near, [".json"], "Driftlings", async path =>
		{
			var o = await Bring(path);
			if (!GodotObject.IsInstanceValid(near)) return;
			Toast.Show(near, o == null ? Ui.Words.T("save.badFile") : Said(o), o == null);
		});
	}
}
