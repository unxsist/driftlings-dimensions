using System.Globalization;
using System.Text;

namespace Driftlings.Js;

/// <summary>Thrown when JSON5 text can't be read.</summary>
public sealed class Json5Exception(string message, int line, int column) : Exception($"JSON5: {message} at {line}:{column}")
{
    /// <summary>The line (from 1).</summary>
    public int Line { get; } = line;

    /// <summary>The column (from 1).</summary>
    public int Column { get; } = column;
}

/// <summary>
/// A JSON5 reader that builds the same values as the <c>json5</c> package's <c>JSON5.parse</c>:
/// comments, unquoted keys, single quotes, trailing commas, hex, leading and trailing decimal
/// points, Infinity and NaN. Objects keep JavaScript's property order (see <see cref="JsObject"/>),
/// because node and beacon indices come from it. Plain JSON reads too.
/// </summary>
public sealed class Json5
{
    private readonly string _s;
    private int _p;

    private Json5(string s) => _s = s;

    /// <summary>Read a JSON5 (or JSON) text into a value.</summary>
    public static JsValue Parse(string text)
    {
        var r = new Json5(text);
        r.Skip();
        var v = r.Value();
        r.Skip();
        if (r._p < r._s.Length) throw r.Error($"unexpected '{r._s[r._p]}'");
        return v;
    }

    private Json5Exception Error(string msg)
    {
        int line = 1, col = 1;
        for (int k = 0; k < _p && k < _s.Length; k++)
        {
            if (_s[k] == '\n')
            {
                line++;
                col = 1;
            }
            else col++;
        }
        return new Json5Exception(msg, line, col);
    }

    private static bool IsSpace(char c) =>
        c == '\t' || c == '\v' || c == '\f' || c == ' ' || c == '\u00A0' || c == '\uFEFF' || c == '\n' || c == '\r' || c == '\u2028' || c == '\u2029'
        || CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.SpaceSeparator;

    /// <summary>Skip white space and comments.</summary>
    private void Skip()
    {
        while (_p < _s.Length)
        {
            char c = _s[_p];
            if (IsSpace(c))
            {
                _p++;
                continue;
            }
            if (c == '/' && _p + 1 < _s.Length)
            {
                if (_s[_p + 1] == '/')
                {
                    _p += 2;
                    while (_p < _s.Length && _s[_p] != '\n' && _s[_p] != '\r' && _s[_p] != '\u2028' && _s[_p] != '\u2029') _p++;
                    continue;
                }
                if (_s[_p + 1] == '*')
                {
                    int end = _s.IndexOf("*/", _p + 2, StringComparison.Ordinal);
                    if (end < 0)
                    {
                        _p = _s.Length;
                        throw Error("unterminated comment");
                    }
                    _p = end + 2;
                    continue;
                }
            }
            break;
        }
    }

    private JsValue Value()
    {
        if (_p >= _s.Length) throw Error("unexpected end of input");
        char c = _s[_p];
        switch (c)
        {
            case '{': return Obj();
            case '[': return Arr();
            case '"':
            case '\'':
                return new JsString(Str());
        }
        if (Word("null")) return JsNull.Instance;
        if (Word("true")) return JsBool.True;
        if (Word("false")) return JsBool.False;
        return Number();
    }

    private bool Word(string w)
    {
        if (string.CompareOrdinal(_s, _p, w, 0, w.Length) != 0) return false;
        int end = _p + w.Length;
        if (end < _s.Length && IsIdPart(_s[end])) return false;
        _p = end;
        return true;
    }

    private JsObject Obj()
    {
        var o = new JsObject();
        _p++;
        Skip();
        if (_p < _s.Length && _s[_p] == '}')
        {
            _p++;
            return o;
        }
        while (true)
        {
            Skip();
            if (_p >= _s.Length) throw Error("unexpected end of input");
            string key = _s[_p] == '"' || _s[_p] == '\'' ? Str() : Ident();
            Skip();
            if (_p >= _s.Length || _s[_p] != ':') throw Error("expected ':'");
            _p++;
            Skip();
            var v = Value();
            o.Set(key, v);
            Skip();
            if (_p >= _s.Length) throw Error("unexpected end of input");
            if (_s[_p] == ',')
            {
                _p++;
                Skip();
                if (_p < _s.Length && _s[_p] == '}')
                {
                    _p++;
                    return o;
                }
                continue;
            }
            if (_s[_p] == '}')
            {
                _p++;
                return o;
            }
            throw Error($"unexpected '{_s[_p]}' in an object");
        }
    }

    private JsArray Arr()
    {
        var a = new JsArray();
        _p++;
        Skip();
        if (_p < _s.Length && _s[_p] == ']')
        {
            _p++;
            return a;
        }
        while (true)
        {
            Skip();
            a.Add(Value());
            Skip();
            if (_p >= _s.Length) throw Error("unexpected end of input");
            if (_s[_p] == ',')
            {
                _p++;
                Skip();
                if (_p < _s.Length && _s[_p] == ']')
                {
                    _p++;
                    return a;
                }
                continue;
            }
            if (_s[_p] == ']')
            {
                _p++;
                return a;
            }
            throw Error($"unexpected '{_s[_p]}' in an array");
        }
    }

    private static bool IsIdStart(char c)
    {
        if (c == '$' || c == '_') return true;
        var cat = CharUnicodeInfo.GetUnicodeCategory(c);
        return cat is UnicodeCategory.UppercaseLetter or UnicodeCategory.LowercaseLetter or UnicodeCategory.TitlecaseLetter
            or UnicodeCategory.ModifierLetter or UnicodeCategory.OtherLetter or UnicodeCategory.LetterNumber;
    }

    private static bool IsIdPart(char c)
    {
        if (IsIdStart(c) || c == '\u200C' || c == '\u200D') return true;
        var cat = CharUnicodeInfo.GetUnicodeCategory(c);
        return cat is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark or UnicodeCategory.DecimalDigitNumber
            or UnicodeCategory.ConnectorPunctuation;
    }

    private string Ident()
    {
        var sb = new StringBuilder();
        bool first = true;
        while (_p < _s.Length)
        {
            char c = _s[_p];
            if (c == '\\')
            {
                if (_p + 1 >= _s.Length || _s[_p + 1] != 'u') throw Error("bad escape in a name");
                _p += 2;
                char u = (char)Hex(4);
                if (first ? !IsIdStart(u) : !IsIdPart(u)) throw Error("bad character in a name");
                sb.Append(u);
                first = false;
                continue;
            }
            if (first ? !IsIdStart(c) : !IsIdPart(c)) break;
            sb.Append(c);
            _p++;
            first = false;
        }
        if (sb.Length == 0) throw Error(_p < _s.Length ? $"unexpected '{_s[_p]}'" : "unexpected end of input");
        return sb.ToString();
    }

    private int Hex(int n)
    {
        int v = 0;
        for (int k = 0; k < n; k++)
        {
            if (_p >= _s.Length) throw Error("unexpected end of input");
            char c = _s[_p++];
            int d = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
            if (d < 0) throw Error("bad hex digit");
            v = v * 16 + d;
        }
        return v;
    }

    private string Str()
    {
        char q = _s[_p++];
        var sb = new StringBuilder();
        while (true)
        {
            if (_p >= _s.Length) throw Error("unterminated string");
            char c = _s[_p++];
            if (c == q) return sb.ToString();
            if (c == '\n' || c == '\r') throw Error("a line break in a string");
            if (c != '\\')
            {
                sb.Append(c);
                continue;
            }
            if (_p >= _s.Length) throw Error("unterminated string");
            char e = _s[_p++];
            switch (e)
            {
                case 'b': sb.Append('\b'); break;
                case 'f': sb.Append('\f'); break;
                case 'n': sb.Append('\n'); break;
                case 'r': sb.Append('\r'); break;
                case 't': sb.Append('\t'); break;
                case 'v': sb.Append('\v'); break;
                case '0':
                    if (_p < _s.Length && char.IsAsciiDigit(_s[_p])) throw Error("octal escapes aren't allowed");
                    sb.Append('\0');
                    break;
                case 'x': sb.Append((char)Hex(2)); break;
                case 'u': sb.Append((char)Hex(4)); break;
                case '\n': case '\u2028': case '\u2029': break;
                case '\r':
                    if (_p < _s.Length && _s[_p] == '\n') _p++;
                    break;
                default:
                    if (e >= '1' && e <= '9') throw Error("bad escape");
                    sb.Append(e);
                    break;
            }
        }
    }

    private JsNumber Number()
    {
        int start = _p;
        double sign = 1;
        if (_s[_p] == '+' || _s[_p] == '-')
        {
            if (_s[_p] == '-') sign = -1;
            _p++;
        }
        if (_p >= _s.Length) throw Error("unexpected end of input");
        if (Word("Infinity")) return new JsNumber(sign * double.PositiveInfinity);
        if (Word("NaN")) return new JsNumber(double.NaN);
        if (_s[_p] == '0' && _p + 1 < _s.Length && (_s[_p + 1] == 'x' || _s[_p + 1] == 'X'))
        {
            _p += 2;
            int h0 = _p;
            double hv = 0;
            while (_p < _s.Length && Uri.IsHexDigit(_s[_p]))
            {
                hv = hv * 16 + Convert.ToInt32(_s[_p].ToString(), 16);
                _p++;
            }
            if (_p == h0) throw Error("bad hex number");
            if (_p - h0 > 13) hv = (double)System.Numerics.BigInteger.Parse("0" + _s[h0.._p], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            return new JsNumber(sign * hv);
        }
        int digits0 = _p;
        bool any = false;
        if (_p < _s.Length && _s[_p] == '0')
        {
            _p++;
            any = true;
            if (_p < _s.Length && char.IsAsciiDigit(_s[_p])) throw Error("leading zeros aren't allowed");
        }
        else
        {
            while (_p < _s.Length && char.IsAsciiDigit(_s[_p]))
            {
                _p++;
                any = true;
            }
        }
        if (_p < _s.Length && _s[_p] == '.')
        {
            _p++;
            while (_p < _s.Length && char.IsAsciiDigit(_s[_p]))
            {
                _p++;
                any = true;
            }
        }
        if (!any)
        {
            _p = start;
            throw Error(_p < _s.Length ? $"unexpected '{_s[_p]}'" : "unexpected end of input");
        }
        if (_p < _s.Length && (_s[_p] == 'e' || _s[_p] == 'E'))
        {
            _p++;
            if (_p < _s.Length && (_s[_p] == '+' || _s[_p] == '-')) _p++;
            int e0 = _p;
            while (_p < _s.Length && char.IsAsciiDigit(_s[_p])) _p++;
            if (_p == e0) throw Error("bad exponent");
        }
        string text = _s[digits0.._p];
        if (text.StartsWith('.')) text = "0" + text;
        if (text.EndsWith('.')) text = text[..^1];
        text = text.Replace(".e", "e").Replace(".E", "E");
        double v = double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture);
        return new JsNumber(sign * v);
    }
}
