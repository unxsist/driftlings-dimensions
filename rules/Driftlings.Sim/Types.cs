using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// Every skill, in a fixed order: replays store a skill as its index here, so only ever append
/// (pathsim's <c>SKILLS</c>).
/// </summary>
public enum Skill : byte
{
    Guide, Builder, Basher, Digger, Floater, Climber, Bomber, Wisp, Lantern, Prism, Kite,
    // Coral Cove.
    Raft,
}

/// <summary>
/// What an edge is (pathsim's <c>EdgeKind</c>), in the fixed order of <c>EDGE_KINDS</c>:
/// fingerprints store a kind as its index, so only append. See types.ts for each one's rules.
/// </summary>
public enum EdgeKind : byte
{
    Walk, Bridge, Tunnel, Dig, Blast, Drop, Climb, Lift, Spirit, Bounce, Cart, Gust, Crumble, Gate, Door, Rune, Updraft,
    // Coral Cove.
    Tide, Lagoon,
}

/// <summary>A Driftling's state (pathsim's <c>LState</c>, same numbers).</summary>
public enum LState : byte
{
    /// <summary>Drifting down from the portal in a bubble.</summary>
    Arrive = 0,
    Walk = 1,
    Guide = 2,
    Build = 3,
    Bash = 4,
    Dig = 5,
    Fall = 6,
    Float = 7,
    Lift = 8,
    Climb = 9,
    Exiting = 10,
    Saved = 11,
    Dead = 12,
    /// <summary>Thrown up by a bounce mushroom.</summary>
    Bounce = 13,
    /// <summary>Riding a mine cart.</summary>
    Ride = 14,
    /// <summary>Gliding on a gust under an umbrella.</summary>
    Glide = 15,
    /// <summary>Riding an updraft up under a kite.</summary>
    Soar = 16,
    /// <summary>Warping between teleport runes (a fixed 48 ticks).</summary>
    Warp = 17,
    /// <summary>Waiting at the shore of a flooded tide crossing for the water to go out.</summary>
    Wait = 20,
    /// <summary>Washed back along a tide crossing by the rising water.</summary>
    Wash = 21,
    /// <summary>Paddling a raft across water.</summary>
    Paddle = 22,
}

/// <summary>How a Driftling was lost.</summary>
public enum Cause : byte
{
    None = 0,
    Splat = 1,
    Exploded = 2,
    Drowned = 3,
}

/// <summary>The kit a Driftling carries until it reaches the link it opens.</summary>
public enum Kit : byte
{
    None = 0,
    Builder = 1,
    Basher = 2,
    Digger = 3,
    /// <summary>A prism, set down at the next prism spot it reaches.</summary>
    Prism = 4,
}

/// <summary>Names of skills, edge kinds and routes as the TypeScript writes them.</summary>
public static class Names
{
    /// <summary>Skill names in <see cref="Skill"/> order (pathsim's <c>SKILLS</c>).</summary>
    public static readonly string[] Skills = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite", "raft"];

    /// <summary>Edge kind names in <see cref="EdgeKind"/> order (pathsim's <c>EDGE_KINDS</c>).</summary>
    public static readonly string[] EdgeKinds = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "spirit", "bounce", "cart", "gust", "crumble", "gate", "door", "rune", "updraft", "tide", "lagoon"];

    /// <summary>A skill's name.</summary>
    public static string Of(Skill s) => Skills[(int)s];

    /// <summary>An edge kind's name.</summary>
    public static string Of(EdgeKind k) => EdgeKinds[(int)k];

    /// <summary>The skill called <paramref name="name"/>, if there is one.</summary>
    public static bool TryParseSkill(string name, out Skill skill)
    {
        int k = Array.IndexOf(Skills, name);
        skill = (Skill)Math.Max(0, k);
        return k >= 0;
    }

    /// <summary>The edge kind called <paramref name="name"/>, if there is one.</summary>
    public static bool TryParseKind(string name, out EdgeKind kind)
    {
        int k = Array.IndexOf(EdgeKinds, name);
        kind = (EdgeKind)Math.Max(0, k);
        return k >= 0;
    }
}

/// <summary>A point in Q10 fixed point: 1024 = one Driftling height (one world unit).</summary>
public readonly record struct QVec(int X, int Y, int Z)
{
    /// <summary>The coordinate by index (0 x, 1 y, 2 z).</summary>
    public int this[int i] => i == 0 ? X : i == 1 ? Y : Z;

    /// <summary>As a JSON array.</summary>
    public JsArray ToJson() => new JsArray().Add(X).Add(Y).Add(Z);

    /// <summary>From a JSON array of three numbers.</summary>
    public static QVec FromJson(JsValue? v)
    {
        var a = (JsArray)v!;
        return new QVec((int)a[0].Num(), (int)a[1].Num(), (int)a[2].Num());
    }
}

/// <summary>A point on the path graph.</summary>
public sealed class PathNode
{
    /// <summary>Where it stands (Q).</summary>
    public QVec Pos { get; set; }

    /// <summary>Reaching this node brings a Driftling home.</summary>
    public bool Exit { get; set; }

    /// <summary>A switch: a guide standing here holds its gates open.</summary>
    public bool Pad { get; set; }

    /// <summary>A prism spot: a Driftling carrying a prism sets it down here.</summary>
    public bool Facet { get; set; }
}

/// <summary>
/// A tide crossing's cycle, in ticks. At tick t it is <c>(t + phase) mod period</c> ticks into
/// its cycle: dry for the first <c>dry</c> ticks, then under water for the rest.
/// </summary>
public readonly record struct TideCycle(int Period, int Dry, int Phase)
{
    /// <summary>As JSON (period, dry, phase).</summary>
    public JsObject ToJson() => new JsObject().Set("period", Period).Set("dry", Dry).Set("phase", Phase);
}

/// <summary>An edge of the path graph: a path or link from node A to node B, sampled in Q.</summary>
public sealed class PathEdge
{
    /// <summary>The node it starts at.</summary>
    public int A { get; set; }

    /// <summary>The node it ends at.</summary>
    public int B { get; set; }

    /// <summary>What it is.</summary>
    public EdgeKind Kind { get; set; }

    /// <summary>Sample points from A to B (Q), about a quarter unit apart.</summary>
    public QVec[] Pts { get; set; } = [];

    /// <summary>Cumulative length at each sample (Q); the last is the edge's length.</summary>
    public int[] Cum { get; set; } = [];

    /// <summary>Walkers only go A → B.</summary>
    public bool OneWay { get; set; }

    /// <summary>
    /// How hard the route is ("easy", "hard", "secret"), exactly as written in the level (any
    /// JSON value; only those three strings count for scoring). Null: none.
    /// </summary>
    public JsValue? Route { get; set; }

    /// <summary>A lift powered by a float stone (anyone floats up); otherwise it needs a wisp.</summary>
    public bool Stone { get; set; }

    /// <summary>A drop's height (Q): above SPLAT_HEIGHT it's deadly without an umbrella.</summary>
    public int? Drop { get; set; }

    /// <summary>A crumbling path: how many Driftlings it holds before it falls away (default 3).</summary>
    public int? Crossings { get; set; }

    /// <summary>A gate: the node of the switch that holds it open.</summary>
    public int? Pad { get; set; }

    /// <summary>Doors, lifts and runes: the light point powering it.</summary>
    public int? Power { get; set; }

    /// <summary>A tide crossing's cycle.</summary>
    public TideCycle? Tide { get; set; }

    /// <summary>The edge's length (Q): its last cumulative length.</summary>
    public int Length => Cum[^1];
}

/// <summary>
/// Light (Crystal Caverns): beams run along lanes between light points, from the sources (see
/// pathsim's <c>LightGraph</c>).
/// </summary>
public sealed class LightGraph
{
    /// <summary>Where each light point stands (Q).</summary>
    public QVec[] Points { get; set; } = [];

    /// <summary>The path node each point stands on, or -1 for a beacon.</summary>
    public int[] Node { get; set; } = [];

    /// <summary>Lanes between two points.</summary>
    public (int A, int B)[] Lanes { get; set; } = [];

    /// <summary>The points that shine on their own.</summary>
    public int[] Sources { get; set; } = [];

    /// <summary>Per beam (2·lane, +1 the other way): the beam light carries on along at the far point, or -1.</summary>
    public int[] Through { get; set; } = [];
}

/// <summary>Something to pick up on the way (the first Driftling past collects it).</summary>
public readonly record struct Collectible(int Edge, int S);

/// <summary>
/// Skill counts by skill, remembering which skills the level names and in what order (so a
/// level writes back out exactly as it came in).
/// </summary>
public sealed class SkillBag
{
    private readonly int[] _n = new int[Names.Skills.Length];
    private readonly List<Skill> _order = [];

    /// <summary>How many of a skill (0 if the level doesn't give it).</summary>
    public int this[Skill s]
    {
        get => _n[(int)s];
        set
        {
            if (!_order.Contains(s)) _order.Add(s);
            _n[(int)s] = value;
        }
    }

    /// <summary>Does the bag name this skill at all?</summary>
    public bool Has(Skill s) => _order.Contains(s);

    /// <summary>The skills named, in order.</summary>
    public IReadOnlyList<Skill> Order => _order;

    /// <summary>A copy.</summary>
    public SkillBag Clone()
    {
        var b = new SkillBag();
        foreach (var s in _order) b[s] = _n[(int)s];
        return b;
    }

    /// <summary>The sum of every count (skills left unused, for the score).</summary>
    public long Total()
    {
        long t = 0;
        foreach (var s in _order) t += _n[(int)s];
        return t;
    }

    /// <summary>As JSON (an object of counts; skill names that are array indices can't occur).</summary>
    public JsObject ToJson()
    {
        var o = new JsObject();
        foreach (var s in _order) o.Set(Names.Of(s), _n[(int)s]);
        return o;
    }
}

/// <summary>
/// A compiled level: the graph the sim walks, and its rules (pathsim's <c>PathLevel</c>).
/// </summary>
public sealed class PathLevel
{
    /// <summary>The level's id.</summary>
    public string Id { get; set; } = "";

    /// <summary>The level's name.</summary>
    public string Name { get; set; } = "";

    /// <summary>The hint shown on its intro card.</summary>
    public string? Hint { get; set; }

    /// <summary>The nodes.</summary>
    public PathNode[] Nodes { get; set; } = [];

    /// <summary>The edges.</summary>
    public PathEdge[] Edges { get; set; } = [];

    /// <summary>Which way a junction sends people by default: node → (arrival edge → departure edge).</summary>
    public SortedDictionary<int, SortedDictionary<int, int>> Defaults { get; set; } = [];

    /// <summary>The entrance node.</summary>
    public int EntranceNode { get; set; }

    /// <summary>The edge the Driftlings set off along from the entrance.</summary>
    public int EntranceEdge { get; set; }

    /// <summary>Things to pick up (null: the level has no list at all).</summary>
    public Collectible[]? Collectibles { get; set; }

    /// <summary>How many Driftlings come out.</summary>
    public int Driftlings { get; set; }

    /// <summary>How many must come home.</summary>
    public int SaveQuota { get; set; }

    /// <summary>Saves for the perfect bonus (default: all).</summary>
    public int? Perfect { get; set; }

    /// <summary>Ticks between releases at the default release rate.</summary>
    public int ReleaseInterval { get; set; }

    /// <summary>The skills to give out.</summary>
    public SkillBag Skills { get; set; } = new();

    /// <summary>The level stops after this many ticks.</summary>
    public int TimeLimit { get; set; }

    /// <summary>Par (ticks).</summary>
    public int ParTime { get; set; }

    /// <summary>Score thresholds for 2 and 3 stars (as written: they may be fractional).</summary>
    public double[] Stars { get; set; } = [0, 0];

    /// <summary>Light beams, prisms and what they power (Crystal Caverns).</summary>
    public LightGraph? Light { get; set; }

    /// <summary>The level as JSON, field for field and in the order the TypeScript builds it.</summary>
    public JsObject ToJson() => LevelJson.Write(this);

    /// <summary>A compiled level from its JSON (as the server stores it, or the TypeScript writes it).</summary>
    public static PathLevel FromJson(JsValue json) => LevelJson.Read(json);
}

/// <summary>What a single input does (pathsim's <c>Input</c> kinds).</summary>
public enum InputKind : byte
{
    /// <summary>Give a Driftling a skill.</summary>
    Assign,
    /// <summary>Point a guide along one of its junction's edges.</summary>
    Point,
    /// <summary>Let a guide go.</summary>
    Release,
    /// <summary>Plant a signpost at a junction (or point the guide there).</summary>
    Post,
    /// <summary>Pull up a waiting signpost, or let go of the guide standing there.</summary>
    Unpost,
    /// <summary>Set the release rate (1 … 99).</summary>
    Rate,
    /// <summary>Light every fuse.</summary>
    Nuke,
}

/// <summary>A player's input at a tick. Only the fields its kind uses mean anything.</summary>
public readonly record struct Input(int Tick, InputKind Kind, int Driftling = 0, Skill Skill = Skill.Guide, int Node = 0, int Edge = 0, int Rate = 0)
{
    /// <summary>Give driftling <paramref name="d"/> a skill.</summary>
    public static Input Assign(int tick, int d, Skill skill) => new(tick, InputKind.Assign, Driftling: d, Skill: skill);

    /// <summary>Point a guide along an edge.</summary>
    public static Input Point(int tick, int d, int edge) => new(tick, InputKind.Point, Driftling: d, Edge: edge);

    /// <summary>Let a guide go.</summary>
    public static Input Release(int tick, int d) => new(tick, InputKind.Release, Driftling: d);

    /// <summary>Plant a signpost at a node pointing along an edge.</summary>
    public static Input Post(int tick, int node, int edge) => new(tick, InputKind.Post, Node: node, Edge: edge);

    /// <summary>Pull up a signpost (or let the guide there go).</summary>
    public static Input Unpost(int tick, int node) => new(tick, InputKind.Unpost, Node: node);

    /// <summary>Set the release rate.</summary>
    public static Input SetRate(int tick, int rate) => new(tick, InputKind.Rate, Rate: rate);

    /// <summary>Light every fuse.</summary>
    public static Input Nuke(int tick) => new(tick, InputKind.Nuke);

    /// <summary>As JSON, the way the TypeScript writes it.</summary>
    public JsObject ToJson()
    {
        var o = new JsObject().Set("tick", Tick);
        switch (Kind)
        {
            case InputKind.Assign: o.Set("kind", "assign").Set("driftling", Driftling).Set("skill", Names.Of(Skill)); break;
            case InputKind.Point: o.Set("kind", "point").Set("driftling", Driftling).Set("edge", Edge); break;
            case InputKind.Release: o.Set("kind", "release").Set("driftling", Driftling); break;
            case InputKind.Post: o.Set("kind", "post").Set("node", Node).Set("edge", Edge); break;
            case InputKind.Unpost: o.Set("kind", "unpost").Set("node", Node); break;
            case InputKind.Rate: o.Set("kind", "rate").Set("rate", Rate); break;
            case InputKind.Nuke: o.Set("kind", "nuke"); break;
        }
        return o;
    }
}
