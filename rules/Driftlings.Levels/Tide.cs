using Driftlings.Js;
using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>
/// Tide crossings (Coral Cove; levels3's tide.ts): a sandbar's cycle in ticks, and whether the
/// crowd waiting on its shore can get across while the water's out.
/// </summary>
public static class Tide
{
    /// <summary>A tide crossing's cycle when the level doesn't give one (seconds).</summary>
    public static readonly (double Period, double Dry, double Phase) TIDE_DEFAULT = (16, 8, 0);

    /// <summary>The slowest a Driftling walks (Q/tick): every sandbar must suit it.</summary>
    public const int SLOWEST_WALK = PathSim.WALK_SPEED - 1;

    /// <summary>Dry ticks a sandbar <paramref name="len"/> Q long needs for the waiting crowd to get across.</summary>
    public static long DryNeeded(long len) => 1 + JsMath.CeilDiv(len, SLOWEST_WALK);

    /// <summary>How many of a waiting crowd file across in one low tide.</summary>
    public static long PerLowTide(TideCycle cycle, long len)
    {
        long spacing = JsMath.CeilDiv(PathSim.QUEUE_GAP, SLOWEST_WALK), slack = cycle.Dry - DryNeeded(len);
        return slack < 0 ? 0 : JsMath.FloorDiv(slack, spacing) + 1;
    }

    /// <summary>Can the slowest Driftling, setting off as the water goes out, cross before it comes back?</summary>
    public static bool Crossable(TideCycle cycle, long len) => cycle.Dry >= DryNeeded(len);

    /// <summary>
    /// A tide crossing's cycle in ticks, from seconds: the level's own, or else TIDE_DEFAULT (made
    /// longer for a sandbar too long to cross in the default's low tide).
    /// </summary>
    public static TideCycle Cycle((double Period, double Dry, double? Phase)? t, long len = 0)
    {
        var secs = t is { } given ? given : (TIDE_DEFAULT.Period, TIDE_DEFAULT.Dry, (double?)TIDE_DEFAULT.Phase);
        if (t is null && JsMath.Round(TIDE_DEFAULT.Dry * PathSim.TPS) < DryNeeded(len))
        {
            double dry0 = JsMath.CeilDiv(DryNeeded(len), PathSim.TPS) + 1;
            secs = (dry0 * 2, dry0, TIDE_DEFAULT.Phase);
        }
        double period = Math.Max(2, JsMath.Round(secs.Item1 * PathSim.TPS));
        double dry = Math.Min(period - 1, Math.Max(1, JsMath.Round(secs.Item2 * PathSim.TPS)));
        double ph = JsMath.Round((secs.Item3 ?? TIDE_DEFAULT.Phase) * PathSim.TPS);
        double phase = ((ph % period) + period) % period;
        return new TideCycle((int)period, (int)dry, (int)phase);
    }

    /// <summary>
    /// How long a tide crossing between two written points is (Q, as compile() bakes it), through
    /// its bends: null while the points or bends aren't readable yet.
    /// </summary>
    public static long? SandbarLength(JsValue? from, JsValue? to, JsValue? via)
    {
        if (from is not JsObject a || to is not JsObject b) return null;
        if (!IsXZ(a["at"]) || !a["h"].IsNum() || !IsXZ(b["at"]) || !b["h"].IsNum()) return null;
        var bends = via is null || via is JsNull ? new JsArray() : via;
        if (bends is not JsArray ba) return null;
        foreach (var v in ba.Items)
            if (v is not JsArray va || (va.Count != 2 && va.Count != 3) || !va.Items.All(x => x.IsNum())) return null;
        var aa = (JsArray)a["at"]!;
        var bb = (JsArray)b["at"]!;
        var pa = new V3(aa[0].Num(), LevelSpec.BASE_Y + a["h"].Num(), aa[1].Num());
        var pb = new V3(bb[0].Num(), LevelSpec.BASE_Y + b["h"].Num(), bb[1].Num());
        // A tide crossing is shaped as a walk: through its bends (with their heights, if given).
        var bendList = ba.Items.Select(v => { var w = (JsArray)v!; return (w[0].Num(), w[1].Num(), w.Count > 2 ? (double?)w[2].Num() : null); }).ToList();
        return Graph.BakeEdge(0, 1, EdgeKind.Tide, Shape.Of(EdgeKind.Tide, pa, pb, bendList)).Length;
    }

    private static bool IsXZ(JsValue? v) => v is JsArray a && a.Count == 2 && a[0].IsNum() && a[1].IsNum();
}
