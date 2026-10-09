using System;
using System.Collections.Generic;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Links (create/tools/links.ts): what a stretch of path is. Pick a kind from the palette (only
 * what belongs in this level's world), then tap paths to make them that. A picked link shows its
 * own settings: turn a one-way link round, how many crossings a crumbling path holds, which switch
 * stone holds a gate open, which light point powers a door, lift or rune, how often a sandbar's
 * tide comes in and how long it stays dry.
 */
public sealed class LinksTool(Editor ed) : Tool(ed)
{
	string? _armed;
	/** Picking a switch stone (for a gate) or a light point (for power), for this link. */
	(string what, int edge)? _picking;

	public override string Id => "links";
	public override string Felt => "peach";
	public override Show Show => new(Pucks: true, Light: _picking != null || SP.Obj(S, "beacons") != null || SP.Obj(S, "light") != null);

	public override string Help()
	{
		if (_picking is { } pk) return T(pk.what == "pad" ? "links.helpPad" : "links.helpPower");
		if (_armed == null) return T("links.help");
		var name = Art.KindName(_armed);
		return T("links.helpArmed", ("name", name), ("lname", name.ToLowerInvariant()));
	}

	public override void Leave() => _picking = null;

	HitKind[] PickKinds => _picking?.what == "pad" ? [HitKind.Node] : [HitKind.Node, HitKind.Beacon];

	public override Hit? Hover(Ptr p)
	{
		if (_picking != null) return Ed.HandleAt(p, PickKinds);
		return Ed.EdgeAt(p) is { } e ? new Hit(HitKind.Edge, Index: e.index, At: e.at) : null;
	}

	void Arm(string kind, int k)
	{
		Ed.Doc.Edit(s => Ops.SetKind(s, k, kind));
		// A gate needs its switch, a door its power: ask for it straight away.
		if (kind == "gate") _picking = ("pad", k);
		if (kind == "door") _picking = ("power", k);
	}

	public override void Tap(Ptr p)
	{
		if (_picking is { } pk)
		{
			var h = Ed.HandleAt(p, PickKinds);
			if (h is not { Kind: HitKind.Node or HitKind.Beacon }) return;
			var name = h.Name;
			Ed.Doc.Edit(s =>
			{
				var e = SP.Edge(s, pk.edge)!;
				if (pk.what == "pad")
				{
					SP.Node(s, name)!.Set("switch", true);
					e.Set("pad", name);
				}
				else
				{
					e.Set("power", name);
					// A path point that powers something must be a light point: it joins the light.
					if (SP.HasNode(s, name) && !SP.Sources(s).Contains(name) && !SP.Lanes(s).Exists(l => l.A == name || l.B == name)) Ed.Toast(T("links.needsLane", ("name", name)), "warn");
				}
			});
			_picking = null;
			Ed.Doc.Select(Sel.OfEdge(pk.edge));
			Ed.Refresh("tool");
			return;
		}
		if (Ed.EdgeAt(p) is not { } hit)
		{
			Ed.Doc.Select(null);
			return;
		}
		var cur = SP.Kind(SP.Edge(S, hit.index)!);
		if (_armed != null && _armed != cur)
		{
			Arm(_armed, hit.index);
			Ed.Overlay.Rebuild();
		}
		Ed.Doc.Select(Sel.OfEdge(hit.index));
		Ed.Refresh("tool");
	}

	public override bool Cancel()
	{
		if (_picking != null)
		{
			_picking = null;
			Ed.Refresh("tool");
			return true;
		}
		if (_armed != null)
		{
			_armed = null;
			Ed.Refresh("tool");
			return true;
		}
		return false;
	}

	string[] Legal => Validator.WORLD_KINDS.GetValueOrDefault(SP.Str(S, "world")) ?? Validator.WORLD_KINDS["meadow"];

	public override List<MenuItem>? Menu(Ptr p)
	{
		if (Ed.EdgeAt(p) is not { } e) return null;
		Ed.Doc.Select(Sel.OfEdge(e.index));
		var items = new List<MenuItem>();
		foreach (var k in Legal) items.Add(new(Art.KindName(k), () => Ed.Doc.Edit(s => Ops.SetKind(s, e.index, k)), Kind: k));
		return items;
	}

	public override void Panel(VBoxContainer box)
	{
		var s = S;
		var pal = new GridContainer { Columns = 2, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		pal.AddThemeConstantOverride("h_separation", 6);
		pal.AddThemeConstantOverride("v_separation", 6);
		foreach (var k in Legal)
		{
			var on = _armed == k;
			var b = UiKitKind(k, on);
			b.Pressed += () =>
			{
				_armed = _armed == k ? null : k;
				_picking = null;
				// A picked link takes the kind at once.
				if (_armed != null && Ed.Sel?.Kind == SelKind.Edge && SP.Edge(S, Ed.Sel.Index) is { } se && SP.Kind(se) != k) Arm(k, Ed.Sel.Index);
				Ed.Refresh("tool");
			};
			pal.AddChild(b);
		}
		box.AddChild(W.Section(_armed != null ? T("links.painting", ("name", Art.KindName(_armed))) : T("links.pickKind"), W.Note(T("links.offers", ("world", Ui.Words.T($"world.{SP.Str(s, "world")}.plain"))), true), pal));
		var sel = Ed.Sel;
		if (sel?.Kind != SelKind.Edge || SP.Edge(s, sel.Index) is not { } e) return;
		var idx = sel.Index;
		var kind = SP.Kind(e);
		var lights = new List<string>(SP.Obj(s, "beacons")?.Keys ?? []);
		foreach (var n in SP.Nodes(s).Keys) if (SP.Sources(s).Contains(n) || SP.Lanes(s).Exists(l => l.A == n || l.B == n)) lights.Add(n);
		var sec = W.Section(T("links.this", ("name", Art.KindName(kind))), W.Note($"{Art.KindWhat(kind)} {T("links.fromTo", ("from", SP.From(e)), ("to", SP.To(e)))}"));
		if (_picking is { } pk)
		{
			sec.AddChild(W.Note(T(pk.what == "pad" ? "links.askPad" : "links.askPower"), false, new Color("#b0462a")));
			sec.AddChild(W.Actions(W.Pill(T("create.neverMind"), "stone", () => Cancel())));
		}
		if (Ops.IsOneWay(kind)) sec.AddChild(W.Actions(W.Pill(T("create.turnRound"), "cream", () => Ed.Doc.Edit(sp => Ops.FlipEdge(sp, idx)))));
		if (kind == "crumble") sec.AddChild(W.Stepper(T("links.crossings"), SP.Num(e, "crossings", 3), 1, 99, v => Ed.Doc.Edit(sp => SP.Edge(sp, idx)!.Set("crossings", v)), sub: T("links.crossingsSub")));
		if (kind == "gate")
		{
			var pads = new List<(string, string)> { ("", T("links.noneYet")) };
			foreach (var (n, v) in SP.Nodes(s).Entries) if (v is JsObject o && SP.Flag(o, "switch")) pads.Add((n, n));
			sec.AddChild(W.Choose(T("create.switchStone"), e["pad"]?.AsString ?? "", pads, v => Ed.Doc.Edit(sp =>
			{
				if (v != "") SP.Edge(sp, idx)!.Set("pad", v);
				else SP.Edge(sp, idx)!.Remove("pad");
			}), T("links.switchSub")));
			sec.AddChild(W.Actions(W.Pill(T("links.pickOnMap"), "butter", () =>
			{
				_picking = ("pad", idx);
				Ed.Refresh("tool");
			})));
		}
		if (Array.IndexOf(Ops.Powered, kind) >= 0)
		{
			var opts = new List<(string, string)> { ("", T(kind == "door" ? "links.noneYet" : "links.alwaysOn")) };
			foreach (var n in lights) opts.Add((n, n));
			sec.AddChild(W.Choose(T("links.poweredBy"), e["power"]?.AsString ?? "", opts, v => Ed.Doc.Edit(sp =>
			{
				if (v != "") SP.Edge(sp, idx)!.Set("power", v);
				else SP.Edge(sp, idx)!.Remove("power");
			}), T(kind == "door" ? "links.openWhileLit" : "links.worksWhileLit")));
			sec.AddChild(W.Actions(W.Pill(T("links.pickLight"), "lilac", () =>
			{
				_picking = ("power", idx);
				Ed.Refresh("tool");
			})));
			if (lights.Count == 0) sec.AddChild(W.Note(T("links.lightFirst"), true));
		}
		if (kind == "tide") TideSettings(sec, idx);
		if (kind == "lift") sec.AddChild(W.Toggle(T("links.floatStone"), T("links.floatStoneSub"), SP.Flag(e, "stone"), on => Ed.Doc.Edit(sp => SP.SetFlag(SP.Edge(sp, idx)!, "stone", on))));
		if (kind != "walk") sec.AddChild(W.Actions(W.Pill(T("links.plain"), "sage", () => Ed.Doc.Edit(sp => Ops.SetKind(sp, idx, "walk")))));
		box.AddChild(sec);
	}

	/** A kind's button on the palette: its picture in its colour, its name and what it does. */
	static Button UiKitKind(string k, bool on)
	{
		var b = Ui.UiKit.PillButton(Art.KindName(k), on ? "butter" : "cream", null, 48, fontSize: 13);
		b.Icon = Art.KindIcon(k, 26, Art.Kind(k).Color);
		b.TooltipText = Art.KindWhat(k);
		b.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		b.ClipText = true;
		if (!on) b.SelfModulate = new Color(1, 1, 1, 0.9f);
		return b;
	}

	/**
	 * A sandbar's tide: how often the water comes in, and how long the sand stays dry, against how
	 * long the slowest Driftling needs to cross it.
	 */
	void TideSettings(VBoxContainer sec, int k)
	{
		var s = S;
		var e = SP.Edge(s, k)!;
		var len = Tide.SandbarLength(SP.Nodes(s)[SP.From(e)], SP.Nodes(s)[SP.To(e)], e["via"]);
		var es = new EdgeSpec(e);
		var cycle = Tide.Cycle(es.Tide, len ?? 0);
		var tide = e["tide"] as JsObject;
		double period = tide?["period"]?.AsNumber ?? cycle.Period / (double)PathSim.TPS, dry = tide?["dry"]?.AsNumber ?? cycle.Dry / (double)PathSim.TPS;
		void Set(double p, double d) => Ed.Doc.Edit(sp =>
		{
			var phase = tide?["phase"]?.AsNumber;
			var t = new JsObject().Set("period", p).Set("dry", Math.Min(d, p - 0.5));
			if (phase is { } ph && ph < p) t.Set("phase", ph);
			SP.Edge(sp, k)!.Set("tide", t);
		});
		string Secs(double v) => T("create.secs", ("s", Ui.Words.Num(Math.Round(v * 10) / 10)));
		sec.AddChild(W.Stepper(T("links.tide"), period, 2, 120, v => Set(v, dry), 1, Secs, T("links.tideSub")));
		sec.AddChild(W.Stepper(T("links.lowTide"), dry, 0.5, 119.5, v => Set(Math.Max(period, Math.Ceiling(v + 0.5)), v), 0.5, Secs, T("links.lowTideSub")));
		if (len is not { } l) return;
		var need = Tide.DryNeeded(l);
		var time = Secs(Math.Ceiling(need * 10.0 / PathSim.TPS) / 10);
		sec.AddChild(cycle.Dry >= need ? W.Note(T("links.crossIn", ("time", time), ("n", Tide.PerLowTide(cycle, l))), true) : W.Note(T("links.tooShort", ("time", time)), false, new Color("#b0462a")));
	}
}
