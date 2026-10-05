using Driftlings.Js;
using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>
/// One step of a way to play a level (levels3's <c>PlanStep</c>, for tests and demos): it waits
/// for its Driftling (and its <c>after</c> condition), then acts once.
/// </summary>
public sealed class PlanStep
{
    /// <summary>Which Driftling.</summary>
    public double Driftling { get; init; }
    /// <summary>Give it this skill.</summary>
    public Skill? Skill { get; init; }
    /// <summary>Stand it as a guide at this node.</summary>
    public string? Guide { get; init; }
    /// <summary>Point towards this node (or edge name).</summary>
    public string? Point { get; init; }
    /// <summary>Let the guide go.</summary>
    public bool Release { get; init; }
    /// <summary>Set the release rate.</summary>
    public double? Rate { get; init; }
    /// <summary>Plant a signpost at this node.</summary>
    public string? Post { get; init; }
    /// <summary>Only once this node is within <c>Within</c> units ahead.</summary>
    public string? Near { get; init; }
    /// <summary>How near (units; default 1).</summary>
    public double? Within { get; init; }
    /// <summary>Wait until this tick.</summary>
    public double? AfterTick { get; init; }
    /// <summary>Wait until so many are home.</summary>
    public double? AfterSaved { get; init; }
    /// <summary>Wait until this Driftling stands as a guide.</summary>
    public bool AfterGuiding { get; init; }

    /// <summary>A step from its JSON.</summary>
    public static PlanStep FromJson(JsObject o)
    {
        var after = o["after"] as JsObject;
        Sim.Skill? skill = null;
        if (o["skill"] is JsString ss && Names.TryParseSkill(ss.Value, out var sk)) skill = sk;
        return new PlanStep
        {
            Driftling = o["driftling"]?.AsNumber ?? 0,
            Skill = skill,
            Guide = o["guide"]?.AsString,
            Point = o["point"]?.AsString,
            Release = JsValue.IsTruthy(o["release"]),
            Rate = o["rate"]?.AsNumber,
            Post = o["post"]?.AsString,
            Near = o["near"]?.AsString,
            Within = o["within"]?.AsNumber,
            AfterTick = after?["tick"]?.AsNumber,
            AfterSaved = after?["saved"]?.AsNumber,
            AfterGuiding = JsValue.IsTruthy(after?["guiding"]),
        };
    }

    /// <summary>A whole plan from its JSON (a level's <c>solution</c>).</summary>
    public static List<PlanStep> ListFromJson(JsArray? a) => a?.Items.Select(v => FromJson((JsObject)v!)).ToList() ?? [];
}

/// <summary>Playing a level by a plan (levels3's plan.ts).</summary>
public static class Plan
{
    /// <summary>Play <paramref name="c"/> by its steps; returns the finished sim and the inputs it sent.</summary>
    public static (PathSim Sim, List<Input> Inputs) RunPlan(Compiled c, IReadOnlyList<PlanStep> steps, long seed = 1, int? until = null)
    {
        int end = until ?? c.Level.TimeLimit;
        var sim = new PathSim(c.Level, seed);
        int Node(string n) => c.NodeNames.IndexOf(n);
        int? Toward(int n, string to)
        {
            foreach (var x in sim.EdgesAt(n))
            {
                var E = c.Level.Edges[x.Edge];
                if (c.NodeNames[E.A == n ? E.B : E.A] == to || c.Edges[x.Edge].Name == to) return x.Edge;
            }
            return null;
        }
        var done = new bool[steps.Count];
        var log = new List<Input>();
        void Push(Input i)
        {
            sim.Push(i);
            log.Add(i);
        }
        double AheadTo(int i, int n)
        {
            var L = sim.Lem;
            var e = c.Level.Edges[L.Edge[i]];
            int to = L.Dir[i] > 0 ? e.B : e.A;
            if (to != n) return double.PositiveInfinity;
            return L.Dir[i] > 0 ? e.Length - L.S[i] : L.S[i];
        }
        while (!sim.Finished && sim.Tick < end)
        {
            for (int k = 0; k < steps.Count; k++)
            {
                var st = steps[k];
                if (done[k] || st.Driftling >= sim.Stats.Spawned) continue;
                if (st.AfterTick is double at && sim.Tick < at) continue;
                if (st.AfterSaved is double sv && sim.Stats.Saved < sv) continue;
                int i = (int)st.Driftling;
                var L = sim.Lem;
                if (st.AfterGuiding && L.State[i] != (byte)LState.Guide) continue;
                if (st.Rate is double rate)
                {
                    Push(Input.SetRate(sim.Tick, JsMath.ToInt32(rate)));
                    done[k] = true;
                    continue;
                }
                if (st.Post is string post)
                {
                    int n = Node(post);
                    var e = Toward(n, st.Point ?? "");
                    if (e is int ee) Push(Input.Post(sim.Tick, n, ee));
                    done[k] = true;
                    continue;
                }
                if (st.Release)
                {
                    if (L.State[i] == (byte)LState.Guide)
                    {
                        Push(Input.Release(sim.Tick, i));
                        done[k] = true;
                    }
                    continue;
                }
                if (st.Guide is string guide)
                {
                    int n = Node(guide);
                    if (sim.GuideNode(i) == n)
                    {
                        if (st.Point is string pt && pt.Length > 0)
                        {
                            var e = Toward(n, pt);
                            if (e is int ee) Push(Input.Point(sim.Tick, i, ee));
                        }
                        done[k] = true;
                        continue;
                    }
                    if (L.State[i] == (byte)LState.Walk && L.PendingGuide[i] == 0 && AheadTo(i, n) < 1500 && sim.CanAssign(i, Sim.Skill.Guide)) Push(Input.Assign(sim.Tick, i, Sim.Skill.Guide));
                    continue;
                }
                if (st.Skill is Skill skill)
                {
                    if (st.Near is string near && AheadTo(i, Node(near)) > (st.Within ?? 1) * 1024) continue;
                    if (sim.CanAssign(i, skill))
                    {
                        Push(Input.Assign(sim.Tick, i, skill));
                        done[k] = true;
                    }
                }
            }
            sim.Step();
        }
        return (sim, log);
    }

    /// <summary>Play a compiled level by its own written solution.</summary>
    public static (PathSim Sim, List<Input> Inputs) RunSolution(Compiled c, long seed = 1) => RunPlan(c, PlanStep.ListFromJson(c.Spec.Solution), seed);
}
