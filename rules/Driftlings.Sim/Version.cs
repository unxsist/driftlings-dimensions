using System.Buffers.Binary;
using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// The sim's version and a level's gameplay fingerprint (pathsim's version.ts).
/// </summary>
public static class Version
{
    /// <summary>
    /// The sim's version. Bump it whenever a change could make the same level and inputs play out
    /// differently: old replays then no longer verify.
    /// </summary>
    public const int SIM_VERSION = 4;

    /// <summary>Fields of a level that only label it: they never change how it plays.</summary>
    private static readonly HashSet<string> Presentation = ["id", "name", "hint"];

    /// <summary>
    /// A level's gameplay fingerprint: 16 hex digits (two 32-bit FNV-1a passes) over a canonical
    /// walk of the compiled level's JSON, keys sorted, undefined fields skipped, names and hints
    /// left out.
    /// </summary>
    public static string Fingerprint(PathLevel level) => Fingerprint(level.ToJson());

    /// <summary>The fingerprint of a compiled level's JSON tree.</summary>
    public static string Fingerprint(JsObject top)
    {
        var fp = new Fnv2();
        var keys = top.Keys;
        keys.Sort(string.CompareOrdinal);
        foreach (var k in keys)
        {
            if (Presentation.Contains(k) || top[k] is null) continue;
            fp.Str(k);
            fp.Value(top[k]);
        }
        return Hex(fp.H1) + Hex(fp.H2);
    }

    private static string Hex(int h) => unchecked((uint)h).ToString("x8");

    /// <summary>Two FNV-1a hashes side by side, fed one byte at a time.</summary>
    private sealed class Fnv2
    {
        public int H1 = unchecked((int)0x811c9dc5);
        public int H2 = 0x6c62272e;
        private readonly byte[] _f64 = new byte[8];

        public void Byte(long b)
        {
            H1 = JsMath.Imul(H1 ^ (int)(b & 0xff), 0x01000193);
            H2 = JsMath.Imul(H2 ^ (int)((b + 0x5bd1) & 0xff), 0x01000193) ^ 0x2f;
        }

        public void U32(int v)
        {
            uint u = unchecked((uint)v);
            Byte(u);
            Byte(u >> 8);
            Byte(u >> 16);
            Byte(u >> 24);
        }

        public void Num(double v)
        {
            if (JsMath.IsInteger(v) && v >= -2147483648.0 && v <= 2147483647.0)
            {
                Byte(1);
                U32((int)v);
            }
            else
            {
                Byte(2);
                BinaryPrimitives.WriteDoubleBigEndian(_f64, v);
                for (int k = 0; k < 8; k++) Byte(_f64[k]);
            }
        }

        public void Str(string s)
        {
            Byte(3);
            U32(s.Length);
            for (int k = 0; k < s.Length; k++) U32(s[k]);
        }

        public void Value(JsValue? v)
        {
            switch (v)
            {
                case null:
                case JsNull:
                    Byte(0);
                    break;
                case JsNumber n:
                    Num(n.Value);
                    break;
                case JsString s:
                    Str(s.Value);
                    break;
                case JsBool b:
                    Byte(b.Value ? 5 : 4);
                    break;
                case JsArray a:
                    Byte(6);
                    U32(a.Count);
                    for (int k = 0; k < a.Count; k++) Value(a.Items[k]);
                    break;
                case JsObject o:
                    {
                        var keys = o.Keys.Where(k => o[k] is not null).ToList();
                        keys.Sort(string.CompareOrdinal);
                        Byte(7);
                        U32(keys.Count);
                        foreach (var k in keys)
                        {
                            Str(k);
                            Value(o[k]);
                        }
                        break;
                    }
                default:
                    Byte(8);
                    break;
            }
        }
    }
}
