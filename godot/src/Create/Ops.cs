using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using static Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Changes to a level spec that keep it whole (create/ops.ts): points renamed, removed or split
 * keep the junction defaults, treasures, gate switches and light that name them pointing at the
 * right things. All of them change the spec in place (call them inside `doc.Edit`).
 */
public static class Ops
{
	/** Kinds that only go one way (levels3's ONE_WAY). */
	public static readonly string[] OneWay = ["drop", "dig", "climb", "lift", "bounce", "cart", "gust", "updraft"];
	/** Kinds that only go up (from the low end to the high end), and down. */
	static readonly string[] Upward = ["climb", "lift", "bounce", "updraft"];
	static readonly string[] Downward = ["drop", "dig"];
	/** Kinds a light point can power. */
	public static readonly string[] Powered = ["door", "lift", "rune"];

	public static bool IsOneWay(string kind) => Array.IndexOf(OneWay, kind) >= 0;

	/** A path's name: its own, or "from-to". */
	public static string EdgeName(JsObject e) => e["name"]?.AsString ?? $"{From(e)}-{To(e)}";

	/** The path a reference names (as compile() reads it), or -1. */
	public static int EdgeRef(JsObject s, string r, string? at = null)
	{
		var edges = Edges(s);
		for (var k = 0; k < edges.Count; k++) if (edges[k] is JsObject e && e["name"]?.AsString == r) return k;
		if (at != null)
			for (var k = 0; k < edges.Count; k++)
				if (edges[k] is JsObject e && ((From(e) == at && To(e) == r) || (To(e) == at && From(e) == r))) return k;
		for (var k = 0; k < edges.Count; k++) if (edges[k] is JsObject e && EdgeName(e) == r) return k;
		return -1;
	}

	/** Points and beacons share one namespace. */
	static bool Taken(JsObject s, string n) => HasNode(s, n) || (Obj(s, "beacons")?.Has(n) ?? false);

	/** The word a new point, fork, beacon or path is named after ("point1"), in the player's language. */
	public static string IdWord(string kind) => Ui.Words.T($"create.id.{kind}");

	/** A fresh name: `base1`, `base2`… */
	public static string FreshName(JsObject s, string b)
	{
		for (var k = 1; ; k++) if (!Taken(s, $"{b}{k}")) return $"{b}{k}";
	}

	static string FreshEdgeName(JsObject s)
	{
		var word = IdWord("path");
		for (var k = 1; ; k++)
		{
			var n = $"{word}{k}";
			if (!Edges(s).Any(e => e is JsObject o && o["name"]?.AsString == n) && !HasNode(s, n)) return n;
		}
	}

	/** Junction defaults and treasures with their paths as indices (so paths can move about). */
	sealed class Refs
	{
		public readonly List<(string node, int from, int to)> Defaults = [];
		public readonly List<(int edge, double at)> Treasures = [];
	}

	static Refs ReadRefs(JsObject s)
	{
		var r = new Refs();
		if (s["defaults"] is JsArray d)
			foreach (var v in d.Items)
				if (v is JsObject o)
				{
					var node = Str(o, "node");
					r.Defaults.Add((node, EdgeRef(s, Str(o, "from"), node), EdgeRef(s, Str(o, "to"), node)));
				}
		if (s["collectibles"] is JsArray c)
			foreach (var v in c.Items)
				if (v is JsObject o) r.Treasures.Add((EdgeRef(s, Str(o, "edge")), Num(o, "at")));
		return r;
	}

	/**
	 * Write the references back, in the simplest form that's unambiguous: a junction default names
	 * the neighbouring point (or the path's name, when two paths join the same points); a treasure
	 * names its path (giving the path a name when its from-to name isn't unique).
	 */
	static void WriteRefs(JsObject s, Refs r)
	{
		var edges = Edges(s);
		string? At(string node, int k)
		{
			if (Edge(s, k) is not { } e || (From(e) != node && To(e) != node)) return null;
			var other = From(e) == node ? To(e) : From(e);
			var twins = edges.Count(x => x is JsObject o && ((From(o) == node && To(o) == other) || (To(o) == node && From(o) == other)));
			if (twins == 1 && !edges.Any(x => x is JsObject o && o["name"]?.AsString == other)) return other;
			if (e["name"]?.AsString == null) e.Set("name", FreshEdgeName(s));
			return Str(e, "name");
		}
		var defaults = new JsArray();
		foreach (var (node, f, t) in r.Defaults)
		{
			if (!HasNode(s, node)) continue;
			string? from = At(node, f), to = At(node, t);
			if (from != null && to != null && f != t) defaults.Add(new JsObject().Set("node", node).Set("from", from).Set("to", to));
		}
		if (defaults.Count > 0) s.Set("defaults", defaults);
		else s.Remove("defaults");
		var treasures = new JsArray();
		foreach (var (k, at) in r.Treasures)
		{
			if (Edge(s, k) is not { } e) continue;
			var plain = $"{From(e)}-{To(e)}";
			if (e["name"]?.AsString == null && edges.Count(x => x is JsObject o && EdgeName(o) == plain) > 1) e.Set("name", FreshEdgeName(s));
			treasures.Add(new JsObject().Set("edge", EdgeName(e)).Set("at", Round(at, 3)));
		}
		if (treasures.Count > 0) s.Set("collectibles", treasures);
		else s.Remove("collectibles");
	}

	/** Change the paths with their references kept: `f` changes the paths and moves the references (path -1: gone). */
	static void WithRefs(JsObject s, Action<Refs> f)
	{
		var r = ReadRefs(s);
		f(r);
		r.Defaults.RemoveAll(d => d.from < 0 || d.to < 0);
		r.Treasures.RemoveAll(t => t.edge < 0);
		WriteRefs(s, r);
	}

	// ─── Points ──────────────────────────────────────────────────────────────

	public static string AddNode(JsObject s, double x, double z, double h, string? b = null)
	{
		var name = FreshName(s, b ?? IdWord("point"));
		Nodes(s).Set(name, new JsObject().Set("at", Pair(R(x), R(z))).Set("h", h));
		return name;
	}

	public static int AddEdge(JsObject s, string from, string to, IReadOnlyList<(double X, double Z)>? via = null)
	{
		var e = new JsObject().Set("from", from).Set("to", to);
		if (via is { Count: > 0 })
		{
			var a = new JsArray();
			foreach (var (x, z) in via) a.Add(Pair(R(x), R(z)));
			e.Set("via", a);
		}
		Edges(s).Add(e);
		return Edges(s).Count - 1;
	}

	/** Remove these paths (and the treasures on them, the defaults that use them). */
	public static void DeleteEdges(JsObject s, IReadOnlyCollection<int> ks)
	{
		var gone = new HashSet<int>(ks);
		WithRefs(s, r =>
		{
			var edges = Edges(s);
			var map = new int[edges.Count];
			var n = 0;
			for (var k = 0; k < edges.Count; k++) map[k] = gone.Contains(k) ? -1 : n++;
			var keep = new List<JsValue?>();
			for (var k = 0; k < edges.Count; k++) if (!gone.Contains(k)) keep.Add(edges[k]);
			edges.Clear();
			edges.AddRange(keep);
			int To(int old) => old >= 0 && old < map.Length ? map[old] : -1;
			for (var i = 0; i < r.Defaults.Count; i++) r.Defaults[i] = (r.Defaults[i].node, To(r.Defaults[i].from), To(r.Defaults[i].to));
			for (var i = 0; i < r.Treasures.Count; i++) r.Treasures[i] = (To(r.Treasures[i].edge), r.Treasures[i].at);
		});
	}

	/** The paths touching a point. */
	public static List<int> EdgesAt(JsObject s, string name)
	{
		var list = new List<int>();
		var edges = Edges(s);
		for (var k = 0; k < edges.Count; k++) if (edges[k] is JsObject e && (From(e) == name || To(e) == name)) list.Add(k);
		return list;
	}

	/** Remove a point, the paths that touch it, and every mention of it. */
	public static void DeleteNode(JsObject s, string name)
	{
		DeleteEdges(s, EdgesAt(s, name));
		Nodes(s).Remove(name);
		foreach (var v in Edges(s))
		{
			if (v is not JsObject e) continue;
			if (e["pad"]?.AsString == name) e.Remove("pad");
			if (e["power"]?.AsString == name) e.Remove("power");
		}
		ForgetLightPoint(s, name);
	}

	/** A name a point may have. */
	public static bool NameOk(string n)
	{
		if (n.Length is < 1 or > 24) return false;
		foreach (var c in n) if (!(char.IsAsciiLetterOrDigit(c) || c is '_' or '-')) return false;
		return true;
	}

	/** Give a point a new name everywhere it's mentioned. */
	public static bool RenameNode(JsObject s, string from, string to)
	{
		if (from == to || Taken(s, to) || !NameOk(to)) return false;
		var r = ReadRefs(s);
		var nodes = new JsObject();
		// Keep the order (the first-written point order is the sim's node order).
		foreach (var (k, v) in Nodes(s).Entries) nodes.Set(k == from ? to : k, v);
		s.Set("nodes", nodes);
		foreach (var v in Edges(s))
		{
			if (v is not JsObject e) continue;
			if (From(e) == from) e.Set("from", to);
			if (To(e) == from) e.Set("to", to);
			if (e["pad"]?.AsString == from) e.Set("pad", to);
			if (e["power"]?.AsString == from) e.Set("power", to);
		}
		for (var i = 0; i < r.Defaults.Count; i++) if (r.Defaults[i].node == from) r.Defaults[i] = (to, r.Defaults[i].from, r.Defaults[i].to);
		if (Obj(s, "light") != null)
		{
			var src = Sources(s).ConvertAll(x => x == from ? to : x);
			var lanes = Lanes(s).ConvertAll(l => (l.A == from ? to : l.A, l.B == from ? to : l.B));
			SetLight(s, src, lanes);
		}
		WriteRefs(s, r);
		return true;
	}

	/** The bends' line of a path in x, z: its ends and bends. */
	static List<(double X, double Z)> Poly(JsObject s, JsObject e)
	{
		var poly = new List<(double, double)> { At(Node(s, From(e))!) };
		foreach (var v in ViaList(e)) poly.Add((v.X, v.Z));
		poly.Add(At(Node(s, To(e))!));
		return poly;
	}

	/** Which stretch of the bends' line (x, z) falls nearest, and how far along it. */
	static (int seg, double t) NearestSeg(List<(double X, double Z)> poly, double x, double z)
	{
		double best = double.PositiveInfinity, tSeg = 0;
		var seg = 0;
		for (var i = 0; i < poly.Count - 1; i++)
		{
			var (ax, az) = poly[i];
			var (bx, bz) = poly[i + 1];
			double vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
			if (l2 == 0) l2 = 1;
			var t = Math.Max(0, Math.Min(1, ((x - ax) * vx + (z - az) * vz) / l2));
			var d = Math.Sqrt((x - ax - vx * t) * (x - ax - vx * t) + (z - az - vz * t) * (z - az - vz * t));
			if (d < best)
			{
				best = d;
				seg = i;
				tSeg = t;
			}
		}
		return (seg, tSeg);
	}

	static JsArray ViaSlice(JsObject e, int from, int to)
	{
		var a = new JsArray();
		if (Via(e) is { } via) for (var i = from; i < Math.Min(to, via.Count); i++) a.Add(via[i]?.Clone());
		return a;
	}

	/**
	 * Split path k at (x, z) with a new point there (height `h`): two paths, its bends shared out,
	 * treasures and defaults following. Returns the new point's name.
	 */
	public static string SplitEdge(JsObject s, int k, double x, double z, double h)
	{
		var e = Edge(s, k)!;
		var name = FreshName(s, IdWord("fork"));
		var poly = Poly(s, e);
		var (seg, tSeg) = NearestSeg(poly, x, z);
		// The share of the path's length before the split (for treasures).
		var lens = new List<double>();
		for (var i = 1; i < poly.Count; i++) lens.Add(Math.Sqrt(Math.Pow(poly[i].X - poly[i - 1].X, 2) + Math.Pow(poly[i].Z - poly[i - 1].Z, 2)));
		var total = lens.Sum();
		if (total == 0) total = 1;
		var before = (lens.Take(seg).Sum() + lens[seg] * tSeg) / total;
		Nodes(s).Set(name, new JsObject().Set("at", Pair(R(x), R(z))).Set("h", Round(h, 1)));
		var viaCount = Via(e)?.Count ?? 0;
		var first = (JsObject)e.Clone();
		var second = (JsObject)e.Clone();
		first.Set("to", name);
		second.Set("from", name);
		first.Remove("name");
		second.Remove("name");
		if (e["name"]?.AsString is { } own) first.Set("name", own);
		first.Set("via", ViaSlice(e, 0, seg));
		second.Set("via", ViaSlice(e, seg, viaCount));
		foreach (var half in new[] { first, second }) if (Via(half) is not { Count: > 0 }) half.Remove("via");
		var eTo = To(e);
		WithRefs(s, r =>
		{
			var edges = Edges(s);
			edges.RemoveAt(k);
			edges.InsertRange(k, [first, second]);
			int To(int old, string? node = null) => old < k ? old : old > k ? old + 1 : node == eTo ? k + 1 : k;
			for (var i = 0; i < r.Defaults.Count; i++)
			{
				var d = r.Defaults[i];
				r.Defaults[i] = (d.node, To(d.from, d.node), To(d.to, d.node));
			}
			// Treasures past the split move to the second half.
			for (var i = 0; i < r.Treasures.Count; i++)
			{
				var (te, at) = r.Treasures[i];
				if (te != k) r.Treasures[i] = (To(te), at);
				else if (at <= before) r.Treasures[i] = (k, at / Math.Max(1e-3, before));
				else r.Treasures[i] = (k + 1, (at - before) / Math.Max(1e-3, 1 - before));
			}
		});
		return name;
	}

	static JsObject Flipped(JsObject e)
	{
		var f = (JsObject)e.Clone();
		f.Set("from", To(e));
		f.Set("to", From(e));
		if (Via(f) is { } v) v.Items.Reverse();
		return f;
	}

	/** Join two paths that meet at a point with only those two: the point goes, its bend stays. */
	public static bool MergeAt(JsObject s, string name)
	{
		var ks = EdgesAt(s, name);
		var n = Node(s, name);
		if (ks.Count != 2 || n == null || Flag(n, "entrance") || Flag(n, "exit")) return false;
		JsObject a = Edge(s, ks[0])!, b = Edge(s, ks[1])!;
		if (Kind(a) != Kind(b)) return false;
		// Orient: a runs into the point, b runs out of it.
		var ain = To(a) == name ? a : Flipped(a);
		var bout = From(b) == name ? b : Flipped(b);
		var joined = (JsObject)ain.Clone();
		joined.Set("to", To(bout));
		var via = new JsArray();
		if (Via(ain) is { } va) foreach (var v in va.Items) via.Add(v?.Clone());
		var (x, z) = At(n);
		via.Add(Triple(x, z, H(n)));
		if (Via(bout) is { } vb) foreach (var v in vb.Items) via.Add(v?.Clone());
		joined.Set("via", via);
		joined.Remove("name");
		DeleteEdges(s, ks);
		Nodes(s).Remove(name);
		Edges(s).Add(joined);
		ForgetLightPoint(s, name);
		return true;
	}

	/** Turn a path round (one-way links go the other way). */
	public static void FlipEdge(JsObject s, int k)
	{
		var e = Edge(s, k)!;
		var (f, t) = (From(e), To(e));
		e.Set("from", t);
		e.Set("to", f);
		if (Via(e) is { } v) v.Items.Reverse();
	}

	static readonly string[] Bendy = ["walk", "bridge", "tunnel", "blast", "spirit", "crumble", "gate", "door", "cart"];

	/**
	 * Make path k this kind of link. One-way kinds are turned to go the way they must (climbs and
	 * lifts up, drops and digs down); what belonged to the old kind (a gate's switch, a door's power,
	 * a crumbling path's crossings) goes with it.
	 */
	public static void SetKind(JsObject s, int k, string kind)
	{
		var e = Edge(s, k)!;
		if (kind == "walk") e.Remove("kind");
		else e.Set("kind", kind);
		if (kind != "gate") e.Remove("pad");
		if (Array.IndexOf(Powered, kind) < 0) e.Remove("power");
		if (kind != "crumble") e.Remove("crossings");
		if (kind != "lift") e.Remove("stone");
		if (kind != "tide") e.Remove("tide");
		// Links take their own shape: bends only belong to walks, bridges and tunnels.
		if (Array.IndexOf(Bendy, kind) < 0) e.Remove("via");
		double ha = Node(s, From(e)) is { } A ? H(A) : 0, hb = Node(s, To(e)) is { } B ? H(B) : 0;
		if ((Array.IndexOf(Upward, kind) >= 0 && ha > hb) || (Array.IndexOf(Downward, kind) >= 0 && ha < hb)) FlipEdge(s, k);
	}

	// ─── Bends ───────────────────────────────────────────────────────────────

	/** A bend on path k at (x, z), slotted in where it falls along the path. Returns its index. */
	public static int AddVia(JsObject s, int k, double x, double z)
	{
		var e = Edge(s, k)!;
		var (seg, _) = NearestSeg(Poly(s, e), x, z);
		if (Via(e) is not { } via)
		{
			via = new JsArray();
			e.Set("via", via);
		}
		via.Items.Insert(Math.Min(seg, via.Count), Pair(R(x), R(z)));
		return seg;
	}

	public static void DeleteVia(JsObject s, int k, int i)
	{
		var e = Edge(s, k)!;
		if (Via(e) is { } via && i < via.Count) via.Items.RemoveAt(i);
		if (Via(e) is not { Count: > 0 }) e.Remove("via");
	}

	/** A bend's own height (or none: the smooth blend the game gives it). */
	public static void SetViaH(JsObject s, int k, int i, double? h)
	{
		var via = Via(Edge(s, k)!)!;
		var (x, z) = XZ(via[i]);
		via.Items[i] = h is { } v ? Triple(x, z, v) : Pair(x, z);
	}

	// ─── Light ───────────────────────────────────────────────────────────────

	/** A light point (beacon or path point) is gone: lanes and sources lose it. */
	public static void ForgetLightPoint(JsObject s, string name)
	{
		if (Obj(s, "light") == null) return;
		SetLight(s, Sources(s).FindAll(x => x != name), Lanes(s).FindAll(l => l.A != name && l.B != name));
	}

	public static void DeleteBeacon(JsObject s, string name)
	{
		if (Obj(s, "beacons") is { } b)
		{
			b.Remove(name);
			if (b.Count == 0) s.Remove("beacons");
		}
		foreach (var v in Edges(s)) if (v is JsObject e && e["power"]?.AsString == name) e.Remove("power");
		ForgetLightPoint(s, name);
	}

	public static void ToggleLane(JsObject s, string a, string b)
	{
		var lanes = Lanes(s);
		var k = lanes.FindIndex(l => (l.A == a && l.B == b) || (l.A == b && l.B == a));
		if (k >= 0) lanes.RemoveAt(k);
		else lanes.Add((a, b));
		SetLight(s, Sources(s), lanes);
	}

	public static void ToggleSource(JsObject s, string name)
	{
		var src = Sources(s);
		if (!src.Remove(name)) src.Add(name);
		SetLight(s, src, Lanes(s));
	}

	// ─── The whole level ─────────────────────────────────────────────────────

	/** Everything placed on the map with an [x, z]: points, bends, meadows, brooks, beacons, props. */
	static IEnumerable<(JsArray at, double r)> Places(JsObject s, bool trees = false)
	{
		foreach (var (_, v) in Nodes(s).Entries) if (v is JsObject n && n["at"] is JsArray a) yield return (a, 0);
		foreach (var v in Edges(s))
			if (v is JsObject e && Via(e) is { } via)
				foreach (var p in via.Items) if (p is JsArray pa) yield return (pa, 0);
		if (List(s, "lands") is { } lands) foreach (var v in lands.Items) if (v is JsObject l && l["at"] is JsArray a) yield return (a, Num(l, "r") - 4);
		if (List(s, "brooks") is { } brooks)
			foreach (var b in brooks.Items)
				if (b is JsArray ba) foreach (var p in ba.Items) if (p is JsArray pa) yield return (pa, 0);
		if (Obj(s, "beacons") is { } bs) foreach (var (_, v) in bs.Entries) if (v is JsObject b && b["at"] is JsArray a) yield return (a, 0);
		if (List(s, "props") is { } props) foreach (var v in props.Items) if (v is JsObject p && p["at"] is JsArray a) yield return (a, 0);
		if (trees && Obj(s, "decor")?["bigTrees"] is JsArray bt) foreach (var v in bt.Items) if (v is JsArray a) yield return (a, 0);
	}

	/**
	 * Keep everything on the map: the island grows from (0, 0), so nothing may stand closer than
	 * `margin` to it. If something does, the whole level slides over. Returns the slide, so the
	 * camera can follow.
	 */
	public static (double dx, double dz) KeepOnMap(JsObject s, double margin = 8)
	{
		double x0 = double.PositiveInfinity, z0 = double.PositiveInfinity;
		foreach (var (at, r) in Places(s))
		{
			var (x, z) = XZ(at);
			x0 = Math.Min(x0, x - r);
			z0 = Math.Min(z0, z - r);
		}
		double dx = x0 < margin ? Math.Ceiling(margin - x0) : 0, dz = z0 < margin ? Math.Ceiling(margin - z0) : 0;
		if (dx == 0 && dz == 0) return (0, 0);
		ShiftAll(s, dx, dz);
		return (dx, dz);
	}

	public static void ShiftAll(JsObject s, double dx, double dz)
	{
		foreach (var (at, _) in Places(s, true).ToList())
		{
			var (x, z) = XZ(at);
			at.Items[0] = new JsNumber(R(x + dx));
			at.Items[1] = new JsNumber(R(z + dz));
		}
	}

	/** Positions are kept to a hundredth (tidy files, stable fingerprints). */
	public static double R(double v) => Round(v, 2);

	/** Heights snap to half a unit. */
	public static double SnapH(double v) => JsMath.Round(v * 2) / 2;
}
