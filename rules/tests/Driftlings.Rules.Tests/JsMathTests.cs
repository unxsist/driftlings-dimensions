using Driftlings.Js;

namespace Driftlings.Rules.Tests;

/// <summary>The JavaScript number semantics the port relies on.</summary>
public class JsMathTests
{
    [Theory]
    [InlineData(2.5, 3)]
    [InlineData(-2.5, -2)]
    [InlineData(0.49999999999999994, 0)]
    [InlineData(-0.5, 0)]
    [InlineData(1.5, 2)]
    [InlineData(-1.5, -1)]
    [InlineData(4503599627370495.5, 4503599627370496)]
    [InlineData(-7.0000001, -7)]
    public void RoundsHalvesUp(double x, double want) => Assert.Equal(want, JsMath.Round(x));

    [Theory]
    [InlineData(4294967296.0 + 5, 5)]
    [InlineData(2147483648.0, -2147483648)]
    [InlineData(-2147483649.0, 2147483647)]
    [InlineData(1e20, 1661992960)]
    [InlineData(-1.9, -1)]
    [InlineData(double.NaN, 0)]
    [InlineData(double.PositiveInfinity, 0)]
    public void ToInt32Wraps(double x, int want) => Assert.Equal(want, JsMath.ToInt32(x));

    [Fact]
    public void ImulAndShiftsWrap()
    {
        Assert.Equal(-2147483648, JsMath.Imul(65536, 32768));
        Assert.Equal(1, JsMath.Imul(-1, -1));
        Assert.Equal(0x7fffffff, JsMath.Shr(-1, 1));
        Assert.Equal(1, JsMath.Shr(-2147483648, 31));
    }

    [Theory]
    [InlineData(0L, "0")]
    [InlineData(35L, "z")]
    [InlineData(36L, "10")]
    [InlineData(78364164095L, "zzzzzzz")]
    [InlineData(2621L, "20t")]
    public void Base36(long n, string s)
    {
        Assert.Equal(s, JsMath.ToBase36(n));
        Assert.Equal(n, JsMath.ParseBase36(s));
    }

    [Fact]
    public void DivisionsAreExact()
    {
        Assert.Equal(-3, JsMath.TruncDiv(-7, 2));
        Assert.Equal(-4, JsMath.FloorDiv(-7, 2));
        Assert.Equal(4, JsMath.CeilDiv(7, 2));
        Assert.Equal(-3, JsMath.CeilDiv(-7, 2));
        Assert.Equal(3, JsMath.CeilDiv(6, 2));
    }

    [Fact]
    public void StableSortKeepsEqualItemsInOrder()
    {
        var items = new[] { (1, "a"), (0, "b"), (1, "c"), (0, "d") };
        var sorted = JsMath.StableSorted(items, (x, y) => x.Item1 - y.Item1);
        Assert.Equal(["b", "d", "a", "c"], sorted.Select(x => x.Item2));
    }

    [Fact]
    public void StringsCompareByCodeUnits()
    {
        var keys = new List<string> { "b", "a", "B", "é", "Z", "10", "9" };
        keys.Sort(JsMath.CompareStrings);
        Assert.Equal(["10", "9", "B", "Z", "a", "b", "é"], keys);
    }

    [Fact]
    public void HypotFollowsV8()
    {
        // A plain sqrt(x² + y²) gives 5.000000000000001 here; V8's scaled, compensated sum doesn't.
        Assert.Equal(Math.Sqrt(3 * 3 + 4 * 4), JsMath.Hypot(3, 4));
        Assert.Equal(double.PositiveInfinity, JsMath.Hypot(double.NaN, double.PositiveInfinity));
        Assert.True(double.IsNaN(JsMath.Hypot(double.NaN, 1)));
        Assert.Equal(0, JsMath.Hypot(0, 0, 0));
    }

    [Fact]
    public void SineIsFdlibms()
    {
        Assert.Equal(0.8414709848078965, JsMath.Sin(1));
        Assert.Equal(0.5403023058681398, JsMath.Cos(1));
        Assert.Equal(-0.5440211108893698, JsMath.Sin(10));
        Assert.Equal(1.2246467991473532e-16, JsMath.Sin(Math.PI));
    }

    /// <summary>Every number in parity/numbers.json writes as JavaScript's <c>String(n)</c>.</summary>
    [Fact]
    public void NumbersWriteAsJavaScriptDoes()
    {
        var all = (JsArray)Repo.ReadJson("parity", "numbers.json");
        int bad = 0;
        var first = "";
        foreach (var item in all.Items)
        {
            var pair = (JsArray)item!;
            var bytes = ((JsArray)pair[0]!).Items.Select(b => (byte)b.Num()).ToArray();
            double x = BitConverter.ToDouble(bytes);
            string want = pair[1].Str(), got = JsNumberText.ToString(x);
            if (want != got && bad++ == 0) first = $"{x:R}: want {want}, got {got}";
        }
        Assert.True(bad == 0, $"{bad} of {all.Count} numbers differ; first {first}");
    }
}
