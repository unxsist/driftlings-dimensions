using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>One line of the score card: <c>Code</c> names it for the game's own words, <c>Label</c> is the English.</summary>
public readonly record struct ScoreLine(string Code, string Label, long Points);

/// <summary>A run's score (pathsim's <c>Score3</c>; <c>TimeMult</c> is for display only).</summary>
public sealed record Score3(
    int Saved, long Base, long Time, long Technique, long Route, long Perfect, long Total,
    double TimeMult, int BestChain, int Stars, bool Passed, ScoreLine[] Lines)
{
    /// <summary>As JSON, the way the TypeScript writes it.</summary>
    public JsObject ToJson() => new JsObject().Set("saved", Saved).Set("base", Base).Set("time", Time).Set("technique", Technique).Set("route", Route)
        .Set("perfect", Perfect).Set("total", Total).Set("timeMult", TimeMult).Set("bestChain", BestChain).Set("stars", Stars).Set("passed", Passed)
        .Set("lines", new JsArray(Lines.Select(l => (JsValue?)new JsObject().Set("code", l.Code).Set("label", l.Label).Set("points", l.Points))));
}

/// <summary>
/// Score: the saves, how quickly (against par), how cleverly, which way and how completely
/// (pathsim's score.ts). Integer-only, so a server re-checking a run gets exactly the same score.
/// </summary>
public static class Scoring
{
    private const int CHAIN_WINDOW = 40;

    /// <summary>Score a run from its stats, the tick it ended on and the skills left over.</summary>
    public static Score3 Score(PathLevel level, Stats stats, int ticks, SkillBag skillsLeft)
    {
        bool passed = stats.Saved >= level.SaveQuota;
        long bas = stats.Saved * 1000L;
        long milli = passed ? Math.Max(500, Math.Min(2000, JsMath.TruncDiv(level.ParTime * 1000L, Math.Max(1, ticks)))) : 500;
        long time = stats.Saved * (milli - 1000);
        double timeMult = milli / 1000.0;
        int bestChain = 1, chain = 1;
        long chainPts = 0;
        var t = stats.ExitTicks;
        for (int k = 1; k <= t.Count; k++)
        {
            if (k < t.Count && t[k] - t[k - 1] <= CHAIN_WINDOW) chain++;
            else
            {
                if (chain > 1) chainPts += (DetMath.Isqrt(6400L * chain * chain * chain) + 1) >> 1;
                bestChain = Math.Max(bestChain, chain);
                chain = 1;
            }
        }
        long unused = skillsLeft.Total();
        long technique = passed ? stats.LinksOpened * 250L + stats.Heroes * 600L + unused * 80 + chainPts : 0;
        long route = passed ? stats.Routes[1] * 120L + stats.Routes[2] * 250L + stats.Collected * 750L : 0;
        long perfect = passed && stats.Saved >= (level.Perfect ?? level.Driftlings) ? 2000 : 0;
        long total = Math.Max(0, bas + time + technique + route + perfect);
        int stars = !passed ? 0 : total >= level.Stars[1] ? 3 : total >= level.Stars[0] ? 2 : 1;
        var lines = new[]
        {
            new ScoreLine("home", $"{stats.Saved} home", bas),
            timeMult >= 1 ? new ScoreLine("quick", "quick", time) : new ScoreLine("slow", "slow", time),
            new ScoreLine("technique", "technique", technique),
            new ScoreLine("route", "route", route),
            new ScoreLine("perfect", "all home", perfect),
        };
        return new Score3(stats.Saved, bas, time, technique, route, perfect, total, timeMult, bestChain, stars, passed, lines);
    }
}
