using System;
using System.Collections.Generic;
using Driftlings.Js;

namespace Driftlings.Create;

/** What can be picked in the editor. */
public enum SelKind { Node, Edge, Via, Prop, Land, Brook, Beacon, Treasure }

/**
 * What's picked: a point (by name), a path, a bend (path and which bend), a prop, a meadow, a
 * brook (and maybe one of its points), a beacon, a treasure.
 */
public sealed record Sel(SelKind Kind, string Name = "", int Index = -1, int K = -1)
{
	public static Sel OfNode(string name) => new(SelKind.Node, name);
	public static Sel OfEdge(int k) => new(SelKind.Edge, Index: k);
	public static Sel OfVia(int edge, int k) => new(SelKind.Via, Index: edge, K: k);
	public static Sel OfProp(int i) => new(SelKind.Prop, Index: i);
	public static Sel OfLand(int i) => new(SelKind.Land, Index: i);
	public static Sel OfBrook(int i, int k = -1) => new(SelKind.Brook, Index: i, K: k);
	public static Sel OfBeacon(string name) => new(SelKind.Beacon, name);
	public static Sel OfTreasure(int i) => new(SelKind.Treasure, Index: i);
}

/** How a change came: live (mid-drag, no undo point yet), a commit, or an undo/redo/load. */
public enum ChangeWhy { Live, Commit, History, Load }

/**
 * The level being made (create/doc.ts): its spec is the single source of truth. Every edit goes
 * through here, so there's one place for undo and redo (whole snapshots: a spec is small), and
 * everyone who shows the level hears of each change.
 *
 *   doc.Edit(s => …)                              one change, one undo step
 *   doc.Begin(); doc.Live(s => …)…; doc.End()     a drag: live changes, one undo step at its end
 */
public sealed class Doc
{
	public JsObject Spec { get; private set; }
	public Sel? Sel { get; private set; }
	/** Points picked together (Shape: raise or lower them as one). */
	public readonly HashSet<string> Multi = [];
	/** Goes up with every change. */
	public int Version { get; private set; }
	readonly List<string> _undo = [];
	readonly List<string> _redo = [];
	string? _gesture;
	public event Action<ChangeWhy>? Changed;
	public event Action? Selected;

	public Doc(JsObject spec) => Spec = spec;

	void Emit(ChangeWhy why)
	{
		Version++;
		Changed?.Invoke(why);
	}

	public void Select(Sel? s)
	{
		if (s == Sel) return;
		Sel = s;
		Selected?.Invoke();
	}

	/** Something about the selection changed without it moving (refresh panels). */
	public void TouchSel() => Selected?.Invoke();

	/** One change, one undo step (nothing happens if `f` changes nothing). */
	public void Edit(Action<JsObject> f)
	{
		if (_gesture != null)
		{
			Live(f);
			return;
		}
		var before = JsonText.Write(Spec);
		f(Spec);
		if (JsonText.Write(Spec) == before) return;
		Push(before);
		Emit(ChangeWhy.Commit);
	}

	/** A gesture starts (a drag): live changes follow, and its end makes one undo step. */
	public void Begin() => _gesture ??= JsonText.Write(Spec);

	public bool Dragging => _gesture != null;

	public void Live(Action<JsObject> f)
	{
		Begin();
		f(Spec);
		Emit(ChangeWhy.Live);
	}

	/** The gesture ends: one undo step if it changed anything. */
	public void End()
	{
		var before = _gesture;
		_gesture = null;
		if (before == null) return;
		// (Unchanged, everyone still hears the drag is over: the island waits for it.)
		if (JsonText.Write(Spec) != before) Push(before);
		Emit(ChangeWhy.Commit);
	}

	/** The gesture is called off: back to how it was. */
	public void Cancel()
	{
		var before = _gesture;
		_gesture = null;
		if (before == null) return;
		Spec = Create.Spec.Parse(before);
		Emit(ChangeWhy.History);
	}

	void Push(string before)
	{
		_undo.Add(before);
		if (_undo.Count > 300) _undo.RemoveAt(0);
		_redo.Clear();
	}

	public bool CanUndo => _undo.Count > 0;
	public bool CanRedo => _redo.Count > 0;

	public void Undo()
	{
		if (_gesture != null) Cancel();
		if (_undo.Count == 0) return;
		var s = _undo[^1];
		_undo.RemoveAt(_undo.Count - 1);
		_redo.Add(JsonText.Write(Spec));
		Spec = Create.Spec.Parse(s);
		FixSel();
		Emit(ChangeWhy.History);
	}

	public void Redo()
	{
		if (_redo.Count == 0) return;
		var s = _redo[^1];
		_redo.RemoveAt(_redo.Count - 1);
		_undo.Add(JsonText.Write(Spec));
		Spec = Create.Spec.Parse(s);
		FixSel();
		Emit(ChangeWhy.History);
	}

	/** Start over on another level (a draft opened, a new island): no history. */
	public void Load(JsObject spec)
	{
		_gesture = null;
		Spec = spec;
		_undo.Clear();
		_redo.Clear();
		Multi.Clear();
		Sel = null;
		Emit(ChangeWhy.Load);
		Selected?.Invoke();
	}

	/** After undo or redo the selection may point at nothing: drop it then. */
	void FixSel()
	{
		var s = Sel;
		var sp = Spec;
		var ok = s == null || s.Kind switch
		{
			SelKind.Node => Create.Spec.HasNode(sp, s.Name),
			SelKind.Edge => s.Index < Create.Spec.EdgeCount(sp),
			SelKind.Via => (Create.Spec.Edge(sp, s.Index) is { } e ? Create.Spec.Via(e)?.Count ?? 0 : 0) > s.K,
			SelKind.Prop => s.Index < Create.Spec.Count(sp, "props"),
			SelKind.Land => s.Index < Create.Spec.Count(sp, "lands"),
			SelKind.Brook => s.Index < Create.Spec.Count(sp, "brooks"),
			SelKind.Beacon => Create.Spec.Obj(sp, "beacons")?.Has(s.Name) ?? false,
			SelKind.Treasure => s.Index < Create.Spec.Count(sp, "collectibles"),
			_ => false,
		};
		Multi.RemoveWhere(n => !Create.Spec.HasNode(sp, n));
		if (!ok) Sel = null;
		Selected?.Invoke();
	}
}
