using Driftlings.Js;
using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>
/// A level as it's written (<c>levels/*.level.json5</c>; levels3's <c>LevelSpec</c>): a typed view
/// over the JSON tree it was read from. <see cref="Raw"/> keeps everything exactly as written
/// (property order included: node indices come from it); the typed members read from it and
/// assume the level has been validated (see <see cref="Validator.Validate(LevelSpec)"/>).
/// </summary>
public sealed class LevelSpec
{
    /// <summary>The world's base height (y of h = 0).</summary>
    public const double BASE_Y = 14;

    /// <summary>Path width when a level doesn't say.</summary>
    public const double DEFAULT_WIDTH = 1.6;

    /// <summary>Land either side of a path when a level doesn't say.</summary>
    public const double DEFAULT_MARGIN = 5.5;

    /// <summary>The level as read.</summary>
    public JsObject Raw { get; }

    /// <summary>A view over a level's JSON tree.</summary>
    public LevelSpec(JsObject raw) => Raw = raw;

    /// <summary>Read a level from JSON5 text (levels3's <c>parseSpec</c>).</summary>
    public static LevelSpec Parse(string text) => new((JsObject)Json5.Parse(text));

    /// <summary>The spec as compact JSON.</summary>
    public override string ToString() => JsonText.Write(Raw);

    private string? S(string k) => Raw[k]?.AsString;
    private double D(string k) => Raw[k]?.AsNumber ?? double.NaN;

    /// <summary>The id.</summary>
    public string Id => S("id") ?? "";

    /// <summary>The name.</summary>
    public string Name => S("name") ?? "";

    /// <summary>The id, or else the name, or "isle" (the island's seed).</summary>
    public string SeedName => Raw["id"] is JsValue id && id is not JsNull ? id.ToJsString() : Raw["name"] is JsValue n && n is not JsNull ? n.ToJsString() : "isle";

    /// <summary>The world ("meadow", "crystal", "cloud", "mushroom", "cove").</summary>
    public string World => S("world") ?? "";

    /// <summary>The hint.</summary>
    public string? Hint => S("hint");

    /// <summary>The spec format (2, or null for the first).</summary>
    public int? Format => Raw["format"] is JsNumber f ? (int)f.Value : null;

    /// <summary>How many Driftlings.</summary>
    public int Driftlings => (int)D("driftlings");

    /// <summary>How many to save.</summary>
    public int Quota => (int)D("quota");

    /// <summary>Saves for the perfect bonus (default: all).</summary>
    public int? Perfect => Raw["perfect"] is JsNumber p ? (int)p.Value : null;

    /// <summary>Seconds between releases at the default rate.</summary>
    public double Release => D("release");

    /// <summary>Seconds: a safety net only.</summary>
    public double Time => D("time");

    /// <summary>Par, in seconds.</summary>
    public double Par => D("par");

    /// <summary>The skills as written.</summary>
    public JsObject Skills => Raw["skills"] as JsObject ?? new JsObject();

    /// <summary>The nodes as written, by name (in JavaScript's key order).</summary>
    public JsObject NodesRaw => Raw["nodes"] as JsObject ?? new JsObject();

    /// <summary>The node names, in order: node k of the compiled level is name k.</summary>
    public List<string> NodeNames => NodesRaw.Keys;

    /// <summary>A node by name.</summary>
    public NodeSpec Node(string name) => new((JsObject)NodesRaw[name]!);

    /// <summary>Does a node of this name exist?</summary>
    public bool HasNode(string name) => NodesRaw.Has(name) && NodesRaw[name] is JsObject;

    /// <summary>The edges, in order.</summary>
    public List<EdgeSpec> Edges => (Raw["edges"] as JsArray)?.Items.Select(e => new EdgeSpec((JsObject)e!)).ToList() ?? [];

    /// <summary>Junction defaults: at node, arriving from <c>From</c>, go on to <c>To</c>.</summary>
    public List<(string Node, string From, string To)> Defaults => (Raw["defaults"] as JsArray)?.Items.Select(d =>
    {
        var o = (JsObject)d!;
        return (o["node"].Str(), o["from"].Str(), o["to"].Str());
    }).ToList() ?? [];

    /// <summary>Collectibles: an edge (by name) and how far along it (0…1).</summary>
    public List<(string Edge, double At)> Collectibles => (Raw["collectibles"] as JsArray)?.Items.Select(c =>
    {
        var o = (JsObject)c!;
        return (o["edge"].Str(), o["at"].Num());
    }).ToList() ?? [];

    /// <summary>Extra land: where, radius, height.</summary>
    public List<(double X, double Z, double R, double H)> Lands => (Raw["lands"] as JsArray)?.Items.Select(l =>
    {
        var o = (JsObject)l!;
        var at = (JsArray)o["at"]!;
        return (at[0].Num(), at[1].Num(), o["r"].Num(), o["h"].Num());
    }).ToList() ?? [];

    /// <summary>Brooks: lines of [x, z] points.</summary>
    public List<List<(double X, double Z)>> Brooks => (Raw["brooks"] as JsArray)?.Items.Select(b =>
        ((JsArray)b!).Items.Select(p => (((JsArray)p!)[0].Num(), ((JsArray)p!)[1].Num())).ToList()).ToList() ?? [];

    /// <summary>The scenery settings, if any.</summary>
    public JsObject? Decor => Raw["decor"] as JsObject;

    /// <summary>Light beacons by name, if any.</summary>
    public JsObject? Beacons => Raw["beacons"] as JsObject;

    /// <summary>Light sources and lanes, if any.</summary>
    public JsObject? Light => Raw["light"] as JsObject;

    /// <summary>The reference solution, if any.</summary>
    public JsArray? Solution => Raw["solution"] as JsArray;

    /// <summary>Is this a teaching demo?</summary>
    public JsObject? Demo => Raw["demo"] as JsObject;
}

/// <summary>A written node (levels3's <c>NodeSpec</c>).</summary>
public readonly struct NodeSpec(JsObject raw)
{
    /// <summary>The node as written.</summary>
    public JsObject Raw { get; } = raw;

    /// <summary>x, z.</summary>
    public (double X, double Z) At
    {
        get
        {
            var a = (JsArray)Raw["at"]!;
            return (a[0].Num(), a[1].Num());
        }
    }

    /// <summary>Height above the world's base.</summary>
    public double H => Raw["h"]?.AsNumber ?? double.NaN;

    /// <summary>The portal hangs above this node.</summary>
    public bool Entrance => JsValue.IsTruthy(Raw["entrance"]);

    /// <summary>Home.</summary>
    public bool Exit => JsValue.IsTruthy(Raw["exit"]);

    /// <summary>A lantern post.</summary>
    public bool Lantern => JsValue.IsTruthy(Raw["lantern"]);

    /// <summary>Out in the open sky: no land here.</summary>
    public bool Void => JsValue.IsTruthy(Raw["void"]);

    /// <summary>A switch stone.</summary>
    public bool Switch => JsValue.IsTruthy(Raw["switch"]);

    /// <summary>A prism spot.</summary>
    public bool Facet => JsValue.IsTruthy(Raw["facet"]);
}

/// <summary>A written edge (levels3's <c>EdgeSpec</c>).</summary>
public readonly struct EdgeSpec(JsObject raw)
{
    /// <summary>The edge as written.</summary>
    public JsObject Raw { get; } = raw;

    /// <summary>Its name, if it has one.</summary>
    public string? Name => Raw["name"]?.AsString;

    /// <summary>The <c>name</c> field as written (any value).</summary>
    public JsValue? NameRaw => Raw["name"];

    /// <summary>Where it starts (a node name).</summary>
    public string From => Raw["from"]?.AsString ?? JsValue.StringOf(Raw["from"]);

    /// <summary>Where it ends (a node name).</summary>
    public string To => Raw["to"]?.AsString ?? JsValue.StringOf(Raw["to"]);

    /// <summary>Its kind (<c>kind ?? "walk"</c>).</summary>
    public EdgeKind Kind
    {
        get
        {
            var k = Raw["kind"];
            if (k is null || k is JsNull) return EdgeKind.Walk;
            Names.TryParseKind(k.AsString ?? "", out var kind);
            return kind;
        }
    }

    /// <summary>Bends: [x, z] or [x, z, h].</summary>
    public List<(double X, double Z, double? H)> Via => (Raw["via"] as JsArray)?.Items.Select(v =>
    {
        var a = (JsArray)v!;
        return (a[0].Num(), a[1].Num(), a.Count > 2 && a[2] is JsNumber h ? (double?)h.Value : null);
    }).ToList() ?? [];

    /// <summary>Path width.</summary>
    public double? Width => Raw["width"]?.AsNumber;

    /// <summary>Land either side.</summary>
    public double? Margin => Raw["margin"]?.AsNumber;

    /// <summary>The route as written (any value).</summary>
    public JsValue? Route => Raw["route"];

    /// <summary>A float-stone lift.</summary>
    public bool Stone => JsValue.IsTruthy(Raw["stone"]);

    /// <summary>A path through the inside of the island.</summary>
    public bool Cave => JsValue.IsTruthy(Raw["cave"]);

    /// <summary>A little plank bridge over a brook.</summary>
    public bool Deck => JsValue.IsTruthy(Raw["deck"]);

    /// <summary>A crumbling path's crossings.</summary>
    public double? Crossings => Raw["crossings"]?.AsNumber;

    /// <summary>A gate's switch node.</summary>
    public string? Pad => Raw["pad"]?.AsString;

    /// <summary>The light point powering it (as written).</summary>
    public JsValue? Power => Raw["power"];

    /// <summary>A tide crossing's cycle in seconds, as written.</summary>
    public (double Period, double Dry, double? Phase)? Tide => Raw["tide"] is JsObject t
        ? (t["period"].Num(), t["dry"].Num(), t["phase"] is JsNumber p ? p.Value : null)
        : null;
}
