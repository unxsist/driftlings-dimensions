using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Rules.Tests;

/// <summary>The sim's own promises: rewinds replay exactly, settled inputs play as if waited for.</summary>
public class SimTests
{
    private static Compiled Level(string name) => Compiler.Compile(File.ReadAllText(Repo.P("packages", "levels3", "levels", name + ".level.json5")));

    [Theory]
    [InlineData("three-hollows")]
    [InlineData("prism-hall")]
    [InlineData("cove-coral-crown")]
    public void SnapshotAndRestorePlayTheSameAgain(string name)
    {
        var c = Level(name);
        var (_, inputs) = Plan.RunSolution(c);
        var sim = new PathSim(c.Level, 1);
        int k = 0;
        void StepTo(PathSim s, int tick, ref int idx)
        {
            while (!s.Finished && s.Tick < tick)
            {
                while (idx < inputs.Count && inputs[idx].Tick <= s.Tick) s.Push(inputs[idx++]);
                s.Step();
            }
        }
        StepTo(sim, 1500, ref k);
        var snap = sim.Snapshot();
        int k0 = k;
        StepTo(sim, 4000, ref k);
        uint first = sim.Hash();
        sim.Restore(snap);
        Assert.Equal(1500, sim.Tick);
        k = k0;
        StepTo(sim, 4000, ref k);
        Assert.Equal(first, sim.Hash());
    }

    [Fact]
    public void SettledInputsPlayAsIfWaitedFor()
    {
        var c = Level("first-steps");
        var fork = c.NodeNames.IndexOf("fork");
        var home = c.Level.Edges.Select((e, i) => (e, i)).First(p => (c.NodeNames[p.e.A] == "fork" && c.NodeNames[p.e.B] == "home")).i;
        var a = new PathSim(c.Level, 1);
        a.Push(Input.Post(0, fork, home));
        var settled = a.Settle();
        Assert.Contains(settled, e => e is PostEvent);
        var b = new PathSim(c.Level, 1);
        b.Push(Input.Post(0, fork, home));
        while (!a.Finished) a.Step();
        while (!b.Finished) b.Step();
        Assert.Equal(b.Hash(), a.Hash());
        Assert.Equal(b.Stats.Saved, a.Stats.Saved);
        Assert.True(a.Stats.Saved >= c.Level.SaveQuota);
    }

    [Fact]
    public void QueriesAnswerLikeTheGameExpects()
    {
        var c = Level("first-steps");
        var sim = new PathSim(c.Level, 1);
        Assert.Equal(AssignBlock.Gone, sim.WhyNot(0, Skill.Guide));
        while (sim.Stats.Spawned == 0 || sim.Lem.State[0] != (byte)LState.Walk) sim.Step();
        Assert.True(sim.CanAssign(0, Skill.Guide));
        Assert.Equal(AssignBlock.NoneLeft, sim.WhyNot(0, Skill.Builder));
        Assert.Equal(1, sim.Left(Skill.Guide));
        var pos = sim.PosOf(0);
        Assert.Equal(PathSim.EdgePoint(c.Level.Edges[sim.Lem.Edge[0]], sim.Lem.S[0]), pos);
        Assert.NotEmpty(sim.EdgesAt(c.NodeNames.IndexOf("fork")));
    }
}
