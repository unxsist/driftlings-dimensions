using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Rules.Tests;

/// <summary>
/// Mutated levels (parity/specs.jsonl: the real levels with values deleted, retyped, renamed,
/// duplicated): validate finds the same problems, and those that still compile compile to the
/// same level and fingerprint, and play their first 1500 ticks the same.
/// </summary>
public class SpecFuzzParityTests
{
    [Fact]
    public void MutatedLevelsMatch()
    {
        var failures = new List<string>();
        int n = 0, compiled = 0;
        foreach (var rec in Repo.ReadLines("parity", "specs.jsonl"))
        {
            n++;
            string text = rec["spec"].Str();
            var spec = LevelSpec.Parse(text);
            var problems = Validator.Validate(spec);
            string want = JsonText.Write(rec["problems"]), got = JsonText.Write(Validator.ToJson(problems));
            if (want != got)
            {
                failures.Add($"#{n} problems differ\n want {want}\n got  {got}");
                continue;
            }
            if (Validator.ErrorsOf(problems).Count > 0) continue;
            try
            {
                var c = Compiler.Compile(spec);
                if (rec["compileError"] is not null)
                {
                    failures.Add($"#{n}: compiled, but TS threw {rec["compileError"]}");
                    continue;
                }
                compiled++;
                if (JsonText.Write(c.Level.ToJson()) != rec["level"].Str()) failures.Add($"#{n}: compiled level differs");
                else if (c.Fingerprint != rec["fingerprint"].Str()) failures.Add($"#{n}: fingerprint differs");
                if (rec["sim"] is JsObject ws)
                {
                    var sim = new PathSim(c.Level, 1);
                    while (!sim.Finished && sim.Tick < 1500) sim.Step();
                    var gs = new JsObject().Set("hash", sim.Hash()).Set("tick", sim.Tick).Set("saved", sim.Stats.Saved).Set("dead", sim.Stats.Dead);
                    if (JsonText.Write(gs) != JsonText.Write(ws)) failures.Add($"#{n}: sim differs: want {JsonText.Write(ws)}, got {JsonText.Write(gs)}");
                }
            }
            catch (LevelCompileException e)
            {
                if (rec["compileError"] is null) failures.Add($"#{n}: threw {e.Message}, TS compiled it");
                else if (e.Message != rec["compileError"].Str()) failures.Add($"#{n}: threw {e.Message}, TS {rec["compileError"]}");
            }
        }
        Assert.True(failures.Count == 0, $"{failures.Count} of {n} mutated levels differ ({compiled} compiled):\n" + string.Join("\n", failures.Take(6)));
    }
}
