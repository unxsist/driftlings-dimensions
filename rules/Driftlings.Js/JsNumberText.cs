using System.Globalization;

namespace Driftlings.Js;

/// <summary>Numbers written as JavaScript writes them (<c>String(n)</c>, <c>JSON.stringify</c>).</summary>
public static class JsNumberText
{
    /// <summary>
    /// ECMAScript Number::toString: the shortest digits that read back as the same double, in
    /// plain notation from 1e-7 up to 1e21 and exponential outside it.
    /// </summary>
    public static string ToString(double v)
    {
        if (double.IsNaN(v)) return "NaN";
        if (v == 0) return "0";
        if (double.IsPositiveInfinity(v)) return "Infinity";
        if (double.IsNegativeInfinity(v)) return "-Infinity";
        if (v < 0) return "-" + ToString(-v);
        if (v < 1e15 && Math.Floor(v) == v) return ((long)v).ToString(CultureInfo.InvariantCulture);
        string r = v.ToString("R", CultureInfo.InvariantCulture);
        int exp = 0;
        int e = r.IndexOfAny(['E', 'e']);
        string mant = r;
        if (e >= 0)
        {
            exp = int.Parse(r.AsSpan(e + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
            mant = r[..e];
        }
        int dot = mant.IndexOf('.');
        string intPart = dot >= 0 ? mant[..dot] : mant, frac = dot >= 0 ? mant[(dot + 1)..] : "";
        string digits = intPart + frac;
        int n = intPart.Length + exp;
        int lead = 0;
        while (lead < digits.Length - 1 && digits[lead] == '0') lead++;
        digits = digits[lead..];
        n -= lead;
        digits = digits.TrimEnd('0');
        if (digits.Length == 0) return "0";
        int k = digits.Length;
        if (k <= n && n <= 21) return digits + new string('0', n - k);
        if (0 < n && n <= 21) return digits[..n] + "." + digits[n..];
        if (-6 < n && n <= 0) return "0." + new string('0', -n) + digits;
        int ex = n - 1;
        string sign = ex < 0 ? "-" : "+";
        string body = k == 1 ? digits : digits[..1] + "." + digits[1..];
        return body + "e" + sign + Math.Abs(ex).ToString(CultureInfo.InvariantCulture);
    }
}
