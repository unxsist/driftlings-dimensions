using Driftlings.Field;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Levels.Gen;

/// <summary>
/// The island around a level's paths (levels3's terrain.ts). A quarter-unit 2D map gives every
/// spot the height of the path it belongs to; where tiers meet, the higher ends in a cliff. Away
/// from the paths the land rolls gently, and below hangs a deep root of layered rock
/// (<see cref="IslandRoot"/>). Then the level's features are shaped in: chasms under bridges, rock
/// over tunnels, crumbly walls for bombs, caves, brook channels. The maps are float32, as in
/// TypeScript, and every formula is evaluated in the same order, so the bake matches.
/// </summary>
public sealed class TerrainGen : ITerrainMaps, ISdfScene
{
    /// <summary>Grid cell size (world units) for the generator's maps.</summary>
    public const double G = 0.25;

    private static bool Ground(EdgeKind k) => k is EdgeKind.Walk or EdgeKind.Tunnel or EdgeKind.Blast or EdgeKind.Cart or EdgeKind.Gate or EdgeKind.Door;

    /// <summary>The level.</summary>
    public readonly Compiled C;
    /// <summary>The island's bounds (world units).</summary>
    public readonly (int X, int Y, int Z) SizeI;
    /// <summary>Map size in cells.</summary>
    public readonly int Nx, Nz;
    /// <summary>Height of the land (world y) per cell; NaN outside the island.</summary>
    public readonly float[] H;
    /// <summary>Signed distance to the island's edge (negative inside).</summary>
    public readonly float[] Edge;
    /// <summary>Distance to the nearest ground path's centre line.</summary>
    public readonly float[] PathD;
    /// <summary>The height of the path whose own width a cell is in (NaN: none).</summary>
    public readonly float[] ClaimY;
    /// <summary>The rock the island hangs from.</summary>
    public readonly IslandRoot Root;
    /// <summary>World y where the baked field starts (under the root's lowest point; whole chunks).</summary>
    public readonly double FloorY;

    private sealed record Chasm(double Ax, double Az, double Bx, double Bz, double Half);
    private sealed record Cave(V3[] Pts, double R);
    private sealed record Mound(V3 A, V3 B, double R);
    private sealed record Wall(V3 C, double Dx, double Dz, double Half);
    private sealed record Brook((double X, double Z)[] Pts, double W);
    private sealed record Shaft(V3 A, V3 B);
    private sealed record Portal((V3 P, V3 Q)[] Segs, V3 At, double Dx, double Dz, Mound Mound);

    private readonly List<Chasm> _chasms = [];
    private readonly List<Cave> _caves = [];
    private readonly List<Mound> _mounds = [];
    private readonly List<Wall> _walls = [];
    private readonly List<Brook> _brooks = [];
    private readonly List<Shaft> _shafts = [];
    private readonly List<Portal> _portals = [];

    /// <summary>Grow the island for a compiled level.</summary>
    public TerrainGen(Compiled c)
    {
        C = c;
        double x1 = 0, z1 = 0, y1 = 0;
        foreach (var e in c.Edges)
            foreach (var p in e.Pts)
            {
                x1 = Math.Max(x1, p.X);
                z1 = Math.Max(z1, p.Z);
                y1 = Math.Max(y1, p.Y);
            }
        foreach (var l in c.Spec.Lands)
        {
            x1 = Math.Max(x1, l.X + l.R);
            z1 = Math.Max(z1, l.Z + l.R);
        }
        SizeI = ((int)Math.Ceiling(x1 + 10), (int)Math.Ceiling(y1 + 9), (int)Math.Ceiling(z1 + 10));
        Nx = (int)JsMath.Round(SizeI.X / G);
        Nz = (int)JsMath.Round(SizeI.Z / G);
        int n = Nx * Nz;
        H = new float[n];
        Array.Fill(H, float.NaN);
        Edge = new float[n];
        Array.Fill(Edge, 99f);
        PathD = new float[n];
        Array.Fill(PathD, 99f);
        ClaimY = new float[n];
        Array.Fill(ClaimY, float.NaN);
        BuildMaps();
        Root = new IslandRoot(H, Nx, Nz, G, c.Spec.SeedName);
        FloorY = Math.Min(0, Math.Floor((Root.Bottom - 2) / 8) * 8);
        BuildFeatures();
    }

    private static double Smooth01(double a, double b, double x)
    {
        double t = Math.Max(0, Math.Min(1, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    }

    // ─── The 2D maps ───────────────────────────────────────────────────────────

    private readonly record struct Sample(double X, double Z, double Y, double Reach, double Half, bool Path);

    private void BuildMaps()
    {
        var samples = new List<Sample>();
        foreach (var e in C.Edges)
        {
            if (!Ground(e.Kind) || e.Cave) continue;
            for (int k = 0; k < e.Pts.Length; k += 2)
            {
                var p = e.Pts[k];
                samples.Add(new Sample(p.X, p.Z, p.Y, e.Width / 2 + e.Margin, e.Width / 2, true));
            }
        }
        for (int k = 0; k < C.NodePos.Length; k++)
        {
            var p = C.NodePos[k];
            string name = C.NodeNames[k];
            var spec = C.Spec.Node(name);
            if (spec.Void) continue;
            samples.Add(new Sample(p.X, p.Z, p.Y, 2.2, 0.8, true));
            if (spec.Entrance || spec.Exit)
            {
                var e = C.Edges.FirstOrDefault(g => g.From == name || g.To == name);
                if (e is null) continue;
                var q = e.From == name ? e.Pts[Math.Min(4, e.Pts.Length - 1)] : e.Pts[Math.Max(0, e.Pts.Length - 5)];
                double dx = p.X - q.X, dz = p.Z - q.Z, l = JsMath.Hypot(dx, dz);
                if (l == 0 || double.IsNaN(l)) l = 1;
                double back = spec.Exit ? 2.6 : 1.4, r = spec.Exit ? 5 : 3.2;
                foreach (double f in new[] { 0.3, 1 }) samples.Add(new Sample(p.X + (dx / l) * back * f, p.Z + (dz / l) * back * f, p.Y, r, 0, false));
            }
        }
        foreach (var l in C.Spec.Lands)
        {
            for (double a = 0; a < Math.PI * 2; a += 0.5)
                foreach (double f in new[] { 0, 0.5 })
                    samples.Add(new Sample(l.X + JsMath.Cos(a) * l.R * f, l.Z + JsMath.Sin(a) * l.R * f, LevelSpec.BASE_Y + l.H, l.R * (1 - f) + 1.5, 0, false));
        }
        const int B = 2;
        int bw = (int)Math.Ceiling(SizeI.X / (double)B) + 1, bh = (int)Math.Ceiling(SizeI.Z / (double)B) + 1;
        var buckets = new List<Sample>[bw * bh];
        for (int i = 0; i < buckets.Length; i++) buckets[i] = [];
        double maxReach = 0;
        foreach (var s in samples)
        {
            double bi = Math.Floor(s.Z / B) * bw + Math.Floor(s.X / B);
            if (bi >= 0 && bi < buckets.Length) buckets[(int)bi].Add(s);
            maxReach = Math.Max(maxReach, s.Reach);
        }
        var bucketArr = buckets.Select(b => b.ToArray()).ToArray();
        int R = (int)Math.Ceiling((maxReach * 1.3 + 1) / B);
        Parallel.For(0, Nz, iz =>
        {
            double z = (iz + 0.5) * G;
            for (int ix = 0; ix < Nx; ix++)
            {
                double x = (ix + 0.5) * G;
                int bx = (int)Math.Floor(x / B), bz = (int)Math.Floor(z / B);
                double wob = 1 + (Sdf.Fbm(x * 0.12, 0, z * 0.12, 3) - 0.5) * 0.55;
                double best = double.PositiveInfinity, by = 0, pd = 99;
                double claim = double.PositiveInfinity, cy = 0;
                for (int dz = -R; dz <= R; dz++)
                {
                    int row = bz + dz;
                    if (row < 0 || row >= bh) continue;
                    for (int dx = -R; dx <= R; dx++)
                    {
                        int col = bx + dx;
                        if (col < 0 || col >= bw) continue;
                        foreach (var s in bucketArr[row * bw + col])
                        {
                            double d = JsMath.Hypot(x - s.X, z - s.Z);
                            double score = d - Math.Max(s.Half + 0.4, s.Reach * wob);
                            if (score < best)
                            {
                                best = score;
                                by = s.Y;
                            }
                            if (s.Path && d < pd) pd = d;
                            if (s.Path && s.Half > 0 && d < s.Half + 0.3 && d < claim)
                            {
                                claim = d;
                                cy = s.Y;
                            }
                        }
                    }
                }
                if (claim < double.PositiveInfinity)
                {
                    by = cy;
                    best = Math.Min(best, claim - 1.1);
                }
                int k = iz * Nx + ix;
                Edge[k] = (float)best;
                PathD[k] = (float)pd;
                if (best < 0) H[k] = (float)by;
                if (claim < double.PositiveInfinity) ClaimY[k] = (float)cy;
            }
        });
        CarveWater();
        Parallel.For(0, Nz, iz =>
        {
            for (int ix = 0; ix < Nx; ix++)
            {
                int k = iz * Nx + ix;
                if (float.IsNaN(H[k])) continue;
                double x = (ix + 0.5) * G, z = (iz + 0.5) * G;
                double away = Smooth01(1.2, 5, PathD[k]);
                H[k] = (float)(H[k] + ((Sdf.Fbm(x * 0.07, 3, z * 0.07, 3) - 0.42) * 1.9 + (Sdf.Fbm(x * 0.2, 9, z * 0.2, 2) - 0.5) * 0.4) * away);
            }
        });
    }

    /// <summary>Sandbars and lagoons (Coral Cove): the ground sinks to their paths, sloping back up beside them.</summary>
    private void CarveWater()
    {
        const double FALL = 1.4;
        foreach (var e in C.Edges)
        {
            if (e.Link != EdgeKind.Tide && e.Link != EdgeKind.Lagoon) continue;
            double half = e.Width / 2, r = half + FALL;
            for (int k = 0; k + 1 < e.Pts.Length; k++)
            {
                V3 a = e.Pts[k], b = e.Pts[k + 1];
                double vx = b.X - a.X, vz = b.Z - a.Z, vv = vx * vx + vz * vz;
                if (vv == 0 || double.IsNaN(vv)) vv = 1;
                int ix0 = (int)Math.Max(0, Math.Floor((Math.Min(a.X, b.X) - r) / G)), ix1 = (int)Math.Min(Nx - 1, Math.Ceiling((Math.Max(a.X, b.X) + r) / G));
                int iz0 = (int)Math.Max(0, Math.Floor((Math.Min(a.Z, b.Z) - r) / G)), iz1 = (int)Math.Min(Nz - 1, Math.Ceiling((Math.Max(a.Z, b.Z) + r) / G));
                for (int iz = iz0; iz <= iz1; iz++)
                    for (int ix = ix0; ix <= ix1; ix++)
                    {
                        int c = iz * Nx + ix;
                        double h = H[c];
                        if (double.IsNaN(h)) continue;
                        double x = (ix + 0.5) * G, z = (iz + 0.5) * G;
                        double t = Math.Max(0, Math.Min(1, ((x - a.X) * vx + (z - a.Z) * vz) / vv));
                        double d = JsMath.Hypot(x - a.X - vx * t, z - a.Z - vz * t);
                        if (d >= r) continue;
                        double y = a.Y + (b.Y - a.Y) * t;
                        if (h <= y) continue;
                        double u = Smooth01(half, r, d);
                        double keep = ClaimY[c];
                        H[c] = (float)Math.Max(Math.Min(h, y + (h - y) * u), double.IsNaN(keep) ? double.NegativeInfinity : Math.Min(h, keep));
                    }
            }
        }
    }

    private int Cell(double x, double z)
    {
        int ix = (int)Math.Min(Nx - 1, Math.Max(0, Math.Floor(x / G)));
        int iz = (int)Math.Min(Nz - 1, Math.Max(0, Math.Floor(z / G)));
        return iz * Nx + ix;
    }

    /// <summary>Land height at (x, z), smoothly blended within a tier (NaN off the island).</summary>
    public double HeightAt(double x, double z)
    {
        double fx = x / G - 0.5, fz = z / G - 0.5;
        double ix = Math.Floor(fx), iz = Math.Floor(fz), tx = fx - ix, tz = fz - iz;
        double At(double i, double j) => H[(int)Math.Min(Nz - 1, Math.Max(0, j)) * Nx + (int)Math.Min(Nx - 1, Math.Max(0, i))];
        double a = At(ix, iz), b = At(ix + 1, iz), c = At(ix, iz + 1), d = At(ix + 1, iz + 1);
        if (double.IsNaN(a) || double.IsNaN(b) || double.IsNaN(c) || double.IsNaN(d)) return H[Cell(x, z)];
        if (Math.Max(Math.Max(a, b), Math.Max(c, d)) - Math.Min(Math.Min(a, b), Math.Min(c, d)) > 1) return H[Cell(x, z)];
        return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
    }

    /// <summary>Distance to the island's edge (negative inside).</summary>
    public double EdgeAt(double x, double z) => Edge[Cell(x, z)];

    /// <summary>The same, smoothly between cells.</summary>
    public double EdgeSmooth(double x, double z)
    {
        double fx = Math.Max(0, Math.Min(Nx - 1.001, x / G - 0.5)), fz = Math.Max(0, Math.Min(Nz - 1.001, z / G - 0.5));
        double ix = Math.Floor(fx), iz = Math.Floor(fz), tx = fx - ix, tz = fz - iz;
        var e = Edge;
        int k = (int)iz * Nx + (int)ix;
        return (e[k] * (1 - tx) + e[k + 1] * tx) * (1 - tz) + (e[k + Nx] * (1 - tx) + e[k + Nx + 1] * tx) * tz;
    }

    /// <summary>Distance to the nearest ground path.</summary>
    public double PathDist(double x, double z) => PathD[Cell(x, z)];

    /// <summary>The water surface height along a brook (for the renderer).</summary>
    public double WaterLevel(double x, double z) => HeightAt(x, z) - 0.42;

    // ─── Features ──────────────────────────────────────────────────────────────

    private void BuildFeatures()
    {
        foreach (var e in C.Edges)
        {
            V3 p0 = e.Pts[0], p1 = e.Pts[^1];
            switch (e.Kind)
            {
                case EdgeKind.Bridge:
                case EdgeKind.Spirit:
                case EdgeKind.Gust:
                case EdgeKind.Crumble:
                    {
                        double len = JsMath.Hypot(p1.X - p0.X, p1.Z - p0.Z);
                        double ux = (p1.X - p0.X) / len, uz = (p1.Z - p0.Z) / len;
                        double inset = Math.Min(0.9, len * 0.2);
                        _chasms.Add(new Chasm(p0.X + ux * inset, p0.Z + uz * inset, p1.X - ux * inset, p1.Z - uz * inset, e.Width / 2 + e.Margin + 1.5));
                        break;
                    }
                case EdgeKind.Tunnel:
                    {
                        var m = e.Pts[e.Pts.Length / 2];
                        var mound = new Mound(new V3(p0.X, m.Y, p0.Z), new V3(p1.X, m.Y, p1.Z), 2.4);
                        _mounds.Add(mound);
                        foreach (var end in new[] { e.From, e.To }) PortalTo(e, end, mound);
                        break;
                    }
                case EdgeKind.Blast:
                    {
                        var m = e.Pts[Math.Min(e.Pts.Length / 2, 5)];
                        double len = JsMath.Hypot(p1.X - p0.X, p1.Z - p0.Z);
                        if (len == 0 || double.IsNaN(len)) len = 1;
                        _walls.Add(new Wall(m, (p1.X - p0.X) / len, (p1.Z - p0.Z) / len, e.Width / 2 + 2.2));
                        break;
                    }
                case EdgeKind.Walk:
                    if (e.Cave) _caves.Add(new Cave(e.Pts, Math.Max(1.1, e.Width * 0.75)));
                    break;
                case EdgeKind.Dig:
                    _shafts.Add(new Shaft(p0, p1));
                    break;
            }
        }
        foreach (var b in C.Spec.Brooks) _brooks.Add(new Brook([.. b], 1.2));
    }

    /// <summary>Keep the ground paths into tunnel <paramref name="t"/>'s end <paramref name="end"/> open through its hill.</summary>
    private void PortalTo(EdgeGeo t, string end, Mound mound)
    {
        int k = C.NodeNames.IndexOf(end);
        if (k < 0) return;
        var at = C.NodePos[k];
        var tp = t.From == end ? t.Pts : t.Pts.Reverse().ToArray();
        var ahead = tp[Math.Min(4, tp.Length - 1)];
        double len = JsMath.Hypot(ahead.X - at.X, ahead.Z - at.Z);
        if (len == 0 || double.IsNaN(len)) len = 1;
        double dirX = (ahead.X - at.X) / len, dirZ = (ahead.Z - at.Z) / len;
        var segs = new List<(V3, V3)>();
        foreach (var e in C.Edges)
        {
            if (ReferenceEquals(e, t) || !Ground(e.Kind) || (e.From != end && e.To != end)) continue;
            var pts = e.From == end ? e.Pts : e.Pts.Reverse().ToArray();
            double walked = 0;
            for (int i = 1; i < pts.Length && walked < mound.R + 1.6; i++)
            {
                V3 p = pts[i - 1], q = pts[i];
                walked += JsMath.Hypot(q.X - p.X, q.Z - p.Z);
                segs.Add((p, q));
            }
        }
        if (segs.Count > 0) _portals.Add(new Portal([.. segs], at, dirX, dirZ, mound));
    }

    private static double PortalSdf(Portal p, double x, double y, double z)
    {
        var m = p.Mound;
        if (Sdf.Capsule(x, y, z, m.A.X, m.A.Y + 0.2, m.A.Z, m.B.X, m.B.Y + 0.2, m.B.Z, m.R) > 1.2) return 9;
        const double R = 1.0, LIFT = 1.05;
        double d = double.PositiveInfinity;
        foreach (var (a, b) in p.Segs) d = Math.Min(d, Sdf.Capsule(x, y, z, a.X, a.Y + LIFT, a.Z, b.X, b.Y + LIFT, b.Z, R));
        double into = (x - p.At.X) * p.Dx + (z - p.At.Z) * p.Dz;
        return Math.Max(d, into - 0.32) + (Sdf.Fbm(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.18;
    }

    private double IslandSdf(double x, double y, double z)
    {
        int k = Cell(x, z);
        double e = Edge[k];
        double hTop = H[k];
        if (double.IsNaN(hTop)) return Math.Max(e, 0.5);
        double top = y - HeightAt(x, z);
        double d = Sdf.Smax(top, e, 0.7);
        if (y >= hTop - 1.5)
        {
            double inside = Math.Max(0, -e);
            double depth = 2.6 + 7 * Smooth01(0, 9, inside) + (Sdf.Fbm(x * 0.2, 7, z * 0.2, 3) - 0.5) * 2.2;
            return Math.Max(d, hTop - depth - y);
        }
        d = Root.Sdf3(x, y, z, top, EdgeSmooth(x, z), hTop);
        return d + (Sdf.Fbm(x * 0.35, y * 0.35, z * 0.35, 3) - 0.5) * 0.9;
    }

    /// <summary>Signed distance to the island (negative inside).</summary>
    public double Sdf3(double x, double y, double z)
    {
        double d = IslandSdf(x, y, z);
        d = Sdf.Smin(d, Root.BoulderSdf(x, y, z), 0.7);
        foreach (var m in _mounds) d = Sdf.Smin(d, Sdf.Capsule(x, y, z, m.A.X, m.A.Y + 0.2, m.A.Z, m.B.X, m.B.Y + 0.2, m.B.Z, m.R) + (Sdf.Fbm(x * 0.7, y * 0.7, z * 0.7, 2) - 0.5) * 0.5, 0.8);
        foreach (var p in _portals) d = Sdf.Smax(d, -PortalSdf(p, x, y, z), 0.25);
        foreach (var w in _walls) d = Math.Min(d, WallSdf(w, x, y, z));
        foreach (var c in _chasms) d = Math.Max(d, -ChasmSdf(c, x, z));
        foreach (var c in _caves) d = Math.Max(d, -CaveSdf(c, x, y, z));
        foreach (var b in _brooks) d = Sdf.Smax(d, -BrookSdf(b, x, y, z), 0.5);
        return d;
    }

    /// <summary>What the island is made of at a solid point (a <see cref="Mat"/>).</summary>
    public int MaterialAt(double x, double y, double z)
    {
        foreach (var w in _walls) if (WallSdf(w, x, y, z) < 0.2) return (int)Mat.Crumble;
        foreach (var s in _shafts) if (Sdf.Capsule(x, y, z, s.A.X, s.A.Y, s.A.Z, s.B.X, s.B.Y, s.B.Z, 1.3) < 0) return (int)Mat.Soil;
        double h = H[Cell(x, z)];
        if (double.IsNaN(h) || y < h - 4) return (int)Mat.Stone;
        foreach (var b in _brooks) if (BrookSdf(b, x, y, z) < 0.35) return (int)Mat.Sand;
        return y > h - 1.6 ? (int)Mat.Soil : (int)Mat.Stone;
    }

    private static double WallSdf(Wall w, double x, double y, double z)
    {
        double dx = x - w.C.X, dz = z - w.C.Z;
        double along = dx * w.Dx + dz * w.Dz, across = -dx * w.Dz + dz * w.Dx;
        return Sdf.Box(along, y, across, 0, w.C.Y + 1.1, 0, 0.45, 1.3, w.Half, 0.1) + (Sdf.Fbm(x * 1.4, y * 1.4, z * 1.4, 2) - 0.5) * 0.18;
    }

    private static double ChasmSdf(Chasm c, double x, double z)
    {
        double vx = c.Bx - c.Ax, vz = c.Bz - c.Az, len = JsMath.Hypot(vx, vz);
        if (len == 0 || double.IsNaN(len)) len = 1;
        double ux = vx / len, uz = vz / len;
        double dx = x - (c.Ax + c.Bx) / 2, dz = z - (c.Az + c.Bz) / 2;
        double along = Math.Abs(dx * ux + dz * uz) - len / 2, across = Math.Abs(-dx * uz + dz * ux) - c.Half;
        double wob = (Sdf.Fbm(x * 0.5, 1, z * 0.5, 2) - 0.5) * 0.5;
        return Math.Max(along + wob, across);
    }

    private static double CaveSdf(Cave c, double x, double y, double z)
    {
        double d = double.PositiveInfinity;
        for (int k = 0; k < c.Pts.Length - 1; k += 2)
        {
            V3 a = c.Pts[k], b = c.Pts[Math.Min(c.Pts.Length - 1, k + 2)];
            d = Math.Min(d, Sdf.Capsule(x, y, z, a.X, a.Y + c.R - 0.1, a.Z, b.X, b.Y + c.R - 0.1, b.Z, c.R));
        }
        return d + (Sdf.Fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.5) * 0.25;
    }

    private double BrookSdf(Brook b, double x, double y, double z)
    {
        double best = double.PositiveInfinity;
        for (int k = 0; k < b.Pts.Length - 1; k++)
        {
            var (ax, az) = b.Pts[k];
            var (bx, bz) = b.Pts[k + 1];
            double vx = bx - ax, vz = bz - az;
            double t = Math.Max(0, Math.Min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
            best = Math.Min(best, JsMath.Hypot(x - ax - vx * t, z - az - vz * t));
        }
        double h = HeightAt(x, z);
        if (double.IsNaN(h)) return 9;
        return JsMath.Hypot(best / b.W, (y - (h + 0.35)) / 1.1) - 1;
    }

    // ─── ITerrainMaps and ISdfScene ────────────────────────────────────────────

    /// <inheritdoc />
    public (int X, int Y, int Z) Size => SizeI;

    (double X, double Y, double Z) ISdfScene.Size => (SizeI.X, SizeI.Y, SizeI.Z);

    /// <summary>Where the baked field starts (world y).</summary>
    public double Floor => FloorY;

    /// <summary>Below this world y the bake looks closer (the root: a lot of surface, mostly saturated).</summary>
    public double FineBelow => Root.Rim - 3;

    double ISdfScene.Sdf(double x, double y, double z) => Sdf3(x, y, z);

    int ISdfScene.Material(double x, double y, double z) => MaterialAt(x, y, z);
}
