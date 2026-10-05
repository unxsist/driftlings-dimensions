using Driftlings.Js;

namespace Driftlings.Field;

/// <summary>
/// A float SDF scene, for authoring only: baking quantises it once (field's <c>SdfScene</c>).
/// <see cref="Sdf"/> and <see cref="Material"/> must be pure: the bake calls them from many threads.
/// </summary>
public interface ISdfScene
{
    /// <summary>World-space size in units (x and z from 0; y from <see cref="Floor"/> up to Size.Y).</summary>
    (double X, double Y, double Z) Size { get; }

    /// <summary>Where the field starts below (world y, ≤ 0). Default 0.</summary>
    double Floor => 0;

    /// <summary>Below this world y the bake looks closer before evaluating every cell (default: nowhere).</summary>
    double FineBelow => double.NegativeInfinity;

    /// <summary>Signed distance in world units (negative inside solid).</summary>
    double Sdf(double x, double y, double z);

    /// <summary>Material for a solid point (a <see cref="Mat"/>).</summary>
    int Material(double x, double y, double z);
}

/// <summary>A scene made of two functions (tests, small authored shapes).</summary>
public sealed class SdfScene(
    (double X, double Y, double Z) size, Func<double, double, double, double> sdf, Func<double, double, double, int> material,
    double floor = 0, double fineBelow = double.NegativeInfinity) : ISdfScene
{
    /// <inheritdoc />
    public (double X, double Y, double Z) Size { get; } = size;

    /// <inheritdoc />
    public double Floor { get; } = floor;

    /// <inheritdoc />
    public double FineBelow { get; } = fineBelow;

    /// <inheritdoc />
    public double Sdf(double x, double y, double z) => sdf(x, y, z);

    /// <inheritdoc />
    public int Material(double x, double y, double z) => material(x, y, z);
}

/// <summary>
/// Float SDF authoring helpers and noise (field's bake.ts), with JavaScript's maths exactly
/// (V8's <c>Math.hypot</c>), so a C# bake matches a TypeScript one.
/// </summary>
public static class Sdf
{
    /// <summary>A sphere.</summary>
    public static double Sphere(double x, double y, double z, double cx, double cy, double cz, double r) => JsMath.Hypot(x - cx, y - cy, z - cz) - r;

    /// <summary>An ellipsoid (an approximate distance).</summary>
    public static double Ellipsoid(double x, double y, double z, double cx, double cy, double cz, double rx, double ry, double rz)
    {
        double px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
        double k0 = JsMath.Hypot(px, py, pz);
        double k1 = JsMath.Hypot(px / rx, py / ry, pz / rz);
        return k1 == 0 ? -JsMath.Min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
    }

    /// <summary>A capsule from a to b.</summary>
    public static double Capsule(double x, double y, double z, double ax, double ay, double az, double bx, double by, double bz, double r)
    {
        double pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
        double h = Math.Max(0, Math.Min(1, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
        return JsMath.Hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
    }

    /// <summary>A box with rounded edges.</summary>
    public static double Box(double x, double y, double z, double cx, double cy, double cz, double hx, double hy, double hz, double round = 0)
    {
        double qx = Math.Abs(x - cx) - hx + round, qy = Math.Abs(y - cy) - hy + round, qz = Math.Abs(z - cz) - hz + round;
        return JsMath.Hypot(Math.Max(qx, 0), Math.Max(qy, 0), Math.Max(qz, 0)) + Math.Min(JsMath.Max(qx, qy, qz), 0) - round;
    }

    /// <summary>Smooth minimum.</summary>
    public static double Smin(double a, double b, double k)
    {
        double h = Math.Max(k - Math.Abs(a - b), 0) / k;
        return Math.Min(a, b) - h * h * k * 0.25;
    }

    /// <summary>Smooth maximum.</summary>
    public static double Smax(double a, double b, double k) => -Smin(-a, -b, k);

    private static double Hash(double i, double j, double k)
    {
        // (i·374761393 + j·668265263 + k·1274126177) | 0: exact in longs for any coordinates the levels use.
        int n = unchecked((int)((long)i * 374761393L + (long)j * 668265263L + (long)k * 1274126177L));
        n = unchecked((n ^ (int)((uint)n >> 13)) * 1274126177);
        return unchecked((uint)(n ^ (int)((uint)n >> 16))) / 4294967296.0;
    }

    private static double L(double a, double b, double t) => a + (b - a) * t;

    /// <summary>Cheap value noise for organic breakup (0 … 1).</summary>
    public static double Vnoise(double x, double y, double z)
    {
        double xi = Math.Floor(x), yi = Math.Floor(y), zi = Math.Floor(z);
        double xf = x - xi, yf = y - yi, zf = z - zi;
        double u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
        return L(
            L(L(Hash(xi, yi, zi), Hash(xi + 1, yi, zi), u), L(Hash(xi, yi + 1, zi), Hash(xi + 1, yi + 1, zi), u), v),
            L(L(Hash(xi, yi, zi + 1), Hash(xi + 1, yi, zi + 1), u), L(Hash(xi, yi + 1, zi + 1), Hash(xi + 1, yi + 1, zi + 1), u), v),
            w);
    }

    /// <summary>Fractal value noise.</summary>
    public static double Fbm(double x, double y, double z, int oct = 4)
    {
        double s = 0, a = 0.5, f = 1;
        for (int i = 0; i < oct; i++)
        {
            s += a * Vnoise(x * f, y * f, z * f);
            f *= 2.03;
            a *= 0.5;
        }
        return s;
    }
}
