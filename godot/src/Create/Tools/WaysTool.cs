using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Ways (create/tools/ways.ts): which way a junction sends Driftlings when nobody guides them. Every
 * junction shows the game's arrows: gold where you've chosen, pale where the game picks the
 * straightest way on. Tap an arrow to send everyone that way; pick a junction to set it per way
 * they arrive.
 */
public sealed class WaysTool(Editor ed) : Tool(ed)
{
	public override string Id => "ways";
	public override string Felt => "butter";
	public override Show Show => new(Pucks: true, Arrows: true);

	public override string Help() => T("ways.help");

	public override Hit? Hover(Ptr p) => Ed.HandleAt(p, HitKind.Arrow, HitKind.Node);

	public override void Tap(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Arrow, HitKind.Node);
		if (h?.Kind == HitKind.Arrow)
		{
			var arrivals = Ed.WaysAt(h.Name).Keys.Where(k => k != h.Index).ToList();
			Ed.Doc.Edit(s =>
			{
				foreach (var inc in arrivals) SetWay(s, h.Name, inc, h.Index);
			});
			Ed.Doc.Select(Sel.OfNode(h.Name));
			return;
		}
		Ed.Doc.Select(h?.Kind == HitKind.Node ? Sel.OfNode(h.Name) : null);
	}

	public override void Panel(VBoxContainer box)
	{
		var s = S;
		var sel = Ed.Sel;
		var junctions = SP.Nodes(s).Keys.Where(n => Degree(s, n) >= 3).ToList();
		if (sel?.Kind != SelKind.Node || Degree(s, sel.Name) < 3)
		{
			box.AddChild(W.Section(T("ways.title"), W.Note(T("ways.note")),
				W.Note(junctions.Count > 0 ? T("ways.junctions", ("n", junctions.Count), ("list", string.Join(", ", junctions))) : T("ways.none"), true)));
			return;
		}
		var node = sel.Name;
		var ways = Ed.WaysAt(node);
		var at = Ops.EdgesAt(s, node);
		string Other(int k)
		{
			var e = SP.Edge(s, k)!;
			return SP.From(e) == node ? SP.To(e) : SP.From(e);
		}
		var sec = W.Section(T("ways.at", ("node", node)), W.Note(T("ways.perArrival"), true));
		foreach (var (inc, w) in ways)
		{
			sec.AddChild(W.Note($"<b>{T("ways.from", ("node", Other(inc)))}</b>"));
			var options = at.Where(k => k != inc).Select(k => (k.ToString(), $"→ {Other(k)}", "butter")).ToList();
			options.Add(("auto", T("ways.auto"), "stone"));
			sec.AddChild(W.Chips(options, w.own ? w.to.ToString() : "auto", id => Ed.Doc.Edit(sp => SetWay(sp, node, inc, id == "auto" ? null : int.Parse(id)))));
			if (!w.own) sec.AddChild(W.Note(T("ways.straightest", ("node", Other(w.to))), true));
		}
		box.AddChild(sec);
	}

	/** Set (or clear) the default way at `node` for Driftlings arriving along path `inc`. */
	static void SetWay(JsObject s, string node, int inc, int? to)
	{
		var edges = SP.Edges(s);
		string Ref(int k)
		{
			var e = SP.Edge(s, k)!;
			var other = SP.From(e) == node ? SP.To(e) : SP.From(e);
			var twins = edges.Count(x => x is JsObject o && ((SP.From(o) == node && SP.To(o) == other) || (SP.To(o) == node && SP.From(o) == other)));
			if (twins == 1 && !edges.Any(x => x is JsObject o && o["name"]?.AsString == other)) return other;
			if (e["name"]?.AsString is { } own) return own;
			var word = Ops.IdWord("path");
			var n = 1;
			while (edges.Any(x => x is JsObject o && o["name"]?.AsString == $"{word}{n}") || SP.HasNode(s, $"{word}{n}")) n++;
			e.Set("name", $"{word}{n}");
			return $"{word}{n}";
		}
		var from = Ref(inc);
		var list = new JsArray();
		if (SP.List(s, "defaults") is { } old)
			foreach (var v in old.Items)
				if (v is JsObject d && !(SP.Str(d, "node") == node && (SP.Str(d, "from") == from || Ops.EdgeRef(s, SP.Str(d, "from"), node) == inc))) list.Add(d);
		if (to is { } t) list.Add(new JsObject().Set("node", node).Set("from", from).Set("to", Ref(t)));
		if (list.Count > 0) s.Set("defaults", list);
		else s.Remove("defaults");
	}
}
