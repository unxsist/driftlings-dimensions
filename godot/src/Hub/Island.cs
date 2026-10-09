using System;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.Hub;

/**
 * A community island in play (play3.ts `?ugc=`): the hub fetches it (its spec, as the server keeps
 * it), puts it here and starts the level scene, which grows it from this text instead of a file.
 * It's named by its code, so it can never be taken for a campaign level.
 */
public static class Island
{
	/** An island to play: its code, its title, and its spec as JSON (a level file's text). */
	public sealed record Playing(string Code, string Title, string Text);

	/** The island the level scene plays (null: a campaign level or a file). */
	public static Playing? Now { get; private set; }

	/** Its spec, if the level scene asks for this name. */
	public static string? TextOf(string name) => Now is { } p && p.Code == name ? p.Text : null;

	/** Its title, if the level scene asks for this name. */
	public static string? TitleOf(string name) => Now is { } p && p.Code == name ? p.Title : null;

	/** The leaderboard key for a level by name: `u:<code>` for this island, `c:<file>` for a campaign level, else null. */
	public static string? KeyOf(string? name)
	{
		if (name == null) return null;
		if (Now is { } p && p.Code == name) return $"u:{p.Code}";
		return Array.IndexOf(Levels.Campaign.CAMPAIGN3, name) >= 0 ? $"c:{name}" : null;
	}

	/** Play it: its level scene starts. */
	public static void Play(SceneTree tree, Net.LevelDetailResponse d)
	{
		Now = new Playing(d.Level.Code, d.Level.Title, d.Spec.GetRawText());
		Main.Picked = d.Level.Code;
		Main.Args.Remove("level");
		tree.ChangeSceneToFile("res://scenes/main.tscn");
	}

	/** Fetch an island by its code and play it (`--ugc <code>`); false if it can't come. */
	public static async Task<bool> Fetch(SceneTree tree, string code)
	{
		try
		{
			Play(tree, await Net.Islands.Get(Net.Islands.Clean(code)));
			return true;
		}
		catch (Exception e)
		{
			GD.Print($"[hub] island {code} didn't come: {e.Message}");
			return false;
		}
	}

	/** No island in play any more (back at the hub). */
	public static void Forget() => Now = null;

	/** Leave the island (back to the hub, where its sheet opens again). */
	public static void Leave(SceneTree tree)
	{
		HubPage.Open = Now?.Code;
		Now = null;
		tree.ChangeSceneToFile("res://scenes/community.tscn");
	}

	/** Where a level's "back to the levels" goes: the hub for an island, the galaxy otherwise. */
	public static void Back(SceneTree tree)
	{
		if (Now != null) Leave(tree);
		else tree.ChangeSceneToFile("res://scenes/galaxy.tscn");
	}
}
