namespace Driftlings.Field;

/// <summary>
/// Integer SDF brushes (field's brushes.ts), in cell units scaled by 16 ("cell16": 1 cell = 16),
/// so carving and adding terrain in play is deterministic.
/// </summary>
public static class Brushes
{
    /// <summary>Sub-cell steps per cell.</summary>
    public const int SUB = 16;

    private static int ClampD(long v) => v < -127 ? -127 : v > 127 ? 127 : (int)v;

    /// <summary>Density a brush of signed distance <paramref name="sd16"/> (cell16, negative inside) imposes.</summary>
    private static int BrushDensity(long sd16) => ClampD(-sd16 * DensityField.DENSITY_PER_CELL / SUB);

    private static (int X0, int X1, int Y0, int Y1, int Z0, int Z1) Box(DensityField field, int cx, int cy, int cz, int r) => (
        Math.Max(0, ((cx - r) >> 4) - 2), Math.Min(field.Nx - 1, ((cx + r) >> 4) + 2),
        Math.Max(0, ((cy - r) >> 4) - 2), Math.Min(field.Ny - 1, ((cy + r) >> 4) + 2),
        Math.Max(0, ((cz - r) >> 4) - 2), Math.Min(field.Nz - 1, ((cz + r) >> 4) + 2));

    /// <summary>Carve a sphere (dig, bomb; <paramref name="smash"/>: a boulder, which also breaks crumble). Returns the cells changed.</summary>
    public static int CarveSphere(DensityField field, int cx, int cy, int cz, int r, int rough = 0, bool smash = false)
    {
        var b = Box(field, cx, cy, cz, r);
        int n = 0;
        for (int y = b.Y0; y <= b.Y1; y++)
            for (int z = b.Z0; z <= b.Z1; z++)
                for (int x = b.X0; x <= b.X1; x++)
                {
                    int m = field.MatAt(x, y, z);
                    if (smash ? DensityField.IsIndestructible(m) : DensityField.IsHard(m)) continue;
                    long dx = x * SUB + 8 - cx, dy = y * SUB + 8 - cy, dz = z * SUB + 8 - cz;
                    long sd = Fixed.Isqrt(dx * dx + dy * dy + dz * dz) - r;
                    if (rough != 0)
                    {
                        uint hsh = unchecked((uint)((int)((long)x * 73856093) ^ (int)((long)y * 19349663) ^ (int)((long)z * 83492791)));
                        sd += hsh % (uint)(rough * 2 + 1) - rough;
                    }
                    int old = field.Get(x, y, z);
                    int nd = Math.Min(old, -BrushDensity(sd));
                    if (nd != old)
                    {
                        field.Set(x, y, z, nd, nd < 0 ? (int)Mat.Air : m);
                        n++;
                    }
                }
        return n;
    }

    /// <summary>Add a sphere of material (builders, falling blocks).</summary>
    public static int AddSphere(DensityField field, int cx, int cy, int cz, int r, int mat)
    {
        var b = Box(field, cx, cy, cz, r);
        int n = 0;
        for (int y = b.Y0; y <= b.Y1; y++)
            for (int z = b.Z0; z <= b.Z1; z++)
                for (int x = b.X0; x <= b.X1; x++)
                {
                    long dx = x * SUB + 8 - cx, dy = y * SUB + 8 - cy, dz = z * SUB + 8 - cz;
                    long sd = Fixed.Isqrt(dx * dx + dy * dy + dz * dz) - r;
                    int old = field.Get(x, y, z);
                    int nd = Math.Max(old, BrushDensity(sd));
                    if (nd != old)
                    {
                        field.Set(x, y, z, nd, nd > 0 ? mat : field.MatAt(x, y, z));
                        n++;
                    }
                }
        return n;
    }

    private static long PlankSd(long dx, long dy, long dz, int fx, int fz, int halfLen, int halfW, int halfH)
    {
        long along = (dx * fx + dz * fz) / 16384;
        long side = (-dx * fz + dz * fx) / 16384;
        long qx = Math.Abs(along) - halfLen, qy = Math.Abs(dy) - halfH, qz = Math.Abs(side) - halfW;
        long ox = Math.Max(qx, 0), oy = Math.Max(qy, 0), oz = Math.Max(qz, 0);
        return Fixed.Isqrt(ox * ox + oy * oy + oz * oz) + Math.Min(Math.Max(Math.Max(qx, qy), qz), 0);
    }

    /// <summary>Add a box along heading (fx, fz) in Q14 (builder planks).</summary>
    public static int AddPlank(DensityField field, int cx, int cy, int cz, int fx, int fz, int halfLen, int halfW, int halfH, int mat = (int)Mat.Wood)
    {
        int r = Math.Max(halfLen, halfW) + halfH;
        var b = Box(field, cx, cy, cz, r);
        int n = 0;
        for (int y = b.Y0; y <= b.Y1; y++)
            for (int z = b.Z0; z <= b.Z1; z++)
                for (int x = b.X0; x <= b.X1; x++)
                {
                    long sd = PlankSd(x * SUB + 8 - cx, y * SUB + 8 - cy, z * SUB + 8 - cz, fx, fz, halfLen, halfW, halfH);
                    int old = field.Get(x, y, z);
                    int nd = Math.Max(old, BrushDensity(sd));
                    if (nd != old)
                    {
                        field.Set(x, y, z, nd, nd > 0 ? mat : field.MatAt(x, y, z));
                        n++;
                    }
                }
        return n;
    }

    /// <summary>Carve a box along heading (fx, fz) in Q14 (a flat-floored breach). <paramref name="smash"/> also breaks crumble.</summary>
    public static int CutPlank(DensityField field, int cx, int cy, int cz, int fx, int fz, int halfLen, int halfW, int halfH, bool smash = false)
    {
        int r = Math.Max(halfLen, halfW) + halfH;
        var b = Box(field, cx, cy, cz, r);
        int n = 0;
        for (int y = b.Y0; y <= b.Y1; y++)
            for (int z = b.Z0; z <= b.Z1; z++)
                for (int x = b.X0; x <= b.X1; x++)
                {
                    int m = field.MatAt(x, y, z);
                    if (smash ? DensityField.IsIndestructible(m) : DensityField.IsHard(m)) continue;
                    long sd = PlankSd(x * SUB + 8 - cx, y * SUB + 8 - cy, z * SUB + 8 - cz, fx, fz, halfLen, halfW, halfH);
                    int old = field.Get(x, y, z);
                    int nd = Math.Min(old, -BrushDensity(sd));
                    if (nd != old)
                    {
                        field.Set(x, y, z, nd, nd < 0 ? (int)Mat.Air : m);
                        n++;
                    }
                }
        return n;
    }
}
