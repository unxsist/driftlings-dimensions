using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// Something that happened during a step, for the renderer and sound (pathsim's <c>SimEvent</c>).
/// <see cref="T"/> is the TypeScript's tag; <see cref="ToJson"/> writes the event exactly as
/// <c>JSON.stringify</c> writes the TypeScript object.
/// </summary>
public abstract record SimEvent
{
    /// <summary>The event's tag ("spawn", "saved", "work"…).</summary>
    public abstract string T { get; }

    /// <summary>The event as JSON, keys in the TypeScript's order.</summary>
    public JsObject ToJson()
    {
        var o = new JsObject().Set("t", T);
        Fill(o);
        return o;
    }

    /// <summary>Add the event's own fields.</summary>
    protected abstract void Fill(JsObject o);
}

/// <summary>A Driftling came out of the portal.</summary>
public sealed record SpawnEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "spawn";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A Driftling landed (from the portal's bubble, a fall, a lift…).</summary>
public sealed record LandEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "land";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A Driftling reached home.</summary>
public sealed record SavedEvent(int Id, int Tick) : SimEvent
{
    /// <inheritdoc />
    public override string T => "saved";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("tick", Tick);
}

/// <summary>A Driftling was lost.</summary>
public sealed record DeathEvent(int Id, Cause Cause) : SimEvent
{
    /// <inheritdoc />
    public override string T => "death";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("cause", (int)Cause);
}

/// <summary>A skill was given.</summary>
public sealed record AssignEvent(int Id, Skill Skill) : SimEvent
{
    /// <inheritdoc />
    public override string T => "assign";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("skill", Names.Of(Skill));
}

/// <summary>A guide stands (or turned) at a node (-1: mid-path), pointing along an edge.</summary>
public sealed record GuideEvent(int Id, int Node, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "guide";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("node", Node).Set("edge", Edge);
}

/// <summary>A guide was let go.</summary>
public sealed record ReleaseEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "release";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A signpost was planted.</summary>
public sealed record PostEvent(int Node, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "post";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("node", Node).Set("edge", Edge);
}

/// <summary>A signpost was pulled up (or taken by a guide).</summary>
public sealed record UnpostEvent(int Node) : SimEvent
{
    /// <inheritdoc />
    public override string T => "unpost";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("node", Node);
}

/// <summary>A Driftling turned round.</summary>
public sealed record TurnEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "turn";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>Work on a link: <c>K</c> of <c>N</c> steps done at <c>Pos</c> (the renderer lays a plank, carves…).</summary>
public sealed record WorkEvent(int Id, int Edge, EdgeKind Kind, int K, int N, QVec Pos) : SimEvent
{
    /// <inheritdoc />
    public override string T => "work";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge).Set("kind", Names.Of(Kind)).Set("k", K).Set("n", N).Set("pos", Pos.ToJson());
}

/// <summary>A link opened.</summary>
public sealed record OpenEvent(int Edge, int By) : SimEvent
{
    /// <inheritdoc />
    public override string T => "open";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge).Set("by", By);
}

/// <summary>A bomb went off at <c>Pos</c>, opening these blast edges.</summary>
public sealed record ExplodeEvent(int Id, QVec Pos, int[] Opened) : SimEvent
{
    /// <inheritdoc />
    public override string T => "explode";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("pos", Pos.ToJson()).Set("opened", JsArray.OfInts(Opened));
}

/// <summary>Collectible <c>K</c> was picked up.</summary>
public sealed record CollectEvent(int Id, int K) : SimEvent
{
    /// <inheritdoc />
    public override string T => "collect";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("k", K);
}

/// <summary>A floater opened its umbrella over a drop.</summary>
public sealed record FloatEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "float";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A Driftling started up a lift (a float stone's, or carrying a wisp).</summary>
public sealed record LiftEvent(int Id, bool Stone) : SimEvent
{
    /// <inheritdoc />
    public override string T => "lift";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("stone", Stone);
}

/// <summary>A bounce mushroom threw a Driftling.</summary>
public sealed record BounceEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "bounce";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A Driftling boarded a mine cart.</summary>
public sealed record RideEvent(int Id, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "ride";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge);
}

/// <summary>A Driftling glided off on a gust.</summary>
public sealed record GlideEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "glide";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A lantern lit a spirit bridge.</summary>
public sealed record LitEvent(int Edge, int By) : SimEvent
{
    /// <inheritdoc />
    public override string T => "lit";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge).Set("by", By);
}

/// <summary>Someone stepped onto a crumbling path: <c>Left</c> crossings remain.</summary>
public sealed record CrackEvent(int Edge, int By, int Left) : SimEvent
{
    /// <inheritdoc />
    public override string T => "crack";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge).Set("by", By).Set("left", Left);
}

/// <summary>A crumbling path fell away.</summary>
public sealed record CrumbleEvent(int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "crumble";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge);
}

/// <summary>A gate swung open or shut.</summary>
public sealed record GateEvent(int Edge, bool Open) : SimEvent
{
    /// <inheritdoc />
    public override string T => "gate";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge).Set("open", Open);
}

/// <summary>A prism was set down at a prism spot.</summary>
public sealed record PrismEvent(int Node, int By) : SimEvent
{
    /// <inheritdoc />
    public override string T => "prism";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("node", Node).Set("by", By);
}

/// <summary>The light changed: every lit beam and every lit point, both ascending.</summary>
public sealed record LightEvent(int[] Beams, int[] Points) : SimEvent
{
    /// <inheritdoc />
    public override string T => "light";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("beams", JsArray.OfInts(Beams)).Set("points", JsArray.OfInts(Points));
}

/// <summary>A crystal door opened or closed.</summary>
public sealed record DoorEvent(int Edge, bool Open) : SimEvent
{
    /// <inheritdoc />
    public override string T => "door";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge).Set("open", Open);
}

/// <summary>A kite-bearer caught an updraft.</summary>
public sealed record SoarEvent(int Id) : SimEvent
{
    /// <inheritdoc />
    public override string T => "soar";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id);
}

/// <summary>A Driftling stepped onto a teleport rune.</summary>
public sealed record WarpEvent(int Id, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "warp";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge);
}

/// <summary>The tide came in over (<c>High</c>) or went out from a tide crossing.</summary>
public sealed record TideEvent(int Edge, bool High) : SimEvent
{
    /// <inheritdoc />
    public override string T => "tide";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("edge", Edge).Set("high", High);
}

/// <summary>A Driftling stopped at the shore of a tide crossing.</summary>
public sealed record WaitEvent(int Id, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "wait";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge);
}

/// <summary>The rising tide caught a Driftling out on a crossing.</summary>
public sealed record WashEvent(int Id, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "wash";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge);
}

/// <summary>A raft-bearer pushed off across water.</summary>
public sealed record PaddleEvent(int Id, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "paddle";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge);
}

/// <summary>Out of the water onto dry land again.</summary>
public sealed record AshoreEvent(int Id, int Edge) : SimEvent
{
    /// <inheritdoc />
    public override string T => "ashore";

    /// <inheritdoc />
    protected override void Fill(JsObject o) => o.Set("id", Id).Set("edge", Edge);
}
