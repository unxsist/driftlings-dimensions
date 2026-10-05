using Driftlings.Js;
using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>
/// Teaching (levels3's teach.ts): the things a player learns, what each level shows, and the demo
/// islands that show them (<c>demos/&lt;key&gt;.demo.json5</c>).
/// </summary>
public static class Teach
{
    /// <summary>Every thing to learn, in teaching order.</summary>
    public static readonly string[] THINGS =
    [
        "guide", "drop", "builder", "floater", "climber", "basher", "crumble", "gate", "wisp", "stone-lift",
        "bomber", "digger", "cart", "prism", "rune", "gust", "kite", "lantern", "bounce",
        "tide", "raft",
    ];

    private static readonly Dictionary<string, string> KindThing = new()
    {
        ["bridge"] = "builder", ["tunnel"] = "basher", ["dig"] = "digger", ["blast"] = "bomber", ["climb"] = "climber", ["spirit"] = "lantern", ["updraft"] = "kite",
        ["door"] = "prism", ["drop"] = "drop", ["bounce"] = "bounce", ["cart"] = "cart", ["gust"] = "gust", ["crumble"] = "crumble", ["gate"] = "gate", ["rune"] = "rune",
        ["tide"] = "tide", ["lagoon"] = "raft",
    };

    /// <summary>The demo islands (file names under demos/, without <c>.demo.json5</c>).</summary>
    public static readonly string[] DEMOS =
    [
        "guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite",
        "drop", "stone-lift", "bounce", "cart", "gust", "crumble", "gate", "door", "rune", "spirit", "updraft",
        "tide", "raft",
    ];

    /// <summary>The demos that show each thing (a skill first, then the link it works on).</summary>
    public static readonly Dictionary<string, string[]> THING_DEMOS = new()
    {
        ["guide"] = ["guide"], ["drop"] = ["drop"], ["builder"] = ["builder"], ["floater"] = ["floater"], ["climber"] = ["climber"], ["basher"] = ["basher"],
        ["crumble"] = ["crumble"], ["gate"] = ["gate"], ["wisp"] = ["wisp"], ["stone-lift"] = ["stone-lift"], ["bomber"] = ["bomber"], ["digger"] = ["digger"],
        ["cart"] = ["cart"], ["prism"] = ["prism", "door"], ["rune"] = ["rune"], ["gust"] = ["gust"], ["kite"] = ["kite", "updraft"], ["lantern"] = ["lantern", "spirit"],
        ["bounce"] = ["bounce"], ["tide"] = ["tide"], ["raft"] = ["raft"],
    };

    /// <summary>A demo's file name under demos/.</summary>
    public static string DemoFile(string key) => $"{key}.demo.json5";

    private static IEnumerable<string> EdgeThings(EdgeSpec e)
    {
        var kindV = e.Raw["kind"];
        string kind = kindV is JsString ks ? ks.Value : "walk";
        if (kind == "lift") yield return e.Power is not null ? "prism" : e.Stone ? "stone-lift" : "wisp";
        else if (KindThing.TryGetValue(kind, out var t)) yield return t;
        if (e.Power is not null) yield return "prism";
    }

    /// <summary>Every thing a level asks the player to understand, in teaching order.</summary>
    public static List<string> ThingsOf(LevelSpec spec)
    {
        var has = new HashSet<string>();
        foreach (var (k, n) in spec.Skills.Entries)
            if ((n?.AsNumber ?? 0) > 0 && Names.Skills.Contains(k)) has.Add(k);
        foreach (var e in spec.Edges) foreach (var t in EdgeThings(e)) has.Add(t);
        if (spec.Light is JsObject l && (((l["sources"] as JsArray)?.Count ?? 0) > 0 || ((l["lanes"] as JsArray)?.Count ?? 0) > 0)) has.Add("prism");
        return THINGS.Where(has.Contains).ToList();
    }

    /// <summary>Levels in play order: what each one shows for the first time.</summary>
    public static List<List<string>> Introductions(IEnumerable<LevelSpec> specs)
    {
        var seen = new HashSet<string>();
        var outList = new List<List<string>>();
        foreach (var s in specs)
        {
            var fresh = ThingsOf(s).Where(t => !seen.Contains(t)).ToList();
            foreach (var t in fresh) seen.Add(t);
            outList.Add(fresh);
        }
        return outList;
    }
}

/// <summary>The campaign, world by world, in play order (file names under levels/; levels3's <c>CAMPAIGN3</c>).</summary>
public static class Campaign
{
    /// <summary>The campaign's level files, in order.</summary>
    public static readonly string[] CAMPAIGN3 =
    [
        "first-steps", "mind-the-gap", "up-and-over", "brookside-stroll", "three-hollows",
        "crumbling-crossing", "garden-gate", "wisp-lights", "knock-and-dig", "lantern-terraces",
        "glimmer-mine", "prism-hall", "rune-hollow", "geode-deeps",
        "updraft-steps", "kite-hill", "temple-of-winds", "windward-spire",
        "lantern-glade", "moonlit-spires", "glowcap-village", "hollow-lanterns",
        "cove-low-tide", "cove-switch-islet", "cove-low-water-blast", "cove-coral-crown",
    ];
}
