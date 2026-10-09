using System;
using System.Collections.Generic;
using Driftlings.Js;

namespace Driftlings.Create;

/**
 * Reading and writing a level as it's written (its JSON tree, levels3's LevelSpec), for the
 * editor: the points by name, the paths in order, and the small shapes inside them ([x, z] places,
 * flags that are there or not). Everything works on the tree in place, so an edit is a change to
 * the very spec the rules check and compile.
 */
public static class Spec
{
	/** The height of h = 0 (levels3's BASE_Y). */
	public const float BaseY = 14;

	/** The points, by name (made if missing). */
	public static JsObject Nodes(JsObject s)
	{
		if (s["nodes"] is JsObject n) return n;
		var made = new JsObject();
		s.Set("nodes", made);
		return made;
	}

	/** The paths, in order (made if missing). */
	public static List<JsValue?> Edges(JsObject s)
	{
		if (s["edges"] is JsArray a) return a.Items;
		var made = new JsArray();
		s.Set("edges", made);
		return made.Items;
	}

	public static int EdgeCount(JsObject s) => s["edges"] is JsArray a ? a.Count : 0;

	/** Path k (null past the end). */
	public static JsObject? Edge(JsObject s, int k) => s["edges"] is JsArray a && k >= 0 && k < a.Count ? a.Items[k] as JsObject : null;

	/** A point by name (null: none). */
	public static JsObject? Node(JsObject s, string name) => s["nodes"] is JsObject n ? n[name] as JsObject : null;

	public static bool HasNode(JsObject s, string name) => Node(s, name) != null;

	public static string Str(JsObject o, string k) => o[k]?.AsString ?? "";

	public static double Num(JsObject o, string k, double d = 0) => o[k]?.AsNumber ?? d;

	/** A flag (`entrance: true`…): truthy or not. */
	public static bool Flag(JsObject o, string k) => JsValue.IsTruthy(o[k]);

	/** Set a flag (or take it away). */
	public static void SetFlag(JsObject o, string k, bool on)
	{
		if (on) o.Set(k, true);
		else o.Remove(k);
	}

	public static string From(JsObject e) => Str(e, "from");
	public static string To(JsObject e) => Str(e, "to");

	/** A path's kind ("walk" unset). */
	public static string Kind(JsObject e) => e["kind"]?.AsString ?? "walk";

	/** An [x, z] place. */
	public static (double X, double Z) XZ(JsValue? v) => v is JsArray a && a.Count >= 2 ? (a[0]?.AsNumber ?? 0, a[1]?.AsNumber ?? 0) : (0, 0);

	public static (double X, double Z) At(JsObject o) => XZ(o["at"]);

	public static double H(JsObject n) => Num(n, "h");

	/** A new [x, z] (or [x, z, h]) array. */
	public static JsArray Pair(double x, double z) => new JsArray().Add(x).Add(z);

	public static JsArray Triple(double x, double z, double h) => new JsArray().Add(x).Add(z).Add(h);

	/** A path's bends ([x, z] or [x, z, h]), as written (null: none). */
	public static JsArray? Via(JsObject e) => e["via"] as JsArray;

	/** The bends as the rules' shape takes them. */
	public static List<(double X, double Z, double? H)> ViaList(JsObject e)
	{
		var list = new List<(double, double, double?)>();
		if (e["via"] is not JsArray a) return list;
		foreach (var v in a.Items)
			if (v is JsArray p && p.Count >= 2) list.Add((p[0]?.AsNumber ?? 0, p[1]?.AsNumber ?? 0, p.Count > 2 ? p[2]?.AsNumber : null));
		return list;
	}

	/** A list inside the spec (lands, brooks, props, collectibles, defaults), made if `make`. */
	public static JsArray? List(JsObject s, string k, bool make = false)
	{
		if (s[k] is JsArray a) return a;
		if (!make) return null;
		var made = new JsArray();
		s.Set(k, made);
		return made;
	}

	public static int Count(JsObject s, string k) => s[k] is JsArray a ? a.Count : 0;

	/** Drop an empty list (the file stays tidy). */
	public static void Tidy(JsObject s, string k)
	{
		if (s[k] is JsArray { Count: 0 }) s.Remove(k);
		if (s[k] is JsObject { Count: 0 }) s.Remove(k);
	}

	/** An object inside the spec (beacons, light, weather, decor, meta, skills), made if `make`. */
	public static JsObject? Obj(JsObject s, string k, bool make = false)
	{
		if (s[k] is JsObject o) return o;
		if (!make) return null;
		var made = new JsObject();
		s.Set(k, made);
		return made;
	}

	/** The light's sources and lanes (null: no light). */
	public static List<string> Sources(JsObject s)
	{
		var list = new List<string>();
		if (Obj(s, "light")?["sources"] is JsArray a) foreach (var v in a.Items) if (v?.AsString is { } n) list.Add(n);
		return list;
	}

	public static List<(string A, string B)> Lanes(JsObject s)
	{
		var list = new List<(string, string)>();
		if (Obj(s, "light")?["lanes"] is JsArray a)
			foreach (var v in a.Items)
				if (v is JsArray l && l.Count >= 2) list.Add((l[0]?.AsString ?? "", l[1]?.AsString ?? ""));
		return list;
	}

	/** Write the light back (or take it away when there's nothing left of it). */
	public static void SetLight(JsObject s, List<string> sources, List<(string A, string B)> lanes)
	{
		if (sources.Count == 0 && lanes.Count == 0)
		{
			s.Remove("light");
			return;
		}
		var src = new JsArray();
		foreach (var n in sources) src.Add(new JsString(n));
		var ln = new JsArray();
		foreach (var (a, b) in lanes) ln.Add(new JsArray().Add(new JsString(a)).Add(new JsString(b)));
		var L = Obj(s, "light", true)!;
		L.Set("sources", src);
		L.Set("lanes", ln);
	}

	/** A deep copy of a spec. */
	public static JsObject Clone(JsObject s) => (JsObject)s.Clone();

	/** A spec from its JSON (or JSON5) text. */
	public static JsObject Parse(string text) => (JsObject)Json5.Parse(text);

	public static string Write(JsObject s) => JsonText.Write(s);

	/** A number rounded to `digits` decimals, halves up (as Math.round does). */
	public static double Round(double v, int digits) => JsMath.Round(v * Math.Pow(10, digits)) / Math.Pow(10, digits);
}
