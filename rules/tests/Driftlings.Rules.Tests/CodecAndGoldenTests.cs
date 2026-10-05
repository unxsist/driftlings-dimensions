using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Rules.Tests;

/// <summary>The replay codec against parity/codec.jsonl: round trips, malformed text and bad replays.</summary>
public class CodecParityTests
{
    private static ReplayLimits? Limits(JsValue? v) => v is JsObject o
        ? new ReplayLimits((int)o["maxInputs"].Num(), (int)o["driftlings"].Num(), (int)o["nodes"].Num(), (int)o["edges"].Num(), (long)o["maxTicks"].Num())
        : null;

    private static Input InputOf(JsObject o)
    {
        int tick = (int)o["tick"].Num();
        int I(string k) => (int)o[k].Num();
        return o["kind"].Str() switch
        {
            "assign" => Input.Assign(tick, I("driftling"), Names.TryParseSkill(o["skill"].Str(), out var s) ? s : throw new InvalidOperationException()),
            "point" => Input.Point(tick, I("driftling"), I("edge")),
            "release" => Input.Release(tick, I("driftling")),
            "post" => Input.Post(tick, I("node"), I("edge")),
            "unpost" => Input.Unpost(tick, I("node")),
            "rate" => Input.SetRate(tick, I("rate")),
            _ => Input.Nuke(tick),
        };
    }

    [Fact]
    public void CodecMatches()
    {
        var failures = new List<string>();
        int n = 0;
        foreach (var c in Repo.ReadLines("parity", "codec.jsonl"))
        {
            n++;
            if (c["kind"].Str() == "decode")
            {
                string text = c["text"].Str();
                try
                {
                    var r = ReplayCodec.Decode(text, Limits(c["limits"]));
                    if (c["ok"] is not JsBool { Value: true }) failures.Add($"{JsonText.Write(c["text"])}: decoded, but TS refused it ({c["code"]}: {c["message"]})");
                    else
                    {
                        if (ReplayCodec.Encode(r) != c["encoded"].Str()) failures.Add($"{JsonText.Write(c["text"])}: encodes to {ReplayCodec.Encode(r)}, TS {c["encoded"]}");
                        if (JsonText.Write(ReplayCodec.InputsJson(r.Inputs)) != JsonText.Write(c["inputs"])) failures.Add($"{JsonText.Write(c["text"])}: inputs differ");
                    }
                }
                catch (ReplayError e)
                {
                    if (c["ok"] is JsBool { Value: true }) failures.Add($"{JsonText.Write(c["text"])}: refused ({e.Code}: {e.Message}), but TS read it");
                    else if (e.Code != c["code"].Str() || e.Message != c["message"].Str()) failures.Add($"{JsonText.Write(c["text"])}: {e.Code}: {e.Message} — TS {c["code"]}: {c["message"]}");
                }
            }
            else
            {
                var ro = (JsObject)c["replay"]!;
                var r = new Replay((int)ro["v"].Num(), (long)ro["seed"].Num(), (long)ro["ticks"].Num(), ((JsArray)ro["inputs"]!).Items.Select(i => InputOf((JsObject)i!)).ToList());
                try
                {
                    string text = ReplayCodec.Encode(r);
                    if (c["ok"] is not JsBool { Value: true }) failures.Add($"encode {JsonText.Write(ro)}: wrote {text}, TS refused");
                    else if (text != c["text"].Str()) failures.Add($"encode {JsonText.Write(ro)}: {text} vs {c["text"]}");
                }
                catch (ReplayError e)
                {
                    if (c["ok"] is JsBool { Value: true }) failures.Add($"encode {JsonText.Write(ro)}: refused ({e.Message}), TS wrote it");
                    else if (e.Code != c["code"].Str() || e.Message != c["message"].Str()) failures.Add($"encode {JsonText.Write(ro)}: {e.Code}: {e.Message} — TS {c["code"]}: {c["message"]}");
                }
            }
        }
        Assert.True(failures.Count == 0, $"{failures.Count} of {n} codec cases differ:\n" + string.Join("\n", failures.Take(10)));
    }
}

/// <summary>levels3's golden test: each campaign level's fingerprint, and how its solution ends.</summary>
public class GoldenTests
{
    [Fact]
    public void EveryCampaignLevelPlaysExactlyAsRecorded()
    {
        var golden = (JsObject)Repo.ReadJson("packages", "levels3", "test", "golden.json");
        Assert.Equal(Sim.Version.SIM_VERSION, (int)golden["simVersion"].Num());
        var levels = (JsObject)golden["levels"]!;
        Assert.Equal(Campaign.CAMPAIGN3, levels.Keys);
        var failures = new List<string>();
        foreach (var name in Campaign.CAMPAIGN3)
        {
            var c = Compiler.Compile(File.ReadAllText(Repo.P("packages", "levels3", "levels", name + ".level.json5")));
            var (sim, _) = Plan.RunSolution(c);
            var sc = Scoring.Score(c.Level, sim.Stats, sim.Tick, sim.Skills);
            var got = new JsObject().Set("fingerprint", c.Fingerprint).Set("hash", sim.Hash()).Set("score", sc.Total).Set("saved", sim.Stats.Saved).Set("ticks", sim.Tick);
            var want = levels[name];
            if (JsonText.Write(got) != JsonText.Write(want)) failures.Add($"{name}: want {JsonText.Write(want)}, got {JsonText.Write(got)}");
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public void CampaignOrderMatchesTheCorpus()
    {
        var manifest = (JsObject)Repo.ReadJson("parity", "manifest.json");
        Assert.Equal(Sim.Version.SIM_VERSION, (int)manifest["simVersion"].Num());
        Assert.Equal(((JsArray)manifest["campaign"]!).Items.Select(v => v.Str()), Campaign.CAMPAIGN3);
    }
}
