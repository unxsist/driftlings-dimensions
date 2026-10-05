namespace Driftlings.Js;

/// <summary>
/// Sine and cosine as V8 computes them: fdlibm's kernels and argument reduction, ported as they
/// are (V8's <c>base/ieee754.cc</c>). The C runtime's <c>sin</c> differs from them in the last bit
/// for a few percent of inputs, which is enough to move a tree or a rock in the scenery.
/// Arguments beyond 2¹⁹·π/2 (never used by the rules) fall back to the runtime.
/// </summary>
public static class Fdlibm
{
    private static int Hi(double x) => (int)(BitConverter.DoubleToInt64Bits(x) >> 32);

    private static double FromWords(int hi, uint lo) => BitConverter.Int64BitsToDouble(((long)hi << 32) | lo);

    private const double S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
        S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;

    private const double C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
        C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

    private static double KernelSin(double x, double y, int iy)
    {
        int ix = Hi(x) & 0x7fffffff;
        if (ix < 0x3e400000 && (int)x == 0) return x;
        double z = x * x;
        double v = z * x;
        double r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
        if (iy == 0) return x + v * (S1 + z * r);
        return x - ((z * (0.5 * y - v * r) - y) - v * S1);
    }

    private static double KernelCos(double x, double y)
    {
        int ix = Hi(x) & 0x7fffffff;
        if (ix < 0x3e400000 && (int)x == 0) return 1.0;
        double z = x * x;
        double r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
        if (ix < 0x3FD33333) return 1.0 - (0.5 * z - (z * r - x * y));
        double qx = ix > 0x3fe90000 ? 0.28125 : FromWords(ix - 0x00200000, 0);
        double iz = 0.5 * z - qx;
        double a = 1.0 - qx;
        return a - (iz - (z * r - x * y));
    }

    private static readonly int[] Npio2Hw =
    [
        0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A, 0x4031475C, 0x4032D97C,
        0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A, 0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C,
        0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB, 0x404858EB, 0x404921FB,
    ];

    private const double InvPio2 = 6.36619772367581382433e-01, Pio2_1 = 1.57079632673412561417e+00, Pio2_1t = 6.07710050650619224932e-11,
        Pio2_2 = 6.07710050630396597660e-11, Pio2_2t = 2.02226624879595063154e-21, Pio2_3 = 2.02226624871116645580e-21, Pio2_3t = 8.47842766036889956997e-32;

    /// <summary>x reduced by multiples of π/2: the quadrant, and the remainder as a head and tail. -2 when out of range.</summary>
    private static int RemPio2(double x, out double y0, out double y1)
    {
        int hx = Hi(x), ix = hx & 0x7fffffff;
        double z;
        if (ix <= 0x3fe921fb)
        {
            y0 = x;
            y1 = 0;
            return 0;
        }
        if (ix < 0x4002d97c)
        {
            if (hx > 0)
            {
                z = x - Pio2_1;
                if (ix != 0x3ff921fb)
                {
                    y0 = z - Pio2_1t;
                    y1 = (z - y0) - Pio2_1t;
                }
                else
                {
                    z -= Pio2_2;
                    y0 = z - Pio2_2t;
                    y1 = (z - y0) - Pio2_2t;
                }
                return 1;
            }
            z = x + Pio2_1;
            if (ix != 0x3ff921fb)
            {
                y0 = z + Pio2_1t;
                y1 = (z - y0) + Pio2_1t;
            }
            else
            {
                z += Pio2_2;
                y0 = z + Pio2_2t;
                y1 = (z - y0) + Pio2_2t;
            }
            return -1;
        }
        if (ix <= 0x413921fb)
        {
            double t = Math.Abs(x);
            int n = (int)(t * InvPio2 + 0.5);
            double fn = n;
            double r = t - fn * Pio2_1;
            double w = fn * Pio2_1t;
            if (n < 32 && ix != Npio2Hw[n - 1])
            {
                y0 = r - w;
            }
            else
            {
                int j = ix >> 20;
                y0 = r - w;
                int i = j - ((Hi(y0) >> 20) & 0x7ff);
                if (i > 16)
                {
                    t = r;
                    w = fn * Pio2_2;
                    r = t - w;
                    w = fn * Pio2_2t - ((t - r) - w);
                    y0 = r - w;
                    i = j - ((Hi(y0) >> 20) & 0x7ff);
                    if (i > 49)
                    {
                        t = r;
                        w = fn * Pio2_3;
                        r = t - w;
                        w = fn * Pio2_3t - ((t - r) - w);
                        y0 = r - w;
                    }
                }
            }
            y1 = (r - y0) - w;
            if (hx < 0)
            {
                y0 = -y0;
                y1 = -y1;
                return -n;
            }
            return n;
        }
        y0 = y1 = 0;
        return int.MinValue;
    }

    /// <summary>fdlibm's sine.</summary>
    public static double Sin(double x)
    {
        int ix = Hi(x) & 0x7fffffff;
        if (ix <= 0x3fe921fb) return KernelSin(x, 0, 0);
        if (ix >= 0x7ff00000) return x - x;
        int n = RemPio2(x, out double a, out double b);
        if (n == int.MinValue) return Math.Sin(x);
        return (n & 3) switch
        {
            0 => KernelSin(a, b, 1),
            1 => KernelCos(a, b),
            2 => -KernelSin(a, b, 1),
            _ => -KernelCos(a, b),
        };
    }

    /// <summary>fdlibm's cosine.</summary>
    public static double Cos(double x)
    {
        int ix = Hi(x) & 0x7fffffff;
        if (ix <= 0x3fe921fb) return KernelCos(x, 0);
        if (ix >= 0x7ff00000) return x - x;
        int n = RemPio2(x, out double a, out double b);
        if (n == int.MinValue) return Math.Cos(x);
        return (n & 3) switch
        {
            0 => KernelCos(a, b),
            1 => -KernelSin(a, b, 1),
            2 => -KernelCos(a, b),
            _ => KernelSin(a, b, 1),
        };
    }
}
