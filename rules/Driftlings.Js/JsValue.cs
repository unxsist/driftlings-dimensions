using System.Text;

namespace Driftlings.Js;

/// <summary>
/// A JSON value as JavaScript holds it: what the JSON5 reader makes, what levels are checked
/// and fingerprinted over, and what the JSON writer writes. C# <c>null</c> stands for
/// <c>undefined</c> (a missing field); <see cref="JsNull"/> is JSON's own null.
/// </summary>
public abstract class JsValue
{
    /// <summary>JavaScript's <c>typeof</c> for this value ("object" for null and arrays).</summary>
    public abstract string TypeOf { get; }

    /// <summary>Is this value truthy in JavaScript (<c>if (v)</c>)?</summary>
    public abstract bool Truthy { get; }

    /// <summary>JavaScript's <c>String(v)</c>.</summary>
    public abstract string ToJsString();

    /// <summary>The value as compact JSON (<c>JSON.stringify(v)</c>).</summary>
    public override string ToString() => JsonText.Write(this);

    /// <summary>Is <paramref name="v"/> defined and truthy?</summary>
    public static bool IsTruthy(JsValue? v) => v is not null && v.Truthy;

    /// <summary><c>String(v)</c>, with <c>undefined</c> for a missing value.</summary>
    public static string StringOf(JsValue? v) => v is null ? "undefined" : v.ToJsString();

    /// <summary>JavaScript's strict equality (<c>===</c>) between two values (objects by identity).</summary>
    public static bool StrictEquals(JsValue? a, JsValue? b)
    {
        if (a is null || b is null) return a is null && b is null;
        return (a, b) switch
        {
            (JsNumber x, JsNumber y) => x.Value == y.Value,
            (JsString x, JsString y) => x.Value == y.Value,
            (JsBool x, JsBool y) => x.Value == y.Value,
            (JsNull, JsNull) => true,
            _ => ReferenceEquals(a, b),
        };
    }

    /// <summary>The number, if this is one.</summary>
    public double? AsNumber => this is JsNumber n ? n.Value : null;

    /// <summary>The string, if this is one.</summary>
    public string? AsString => this is JsString s ? s.Value : null;

    /// <summary>A deep copy.</summary>
    public abstract JsValue Clone();
}

/// <summary>JSON's null.</summary>
public sealed class JsNull : JsValue
{
    /// <summary>The one null.</summary>
    public static readonly JsNull Instance = new();

    private JsNull() { }

    /// <inheritdoc />
    public override string TypeOf => "object";

    /// <inheritdoc />
    public override bool Truthy => false;

    /// <inheritdoc />
    public override string ToJsString() => "null";

    /// <inheritdoc />
    public override JsValue Clone() => this;
}

/// <summary>A boolean.</summary>
public sealed class JsBool(bool value) : JsValue
{
    /// <summary>true.</summary>
    public static readonly JsBool True = new(true);

    /// <summary>false.</summary>
    public static readonly JsBool False = new(false);

    /// <summary>The boolean.</summary>
    public bool Value { get; } = value;

    /// <summary>The shared instance for a boolean.</summary>
    public static JsBool Of(bool b) => b ? True : False;

    /// <inheritdoc />
    public override string TypeOf => "boolean";

    /// <inheritdoc />
    public override bool Truthy => Value;

    /// <inheritdoc />
    public override string ToJsString() => Value ? "true" : "false";

    /// <inheritdoc />
    public override JsValue Clone() => this;
}

/// <summary>A number (a double, as every JavaScript number is).</summary>
public sealed class JsNumber(double value) : JsValue
{
    /// <summary>The number.</summary>
    public double Value { get; } = value;

    /// <inheritdoc />
    public override string TypeOf => "number";

    /// <inheritdoc />
    public override bool Truthy => Value != 0 && !double.IsNaN(Value);

    /// <inheritdoc />
    public override string ToJsString() => ToString(Value);

    /// <summary>A number written as JavaScript writes it.</summary>
    public static string ToString(double v) => JsNumberText.ToString(v);

    /// <inheritdoc />
    public override JsValue Clone() => this;

    /// <summary>Is it finite (<c>Number.isFinite</c>)?</summary>
    public bool Finite => double.IsFinite(Value);
}

/// <summary>A string (UTF-16, as JavaScript's).</summary>
public sealed class JsString(string value) : JsValue
{
    /// <summary>The string.</summary>
    public string Value { get; } = value;

    /// <inheritdoc />
    public override string TypeOf => "string";

    /// <inheritdoc />
    public override bool Truthy => Value.Length > 0;

    /// <inheritdoc />
    public override string ToJsString() => Value;

    /// <inheritdoc />
    public override JsValue Clone() => this;
}

/// <summary>An array.</summary>
public sealed class JsArray : JsValue
{
    /// <summary>The items (<c>null</c> for a hole or <c>undefined</c>, which JSON writes as null).</summary>
    public List<JsValue?> Items { get; } = [];

    /// <summary>An empty array.</summary>
    public JsArray() { }

    /// <summary>An array of these items.</summary>
    public JsArray(IEnumerable<JsValue?> items) => Items.AddRange(items);

    /// <summary>How many items.</summary>
    public int Count => Items.Count;

    /// <summary>Item k, or <c>undefined</c> past the end.</summary>
    public JsValue? this[int k] => k >= 0 && k < Items.Count ? Items[k] : null;

    /// <summary>Add an item.</summary>
    public JsArray Add(JsValue? v)
    {
        Items.Add(v);
        return this;
    }

    /// <summary>Add a number.</summary>
    public JsArray Add(double v) => Add(new JsNumber(v));

    /// <summary>An array of numbers.</summary>
    public static JsArray OfNumbers(IEnumerable<double> xs) => new(xs.Select(x => (JsValue?)new JsNumber(x)));

    /// <summary>An array of integers.</summary>
    public static JsArray OfInts(IEnumerable<int> xs) => new(xs.Select(x => (JsValue?)new JsNumber(x)));

    /// <inheritdoc />
    public override string TypeOf => "object";

    /// <inheritdoc />
    public override bool Truthy => true;

    /// <inheritdoc />
    public override string ToJsString() => string.Join(",", Items.Select(v => v is null || v is JsNull ? "" : v.ToJsString()));

    /// <inheritdoc />
    public override JsValue Clone() => new JsArray(Items.Select(v => v?.Clone()));
}

/// <summary>
/// An object, keeping JavaScript's property order: integer-like keys (array indices) first in
/// ascending order, then the rest in the order they were added. Setting a key that's already
/// there keeps its place.
/// </summary>
public sealed class JsObject : JsValue
{
    private readonly List<string> _order = [];
    private readonly Dictionary<string, JsValue?> _map = new(StringComparer.Ordinal);

    /// <summary>Is <paramref name="key"/> its own property (<c>hasOwnProperty</c>)?</summary>
    public bool Has(string key) => _map.ContainsKey(key);

    /// <summary>The value at <paramref name="key"/> (<c>undefined</c> if absent or undefined).</summary>
    public JsValue? this[string key]
    {
        get => _map.TryGetValue(key, out var v) ? v : null;
        set => Set(key, value);
    }

    /// <summary>Set a property (a new key goes last in its group; an old one keeps its place).</summary>
    public JsObject Set(string key, JsValue? value)
    {
        if (!_map.ContainsKey(key)) _order.Add(key);
        _map[key] = value;
        return this;
    }

    /// <summary>Set a number property.</summary>
    public JsObject Set(string key, double value) => Set(key, new JsNumber(value));

    /// <summary>Set a string property.</summary>
    public JsObject Set(string key, string value) => Set(key, new JsString(value));

    /// <summary>Set a boolean property.</summary>
    public JsObject Set(string key, bool value) => Set(key, JsBool.Of(value));

    /// <summary>Remove a property.</summary>
    public bool Remove(string key)
    {
        if (!_map.Remove(key)) return false;
        _order.Remove(key);
        return true;
    }

    /// <summary>The keys in JavaScript's order (<c>Object.keys</c>, including keys holding undefined).</summary>
    public List<string> Keys
    {
        get
        {
            var idx = new List<(ulong n, string k)>();
            var rest = new List<string>();
            foreach (var k in _order)
            {
                if (IsArrayIndex(k, out ulong n)) idx.Add((n, k));
                else rest.Add(k);
            }
            idx.Sort((a, b) => a.n.CompareTo(b.n));
            var all = new List<string>(_order.Count);
            all.AddRange(idx.Select(p => p.k));
            all.AddRange(rest);
            return all;
        }
    }

    /// <summary>The properties in JavaScript's order (<c>Object.entries</c>).</summary>
    public IEnumerable<KeyValuePair<string, JsValue?>> Entries => Keys.Select(k => new KeyValuePair<string, JsValue?>(k, _map[k]));

    /// <summary>How many properties.</summary>
    public int Count => _order.Count;

    /// <summary>Is <paramref name="k"/> an array index: a canonical decimal below 2³² − 1?</summary>
    public static bool IsArrayIndex(string k, out ulong n)
    {
        n = 0;
        if (k.Length == 0 || k.Length > 10) return false;
        if (k.Length > 1 && k[0] == '0') return false;
        foreach (char c in k)
        {
            if (c < '0' || c > '9') return false;
            n = n * 10 + (ulong)(c - '0');
        }
        return n < 4294967295UL;
    }

    /// <inheritdoc />
    public override string TypeOf => "object";

    /// <inheritdoc />
    public override bool Truthy => true;

    /// <inheritdoc />
    public override string ToJsString() => "[object Object]";

    /// <inheritdoc />
    public override JsValue Clone()
    {
        var o = new JsObject();
        foreach (var k in _order) o.Set(k, _map[k]?.Clone());
        return o;
    }
}

/// <summary>Small helpers for reading a <see cref="JsValue"/> tree.</summary>
public static class JsValueExtensions
{
    /// <summary>Is it a plain object (not null, not an array)?</summary>
    public static bool IsObj(this JsValue? v) => v is JsObject;

    /// <summary>Is it a finite number (<c>typeof v === "number" &amp;&amp; Number.isFinite(v)</c>)?</summary>
    public static bool IsNum(this JsValue? v) => v is JsNumber n && double.IsFinite(n.Value);

    /// <summary>Is it a whole finite number?</summary>
    public static bool IsInt(this JsValue? v) => v is JsNumber n && JsMath.IsInteger(n.Value);

    /// <summary>Is it a string?</summary>
    public static bool IsStr(this JsValue? v) => v is JsString;

    /// <summary>The number (callers have checked it is one).</summary>
    public static double Num(this JsValue? v) => ((JsNumber)v!).Value;

    /// <summary>The string (callers have checked it is one).</summary>
    public static string Str(this JsValue? v) => ((JsString)v!).Value;

    /// <summary>Escape a string for a message.</summary>
    internal static string Quote(string s)
    {
        var sb = new StringBuilder();
        JsonText.WriteString(sb, s);
        return sb.ToString();
    }
}
