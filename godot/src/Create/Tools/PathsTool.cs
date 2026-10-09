using System;
using System.Collections.Generic;
using Driftlings.Js;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Paths (create/tools/paths.ts): draw and shape the ways the Driftlings walk.
 *   tap a point (or the ground, or a picked path) to start; tap to bend; tap a point or a path to
 *   join (a path splits into a fork); tap your last bend again (or double-tap, or "End here") to
 *   end at a new point. Drag points and bends to move them. Long-press or right-click for more.
 */
public sealed class PathsTool(Editor ed) : Tool(ed)
{
	/** Where a path being drawn starts: an existing point, a new point, or a new fork on a path. */
	sealed record Start(string Kind, string Name = "", int Edge = -1, double X = 0, double Z = 0, double H = 0);

	Start? _start;
	readonly List<(double x, double z)> _bends = [];
	Vector3? _cursor;
	Hit? _moving;
	(Vector2 at, double t) _lastTap = (new Vector2(-99, -99), 0);

	public override string Id => "paths";
	public override string Felt => "sage";
	public override Show Show => new(Pucks: true, Beads: true, Treasures: true, Brooks: true);
	public bool Drawing => _start != null;
	public int Bends => _bends.Count;

	public override string Help() => T(_start != null ? "paths.helpDrawing" : "paths.help");

	public override void Leave() => Cancel();

	float StartY() => _start == null ? SP.BaseY : _start.Kind == "node" ? NodePos(S, _start.Name)?.Y ?? SP.BaseY : SP.BaseY + (float)_start.H;

	Vector3? StartPos() => _start == null ? null : _start.Kind == "node" ? NodePos(S, _start.Name) : new Vector3((float)_start.X, SP.BaseY + (float)_start.H, (float)_start.Z);

	/** The draft line, as the overlay draws it. */
	void Redraft()
	{
		if (StartPos() is not { } p0)
		{
			Ed.Draft = null;
			return;
		}
		var pts = new List<Vector3> { p0 };
		foreach (var (x, z) in _bends) pts.Add(new Vector3((float)x, MathF.Max(Ed.GroundAt((float)x, (float)z), StartY() - 6), (float)z));
		if (_cursor is { } c) pts.Add(c);
		Ed.Draft = (pts, Draw.Lin("#fff2d6"));
	}

	void Started()
	{
		_bends.Clear();
		Redraft();
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
	}

	public override Hit? Hover(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Node, HitKind.Via);
		if (_start != null)
		{
			var g = Ed.GroundUnder(p, StartY());
			var e = h == null ? Ed.EdgeAt(p) : null;
			_cursor = h?.Kind == HitKind.Node ? NodePos(S, h.Name) : e is { } ee ? ee.at : g is { } gg ? new Vector3(gg.p.X, gg.onIsland ? gg.p.Y : StartY(), gg.p.Z) : null;
			Redraft();
			if (h == null && e is { } hit) return new Hit(HitKind.Edge, Index: hit.index, At: hit.at);
			return h;
		}
		if (h != null) return h;
		return Ed.EdgeAt(p) is { } eh ? new Hit(HitKind.Edge, Index: eh.index, At: eh.at) : null;
	}

	public override bool Grab(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Node, HitKind.Via);
		if (h == null || _start != null) return false;
		_moving = h;
		Ed.Doc.Begin();
		Ed.Doc.Select(h.Kind == HitKind.Node ? Sel.OfNode(h.Name) : Sel.OfVia(h.Index, h.K));
		return true;
	}

	public override void Drag(Ptr p)
	{
		var m = _moving;
		if (m == null) return;
		if (m.Kind == HitKind.Node)
		{
			var y = NodePos(S, m.Name)?.Y ?? SP.BaseY;
			if (Ed.Pick.Plane(p.At, y) is { } g) Ed.Doc.Live(s => SP.Node(s, m.Name)!.Set("at", SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z))));
		}
		else if (SP.Edge(S, m.Index) is { } e && SP.Via(e)?[m.K] is JsArray v)
		{
			var (vx, vz) = SP.XZ(v);
			if (Ed.Pick.Plane(p.At, Ed.GroundAt((float)vx, (float)vz)) is { } g)
				Ed.Doc.Live(s =>
				{
					var via = SP.Via(SP.Edge(s, m.Index)!)!;
					var w = (JsArray)via[m.K]!;
					via.Items[m.K] = w.Count == 3 && w[2]?.AsNumber is { } h ? SP.Triple(Ops.R(g.p.X), Ops.R(g.p.Z), h) : SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z));
				});
		}
	}

	public override void Release(Ptr p)
	{
		if (_moving == null) return;
		_moving = null;
		(double dx, double dz) d = (0, 0);
		Ed.Doc.Live(s => d = Ops.KeepOnMap(s));
		if (d.dx != 0 || d.dz != 0) Ed.Rig.Goal += new Vector3((float)d.dx, 0, (float)d.dz);
	}

	public override void Tap(Ptr p)
	{
		var now = Ed.Now;
		var dbl = now - _lastTap.t < 0.38 && p.At.DistanceTo(_lastTap.at) < 24;
		_lastTap = (p.At, now);
		var h = Ed.HandleAt(p, HitKind.Node, HitKind.Via);
		if (_start != null)
		{
			// Join a point: the path is done.
			if (h?.Kind == HitKind.Node)
			{
				if (_start.Kind == "node" && _start.Name == h.Name && _bends.Count == 0)
				{
					Cancel();
					return;
				}
				Commit(new Start("node", h.Name));
				return;
			}
			// Join a path: it splits there into a fork.
			if (Ed.EdgeAt(p) is { } e)
			{
				Commit(new Start("split", Edge: e.index, X: e.at.X, Z: e.at.Z, H: e.at.Y - SP.BaseY));
				return;
			}
			if (Ed.GroundUnder(p, StartY()) is not { } g) return;
			// The last bend again (or a double tap): end here, at a new point.
			if (dbl || (_bends.Count > 0 && new Vector2((float)_bends[^1].x - g.p.X, (float)_bends[^1].z - g.p.Z).Length() < (p.Touch ? 1.4f : 0.9f)))
			{
				Finish();
				return;
			}
			_bends.Add((Ops.R(g.p.X), Ops.R(g.p.Z)));
			_cursor = g.p;
			Redraft();
			Ed.Overlay.Rebuild();
			Ed.Refresh("tool");
			return;
		}
		if (h?.Kind == HitKind.Node)
		{
			Ed.Doc.Select(Sel.OfNode(h.Name));
			_start = new Start("node", h.Name);
			Started();
			return;
		}
		if (h?.Kind == HitKind.Via)
		{
			Ed.Doc.Select(Sel.OfVia(h.Index, h.K));
			return;
		}
		if (Ed.EdgeAt(p) is { } pe)
		{
			// A path tapped once is picked; tapped again, a branch starts from there.
			if (Ed.Sel?.Kind == SelKind.Edge && Ed.Sel.Index == pe.index)
			{
				_start = new Start("split", Edge: pe.index, X: pe.at.X, Z: pe.at.Z, H: SP.Round(pe.at.Y - SP.BaseY, 1));
				Started();
			}
			else Ed.Doc.Select(Sel.OfEdge(pe.index));
			return;
		}
		if (Ed.GroundUnder(p, SP.BaseY) is not { } gr) return;
		Ed.Doc.Select(null);
		_start = new Start("new", X: Ops.R(gr.p.X), Z: Ops.R(gr.p.Z), H: gr.onIsland ? Ops.SnapH(gr.p.Y - SP.BaseY) : 0);
		Started();
	}

	/** End the path at a new point where the last bend is. */
	public override bool Finish()
	{
		if (_start == null) return false;
		if (_bends.Count == 0)
		{
			Cancel();
			return true;
		}
		var (x, z) = _bends[^1];
		_bends.RemoveAt(_bends.Count - 1);
		var y = Ed.GroundAt((float)x, (float)z);
		var onIsland = Ed.Island.OnIsland((float)x, (float)z);
		Commit(new Start("new", X: x, Z: z, H: onIsland ? Ops.SnapH(y - SP.BaseY) : StartY() - SP.BaseY));
		return true;
	}

	void Commit(Start end)
	{
		var start = _start!;
		var bends = new List<(double, double)>(_bends);
		var made = -1;
		(double dx, double dz) shift = (0, 0);
		Ed.Doc.Edit(s =>
		{
			string Resolve(Start st) => st.Kind switch
			{
				"node" => st.Name,
				"new" => Ops.AddNode(s, st.X, st.Z, st.H),
				// Splitting a path changes the path list; a split later in the same edit counts from there.
				_ => Ops.SplitEdge(s, st.Edge, st.X, st.Z, st.H),
			};
			string a, b;
			if (start.Kind == "split" && end.Kind == "split" && end.Edge > start.Edge)
			{
				// The second split's path moved up one when the first was split in two.
				a = Resolve(start);
				b = Resolve(end with { Edge = end.Edge + 1 });
			}
			else if (start.Kind == "split" && end.Kind == "split" && end.Edge == start.Edge)
			{
				a = Resolve(start);
				// Same path: it's in two halves now; join whichever half the end lies on.
				var best = start.Edge;
				var bd = float.PositiveInfinity;
				foreach (var k in new[] { start.Edge, start.Edge + 1 })
				{
					if (SP.Edge(s, k) is not { } half) continue;
					var d = NearestOn(EdgePoints(s, half), (float)end.X, (float)end.Z).d;
					if (d < bd) (bd, best) = (d, k);
				}
				b = Resolve(end with { Edge = best });
			}
			else
			{
				a = Resolve(start);
				b = Resolve(end);
			}
			if (a == b) return;
			made = Ops.AddEdge(s, a, b, bends);
			shift = Ops.KeepOnMap(s);
		});
		if (shift.dx != 0 || shift.dz != 0) Ed.Rig.Goal += new Vector3((float)shift.dx, 0, (float)shift.dz);
		_start = null;
		_bends.Clear();
		_cursor = null;
		Ed.Draft = null;
		if (made >= 0)
		{
			Ed.Doc.Select(Sel.OfEdge(made));
			if (end.Kind != "node") Ed.Toast(T("paths.newToast"), "ok");
		}
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
	}

	public override bool Cancel()
	{
		if (_start == null) return false;
		_start = null;
		_bends.Clear();
		_cursor = null;
		Ed.Draft = null;
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
		return true;
	}

	public override bool Remove()
	{
		var sel = Ed.Sel;
		if (sel == null) return false;
		switch (sel.Kind)
		{
			case SelKind.Node: Ed.Doc.Edit(s => Ops.DeleteNode(s, sel.Name)); break;
			case SelKind.Edge: Ed.Doc.Edit(s => Ops.DeleteEdges(s, [sel.Index])); break;
			case SelKind.Via: Ed.Doc.Edit(s => Ops.DeleteVia(s, sel.Index, sel.K)); break;
			default: return false;
		}
		Ed.Doc.Select(null);
		return true;
	}

	public override List<MenuItem>? Menu(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.Node, HitKind.Via);
		if (h?.Kind == HitKind.Node)
		{
			Ed.Doc.Select(Sel.OfNode(h.Name));
			return
			[
				new(T("paths.makeWayIn"), () => Inspect.SetRole(Ed, h.Name, "entrance")),
				new(T("paths.makeHome"), () => Inspect.SetRole(Ed, h.Name, "exit")),
				new(T("paths.drawFrom"), () => Tap(p)),
				new(T("create.deletePoint"), () => Remove(), true),
			];
		}
		// Near a bend: its own lines first, then the path's (a bend sits on a path).
		var items = new List<MenuItem>();
		if (h?.Kind == HitKind.Via)
		{
			Ed.Doc.Select(Sel.OfVia(h.Index, h.K));
			items.Add(new(T("create.deleteBend"), () => Ed.Doc.Edit(s => Ops.DeleteVia(s, h.Index, h.K)), true));
			if (SP.Edge(S, h.Index) is { } ve && SP.Via(ve)?[h.K] is JsArray { Count: > 2 }) items.Add(new(T("paths.smoothBend"), () => Ed.Doc.Edit(s => Ops.SetViaH(s, h.Index, h.K, null))));
		}
		if (Ed.EdgeAt(p) is not { } e) return items.Count > 0 ? items : null;
		if (items.Count == 0) Ed.Doc.Select(Sel.OfEdge(e.index));
		var hh = SP.Round(e.at.Y - SP.BaseY, 1);
		items.Add(new(T("paths.split"), () => Ed.Doc.Edit(s => Ops.SplitEdge(s, e.index, e.at.X, e.at.Z, hh))));
		items.Add(new(T("paths.addBend"), () => Ed.Doc.Edit(s => Ops.AddVia(s, e.index, e.at.X, e.at.Z))));
		items.Add(new(T("paths.branch"), () =>
		{
			_start = new Start("split", Edge: e.index, X: e.at.X, Z: e.at.Z, H: hh);
			Started();
		}));
		items.Add(new(T("create.changeKind"), () =>
		{
			Ed.SetTool("links");
			Ed.Doc.Select(Sel.OfEdge(e.index));
		}));
		items.Add(new(T("create.deletePath"), () =>
		{
			Ed.Doc.Edit(s => Ops.DeleteEdges(s, [e.index]));
			Ed.Doc.Select(null);
		}, true));
		return items;
	}

	public override void Panel(VBoxContainer box)
	{
		var sel = Ed.Sel;
		if (_start != null)
		{
			var note = T("paths.drawingNote") + (_bends.Count > 0 ? " " + T("paths.bendsSoFar", ("n", _bends.Count)) : "");
			box.AddChild(W.Section(T("paths.drawing"), W.Note(note), W.Actions(W.Pill(T("paths.endHere"), "moss", () => Finish()), W.Pill(T("create.stop"), "stone", () => Cancel()))));
			return;
		}
		switch (sel?.Kind)
		{
			case SelKind.Node:
				Inspect.Node(Ed, box, sel.Name);
				return;
			case SelKind.Edge:
				Inspect.Edge(Ed, box, sel.Index);
				var k = sel.Index;
				if (SP.Edge(S, k) != null)
					box.AddChild(W.Actions(W.Pill(T("paths.addBendMiddle"), "cream", () => Ed.Doc.Edit(s =>
					{
						var pts = EdgePoints(s, k);
						var m = pts[pts.Length / 2];
						Ops.AddVia(s, k, m.X, m.Z);
					}))));
				return;
			case SelKind.Via:
				Inspect.Via(Ed, box, sel.Index, sel.K);
				return;
		}
		box.AddChild(W.Section(T("create.tool.paths"), W.Note(T("paths.note1")), W.Note(T("paths.note2")), W.Note(T("paths.note3"), true)));
	}
}
