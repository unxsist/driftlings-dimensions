using Driftlings.Js;

namespace Driftlings.Field;

/// <summary>One of <c>Count</c> shares of a bake: the chunk lines whose index is <c>Index</c> modulo <c>Count</c>.</summary>
public readonly record struct BakeShare(int Index, int Count);

/// <summary>A baked chunk as a share hands it over.</summary>
public sealed record BakedChunk(int I, sbyte[]? D, byte[]? M, int Fill, int FillMat);

/// <summary>
/// Baking an SDF scene into a density field (field's bake.ts). A coarse pass skips 4×4×4-cell
/// blocks far from any surface (and, below <see cref="ISdfScene.FineBelow"/>, 2×2×2 parts);
/// every cell comes out exactly as the TypeScript bakes it. The bake runs one chunk line (a row
/// of chunks along x) per task in parallel; each line's chunks are its own, so the result is
/// the same as a serial bake to the byte.
/// </summary>
public static class Baker
{
    private const double CELL = DensityField.CELL;

    /// <summary>Whether a share bakes the chunk line at chunk height <paramref name="cy"/> and depth <paramref name="cz"/>.</summary>
    public static bool SharesLine(BakeShare? share, int cy, int cz, int czs) => share is not { } s || (cy * czs + cz) % s.Count == s.Index;

    /// <summary>The field's dimensions for a scene: cells along x, y, z, and the first row's world cell.</summary>
    public static (int Nx, int Ny, int Nz, int Oy) Dimensions(ISdfScene scene)
    {
        int oy = (int)Math.Min(0, Math.Floor(scene.Floor / CELL));
        int nx = (int)Math.Ceiling(scene.Size.X / CELL), ny = (int)Math.Ceiling(scene.Size.Y / CELL) - oy, nz = (int)Math.Ceiling(scene.Size.Z / CELL);
        return (nx, ny, nz, oy);
    }

    /// <summary>Bake a scene (in parallel unless told not to; only <paramref name="share"/>'s lines if given).</summary>
    public static DensityField Bake(ISdfScene scene, BakeShare? share = null, bool parallel = true)
    {
        var (nx, ny, nz, oy) = Dimensions(scene);
        var f = new DensityField(nx, ny, nz, oy);
        var lines = new List<(int Cy, int Cz)>();
        for (int cy = 0; cy < f.Cy; cy++)
            for (int cz = 0; cz < f.Cz; cz++)
                if (SharesLine(share, cy, cz, f.Cz)) lines.Add((cy, cz));
        if (parallel) Parallel.ForEach(lines, l => BakeLine(scene, f, l.Cy, l.Cz));
        else foreach (var l in lines) BakeLine(scene, f, l.Cy, l.Cz);
        if (parallel) Parallel.For(0, f.ChunkCount, i => DensityField.CompactChunk(f.RawChunks()[i]));
        else f.Compact();
        return f;
    }

    private static void BakeLine(ISdfScene scene, DensityField f, int cy, int cz)
    {
        const int B = 4, H = 2;
        int nx = f.Nx, ny = f.Ny, nz = f.Nz, oy = f.Oy;
        double reach = Math.Sqrt(3) * (B / 2) * CELL + 2.5 * CELL;
        double reachH = Math.Sqrt(3) * (H / 2) * CELL + 2.5 * CELL;
        double fine = scene.FineBelow;
        void Cell(int x, int y, int z)
        {
            double wx = (x + 0.5) * CELL, wy = (y + oy + 0.5) * CELL, wz = (z + 0.5) * CELL;
            double sd = scene.Sdf(wx, wy, wz);
            double r = JsMath.Round((-sd / CELL) * DensityField.DENSITY_PER_CELL);
            if (double.IsNaN(r))
            {
                // NaN stores as 0 in an Int8Array, and isn't > -40: air.
                f.Put(x, y, z, 0, (int)Mat.Air);
                return;
            }
            int d = (int)Math.Max(-127, Math.Min(127, r));
            if (d == -127) return;
            f.Put(x, y, z, d, d > -40 ? scene.Material(wx, wy, wz) : (int)Mat.Air);
        }
        void Parts(int bx, int by, int bz)
        {
            for (int hy = by; hy < Math.Min(by + B, ny); hy += H)
                for (int hz = bz; hz < Math.Min(bz + B, nz); hz += H)
                    for (int hx = bx; hx < Math.Min(bx + B, nx); hx += H)
                    {
                        double ch = scene.Sdf((hx + H / 2) * CELL, (hy + oy + H / 2) * CELL, (hz + H / 2) * CELL);
                        if (ch > reachH) continue;
                        int solid = ch < -reachH ? scene.Material((hx + H / 2) * CELL, (hy + oy + H / 2) * CELL, (hz + H / 2) * CELL) : -1;
                        for (int y = hy; y < Math.Min(hy + H, ny); y++)
                            for (int z = hz; z < Math.Min(hz + H, nz); z++)
                                for (int x = hx; x < Math.Min(hx + H, nx); x++)
                                {
                                    if (solid >= 0) f.Put(x, y, z, 127, solid);
                                    else Cell(x, y, z);
                                }
                    }
        }
        int y0 = cy * DensityField.CHUNK, z0 = cz * DensityField.CHUNK;
        for (int by = y0; by < Math.Min(y0 + DensityField.CHUNK, ny); by += B)
            for (int bz = z0; bz < Math.Min(z0 + DensityField.CHUNK, nz); bz += B)
                for (int bx = 0; bx < nx; bx += B)
                {
                    double c = scene.Sdf((bx + B / 2) * CELL, (by + oy + B / 2) * CELL, (bz + B / 2) * CELL);
                    if (c > reach) continue;
                    bool solidBlock = c < -reach;
                    int mat = solidBlock ? scene.Material((bx + B / 2) * CELL, (by + oy + B / 2) * CELL, (bz + B / 2) * CELL) : 0;
                    if (!solidBlock && (by + oy + B) * CELL <= fine)
                    {
                        Parts(bx, by, bz);
                        continue;
                    }
                    for (int y = by; y < Math.Min(by + B, ny); y++)
                        for (int z = bz; z < Math.Min(bz + B, nz); z++)
                            for (int x = bx; x < Math.Min(bx + B, nx); x++)
                            {
                                if (solidBlock)
                                {
                                    f.Put(x, y, z, 127, mat);
                                    continue;
                                }
                                Cell(x, y, z);
                            }
                }
    }

    /// <summary>The chunks of <paramref name="f"/> that <paramref name="share"/> baked.</summary>
    public static List<BakedChunk> SharedChunks(DensityField f, BakeShare share)
    {
        var outList = new List<BakedChunk>();
        var raw = f.RawChunks();
        for (int i = 0; i < raw.Count; i++)
        {
            var (_, cy, cz) = f.ChunkCoords(i);
            var c = raw[i];
            if (SharesLine(share, cy, cz, f.Cz)) outList.Add(new BakedChunk(i, c.D, c.M, c.Fill, c.FillMat));
        }
        return outList;
    }

    /// <summary>A field put together from every share's chunks (the same as baking it whole).</summary>
    public static DensityField JoinShares((int Nx, int Ny, int Nz, int Oy) dims, IEnumerable<BakedChunk> chunks)
    {
        var f = new DensityField(dims.Nx, dims.Ny, dims.Nz, dims.Oy);
        foreach (var c in chunks) f.SetRawChunk(c.I, c.D, c.M, c.Fill, c.FillMat);
        f.TakeDirty();
        return f;
    }
}
