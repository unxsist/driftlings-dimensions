using Driftlings.Levels;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * The first lesson (apps/game/src/v2/teach/prologue.ts): a tiny islet before the campaign
 * (packages/levels3/levels/prologue.level.json5, not in CAMPAIGN3), where two Driftlings walk a short
 * path and the coach (Coach.cs) teaches looking round, the portal and home, letting them out, and
 * a signpost, by doing. Play leads there the first time, and the galaxy offers it on the way into
 * the first level; it can be played again from How it works.
 */
public static class Prologue
{
	public const string File = "prologue";
	const string DoneKey = "lesson:first";
	/** What the lesson teaches by doing (the guide, and that a long fall is the end): level 1's card needn't teach it again. */
	static readonly string[] Taught = ["skill:guide", "mech:drop"];

	/** The first lesson has been played to its end, or skipped. */
	public static bool Done => Progress.HasSeen(DoneKey);

	/** The first lesson is done: played to its end (`finished`: what it taught is known), or skipped. */
	public static void MarkDone(bool finished = false)
	{
		// (Scripted runs, captures and checks, keep nothing.)
		if (Settings.Scripted) return;
		Progress.MarkSeen(finished ? [DoneKey, .. Taught] : [DoneKey]);
	}

	/** Play takes someone new to the first lesson: never played it, never started a level. */
	public static bool Wanted => !Done && Progress.LastPlayed == null;

	/**
	 * Whether the galaxy offers the first lesson before this level: the campaign's first, for someone
	 * who has never played the lesson (or skipped it) and has never finished the level.
	 */
	public static bool Offered(string level) => level == Campaign.CAMPAIGN3[0] && !Done && Progress.BestOf(level) == null;

	/** Off to the lesson's islet. */
	public static void Go(SceneTree tree) => Play(tree, File);

	/** Off to a level (the lesson's way on). */
	public static void Play(SceneTree tree, string level)
	{
		Main.Picked = level;
		Main.Args.Remove("level");
		tree.ChangeSceneToFile("res://scenes/main.tscn");
	}
}
