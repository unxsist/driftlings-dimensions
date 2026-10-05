using System.Globalization;

namespace Driftlings.Js;

/// <summary>
/// JavaScript's number semantics, exactly: what the rules use wherever the TypeScript did
/// something C#'s own operators do differently (rounding halves, 32-bit wrap-around, base 36,
/// stable sorts, UTF-16 ordering). Rules code calls these rather than the raw C# operator.
/// </summary>
public static class JsMath
{
    /// <summary>Two to the 53rd: below it, every integer is exact as a double.</summary>
    public const long MaxSafeInteger = 9007199254740991L;

    /// <summary><c>Math.round</c>: halves round up (−2.5 → −2), unlike C#'s <c>Math.Round</c>.</summary>
    public static double Round(double x)
    {
        if (double.IsNaN(x) || double.IsInfinity(x)) return x;
        double f = Math.Floor(x);
        return x - f >= 0.5 ? f + 1 : f;
    }

    /// <summary><c>Math.round</c> of a value known to be a safe integer once rounded.</summary>
    public static long RoundToLong(double x) => (long)Round(x);

    /// <summary><c>Math.round</c> to an int (the value must fit).</summary>
    public static int RoundToInt(double x) => (int)Round(x);

    /// <summary><c>Math.trunc</c>.</summary>
    public static double Trunc(double x) => Math.Truncate(x);

    /// <summary>ECMAScript ToInt32 (<c>x | 0</c> on a double): truncate, then wrap modulo 2³².</summary>
    public static int ToInt32(double x)
    {
        if (double.IsNaN(x) || double.IsInfinity(x)) return 0;
        double t = Math.Truncate(x);
        if (t >= -9.2e18 && t <= 9.2e18) return unchecked((int)(long)t);
        double m = t % 4294967296.0;
        if (m < 0) m += 4294967296.0;
        return unchecked((int)(uint)m);
    }

    /// <summary>ECMAScript ToUint32 (<c>x &gt;&gt;&gt; 0</c> on a double).</summary>
    public static uint ToUint32(double x) => unchecked((uint)ToInt32(x));

    /// <summary>ECMAScript ToInt16 (a store into an Int16Array).</summary>
    public static short ToInt16(double x) => unchecked((short)ToInt32(x));

    /// <summary>ECMAScript ToInt8 (a store into an Int8Array).</summary>
    public static sbyte ToInt8(double x) => unchecked((sbyte)ToInt32(x));

    /// <summary>ECMAScript ToUint8 (a store into a Uint8Array).</summary>
    public static byte ToUint8(double x) => unchecked((byte)ToInt32(x));

    /// <summary><c>Math.imul</c>: 32-bit multiply with wrap-around.</summary>
    public static int Imul(int a, int b) => unchecked(a * b);

    /// <summary><c>a &gt;&gt;&gt; n</c> on an int32, as the int32 bits of the unsigned result.</summary>
    public static int Shr(int a, int n) => unchecked((int)((uint)a >> n));

    /// <summary>Exact integer division truncated toward zero (<c>Math.trunc(a / b)</c> on integers).</summary>
    public static long TruncDiv(long a, long b) => a / b;

    /// <summary>Exact ceiling division (<c>Math.ceil(a / b)</c> on integers).</summary>
    public static long CeilDiv(long a, long b)
    {
        long q = a / b, r = a % b;
        return r != 0 && ((r > 0) == (b > 0)) ? q + 1 : q;
    }

    /// <summary>Exact floor division (<c>Math.floor(a / b)</c> on integers).</summary>
    public static long FloorDiv(long a, long b)
    {
        long q = a / b, r = a % b;
        return r != 0 && ((r > 0) != (b > 0)) ? q - 1 : q;
    }

    /// <summary>
    /// <c>Math.hypot</c> as V8 computes it: each value scaled by the largest, the squares summed
    /// with Kahan compensation, then the square root scaled back. A plain <c>sqrt(x² + y²)</c>
    /// differs from it in the last bit about a third of the time.
    /// </summary>
    public static double Hypot(double a, double b)
    {
        if (double.IsNaN(a) || double.IsNaN(b))
        {
            if (double.IsInfinity(a) || double.IsInfinity(b)) return double.PositiveInfinity;
            return double.NaN;
        }
        a = Math.Abs(a);
        b = Math.Abs(b);
        double max = 0;
        if (a > max) max = a;
        if (b > max) max = b;
        if (max == double.PositiveInfinity) return double.PositiveInfinity;
        if (max == 0) return 0;
        double sum = 0, comp = 0;
        double n = a / max;
        double summand = n * n - comp;
        double pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
        n = b / max;
        summand = n * n - comp;
        pre = sum + summand;
        sum = pre;
        return Math.Sqrt(sum) * max;
    }

    /// <summary><c>Math.hypot</c> of three values (V8's algorithm, see the two-value overload).</summary>
    public static double Hypot(double a, double b, double c)
    {
        bool nan = double.IsNaN(a) || double.IsNaN(b) || double.IsNaN(c);
        double aa = Math.Abs(a), ab = Math.Abs(b), ac = Math.Abs(c);
        double max = 0;
        if (!double.IsNaN(aa) && aa > max) max = aa;
        if (!double.IsNaN(ab) && ab > max) max = ab;
        if (!double.IsNaN(ac) && ac > max) max = ac;
        if (max == double.PositiveInfinity) return double.PositiveInfinity;
        if (nan) return double.NaN;
        if (max == 0) return 0;
        double sum = 0, comp = 0;
        double n = aa / max;
        double summand = n * n - comp;
        double pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
        n = ab / max;
        summand = n * n - comp;
        pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
        n = ac / max;
        summand = n * n - comp;
        pre = sum + summand;
        sum = pre;
        return Math.Sqrt(sum) * max;
    }

    /// <summary><c>Math.sin</c> as V8 computes it (fdlibm).</summary>
    public static double Sin(double x) => Fdlibm.Sin(x);

    /// <summary><c>Math.cos</c> as V8 computes it (fdlibm).</summary>
    public static double Cos(double x) => Fdlibm.Cos(x);

    /// <summary>
    /// <c>Math.pow</c>. .NET calls the C runtime's <c>pow</c>; on Linux (glibc) it agrees with V8
    /// on every value tested. Only the island's scenery uses it, never the sim or the compiler.
    /// </summary>
    public static double Pow(double x, double y) => Math.Pow(x, y);

    /// <summary><c>Math.max</c> of several values (NaN wins, as in JavaScript).</summary>
    public static double Max(double a, double b, double c) => Math.Max(Math.Max(a, b), c);

    /// <summary><c>Math.min</c> of several values (NaN wins, as in JavaScript).</summary>
    public static double Min(double a, double b, double c) => Math.Min(Math.Min(a, b), c);

    /// <summary><c>Number.isInteger</c>.</summary>
    public static bool IsInteger(double v) => !double.IsInfinity(v) && !double.IsNaN(v) && Math.Floor(v) == v;

    /// <summary><c>Number.isSafeInteger</c>.</summary>
    public static bool IsSafeInteger(double v) => IsInteger(v) && Math.Abs(v) <= MaxSafeInteger;

    /// <summary><c>n.toString(36)</c> for a non-negative integer: lower-case digits, no leading zeros.</summary>
    public static string ToBase36(long n)
    {
        if (n < 0) return "-" + ToBase36(-n);
        if (n == 0) return "0";
        Span<char> buf = stackalloc char[16];
        int p = buf.Length;
        while (n > 0)
        {
            int d = (int)(n % 36);
            buf[--p] = (char)(d < 10 ? '0' + d : 'a' + d - 10);
            n /= 36;
        }
        return new string(buf[p..]);
    }

    /// <summary><c>parseInt(s, 36)</c> for a string of base-36 digits only (case-insensitive); -1 if it holds none.</summary>
    public static long ParseBase36(string s)
    {
        long v = 0;
        int k = 0;
        for (; k < s.Length; k++)
        {
            char ch = s[k];
            int d = ch >= '0' && ch <= '9' ? ch - '0' : ch >= 'a' && ch <= 'z' ? ch - 'a' + 10 : ch >= 'A' && ch <= 'Z' ? ch - 'A' + 10 : -1;
            if (d < 0) break;
            v = v * 36 + d;
        }
        return k == 0 ? -1 : v;
    }

    /// <summary>JavaScript's default string order (UTF-16 code units), as <c>Array.prototype.sort()</c> uses.</summary>
    public static int CompareStrings(string a, string b) => string.CompareOrdinal(a, b);

    /// <summary>
    /// <c>Array.prototype.sort</c> with a comparator: stable (equal items keep their order), as
    /// JavaScript's is and .NET's <c>List.Sort</c> isn't.
    /// </summary>
    public static List<T> StableSorted<T>(IEnumerable<T> items, Comparison<T> compare)
    {
        var list = items.Select((v, k) => (v, k)).ToList();
        list.Sort((x, y) =>
        {
            int c = compare(x.v, y.v);
            return c != 0 ? c : x.k.CompareTo(y.k);
        });
        return list.Select(p => p.v).ToList();
    }

    /// <summary>A number as JavaScript's <c>String(n)</c> writes it.</summary>
    public static string NumberToString(double v) => JsNumberText.ToString(v);

    /// <summary>A decimal for messages (invariant culture).</summary>
    public static string Inv(long v) => v.ToString(CultureInfo.InvariantCulture);
}
