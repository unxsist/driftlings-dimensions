using System.Diagnostics;
using System.Runtime.InteropServices;
using Driftlings.Field;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Levels.Gen;
using Xunit.Abstractions;

namespace Driftlings.Rules.Tests;

/// <summary>
/// The island a level becomes matches the TypeScript (parity/terrain/*.json, written by
/// <c>dump.ts --terrain</c>): the maps, the root, the scenery, the baked field's hash, and for
/// first-steps and the demos every chunk's mesh.
/// </summary>
public class TerrainParityTests(ITestOutputHelper output)
{
    public static IEnumerable<object[]> Terrains() =>
        Directory.Exists(Repo.P("parity", "terrain"))
            ? Directory.GetFiles(Repo.P("parity", "terrain"), "*.json").Select(f => Path.GetFileNameWithoutExtension(f)!).Order(StringComparer.Ordinal).Select(n => new object[] { n })
            : [];

    /// <summary>FNV-1a over a float32 map's bytes, with NaN written as JavaScript's canonical NaN.</summary>
    private static uint MapHash(float[] a)
    {
        var copy = new int[a.Length];
        for (int i = 0; i < a.Length; i++) copy[i] = float.IsNaN(a[i]) ? 0x7fc00000 : BitConverter.SingleToInt32Bits(a[i]);
        return Repo.FnvBytes(MemoryMarshal.AsBytes(copy.AsSpan()));
    }

    private static JsArray Spires(IEnumerable<Spire> s) => new(s.Select(p => (JsValue?)new JsObject().Set("x", p.X).Set("z", p.Z).Set("top", p.Top).Set("bottom", p.Bottom)
        .Set("r", p.R).Set("k", p.K).Set("sway", p.Sway).Set("phase", p.Phase)));

    private static JsArray Lobes(IEnumerable<Lobe> s) => new(s.Select(p => (JsValue?)new JsObject().Set("x", p.X).Set("y", p.Y).Set("z", p.Z).Set("rx", p.Rx).Set("ry", p.Ry).Set("rz", p.Rz)));

    [Theory]
    [MemberData(nameof(Terrains))]
    public void IslandMatches(string name)
    {
        var want = (JsObject)Repo.ReadJson("parity", "terrain", name + ".json");
        var rec = Repo.Level(name);
        var sw = Stopwatch.StartNew();
        var g = LevelGen.Generate(File.ReadAllText(Repo.P(rec["file"].Str())));
        long genMs = sw.ElapsedMilliseconds;
        var t = g.Terrain;
        var diffs = new List<string>();
        void Same(string what, JsValue? w, JsValue got)
        {
            string a = JsonText.Write(w), b = JsonText.Write(got);
            if (a != b) diffs.Add($"{what}: want {(a.Length > 300 ? a[..300] + "…" : a)}\n   got {(b.Length > 300 ? b[..300] + "…" : b)}");
        }
        Same("size", want["size"], new JsArray().Add(t.SizeI.X).Add(t.SizeI.Y).Add(t.SizeI.Z));
        Same("nx", want["nx"], new JsNumber(t.Nx));
        Same("nz", want["nz"], new JsNumber(t.Nz));
        Same("floor", want["floor"], new JsNumber(t.FloorY));
        var maps = (JsObject)want["maps"]!;
        Same("map h", maps["h"], new JsNumber(MapHash(t.H)));
        Same("map edge", maps["edge"], new JsNumber(MapHash(t.Edge)));
        Same("map pathD", maps["pathD"], new JsNumber(MapHash(t.PathD)));
        Same("map claimY", maps["claimY"], new JsNumber(MapHash(t.ClaimY)));
        Same("map shore", maps["shore"], new JsNumber(MapHash(t.Root.Shore)));
        var r = t.Root;
        var root = new JsObject().Set("rim", r.Rim).Set("R", r.R).Set("wall", r.Wall).Set("belly", r.Belly).Set("band", r.Band).Set("bottom", r.Bottom)
            .Set("tips", Spires(r.Tips)).Set("spurs", Spires(r.Spurs)).Set("lobes", Lobes(r.Lobes)).Set("boulders", Lobes(r.Boulders));
        Same("root", want["root"], root);
        Same("decor", want["decor"], g.Decor.ToJson());
        sw.Restart();
        var f = LevelGen.Bake(g);
        long bakeMs = sw.ElapsedMilliseconds;
        var wf = (JsObject)want["field"]!;
        Same("field", wf, new JsObject().Set("nx", f.Nx).Set("ny", f.Ny).Set("nz", f.Nz).Set("oy", f.Oy).Set("hash", f.Hash()));
        long meshMs = 0;
        if (want["mesh"] is JsArray wm)
        {
            sw.Restart();
            var meshes = Mesher.MeshField(f);
            meshMs = sw.ElapsedMilliseconds;
            var got = new JsArray(meshes.Select(m => (JsValue?)new JsObject().Set("ci", m.Chunk).Set("verts", m.Mesh.VertexCount).Set("tris", m.Mesh.Indices.Length / 3)
                .Set("p", Repo.FnvBytes(MemoryMarshal.AsBytes(m.Mesh.Positions.AsSpan()))).Set("n", Repo.FnvBytes(MemoryMarshal.AsBytes(m.Mesh.Normals.AsSpan())))
                .Set("m", Repo.FnvBytes(MemoryMarshal.AsBytes(m.Mesh.Mats.AsSpan()))).Set("i", Repo.FnvBytes(MemoryMarshal.AsBytes(m.Mesh.Indices.AsSpan())))));
            Same("mesh", wm, got);
        }
        var ms = (JsObject)want["ms"]!;
        output.WriteLine($"{name}: C# gen {genMs} ms, bake {bakeMs} ms, mesh {meshMs} ms; TS gen {ms["gen"]} ms, bake {ms["bake"]} ms, mesh {ms["mesh"]?.ToJsString() ?? "-"} ms");
        Assert.True(diffs.Count == 0, $"{name}: {diffs.Count} difference(s)\n" + string.Join("\n", diffs));
    }
}
