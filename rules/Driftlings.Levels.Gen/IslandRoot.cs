using Driftlings.Field;
using Driftlings.Js;
using Driftlings.Levels;

namespace Driftlings.Levels.Gen;

/// <summary>A cone hanging down (one of the points the root tapers to, or a small rock spur).</summary>
public sealed record Spire(double X, double Z, double Top, double Bottom, double R, double K, double Sway, double Phase);

/// <summary>A boulder bulging out of the rock (an ellipsoid).</summary>
public sealed record Lobe(double X, double Y, double Z, double Rx, double Ry, double Rz);

/// <summary>
/// The rock an island hangs from (levels3's root.ts): below the rim a cliff of layered stone,
/// then the rock tapers in, with ledges, boulders, cracks and spurs, to one or two points far
/// below. Its shape follows the island's outline and the level's seed.
/// </summary>
public sealed class IslandRoot
{
    private readonly float[] _h;
    private readonly int _nx, _nz;
    private readonly double _g;

    /// <summary>Distance in from the shore (world units) per map cell; 0 off the island.</summary>
    public readonly float[] Shore;
    /// <summary>World y of the root's top: just under the island's lowest land.</summary>
    public readonly double Rim;
    /// <summary>How far in from the shore the island's fattest spot is.</summary>
    public readonly double R;
    /// <summary>Depth below the rim where the cliff starts to taper in.</summary>
    public readonly double Wall;
    /// <summary>Depth below the rim where the root's belly closes.</summary>
    public readonly double Belly;
    private readonly double _pb;
    /// <summary>Strata band height.</summary>
    public readonly double Band;
    private readonly double _bulge;
    private readonly double _tilt0, _tilt1;
    private readonly double _crackSeed;
    /// <summary>The points the root tapers to.</summary>
    public readonly List<Spire> Tips = [];
    /// <summary>Small spurs hanging from the belly.</summary>
    public readonly List<Spire> Spurs = [];
    /// <summary>Boulders bulging from the root's sides.</summary>
    public readonly List<Lobe> Lobes = [];
    /// <summary>Boulders standing out of the cliffs under the rim.</summary>
    public readonly List<Lobe> Boulders = [];
    /// <summary>World y of the root's lowest point.</summary>
    public readonly double Bottom;

    private static double Smooth01(double a, double b, double x)
    {
        double t = Math.Max(0, Math.Min(1, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    }

    private static double SmaxK(double a, double b, double k) => -Sdf.Smin(-a, -b, k);

    /// <summary>The root under a land map (heights per cell, NaN off the island), seeded by name.</summary>
    public IslandRoot(float[] h, int nx, int nz, double g, string seed)
    {
        _h = h;
        _nx = nx;
        _nz = nz;
        _g = g;
        Shore = ShoreDistance(h, nx, nz, g);
        double r = 0, rim = double.PositiveInfinity;
        for (int k = 0; k < nx * nz; k++)
        {
            if (float.IsNaN(h[k])) continue;
            r = Math.Max(r, Shore[k]);
            if (Shore[k] > 1) rim = Math.Min(rim, h[k]);
        }
        R = Math.Max(r, 1);
        Rim = (double.IsFinite(rim) ? rim : 14) - 0.4;
        var rr = new Rng($"{seed}:root");
        Wall = 1.6 + rr.Next() * 1.2;
        Belly = Math.Max(11, Math.Min(22, R * (0.8 + rr.Next() * 0.25) + 6));
        _pb = 1.15 + rr.Next() * 0.35;
        Band = 2.4 + rr.Next() * 1.1;
        _bulge = 0.55 + rr.Next() * 0.35;
        _tilt0 = (rr.Next() - 0.5) * 0.12;
        _tilt1 = (rr.Next() - 0.5) * 0.12;
        _crackSeed = rr.Next() * 100;
        PlaceTips(rr);
        PlaceSpurs(rr);
        PlaceLobes(rr);
        PlaceBoulders(rr);
        double deepest = Belly;
        foreach (var b in Boulders) deepest = Math.Max(deepest, Rim - b.Y + b.Ry);
        foreach (var s in Tips.Concat(Spurs)) deepest = Math.Max(deepest, s.Bottom);
        Bottom = Rim - deepest;
    }

    /// <summary>Distance in from the shore at (x, z), smoothly between cells.</summary>
    public double ShoreAt(double x, double z)
    {
        double fx = Math.Max(0, Math.Min(_nx - 1.001, x / _g - 0.5)), fz = Math.Max(0, Math.Min(_nz - 1.001, z / _g - 0.5));
        double ix = Math.Floor(fx), iz = Math.Floor(fz), tx = fx - ix, tz = fz - iz;
        var s = Shore;
        int k = (int)iz * _nx + (int)ix;
        return (s[k] * (1 - tx) + s[k + 1] * tx) * (1 - tz) + (s[k + _nx] * (1 - tx) + s[k + _nx + 1] * tx) * tz;
    }

    private double Shrink(double t)
    {
        double u = Math.Max(0, Math.Min(1, (t - Wall) / (Belly - Wall)));
        return R * JsMath.Pow(u, _pb);
    }

    private double ShrinkRate(double t)
    {
        double u = Math.Max(0, Math.Min(1, (t - Wall) / (Belly - Wall)));
        return (R * _pb * JsMath.Pow(u, _pb - 1)) / (Belly - Wall);
    }

    private double BellyAt(double s) => Wall + (Belly - Wall) * JsMath.Pow(Math.Min(1, Math.Max(0, (s + 0.6) / R)), 1 / _pb);

    private (double Band, double Grad) Strata(double t, double below, double x, double z)
    {
        double ramp = Smooth01(1.5, 3, below);
        if (ramp <= 0) return (0, 0);
        double wob = (Sdf.Vnoise(x * 0.09, 5.5, z * 0.09) - 0.5) * 1.4;
        double ph = (t + _tilt0 * x + _tilt1 * z + wob) / Band;
        double f = ph - Math.Floor(ph);
        const double RISE = 0.22;
        double p = f < 1 - RISE ? Smooth01(0, 1 - RISE, f) : 1 - Smooth01(1 - RISE, 1, f);
        double toRise = Math.Min(Math.Abs(f - (1 - RISE / 2)), Math.Abs(f + RISE / 2)) * Band;
        double gLow = (_bulge * 1.5) / ((1 - RISE) * Band), gHigh = (_bulge * 1.5) / (RISE * Band);
        return (_bulge * p * ramp, (gLow + (gHigh - gLow) * (1 - Smooth01(1.4, 2.4, toRise))) * ramp + 0.1);
    }

    /// <summary>
    /// Signed distance to the island's rock below its land at (x, y, z): the rim's cliffs
    /// (<paramref name="top"/>: height over the land, <paramref name="e"/>: distance out from the
    /// shore, <paramref name="hTop"/>: the land's height) going down into the root.
    /// </summary>
    public double Sdf3(double x, double y, double z, double top, double e, double hTop)
    {
        double t = Rim - y;
        double below = hTop - y;
        double s = ShoreAt(x, z);
        var (band, gb) = Strata(t, below, x, z);
        double wall = SmaxK(top, e + band, 0.7) / Math.Sqrt(1 + gb * gb);
        double gs = ShrinkRate(t + 1.6);
        double d = (Shrink(t) + band - s - 0.6) / Math.Sqrt(1 + (gs + gb) * (gs + gb));
        foreach (var p in Tips) d = Sdf.Smin(d, SpireSdf(p, x, t, z, band), 3);
        foreach (var p in Spurs)
        {
            double dx = x - p.X, dz = z - p.Z, reach = p.R + p.Sway + 3;
            if (dx * dx + dz * dz > reach * reach || t < p.Top - 3 || t > p.Bottom + 3) continue;
            d = Sdf.Smin(d, SpireSdf(p, x, t, z, band), 1.1);
        }
        foreach (var l in Lobes)
        {
            double dx = x - l.X, dy = y - l.Y, dz = z - l.Z, reach = JsMath.Max(l.Rx, l.Ry, l.Rz) + 2.5;
            if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
            d = Sdf.Smin(d, Sdf.Ellipsoid(x, y, z, l.X, l.Y, l.Z, l.Rx, l.Ry, l.Rz) + band * 0.5, 1.3);
        }
        double deep = Smooth01(1.5, 4, below);
        double lump = deep > 0 ? (Sdf.Fbm(x * 0.11, y * 0.11 + 40, z * 0.11, 2) - 0.3) * 2.2 * deep * (1 - 0.7 * Smooth01(Belly * 0.6, Belly + 4, t)) : 0;
        d = Math.Max(wall + Math.Max(0, lump), d + lump);
        double where = deep > 0 ? Smooth01(0.5, 0.62, Sdf.Vnoise(x * 0.06 + _crackSeed, 2.5, z * 0.06)) * deep : 0;
        if (where > 0)
        {
            double c = Math.Abs(Sdf.Vnoise(x * 0.17, 7.3 + _crackSeed, z * 0.17) - 0.5);
            if (c < 0.24) d = (d + 0.75 * where * (1 - Smooth01(0, 0.12, c))) / (1 + 1.3 * where * (1 - Smooth01(0.12, 0.24, c)));
        }
        return d;
    }

    private static double SpireSdf(Spire p, double x, double t, double z, double band)
    {
        double ax = p.X + JsMath.Sin(t * 0.21 + p.Phase) * p.Sway, az = p.Z + JsMath.Cos(t * 0.17 + p.Phase) * p.Sway;
        double rho = JsMath.Hypot(x - ax, z - az);
        if (t > p.Bottom) return JsMath.Hypot(rho, t - p.Bottom);
        double len = p.Bottom - p.Top;
        double v = Math.Max(0, (t - p.Top) / len);
        double r = p.R * JsMath.Pow(1 - v, p.K);
        double g = (p.R * p.K) / len + p.Sway * 0.21 + 0.5;
        return Math.Max((rho - r + band * (r / p.R)) / Math.Sqrt(1 + g * g), p.Top - 2 - t);
    }

    private float ShoreOr(long k) => k >= 0 && k < Shore.Length ? Shore[k] : float.NaN;

    private void PlaceTips(Rng rr)
    {
        var peaks = new List<(double X, double Z, double S)>();
        for (int iz = 2; iz < _nz - 2; iz += 2)
            for (int ix = 2; ix < _nx - 2; ix += 2)
            {
                double s = Shore[iz * _nx + ix];
                if (s < R * 0.5) continue;
                bool top = true;
                for (int dz = -4; dz <= 4 && top; dz += 2)
                    for (int dx = -4; dx <= 4; dx += 2)
                        if (ShoreOr((long)(iz + dz) * _nx + ix + dx) > s)
                        {
                            top = false;
                            break;
                        }
                if (top) peaks.Add(((ix + 0.5) * _g, (iz + 0.5) * _g, s));
            }
        peaks = JsMath.StableSorted(peaks, (a, b) => Math.Sign(b.S - a.S));
        int want = 1 + (R > 7 ? 1 : 0) + (R > 12 && rr.Next() < 0.4 ? 1 : 0);
        foreach (var (x, z, s) in peaks)
        {
            if (Tips.Count >= want) break;
            if (Tips.Count > 0 && s < R * 0.62) break;
            if (Tips.Any(p => JsMath.Hypot(p.X - x, p.Z - z) < Math.Max(10, R * 1.3))) continue;
            bool first = Tips.Count == 0;
            double k = s / R;
            double jx = (rr.Next() - 0.5) * s * 0.5, jz = (rr.Next() - 0.5) * s * 0.5;
            double top = Wall + (Belly - Wall) * (first ? 0.35 : 0.5);
            double bottom = BellyAt(s) + Math.Max(5, Math.Min(13, R * 0.6 + 3)) * (first ? 1 : 0.6 + rr.Next() * 0.25) * k;
            double r = Math.Max(2.2, Math.Min(8, s * (first ? 0.62 : 0.5)));
            double kk = 1.1 + rr.Next() * 0.35;
            double sway = 0.6 + rr.Next() * 1.2;
            double phase = rr.Next() * 6.28;
            Tips.Add(new Spire(x + jx, z + jz, top, bottom, r, kk, sway, phase));
        }
    }

    private void PlaceSpurs(Rng rr)
    {
        int want = (int)JsMath.Round(Math.Max(4, Math.Min(14, R * 0.75)));
        for (int tries = 0; Spurs.Count < want && tries < want * 60; tries++)
        {
            int k = (int)Math.Floor(rr.Next() * Shore.Length);
            double s = Shore[k];
            if (s < Math.Max(2.2, R * 0.22) || s > R * 0.88) continue;
            double x = ((k % _nx) + rr.Next()) * _g, z = (Math.Floor((double)k / _nx) + rr.Next()) * _g;
            if (Tips.Any(p => JsMath.Hypot(p.X - x, p.Z - z) < p.R + 1.5)) continue;
            if (Spurs.Any(p => JsMath.Hypot(p.X - x, p.Z - z) < 3)) continue;
            double r = 0.5 + rr.Next() * 0.9 * Math.Min(1.4, R / 10);
            double under = BellyAt(s);
            double bottom = under + 1.8 + rr.Next() * 4.5 * Math.Min(1.4, R / 10);
            double kk = 1.05 + rr.Next() * 0.5;
            double sway = 0.2 + rr.Next() * 0.4;
            double phase = rr.Next() * 6.28;
            Spurs.Add(new Spire(x, z, under - 1.4, bottom, r, kk, sway, phase));
        }
    }

    /// <summary>Distance to the boulders under the rim (far: a cheap bound).</summary>
    public double BoulderSdf(double x, double y, double z)
    {
        double d = 99;
        foreach (var b in Boulders)
        {
            double dx = x - b.X, dy = y - b.Y, dz = z - b.Z, reach = JsMath.Max(b.Rx, b.Ry, b.Rz) + 2.5;
            if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
            d = Math.Min(d, Sdf.Ellipsoid(x, y, z, b.X, b.Y, b.Z, b.Rx, b.Ry, b.Rz) + (Sdf.Fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.37) * 0.9);
        }
        return d;
    }

    private void PlaceBoulders(Rng rr)
    {
        int want = (int)JsMath.Round(Math.Max(5, Math.Min(18, R * 1.2)));
        for (int tries = 0; Boulders.Count < want && tries < want * 80; tries++)
        {
            int k = (int)Math.Floor(rr.Next() * Shore.Length);
            double s = Shore[k];
            if (s < 0.3 || s > 1.4) continue;
            double land = _h[k];
            double r = (0.9 + rr.Next() * 1.3) * Math.Min(1.3, Math.Max(0.8, R / 11));
            double ry = r * (0.45 + rr.Next() * 0.25);
            double y = Rim - (Wall * 0.6 + rr.Next() * (Wall + 3));
            if (y + ry > land - 2.3) continue;
            double x = ((k % _nx) + 0.5) * _g, z = (Math.Floor((double)k / _nx) + 0.5) * _g;
            if (Boulders.Any(b => JsMath.Hypot(b.X - x, b.Z - z, b.Y - y) < b.Rx + r * 0.8)) continue;
            double rx = r * (0.8 + rr.Next() * 0.6);
            double rz = r * (0.8 + rr.Next() * 0.6);
            Boulders.Add(new Lobe(x, y, z, rx, ry, rz));
        }
    }

    private void PlaceLobes(Rng rr)
    {
        int want = (int)JsMath.Round(Math.Max(5, Math.Min(18, R * 1.1)));
        for (int tries = 0; Lobes.Count < want && tries < want * 80; tries++)
        {
            double t = Wall + 1 + rr.Next() * (Belly - Wall) * 0.75;
            double at = Shrink(t) + 0.6;
            int k = (int)Math.Floor(rr.Next() * Shore.Length);
            double s = Shore[k];
            double r = (1.4 + rr.Next() * 1.8) * Math.Min(1.5, Math.Max(0.7, R / 11));
            if (Math.Abs(s - at) > 0.35 || s < r + 0.4) continue;
            double x = ((k % _nx) + 0.5) * _g, z = (Math.Floor((double)k / _nx) + 0.5) * _g;
            if (Lobes.Any(l => JsMath.Hypot(l.X - x, l.Z - z, l.Y - (Rim - t)) < l.Rx + r)) continue;
            double rx = r * (0.9 + rr.Next() * 0.4);
            double ry = r * (0.6 + rr.Next() * 0.3);
            double rz = r * (0.9 + rr.Next() * 0.4);
            Lobes.Add(new Lobe(x, Rim - t, z, rx, ry, rz));
        }
    }

    /// <summary>
    /// Distance in from the shore for every cell of the land map (exact Euclidean distance to the
    /// nearest cell off the island, in world units; 0 off it). Felzenszwalb's two-pass transform.
    /// </summary>
    private static float[] ShoreDistance(float[] h, int nx, int nz, double g)
    {
        const double INF = 1e12;
        int W = nx + 2, H = nz + 2;
        var f = new double[W * H];
        for (int iz = 0; iz < H; iz++)
            for (int ix = 0; ix < W; ix++)
            {
                bool land = ix > 0 && iz > 0 && ix <= nx && iz <= nz && !float.IsNaN(h[(iz - 1) * nx + ix - 1]);
                f[iz * W + ix] = land ? INF : 0;
            }
        int n = Math.Max(W, H);
        var line = new double[n];
        var outv = new double[n];
        var v = new int[n];
        var zz = new double[n + 1];
        void Pass(int len, Func<int, double> get, Action<int, double> set)
        {
            for (int i = 0; i < len; i++) line[i] = get(i);
            int k = 0;
            v[0] = 0;
            zz[0] = double.NegativeInfinity;
            zz[1] = double.PositiveInfinity;
            for (int q = 1; q < len; q++)
            {
                double s = (line[q] + (double)q * q - (line[v[k]] + (double)v[k] * v[k])) / (2 * q - 2 * v[k]);
                while (s <= zz[k])
                {
                    k--;
                    s = (line[q] + (double)q * q - (line[v[k]] + (double)v[k] * v[k])) / (2 * q - 2 * v[k]);
                }
                k++;
                v[k] = q;
                zz[k] = s;
                zz[k + 1] = double.PositiveInfinity;
            }
            k = 0;
            for (int q = 0; q < len; q++)
            {
                while (zz[k + 1] < q) k++;
                outv[q] = (double)(q - v[k]) * (q - v[k]) + line[v[k]];
            }
            for (int i = 0; i < len; i++) set(i, outv[i]);
        }
        for (int iz = 0; iz < H; iz++)
        {
            int row = iz;
            Pass(W, i => f[row * W + i], (i, d) => f[row * W + i] = d);
        }
        for (int ix = 0; ix < W; ix++)
        {
            int col = ix;
            Pass(H, i => f[i * W + col], (i, d) => f[i * W + col] = d);
        }
        var shore = new float[nx * nz];
        for (int iz = 0; iz < nz; iz++)
            for (int ix = 0; ix < nx; ix++)
            {
                double d = f[(iz + 1) * W + ix + 1];
                shore[iz * nx + ix] = d > 0 ? (float)Math.Max(0, Math.Sqrt(d) * g - g / 2) : 0;
            }
        return shore;
    }
}
