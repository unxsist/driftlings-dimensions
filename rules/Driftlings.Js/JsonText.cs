using System.Text;

namespace Driftlings.Js;

/// <summary>Writing JSON exactly as JavaScript's <c>JSON.stringify</c> does.</summary>
public static class JsonText
{
    /// <summary><c>JSON.stringify(v)</c> (compact), or <c>JSON.stringify(v, null, indent)</c> when indent &gt; 0.</summary>
    public static string Write(JsValue? v, int indent = 0)
    {
        var sb = new StringBuilder();
        if (v is null) return "undefined";
        Write(sb, v, indent, 0);
        return sb.ToString();
    }

    private static void Write(StringBuilder sb, JsValue v, int indent, int depth)
    {
        switch (v)
        {
            case JsNull:
                sb.Append("null");
                break;
            case JsBool b:
                sb.Append(b.Value ? "true" : "false");
                break;
            case JsNumber n:
                sb.Append(double.IsFinite(n.Value) ? JsNumberText.ToString(n.Value) : "null");
                break;
            case JsString s:
                WriteString(sb, s.Value);
                break;
            case JsArray a:
                if (a.Count == 0)
                {
                    sb.Append("[]");
                    break;
                }
                sb.Append('[');
                for (int k = 0; k < a.Count; k++)
                {
                    if (k > 0) sb.Append(',');
                    Newline(sb, indent, depth + 1);
                    var item = a.Items[k];
                    if (item is null) sb.Append("null");
                    else Write(sb, item, indent, depth + 1);
                }
                Newline(sb, indent, depth);
                sb.Append(']');
                break;
            case JsObject o:
                {
                    bool any = false;
                    sb.Append('{');
                    foreach (var (k, val) in o.Entries)
                    {
                        if (val is null) continue;
                        if (any) sb.Append(',');
                        any = true;
                        Newline(sb, indent, depth + 1);
                        WriteString(sb, k);
                        sb.Append(indent > 0 ? ": " : ":");
                        Write(sb, val, indent, depth + 1);
                    }
                    if (any) Newline(sb, indent, depth);
                    sb.Append('}');
                    break;
                }
        }
    }

    private static void Newline(StringBuilder sb, int indent, int depth)
    {
        if (indent <= 0) return;
        sb.Append('\n');
        sb.Append(' ', indent * depth);
    }

    /// <summary>A string as JSON (quotes, escapes; lone surrogates as \u escapes, as ES2019 does).</summary>
    public static void WriteString(StringBuilder sb, string s)
    {
        sb.Append('"');
        for (int k = 0; k < s.Length; k++)
        {
            char c = s[k];
            switch (c)
            {
                case '"': sb.Append("\\\""); continue;
                case '\\': sb.Append("\\\\"); continue;
                case '\b': sb.Append("\\b"); continue;
                case '\f': sb.Append("\\f"); continue;
                case '\n': sb.Append("\\n"); continue;
                case '\r': sb.Append("\\r"); continue;
                case '\t': sb.Append("\\t"); continue;
            }
            if (c < 0x20)
            {
                sb.Append("\\u").Append(((int)c).ToString("x4"));
                continue;
            }
            if (char.IsHighSurrogate(c))
            {
                if (k + 1 < s.Length && char.IsLowSurrogate(s[k + 1]))
                {
                    sb.Append(c).Append(s[k + 1]);
                    k++;
                    continue;
                }
                sb.Append("\\u").Append(((int)c).ToString("x4"));
                continue;
            }
            if (char.IsLowSurrogate(c))
            {
                sb.Append("\\u").Append(((int)c).ToString("x4"));
                continue;
            }
            sb.Append(c);
        }
        sb.Append('"');
    }
}
