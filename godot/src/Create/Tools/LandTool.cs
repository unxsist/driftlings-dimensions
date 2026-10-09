using System;
using System.Collections.Generic;
using Driftlings.Js;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Land and water (create/tools/land.ts): meadows (extra land where no path runs: drag out a circle
 * on open ground, set how high) and brooks (a line of points: they carve a channel and spill off
 * the island as a waterfall).
 */
public sealed class LandTool(Editor ed) : Tool(ed)
{
	public string Mode = "meadow";
	/** What's held: a meadow (or its rim or knob), a brook point, or a meadow being drawn out (index -1 until the drag moves). */
	sealed class Grabbed
	{
		public HitKind Kind;
		public int Index, K;
		public bool New;
		public double X, Z;
		public Vector3 Base;
	}
	Grabbed? _grabbed;
	List<(double x, double z)>? _brook;
	Vector3? _cursor;

	public override string Id => "land";
	public override string Felt => "moss";
	public override Show Show => new(Lands: true, Brooks: true, Paths: 0.6f);

	public override string Help() => Mode == "meadow" ? T("land.helpMeadow") : T(_brook != null ? "land.helpLaying" : "land.helpBrook");

	public override void Leave() => Cancel();

	public override Hit? Hover(Ptr p)
	{
		if (Mode == "meadow") return Ed.HandleAt(p, HitKind.LandKnob, HitKind.LandRim, HitKind.Land);
		if (_brook != null)
		{
			_cursor = Ed.GroundUnder(p) is { } g ? g.p : null;
			Redraft();
		}
		return Ed.HandleAt(p, HitKind.BrookPt);
	}

	void Redraft()
	{
		if (_brook == null)
		{
			Ed.Draft = null;
			return;
		}
		var pts = new List<Vector3>();
		foreach (var (x, z) in _brook) pts.Add(new Vector3((float)x, Ed.GroundAt((float)x, (float)z) + 0.1f, (float)z));
		if (_cursor is { } c) pts.Add(c);
		Ed.Draft = (pts, Draw.Lin("#8fd0ff"));
	}

	public override bool Grab(Ptr p)
	{
		if (Mode == "meadow")
		{
			var h = Ed.HandleAt(p, HitKind.LandKnob, HitKind.LandRim, HitKind.Land);
			if (h != null)
			{
				Ed.Doc.Select(Sel.OfLand(h.Index));
				var l = (JsObject)SP.List(S, "lands")![h.Index]!;
				var (lx, lz) = SP.At(l);
				_grabbed = new Grabbed { Kind = h.Kind, Index = h.Index, Base = new Vector3((float)lx, SP.BaseY + (float)SP.Num(l, "h") + 1.5f * Ed.Overlay.S, (float)lz) };
				Ed.Doc.Begin();
				return true;
			}
			// A drag on open ground: a new meadow, as big as the drag (made once the drag moves).
			if (Ed.GroundUnder(p) is not { onIsland: true } g) return false;
			_grabbed = new Grabbed { New = true, Index = -1, X = Ops.R(g.p.X), Z = Ops.R(g.p.Z), Base = g.p };
			Ed.Doc.Begin();
			return true;
		}
		var b = Ed.HandleAt(p, HitKind.BrookPt);
		if (b == null || _brook != null) return false;
		Ed.Doc.Select(Sel.OfBrook(b.Index, b.K));
		_grabbed = new Grabbed { Kind = HitKind.BrookPt, Index = b.Index, K = b.K };
		Ed.Doc.Begin();
		return true;
	}

	public override void Drag(Ptr p)
	{
		var G = _grabbed;
		if (G == null) return;
		if (G.New && G.Index < 0)
		{
			var h0 = Ops.SnapH(G.Base.Y - SP.BaseY);
			Ed.Doc.Live(s =>
			{
				var lands = SP.List(s, "lands", true)!;
				lands.Add(new JsObject().Set("at", SP.Pair(G.X, G.Z)).Set("r", 1.5).Set("h", h0));
				G.Index = lands.Count - 1;
			});
			Ed.Doc.Select(Sel.OfLand(G.Index));
		}
		if (G.New || G.Kind is HitKind.LandRim or HitKind.Land or HitKind.LandKnob)
		{
			var l = (JsObject)SP.List(S, "lands")![G.Index]!;
			var (lx, lz) = SP.At(l);
			if (G.New || G.Kind == HitKind.LandRim)
			{
				if (Ed.Pick.Plane(p.At, SP.BaseY + (float)SP.Num(l, "h")) is { } g)
					Ed.Doc.Live(s => ((JsObject)SP.List(s, "lands")![G.Index]!).Set("r", Math.Clamp(Ops.R(new Vector2(g.p.X - (float)lx, g.p.Z - (float)lz).Length()), 1.5, 30)));
			}
			else if (G.Kind == HitKind.Land)
			{
				if (Ed.Pick.Plane(p.At, SP.BaseY + (float)SP.Num(l, "h")) is { } g)
					Ed.Doc.Live(s => ((JsObject)SP.List(s, "lands")![G.Index]!).Set("at", SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z))));
			}
			else if (Ed.Pick.Upright(p.At, G.Base) is { } u)
			{
				var h = Math.Clamp(Ops.SnapH(u.Y - 1.5f * Ed.Overlay.S - SP.BaseY), -20, 40);
				Ed.Doc.Live(s => ((JsObject)SP.List(s, "lands")![G.Index]!).Set("h", h));
				var at = new Vector3((float)lx, SP.BaseY + (float)h, (float)lz);
				Ed.TierAt = at;
				Ed.Bubbles.Clear();
				Ed.Bubbles.Add(new MapLabel("lift", at, T("land.meadowH", ("h", Editor.FmtH(h))), LabelLook.Bubble, 100));
			}
		}
		else if (G.Kind == HitKind.BrookPt && Ed.GroundUnder(p) is { } g)
			Ed.Doc.Live(s => ((JsArray)SP.List(s, "brooks")![G.Index]!).Items[G.K] = SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z)));
	}

	public override void Release(Ptr p)
	{
		_grabbed = null;
		Ed.TierAt = null;
		Ed.Bubbles.Clear();
	}

	public override void Tap(Ptr p)
	{
		if (Mode == "meadow")
		{
			var h = Ed.HandleAt(p, HitKind.LandKnob, HitKind.LandRim, HitKind.Land);
			Ed.Doc.Select(h != null ? Sel.OfLand(h.Index) : null);
			return;
		}
		if (_brook == null && Ed.HandleAt(p, HitKind.BrookPt) is { } b)
		{
			Ed.Doc.Select(Sel.OfBrook(b.Index, b.K));
			return;
		}
		if (Ed.GroundUnder(p) is not { } g) return;
		var pt = (Ops.R(g.p.X), Ops.R(g.p.Z));
		if (_brook == null)
		{
			_brook = [pt];
			Ed.Doc.Select(null);
		}
		else
		{
			var last = _brook[^1];
			if (new Vector2((float)(last.x - pt.Item1), (float)(last.z - pt.Item2)).Length() < (p.Touch ? 1.4f : 0.9f))
			{
				Finish();
				return;
			}
			_brook.Add(pt);
		}
		Redraft();
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
	}

	public override bool Finish()
	{
		var b = _brook;
		if (b == null) return false;
		_brook = null;
		_cursor = null;
		Ed.Draft = null;
		if (b.Count >= 2)
		{
			var index = 0;
			Ed.Doc.Edit(s =>
			{
				var line = new JsArray();
				foreach (var (x, z) in b) line.Add(SP.Pair(x, z));
				var brooks = SP.List(s, "brooks", true)!;
				brooks.Add(line);
				index = brooks.Count - 1;
			});
			Ed.Doc.Select(Sel.OfBrook(index));
			Ed.Toast(T("land.brookToast"), "ok");
		}
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
		return true;
	}

	public override bool Cancel()
	{
		if (_brook == null) return false;
		_brook = null;
		_cursor = null;
		Ed.Draft = null;
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
		return true;
	}

	public override bool Remove()
	{
		var sel = Ed.Sel;
		if (sel?.Kind == SelKind.Land)
			Ed.Doc.Edit(s =>
			{
				SP.List(s, "lands")!.Items.RemoveAt(sel.Index);
				SP.Tidy(s, "lands");
			});
		else if (sel?.Kind == SelKind.Brook)
			Ed.Doc.Edit(s =>
			{
				var brooks = SP.List(s, "brooks")!;
				if (sel.K >= 0 && brooks[sel.Index] is JsArray { Count: > 2 } line) line.Items.RemoveAt(sel.K);
				else brooks.Items.RemoveAt(sel.Index);
				SP.Tidy(s, "brooks");
			});
		else return false;
		Ed.Doc.Select(null);
		return true;
	}

	public override List<MenuItem>? Menu(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Land, HitKind.LandRim, HitKind.BrookPt);
		if (h == null) return null;
		Ed.Doc.Select(h.Kind == HitKind.BrookPt ? Sel.OfBrook(h.Index, h.K) : Sel.OfLand(h.Index));
		return [new(T(h.Kind == HitKind.BrookPt ? "land.deleteBrookPoint" : "land.deleteMeadow"), () => Remove(), true)];
	}

	public override void Panel(VBoxContainer box)
	{
		var s = S;
		var sel = Ed.Sel;
		box.AddChild(W.Chips([("meadow", T("land.meadows"), "sage"), ("brook", T("land.brooks"), "sky")], Mode, id =>
		{
			Cancel();
			Mode = id;
			Ed.Doc.Select(null);
			Ed.Refresh("tool");
		}));
		if (sel?.Kind == SelKind.Land && SP.List(s, "lands")?[sel.Index] is JsObject l)
		{
			var i = sel.Index;
			box.AddChild(W.Section(T("land.aMeadow"),
				W.Slider(T("dress.size"), SP.Num(l, "r"), 1.5, 30, 0.5, v => T("land.across", ("v", Ui.Words.Num(v))), v => Ed.Doc.Live(sp => ((JsObject)SP.List(sp, "lands")![i]!).Set("r", v)), _ => Ed.Doc.End()),
				W.Stepper(T("create.height"), SP.Num(l, "h"), -20, 40, v => Ed.Doc.Edit(sp => ((JsObject)SP.List(sp, "lands")![i]!).Set("h", v)), 0.5, Editor.FmtH),
				W.Actions(W.Pill(T("land.deleteMeadow"), "rose", () => Remove()))));
			return;
		}
		if (sel?.Kind == SelKind.Brook && SP.List(s, "brooks")?[sel.Index] is JsArray line)
		{
			var i = sel.Index;
			box.AddChild(W.Section(T("land.aBrook"), W.Note(T("land.brookNote", ("n", line.Count))),
				W.Actions(W.Pill(T("land.deleteBrook"), "rose", () =>
				{
					Ed.Doc.Select(Sel.OfBrook(i));
					Remove();
				}))));
			return;
		}
		if (_brook != null)
		{
			box.AddChild(W.Section(T("land.laying"), W.Note(T("land.layingNote", ("n", _brook.Count))),
				W.Actions(W.Pill(T("land.finish"), "moss", () => Finish()), W.Pill(T("create.stop"), "stone", () => Cancel()))));
			return;
		}
		box.AddChild(W.Section(Mode == "meadow" ? T("land.meadows") : T("land.brooks"), W.Note(T(Mode == "meadow" ? "land.meadowNote" : "land.brookIntro")),
			W.Note($"{T("land.countMeadows", ("n", SP.Count(s, "lands")))} · {T("land.countBrooks", ("n", SP.Count(s, "brooks")))}", true)));
	}
}
