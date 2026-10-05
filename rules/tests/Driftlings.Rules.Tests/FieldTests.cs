using Driftlings.Field;

namespace Driftlings.Rules.Tests;

/// <summary>field's vitest cases, ported (packages/field/test/field.test.ts).</summary>
public class FieldTests
{
    private static DensityField Ball(bool parallel = true) =>
        Baker.Bake(new SdfScene((8, 8, 8), (x, y, z) => Sdf.Sphere(x, y, z, 4, 4, 4, 2.5), (_, _, _) => (int)Mat.Soil), parallel: parallel);

    [Fact]
    public void IsqrtMatchesFloorSqrt()
    {
        foreach (long n in new long[] { 0, 1, 2, 3, 4, 15, 16, 17, 99, 1000000, 123456789, 2147483647 }) Assert.Equal((long)Math.Floor(Math.Sqrt(n)), Fixed.Isqrt(n));
    }

    [Fact]
    public void TrigTableIsAUnitCircle()
    {
        for (int a = 0; a < 4096; a += 37) Assert.True(Math.Abs(Math.Sqrt((double)Fixed.Isin(a) * Fixed.Isin(a) + (double)Fixed.Icos(a) * Fixed.Icos(a)) - 16384) < 3);
    }

    [Fact]
    public void BakesASphereAndMeshesASmoothSurface()
    {
        var f = Ball();
        Assert.Equal(127, f.Get(16, 16, 16));
        Assert.Equal(-127, f.Get(0, 0, 0));
        var mesh = Mesher.MeshChunk(f.Extract(0));
        Assert.True(mesh.Indices.Length > 300);
        for (int i = 0; i < mesh.Positions.Length; i += 3)
        {
            double r = Math.Sqrt(Math.Pow(mesh.Positions[i] - 4, 2) + Math.Pow(mesh.Positions[i + 1] - 4, 2) + Math.Pow(mesh.Positions[i + 2] - 4, 2));
            Assert.True(Math.Abs(r - 2.5) < DensityField.CELL * 0.6);
        }
    }

    [Fact]
    public void ParallelBakeIsTheSerialBakeToTheByte()
    {
        var scene = new SdfScene((24, 20, 20), (x, y, z) => Math.Min(Sdf.Sphere(x, y, z, 12, 6, 10, 8), Sdf.Sphere(x, y, z, 5, -2, 6, 3)), (_, y, _) => y > 8 ? (int)Mat.Soil : (int)Mat.Stone, floor: -6, fineBelow: 2);
        var serial = Baker.Bake(scene, parallel: false);
        var par = Baker.Bake(scene);
        Assert.Equal(serial.Hash(), par.Hash());
        Assert.Equal(FieldBytes.Serialize(serial, false), FieldBytes.Serialize(par, false));
    }

    [Fact]
    public void ABakeInSharesPutBackTogetherIsTheWholeBake()
    {
        var scene = new SdfScene((24, 20, 20), (x, y, z) => Math.Min(Sdf.Sphere(x, y, z, 12, 6, 10, 8), Sdf.Sphere(x, y, z, 5, -2, 6, 3)), (_, y, _) => y > 8 ? (int)Mat.Soil : (int)Mat.Stone, floor: -6, fineBelow: 2);
        var whole = Baker.Bake(scene);
        foreach (int count in new[] { 2, 3, 5 })
        {
            var chunks = Enumerable.Range(0, count).SelectMany(index => Baker.SharedChunks(Baker.Bake(scene, new BakeShare(index, count)), new BakeShare(index, count))).ToList();
            Assert.Equal(whole.ChunkCount, chunks.Count);
            var joined = Baker.JoinShares((whole.Nx, whole.Ny, whole.Nz, whole.Oy), chunks);
            Assert.Equal(whole.Hash(), joined.Hash());
            Assert.Equal(FieldBytes.Serialize(whole, false), FieldBytes.Serialize(joined, false));
        }
    }

    [Fact]
    public void CarvingIsDeterministicAndMarksChunksDirty()
    {
        DensityField a = Ball(), b = Ball();
        Brushes.CarveSphere(a, 64 * Brushes.SUB / 4, 96 * Brushes.SUB / 4, 64 * Brushes.SUB / 4, 20);
        Brushes.CarveSphere(b, 64 * Brushes.SUB / 4, 96 * Brushes.SUB / 4, 64 * Brushes.SUB / 4, 20);
        Assert.Equal(a.Hash(), b.Hash());
        Assert.NotEmpty(a.TakeDirty());
        Assert.NotEqual(Ball().Hash(), a.Hash());
    }

    [Fact]
    public void StoresUniformChunksCompactly()
    {
        var f = new DensityField(96, 32, 32);
        f.Compact();
        Assert.Equal(-127, f.Get(50, 5, 5));
    }

    [Fact]
    public void RoundTripsABakedFieldByteIdentically()
    {
        var f = Baker.Bake(new SdfScene((12, 8, 12), (x, y, z) => Sdf.Sphere(x, y, z, 6, 3, 6, 3), (_, _, _) => (int)Mat.Soil));
        var g = FieldBytes.Deserialize(FieldBytes.Serialize(f));
        Assert.Equal(f.Hash(), g.Hash());
        Assert.Equal(f.Get(24, 12, 24), g.Get(24, 12, 24));
    }

    [Fact]
    public void KeepsAFieldThatStartsBelowZeroMeshingItInWorldUnits()
    {
        var f = Baker.Bake(new SdfScene((12, 4, 12), (x, y, z) => Sdf.Sphere(x, y, z, 6, -2, 6, 3), (_, _, _) => (int)Mat.Stone, floor: -6));
        Assert.Equal(-24, f.Oy);
        Assert.Equal(40, f.Ny);
        var g = FieldBytes.Deserialize(FieldBytes.Serialize(f));
        Assert.Equal(-24, g.Oy);
        Assert.Equal(f.Hash(), g.Hash());
        double lo = double.PositiveInfinity, hi = double.NegativeInfinity;
        foreach (var (_, m) in Mesher.MeshField(g))
            for (int i = 1; i < m.Positions.Length; i += 3)
            {
                lo = Math.Min(lo, m.Positions[i]);
                hi = Math.Max(hi, m.Positions[i]);
            }
        Assert.True(Math.Abs(lo - -5) < DensityField.CELL);
        Assert.True(Math.Abs(hi - 1) < DensityField.CELL);
    }

    [Fact]
    public void ReadsTheShippedBakedLevel()
    {
        var bytes = File.ReadAllBytes(Repo.P("packages", "levels3", "baked", "brookside-stroll.lrf"));
        var f = FieldBytes.Deserialize(bytes);
        Assert.True(f.Nx > 0 && f.Ny > 0 && f.Nz > 0);
        Assert.Equal(f.Hash(), FieldBytes.Deserialize(FieldBytes.Serialize(f)).Hash());
    }
}
