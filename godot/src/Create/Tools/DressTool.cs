using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Driftlings.World;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Dress (create/tools/dress.ts): the world's kit parts, by shelf (trees, rocks, plants, buildings,
 * creatures, lights…). Pick one and it follows the pointer as a ghost (a finger: where it last
 * touched); tap to set it down, as many as you like. Pick a placed prop to move it (drag), turn and
 * size it (the gold ring's knob, or the sliders), copy or remove it. Treasures snap onto paths;
 * lantern posts go on points.
 */
public sealed class DressTool(Editor ed) : Tool(ed)
{
	static readonly Shelf[] ShelfOrder = [Shelf.Trees, Shelf.Rocks, Shelf.Plants, Shelf.Homestead, Shelf.Buildings, Shelf.Creatures, Shelf.Lights, Shelf.Crystals, Shelf.Ruins, Shelf.Odds];
	static readonly string[] Homestead = ["barrel", "crate", "crates_stack", "woodpile", "log_bench", "stump_axe", "bucket", "cart", "hay_bale", "hay_bales", "mailbox", "washing_line", "garden_patch", "well", "picket_fence"];
	static readonly string[] Greenery = ["bush_a", "bush_b", "bush_c", "fern", "lupins", "flower_pot", "flower_pot_b", "planter", "ivy_hang", "ivy_short"];

	/** What each world's makers find in the catalogue (world/kitCatalog.ts CATALOG): their own kit first, odds and ends after. */
	public static List<Catalog> CatalogOf(string world)
	{
		List<Catalog> Kit(string k) => [.. Catalog.All.Where(p => p.Kit == k)];
		List<Catalog> Clutter(params string[] names) => [.. Catalog.All.Where(p => p.Kit == "clutter" && names.Contains(p.Part))];
		List<Catalog> Pick(params string[] names) => [.. Homestead.Concat(Greenery).Where(names.Contains).Select(n => Catalog.Of("clutter", n)!).Where(c => c != null)];
		var list = world switch
		{
			"crystal" => [.. Kit("crystal"), .. Kit("caverns"), .. Clutter("pick_stump", "crystal_crate"), .. Pick("barrel", "crate", "crates_stack", "woodpile", "bucket", "cart", "log_bench", "fern", "ivy_hang", "ivy_short")],
			"cloud" => [.. Kit("cloud"), .. Clutter("urn", "potted_shrub"), .. Pick("barrel", "crate", "crates_stack", "bucket", "flower_pot", "flower_pot_b", "planter", "bush_b", "lupins", "ivy_hang", "ivy_short")],
			"mushroom" => [.. Kit("mushroom"), .. Pick("barrel", "crate", "crates_stack", "bucket", "log_bench", "woodpile")],
			"cove" => [.. Kit("cove"), .. Pick("barrel", "crate", "crates_stack", "bucket", "log_bench")],
			_ => (List<Catalog>)[.. Kit("meadow"), .. Clutter(Homestead), .. Clutter(Greenery)],
		};
		list.AddRange(Kit("items"));
		return list;
	}

	static string ShelfId(Shelf s) => s.ToString().ToLowerInvariant();
	public static string PartName(Catalog p) => Ui.Words.Has($"prop.{p.Kit}.{p.Part}") ? Ui.Words.T($"prop.{p.Kit}.{p.Part}") : p.Part;

	public string ShelfNow = "trees";
	/** What's in hand: a part, a treasure, a lantern post (null: nothing). */
	Catalog? _part;
	string? _armed;
	double _rot, _scale = 1;
	int _moving = -1;
	(int i, float r0, double s0)? _turning;
	int _treasureMove = -1;

	public override string Id => "dress";
	public override string Felt => "pink";
	public override Show Show => _armed == "lantern" ? new(Treasures: true, Pucks: true, Paths: 0.8f) : _armed == "treasure" ? new(Treasures: true) : new(Treasures: true, Paths: 0.45f);
	public bool Placing => _armed != null;

	public override string Help()
	{
		if (_armed == "part" && _part != null)
		{
			var name = PartName(_part);
			return T("dress.helpPart", ("name", name), ("lname", name.ToLowerInvariant()));
		}
		return _armed == "treasure" ? T("dress.helpTreasure") : _armed == "lantern" ? T("dress.helpLantern") : T("dress.help");
	}

	public override void Leave() => Ed.Props.HideGhost();

	List<Shelf> Shelves()
	{
		var parts = CatalogOf(SP.Str(S, "world"));
		return [.. ShelfOrder.Where(s => parts.Any(p => p.Shelf == s))];
	}

	public override void Enter()
	{
		// Start on a shelf this world has.
		var shelves = Shelves();
		if (ShelfNow != "special" && !shelves.Any(s => ShelfId(s) == ShelfNow)) ShelfNow = shelves.Count > 0 ? ShelfId(shelves[0]) : "special";
	}

	JsObject GhostSpec(float x, float z)
	{
		var o = new JsObject().Set("kit", $"props_{_part!.Kit}").Set("part", _part.Part).Set("at", SP.Pair(Ops.R(x), Ops.R(z)));
		if (_part.Lift != 0) o.Set("y", _part.Lift);
		return o.Set("rot", Math.Round(_rot)).Set("scale", Math.Round(_scale * 100) / 100);
	}

	public override Hit? Hover(Ptr p)
	{
		if (_armed == "part")
		{
			if (Ed.GroundUnder(p) is { onIsland: true } g) Ed.Props.Ghost(GhostSpec(g.p.X, g.p.Z));
			else Ed.Props.HideGhost();
			return null;
		}
		if (_armed == "treasure") return Ed.EdgeAt(p) is { } e ? new Hit(HitKind.Edge, Index: e.index, At: e.at) : null;
		if (_armed == "lantern") return Ed.HandleAt(p, HitKind.Node);
		if (Ed.HandleAt(p, HitKind.PropRing, HitKind.Treasure) is { } h) return h;
		return Ed.PropAt(p) is { } i ? new Hit(HitKind.Prop, Index: i) : null;
	}

	public override bool Grab(Ptr p)
	{
		if (_armed != null) return false;
		var h = Ed.HandleAt(p, HitKind.PropRing, HitKind.Treasure);
		if (h?.Kind == HitKind.PropRing)
		{
			var pr = (JsObject)SP.List(S, "props")![h.Index]!;
			var (px, pz) = SP.At(pr);
			if (Ed.Pick.Plane(p.At, Ed.GroundAt((float)px, (float)pz)) is not { } g) return false;
			_turning = (h.Index, MathF.Max(0.3f, new Vector2(g.p.X - (float)px, g.p.Z - (float)pz).Length()), SP.Num(pr, "scale", 1));
			Ed.Doc.Begin();
			return true;
		}
		if (h?.Kind == HitKind.Treasure)
		{
			_treasureMove = h.Index;
			Ed.Doc.Select(Sel.OfTreasure(h.Index));
			Ed.Doc.Begin();
			return true;
		}
		if (Ed.PropAt(p) is not { } i) return false;
		Ed.Doc.Select(Sel.OfProp(i));
		_moving = i;
		Ed.Doc.Begin();
		return true;
	}

	public override void Drag(Ptr p)
	{
		if (_turning is { } T0)
		{
			var pr = (JsObject)SP.List(S, "props")![T0.i]!;
			var (px, pz) = SP.At(pr);
			if (Ed.Pick.Plane(p.At, Ed.GroundAt((float)px, (float)pz)) is not { } g) return;
			float dx = g.p.X - (float)px, dz = g.p.Z - (float)pz;
			var rot = ((-MathF.Atan2(dz, dx) * 180 / MathF.PI) % 360 + 360) % 360;
			var sc = Math.Clamp(T0.s0 * new Vector2(dx, dz).Length() / T0.r0, 0.2, 5);
			Ed.Doc.Live(s =>
			{
				var q = (JsObject)SP.List(s, "props")![T0.i]!;
				q.Set("rot", Math.Round(rot));
				q.Set("scale", Math.Round(sc * 100) / 100);
			});
			Ed.Bubbles.Clear();
			if (Ed.Props.Sphere(T0.i) is { } sp) Ed.Bubbles.Add(new MapLabel("turn", sp.c, $"{Math.Round(rot)}° · ×{sc:0.00}", LabelLook.Bubble, 60));
			return;
		}
		if (_treasureMove >= 0)
		{
			var i = _treasureMove;
			if (Ed.EdgeAt(p) is { } e)
				Ed.Doc.Live(s =>
				{
					var edge = SP.Edge(s, e.index)!;
					SP.List(s, "collectibles")!.Items[i] = new JsObject().Set("edge", Ops.EdgeName(edge)).Set("at", Math.Round(NearestOn(EdgePoints(s, edge), e.at.X, e.at.Z).t * 1000) / 1000);
				});
			return;
		}
		if (_moving >= 0)
		{
			var i = _moving;
			var (px, pz) = SP.At((JsObject)SP.List(S, "props")![i]!);
			if (Ed.GroundUnder(p, Ed.GroundAt((float)px, (float)pz)) is { } g)
				Ed.Doc.Live(s => ((JsObject)SP.List(s, "props")![i]!).Set("at", SP.Pair(Ops.R(g.p.X), Ops.R(g.p.Z))));
		}
	}

	public override void Release(Ptr p)
	{
		_moving = -1;
		_turning = null;
		_treasureMove = -1;
		Ed.Bubbles.Clear();
	}

	public override void Tap(Ptr p)
	{
		if (_armed == "part")
		{
			if (Ed.GroundUnder(p) is not { onIsland: true } g)
			{
				Ed.Toast(T("dress.onGround"), "warn");
				return;
			}
			var spec = GhostSpec(g.p.X, g.p.Z);
			Ed.Doc.Edit(s => SP.List(s, "props", true)!.Add(spec));
			// (A finger has no hover: the ghost shows where the last one went.)
			Ed.Props.Ghost(spec);
			// A little variety for the next one.
			_rot = (_rot + 47) % 360;
			return;
		}
		if (_armed == "treasure")
		{
			var e = Ed.EdgeAt(p) ?? NearPath(p);
			if (e is not { } ee)
			{
				Ed.Toast(T("dress.onPath"), "warn");
				return;
			}
			Ed.Doc.Edit(s =>
			{
				var edge = SP.Edge(s, ee.index)!;
				SP.List(s, "collectibles", true)!.Add(new JsObject().Set("edge", Ops.EdgeName(edge)).Set("at", Math.Round(NearestOn(EdgePoints(s, edge), ee.at.X, ee.at.Z).t * 1000) / 1000));
			});
			Ed.Toast(T("dress.treasureToast"), "ok");
			return;
		}
		if (_armed == "lantern")
		{
			if (Ed.HandleAt(p, HitKind.Node) is not { Kind: HitKind.Node } h) return;
			Ed.Doc.Edit(s =>
			{
				var n = SP.Node(s, h.Name)!;
				SP.SetFlag(n, "lantern", !SP.Flag(n, "lantern"));
			});
			return;
		}
		if (Ed.HandleAt(p, HitKind.Treasure) is { Kind: HitKind.Treasure } tr)
		{
			Ed.Doc.Select(Sel.OfTreasure(tr.Index));
			return;
		}
		Ed.Doc.Select(Ed.PropAt(p) is { } i ? Sel.OfProp(i) : null);
	}

	/** The path nearest the ground under the pointer, if one is within a couple of steps. */
	(int index, Vector3 at)? NearPath(Ptr p)
	{
		if (Ed.GroundUnder(p) is not { } g) return null;
		(int, Vector3)? best = null;
		var bd = 2.5f;
		var edges = SP.Edges(S);
		for (var k = 0; k < edges.Count; k++)
		{
			if (edges[k] is not JsObject e) continue;
			var n = NearestOn(EdgePoints(S, e), g.p.X, g.p.Z);
			if (n.d < bd)
			{
				bd = n.d;
				best = (k, n.p);
			}
		}
		return best;
	}

	public override bool Cancel()
	{
		if (_armed == null) return false;
		_armed = null;
		_part = null;
		Ed.Props.HideGhost();
		Ed.Refresh("tool");
		return true;
	}

	public override bool Remove()
	{
		var sel = Ed.Sel;
		var key = sel?.Kind switch { SelKind.Prop => "props", SelKind.Treasure => "collectibles", _ => null };
		if (key == null) return false;
		Ed.Doc.Edit(s =>
		{
			SP.List(s, key)!.Items.RemoveAt(sel!.Index);
			SP.Tidy(s, key);
		});
		Ed.Doc.Select(null);
		return true;
	}

	void Duplicate(int i)
	{
		var index = 0;
		Ed.Doc.Edit(s =>
		{
			var props = SP.List(s, "props")!;
			var src = (JsObject)props[i]!;
			var copy = (JsObject)src.Clone();
			var (x, z) = SP.At(src);
			copy.Set("at", SP.Pair(Ops.R(x + 1.6), Ops.R(z + 1.2)));
			props.Add(copy);
			index = props.Count - 1;
		});
		Ed.Doc.Select(Sel.OfProp(index));
	}

	public override List<MenuItem>? Menu(Ptr p)
	{
		if (Ed.PropAt(p) is not { } i) return null;
		Ed.Doc.Select(Sel.OfProp(i));
		return
		[
			new(T("dress.quarter"), () => Ed.Doc.Edit(s =>
			{
				var q = (JsObject)SP.List(s, "props")![i]!;
				q.Set("rot", (SP.Num(q, "rot") + 90) % 360);
			})),
			new(T("dress.copyIt"), () => Duplicate(i)),
			new(T("create.delete"), () => Remove(), true),
		];
	}

	void Arm(string? what, Catalog? part = null)
	{
		_armed = what;
		_part = part;
		// Upright tablets: tuck the drawer away so the island is there to place it on.
		if (what != null && Ed.Ui.Upright) Ed.Ui.Drawer(false);
		if (part != null) _scale = part.Scale;
		else Ed.Props.HideGhost();
		Ed.Doc.Select(null);
		Ed.Overlay.Rebuild();
		Ed.Relabel();
		Ed.Refresh("tool");
	}

	public override void Panel(VBoxContainer box)
	{
		var s = S;
		var sel = Ed.Sel;
		if (sel?.Kind == SelKind.Prop && SP.List(s, "props")?[sel.Index] is JsObject pr)
		{
			var i = sel.Index;
			var info = Catalog.Of(SP.Str(pr, "kit"), SP.Str(pr, "part"));
			JsObject Q(JsObject sp) => (JsObject)SP.List(sp, "props")![i]!;
			box.AddChild(W.Section(info != null ? PartName(info) : SP.Str(pr, "part"),
				W.Slider(T("dress.turn"), SP.Num(pr, "rot"), 0, 359, 1, v => $"{Math.Round(v)}°", v => Ed.Doc.Live(sp => Q(sp).Set("rot", Math.Round(v))), _ => Ed.Doc.End()),
				W.Slider(T("dress.size"), SP.Num(pr, "scale", 1), 0.3, 3, 0.05, v => $"×{Ui.Words.Num(v, 2)}", v => Ed.Doc.Live(sp => Q(sp).Set("scale", Math.Round(v * 100) / 100)), _ => Ed.Doc.End()),
				W.Slider(T("dress.lift"), SP.Num(pr, "y"), -1, 8, 0.1, v => v != 0 ? T("dress.up", ("v", Ui.Words.Num(v, 1))) : T("dress.onTheGround"), v => Ed.Doc.Live(sp =>
				{
					if (Math.Abs(v) < 0.05) Q(sp).Remove("y");
					else Q(sp).Set("y", Math.Round(v * 10) / 10);
				}), _ => Ed.Doc.End()),
				W.Actions(W.Pill(T("create.copy"), "sky", () => Duplicate(i)), W.Pill(T("create.delete"), "rose", () => Remove()), W.Pill(T("create.done"), "stone", () => Ed.Doc.Select(null)))));
			return;
		}
		if (sel?.Kind == SelKind.Treasure)
		{
			box.AddChild(W.Section(T("dress.aTreasure"), W.Note(T("dress.treasureNote")), W.Actions(W.Pill(T("create.delete"), "rose", () => Remove()))));
			return;
		}
		var shelves = Shelves().Select(sh => (ShelfId(sh), Ui.Words.T($"shelf.{ShelfId(sh)}"), "moss")).ToList();
		shelves.Add(("special", T("dress.special"), "gold"));
		box.AddChild(W.Chips(shelves, ShelfNow, id =>
		{
			ShelfNow = id;
			Ed.Refresh("tool");
		}, 36));
		var grid = new GridContainer { Columns = 3, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		grid.AddThemeConstantOverride("h_separation", 6);
		grid.AddThemeConstantOverride("v_separation", 6);
		if (ShelfNow == "special")
		{
			grid.AddChild(Card(T("dress.treasure"), Art.Tool("treasure", 48), _armed == "treasure", () => Arm(_armed == "treasure" ? null : "treasure")));
			grid.AddChild(Card(T("dress.lanternPost"), Art.Tool("lantern", 48), _armed == "lantern", () => Arm(_armed == "lantern" ? null : "lantern")));
		}
		else
			foreach (var part in CatalogOf(SP.Str(s, "world")).Where(p => ShelfId(p.Shelf) == ShelfNow))
			{
				var on = _armed == "part" && _part == part;
				grid.AddChild(Card(PartName(part), Thumbs.Of(part) ?? Art.Tool("dress", 48), on, () => Arm(on ? null : "part", on ? null : part)));
			}
		box.AddChild(W.Section(T(_armed != null ? "dress.placing" : "dress.pick"), grid));
		if (_armed == "part")
			box.AddChild(W.Section("",
				W.Slider(T("dress.turn"), _rot, 0, 359, 1, v => $"{Math.Round(v)}°", v => _rot = v, v => _rot = v),
				W.Slider(T("dress.size"), _scale, 0.3, 3, 0.05, v => $"×{Ui.Words.Num(v, 2)}", v => _scale = v, v => _scale = v),
				W.Actions(W.Pill(T("dress.donePlacing"), "stone", () => Cancel()))));
		var auto = SP.Obj(s, "decor")?["auto"]?.AsString ?? "full";
		box.AddChild(W.Section(T("dress.scenery"), W.Chips([("full", T("dress.plenty"), "moss"), ("light", T("dress.aLittle"), "moss"), ("none", T("dress.none"), "moss")], auto, id => Ed.Doc.Edit(sp =>
		{
			var decor = SP.Obj(sp, "decor", true)!;
			if (id == "full") decor.Remove("auto");
			else decor.Set("auto", id);
			SP.Tidy(sp, "decor");
		})), W.Note($"{T("dress.byHand", ("n", SP.Count(s, "props")))} · {T("dress.treasures", ("n", SP.Count(s, "collectibles")))}", true)));
	}

	/** A part's card on the shelf: its picture and its name. */
	static Button Card(string label, Texture2D pic, bool on, Action pick)
	{
		var b = new Button { CustomMinimumSize = new Vector2(92, 104), FocusMode = Control.FocusModeEnum.None, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseDefaultCursorShape = Control.CursorShape.PointingHand, TooltipText = label };
		var box = Ui.UiKit.Pill(on ? "butter" : "cream", 40, 6, 6);
		foreach (var k in new[] { "normal", "hover", "pressed", "focus" }) b.AddThemeStyleboxOverride(k, box);
		var v = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
		v.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		v.OffsetLeft = v.OffsetTop = 6;
		v.OffsetRight = v.OffsetBottom = -6;
		var img = new TextureRect { Texture = pic, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(0, 58), MouseFilter = Control.MouseFilterEnum.Ignore };
		v.AddChild(img);
		var l = Ui.UiKit.Text(label, 12, Ui.UiKit.InkStrong, "title", 600);
		l.HorizontalAlignment = HorizontalAlignment.Center;
		l.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		l.MaxLinesVisible = 2;
		v.AddChild(l);
		b.AddChild(v);
		b.Pressed += pick;
		return b;
	}
}
