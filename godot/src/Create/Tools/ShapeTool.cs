using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Shape (create/tools/shape.ts): heights. Every point and bend has a knob on a stalk: drag it up or
 * down (half a step at a time) and the paths round it re-tint as you go; the bubble says how high it
 * is and how that compares with its neighbour. "Pick several" (or Shift) lifts points together.
 * Bends without a height of their own follow a smooth blend: "Smooth" puts one back.
 */
public sealed class ShapeTool(Editor ed) : Tool(ed)
{
	/** Above a point, how high its knob stands (the overlay draws it there too). */
	const float Knob = 1.5f, ViaKnob = 1.1f;
	sealed record Lifting(Hit Hit, Vector3 Base, double From, Dictionary<string, double> Start);
	Lifting? _lifting;
	bool _several;

	public override string Id => "shape";
	public override string Felt => "sky";
	public override Show Show => new(Knobs: true, Pucks: true);

	public override string Help() => T(_lifting != null ? "shape.helpLifting" : "shape.help");

	public override Hit? Hover(Ptr p) => Ed.HandleAt(p, HitKind.Knob, HitKind.ViaKnob, HitKind.Node);

	public override bool Grab(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Knob, HitKind.ViaKnob);
		if (h == null) return false;
		if (h.Kind == HitKind.Knob)
		{
			var pos = NodePos(S, h.Name)!.Value;
			if (!Ed.Doc.Multi.Contains(h.Name))
			{
				Ed.Doc.Multi.Clear();
				Ed.Doc.Select(Sel.OfNode(h.Name));
			}
			var start = new Dictionary<string, double>();
			foreach (var n in Ed.Doc.Multi.Count > 0 ? Ed.Doc.Multi.ToList() : [h.Name]) if (SP.Node(S, n) is { } o) start[n] = SP.H(o);
			_lifting = new Lifting(h, pos, SP.H(SP.Node(S, h.Name)!), start);
		}
		else
		{
			var v = SP.Via(SP.Edge(S, h.Index)!)![h.K];
			var (vx, vz) = SP.XZ(v);
			var vh = ViaHeight(S, h.Index, h.K).h;
			Ed.Doc.Select(Sel.OfVia(h.Index, h.K));
			_lifting = new Lifting(h, new Vector3((float)vx, SP.BaseY + vh, (float)vz), vh, []);
		}
		Ed.Doc.Begin();
		Bubble();
		return true;
	}

	public override void Drag(Ptr p)
	{
		var L = _lifting;
		if (L == null) return;
		var off = (L.Hit.Kind == HitKind.Knob ? Knob : ViaKnob) * Ed.Overlay.S;
		if (Ed.Pick.Upright(p.At, L.Base + new Vector3(0, off, 0)) is not { } hit) return;
		var h = Math.Clamp(Ops.SnapH(hit.Y - off - SP.BaseY), -20, 40);
		var d = h - L.From;
		Ed.Doc.Live(s =>
		{
			if (L.Hit.Kind == HitKind.Knob)
				foreach (var (n, h0) in L.Start) SP.Node(s, n)?.Set("h", Math.Clamp(h0 + d, -20, 40));
			else Ops.SetViaH(s, L.Hit.Index, L.Hit.K, h);
		});
		Ed.TierAt = new Vector3(L.Base.X, SP.BaseY + (float)h, L.Base.Z);
		Bubble();
	}

	public override void Release(Ptr p)
	{
		_lifting = null;
		Ed.TierAt = null;
		Ed.Bubbles.Clear();
		Ed.Relabel();
	}

	/** "h 4.5 · +2 from fork1": how high, and against the nearest neighbour along a path. */
	void Bubble()
	{
		var L = _lifting;
		if (L == null) return;
		double h;
		string txt;
		if (L.Hit.Kind == HitKind.Knob)
		{
			var name = L.Hit.Name;
			h = SP.H(SP.Node(S, name)!);
			var pos = NodePos(S, name)!.Value;
			var nb = new List<string>();
			foreach (var v in SP.Edges(S))
				if (v is JsObject e)
				{
					var other = SP.From(e) == name ? SP.To(e) : SP.To(e) == name ? SP.From(e) : null;
					if (other != null && SP.Node(S, other) is { } o && !SP.Flag(o, "void")) nb.Add(other);
				}
			nb.Sort((a, b) => Dist(a, pos).CompareTo(Dist(b, pos)));
			txt = T("shape.h", ("h", Editor.FmtH(h)));
			if (nb.Count > 0)
			{
				var other = nb[0];
				var diff = h - SP.H(SP.Node(S, other)!);
				txt += " · " + (diff == 0 ? T("shape.levelWith", ("other", other)) : T("shape.from", ("d", (diff > 0 ? "+" : "−") + Editor.FmtH(Math.Abs(diff))), ("other", other)));
			}
		}
		else
		{
			h = ViaHeight(S, L.Hit.Index, L.Hit.K).h;
			txt = T("shape.bendH", ("h", Editor.FmtH(Ops.SnapH(h))));
		}
		Ed.Bubbles.Clear();
		Ed.Bubbles.Add(new MapLabel("lift", new Vector3(L.Base.X, SP.BaseY + (float)h, L.Base.Z), txt, LabelLook.Bubble, 100));
		Ed.Relabel();
	}

	float Dist(string n, Vector3 p)
	{
		var (x, z) = SP.At(SP.Node(S, n)!);
		return new Vector2((float)x - p.X, (float)z - p.Z).Length();
	}

	public override void Tap(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Knob, HitKind.ViaKnob, HitKind.Node);
		if (h is { Kind: HitKind.Knob or HitKind.Node })
		{
			if (_several || p.Shift)
			{
				if (!Ed.Doc.Multi.Remove(h.Name)) Ed.Doc.Multi.Add(h.Name);
				if (Ed.Sel?.Kind == SelKind.Node && !Ed.Doc.Multi.Contains(Ed.Sel.Name) && Ed.Doc.Multi.Count == 1) Ed.Doc.Multi.Add(Ed.Sel.Name);
				Ed.Doc.Select(Sel.OfNode(h.Name));
				Ed.Doc.TouchSel();
			}
			else
			{
				Ed.Doc.Multi.Clear();
				Ed.Doc.Select(Sel.OfNode(h.Name));
			}
			return;
		}
		if (h?.Kind == HitKind.ViaKnob)
		{
			Ed.Doc.Select(Sel.OfVia(h.Index, h.K));
			return;
		}
		Ed.Doc.Multi.Clear();
		Ed.Doc.Select(null);
	}

	/** Lift or lower the picked points together. */
	void Lift(double d)
	{
		var names = Ed.Doc.Multi.Count > 0 ? Ed.Doc.Multi.ToList() : Ed.Sel?.Kind == SelKind.Node ? [Ed.Sel.Name] : [];
		if (names.Count == 0) return;
		Ed.Doc.Edit(s =>
		{
			foreach (var n in names)
				if (SP.Node(s, n) is { } o && !SP.Flag(o, "void")) o.Set("h", Math.Clamp(SP.H(o) + d, -20, 40));
		});
	}

	void All(double d) => Ed.Doc.Edit(s =>
	{
		foreach (var (_, v) in SP.Nodes(s).Entries) if (v is JsObject o) o.Set("h", Math.Clamp(SP.H(o) + d, -20, 40));
	});

	public override bool Cancel()
	{
		if (Ed.Doc.Multi.Count == 0) return false;
		Ed.Doc.Multi.Clear();
		Ed.Doc.TouchSel();
		return true;
	}

	public override List<MenuItem>? Menu(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Knob, HitKind.Node, HitKind.ViaKnob);
		if (h?.Kind == HitKind.ViaKnob) return [new(T("create.smooth"), () => Ed.Doc.Edit(s => Ops.SetViaH(s, h.Index, h.K, null)))];
		if (h is not { Kind: HitKind.Knob or HitKind.Node }) return null;
		Ed.Doc.Select(Sel.OfNode(h.Name));
		return [new(T("shape.upHalf"), () => Lift(0.5)), new(T("shape.downHalf"), () => Lift(-0.5))];
	}

	public override void Panel(VBoxContainer box)
	{
		var sel = Ed.Sel;
		box.AddChild(W.Toggle(T("shape.several"), T("shape.severalSub"), _several, on =>
		{
			_several = on;
			if (!on) Ed.Doc.Multi.Clear();
			Ed.Refresh("tool");
		}));
		if (Ed.Doc.Multi.Count > 1)
		{
			box.AddChild(W.Section(T("shape.picked", ("n", Ed.Doc.Multi.Count)), W.Note(string.Join(", ", Ed.Doc.Multi)),
				W.Actions(
					W.Pill(T("shape.up", ("d", "½")), "sky", () => Lift(0.5)),
					W.Pill(T("shape.down", ("d", "½")), "stone", () => Lift(-0.5)),
					W.Pill(T("shape.up", ("d", "1")), "sky", () => Lift(1)),
					W.Pill(T("shape.down", ("d", "1")), "stone", () => Lift(-1)))));
			return;
		}
		if (sel?.Kind == SelKind.Node)
		{
			Inspect.Node(Ed, box, sel.Name);
			return;
		}
		if (sel?.Kind == SelKind.Via)
		{
			Inspect.Via(Ed, box, sel.Index, sel.K);
			return;
		}
		var hs = new SortedSet<double>();
		foreach (var (_, v) in SP.Nodes(S).Entries) if (v is JsObject o && !SP.Flag(o, "void")) hs.Add(SP.H(o));
		box.AddChild(W.Section(T("shape.heights"), W.Note(T("shape.note1")), W.Note(T("shape.note2"), true),
			hs.Count > 0 ? W.Note(T("shape.tiers", ("list", string.Join(" · ", hs.Select(Editor.FmtH)))), true) : null,
			W.Actions(W.Pill(T("shape.liftAll"), "sky", () => All(0.5)), W.Pill(T("shape.lowerAll"), "stone", () => All(-0.5)))));
	}
}
