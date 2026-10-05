using Driftlings.Js;

namespace Driftlings.Field;

/// <summary>Fixed point (field's fixed.ts): 1 world unit (one Driftling height) = 1024.</summary>
public static class Fixed
{
    /// <summary>Bits after the point.</summary>
    public const int Q = 10;

    /// <summary>One world unit.</summary>
    public const int ONE = 1 << Q;

    /// <summary>Angle steps in a full turn.</summary>
    public const int ANGLES = 4096;

    /// <summary>Q14 sine of an angle in 4096ths of a turn.</summary>
    public static int Isin(int a) => TrigTable.SIN_Q14[a & (ANGLES - 1)];

    /// <summary>Q14 cosine of an angle in 4096ths of a turn.</summary>
    public static int Icos(int a) => TrigTable.SIN_Q14[(a + 1024) & (ANGLES - 1)];

    /// <summary>Integer square root (floor). Deterministic on every engine.</summary>
    public static long Isqrt(long n)
    {
        if (n <= 0) return 0;
        long x = n;
        long y = (x + 1) >> 1;
        if (n > 0x3fffffff)
        {
            x = n;
            y = (x + 1) / 2;
            while (y < x)
            {
                x = y;
                y = (x + n / x) / 2;
            }
            return x;
        }
        while (y < x)
        {
            x = y;
            y = (x + n / x) >> 1;
        }
        return x;
    }

    /// <summary>Q10 multiply.</summary>
    public static long Qmul(long a, long b) => JsMath.TruncDiv(a * b, ONE);

    /// <summary>World units to Q10.</summary>
    public static long ToQ(double v) => JsMath.RoundToLong(v * ONE);

    /// <summary>Q10 to world units.</summary>
    public static double FromQ(long v) => v / (double)ONE;
}
