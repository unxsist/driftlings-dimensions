using System;
using System.Collections.Generic;
using Driftlings.Js;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * The inspector parts of the context panel (create/tools/inspect.ts), shared by the tools that
 * pick points, paths and bends: what the thing is, its name and height, the roles a point can
 * have, and the buttons to change or remove it.
 */
public static class Inspect
{
	static string T(string key, params (string, object)[] vars) => Ui.Words.T(key, vars);

	/** Make one point the way in (or home): the old one stops being it. */
	public static void SetRole(Editor ed, string name, string role)
	{
		ed.Doc.Edit(s =>
		{
			foreach (var (_, v) in SP.Nodes(s).Entries) if (v is JsObject o) o.Remove(role);
			if (SP.Node(s, name) is not { } n) return;
			n.Set(role, true);
			n.Remove(role == "entrance" ? "exit" : "entrance");
			n.Remove("void");
		});
	}

	static List<double> NeighbourHeights(JsObject s, string name)
	{
		var list = new List<double>();
		foreach (var v in SP.Edges(s))
			if (v is JsObject e)
			{
				var other = SP.From(e) == name ? SP.To(e) : SP.To(e) == name ? SP.From(e) : null;
				if (other != null) list.Add(SP.Node(s, other) is { } o ? SP.H(o) : 0);
			}
		return list;
	}

	public static void Node(Editor ed, VBoxContainer box, string name)
	{
		var s = ed.Spec;
		if (SP.Node(s, name) is not { } n) return;
		var what = SP.Flag(n, "entrance") ? T("rules.wayIn") : SP.Flag(n, "exit") ? T("create.home") : SP.Flag(n, "void") ? T("inspect.openSky") : Degree(s, name) >= 3 ? T("inspect.junction") : T("inspect.point");
		var roles = W.Actions(
			W.Pill(T("inspect.wayIn"), SP.Flag(n, "entrance") ? "lilac" : "cream", () => SetRole(ed, name, "entrance"), null, 44),
			W.Pill(T("create.home"), SP.Flag(n, "exit") ? "butter" : "cream", () => SetRole(ed, name, "exit"), null, 44));
		box.AddChild(W.Section(what,
			W.Field(T("create.name"), name, 24, v =>
			{
				ed.Doc.Edit(sp => Ops.RenameNode(sp, name, v));
				if (SP.HasNode(ed.Spec, v)) ed.Doc.Select(Sel.OfNode(v));
			}, check: v => v == name ? null : !Ops.NameOk(v) ? T("inspect.nameChars") : SP.HasNode(s, v) || (SP.Obj(s, "beacons")?.Has(v) ?? false) ? T("inspect.nameTaken") : null),
			SP.Flag(n, "void") ? null : W.Stepper(T("create.height"), SP.H(n), -20, 40, v => ed.Doc.Edit(sp => SP.Node(sp, name)!.Set("h", v)), 0.5, Editor.FmtH, T("inspect.halfStep")),
			roles,
			W.Toggle(T("inspect.openSky"), T("inspect.openSkySub"), SP.Flag(n, "void"), on => ed.Doc.Edit(sp =>
			{
				var m = SP.Node(sp, name)!;
				var nb = NeighbourHeights(sp, name);
				if (on)
				{
					m.Set("void", true);
					m.Remove("entrance");
					m.Remove("exit");
					// Open sky lies well below the island (a fall off it).
					var low = 0.0;
					foreach (var h in nb) low = Math.Min(low, h);
					m.Set("h", Math.Min(SP.H(m), low - 9));
				}
				else
				{
					m.Remove("void");
					if (nb.Count > 0)
					{
						var low = double.PositiveInfinity;
						foreach (var h in nb) low = Math.Min(low, h);
						m.Set("h", Math.Max(SP.H(m), low));
					}
				}
			})),
			W.Toggle(T("create.switchStone"), T("inspect.switchSub"), SP.Flag(n, "switch"), on => ed.Doc.Edit(sp => SP.SetFlag(SP.Node(sp, name)!, "switch", on))),
			SP.Str(s, "world") == "crystal" || SP.Flag(n, "facet") ? W.Toggle(T("create.prismSpot"), T("inspect.prismSub"), SP.Flag(n, "facet"), on => ed.Doc.Edit(sp => SP.SetFlag(SP.Node(sp, name)!, "facet", on))) : null,
			W.Toggle(T("dress.lanternPost"), T("inspect.lanternSub"), SP.Flag(n, "lantern"), on => ed.Doc.Edit(sp => SP.SetFlag(SP.Node(sp, name)!, "lantern", on)))));
		var row = W.Actions();
		if (Degree(s, name) == 2 && !SP.Flag(n, "entrance") && !SP.Flag(n, "exit"))
			row.AddChild(W.Pill(T("inspect.smoothThrough"), "cream", () =>
			{
				ed.Doc.Edit(sp => Ops.MergeAt(sp, name));
				ed.Doc.Select(null);
			}));
		row.AddChild(W.Pill(T("create.deletePoint"), "rose", () =>
		{
			ed.Doc.Edit(sp => Ops.DeleteNode(sp, name));
			ed.Doc.Select(null);
		}));
		box.AddChild(row);
	}

	public static void Edge(Editor ed, VBoxContainer box, int k, bool kindPicker = true)
	{
		var s = ed.Spec;
		if (SP.Edge(s, k) is not { } e) return;
		var kind = SP.Kind(e);
		var width = SP.Num(e, "width", 1.6);
		box.AddChild(W.Section(Art.KindName(kind),
			W.Note($"{Art.KindWhat(kind)} {T("inspect.fromTo", ("from", SP.From(e)), ("to", SP.To(e)))}"),
			kindPicker ? W.Actions(W.Pill(T("create.changeKind"), "peach", () =>
			{
				ed.SetTool("links");
				ed.Doc.Select(Sel.OfEdge(k));
			})) : null,
			Ops.IsOneWay(kind) ? W.Actions(W.Pill(T("create.turnRound"), "cream", () => ed.Doc.Edit(sp => Ops.FlipEdge(sp, k)))) : null,
			kind is "walk" or "tunnel" or "blast" or "gate" or "door" or "cart"
				? W.Chips([("narrow", T("inspect.narrow"), "moss"), ("normal", T("inspect.normal"), "moss"), ("wide", T("inspect.wide"), "moss")], width < 1.3 ? "narrow" : width > 2 ? "wide" : "normal", id => ed.Doc.Edit(sp =>
				{
					var x = SP.Edge(sp, k)!;
					if (id == "normal") x.Remove("width");
					else x.Set("width", id == "narrow" ? 1.1 : 2.4);
				}))
				: null,
			W.Chips([("easy", T("inspect.easy"), "moss"), ("hard", T("inspect.hard"), "moss"), ("secret", T("inspect.secret"), "moss")], e["route"]?.AsString ?? "easy", id => ed.Doc.Edit(sp =>
			{
				if (id == "easy") SP.Edge(sp, k)!.Remove("route");
				else SP.Edge(sp, k)!.Set("route", id);
			})),
			kind == "walk" ? W.Toggle(T("inspect.cave"), T("inspect.caveSub"), SP.Flag(e, "cave"), on => ed.Doc.Edit(sp => SP.SetFlag(SP.Edge(sp, k)!, "cave", on))) : null,
			kind == "walk" && SP.Count(s, "brooks") > 0 ? W.Toggle(T("inspect.deck"), null, SP.Flag(e, "deck"), on => ed.Doc.Edit(sp => SP.SetFlag(SP.Edge(sp, k)!, "deck", on))) : null));
		box.AddChild(W.Actions(W.Pill(T("create.deletePath"), "rose", () =>
		{
			ed.Doc.Edit(sp => Ops.DeleteEdges(sp, [k]));
			ed.Doc.Select(null);
		})));
	}

	public static void Via(Editor ed, VBoxContainer box, int k, int i)
	{
		var s = ed.Spec;
		if (SP.Edge(s, k) is not { } e || SP.Via(e)?[i] == null) return;
		var (h, own) = ViaHeight(s, k, i);
		box.AddChild(W.Section(T("inspect.bend"),
			W.Note(T(own ? "inspect.bendOwn" : "inspect.bendAuto")),
			W.Stepper(T("create.height"), Ops.SnapH(h), -20, 40, v => ed.Doc.Edit(sp => Ops.SetViaH(sp, k, i, v)), 0.5, Editor.FmtH, T(own ? "inspect.itsOwn" : "inspect.automatic")),
			W.Actions(
				own ? W.Pill(T("create.smooth"), "cream", () => ed.Doc.Edit(sp => Ops.SetViaH(sp, k, i, null))) : null,
				W.Pill(T("create.deleteBend"), "rose", () =>
				{
					ed.Doc.Edit(sp => Ops.DeleteVia(sp, k, i));
					ed.Doc.Select(Sel.OfEdge(k));
				}))));
	}
}
