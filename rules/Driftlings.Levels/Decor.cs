using Driftlings.Js;

namespace Driftlings.Levels;

/// <summary>
/// A seeded random stream (levels3's <c>rngOf</c>: FNV-1a of the seed text, then mulberry32), so a
/// level always grows the same scenery.
/// </summary>
public sealed class Rng
{
    private uint _a;

    /// <summary>A stream seeded by text (UTF-16 code units, as JavaScript's <c>charCodeAt</c>).</summary>
    public Rng(string seed)
    {
        int h = unchecked((int)2166136261);
        for (int k = 0; k < seed.Length; k++) h = JsMath.Imul(h ^ seed[k], 16777619);
        _a = unchecked((uint)h);
    }

    /// <summary>The next number in [0, 1).</summary>
    public double Next()
    {
        _a = unchecked(_a + 0x6d2b79f5);
        int t = unchecked((int)_a);
        t = JsMath.Imul(t ^ JsMath.Shr(t, 15), t | 1);
        t ^= unchecked(t + JsMath.Imul(t ^ JsMath.Shr(t, 7), t | 61));
        return unchecked((uint)(t ^ JsMath.Shr(t, 14))) / 4294967296.0;
    }
}

/// <summary>What scenery placement needs to know about the island (the terrain generator's maps).</summary>
public interface ITerrainMaps
{
    /// <summary>The island's bounds (world units): x, y, z.</summary>
    (int X, int Y, int Z) Size { get; }

    /// <summary>Distance to the island's edge (negative inside).</summary>
    double EdgeAt(double x, double z);

    /// <summary>Distance to the nearest ground path.</summary>
    double PathDist(double x, double z);

    /// <summary>Land height at (x, z), smoothly within a tier (NaN off the island).</summary>
    double HeightAt(double x, double z);

    /// <summary>The water surface height along a brook.</summary>
    double WaterLevel(double x, double z);
}

/// <summary>A tree: where, how tall, its turn and its seed.</summary>
public readonly record struct DecorTree(double X, double Z, double Height, double Rot, int Seed);

/// <summary>A rock: where and how big.</summary>
public readonly record struct DecorRock(double X, double Z, double Scale);

/// <summary>A mushroom cluster: where and how many.</summary>
public readonly record struct DecorMushrooms(double X, double Z, int Count);

/// <summary>
/// Where the scenery goes (levels3's <c>Decor</c>): placed by the level's own seed, so a level
/// always looks the same.
/// </summary>
public sealed class Decor
{
    /// <summary>Trees.</summary>
    public List<DecorTree> Trees { get; } = [];

    /// <summary>Rocks.</summary>
    public List<DecorRock> Rocks { get; } = [];

    /// <summary>Mushroom clusters.</summary>
    public List<DecorMushrooms> Mushrooms { get; } = [];

    /// <summary>Lantern posts at junctions and ends: x, y, z.</summary>
    public List<(double X, double Y, double Z)> Lanterns { get; } = [];

    /// <summary>Brooks: water surface points (x, y, z), spilling off the island at their ends.</summary>
    public List<List<(double X, double Y, double Z)>> Brooks { get; } = [];

    /// <summary>Footprint ellipse (fireflies, birds): centre and radii.</summary>
    public (double Cx, double Cz, double Rx, double Rz) Island { get; set; }

    /// <summary>As JSON, the way the TypeScript writes it.</summary>
    public JsObject ToJson()
    {
        static JsArray Nums(params double[] xs) => JsArray.OfNumbers(xs);
        return new JsObject()
            .Set("trees", new JsArray(Trees.Select(t => (JsValue?)Nums(t.X, t.Z, t.Height, t.Rot, t.Seed))))
            .Set("rocks", new JsArray(Rocks.Select(r => (JsValue?)Nums(r.X, r.Z, r.Scale))))
            .Set("mushrooms", new JsArray(Mushrooms.Select(m => (JsValue?)Nums(m.X, m.Z, m.Count))))
            .Set("lanterns", new JsArray(Lanterns.Select(l => (JsValue?)Nums(l.X, l.Y, l.Z))))
            .Set("brooks", new JsArray(Brooks.Select(b => (JsValue?)new JsArray(b.Select(p => (JsValue?)Nums(p.X, p.Y, p.Z))))))
            .Set("island", new JsObject().Set("cx", Island.Cx).Set("cz", Island.Cz).Set("rx", Island.Rx).Set("rz", Island.Rz));
    }
}

/// <summary>Placing a level's scenery (levels3's decor.ts).</summary>
public static class DecorPlacer
{
    /// <summary>Place trees, rocks, mushrooms, lanterns and brooks on a compiled level's island.</summary>
    public static Decor PlaceDecor(Compiled c, ITerrainMaps t)
    {
        var rr = new Rng(c.Spec.Id);
        var (W, _, D) = t.Size;
        long land = 0;
        double sx = 0, sz = 0, x0 = W, x1 = 0, z0 = D, z1 = 0;
        for (int z = 0; z < D; z += 1)
            for (int x = 0; x < W; x += 1)
                if (t.EdgeAt(x, z) < 0)
                {
                    land++;
                    sx += x;
                    sz += z;
                    x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); z0 = Math.Min(z0, z); z1 = Math.Max(z1, z);
                }
        var decor = new Decor { Island = (sx / Math.Max(1, land), sz / Math.Max(1, land), (x1 - x0) / 2, (z1 - z0) / 2) };
        bool Ok(double x, double z, double fromPath, double fromEdge) => t.EdgeAt(x, z) < -fromEdge && t.PathDist(x, z) > fromPath;
        bool NodeNear(double x, double z, double r) => c.NodePos.Any(p => JsMath.Hypot(p.X - x, p.Z - z) < r);

        var decorSpec = c.Spec.Decor;
        string? autoS = decorSpec?["auto"]?.AsString;
        double auto = autoS == "none" ? 0 : autoS == "light" ? 0.4 : 1;
        var trees = decor.Trees;
        if (decorSpec?["bigTrees"] is JsArray big)
        {
            foreach (var bt in big.Items)
            {
                var a = (JsArray)bt!;
                trees.Add(new DecorTree(a[0].Num(), a[1].Num(), a[2].Num(), rr.Next() * 6.28, trees.Count + 1));
            }
        }
        double want = decorSpec?["trees"] is JsNumber tw ? tw.Value : JsMath.Round((land / 160.0) * auto);
        bool Flat(double x, double z)
        {
            double h = t.HeightAt(x, z);
            foreach (var (dx, dz) in new (int, int)[] { (2, 0), (-2, 0), (0, 2), (0, -2) })
                if (!(Math.Abs(t.HeightAt(x + dx, z + dz) - h) < 1.2)) return false;
            return true;
        }
        for (int tries = 0; trees.Count < want && tries < want * 80; tries++)
        {
            double x = rr.Next() * W, z = rr.Next() * D;
            if (!Ok(x, z, 4.2, 1.5) || NodeNear(x, z, 4) || !Flat(x, z)) continue;
            if (trees.Any(q => JsMath.Hypot(q.X - x, q.Z - z) < 6)) continue;
            trees.Add(new DecorTree(x, z, 4.8 + rr.Next() * 4.5, rr.Next() * 6.28, trees.Count + 1));
        }
        var rocks = decor.Rocks;
        for (int tries = 0; rocks.Count < (land / 30.0) * auto && tries < 4000; tries++)
        {
            double x = rr.Next() * W, z = rr.Next() * D;
            if (!Ok(x, z, 1.4, 0.3)) continue;
            double e = t.EdgeAt(x, z);
            if (e < -3.5 && rr.Next() < 0.6) continue;
            rocks.Add(new DecorRock(x, z, 0.25 + rr.Next() * 0.55));
        }
        var mushrooms = decor.Mushrooms;
        double mwant = decorSpec?["mushrooms"] is JsNumber mw ? mw.Value : auto != 0 ? Math.Max(2, JsMath.Round((land / 400.0) * auto)) : 0;
        for (int tries = 0; mushrooms.Count < mwant && tries < 2000; tries++)
        {
            int ti = (int)Math.Floor(rr.Next() * trees.Count);
            DecorTree? tr = ti < trees.Count ? trees[ti] : null;
            double x = tr is { } t1 ? t1.X + (rr.Next() - 0.5) * 4 : rr.Next() * W;
            double z = tr is { } t2 ? t2.Z + (rr.Next() - 0.5) * 4 : rr.Next() * D;
            if (!Ok(x, z, 1.6, 0.8)) continue;
            mushrooms.Add(new DecorMushrooms(x, z, 3 + (int)Math.Floor(rr.Next() * 4)));
        }
        var degree = new int[c.NodePos.Length];
        foreach (var e in c.Level.Edges)
        {
            degree[e.A]++;
            degree[e.B]++;
        }
        for (int k = 0; k < c.NodePos.Length; k++)
        {
            var p = c.NodePos[k];
            var s = c.Spec.Node(c.NodeNames[k]);
            if (!(degree[k] >= 3 || s.Lantern || s.Exit)) continue;
            for (double a = 0; a < 6.28; a += 0.7)
            {
                double x = p.X + JsMath.Cos(a) * 1.5, z = p.Z + JsMath.Sin(a) * 1.5;
                if (t.PathDist(x, z) > 1 && t.EdgeAt(x, z) < -0.6)
                {
                    decor.Lanterns.Add((x, t.HeightAt(x, z), z));
                    break;
                }
            }
        }
        foreach (var b in c.Spec.Brooks)
            decor.Brooks.Add(b.Select(q => (q.X, t.WaterLevel(q.X, q.Z), q.Z)).Where(q => !double.IsNaN(q.Item2)).ToList());
        return decor;
    }
}
