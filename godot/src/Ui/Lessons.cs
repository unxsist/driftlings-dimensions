using System.Collections.Generic;
using System.Linq;
using Driftlings.Levels;
using Godot;

namespace Driftlings.Ui;

/**
 * The things a player learns (apps/game/src/v2/teach/demos.ts lessons): a skill with the link it
 * works on, or a mechanic of the paths, as the cards name and explain them, with its felt and the
 * demos that show it.
 */
public sealed record Lesson(string Thing, string Id, string? Skill, string Felt, string? Icon, string Name, string Text, string[] Demos)
{
	static readonly HashSet<string> SkillNames = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite", "raft"];
	/** The mechanics' names in the tables (`mech.<kind>`), where they differ from the thing's. */
	static readonly Dictionary<string, string> MechKind = new() { ["stone-lift"] = "stone" };
	/** Each mechanic's felt dot colour (play/texts.ts MECH_COLOR). */
	public static readonly Dictionary<string, string> MechFelt = new()
	{
		["stone"] = "lilac", ["spirit"] = "teal", ["bounce"] = "rose", ["cart"] = "butter", ["gust"] = "sky", ["crumble"] = "lilac", ["gate"] = "butter", ["light"] = "gold", ["door"] = "lilac",
		["rune"] = "teal", ["updraft"] = "sky", ["tide"] = "teal", ["lagoon"] = "sky", ["drop"] = "rose",
	};
	/** Line icons for the mechanics, stitched in cream on their felt dots (SVG paths, 24 × 24). */
	public static readonly Dictionary<string, string> MechIcon = new()
	{
		["drop"] = "<path d=\"M3 7h8v13\"/><path d=\"M16.5 6v10m-3.2-3.2 3.2 3.2 3.2-3.2\"/>",
		["crumble"] = "<path d=\"M2.5 10h7.5l-1 2.2\"/><path d=\"M14 10h7.5\"/><path d=\"M11.5 15l.8 2.6M15.5 13.6l1 1.8M8.3 16.5l-.8 2.8\"/>",
		["gate"] = "<path d=\"M4.5 20V7.5M19.5 20V7.5\"/><path d=\"M4.5 11h15M4.5 16h15M9.5 11v5M14.5 11v5\"/>",
		["stone-lift"] = "<path d=\"M5 17.5h14l-2.2 3H7.2z\"/><path d=\"M12 13.5V4m-3.2 3.2L12 4l3.2 3.2\"/>",
		["cart"] = "<path d=\"M3.5 8.5h17l-2.3 7.5H5.8z\"/><circle cx=\"8.5\" cy=\"19\" r=\"1.7\"/><circle cx=\"15.5\" cy=\"19\" r=\"1.7\"/>",
		["rune"] = "<circle cx=\"12\" cy=\"12\" r=\"8\"/><path d=\"M12 7.6c2.6 0 4.4 1.8 4.4 4.3s-2 3.9-4.3 3.9-3.3-1.4-3.3-3 1.1-2.4 2.6-2.4\"/>",
		["gust"] = "<path d=\"M3 9h10.5a2.8 2.8 0 1 0-2.8-2.8\"/><path d=\"M3 13.5h14.5a2.8 2.8 0 1 1-2.8 2.8\"/><path d=\"M3 18h6\"/>",
		["bounce"] = "<path d=\"M3 20h18\"/><path d=\"M4.5 17c1.6-9 5.4-9 7.5 0 2.1-9 5.9-9 7.5 0\"/>",
		["tide"] = "<path d=\"M3 13.5c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M3 18c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M6 9.5c2-2.4 10-2.4 12 0\"/>",
	};

	public static Lesson Of(string thing)
	{
		var demos = Teach.THING_DEMOS.TryGetValue(thing, out var d) ? d : [];
		if (SkillNames.Contains(thing))
			return new(thing, $"skill:{thing}", thing, Hud.Felt.GetValueOrDefault(thing, "peach"), null, Words.T($"skill.{thing}.title"), Words.T($"skill.{thing}.what") + ".", demos);
		var kind = MechKind.GetValueOrDefault(thing, thing);
		var named = Words.Has($"mech.{kind}.name");
		var name = named ? Words.T($"mech.{kind}.name") : char.ToUpperInvariant(thing[0]) + thing[1..];
		return new(thing, $"mech:{kind}", null, MechFelt.GetValueOrDefault(kind, "sky"), MechIcon.GetValueOrDefault(thing), name, named ? Words.T($"mech.{kind}.text") : "", demos);
	}

	/** What a level asks the player to understand, in teaching order. */
	public static List<Lesson> OfLevel(LevelSpec spec) => Teach.ThingsOf(spec).Select(Of).ToList();

	static List<string>? _order;

	/** Every lesson, in the order the campaign first shows them (then any it doesn't yet): How it works' list. */
	public static List<Lesson> All()
	{
		if (_order == null)
		{
			_order = [];
			foreach (var name in Campaign.CAMPAIGN3)
				foreach (var t in Teach.ThingsOf(LevelSpec.Parse(Main.LevelText(name))))
					if (!_order.Contains(t)) _order.Add(t);
			foreach (var t in Teach.THINGS) if (!_order.Contains(t)) _order.Add(t);
		}
		return _order.Select(Of).ToList();
	}

	/** Whether the player has met it yet. */
	public bool Seen => Progress.HasSeen(Id);

	static readonly Dictionary<string, Texture2D> Icons = [];

	/** Let go of the icons drawn (when the game closes). */
	public static void Release() => Icons.Clear();

	/** A mechanic's line icon as a texture (cream strokes), `size` pixels square. */
	public static Texture2D? IconTexture(string thing, int size)
	{
		if (!MechIcon.TryGetValue(thing, out var paths)) return null;
		var key = $"{thing}@{size}";
		if (Icons.TryGetValue(key, out var t)) return t;
		var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"24\" height=\"24\" fill=\"none\" stroke=\"#fffaf0\" stroke-width=\"2.3\" stroke-linecap=\"round\" stroke-linejoin=\"round\">{paths}</svg>";
		var img = new Image();
		img.LoadSvgFromString(svg, size / 24f);
		return Icons[key] = ImageTexture.CreateFromImage(img);
	}
}
