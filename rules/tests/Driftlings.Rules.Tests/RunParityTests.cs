using System.Text;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Rules.Tests;

/// <summary>
/// Every recorded run plays out exactly as in TypeScript: the hash and an event digest every 60
/// ticks, the verdict, the score and the replay text (parity/runs/*.jsonl).
/// </summary>
public class RunParityTests
{
    public static IEnumerable<object[]> LevelsWithRuns() =>
        Repo.LevelNames().Where(n => File.Exists(Repo.P("parity", "runs", n + ".jsonl"))).Select(n => new object[] { n });

    /// <summary>A run's trail, played as the verifier plays it.</summary>
    public sealed record Trail(List<uint> Hashes, List<uint> Events, uint FinalHash, uint FinalEvents, int Ticks);

    /// <summary>Play a replay, recording the hash and an event digest every 60 ticks (settling tick-0 inputs first when asked).</summary>
    public static Trail Play(PathLevel level, Replay r, bool settle)
    {
        var sim = new PathSim(level, r.Seed);
        var hashes = new List<uint>();
        var events = new List<uint>();
        int ev = unchecked((int)0x811c9dc5);
        void Feed(List<SimEvent> es)
        {
            foreach (var e in es) ev = Repo.FnvStr(ev, JsonText.Write(e.ToJson()) + "\n");
        }
        int k = 0;
        var inputs = r.Inputs;
        if (settle)
        {
            while (k < inputs.Count && inputs[k].Tick <= 0) sim.Push(inputs[k++]);
            Feed(sim.Settle());
        }
        while (!sim.Finished && sim.Tick < r.Ticks)
        {
            while (k < inputs.Count && inputs[k].Tick <= sim.Tick) sim.Push(inputs[k++]);
            Feed(sim.Step());
            if (sim.Tick % 60 == 0)
            {
                hashes.Add(sim.Hash());
                events.Add(unchecked((uint)ev));
            }
        }
        return new Trail(hashes, events, sim.Hash(), unchecked((uint)ev), sim.Tick);
    }

    private static string Around(Replay r, int tick)
    {
        var sb = new StringBuilder();
        foreach (var i in r.Inputs.Where(i => i.Tick > tick - 180 && i.Tick <= tick)) sb.Append("  ").Append(JsonText.Write(i.ToJson())).Append('\n');
        return sb.Length > 0 ? sb.ToString() : "  (no inputs in the 3 s before)\n";
    }

    [Theory]
    [MemberData(nameof(LevelsWithRuns))]
    public void RunsPlayTheSame(string name)
    {
        var rec = Repo.Level(name);
        var c = Compiler.Compile(File.ReadAllText(Repo.P(rec["file"].Str())));
        var level = c.Level;
        var limits = ReplayLimits.For(level);
        var failures = new List<string>();
        foreach (var run in Repo.ReadLines("parity", "runs", name + ".jsonl"))
        {
            string label = run["label"].Str(), text = run["replay"].Str();
            var r = ReplayCodec.Decode(text, limits);
            if (ReplayCodec.Encode(r) != text) failures.Add($"{label}: the replay doesn't encode back to its text");
            var tr = Play(level, r, run["settle"] is JsBool { Value: true });
            var want = (JsObject)run["trail"]!;
            var wh = ((JsArray)want["hashes"]!).Items.Select(v => (uint)v.Num()).ToList();
            var we = ((JsArray)want["events"]!).Items.Select(v => (uint)v.Num()).ToList();
            int n = Math.Max(wh.Count, tr.Hashes.Count);
            for (int k = 0; k < n; k++)
            {
                bool sameHash = k < wh.Count && k < tr.Hashes.Count && wh[k] == tr.Hashes[k];
                bool sameEvents = k < we.Count && k < tr.Events.Count && we[k] == tr.Events[k];
                if (sameHash && sameEvents) continue;
                int tick = (k + 1) * 60;
                failures.Add($"{label}: first differs in ticks {tick - 59}…{tick} ({(sameHash ? "events" : "hash")}); inputs before it:\n{Around(r, tick)}");
                break;
            }
            if (tr.FinalHash != (uint)want["finalHash"].Num() || tr.FinalEvents != (uint)want["finalEvents"].Num() || tr.Ticks != (int)want["ticks"].Num())
                failures.Add($"{label}: final hash/events/ticks differ ({tr.FinalHash}/{tr.FinalEvents}/{tr.Ticks} vs {want["finalHash"]}/{want["finalEvents"]}/{want["ticks"]})");
            var v = ReplayCodec.Verify(level, r);
            var wv = (JsObject)run["verified"]!;
            var gv = new JsObject().Set("saved", v.Saved).Set("dead", v.Dead).Set("ticks", v.Ticks).Set("complete", v.Complete).Set("score", v.Score).Set("stars", v.Stars)
                .Set("passed", v.Passed).Set("hash", v.Hash).Set("stats", v.Stats.ToJson());
            if (JsonText.Write(wv) != JsonText.Write(gv)) failures.Add($"{label}: verdict differs\n want {JsonText.Write(wv)}\n got  {JsonText.Write(gv)}");
            // The score card, from the sim's own end state.
            var sim = new PathSim(level, r.Seed);
            int i = 0;
            while (!sim.Finished && sim.Tick < r.Ticks)
            {
                while (i < r.Inputs.Count && r.Inputs[i].Tick <= sim.Tick) sim.Push(r.Inputs[i++]);
                sim.Step();
            }
            var sc = Scoring.Score(level, sim.Stats, sim.Tick, sim.Skills);
            if (JsonText.Write(run["score"]) != JsonText.Write(sc.ToJson())) failures.Add($"{label}: score differs\n want {JsonText.Write(run["score"])}\n got  {JsonText.Write(sc.ToJson())}");
            if (JsonText.Write(run["skills"]) != JsonText.Write(sim.Skills.ToJson())) failures.Add($"{label}: skills left differ");
            if (label == "solution")
            {
                var (ps, inputs) = Plan.RunSolution(c);
                var pr = new Replay(Sim.Version.SIM_VERSION, 1, ps.Tick, inputs);
                if (ReplayCodec.Encode(pr) != text) failures.Add($"solution: runPlan's inputs differ\n want {text}\n got  {ReplayCodec.Encode(pr)}");
                if (ps.Hash() != (uint)run["planHash"].Num() || ps.Tick != (int)run["planTicks"].Num()) failures.Add("solution: runPlan ends differently");
            }
        }
        Assert.True(failures.Count == 0, $"{name}: {failures.Count} difference(s)\n" + string.Join("\n", failures.Take(8)));
    }
}
