using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// Every Driftling's state, one array per field (pathsim's <c>Driftlings</c>), with the same
/// element types as the TypeScript's typed arrays. A renderer reads these between ticks.
/// </summary>
public sealed class Driftlings
{
    /// <summary>How many there are (the level's count; only the first <c>Stats.Spawned</c> are out).</summary>
    public readonly int N;

    /// <summary>The edge each is on.</summary>
    public short[] Edge;

    /// <summary>Distance along the edge from its A end (Q).</summary>
    public int[] S;

    /// <summary>+1 walking A → B, -1 walking B → A.</summary>
    public sbyte[] Dir;

    /// <summary>What each is doing (an <see cref="LState"/>).</summary>
    public byte[] State;

    /// <summary>A countdown whose meaning depends on the state (arriving, exiting, working, warping; a waiting ticket).</summary>
    public int[] Timer;

    /// <summary>Walking speed (Q per tick).</summary>
    public byte[] Speed;

    /// <summary>Fall speed (Q per tick) while dropping.</summary>
    public short[] Vel;

    /// <summary>Gear carried: the FLAG_* bits.</summary>
    public byte[] Flags;

    /// <summary>The kit carried (a <see cref="Sim.Kit"/>).</summary>
    public byte[] Kit;

    /// <summary>Ticks left on a bomb's fuse (-1: none).</summary>
    public short[] Fuse;

    /// <summary>How it was lost (a <see cref="Sim.Cause"/>).</summary>
    public byte[] Cause;

    /// <summary>Highest route tier walked (0 easy, 1 hard, 2 secret).</summary>
    public byte[] Route;

    /// <summary>Guides: the node they stand at (-1: mid-path).</summary>
    public short[] GNode;

    /// <summary>Guides: the edge they point along.</summary>
    public short[] GEdge;

    /// <summary>Wants to stand as a guide at the next node it reaches.</summary>
    public byte[] PendingGuide;

    /// <summary>Link work: steps done.</summary>
    public short[] Work;

    /// <summary>Link work: steps in all.</summary>
    public short[] WorkN;

    /// <summary>On a tide crossing: the shore node it stepped onto the sand from (-1: not on one).</summary>
    public short[] Shore;

    /// <summary>Room for <paramref name="n"/> Driftlings.</summary>
    public Driftlings(int n)
    {
        N = n;
        Edge = new short[n];
        S = new int[n];
        Dir = new sbyte[n];
        Array.Fill(Dir, (sbyte)1);
        State = new byte[n];
        Timer = new int[n];
        Speed = new byte[n];
        Vel = new short[n];
        Flags = new byte[n];
        Kit = new byte[n];
        Fuse = new short[n];
        Array.Fill(Fuse, (short)-1);
        Cause = new byte[n];
        Route = new byte[n];
        GNode = new short[n];
        Array.Fill(GNode, (short)-1);
        GEdge = new short[n];
        Array.Fill(GEdge, (short)-1);
        PendingGuide = new byte[n];
        Work = new short[n];
        WorkN = new short[n];
        Shore = new short[n];
        Array.Fill(Shore, (short)-1);
    }

    /// <summary>A deep copy.</summary>
    public Driftlings Clone()
    {
        var c = new Driftlings(N);
        Edge.CopyTo(c.Edge, 0);
        S.CopyTo(c.S, 0);
        Dir.CopyTo(c.Dir, 0);
        State.CopyTo(c.State, 0);
        Timer.CopyTo(c.Timer, 0);
        Speed.CopyTo(c.Speed, 0);
        Vel.CopyTo(c.Vel, 0);
        Flags.CopyTo(c.Flags, 0);
        Kit.CopyTo(c.Kit, 0);
        Fuse.CopyTo(c.Fuse, 0);
        Cause.CopyTo(c.Cause, 0);
        Route.CopyTo(c.Route, 0);
        GNode.CopyTo(c.GNode, 0);
        GEdge.CopyTo(c.GEdge, 0);
        PendingGuide.CopyTo(c.PendingGuide, 0);
        Work.CopyTo(c.Work, 0);
        WorkN.CopyTo(c.WorkN, 0);
        Shore.CopyTo(c.Shore, 0);
        return c;
    }
}

/// <summary>How a run is going (pathsim's <c>Stats</c>).</summary>
public sealed class Stats
{
    /// <summary>Driftlings out of the portal so far.</summary>
    public int Spawned;

    /// <summary>Home.</summary>
    public int Saved;

    /// <summary>Lost.</summary>
    public int Dead;

    /// <summary>Skills given.</summary>
    public int SkillsUsed;

    /// <summary>The tick each came home.</summary>
    public List<int> ExitTicks = [];

    /// <summary>Links opened.</summary>
    public int LinksOpened;

    /// <summary>Bombs that blasted a way open.</summary>
    public int Heroes;

    /// <summary>Collectibles picked up.</summary>
    public int Collected;

    /// <summary>Saved Driftlings by the hardest route they took: [easy, hard, secret].</summary>
    public int[] Routes = new int[3];

    /// <summary>A deep copy.</summary>
    public Stats Clone() => new()
    {
        Spawned = Spawned, Saved = Saved, Dead = Dead, SkillsUsed = SkillsUsed, ExitTicks = [.. ExitTicks], LinksOpened = LinksOpened,
        Heroes = Heroes, Collected = Collected, Routes = (int[])Routes.Clone(),
    };

    /// <summary>As JSON, the way the TypeScript writes it.</summary>
    public JsObject ToJson() => new JsObject().Set("spawned", Spawned).Set("saved", Saved).Set("dead", Dead).Set("skillsUsed", SkillsUsed)
        .Set("exitTicks", JsArray.OfInts(ExitTicks)).Set("linksOpened", LinksOpened).Set("heroes", Heroes).Set("collected", Collected).Set("routes", JsArray.OfInts(Routes));
}

/// <summary>Everything needed to put a sim back to a tick (rewinds, restarts).</summary>
public sealed class Snapshot
{
    /// <summary>The tick.</summary>
    public int Tick;
    /// <summary>The Driftlings.</summary>
    public required Driftlings Lem;
    /// <summary>Open edges.</summary>
    public required byte[] Open;
    /// <summary>Crumbling paths' crossings used.</summary>
    public required byte[] Used;
    /// <summary>Collectibles taken.</summary>
    public required byte[] Taken;
    /// <summary>Signposts.</summary>
    public required short[] Posts;
    /// <summary>Skills left.</summary>
    public required SkillBag Skills;
    /// <summary>Stats.</summary>
    public required Stats Stats;
    /// <summary>Release rate.</summary>
    public int Rate;
    /// <summary>When the next one comes out.</summary>
    public int NextSpawn;
    /// <summary>Nuked.</summary>
    public bool Nuked;
    /// <summary>Over.</summary>
    public bool Finished;
    /// <summary>Prisms set down.</summary>
    public required byte[] Prisms;
    /// <summary>Lit points.</summary>
    public required byte[] LitPoint;
    /// <summary>Lit beams.</summary>
    public required byte[] LitBeam;
}

/// <summary>Why a skill can't be given (pathsim's <c>AssignBlock</c>).</summary>
public enum AssignBlock
{
    /// <summary>Home or lost (or not out yet).</summary>
    Gone,
    /// <summary>None of that skill left.</summary>
    NoneLeft,
    /// <summary>It already has it.</summary>
    Already,
    /// <summary>It's busy (not walking).</summary>
    Busy,
    /// <summary>A guide already stands where this one would stand.</summary>
    Guided,
}

/// <summary>An edge at a node, with the direction you'd walk it leaving the node.</summary>
public readonly record struct EdgeAt(int Edge, int Dir);

/// <summary>
/// The path sim. Driftlings walk the level's path graph: along an edge, then at each node they
/// take the way a guide points, or open a link they carry the kit for, or climb/float if they
/// can, or else follow the junction's default. Integer-only and deterministic: the same level,
/// seed and inputs always give the same run (pathsim's sim.ts, ported line by line).
/// </summary>
public sealed class PathSim
{
    /// <summary>Ticks per second.</summary>
    public const int TPS = 60;
    /// <summary>Walking speed (Q/tick), give or take one.</summary>
    public const int WALK_SPEED = 20;
    /// <summary>A fall from higher than this (Q) is fatal without an umbrella.</summary>
    public const int SPLAT_HEIGHT = 5 * 1024;
    private const int GRAVITY = 2;
    private const int FALL_MAX = 110;
    private const int FLOAT_SPEED = 7;
    private const int LIFT_SPEED = 8;
    private const int BOUNCE_SPEED = 30;
    private const int CART_SPEED = 62;
    private const int GLIDE_SPEED = 13;
    private const int CLIMB_SPEED = 9;
    /// <summary>Riding an updraft under a kite (Q/tick).</summary>
    public const int SOAR_SPEED = 10;
    /// <summary>A warp between teleport runes takes exactly this long.</summary>
    public const int WARP_TICKS = 48;
    /// <summary>Paddling a raft across water (Q/tick).</summary>
    public const int PADDLE_SPEED = 13;
    /// <summary>Washed back along a crossing by the rising tide (Q/tick).</summary>
    public const int WASH_SPEED = 16;
    /// <summary>The waiting crowd steps onto drained sand in single file, this far apart (Q).</summary>
    public const int QUEUE_GAP = 400;
    private const int ARRIVE_TICKS = 50;
    private const int EXIT_TICKS = 30;
    /// <summary>A bomb's fuse (ticks).</summary>
    public const int BOMB_FUSE = 5 * TPS;
    /// <summary>A bomb opens blast links whose wall is within this reach (Q).</summary>
    public const int BOMB_R = 2200;
    /// <summary>A guide assigned this close to the node ahead walks on and stands there (Q).</summary>
    private const int GUIDE_SNAP = 1700;
    private const int FIRST_SPAWN = 45;
    /// <summary>A crumbling path holds this many crossings unless the level says otherwise.</summary>
    public const int CRUMBLE_CROSSINGS = 3;
    /// <summary><c>Used</c> of a crumbling path that has fallen away.</summary>
    public const byte FALLEN = 255;

    /// <summary>Carrying an umbrella.</summary>
    public const int FLAG_FLOATER = 1;
    /// <summary>Carrying a climbing rope.</summary>
    public const int FLAG_CLIMBER = 2;
    /// <summary>Carrying a wisp.</summary>
    public const int FLAG_WISP = 4;
    /// <summary>Carrying a lantern.</summary>
    public const int FLAG_LANTERN = 8;
    /// <summary>Carrying a kite.</summary>
    public const int FLAG_KITE = 16;
    /// <summary>Carrying a raft (Coral Cove).</summary>
    public const int FLAG_RAFT = 64;

    private static (int Span, int Ticks) WorkOf(EdgeKind k) => k switch
    {
        EdgeKind.Bridge => (512, 16),
        EdgeKind.Tunnel => (384, 20),
        _ => (384, 18),
    };

    /// <summary>The level being played.</summary>
    public readonly PathLevel Level;
    /// <summary>The run's seed (walking speeds come from it).</summary>
    public readonly long Seed;
    /// <summary>Ticks played.</summary>
    public int Tick;
    /// <summary>The Driftlings.</summary>
    public Driftlings Lem;
    /// <summary>Which edges are open (links start closed; gates follow their switches).</summary>
    public byte[] Open;
    /// <summary>Crumbling paths: crossings used so far (FALLEN once fallen away).</summary>
    public byte[] Used;
    /// <summary>Collectibles already picked up.</summary>
    public byte[] Taken;
    /// <summary>Signposts planted at junctions, waiting for a guide: the edge each points along (-1: none).</summary>
    public short[] Posts;
    /// <summary>Skills left to give.</summary>
    public SkillBag Skills;
    /// <summary>How the run is going.</summary>
    public Stats Stats;
    /// <summary>Prisms set down, per node.</summary>
    public byte[] Prisms;
    /// <summary>Light points lit now.</summary>
    public byte[] LitPoint;
    /// <summary>Beams lit now: 2·lane for A → B, 2·lane + 1 the other way.</summary>
    public byte[] LitBeam;
    /// <summary>Release rate 1…99 (50 = the level's interval).</summary>
    public int Rate = 50;
    /// <summary>Every fuse has been lit.</summary>
    public bool Nuked;
    /// <summary>The level is over.</summary>
    public bool Finished;

    private int _nextSpawn = FIRST_SPAWN;
    private List<Input> _inputs = [];
    private List<SimEvent> _events = [];
    private readonly short[] _pointAt;
    private readonly List<int>[] _lanesAtPoint;
    private readonly EdgeAt[][] _edgesAt;

    /// <summary>A fresh run of <paramref name="level"/>.</summary>
    public PathSim(PathLevel level, long seed = 1)
    {
        Level = level;
        Seed = seed;
        Lem = new Driftlings(level.Driftlings);
        Open = level.Edges.Select(e => StartsClosed(e.Kind) ? (byte)0 : e.Kind == EdgeKind.Tide && e.Tide is TideCycle t && !TideDry(t, 0) ? (byte)0 : (byte)1).ToArray();
        Used = new byte[level.Edges.Length];
        Taken = new byte[level.Collectibles?.Length ?? 0];
        Posts = new short[level.Nodes.Length];
        Array.Fill(Posts, (short)-1);
        Skills = level.Skills.Clone();
        Stats = new Stats();
        var light = level.Light;
        Prisms = new byte[level.Nodes.Length];
        LitPoint = new byte[light?.Points.Length ?? 0];
        LitBeam = new byte[(light?.Lanes.Length ?? 0) * 2];
        _pointAt = new short[level.Nodes.Length];
        Array.Fill(_pointAt, (short)-1);
        if (light is not null)
        {
            for (int p = 0; p < light.Node.Length; p++)
            {
                int n = light.Node[p];
                if (n >= 0 && n < level.Nodes.Length) _pointAt[n] = (short)p;
            }
        }
        _lanesAtPoint = light is not null ? Light.LanesAt(light.Points.Length, light.Lanes) : [];
        var at = new List<EdgeAt>[level.Nodes.Length];
        for (int n = 0; n < at.Length; n++) at[n] = [];
        for (int k = 0; k < level.Edges.Length; k++)
        {
            var e = level.Edges[k];
            if (e.A >= 0 && e.A < at.Length) at[e.A].Add(new EdgeAt(k, 1));
            if (e.B != e.A && e.B >= 0 && e.B < at.Length) at[e.B].Add(new EdgeAt(k, -1));
        }
        _edgesAt = at.Select(l => l.ToArray()).ToArray();
        Relight(false);
    }

    private static bool StartsClosed(EdgeKind k) => k is EdgeKind.Bridge or EdgeKind.Tunnel or EdgeKind.Dig or EdgeKind.Blast or EdgeKind.Spirit or EdgeKind.Gate or EdgeKind.Door;

    private static Kit LinkKit(EdgeKind k) => k switch
    {
        EdgeKind.Bridge => Kit.Builder,
        EdgeKind.Tunnel => Kit.Basher,
        EdgeKind.Dig => Kit.Digger,
        _ => Kit.None,
    };

    /// <summary>Queue an input (applied at the start of the step for its tick).</summary>
    public void Push(Input inp) => _inputs.Add(inp);

    // ─── Queries ───────────────────────────────────────────────────────────────

    /// <summary>Why skill <paramref name="skill"/> can't be given to driftling i right now (null: it can).</summary>
    public AssignBlock? WhyNot(int i, Skill skill)
    {
        var L = Lem;
        if (i < 0 || i >= Stats.Spawned) return AssignBlock.Gone;
        var s = (LState)L.State[i];
        if (s == LState.Dead || s == LState.Saved || s == LState.Exiting) return AssignBlock.Gone;
        var r = StateBlock(i, skill, s);
        return r ?? (Left(skill) <= 0 ? AssignBlock.NoneLeft : null);
    }

    /// <summary>How many of a skill are left to give (guides waiting at planted posts are spoken for).</summary>
    public int Left(Skill skill)
    {
        int n = Skills[skill];
        return skill == Skill.Guide ? n - PostsWaiting() : n;
    }

    /// <summary>Signposts planted and waiting for a guide.</summary>
    public int PostsWaiting()
    {
        int k = 0;
        foreach (var p in Posts) if (p >= 0) k++;
        return k;
    }

    /// <summary>The guide standing at node n (or -1).</summary>
    public int GuideAt(int n)
    {
        for (int j = 0; j < Stats.Spawned; j++) if (Lem.State[j] == (byte)LState.Guide && Lem.GNode[j] == n) return j;
        return -1;
    }

    /// <summary>Can driftling i be given this skill now?</summary>
    public bool CanAssign(int i, Skill skill) => WhyNot(i, skill) is null;

    private AssignBlock? StateBlock(int i, Skill skill, LState s)
    {
        var L = Lem;
        bool walking = s == LState.Walk || s == LState.Wait;
        switch (skill)
        {
            case Skill.Guide:
                {
                    if (s == LState.Guide || L.PendingGuide[i] != 0) return AssignBlock.Already;
                    if (!walking) return AssignBlock.Busy;
                    int n = GuideSpot(i);
                    return n >= 0 && GuideAt(n) >= 0 ? AssignBlock.Guided : null;
                }
            case Skill.Builder: case Skill.Basher: case Skill.Digger: return L.Kit[i] != 0 ? AssignBlock.Already : walking ? null : AssignBlock.Busy;
            case Skill.Floater: return (L.Flags[i] & FLAG_FLOATER) != 0 ? AssignBlock.Already : null;
            case Skill.Climber: return (L.Flags[i] & FLAG_CLIMBER) != 0 ? AssignBlock.Already : null;
            case Skill.Wisp: return (L.Flags[i] & FLAG_WISP) != 0 ? AssignBlock.Already : null;
            case Skill.Lantern: return (L.Flags[i] & FLAG_LANTERN) != 0 ? AssignBlock.Already : null;
            case Skill.Kite: return (L.Flags[i] & FLAG_KITE) != 0 ? AssignBlock.Already : null;
            case Skill.Bomber: return L.Fuse[i] >= 0 ? AssignBlock.Already : null;
            case Skill.Prism: return L.Kit[i] != 0 ? AssignBlock.Already : walking ? null : AssignBlock.Busy;
            case Skill.Raft: return (L.Flags[i] & FLAG_RAFT) != 0 ? AssignBlock.Already : null;
        }
        return null;
    }

    /// <summary>Where driftling i would stand if made a guide now: the shore it waits at, the junction just ahead, or -1 for right here.</summary>
    private int GuideSpot(int i)
    {
        var L = Lem;
        if (L.State[i] == (byte)LState.Wait) return ShoreOf(i);
        var E = Level.Edges[L.Edge[i]];
        int ahead = L.Dir[i] > 0 ? E.Length - L.S[i] : L.S[i];
        return ahead <= GUIDE_SNAP ? (L.Dir[i] > 0 ? E.B : E.A) : -1;
    }

    /// <summary>World position of driftling i (Q).</summary>
    public QVec PosOf(int i) => EdgePoint(Level.Edges[Lem.Edge[i]], Lem.S[i]);

    /// <summary>The node driftling i stands at as a guide (or -1).</summary>
    public int GuideNode(int i) => Lem.State[i] == (byte)LState.Guide ? Lem.GNode[i] : -1;

    /// <summary>Every edge touching node n, with the direction you'd walk it leaving n.</summary>
    public IReadOnlyList<EdgeAt> EdgesAt(int n) => n >= 0 && n < _edgesAt.Length ? _edgesAt[n] : [];

    private bool EdgeAtNode(int n, int edge)
    {
        foreach (var x in EdgesAt(n)) if (x.Edge == edge) return true;
        return false;
    }

    /// <summary>Driftlings still on their way (guides standing at their posts don't count).</summary>
    public int Active
    {
        get
        {
            int n = 0;
            for (int i = 0; i < Stats.Spawned; i++)
            {
                var s = (LState)Lem.State[i];
                if (s != LState.Dead && s != LState.Saved && s != LState.Guide) n++;
            }
            return n;
        }
    }

    // ─── Step ──────────────────────────────────────────────────────────────────

    /// <summary>Run one tick; returns what happened.</summary>
    public List<SimEvent> Step()
    {
        _events = [];
        if (Finished) return _events;
        ApplyDue();
        if (Tick == 0 && Array.IndexOf(LitPoint, (byte)1) >= 0) EmitLight();
        Spawn();
        Gates();
        Tides();
        var L = Lem;
        for (int i = 0; i < Stats.Spawned; i++)
        {
            var s = (LState)L.State[i];
            if (s == LState.Dead || s == LState.Saved) continue;
            Update(i);
        }
        Tick++;
        bool allOut = Stats.Spawned == Level.Driftlings || Nuked;
        if ((allOut && Active == 0) || Tick >= Level.TimeLimit) Finished = true;
        return _events;
    }

    /// <summary>
    /// Apply the inputs due by now without running the tick (the game calls it while the
    /// Driftlings wait at the portal); the step that follows finds them done.
    /// </summary>
    public List<SimEvent> Settle()
    {
        _events = [];
        if (!Finished) ApplyDue();
        return _events;
    }

    private void ApplyDue()
    {
        if (_inputs.Count == 0) return;
        var now = _inputs.Where(x => x.Tick <= Tick).ToList();
        _inputs = _inputs.Where(x => x.Tick > Tick).ToList();
        foreach (var inp in now) Apply(inp);
    }

    /// <summary>Everything needed to put the sim back here.</summary>
    public Snapshot Snapshot() => new()
    {
        Tick = Tick, Lem = Lem.Clone(), Open = (byte[])Open.Clone(), Used = (byte[])Used.Clone(), Taken = (byte[])Taken.Clone(), Posts = (short[])Posts.Clone(),
        Skills = Skills.Clone(), Stats = Stats.Clone(), Rate = Rate, NextSpawn = _nextSpawn, Nuked = Nuked, Finished = Finished,
        Prisms = (byte[])Prisms.Clone(), LitPoint = (byte[])LitPoint.Clone(), LitBeam = (byte[])LitBeam.Clone(),
    };

    /// <summary>Put the sim back to a snapshot (queued inputs are dropped).</summary>
    public void Restore(Snapshot s)
    {
        Tick = s.Tick;
        Lem = s.Lem.Clone();
        Open = (byte[])s.Open.Clone();
        Used = (byte[])s.Used.Clone();
        Taken = (byte[])s.Taken.Clone();
        Posts = (short[])s.Posts.Clone();
        Skills = s.Skills.Clone();
        Stats = s.Stats.Clone();
        Rate = s.Rate;
        _nextSpawn = s.NextSpawn;
        Nuked = s.Nuked;
        Finished = s.Finished;
        Prisms = (byte[])s.Prisms.Clone();
        LitPoint = (byte[])s.LitPoint.Clone();
        LitBeam = (byte[])s.LitBeam.Clone();
        _inputs = [];
    }

    /// <summary>FNV-1a over everything that matters (the run's checksum).</summary>
    public uint Hash()
    {
        int h = unchecked((int)0x811c9dc5);
        void Mix(int v)
        {
            h = JsMath.Imul(h ^ (v & 0xffff), 0x01000193);
            h = JsMath.Imul(h ^ (JsMath.Shr(v, 16) & 0xffff), 0x01000193);
        }
        var L = Lem;
        for (int i = 0; i < Stats.Spawned; i++)
        {
            Mix(L.Edge[i]); Mix(L.S[i]); Mix(L.Dir[i] + 2); Mix(L.State[i]); Mix(L.Timer[i]);
            Mix(L.Kit[i] | (L.Flags[i] << 4)); Mix(L.Fuse[i]); Mix(L.GNode[i]); Mix(L.GEdge[i]);
            if (L.Shore[i] >= 0) Mix(0x100000 + L.Shore[i]);
        }
        for (int k = 0; k < Open.Length; k++) Mix(Open[k] | (Used[k] << 1));
        for (int k = 0; k < Posts.Length; k++) if (Posts[k] >= 0) Mix(k * 4096 + Posts[k]);
        for (int k = 0; k < Prisms.Length; k++) if (Prisms[k] != 0) Mix(0x40000 + k);
        for (int k = 0; k < LitBeam.Length; k++) if (LitBeam[k] != 0) Mix(0x80000 + k);
        Mix(Tick); Mix(Stats.Saved); Mix(Stats.Dead);
        return unchecked((uint)h);
    }

    // ─── Internals ─────────────────────────────────────────────────────────────

    private void Emit(SimEvent e) => _events.Add(e);

    private static bool Valid(Driftlings L, int i) => i >= 0 && i < L.N;

    private void Apply(Input inp)
    {
        var L = Lem;
        switch (inp.Kind)
        {
            case InputKind.Nuke:
                {
                    if (Nuked) return;
                    Nuked = true;
                    for (int i = 0; i < Stats.Spawned; i++)
                    {
                        var s = (LState)L.State[i];
                        if (s != LState.Dead && s != LState.Saved && s != LState.Exiting && L.Fuse[i] < 0) L.Fuse[i] = (short)(60 + ((i * 7) % 30));
                    }
                    return;
                }
            case InputKind.Rate:
                Rate = Math.Max(1, Math.Min(99, inp.Rate));
                return;
            case InputKind.Point:
                {
                    int i = inp.Driftling;
                    if (!Valid(L, i) || L.State[i] != (byte)LState.Guide || L.GNode[i] < 0) return;
                    if (EdgeAtNode(L.GNode[i], inp.Edge))
                    {
                        L.GEdge[i] = (short)inp.Edge;
                        Emit(new GuideEvent(i, L.GNode[i], inp.Edge));
                    }
                    return;
                }
            case InputKind.Post:
                {
                    int n = inp.Node;
                    if (n < 0 || n >= Posts.Length || !EdgeAtNode(n, inp.Edge)) return;
                    int g = GuideAt(n);
                    if (g >= 0)
                    {
                        L.GEdge[g] = (short)inp.Edge;
                        Emit(new GuideEvent(g, n, inp.Edge));
                        return;
                    }
                    if (Posts[n] < 0 && Left(Skill.Guide) <= 0) return;
                    Posts[n] = (short)inp.Edge;
                    Emit(new PostEvent(n, inp.Edge));
                    return;
                }
            case InputKind.Unpost:
                {
                    int n = inp.Node;
                    if (n < 0 || n >= Posts.Length) return;
                    if (Posts[n] >= 0)
                    {
                        Posts[n] = -1;
                        Emit(new UnpostEvent(n));
                        return;
                    }
                    int g = GuideAt(n);
                    if (g >= 0) Apply(Input.Release(inp.Tick, g));
                    return;
                }
            case InputKind.Release:
                {
                    int i = inp.Driftling;
                    if (!Valid(L, i) || L.State[i] != (byte)LState.Guide) return;
                    Emit(new ReleaseEvent(i));
                    int n = L.GNode[i];
                    L.GNode[i] = -1;
                    L.State[i] = (byte)LState.Walk;
                    if (n >= 0) AtNode(i, n, L.GEdge[i] >= 0 ? L.GEdge[i] : L.Edge[i], true);
                    return;
                }
            case InputKind.Assign:
                {
                    int i = inp.Driftling;
                    var skill = inp.Skill;
                    if (!CanAssign(i, skill)) return;
                    Skills[skill] = Skills[skill] - 1;
                    Stats.SkillsUsed++;
                    Emit(new AssignEvent(i, skill));
                    switch (skill)
                    {
                        case Skill.Guide:
                            if (L.State[i] == (byte)LState.Wait)
                            {
                                StandGuide(i, ShoreOf(i), L.Edge[i]);
                                return;
                            }
                            if (GuideSpot(i) >= 0) L.PendingGuide[i] = 1;
                            else
                            {
                                L.State[i] = (byte)LState.Guide;
                                L.GNode[i] = -1;
                                L.GEdge[i] = L.Edge[i];
                                Emit(new GuideEvent(i, -1, L.Edge[i]));
                            }
                            return;
                        case Skill.Builder: L.Kit[i] = (byte)Kit.Builder; return;
                        case Skill.Basher: L.Kit[i] = (byte)Kit.Basher; return;
                        case Skill.Digger: L.Kit[i] = (byte)Kit.Digger; return;
                        case Skill.Prism: L.Kit[i] = (byte)Kit.Prism; return;
                        case Skill.Floater: L.Flags[i] = (byte)(L.Flags[i] | FLAG_FLOATER); return;
                        case Skill.Climber: L.Flags[i] = (byte)(L.Flags[i] | FLAG_CLIMBER); return;
                        case Skill.Wisp: L.Flags[i] = (byte)(L.Flags[i] | FLAG_WISP); return;
                        case Skill.Lantern: L.Flags[i] = (byte)(L.Flags[i] | FLAG_LANTERN); return;
                        case Skill.Kite: L.Flags[i] = (byte)(L.Flags[i] | FLAG_KITE); return;
                        case Skill.Bomber: L.Fuse[i] = BOMB_FUSE; return;
                        case Skill.Raft:
                            L.Flags[i] = (byte)(L.Flags[i] | FLAG_RAFT);
                            if (L.State[i] == (byte)LState.Wait && !Flooded(L.Edge[i])) L.State[i] = (byte)LState.Walk;
                            else if (L.State[i] == (byte)LState.Wait || L.State[i] == (byte)LState.Wash)
                            {
                                L.State[i] = (byte)LState.Paddle;
                                Emit(new PaddleEvent(i, L.Edge[i]));
                            }
                            return;
                    }
                    return;
                }
        }
    }

    private void Spawn()
    {
        var lv = Level;
        if (Nuked || Stats.Spawned >= lv.Driftlings || Tick < _nextSpawn) return;
        int i = Stats.Spawned++;
        var L = Lem;
        var e = lv.Edges[lv.EntranceEdge];
        L.Edge[i] = (short)lv.EntranceEdge;
        L.Dir[i] = (sbyte)(e.A == lv.EntranceNode ? 1 : -1);
        L.S[i] = L.Dir[i] > 0 ? 0 : e.Length;
        L.Shore[i] = (short)(e.Kind == EdgeKind.Tide ? lv.EntranceNode : -1);
        L.Speed[i] = (byte)(WALK_SPEED - 1 + (H32(unchecked((int)Seed), i, 8) % 3));
        L.State[i] = (byte)LState.Arrive;
        L.Timer[i] = ARRIVE_TICKS;
        Emit(new SpawnEvent(i));
        long interval = Math.Max(12, JsMath.TruncDiv((long)lv.ReleaseInterval * (100 - Rate) * 2, 100));
        _nextSpawn = (int)(Tick + interval);
    }

    /// <summary>Gates follow their switches: open while a guide stands on the switch.</summary>
    private void Gates()
    {
        var lv = Level;
        for (int k = 0; k < lv.Edges.Length; k++)
        {
            var E = lv.Edges[k];
            if (E.Kind != EdgeKind.Gate || E.Pad is not int pad) continue;
            byte held = (byte)(GuideAt(pad) >= 0 ? 1 : 0);
            if (held == Open[k]) continue;
            Open[k] = held;
            Emit(new GateEvent(k, held == 1));
        }
    }

    /// <summary>Tide crossings follow their cycles: open while the sandbar is dry.</summary>
    private void Tides()
    {
        var lv = Level;
        for (int k = 0; k < lv.Edges.Length; k++)
        {
            var E = lv.Edges[k];
            if (E.Kind != EdgeKind.Tide || E.Tide is not TideCycle t) continue;
            byte dry = (byte)(TideDry(t, Tick) ? 1 : 0);
            if (dry == Open[k]) continue;
            Open[k] = dry;
            Emit(new TideEvent(k, dry == 0));
        }
    }

    /// <summary>Is edge e a tide crossing under water right now?</summary>
    public bool Flooded(int e) => Level.Edges[e].Kind == EdgeKind.Tide && Open[e] == 0;

    /// <summary>The shore a Driftling on a tide crossing stepped onto the sand from.</summary>
    private int ShoreOf(int i)
    {
        var L = Lem;
        var E = Level.Edges[L.Edge[i]];
        int n = L.Shore[i];
        return n == E.A || n == E.B ? n : L.Dir[i] > 0 ? E.A : E.B;
    }

    /// <summary>Where shore n of edge e is along it (Q).</summary>
    private int ShoreS(int e, int n)
    {
        var E = Level.Edges[e];
        return n == E.A ? 0 : E.Length;
    }

    /// <summary>Caught out on a crossing as the tide comes in: a raft paddles on; anyone else is washed back.</summary>
    private void Flood(int i)
    {
        var L = Lem;
        int e = L.Edge[i];
        if ((L.Flags[i] & FLAG_RAFT) != 0)
        {
            L.State[i] = (byte)LState.Paddle;
            Emit(new PaddleEvent(i, e));
            return;
        }
        int n = ShoreOf(i);
        if (L.S[i] == ShoreS(e, n))
        {
            StandAtShore(i, n);
            return;
        }
        L.State[i] = (byte)LState.Wash;
        Emit(new WashEvent(i, e));
    }

    /// <summary>Floating back to the shore it set off from.</summary>
    private void WashBack(int i)
    {
        var L = Lem;
        int e = L.Edge[i], n = ShoreOf(i), to = ShoreS(e, n), s = L.S[i];
        if (Math.Abs(to - s) > WASH_SPEED)
        {
            L.S[i] = s + (to > s ? WASH_SPEED : -WASH_SPEED);
            return;
        }
        L.S[i] = to;
        Emit(new AshoreEvent(i, e));
        StandAtShore(i, n);
    }

    /// <summary>On shore n of its tide crossing while the water's in: it waits there (or, at home, it's home).</summary>
    private void StandAtShore(int i, int n)
    {
        var L = Lem;
        int e = L.Edge[i];
        L.Dir[i] = (sbyte)(Level.Edges[e].A == n ? 1 : -1);
        if (Level.Nodes[n].Exit)
        {
            AtNode(i, n, e, false);
            return;
        }
        Wait(i, e);
    }

    /// <summary>Stand waiting at the shore (its ticket is the tick).</summary>
    private void Wait(int i, int e)
    {
        Lem.State[i] = (byte)LState.Wait;
        Lem.Timer[i] = Tick;
        Emit(new WaitEvent(i, e));
    }

    /// <summary>Waiting at the shore of a crossing: the queue steps onto drained sand in single file.</summary>
    private void WaitAtShore(int i)
    {
        var L = Lem;
        int e = L.Edge[i];
        bool flooded = Flooded(e);
        if ((L.Flags[i] & FLAG_RAFT) != 0)
        {
            if (!flooded)
            {
                L.State[i] = (byte)LState.Walk;
                return;
            }
            L.State[i] = (byte)LState.Paddle;
            Emit(new PaddleEvent(i, e));
            return;
        }
        int n = ShoreOf(i);
        if (TakePost(i, n)) return;
        int g = GuideAt(n);
        if (g >= 0 && g != i)
        {
            int to = L.GEdge[g];
            if (to >= 0 && to != e)
            {
                var w = Way(i, to, n);
                if (w is { } ww && (ww.Open || ww.Opener))
                {
                    Take(i, n, to, ww.Dir, ww.Open);
                    return;
                }
            }
        }
        if (!flooded && NextOff(i, n, e)) L.State[i] = (byte)LState.Walk;
    }

    /// <summary>Is anyone queueing at shore n of crossing e?</summary>
    private bool Queued(int n, int e)
    {
        var L = Lem;
        for (int j = 0; j < Stats.Spawned; j++) if (L.State[j] == (byte)LState.Wait && L.Edge[j] == e && ShoreOf(j) == n) return true;
        return false;
    }

    /// <summary>Is it waiting driftling i's turn to step onto the sand at shore n of crossing e?</summary>
    private bool NextOff(int i, int n, int e)
    {
        var L = Lem;
        var E = Level.Edges[e];
        if (E.Tide is TideCycle t && JsMath.CeilDiv(E.Length, L.Speed[i]) >= t.Dry - TideAt(t, Tick)) return false;
        int s0 = ShoreS(e, n), outDir = E.A == n ? 1 : -1;
        for (int j = 0; j < Stats.Spawned; j++)
        {
            if (j == i || L.Edge[j] != e) continue;
            var st = (LState)L.State[j];
            if (st == LState.Wait)
            {
                if (ShoreOf(j) == n && (L.Timer[j] < L.Timer[i] || (L.Timer[j] == L.Timer[i] && j < i))) return false;
            }
            else if (st == LState.Walk && L.Dir[j] == outDir && Math.Abs(L.S[j] - s0) < QUEUE_GAP) return false;
        }
        return true;
    }

    /// <summary>Is light point p lit (so what it powers works)?</summary>
    public bool Powered(int? p) => p is int q && q >= 0 && q < LitPoint.Length && LitPoint[q] == 1;

    /// <summary>The light point standing at node n, or -1.</summary>
    public int LightPointAt(int n) => n >= 0 && n < _pointAt.Length ? _pointAt[n] : -1;

    /// <summary>Work out the light again, then open or close the doors it powers.</summary>
    private void Relight(bool events)
    {
        var g = Level.Light;
        if (g is null) return;
        var (beams, points) = Light.Shine(g, _lanesAtPoint, p =>
        {
            int n = g.Node[p];
            return n >= 0 && Prisms[n] == 1;
        });
        bool changed = false;
        for (int k = 0; k < beams.Length && !changed; k++) if (beams[k] != LitBeam[k]) changed = true;
        for (int k = 0; k < points.Length && !changed; k++) if (points[k] != LitPoint[k]) changed = true;
        LitBeam = beams;
        LitPoint = points;
        if (changed && events) EmitLight();
        var lv = Level;
        for (int k = 0; k < lv.Edges.Length; k++)
        {
            var E = lv.Edges[k];
            if (E.Kind != EdgeKind.Door) continue;
            byte open = (byte)(Powered(E.Power) ? 1 : 0);
            if (open == Open[k]) continue;
            Open[k] = open;
            if (events) Emit(new DoorEvent(k, open == 1));
        }
    }

    private void EmitLight()
    {
        var beams = new List<int>();
        var points = new List<int>();
        for (int k = 0; k < LitBeam.Length; k++) if (LitBeam[k] != 0) beams.Add(k);
        for (int k = 0; k < LitPoint.Length; k++) if (LitPoint[k] != 0) points.Add(k);
        Emit(new LightEvent([.. beams], [.. points]));
    }

    private void Kill(int i, Cause cause)
    {
        Lem.State[i] = (byte)LState.Dead;
        Lem.Cause[i] = (byte)cause;
        Stats.Dead++;
        Emit(new DeathEvent(i, cause));
    }

    private void Update(int i)
    {
        var L = Lem;
        if (L.Fuse[i] >= 0 && L.State[i] != (byte)LState.Exiting)
        {
            if (L.Fuse[i] == 0)
            {
                Explode(i);
                return;
            }
            L.Fuse[i] = (short)(L.Fuse[i] - 1);
        }
        switch ((LState)L.State[i])
        {
            case LState.Arrive:
                if (--L.Timer[i] <= 0)
                {
                    L.State[i] = (byte)LState.Walk;
                    Emit(new LandEvent(i));
                }
                return;
            case LState.Walk:
                if (Flooded(L.Edge[i]))
                {
                    Flood(i);
                    return;
                }
                Move(i, L.Speed[i]);
                return;
            case LState.Wait: WaitAtShore(i); return;
            case LState.Wash: WashBack(i); return;
            case LState.Paddle:
                if (Level.Edges[L.Edge[i]].Kind == EdgeKind.Tide && !Flooded(L.Edge[i]))
                {
                    L.State[i] = (byte)LState.Walk;
                    Emit(new AshoreEvent(i, L.Edge[i]));
                    Move(i, L.Speed[i]);
                    return;
                }
                Move(i, PADDLE_SPEED);
                return;
            case LState.Guide:
                if (L.GNode[i] < 0 && Flooded(L.Edge[i]))
                {
                    Emit(new ReleaseEvent(i));
                    L.State[i] = (byte)LState.Walk;
                    Flood(i);
                }
                return;
            case LState.Fall:
                L.Vel[i] = (short)Math.Min(FALL_MAX, L.Vel[i] + GRAVITY);
                Move(i, L.Vel[i]);
                return;
            case LState.Float: Move(i, FLOAT_SPEED); return;
            case LState.Lift: Move(i, LIFT_SPEED); return;
            case LState.Climb: Move(i, CLIMB_SPEED); return;
            case LState.Bounce: Move(i, BOUNCE_SPEED); return;
            case LState.Ride: Move(i, CART_SPEED); return;
            case LState.Glide: Move(i, GLIDE_SPEED); return;
            case LState.Soar: Move(i, SOAR_SPEED); return;
            case LState.Warp: Warp(i); return;
            case LState.Build: case LState.Bash: case LState.Dig: DoWork(i); return;
            case LState.Exiting:
                if (--L.Timer[i] <= 0) L.State[i] = (byte)LState.Saved;
                return;
            default: return;
        }
    }

    /// <summary>Advance along the current edge; arriving at its end, decide what's next.</summary>
    private void Move(int i, int v)
    {
        var L = Lem;
        var e = Level.Edges[L.Edge[i]];
        int len = e.Length;
        int s0 = L.S[i];
        int s = s0 + L.Dir[i] * v;
        if (L.State[i] == (byte)LState.Walk && HitsGuide(i, s0, s))
        {
            L.Dir[i] = (sbyte)-L.Dir[i];
            Emit(new TurnEvent(i));
            return;
        }
        Collect(i, s0, s);
        if (s >= 0 && s <= len)
        {
            L.S[i] = s;
            return;
        }
        s = s < 0 ? 0 : len;
        L.S[i] = s;
        int node = s == 0 ? e.A : e.B;
        if (e.Kind == EdgeKind.Crumble) CrumbleBehind(i, L.Edge[i]);
        var st = (LState)L.State[i];
        if (st == LState.Fall && (e.Drop ?? 0) > SPLAT_HEIGHT && (L.Flags[i] & FLAG_FLOATER) == 0)
        {
            Kill(i, Cause.Splat);
            return;
        }
        if (st != LState.Walk)
        {
            L.State[i] = (byte)LState.Walk;
            L.Vel[i] = 0;
            Emit(st == LState.Paddle ? new AshoreEvent(i, L.Edge[i]) : new LandEvent(i));
        }
        AtNode(i, node, L.Edge[i], false);
    }

    /// <summary>Warping between runes: exactly WARP_TICKS ticks, however long the edge.</summary>
    private void Warp(int i)
    {
        var L = Lem;
        var E = Level.Edges[L.Edge[i]];
        int len = E.Length;
        if (--L.Timer[i] > 0)
        {
            int s0 = L.S[i];
            int s = (int)Math.Max(0, Math.Min(len, s0 + L.Dir[i] * JsMath.TruncDiv(len + WARP_TICKS - 1, WARP_TICKS)));
            Collect(i, s0, s);
            L.S[i] = s;
            return;
        }
        Move(i, len + 1);
    }

    /// <summary>Driftling i stepped off crumbling path e: if it's used up and nobody else is on it, it falls.</summary>
    private void CrumbleBehind(int i, int e)
    {
        if (Open[e] != 0 || Used[e] == FALLEN) return;
        var L = Lem;
        for (int j = 0; j < Stats.Spawned; j++)
        {
            if (j == i || L.Edge[j] != e) continue;
            var st = (LState)L.State[j];
            if (st != LState.Dead && st != LState.Saved && st != LState.Exiting) return;
        }
        Used[e] = FALLEN;
        Emit(new CrumbleEvent(e));
    }

    private bool HitsGuide(int i, int s0, int s1)
    {
        var L = Lem;
        int e = L.Edge[i];
        int lo = Math.Min(s0, s1), hi = Math.Max(s0, s1);
        for (int j = 0; j < Stats.Spawned; j++)
        {
            if (j == i || L.State[j] != (byte)LState.Guide || L.GNode[j] >= 0 || L.Edge[j] != e) continue;
            int g = L.S[j];
            if (g > lo && g <= hi) return true;
        }
        return false;
    }

    private void Collect(int i, int s0, int s1)
    {
        var cs = Level.Collectibles;
        if (cs is null) return;
        int e = Lem.Edge[i], lo = Math.Min(s0, s1), hi = Math.Max(s0, s1);
        for (int k = 0; k < cs.Length; k++)
        {
            var c = cs[k];
            if (Taken[k] != 0 || c.Edge != e || c.S < lo || c.S > hi) continue;
            Taken[k] = 1;
            Stats.Collected++;
            Emit(new CollectEvent(i, k));
        }
    }

    private readonly record struct WayInfo(int Dir, bool Open, bool Opener);

    /// <summary>Can driftling i walk edge e leaving node n (and which way)?</summary>
    private WayInfo? Way(int i, int e, int n)
    {
        var E = Level.Edges[e];
        var L = Lem;
        int dir = E.A == n ? 1 : -1;
        if (dir < 0 && E.OneWay) return null;
        var kitFor = LinkKit(E.Kind);
        bool open = Open[e] != 0;
        if (kitFor != Kit.None && !open) return new WayInfo(dir, false, L.Kit[i] == (byte)kitFor);
        if (E.Kind == EdgeKind.Blast && !open) return new WayInfo(dir, false, false);
        if (E.Kind == EdgeKind.Climb) return new WayInfo(dir, (L.Flags[i] & FLAG_CLIMBER) != 0, false);
        if (LiftNeedsWisp(E)) return new WayInfo(dir, (L.Flags[i] & FLAG_WISP) != 0, false);
        if (E.Kind == EdgeKind.Updraft) return new WayInfo(dir, (L.Flags[i] & FLAG_KITE) != 0, false);
        if (E.Kind == EdgeKind.Lagoon) return new WayInfo(dir, (L.Flags[i] & FLAG_RAFT) != 0, false);
        if (E.Kind == EdgeKind.Rune && E.Power is not null && !Powered(E.Power)) return new WayInfo(dir, false, false);
        if (E.Kind == EdgeKind.Spirit && !open) return new WayInfo(dir, false, (L.Flags[i] & FLAG_LANTERN) != 0);
        if (E.Kind == EdgeKind.Gust) return new WayInfo(dir, (L.Flags[i] & FLAG_FLOATER) != 0, false);
        if ((E.Kind == EdgeKind.Crumble || E.Kind == EdgeKind.Gate || E.Kind == EdgeKind.Door) && !open) return new WayInfo(dir, false, false);
        return new WayInfo(dir, true, false);
    }

    /// <summary>A lift that only carries wisp-bearers right now: no float stone, and not lit by its power.</summary>
    private bool LiftNeedsWisp(PathEdge E)
    {
        if (E.Kind != EdgeKind.Lift) return false;
        if (E.Power is not null) return !Powered(E.Power);
        return !E.Stone;
    }

    /// <summary>
    /// Driftling i is at node n, having come along edge <paramref name="inc"/>. Home? Stand as a
    /// guide? Otherwise pick the way on. <paramref name="leaving"/> (a released guide): inc is
    /// the way it wants to go, not the way it came.
    /// </summary>
    private void AtNode(int i, int n, int inc, bool leaving)
    {
        var L = Lem;
        var lv = Level;
        if (lv.Nodes[n].Exit)
        {
            L.State[i] = (byte)LState.Exiting;
            L.Timer[i] = EXIT_TICKS;
            L.Fuse[i] = -1;
            Stats.Saved++;
            Stats.Routes[Math.Min(2, (int)L.Route[i])]++;
            Stats.ExitTicks.Add(Tick);
            Emit(new SavedEvent(i, Tick));
            return;
        }
        if (!leaving && TakePost(i, n)) return;
        if (L.Kit[i] == (byte)Kit.Prism && lv.Nodes[n].Facet && Prisms[n] == 0)
        {
            Prisms[n] = 1;
            L.Kit[i] = (byte)Kit.None;
            Emit(new PrismEvent(n, i));
            Relight(true);
        }
        if (L.PendingGuide[i] != 0)
        {
            L.PendingGuide[i] = 0;
            if (GuideAt(n) >= 0)
            {
                Skills[Skill.Guide] = Skills[Skill.Guide] + 1;
                Stats.SkillsUsed--;
            }
            else
            {
                int c = Choose(i, n, inc);
                StandGuide(i, n, c >= 0 ? c : inc);
                return;
            }
        }
        if (leaving)
        {
            var w = Way(i, inc, n);
            if (w is { } ww && (ww.Open || ww.Opener))
            {
                Take(i, n, inc, ww.Dir, ww.Open);
                return;
            }
        }
        int next = Choose(i, n, leaving ? -1 : inc);
        if (next < 0)
        {
            L.State[i] = (byte)LState.Walk;
            return;
        }
        var wn = Way(i, next, n)!.Value;
        if (next == inc && !leaving) Emit(new TurnEvent(i));
        Take(i, n, next, wn.Dir, wn.Open);
    }

    /// <summary>A signpost planted at node n: the first plain walker along takes it and stands there as its guide.</summary>
    private bool TakePost(int i, int n)
    {
        var L = Lem;
        if (Posts[n] < 0 || L.PendingGuide[i] != 0 || L.Kit[i] != 0 || L.Flags[i] != 0 || L.Fuse[i] >= 0 || Skills[Skill.Guide] <= 0 || GuideAt(n) >= 0) return false;
        Skills[Skill.Guide] = Skills[Skill.Guide] - 1;
        Stats.SkillsUsed++;
        L.State[i] = (byte)LState.Guide;
        L.GNode[i] = (short)n;
        L.GEdge[i] = Posts[n];
        Posts[n] = -1;
        Emit(new AssignEvent(i, Skill.Guide));
        Emit(new GuideEvent(i, n, L.GEdge[i]));
        return true;
    }

    /// <summary>Driftling i stands guide at node n, pointing along an edge (a waiting signpost there decides it).</summary>
    private void StandGuide(int i, int n, int edge)
    {
        var L = Lem;
        if (Posts[n] >= 0)
        {
            edge = Posts[n];
            Posts[n] = -1;
            Emit(new UnpostEvent(n));
        }
        L.State[i] = (byte)LState.Guide;
        L.GNode[i] = (short)n;
        L.GEdge[i] = (short)edge;
        Emit(new GuideEvent(i, n, edge));
    }

    /// <summary>Which edge driftling i leaves node n by (-1: none it can take).</summary>
    private int Choose(int i, int n, int inc)
    {
        var L = Lem;
        var lv = Level;
        var all = EdgesAt(n);
        bool Usable(int e)
        {
            var w = Way(i, e, n);
            return w is { } ww && (ww.Open || ww.Opener);
        }
        // 1. A guide standing here.
        for (int j = 0; j < Stats.Spawned; j++)
        {
            if (j == i || L.State[j] != (byte)LState.Guide || L.GNode[j] != n) continue;
            int g = L.GEdge[j];
            if (g == inc && inc >= 0)
            {
                var back = Way(i, inc, n);
                if (back is { Open: true }) return inc;
            }
            else if (g >= 0 && Usable(g)) return g;
            break;
        }
        // 2. Something it's equipped for.
        foreach (var o in all)
        {
            if (o.Edge == inc) continue;
            var E = lv.Edges[o.Edge];
            var w = Way(i, o.Edge, n);
            if (w is not { } ww) continue;
            if (ww.Opener) return o.Edge;
            if (ww.Open && (E.Kind == EdgeKind.Climb || LiftNeedsWisp(E) || E.Kind == EdgeKind.Gust || E.Kind == EdgeKind.Updraft || E.Kind == EdgeKind.Lagoon)) return o.Edge;
        }
        // 3. The junction's default.
        if (inc >= 0 && lv.Defaults.TryGetValue(n, out var dm) && dm.TryGetValue(inc, out int d))
        {
            if (Usable(d) && Way(i, d, n)!.Value.Open) return d;
        }
        // 4. The straightest open way on.
        int best = -1;
        long bestDot = long.MinValue;
        var (tx, tz) = inc >= 0 ? ArrivalDir(lv.Edges[inc], n) : (0L, 0L);
        foreach (var o in all)
        {
            if (o.Edge == inc) continue;
            var w = Way(i, o.Edge, n);
            if (w is not { Open: true }) continue;
            var (ox, oz) = DepartDir(lv.Edges[o.Edge], n);
            long dot = tx * ox + tz * oz;
            if (dot > bestDot)
            {
                bestDot = dot;
                best = o.Edge;
            }
        }
        if (best >= 0) return best;
        // 5. Back the way it came.
        if (inc >= 0)
        {
            var back = Way(i, inc, n);
            if (back is { Open: true }) return inc;
        }
        return -1;
    }

    /// <summary>Set off along edge e from node n (opening it first if it's a closed link).</summary>
    private void Take(int i, int n, int e, int dir, bool open)
    {
        var L = Lem;
        var E = Level.Edges[e];
        L.Edge[i] = (short)e;
        L.Dir[i] = (sbyte)dir;
        L.S[i] = dir > 0 ? 0 : E.Length;
        L.Vel[i] = 0;
        L.Shore[i] = (short)(E.Kind == EdgeKind.Tide ? n : -1);
        if (E.Route is { } route && route.Truthy) L.Route[i] = RouteTier(L.Route[i], route);
        if (!open && E.Kind == EdgeKind.Spirit)
        {
            Open[e] = 1;
            Stats.LinksOpened++;
            Emit(new LitEvent(e, i));
            Emit(new OpenEvent(e, i));
            L.State[i] = (byte)LState.Walk;
            return;
        }
        if (!open)
        {
            var w = WorkOf(E.Kind);
            L.State[i] = (byte)(E.Kind == EdgeKind.Bridge ? LState.Build : E.Kind == EdgeKind.Tunnel ? LState.Bash : LState.Dig);
            L.Work[i] = 0;
            L.WorkN[i] = (short)Math.Max(1, JsMath.CeilDiv(E.Length, w.Span));
            L.Timer[i] = w.Ticks;
            return;
        }
        switch (E.Kind)
        {
            case EdgeKind.Crumble:
                {
                    int used = Used[e] + 1;
                    Used[e] = (byte)used;
                    int left = Math.Max(0, (E.Crossings ?? CRUMBLE_CROSSINGS) - used);
                    if (left == 0) Open[e] = 0;
                    Emit(new CrackEvent(e, i, left));
                    L.State[i] = (byte)LState.Walk;
                    return;
                }
            case EdgeKind.Drop:
                L.State[i] = (byte)((L.Flags[i] & FLAG_FLOATER) != 0 ? LState.Float : LState.Fall);
                if (L.State[i] == (byte)LState.Float) Emit(new FloatEvent(i));
                return;
            case EdgeKind.Dig: L.State[i] = (byte)LState.Fall; return;
            case EdgeKind.Lift:
                L.State[i] = (byte)LState.Lift;
                Emit(new LiftEvent(i, E.Stone));
                return;
            case EdgeKind.Climb: L.State[i] = (byte)LState.Climb; return;
            case EdgeKind.Bounce:
                L.State[i] = (byte)LState.Bounce;
                Emit(new BounceEvent(i));
                return;
            case EdgeKind.Cart:
                L.State[i] = (byte)LState.Ride;
                Emit(new RideEvent(i, e));
                return;
            case EdgeKind.Gust:
                L.State[i] = (byte)LState.Glide;
                Emit(new GlideEvent(i));
                return;
            case EdgeKind.Updraft:
                L.State[i] = (byte)LState.Soar;
                Emit(new SoarEvent(i));
                return;
            case EdgeKind.Rune:
                L.State[i] = (byte)LState.Warp;
                L.Timer[i] = WARP_TICKS;
                Emit(new WarpEvent(i, e));
                return;
            case EdgeKind.Tide:
                if ((L.Flags[i] & FLAG_RAFT) != 0)
                {
                    if (Open[e] != 0) L.State[i] = (byte)LState.Walk;
                    else
                    {
                        L.State[i] = (byte)LState.Paddle;
                        Emit(new PaddleEvent(i, e));
                    }
                }
                else if (Open[e] != 0 && !Queued(n, e)) L.State[i] = (byte)LState.Walk;
                else Wait(i, e);
                return;
            case EdgeKind.Lagoon:
                L.State[i] = (byte)LState.Paddle;
                Emit(new PaddleEvent(i, e));
                return;
            default:
                L.State[i] = (byte)LState.Walk;
                return;
        }
    }

    /// <summary>
    /// <c>Math.max(route, ROUTE_TIER[E.route])</c> stored in a Uint8Array: easy 0, hard 1,
    /// secret 2; any other value is NaN in JavaScript, which stores as 0.
    /// </summary>
    private static byte RouteTier(byte current, JsValue route)
    {
        int? tier = route is JsString s ? s.Value switch { "easy" => 0, "hard" => 1, "secret" => 2, _ => null } : null;
        return tier is int t ? (byte)Math.Max(current, t) : (byte)0;
    }

    private void DoWork(int i)
    {
        var L = Lem;
        int e = L.Edge[i];
        var E = Level.Edges[e];
        if (--L.Timer[i] > 0) return;
        var kind = E.Kind;
        int k = ++L.Work[i];
        int n = L.WorkN[i], len = E.Length;
        int at = (int)JsMath.TruncDiv((long)len * k, n);
        L.S[i] = L.Dir[i] > 0 ? at : len - at;
        Emit(new WorkEvent(i, e, kind, k, n, EdgePoint(E, L.S[i])));
        if (k < n)
        {
            L.Timer[i] = WorkOf(kind).Ticks;
            return;
        }
        Open[e] = 1;
        L.Kit[i] = (byte)Kit.None;
        Stats.LinksOpened++;
        Emit(new OpenEvent(e, i));
        L.S[i] = L.Dir[i] > 0 ? len : 0;
        L.State[i] = (byte)LState.Walk;
        AtNode(i, L.Dir[i] > 0 ? E.B : E.A, e, false);
    }

    private void Explode(int i)
    {
        var L = Lem;
        var lv = Level;
        var p = PosOf(i);
        var opened = new List<int>();
        for (int k = 0; k < lv.Edges.Length; k++)
        {
            var E = lv.Edges[k];
            if (E.Kind != EdgeKind.Blast || Open[k] != 0) continue;
            var m = BlastPoint(E);
            long dx = (long)m.X - p.X, dy = (long)m.Y - p.Y, dz = (long)m.Z - p.Z;
            if (dx * dx + dy * dy + dz * dz <= (long)BOMB_R * BOMB_R)
            {
                Open[k] = 1;
                opened.Add(k);
                Stats.LinksOpened++;
                Emit(new OpenEvent(k, i));
            }
        }
        if (opened.Count > 0) Stats.Heroes++;
        L.GNode[i] = -1;
        Emit(new ExplodeEvent(i, p, [.. opened]));
        Kill(i, Cause.Exploded);
    }

    // ─── Pure helpers (exported by pathsim) ────────────────────────────────────

    /// <summary>The run's hash of three numbers (walking speeds come from it).</summary>
    public static uint H32(int a, int b, int c)
    {
        int h = JsMath.Imul(a ^ unchecked((int)0x9e3779b9), unchecked((int)0x85ebca6b))
            ^ JsMath.Imul(unchecked((int)((long)b + 0x632be5ab)), unchecked((int)0xc2b2ae35))
            ^ JsMath.Imul(unchecked((int)((long)c + 0x27d4eb2f)), 0x165667b1);
        h ^= JsMath.Shr(h, 15);
        h = JsMath.Imul(h, 0x2c1b3c6d);
        h ^= JsMath.Shr(h, 12);
        h = JsMath.Imul(h, 0x297a2d39);
        h ^= JsMath.Shr(h, 15);
        return unchecked((uint)h);
    }

    /// <summary>How many ticks into its cycle a tide crossing is at <paramref name="tick"/> (0 … period − 1).</summary>
    public static int TideAt(TideCycle c, int tick)
    {
        int p = Math.Max(1, c.Period);
        return (int)((((long)tick + c.Phase) % p + p) % p);
    }

    /// <summary>Is a tide crossing's sandbar dry at <paramref name="tick"/>?</summary>
    public static bool TideDry(TideCycle c, int tick) => TideAt(c, tick) < c.Dry;

    /// <summary>An edge's length (Q).</summary>
    public static int EdgeLen(PathEdge e) => e.Cum[^1];

    /// <summary>The point at distance s along edge e (Q, linear between samples).</summary>
    public static QVec EdgePoint(PathEdge e, int s)
    {
        var c = e.Cum;
        if (s <= 0) return e.Pts[0];
        int last = c.Length - 1;
        if (s >= c[last]) return e.Pts[last];
        int lo = 0, hi = last;
        while (hi - lo > 1)
        {
            int mid = (lo + hi) >> 1;
            if (c[mid] <= s) lo = mid;
            else hi = mid;
        }
        QVec a = e.Pts[lo], b = e.Pts[hi];
        int span = c[hi] - c[lo];
        long t = span > 0 ? s - c[lo] : 0;
        long div = span != 0 ? span : 1;
        return new QVec(
            a.X + (int)JsMath.TruncDiv(((long)b.X - a.X) * t, div),
            a.Y + (int)JsMath.TruncDiv(((long)b.Y - a.Y) * t, div),
            a.Z + (int)JsMath.TruncDiv(((long)b.Z - a.Z) * t, div));
    }

    /// <summary>Horizontal direction of travel arriving at node n along edge e (unnormalised).</summary>
    private static (long, long) ArrivalDir(PathEdge e, int n)
    {
        var p = e.Pts;
        int k = p.Length;
        var (a, b) = e.B == n ? (p[Math.Max(0, k - 4)], p[k - 1]) : (p[Math.Min(k - 1, 3)], p[0]);
        return Norm((long)b.X - a.X, (long)b.Z - a.Z);
    }

    /// <summary>Horizontal direction leaving node n along edge e.</summary>
    private static (long, long) DepartDir(PathEdge e, int n)
    {
        var p = e.Pts;
        int k = p.Length;
        var (a, b) = e.A == n ? (p[0], p[Math.Min(k - 1, 3)]) : (p[k - 1], p[Math.Max(0, k - 4)]);
        return Norm((long)b.X - a.X, (long)b.Z - a.Z);
    }

    /// <summary>Scale a direction to about 1024 long (integer; exact enough for comparing turns).</summary>
    private static (long, long) Norm(long x, long z)
    {
        long l = Math.Max(Math.Max(Math.Abs(x), Math.Abs(z)), 1);
        return (JsMath.TruncDiv(x * 1024, l), JsMath.TruncDiv(z * 1024, l));
    }

    /// <summary>The direction (Q, unnormalised) edge e sets off in from its A end.</summary>
    public static QVec DepartDirOf(PathEdge e)
    {
        QVec a = e.Pts[0], b = e.Pts[Math.Min(e.Pts.Length - 1, 4)];
        return new QVec(b.X - a.X, b.Y - a.Y, b.Z - a.Z);
    }

    /// <summary>Where a blast edge's crumbly wall stands: a little way in from its A end, or its middle if it's short.</summary>
    public static QVec BlastPoint(PathEdge e) => EdgePoint(e, Math.Min(1229, e.Length / 2));
}
