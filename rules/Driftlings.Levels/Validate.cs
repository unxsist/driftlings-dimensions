using System.Text;
using System.Text.RegularExpressions;
using Driftlings.Js;
using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>What a problem points at: a node, an edge, a prop or a beacon (one of them).</summary>
public sealed record ProblemTarget(string? Node = null, int? Edge = null, int? Prop = null, string? Beacon = null)
{
    /// <summary>As JSON.</summary>
    public JsObject ToJson()
    {
        var o = new JsObject();
        if (Node is not null) o.Set("node", Node);
        if (Edge is int e) o.Set("edge", e);
        if (Prop is int p) o.Set("prop", p);
        if (Beacon is not null) o.Set("beacon", Beacon);
        return o;
    }
}

/// <summary>
/// Something wrong with (or worth knowing about) a written level (levels3's <c>Problem</c>).
/// <c>Params</c> fill the message's placeholders, in order; <c>Text</c> is the English.
/// </summary>
public sealed record Problem(string Code, string Level, string Msg, JsObject? Params, string Text, ProblemTarget? Target)
{
    /// <summary>Is it an error (it stops the level compiling)?</summary>
    public bool IsError => Level == "error";

    /// <summary>As JSON, keys in the TypeScript's order.</summary>
    public JsObject ToJson()
    {
        var o = new JsObject().Set("code", Code).Set("level", Level).Set("msg", Msg);
        if (Params is not null) o.Set("params", Params);
        o.Set("text", Text);
        if (Target is not null) o.Set("target", Target.ToJson());
        return o;
    }
}

/// <summary>Thrown by <see cref="Compiler.Compile"/> when a level has errors; <see cref="Problems"/> lists them all.</summary>
public sealed class LevelError(string id, List<Problem> problems) : Exception($"{id}: {string.Join(" ", problems.Select(p => p.Text))}")
{
    /// <summary>Every error.</summary>
    public List<Problem> Problems { get; } = problems;
}

/// <summary>Thrown by <see cref="Compiler.Compile"/> for a level that passed validation but still can't compile.</summary>
public sealed class LevelCompileException(string message) : Exception(message);

/// <summary>
/// Checking a written level before it compiles (levels3's validate.ts): for the editor, the
/// community server, and inside <c>compile()</c>. Never throws, whatever it's given.
/// </summary>
public static partial class Validator
{
    /// <summary>Every problem's words in English, by message.</summary>
    public static readonly Dictionary<string, string> PROBLEM_TEXT = new()
    {
        ["notLevel"] = "This isn't a level.",
        ["format"] = "This level is in a format this game doesn't know.",
        ["id"] = "The level's id must be letters, numbers, - or _.",
        ["nameEmpty"] = "Give the level a name.",
        ["nameLong"] = "Keep the name to {max} letters or fewer.",
        ["hintLong"] = "Keep the hint to {max} letters or fewer.",
        ["world"] = "Pick a world: Meadow, Crystal Caverns, Cloud Sea, Mushroom Forest or Coral Cove.",
        ["metaShape"] = "The author line isn't readable.",
        ["authorLong"] = "Keep the author's name to {max} letters or fewer.",
        ["aboutLong"] = "Keep the description to {max} letters or fewer.",
        ["driftlings"] = "A level has 1 to {max} Driftlings.",
        ["quota"] = "The number to save must be at least 1, and no more than the Driftlings there are.",
        ["perfect"] = "The perfect count must lie between the number to save and the Driftlings there are.",
        ["release"] = "Driftlings arrive between every {min} and {max} seconds.",
        ["time"] = "The time limit must be up to {max} minutes.",
        ["par"] = "Par time must be at least {min} seconds.",
        ["stars"] = "Set two scores: one for two stars and one for three.",
        ["starsOrder"] = "Three stars should need a higher score than two.",
        ["skillsShape"] = "The skills list isn't readable.",
        ["skill"] = "“{name}” isn't a skill.",
        ["skillCount"] = "Give 0 to {max} of each skill ({name}).",
        ["noPoints"] = "The level has no points.",
        ["capPoints"] = "Too many points: {n} (at most {max}).",
        ["noPosition"] = "{what} has no proper position.",
        ["coord"] = "{what} is too far out: keep within {max} of the middle.",
        ["heightLow"] = "{what} is too low: heights run from {min} to {max}.",
        ["heightHigh"] = "{what} is too high: heights run from {min} to {max}.",
        ["badNamePoint"] = "The point “{name}” needs a simple name: up to 24 letters, numbers, - or _.",
        ["badNameBeacon"] = "The beacon “{name}” needs a simple name: up to 24 letters, numbers, - or _.",
        ["badNamePath"] = "The path “{name}” needs a simple name: up to 24 letters, numbers, - or _.",
        ["pointShape"] = "The point “{name}” isn't readable.",
        ["pointNoHeight"] = "The point “{name}” has no height.",
        ["entranceNone"] = "There's no way in yet: make one point the entrance.",
        ["entranceMany"] = "There are {n} entrances: a level has exactly one.",
        ["exitNone"] = "There's no home yet: make one point the exit.",
        ["exitMany"] = "There are {n} homes: a level has exactly one.",
        ["beaconsShape"] = "The light beacons aren't readable.",
        ["capBeacons"] = "Too many beacons: {n} (at most {max}).",
        ["beaconClash"] = "A beacon and a point are both called “{name}”: rename one.",
        ["noPaths"] = "The level has no paths.",
        ["capPaths"] = "Too many paths: {n} (at most {max}).",
        ["pathShape"] = "Path {n} isn't readable.",
        ["edgeKind"] = "Path {n} is a “{name}”, which isn't a kind of path.",
        ["worldKind"] = "{kindA} doesn't belong in this world: Driftlings may not expect it here.",
        ["pathOddName"] = "Path {n} has an odd name.",
        ["edgeNameTwice"] = "Two paths are called “{name}”: rename one.",
        ["edgeFrom"] = "Path {n} starts at “{name}”, but there's no point called that.",
        ["edgeTo"] = "Path {n} leads to “{name}”, but there's no point called that.",
        ["selfLoop"] = "Path {n} starts and ends at “{name}”: it must lead somewhere.",
        ["via"] = "Path {n} bends too often (at most {max} bends).",
        ["bendShape"] = "A bend on path {n} isn't readable.",
        ["pathWidth"] = "Path {n} has an odd width.",
        ["pathMargin"] = "Path {n} has an odd margin.",
        ["crossings"] = "A crumbling path holds 1 to 99 crossings.",
        ["gatePad"] = "The gate on path {n} needs a switch to hold it open.",
        ["gatePadWrong"] = "The gate on path {n} names “{name}” as its switch, but that isn't a switch stone.",
        ["doorPower"] = "A crystal door needs a light point to power it.",
        ["powerKind"] = "Only doors, lifts and runes take power from the light.",
        ["power"] = "Path {n} is powered by “{name}”, but that isn't a light point (a beacon, or a point on a light lane).",
        ["powerStone"] = "A lift with power doesn't need a float stone too.",
        ["tideKind"] = "Only a tide crossing has a tide: this path ignores it.",
        ["tideShape"] = "A tide needs a period and a dry time, in seconds.",
        ["tidePeriod"] = "A tide comes and goes every 2 to 120 seconds.",
        ["tideDry"] = "The sandbar must be dry for part of the tide, and under water for the rest.",
        ["tidePhase"] = "A tide's phase runs from 0 up to its period.",
        ["tideLong"] = "This sandbar is too long to cross while the tide is out: the slowest Driftling needs {need} s, but it's dry for only {dry} s. Give it a longer low tide, or make it shorter.",
        ["updraftDown"] = "An updraft only carries Driftlings up: make its far end higher.",
        ["entranceAlone"] = "No path leads from the entrance.",
        ["entrancePath"] = "The way in must start on a plain path: Driftlings can't paddle, climb or ride straight out of the portal.",
        ["unreachable"] = "“{name}” can't be reached from the entrance: join it to a path.",
        ["lightShape"] = "The light isn't readable: it needs sources and lanes.",
        ["capSources"] = "Too many light sources (at most {max}).",
        ["capLanes"] = "Too many light lanes (at most {max}).",
        ["lightSource"] = "The light source “{name}” isn't a beacon or a point.",
        ["lightDark"] = "Nothing shines yet: make a beacon or point a light source.",
        ["laneShape"] = "A light lane joins exactly two light points.",
        ["laneRef"] = "A light lane runs to “{name}”, which isn't a beacon or a point.",
        ["laneSelf"] = "A light lane runs from “{name}” to itself.",
        ["laneTwice"] = "Two light lanes join “{a}” and “{b}”.",
        ["laneZero"] = "“{a}” and “{b}” stand in the same place: light can't run between them.",
        ["facet"] = "The prism spot “{name}” must be on a path (not the entrance, a home or open sky).",
        ["facetDark"] = "No light lane reaches the prism spot “{name}”: a prism there won't do anything.",
        ["defaultsShape"] = "The junction defaults aren't readable.",
        ["defaultPoint"] = "A junction default names “{name}”, which isn't a point.",
        ["defaultPath"] = "The default way at “{node}” names “{name}”, which isn't a path there.",
        ["treasuresShape"] = "The treasures aren't readable.",
        ["capTreasures"] = "Too many treasures: {n} (at most {max}).",
        ["treasureRef"] = "A treasure lies on “{name}”, which isn't a path.",
        ["treasureAt"] = "A treasure's place along its path runs from 0 to 1.",
        ["capMeadows"] = "Too many meadows (at most {max}).",
        ["meadowSize"] = "A meadow has no proper size.",
        ["capBrooks"] = "Too many brooks (at most {max}).",
        ["brookPoints"] = "A brook runs through 2 to {max} points.",
        ["propsShape"] = "The props aren't readable.",
        ["capProps"] = "Too many props: {n} (at most {max}).",
        ["propWhich"] = "A prop doesn't say which piece it is.",
        ["propTurn"] = "A prop has an odd turn.",
        ["propSize"] = "A prop's size runs from 0.1 to 10.",
        ["weatherShape"] = "The weather isn't readable.",
        ["weatherKey"] = "“{name}” isn't part of the weather.",
        ["weatherRange"] = "The weather's {name} runs from 0 to {max}.",
        ["decorShape"] = "The scenery settings aren't readable.",
        ["decorAuto"] = "Automatic scenery is full, light or none.",
        ["decorTrees"] = "Ask for 0 to 200 trees.",
        ["decorMushrooms"] = "Ask for 0 to 200 mushrooms.",
        ["decorTod"] = "Time of day runs from 0 to 1.",
        ["view"] = "The opening view needs a yaw and a zoom from 0 to 1 (and an optional pitch, up to 0.6 either way, and focus).",
        ["demoShape"] = "The demo settings aren't readable.",
        ["demoCaption"] = "Give the demo a caption of up to {max} letters.",
        ["demoCam"] = "The demo's camera needs a yaw, a pitch and a zoom from 0 to 1 (and an optional focus).",
        ["demoLoop"] = "Say whether the demo loops.",
        ["demoPoster"] = "The demo's poster frame is a tick: a whole number from 0.",
        ["compile"] = "This can't be played yet: {error}",
        ["subject.point"] = "The point “{name}”",
        ["subject.beacon"] = "The beacon “{name}”",
        ["subject.bend"] = "A bend on path {n}",
        ["subject.meadow"] = "A meadow",
        ["subject.brook"] = "A brook",
        ["subject.prop"] = "A prop",
        ["subject.focus"] = "The opening view's focus",
        ["kindA.walk"] = "A path",
        ["kindA.bridge"] = "A bridge gap",
        ["kindA.tunnel"] = "A tunnel wall",
        ["kindA.dig"] = "A dig floor",
        ["kindA.blast"] = "A crumbly wall",
        ["kindA.drop"] = "A drop",
        ["kindA.climb"] = "A climbing wall",
        ["kindA.lift"] = "A lift",
        ["kindA.spirit"] = "A spirit bridge",
        ["kindA.bounce"] = "A bounce mushroom",
        ["kindA.cart"] = "A mine cart",
        ["kindA.gust"] = "A gust",
        ["kindA.crumble"] = "A crumbling path",
        ["kindA.gate"] = "A gate",
        ["kindA.door"] = "A crystal door",
        ["kindA.rune"] = "A rune",
        ["kindA.updraft"] = "An updraft",
        ["kindA.tide"] = "A tide crossing",
        ["kindA.lagoon"] = "A lagoon",
    };

    [GeneratedRegex(@"\{(\w+)\}", RegexOptions.ECMAScript)]
    private static partial Regex Placeholder();

    /// <summary>
    /// A problem's words from a table of them: its message with <c>{what}</c> and <c>{kindA}</c>
    /// made from their own entries, and the rest from the params.
    /// </summary>
    public static string ProblemWords(IReadOnlyDictionary<string, string> words, string msg, JsObject? parameters = null)
    {
        parameters ??= new JsObject();
        static string Fill(string text, JsObject p) => Placeholder().Replace(text, m =>
        {
            var v = p[m.Groups[1].Value];
            return v is not null ? v.ToJsString() : m.Value;
        });
        var own = (JsObject)parameters.Clone();
        if (parameters["what"] is JsString what) own.Set("what", Fill(words.TryGetValue("subject." + what.Value, out var w) ? w : what.Value, parameters));
        if (parameters["kind"] is JsString kind) own.Set("kindA", words.TryGetValue("kindA." + kind.Value, out var k) ? k : kind.Value);
        return Fill(words.TryGetValue(msg, out var m) ? m : msg, own);
    }

    /// <summary>Size limits for any level.</summary>
    public static class CAPS
    {
        /// <summary>Most nodes.</summary>
        public const int nodes = 150, edges = 250, props = 400, collectibles = 40, beacons = 40, lanes = 120, sources = 16,
            via = 32, lands = 60, brooks = 24, brookPoints = 64, driftlings = 100, skill = 99, coord = 200, time = 1800, par = 5,
            id = 48, name = 48, hint = 240, author = 40, about = 600;
        /// <summary>Heights run from h0 to h1.</summary>
        public const double h0 = -20, h1 = 40, release0 = 0.3, release1 = 10;
    }

    /// <summary>Which link kinds belong in each world (others still work, with a warning).</summary>
    public static readonly Dictionary<string, string[]> WORLD_KINDS = new()
    {
        ["meadow"] = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate"],
        ["crystal"] = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "cart", "door", "rune"],
        ["cloud"] = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "gust", "updraft"],
        ["mushroom"] = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "spirit", "bounce"],
        ["cove"] = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "crumble", "gate", "tide", "lagoon"],
    };

    private static readonly string[] Worlds = ["meadow", "crystal", "cloud", "mushroom", "cove"];
    private static readonly HashSet<string> Reserved = ["__proto__", "constructor", "prototype"];
    private static readonly string[] Powered = ["door", "lift", "rune"];

    private static bool IsChars(string s, int min, int max, bool dot)
    {
        if (s.Length < min || s.Length > max) return false;
        foreach (char c in s)
            if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || (dot && c == '.'))) return false;
        return true;
    }

    private static bool IsXZ(JsValue? v) => v is JsArray a && a.Count == 2 && a[0].IsNum() && a[1].IsNum();

    /// <summary>JavaScript's <c>String.prototype.trim</c>.</summary>
    internal static string JsTrim(string s)
    {
        static bool Ws(char c) => c is '\t' or '\n' or '\v' or '\f' or '\r' or ' ' or '\u00A0' or '\uFEFF' or '\u2028' or '\u2029'
            || System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.SpaceSeparator;
        int a = 0, b = s.Length;
        while (a < b && Ws(s[a])) a++;
        while (b > a && Ws(s[b - 1])) b--;
        return s[a..b];
    }

    /// <summary>Ticks as seconds for a problem's text (to a tenth, rounded up).</summary>
    private static string Secs(long ticks) => JsNumberText.ToString(Math.Ceiling((ticks * 10) / (double)PathSim.TPS) / 10);

    /// <summary>Parameters for a problem, in order.</summary>
    private static JsObject P(params (string K, object V)[] kv)
    {
        var o = new JsObject();
        foreach (var (k, v) in kv)
        {
            switch (v)
            {
                case string s: o.Set(k, s); break;
                case int i: o.Set(k, i); break;
                case long l: o.Set(k, l); break;
                case double d: o.Set(k, d); break;
                case JsValue j: o.Set(k, j); break;
            }
        }
        return o;
    }

    private static JsObject With(JsObject a, params (string K, object V)[] kv)
    {
        var o = (JsObject)a.Clone();
        foreach (var (k, v) in P(kv).Entries) o.Set(k, v);
        return o;
    }

    /// <summary>Everything wrong (or worth knowing) about a level, errors first (a level's JSON tree, whatever its shape).</summary>
    public static List<Problem> Validate(JsValue? spec)
    {
        var outList = new List<Problem>();
        void Say(string level, string code, string msg, JsObject? prms, ProblemTarget? target) =>
            outList.Add(new Problem(code, level, msg, prms, ProblemWords(PROBLEM_TEXT, msg, prms), target));
        void Err(string code, string msg, JsObject? prms = null, ProblemTarget? target = null) => Say("error", code, msg, prms, target);
        void Warn(string code, string msg, JsObject? prms = null, ProblemTarget? target = null) => Say("warn", code, msg, prms, target);
        if (spec is not JsObject s)
        {
            Err("shape", "notLevel");
            return outList;
        }

        // ─── The level itself ──────────────────────────────────────────────────────
        if (s["format"] is not null && !(s["format"] is JsNumber fm && fm.Value == 2)) Err("format", "format");
        if (s["id"] is not JsString idv || !IsChars(idv.Value, 1, CAPS.id, false)) Err("id", "id");
        if (s["name"] is not JsString nm || JsTrim(nm.Value).Length == 0) Err("name", "nameEmpty");
        else if (nm.Value.Length > CAPS.name) Err("name", "nameLong", P(("max", CAPS.name)));
        if (s["hint"] is not null && (s["hint"] is not JsString hs || hs.Value.Length > CAPS.hint)) Err("hint", "hintLong", P(("max", CAPS.hint)));
        string? world = s["world"] is JsString ws && Worlds.Contains(ws.Value) ? ws.Value : null;
        if (world is null) Err("world", "world");
        if (s["meta"] is not null)
        {
            if (s["meta"] is not JsObject m) Err("meta", "metaShape");
            else
            {
                if (m["author"] is not null && (m["author"] is not JsString au || au.Value.Length > CAPS.author)) Err("meta", "authorLong", P(("max", CAPS.author)));
                if (m["about"] is not null && (m["about"] is not JsString ab || ab.Value.Length > CAPS.about)) Err("meta", "aboutLong", P(("max", CAPS.about)));
            }
        }

        // ─── Rules: driftlings, quota, timings, stars ──────────────────────────────
        var n = s["driftlings"];
        if (!n.IsInt() || n.Num() < 1 || n.Num() > CAPS.driftlings) Err("driftlings", "driftlings", P(("max", CAPS.driftlings)));
        var quota = s["quota"];
        if (!quota.IsInt() || quota.Num() < 1 || (n.IsInt() && quota.Num() > n.Num())) Err("quota", "quota");
        var perfect = s["perfect"];
        if (perfect is not null && (!perfect.IsInt() || (quota.IsInt() && perfect.Num() < quota.Num()) || (n.IsInt() && perfect.Num() > n.Num()))) Err("perfect", "perfect");
        var release = s["release"];
        if (!release.IsNum() || release.Num() < CAPS.release0 || release.Num() > CAPS.release1) Err("release", "release", P(("min", CAPS.release0), ("max", CAPS.release1)));
        var time = s["time"];
        if (!time.IsNum() || time.Num() <= 0 || time.Num() > CAPS.time) Err("time", "time", P(("max", CAPS.time / 60.0)));
        var par = s["par"];
        if (!par.IsNum() || par.Num() < CAPS.par) Err("par", "par", P(("min", CAPS.par)));
        if (s["stars"] is not JsArray stars || stars.Count != 2 || !stars[0].IsNum() || !stars[1].IsNum() || stars[0].Num() < 0) Err("stars", "stars");
        else if (stars[1].Num() < stars[0].Num()) Warn("stars", "starsOrder");
        if (s["skills"] is not JsObject skills) Err("skills", "skillsShape");
        else
        {
            foreach (var (k, v) in skills.Entries)
            {
                if (!Names.Skills.Contains(k)) Err("skill", "skill", P(("name", k)));
                else if (!v.IsInt() || v.Num() < 0 || v.Num() > CAPS.skill) Err("skill-count", "skillCount", P(("max", CAPS.skill), ("name", k)));
            }
        }

        // ─── Points (nodes) and beacons ────────────────────────────────────────────
        var nodes = s["nodes"] as JsObject ?? new JsObject();
        if (s["nodes"] is not JsObject) Err("shape", "noPoints");
        var nodeNames = nodes.Keys;
        if (nodeNames.Count > CAPS.nodes) Err("cap", "capPoints", P(("n", nodeNames.Count), ("max", CAPS.nodes)));
        void Where(JsValue? at, JsValue? h, ProblemTarget? target, JsObject what)
        {
            if (!IsXZ(at) || (h is not null && !h.IsNum()))
            {
                Err("shape", "noPosition", what, target);
                return;
            }
            var a = (JsArray)at!;
            if (Math.Abs(a[0].Num()) > CAPS.coord || Math.Abs(a[1].Num()) > CAPS.coord) Err("coord", "coord", With(what, ("max", CAPS.coord)), target);
            if (h.IsNum() && (h.Num() < CAPS.h0 || h.Num() > CAPS.h1)) Err("height", h.Num() < 0 ? "heightLow" : "heightHigh", With(what, ("min", CAPS.h0), ("max", CAPS.h1)), target);
        }
        void GoodName(string name, ProblemTarget target, string msg)
        {
            if (!IsChars(name, 1, 24, false) || Reserved.Contains(name)) Err("name", msg, P(("name", name.Length > 30 ? name[..30] : name)), target);
        }
        var entrances = new List<string>();
        var exits = new List<string>();
        foreach (var name in nodeNames)
        {
            var nd = nodes[name];
            GoodName(name, new ProblemTarget(Node: name), "badNamePoint");
            if (nd is not JsObject ndo)
            {
                Err("shape", "pointShape", P(("name", name)), new ProblemTarget(Node: name));
                continue;
            }
            Where(ndo["at"], ndo["h"], new ProblemTarget(Node: name), P(("what", "point"), ("name", name)));
            if (!ndo["h"].IsNum()) Err("shape", "pointNoHeight", P(("name", name)), new ProblemTarget(Node: name));
            if (JsValue.IsTruthy(ndo["entrance"])) entrances.Add(name);
            if (JsValue.IsTruthy(ndo["exit"])) exits.Add(name);
        }
        if (entrances.Count == 0) Err("entrance-none", "entranceNone");
        if (entrances.Count > 1) Err("entrance-many", "entranceMany", P(("n", entrances.Count)), new ProblemTarget(Node: entrances[1]));
        if (exits.Count == 0) Err("exit-none", "exitNone");
        if (exits.Count > 1) Err("exit-many", "exitMany", P(("n", exits.Count)), new ProblemTarget(Node: exits[1]));

        var beacons = s["beacons"] as JsObject ?? new JsObject();
        if (s["beacons"] is not null && s["beacons"] is not JsObject) Err("shape", "beaconsShape");
        var beaconNames = beacons.Keys;
        if (beaconNames.Count > CAPS.beacons) Err("cap", "capBeacons", P(("n", beaconNames.Count), ("max", CAPS.beacons)));
        foreach (var name in beaconNames)
        {
            var b = beacons[name];
            GoodName(name, new ProblemTarget(Beacon: name), "badNameBeacon");
            if (nodes.Has(name)) Err("beacon-clash", "beaconClash", P(("name", name)), new ProblemTarget(Beacon: name));
            if (b is not JsObject bo || !bo["h"].IsNum()) Err("shape", "noPosition", P(("what", "beacon"), ("name", name)), new ProblemTarget(Beacon: name));
            else Where(bo["at"], bo["h"], new ProblemTarget(Beacon: name), P(("what", "beacon"), ("name", name)));
        }
        bool IsNode(JsValue? x) => x is JsString xs && nodes.Has(xs.Value) && nodes[xs.Value] is JsObject;
        bool IsBeacon(JsValue? x) => x is JsString xs && beacons.Has(xs.Value) && beacons[xs.Value] is JsObject;
        var lightNames = new HashSet<string>(beaconNames);
        if (s["light"] is JsObject lo)
        {
            if (lo["sources"] is JsArray srcs) foreach (var x in srcs.Items) if (IsNode(x)) lightNames.Add(x.Str());
            if (lo["lanes"] is JsArray lns) foreach (var l in lns.Items) if (l is JsArray la) foreach (var x in la.Items) if (IsNode(x)) lightNames.Add(x.Str());
        }

        // ─── Paths (edges) ─────────────────────────────────────────────────────────
        var edges = s["edges"] as JsArray ?? new JsArray();
        if (s["edges"] is not JsArray) Err("shape", "noPaths");
        if (edges.Count > CAPS.edges) Err("cap", "capPaths", P(("n", edges.Count), ("max", CAPS.edges)));
        var adj = nodeNames.ToDictionary(k => k, _ => new List<string>(), StringComparer.Ordinal);
        var edgeNames = new HashSet<string>(StringComparer.Ordinal);
        var facetPathNodes = new HashSet<string>(StringComparer.Ordinal);
        for (int k = 0; k < edges.Count; k++)
        {
            var e = edges[k];
            var t = new ProblemTarget(Edge: k);
            int en = k + 1;
            if (e is not JsObject eo)
            {
                Err("shape", "pathShape", P(("n", en)), t);
                continue;
            }
            var kindV = eo["kind"];
            string kind = kindV is null || kindV is JsNull ? "walk" : kindV is JsString ks ? ks.Value : "\u0000not-a-kind";
            bool kindKnown = kindV is null || kindV is JsNull || (kindV is JsString && Names.EdgeKinds.Contains(kind));
            if (!kindKnown) Err("edge-kind", "edgeKind", P(("n", en), ("name", JsValue.StringOf(kindV))), t);
            else if (world is not null && !WORLD_KINDS[world].Contains(kind)) Warn("world-kind", "worldKind", P(("kind", kind)), t);
            if (eo["name"] is not null)
            {
                if (eo["name"] is not JsString ens) Err("name", "pathOddName", P(("n", en)), t);
                else
                {
                    GoodName(ens.Value, t, "badNamePath");
                    if (edgeNames.Contains(ens.Value)) Err("edge-name-twice", "edgeNameTwice", P(("name", ens.Value)), t);
                    edgeNames.Add(ens.Value);
                }
            }
            var from = eo["from"];
            var to = eo["to"];
            bool ok = IsNode(from) && IsNode(to);
            if (!IsNode(from)) Err("edge-node", "edgeFrom", P(("n", en), ("name", JsValue.StringOf(from))), t);
            if (!IsNode(to)) Err("edge-node", "edgeTo", P(("n", en), ("name", JsValue.StringOf(to))), t);
            if (ok && from.Str() == to.Str()) Err("self-loop", "selfLoop", P(("n", en), ("name", from.Str())), t);
            if (ok && from.Str() != to.Str())
            {
                adj[from.Str()].Add(to.Str());
                adj[to.Str()].Add(from.Str());
                facetPathNodes.Add(from.Str());
                facetPathNodes.Add(to.Str());
            }
            var via = eo["via"];
            if (via is not null)
            {
                if (via is not JsArray va || va.Count > CAPS.via) Err("via", "via", P(("n", en), ("max", CAPS.via)), t);
                else
                {
                    foreach (var v in va.Items)
                    {
                        if (v is not JsArray vv || (vv.Count != 2 && vv.Count != 3) || !vv.Items.All(x => x.IsNum()))
                        {
                            Err("shape", "bendShape", P(("n", en)), t);
                            break;
                        }
                        Where(new JsArray().Add(vv[0]).Add(vv[1]), vv[2], t, P(("what", "bend"), ("n", en)));
                    }
                }
            }
            var width = eo["width"];
            if (width is not null && (!width.IsNum() || width.Num() <= 0 || width.Num() > 20)) Err("shape", "pathWidth", P(("n", en)), t);
            var margin = eo["margin"];
            if (margin is not null && (!margin.IsNum() || margin.Num() <= 0 || margin.Num() > 20)) Err("shape", "pathMargin", P(("n", en)), t);
            var crossings = eo["crossings"];
            if (kind == "crumble" && crossings is not null && (!crossings.IsInt() || crossings.Num() < 1 || crossings.Num() > 99)) Err("crossings", "crossings", null, t);
            if (kind == "gate")
            {
                var pad = eo["pad"];
                if (pad is null) Err("gate-pad", "gatePad", P(("n", en)), t);
                else if (!IsNode(pad) || !JsValue.IsTruthy(((JsObject)nodes[pad.Str()]!)["switch"])) Err("gate-pad", "gatePadWrong", P(("n", en), ("name", JsValue.StringOf(pad))), t);
            }
            var power = eo["power"];
            if (kind == "door" && power is null) Err("door-power", "doorPower", null, t);
            if (power is not null)
            {
                if (!Powered.Contains(kind)) Warn("power-kind", "powerKind", null, t);
                if (!lightNames.Contains(JsValue.StringOf(power))) Err("power", "power", P(("n", en), ("name", JsValue.StringOf(power))), t);
            }
            if (kind == "lift" && power is not null && JsValue.IsTruthy(eo["stone"])) Warn("power-stone", "powerStone", null, t);
            bool tideOk = kind == "tide";
            var td = eo["tide"];
            if (td is not null)
            {
                void Bad(string msg)
                {
                    Err("tide", msg, null, t);
                    tideOk = false;
                }
                if (kind != "tide") Warn("tide-kind", "tideKind", null, t);
                else if (td is not JsObject tdo || !tdo["period"].IsNum() || !tdo["dry"].IsNum() || (tdo["phase"] is not null && !tdo["phase"].IsNum())) Bad("tideShape");
                else if (tdo["period"].Num() < 2 || tdo["period"].Num() > 120) Bad("tidePeriod");
                else if (tdo["dry"].Num() < 0.5 || tdo["dry"].Num() > tdo["period"].Num() - 0.5) Bad("tideDry");
                else if (tdo["phase"] is not null && (tdo["phase"].Num() < 0 || tdo["phase"].Num() >= tdo["period"].Num())) Bad("tidePhase");
            }
            long? len = tideOk && ok && from.Str() != to.Str() && !(via is JsArray vl && vl.Count > CAPS.via) ? Tide.SandbarLength(nodes[from.Str()], nodes[to.Str()], via) : null;
            if (len is long ln)
            {
                var cycle = Tide.Cycle(new EdgeSpec(eo).Tide, ln);
                if (!Tide.Crossable(cycle, ln)) Err("tide-long", "tideLong", P(("need", Secs(Tide.DryNeeded(ln))), ("dry", Secs(cycle.Dry))), t);
            }
            if (kind == "updraft" && ok)
            {
                var th = ((JsObject)nodes[to.Str()]!)["h"];
                var fh = ((JsObject)nodes[from.Str()]!)["h"];
                if (th.IsNum() && fh.IsNum() && th.Num() <= fh.Num()) Warn("updraft-down", "updraftDown", null, t);
            }
        }

        // Every point must be reachable from the entrance (along paths either way).
        if (entrances.Count == 1)
        {
            string ent = entrances[0];
            var seen = new HashSet<string>(StringComparer.Ordinal) { ent };
            var todo = new List<string> { ent };
            while (todo.Count > 0)
            {
                var cur = todo[^1];
                todo.RemoveAt(todo.Count - 1);
                if (!adj.TryGetValue(cur, out var nb)) continue;
                foreach (var m in nb)
                {
                    if (seen.Contains(m)) continue;
                    seen.Add(m);
                    todo.Add(m);
                }
            }
            if (adj[ent].Count == 0) Err("entrance-alone", "entranceAlone", null, new ProblemTarget(Node: ent));
            else if (!edges.Items.Any(e => e is JsObject eo && (JsValue.StrictEquals(eo["from"], new JsString(ent)) || JsValue.StrictEquals(eo["to"], new JsString(ent)))
                && !JsValue.StrictEquals(eo["from"], eo["to"]) && IsNode(eo["from"]) && IsNode(eo["to"]) && (eo["kind"] is null || eo["kind"] is JsNull || (eo["kind"] is JsString kk && kk.Value == "walk"))))
                Err("entrance-path", "entrancePath", null, new ProblemTarget(Node: ent));
            foreach (var name in nodeNames) if (!seen.Contains(name) && nodes[name] is JsObject) Err("unreachable", "unreachable", P(("name", name)), new ProblemTarget(Node: name));
        }

        // ─── Light: prism spots, sources and lanes ─────────────────────────────────
        (double, double, double)? PosOf(string name)
        {
            var p = IsNode(new JsString(name)) ? nodes[name] : beacons[name];
            return p is JsObject po && IsXZ(po["at"]) && po["h"].IsNum() ? (((JsArray)po["at"]!)[0].Num(), po["h"].Num(), ((JsArray)po["at"]!)[1].Num()) : null;
        }
        var L = s["light"];
        if (L is not null)
        {
            if (L is not JsObject lobj || lobj["sources"] is not JsArray sources || lobj["lanes"] is not JsArray lanes) Err("shape", "lightShape");
            else
            {
                bool Point(JsValue? x) => IsNode(x) || IsBeacon(x);
                if (sources.Count > CAPS.sources) Err("cap", "capSources", P(("max", CAPS.sources)));
                if (lanes.Count > CAPS.lanes) Err("cap", "capLanes", P(("max", CAPS.lanes)));
                foreach (var x in sources.Items) if (!Point(x)) Err("light-ref", "lightSource", P(("name", JsValue.StringOf(x))));
                if (sources.Count == 0 && lanes.Count > 0) Warn("light-dark", "lightDark");
                var lanesSeen = new HashSet<string>(StringComparer.Ordinal);
                foreach (var l in lanes.Items)
                {
                    if (l is not JsArray la || la.Count != 2)
                    {
                        Err("shape", "laneShape");
                        continue;
                    }
                    JsValue? a = la[0], b = la[1];
                    if (!Point(a) || !Point(b))
                    {
                        Err("light-ref", "laneRef", P(("name", JsValue.StringOf(Point(a) ? b : a))));
                        continue;
                    }
                    string sa = a.Str(), sb = b.Str();
                    if (sa == sb) Err("lane-self", "laneSelf", P(("name", sa)));
                    string key = string.CompareOrdinal(sa, sb) <= 0 ? sa + "\u0000" + sb : sb + "\u0000" + sa;
                    if (lanesSeen.Contains(key)) Err("lane-twice", "laneTwice", P(("a", sa), ("b", sb)));
                    lanesSeen.Add(key);
                    var pa = PosOf(sa);
                    var pb = PosOf(sb);
                    if (sa != sb && pa is { } qa && pb is { } qb && qa.Item1 == qb.Item1 && qa.Item2 == qb.Item2 && qa.Item3 == qb.Item3) Err("lane-zero", "laneZero", P(("a", sa), ("b", sb)));
                }
            }
        }
        foreach (var name in nodeNames)
        {
            if (nodes[name] is not JsObject nd || !JsValue.IsTruthy(nd["facet"])) continue;
            if (!facetPathNodes.Contains(name) || JsValue.IsTruthy(nd["void"]) || JsValue.IsTruthy(nd["exit"]) || JsValue.IsTruthy(nd["entrance"])) Err("facet", "facet", P(("name", name)), new ProblemTarget(Node: name));
            else if (!lightNames.Contains(name)) Warn("facet-dark", "facetDark", P(("name", name)), new ProblemTarget(Node: name));
        }

        // ─── Defaults, collectibles, scenery ───────────────────────────────────────
        bool EdgeRefOk(JsValue? r, string? at)
        {
            if (r is not JsString rs) return false;
            string re = rs.Value;
            return edges.Items.Any(e => e is JsObject eo && (JsValue.StrictEquals(eo["name"], rs)
                || (at is not null && ((eo["from"] is JsString f1 && f1.Value == at && eo["to"] is JsString t1 && t1.Value == re) || (eo["to"] is JsString t2 && t2.Value == at && eo["from"] is JsString f2 && f2.Value == re)))
                || JsValue.StringOf(eo["from"]) + "-" + JsValue.StringOf(eo["to"]) == re));
        }
        var defaults = s["defaults"];
        if (defaults is not null)
        {
            if (defaults is not JsArray da) Err("shape", "defaultsShape");
            else
            {
                foreach (var d in da.Items)
                {
                    if (d is not JsObject dobj || !IsNode(dobj["node"]))
                    {
                        Err("default-ref", "defaultPoint", P(("name", JsValue.StringOf(d is JsObject dd ? dd["node"] : d))));
                        continue;
                    }
                    string dn = dobj["node"].Str();
                    foreach (var f in new[] { "from", "to" })
                        if (!EdgeRefOk(dobj[f], dn)) Err("default-ref", "defaultPath", P(("node", dn), ("name", JsValue.StringOf(dobj[f]))), new ProblemTarget(Node: dn));
                }
            }
        }
        var colls = s["collectibles"];
        if (colls is not null)
        {
            var cs = colls as JsArray ?? new JsArray();
            if (colls is not JsArray) Err("shape", "treasuresShape");
            if (cs.Count > CAPS.collectibles) Err("cap", "capTreasures", P(("n", cs.Count), ("max", CAPS.collectibles)));
            foreach (var c in cs.Items)
            {
                if (c is not JsObject co || !EdgeRefOk(co["edge"], null)) Err("collectible-ref", "treasureRef", P(("name", JsValue.StringOf(c is JsObject cc ? cc["edge"] : c))));
                else if (!co["at"].IsNum() || co["at"].Num() < 0 || co["at"].Num() > 1) Err("collectible-at", "treasureAt");
            }
        }
        var lands = s["lands"];
        if (lands is not null)
        {
            var ls = lands as JsArray ?? new JsArray();
            if (lands is not JsArray || ls.Count > CAPS.lands) Err("cap", "capMeadows", P(("max", CAPS.lands)));
            foreach (var l in ls.Items)
            {
                if (l is not JsObject lob || !lob["r"].IsNum() || lob["r"].Num() <= 0 || lob["r"].Num() > 60) Err("shape", "meadowSize");
                else Where(lob["at"], lob["h"], null, P(("what", "meadow")));
            }
        }
        var brooks = s["brooks"];
        if (brooks is not null)
        {
            var bs = brooks as JsArray ?? new JsArray();
            if (brooks is not JsArray || bs.Count > CAPS.brooks) Err("cap", "capBrooks", P(("max", CAPS.brooks)));
            foreach (var b in bs.Items)
            {
                if (b is not JsArray ba || ba.Count < 2 || ba.Count > CAPS.brookPoints) Err("shape", "brookPoints", P(("max", CAPS.brookPoints)));
                else foreach (var p in ba.Items) Where(p, null, null, P(("what", "brook")));
            }
        }
        var props = s["props"];
        if (props is not null)
        {
            var ps = props as JsArray ?? new JsArray();
            if (props is not JsArray) Err("shape", "propsShape");
            if (ps.Count > CAPS.props) Err("cap", "capProps", P(("n", ps.Count), ("max", CAPS.props)));
            for (int k = 0; k < ps.Count; k++)
            {
                var t = new ProblemTarget(Prop: k);
                if (ps[k] is not JsObject p || p["kit"] is not JsString kit || p["part"] is not JsString part || !IsChars(kit.Value, 1, 48, true) || !IsChars(part.Value, 1, 48, true))
                {
                    Err("prop", "propWhich", null, t);
                    continue;
                }
                Where(p["at"], p["y"], t, P(("what", "prop")));
                if (p["rot"] is not null && !p["rot"].IsNum()) Err("prop", "propTurn", null, t);
                if (p["scale"] is not null && (!p["scale"].IsNum() || p["scale"].Num() < 0.1 || p["scale"].Num() > 10)) Err("prop", "propSize", null, t);
            }
        }
        var weather = s["weather"];
        if (weather is not null)
        {
            if (weather is not JsObject w) Err("shape", "weatherShape");
            else
            {
                foreach (var (k, v) in w.Entries)
                {
                    int max = k == "sunAz" ? 360 : 1;
                    if (!new[] { "tod", "sunAz", "fireflies", "haze", "motes" }.Contains(k)) Warn("weather", "weatherKey", P(("name", k)));
                    else if (!v.IsNum() || v.Num() < 0 || v.Num() > max) Err("weather", "weatherRange", P(("name", k), ("max", max)));
                }
            }
        }
        var decor = s["decor"];
        if (decor is not null)
        {
            if (decor is not JsObject d) Err("shape", "decorShape");
            else
            {
                if (d["auto"] is not null && !(d["auto"] is JsString au && (au.Value == "full" || au.Value == "light" || au.Value == "none"))) Err("decor", "decorAuto");
                if (d["trees"] is not null && (!d["trees"].IsInt() || d["trees"].Num() < 0 || d["trees"].Num() > 200)) Err("decor", "decorTrees");
                if (d["mushrooms"] is not null && (!d["mushrooms"].IsInt() || d["mushrooms"].Num() < 0 || d["mushrooms"].Num() > 200)) Err("decor", "decorMushrooms");
                if (d["tod"] is not null && (!d["tod"].IsNum() || d["tod"].Num() < 0 || d["tod"].Num() > 1)) Err("decor", "decorTod");
            }
        }
        var view = s["view"];
        if (view is not null)
        {
            if (view is not JsObject v || !v["yaw"].IsNum() || !v["zoom"].IsNum() || v["zoom"].Num() < 0 || v["zoom"].Num() > 1
                || (v["pitch"] is not null && (!v["pitch"].IsNum() || Math.Abs(v["pitch"].Num()) > 0.6)) || (v["focus"] is not null && !IsXZ(v["focus"])))
                Err("view", "view");
            else if (v["focus"] is not null) Where(v["focus"], null, null, P(("what", "focus")));
        }
        var demo = s["demo"];
        if (demo is not null)
        {
            if (demo is not JsObject d) Err("demo", "demoShape");
            else
            {
                if (d["caption"] is not JsString cap || JsTrim(cap.Value).Length == 0 || cap.Value.Length > CAPS.hint) Err("demo", "demoCaption", P(("max", CAPS.hint)));
                var c = d["cam"];
                if (c is not JsObject co || !co["yaw"].IsNum() || !co["pitch"].IsNum() || !co["zoom"].IsNum() || co["zoom"].Num() < 0 || co["zoom"].Num() > 1 || (co["focus"] is not null && !IsXZ(co["focus"]))) Err("demo", "demoCam");
                if (d["loop"] is not JsBool) Err("demo", "demoLoop");
                if (d["poster"] is not null && (!d["poster"].IsInt() || d["poster"].Num() < 0)) Err("demo", "demoPoster");
            }
        }
        static int Rank(string level) => level == "error" ? 0 : level == "warn" ? 1 : 2;
        return JsMath.StableSorted(outList, (a, b) => Rank(a.Level) - Rank(b.Level));
    }

    /// <summary>Validate a written level.</summary>
    public static List<Problem> Validate(LevelSpec spec) => Validate(spec.Raw);

    /// <summary>Just the errors: what stops a level compiling.</summary>
    public static List<Problem> ErrorsOf(IEnumerable<Problem> problems) => problems.Where(p => p.Level == "error").ToList();

    /// <summary>Problems as JSON (an array, as the TypeScript writes it).</summary>
    public static JsArray ToJson(IEnumerable<Problem> problems) => new(problems.Select(p => (JsValue?)p.ToJson()));

    /// <summary>A short summary for logs.</summary>
    public static string Summary(IEnumerable<Problem> problems)
    {
        var sb = new StringBuilder();
        foreach (var p in problems) sb.Append(p.Level).Append(' ').Append(p.Code).Append(": ").Append(p.Text).Append('\n');
        return sb.ToString();
    }
}
