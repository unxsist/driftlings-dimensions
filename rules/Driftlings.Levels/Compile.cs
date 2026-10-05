using Driftlings.Js;
using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>An edge's shape for the terrain generator (world units; levels3's <c>EdgeGeo</c>).</summary>
public sealed class EdgeGeo
{
    /// <summary>What the ground does along it (tide crossings and lagoons are ground, "walk").</summary>
    public EdgeKind Kind { get; init; }

    /// <summary>The edge's own kind.</summary>
    public EdgeKind Link { get; init; }

    /// <summary>Its name (written, or "from-to").</summary>
    public string Name { get; init; } = "";

    /// <summary>The node it starts at.</summary>
    public string From { get; init; } = "";

    /// <summary>The node it ends at.</summary>
    public string To { get; init; } = "";

    /// <summary>Points along it, about a quarter unit apart (world units).</summary>
    public V3[] Pts { get; init; } = [];

    /// <summary>Path width.</summary>
    public double Width { get; init; }

    /// <summary>Land either side.</summary>
    public double Margin { get; init; }

    /// <summary>Runs through the inside of the island.</summary>
    public bool Cave { get; init; }

    /// <summary>A little plank bridge over a brook.</summary>
    public bool Deck { get; init; }
}

/// <summary>What a written level compiles to (levels3's <c>Compiled</c>).</summary>
public sealed class Compiled
{
    /// <summary>The level as written.</summary>
    public required LevelSpec Spec { get; init; }

    /// <summary>The graph to play.</summary>
    public required PathLevel Level { get; init; }

    /// <summary>Node names, by index.</summary>
    public required List<string> NodeNames { get; init; }

    /// <summary>Node positions (world units, y including BASE_Y).</summary>
    public required V3[] NodePos { get; init; }

    /// <summary>Edge shapes for the generator.</summary>
    public required List<EdgeGeo> Edges { get; init; }

    /// <summary>The light points' names (beacons first, then points on the light), in light order.</summary>
    public required List<string> LightNames { get; init; }

    /// <summary>The compiled level's gameplay fingerprint.</summary>
    public string Fingerprint => Sim.Version.Fingerprint(Level);
}

/// <summary>Turning a written level into the path graph the sim walks (levels3's compile.ts).</summary>
public static class Compiler
{
    /// <summary>Kinds that only go one way, from <c>from</c> to <c>to</c>.</summary>
    public static readonly EdgeKind[] ONE_WAY = [EdgeKind.Drop, EdgeKind.Dig, EdgeKind.Climb, EdgeKind.Lift, EdgeKind.Bounce, EdgeKind.Cart, EdgeKind.Gust, EdgeKind.Updraft];

    /// <summary>Kinds whose path runs through water: the island grows along them as ground.</summary>
    public static readonly EdgeKind[] WATER_KINDS = [EdgeKind.Tide, EdgeKind.Lagoon];

    /// <summary>What the ground does along an edge of this kind.</summary>
    public static EdgeKind GroundKind(EdgeKind kind) => WATER_KINDS.Contains(kind) ? EdgeKind.Walk : kind;

    /// <summary>Read and compile a level from JSON5 text.</summary>
    public static Compiled Compile(string specText) => Compile(LevelSpec.Parse(specText));

    /// <summary>
    /// Compile a written level. Checks it first: a level with errors throws a <see cref="LevelError"/>.
    /// </summary>
    public static Compiled Compile(LevelSpec spec)
    {
        var errors = Validator.ErrorsOf(Validator.Validate(spec));
        if (errors.Count > 0) throw new LevelError(spec.Id, errors);
        var nodeNames = spec.NodeNames;
        int Idx(string n)
        {
            int k = nodeNames.IndexOf(n);
            if (k < 0) throw new LevelCompileException($"{spec.Id}: unknown node \"{n}\"");
            return k;
        }
        var nodePos = nodeNames.Select(n =>
        {
            var s = spec.Node(n);
            var at = s.At;
            return new V3(at.X, LevelSpec.BASE_Y + s.H, at.Z);
        }).ToArray();
        var specEdges = spec.Edges;
        string EdgeName(EdgeSpec e) => e.Name ?? (e.NameRaw is JsValue nv && nv is not JsNull ? nv.ToJsString() : $"{e.From}-{e.To}");
        var light = LightOf(spec, nodeNames, nodePos);
        var geos = new List<EdgeGeo>();
        var pathEdges = new List<PathEdge>();
        foreach (var e in specEdges)
        {
            var kind = e.Kind;
            int a = Idx(e.From), b = Idx(e.To);
            var ctrl = Shape.Of(kind, nodePos[a], nodePos[b], e.Via);
            double? drop = kind == EdgeKind.Drop ? nodePos[a].Y - nodePos[b].Y : null;
            var pe = Graph.BakeEdge(a, b, kind, ctrl, ONE_WAY.Contains(kind), e.Route, e.Stone, drop);
            if (kind == EdgeKind.Crumble && e.Crossings is double cr) pe.Crossings = (int)cr;
            if (kind == EdgeKind.Gate)
            {
                if (e.Pad is not string pad || pad.Length == 0) throw new LevelCompileException($"{spec.Id}: gate {EdgeName(e)} has no switch (pad)");
                if (!spec.HasNode(pad) || !spec.Node(pad).Switch) throw new LevelCompileException($"{spec.Id}: gate {EdgeName(e)}: \"{pad}\" isn't a switch node");
                pe.Pad = Idx(pad);
            }
            if (e.Power is JsValue power)
            {
                int p = power is JsString ps ? light.Names.IndexOf(ps.Value) : -1;
                if (p < 0) throw new LevelCompileException($"{spec.Id}: {EdgeName(e)} is powered by \"{power.ToJsString()}\", which isn't a light point");
                pe.Power = p;
            }
            if (kind == EdgeKind.Tide) pe.Tide = Tide.Cycle(e.Tide, pe.Length);
            geos.Add(new EdgeGeo
            {
                Kind = GroundKind(kind), Link = kind, Name = EdgeName(e), From = e.From, To = e.To,
                Pts = pe.Pts.Select(q => new V3(q.X / 1024.0, q.Y / 1024.0, q.Z / 1024.0)).ToArray(),
                Width = e.Width ?? LevelSpec.DEFAULT_WIDTH, Margin = e.Margin ?? LevelSpec.DEFAULT_MARGIN, Cave = e.Cave, Deck = e.Deck,
            });
            pathEdges.Add(pe);
        }
        int EdgeRef(string r, string? at = null)
        {
            int byName = specEdges.FindIndex(e => e.Name == r);
            if (byName >= 0) return byName;
            if (at is not null)
            {
                int k = specEdges.FindIndex(e => (e.From == at && e.To == r) || (e.To == at && e.From == r));
                if (k >= 0) return k;
            }
            int k2 = specEdges.FindIndex(e => EdgeName(e) == r);
            if (k2 >= 0) return k2;
            throw new LevelCompileException($"{spec.Id}: unknown edge \"{r}\"{(at is not null ? $" at {at}" : "")}");
        }
        var defaults = new SortedDictionary<int, SortedDictionary<int, int>>();
        foreach (var d in spec.Defaults)
        {
            int n = Idx(d.Node);
            if (!defaults.TryGetValue(n, out var m)) defaults[n] = m = [];
            m[EdgeRef(d.From, d.Node)] = EdgeRef(d.To, d.Node);
        }
        int entranceNode = nodeNames.FindIndex(n => spec.Node(n).Entrance);
        if (entranceNode < 0) throw new LevelCompileException($"{spec.Id}: no entrance node");
        int entranceEdge = pathEdges.FindIndex(e => (e.A == entranceNode || e.B == entranceNode) && e.Kind == EdgeKind.Walk);
        var skills = new SkillBag();
        foreach (var (k, v) in spec.Skills.Entries)
            if (v is JsNumber nv && Names.TryParseSkill(k, out var sk)) skills[sk] = (int)nv.Value;
        var level = new PathLevel
        {
            Id = spec.Id,
            Name = spec.Name,
            Hint = spec.Hint,
            Nodes = nodeNames.Select((n, k) =>
            {
                var s = spec.Node(n);
                var p = nodePos[k];
                return new PathNode { Pos = new QVec(JsMath.RoundToInt(p.X * 1024), JsMath.RoundToInt(p.Y * 1024), JsMath.RoundToInt(p.Z * 1024)), Exit = s.Exit, Pad = s.Switch, Facet = s.Facet };
            }).ToArray(),
            Edges = [.. pathEdges],
            Defaults = defaults,
            EntranceNode = entranceNode,
            EntranceEdge = entranceEdge,
            Collectibles = spec.Collectibles.Select(c =>
            {
                int e = EdgeRef(c.Edge);
                var cum = pathEdges[e].Cum;
                return new Collectible(e, JsMath.RoundToInt(cum[^1] * c.At));
            }).ToArray(),
            Driftlings = spec.Driftlings,
            SaveQuota = spec.Quota,
            Perfect = spec.Perfect,
            ReleaseInterval = JsMath.RoundToInt(spec.Release * PathSim.TPS),
            Skills = skills,
            TimeLimit = JsMath.RoundToInt(Math.Max(Math.Max(spec.Time, spec.Par * 4), 600) * PathSim.TPS),
            ParTime = JsMath.RoundToInt(spec.Par * PathSim.TPS),
            Stars = ((JsArray)spec.Raw["stars"]!).Items.Select(v => v.Num()).ToArray(),
        };
        if (light.Graph is not null) level.Light = light.Graph;
        return new Compiled { Spec = spec, Level = level, NodeNames = nodeNames, NodePos = nodePos, Edges = geos, LightNames = light.Names };
    }

    /// <summary>
    /// The light graph: beacons (in the order written), then the path points the light names (in
    /// node order) become light points; lanes and sources by index. No light, no graph.
    /// </summary>
    private static (LightGraph? Graph, List<string> Names) LightOf(LevelSpec spec, List<string> nodeNames, V3[] nodePos)
    {
        var beacons = spec.Beacons ?? new JsObject();
        var named = new HashSet<string>(StringComparer.Ordinal);
        var lightSpec = spec.Light;
        var sources = (lightSpec?["sources"] as JsArray)?.Items ?? [];
        var lanes = (lightSpec?["lanes"] as JsArray)?.Items ?? [];
        foreach (var s in sources) if (s is JsString ss) named.Add(ss.Value);
        foreach (var l in lanes) if (l is JsArray la) foreach (var x in la.Items) if (x is JsString xs) named.Add(xs.Value);
        foreach (var e in spec.Edges) if (e.Power is JsString ps) named.Add(ps.Value);
        bool Own(string n) => beacons.Has(n);
        var names = new List<string>(beacons.Keys);
        names.AddRange(nodeNames.Where(n => named.Contains(n) && !Own(n)));
        if (names.Count == 0) return (null, names);
        int Q(double v) => JsMath.RoundToInt(v * 1024);
        var points = names.Select(n =>
        {
            V3 p;
            if (Own(n) && beacons[n] is JsObject b)
            {
                var at = (JsArray)b["at"]!;
                p = new V3(at[0].Num(), LevelSpec.BASE_Y + b["h"].Num(), at[1].Num());
            }
            else p = nodePos[nodeNames.IndexOf(n)];
            return new QVec(Q(p.X), Q(p.Y), Q(p.Z));
        }).ToArray();
        var node = names.Select(n => Own(n) ? -1 : nodeNames.IndexOf(n)).ToArray();
        int At(JsValue? n) => n is JsString s ? names.IndexOf(s.Value) : -1;
        var laneArr = lanes.Select(l => { var la = (JsArray)l!; return (At(la[0]), At(la[1])); }).ToArray();
        var srcArr = sources.Select(At).ToArray();
        return (Light.BakeLight(points, node, laneArr, srcArr), names);
    }

    /// <summary>An edge's control points as <c>compile()</c> shapes them (for an editor drawing half-made levels).</summary>
    public static List<V3> EdgeShape(EdgeKind kind, V3 a, V3 b, IReadOnlyList<(double X, double Z, double? H)> via) => Shape.Of(kind, a, b, via);
}
