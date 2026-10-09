using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Light, for the Crystal Caverns (create/tools/light.ts): beacons stand free of the paths; lanes
 * join two light points (beacons or path points) that a beam can run along; sources shine on their
 * own; prism spots (path points) split the light every way once a Driftling sets a prism down
 * there. Lit lanes glow gold in the preview, dark ones violet; doors, lifts and runes take their
 * power from a light point (Links).
 */
public sealed class LightTool(Editor ed) : Tool(ed)
{
	public string Mode = "beacon";
	string? _laneFrom;
	(string name, Vector3 at)? _lifting;
	string? _moving;

	public override string Id => "light";
	public override string Felt => "lilac";
	public override Show Show => new(Light: true, Pucks: true, Paths: 0.8f);

	public override string Help() => Mode == "lane" ? T(_laneFrom != null ? "light.helpLaneTo" : "light.helpLane") : T("light.help");

	public override void Leave() => Cancel();

	string? PointAt(Ptr p) => Ed.HandleAt(p, HitKind.Beacon, HitKind.Node) is { Kind: HitKind.Beacon or HitKind.Node } h ? h.Name : null;

	public override Hit? Hover(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.BeaconKnob, HitKind.Beacon, HitKind.Node);
		if (Mode == "lane" && _laneFrom != null && LightPos(S, _laneFrom) is { } a)
		{
			var name = h is { Kind: HitKind.Beacon or HitKind.Node } ? h.Name : null;
			Vector3? b = name != null ? LightPos(S, name) + new Vector3(0, 0.9f, 0) : Ed.GroundUnder(p) is { } g ? g.p + new Vector3(0, 0.9f, 0) : null;
			Ed.Draft = b is { } bb ? ([a + new Vector3(0, 0.9f, 0), bb], Draw.Lin("#ffd27a")) : null;
		}
		return h;
	}

	public override bool Grab(Ptr p)
	{
		var h = Ed.HandleAt(p, HitKind.BeaconKnob, HitKind.Beacon);
		if (h == null) return false;
		if (h.Kind == HitKind.BeaconKnob) _lifting = (h.Name, LightPos(S, h.Name)!.Value + new Vector3(0, 1.2f * Ed.Overlay.S, 0));
		else if (Mode == "beacon")
		{
			_moving = h.Name;
			Ed.Doc.Select(Sel.OfBeacon(h.Name));
		}
		else return false;
		Ed.Doc.Begin();
		return true;
	}

	public override void Drag(Ptr p)
	{
		if (_lifting is { } L)
		{
			if (Ed.Pick.Upright(p.At, L.at) is not { } g) return;
			var h = Math.Clamp(Ops.SnapH(g.Y - 1.2f * Ed.Overlay.S - SP.BaseY), -20, 40);
			Ed.Doc.Live(s => ((JsObject)SP.Obj(s, "beacons")![L.name]!).Set("h", h));
			Ed.Bubbles.Clear();
			Ed.Bubbles.Add(new MapLabel("lift", new Vector3(L.at.X, SP.BaseY + (float)h, L.at.Z), T("light.beaconH", ("h", Editor.FmtH(h))), LabelLook.Bubble, 80));
		}
		else if (_moving is { } name && SP.Obj(S, "beacons")?[name] is JsObject b && Ed.GroundUnder(p, SP.BaseY + (float)SP.Num(b, "h")) is { } g)
			Ed.Doc.Live(s => ((JsObject)SP.Obj(s, "beacons")![name]!).Set("at", SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z))));
	}

	public override void Release(Ptr p)
	{
		_lifting = null;
		_moving = null;
		Ed.Bubbles.Clear();
	}

	public override void Tap(Ptr p)
	{
		var name = PointAt(p);
		if (Mode == "lane")
		{
			if (name == null)
			{
				Cancel();
				return;
			}
			if (_laneFrom == null)
			{
				_laneFrom = name;
				Select(name);
				Ed.Refresh("tool");
				return;
			}
			if (name != _laneFrom)
			{
				var a = _laneFrom;
				Ed.Doc.Edit(s => Ops.ToggleLane(s, a, name));
			}
			_laneFrom = null;
			Ed.Draft = null;
			Select(name);
			return;
		}
		if (name != null)
		{
			Select(name);
			return;
		}
		if (Ed.GroundUnder(p) is not { } g) return;
		var h = Ops.SnapH((g.onIsland ? g.p.Y : SP.BaseY) - SP.BaseY + 1.5);
		var made = "";
		Ed.Doc.Edit(s =>
		{
			made = Ops.FreshName(s, Ops.IdWord("beacon"));
			SP.Obj(s, "beacons", true)!.Set(made, new JsObject().Set("at", SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z))).Set("h", h));
			// The first beacon shines on its own: something to start from.
			if (SP.Sources(s).Count == 0) Ops.ToggleSource(s, made);
		});
		Select(made);
	}

	void Select(string name)
	{
		if (SP.Obj(S, "beacons")?.Has(name) ?? false) Ed.Doc.Select(Sel.OfBeacon(name));
		else if (SP.HasNode(S, name)) Ed.Doc.Select(Sel.OfNode(name));
	}

	public override bool Cancel()
	{
		if (_laneFrom == null) return false;
		_laneFrom = null;
		Ed.Draft = null;
		Ed.Overlay.Rebuild();
		Ed.Refresh("tool");
		return true;
	}

	public override bool Remove()
	{
		if (Ed.Sel is not { Kind: SelKind.Beacon } sel) return false;
		Ed.Doc.Edit(s => Ops.DeleteBeacon(s, sel.Name));
		Ed.Doc.Select(null);
		return true;
	}

	public override List<MenuItem>? Menu(Ptr p)
	{
		if (PointAt(p) is not { } name) return null;
		Select(name);
		var items = new List<MenuItem> { new(T(SP.Sources(S).Contains(name) ? "light.stopShining" : "light.shine"), () => Ed.Doc.Edit(s => Ops.ToggleSource(s, name))) };
		if (SP.Obj(S, "beacons")?.Has(name) ?? false) items.Add(new(T("light.deleteBeacon"), () => Remove(), true));
		return items;
	}

	public override void Panel(VBoxContainer box)
	{
		var s = S;
		var sel = Ed.Sel;
		box.AddChild(W.Chips([("beacon", T("light.beacons"), "lilac"), ("lane", T("light.lanes"), "butter")], Mode, id =>
		{
			Cancel();
			Mode = id;
			Ed.Refresh("tool");
		}));
		box.AddChild(W.Toggle(T("light.preview"), T("light.previewSub"), Ed.PrismPreview, on =>
		{
			Ed.PrismPreview = on;
			Ed.RefreshLight();
			Ed.Refresh("tool");
		}));
		var name = sel?.Kind is SelKind.Beacon or SelKind.Node ? sel.Name : null;
		if (name != null)
		{
			var beacon = SP.Obj(s, "beacons")?[name] as JsObject;
			var sec = W.Section(beacon != null ? T("light.beacon", ("name", name)) : T("light.point", ("name", name)),
				W.Toggle(T("light.shinesOwn"), T("light.shinesOwnSub"), SP.Sources(s).Contains(name), _ => Ed.Doc.Edit(sp => Ops.ToggleSource(sp, name))));
			if (beacon != null) sec.AddChild(W.Stepper(T("create.height"), SP.Num(beacon, "h"), -20, 40, v => Ed.Doc.Edit(sp => ((JsObject)SP.Obj(sp, "beacons")![name]!).Set("h", v)), 0.5, Editor.FmtH));
			else if (SP.Node(s, name) is { } n) sec.AddChild(W.Toggle(T("create.prismSpot"), T("light.prismSub"), SP.Flag(n, "facet"), on => Ed.Doc.Edit(sp => SP.SetFlag(SP.Node(sp, name)!, "facet", on))));
			var lanes = SP.Lanes(s).Where(l => l.A == name || l.B == name).Select(l => l.A == name ? l.B : l.A).ToList();
			sec.AddChild(W.Note(lanes.Count > 0 ? T("light.lanesTo", ("list", string.Join(", ", lanes))) : T("light.noLanes"), true));
			if (beacon != null) sec.AddChild(W.Actions(W.Pill(T("light.deleteBeacon"), "rose", () => Remove())));
			box.AddChild(sec);
			return;
		}
		box.AddChild(W.Section(T("create.tool.light"), W.Note(T("light.note1")), W.Note(T("light.note2"), true),
			W.Note(T("light.counts", ("beacons", SP.Obj(s, "beacons")?.Count ?? 0), ("lanes", SP.Lanes(s).Count), ("sources", SP.Sources(s).Count)), true)));
	}
}
