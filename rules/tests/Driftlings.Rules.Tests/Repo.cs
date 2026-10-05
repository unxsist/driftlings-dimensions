using Driftlings.Js;

namespace Driftlings.Rules.Tests;

/// <summary>Finding the repository and reading the parity corpus.</summary>
public static class Repo
{
    private static string? _root;

    /// <summary>The repository root (the folder holding <c>parity/</c> and <c>packages/</c>).</summary>
    public static string Root
    {
        get
        {
            if (_root is not null) return _root;
            var d = new DirectoryInfo(AppContext.BaseDirectory);
            while (d is not null && !(Directory.Exists(Path.Combine(d.FullName, "parity")) && Directory.Exists(Path.Combine(d.FullName, "packages")))) d = d.Parent;
            _root = d?.FullName ?? throw new InvalidOperationException("Can't find the repository root (no parity/ above the test binaries)");
            return _root;
        }
    }

    /// <summary>A path under the repository root.</summary>
    public static string P(params string[] parts) => Path.Combine([Root, .. parts]);

    /// <summary>Read a JSON (or JSON5) file into a value.</summary>
    public static JsValue ReadJson(params string[] parts) => Json5.Parse(File.ReadAllText(P(parts)));

    /// <summary>Read a JSON-lines file.</summary>
    public static IEnumerable<JsObject> ReadLines(params string[] parts) =>
        File.ReadLines(P(parts)).Where(l => l.Length > 0).Select(l => (JsObject)Json5.Parse(l));

    /// <summary>The names of the levels in the corpus.</summary>
    public static IEnumerable<string> LevelNames() =>
        Directory.GetFiles(P("parity", "levels"), "*.json").Select(f => Path.GetFileNameWithoutExtension(f)!).Order(StringComparer.Ordinal);

    /// <summary>Theory data: every level in the corpus.</summary>
    public static IEnumerable<object[]> Levels() => LevelNames().Select(n => new object[] { n });

    /// <summary>A level's corpus record.</summary>
    public static JsObject Level(string name) => (JsObject)ReadJson("parity", "levels", name + ".json");

    /// <summary>FNV-1a over a string's UTF-16 code units, continuing from <paramref name="h"/>.</summary>
    public static int FnvStr(int h, string s)
    {
        foreach (char c in s) h = JsMath.Imul(h ^ c, 0x01000193);
        return h;
    }

    /// <summary>FNV-1a over bytes.</summary>
    public static uint FnvBytes(ReadOnlySpan<byte> b)
    {
        int h = unchecked((int)0x811c9dc5);
        foreach (byte x in b) h = JsMath.Imul(h ^ x, 0x01000193);
        return unchecked((uint)h);
    }
}
