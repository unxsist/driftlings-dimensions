using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// Deterministic maths: the same answer on every engine and machine (pathsim's detMath.ts).
/// Anything on the way from a written level to the sim uses these.
/// </summary>
public static class DetMath
{
    /// <summary>The length of a vector: the square root of the sum of squares, summed left to right.</summary>
    public static double Dhypot(double a, double b)
    {
        double s = 0;
        s += a * a;
        s += b * b;
        return Math.Sqrt(s);
    }

    /// <summary>The length of a vector: the square root of the sum of squares, summed left to right.</summary>
    public static double Dhypot(double a, double b, double c)
    {
        double s = 0;
        s += a * a;
        s += b * b;
        s += c * c;
        return Math.Sqrt(s);
    }

    private const double Tau = 2 * Math.PI;
    private const double HalfPi = Math.PI / 2;
    private const double S3 = -1.0 / 6, S5 = 1.0 / 120, S7 = -1.0 / 5040, S9 = 1.0 / 362880, S11 = -1.0 / 39916800, S13 = 1.0 / 6227020800, S15 = -1.0 / 1307674368000;

    /// <summary>Sine by a fixed polynomial after range reduction: good to about 1e-10 for |x| up to 1e4.</summary>
    public static double Dsin(double x)
    {
        if (!double.IsFinite(x)) return double.NaN;
        double r = x - Tau * JsMath.Round(x / Tau);
        if (r > HalfPi) r = Math.PI - r;
        else if (r < -HalfPi) r = -Math.PI - r;
        double r2 = r * r;
        return r * (1 + r2 * (S3 + r2 * (S5 + r2 * (S7 + r2 * (S9 + r2 * (S11 + r2 * (S13 + r2 * S15)))))));
    }

    /// <summary>Cosine, as a shifted <see cref="Dsin"/>.</summary>
    public static double Dcos(double x) => Dsin(x + HalfPi);

    /// <summary>The integer square root: the largest r with r·r ≤ n (n a non-negative safe integer).</summary>
    public static long Isqrt(long n)
    {
        if (!(n > 0)) return 0;
        long r = (long)Math.Floor(Math.Sqrt(n));
        while (r * r > n) r--;
        while ((r + 1) * (r + 1) <= n) r++;
        return r;
    }
}
