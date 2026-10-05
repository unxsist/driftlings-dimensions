using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Rules.Tests;

/// <summary>
/// Every level file in the corpus reads, validates, compiles and fingerprints exactly as the
/// TypeScript does (parity/levels/*.json, written by scripts/port/dump.ts).
/// </summary>
public class LevelParityTests
{
    public static IEnumerable<object[]> Levels() => Repo.Levels();

    private static string Text(JsObject rec) => File.ReadAllText(Repo.P(rec["file"].Str()));

    [Theory]
    [MemberData(nameof(Levels))]
    public void Json5ReadsAsTheJson5PackageDoes(string name)
    {
        var rec = Repo.Level(name);
        var spec = LevelSpec.Parse(Text(rec));
        Assert.Equal(rec["json5"].Str(), JsonText.Write(spec.Raw));
    }

    [Theory]
    [MemberData(nameof(Levels))]
    public void ValidatesTheSame(string name)
    {
        var rec = Repo.Level(name);
        var spec = LevelSpec.Parse(Text(rec));
        Assert.Equal(JsonText.Write(rec["problems"]), JsonText.Write(Validator.ToJson(Validator.Validate(spec))));
    }

    [Theory]
    [MemberData(nameof(Levels))]
    public void CompilesTheSame(string name)
    {
        var rec = Repo.Level(name);
        if (rec["level"] is null) return;
        var c = Compiler.Compile(Text(rec));
        string want = rec["level"].Str();
        string got = JsonText.Write(c.Level.ToJson());
        if (want != got)
        {
            int k = 0;
            while (k < want.Length && k < got.Length && want[k] == got[k]) k++;
            int from = Math.Max(0, k - 120);
            Assert.Fail($"compiled level differs at char {k}:\n want …{want[from..Math.Min(want.Length, k + 80)]}\n got  …{got[from..Math.Min(got.Length, k + 80)]}");
        }
        Assert.Equal(rec["fingerprint"].Str(), c.Fingerprint);
        Assert.Equal(JsonText.Write(rec["nodeNames"]), JsonText.Write(new JsArray(c.NodeNames.Select(n => (JsValue?)new JsString(n)))));
        Assert.Equal(JsonText.Write(rec["lightNames"]), JsonText.Write(new JsArray(c.LightNames.Select(n => (JsValue?)new JsString(n)))));
        var geo = new JsArray(c.Edges.Select(e => (JsValue?)new JsObject().Set("kind", Names.Of(e.Kind)).Set("link", Names.Of(e.Link)).Set("name", e.Name).Set("from", e.From)
            .Set("to", e.To).Set("width", e.Width).Set("margin", e.Margin).Set("cave", e.Cave).Set("deck", e.Deck).Set("n", e.Pts.Length)));
        Assert.Equal(JsonText.Write(rec["geo"]), JsonText.Write(geo));
    }

    [Theory]
    [MemberData(nameof(Levels))]
    public void CompiledJsonRoundTrips(string name)
    {
        var rec = Repo.Level(name);
        if (rec["level"] is null) return;
        string want = rec["level"].Str();
        var lv = PathLevel.FromJson(Json5.Parse(want));
        Assert.Equal(want, JsonText.Write(lv.ToJson()));
        Assert.Equal(rec["fingerprint"].Str(), Sim.Version.Fingerprint(lv));
    }
}
