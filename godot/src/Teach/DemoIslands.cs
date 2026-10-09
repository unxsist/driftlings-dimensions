using System.Collections.Generic;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.World;
using Godot;

namespace Driftlings.Teaching;

/**
 * The teaching demos' islands (packages/levels3/demos/<key>.demo.json5, apps/game/src/v2/teach/demos.ts):
 * one tiny island per skill and mechanic, each played by its own solution in a window on the intro
 * card and in "How it works". Their files come from godot/data/demos (scripts/port/sync-data.sh),
 * else straight from the checkout; their islands bake ahead with the levels' (`--bake-islands`).
 */
public static class DemoIslands
{
	static readonly Dictionary<string, string?> Texts = [];
	static readonly Dictionary<string, string> Captions = [];

	// (The captions are looked up again in a new language.)
	static DemoIslands() => Ui.Words.Changed += Captions.Clear;

	/** A demo's file, or null if there's no such demo. */
	public static string? Text(string key)
	{
		if (Texts.TryGetValue(key, out var t)) return t;
		var res = $"res://data/demos/{key}.demo.json5";
		if (Godot.FileAccess.FileExists(res)) t = Godot.FileAccess.GetFileAsString(res);
		else
		{
			var repo = System.IO.Path.Combine(ProjectSettings.GlobalizePath("res://"), "..", "packages", "levels3", "demos", $"{key}.demo.json5");
			t = System.IO.File.Exists(repo) ? System.IO.File.ReadAllText(repo) : null;
		}
		return Texts[key] = t;
	}

	public static bool Has(string key) => Text(key) != null;

	/** The name its island bakes under (beside the levels'). */
	public static string BakeName(string key) => $"demo-{key}";

	/** What a demo says under its picture, in the player's language. */
	public static string Caption(string key)
	{
		if (Captions.TryGetValue(key, out var c)) return c;
		var own = "";
		if (Text(key) is { } text)
		{
			var spec = LevelSpec.Parse(text);
			own = (spec.Demo?["caption"] as JsString)?.Value ?? spec.Name;
		}
		return Captions[key] = Ui.Words.DemoCaption(key, own);
	}

	/**
	 * `--bake-islands` / `--check-islands` for the demos (Main's for the levels): every demo's island
	 * baked into the project, or checked current. Returns how many are missing; `count` counts them.
	 */
	public static int Bake(bool bake, ref int count)
	{
		var missing = 0;
		foreach (var key in Teach.DEMOS)
		{
			if (Text(key) is not { } text) continue;
			count++;
			var name = BakeName(key);
			if (bake) BakedIslands.Save(name, text, LevelWorld.Generate(name, text).FreshBake!, true);
			else if (BakedIslands.Find(name, text) == null)
			{
				missing++;
				GD.PrintErr($"[islands] {name}: no current bake");
			}
		}
		return missing;
	}
}
