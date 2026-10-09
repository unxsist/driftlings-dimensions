using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Js;
using Driftlings.Sim;
using Godot;
using static Driftlings.Create.Geometry;
using static Driftlings.Create.Spec;

namespace Driftlings.Create;

/** Kinds of thing the pointer can take hold of on the map. */
public enum HitKind { Node, Knob, Via, ViaKnob, Edge, Prop, PropRing, Land, LandRim, LandKnob, BrookPt, Brook, Beacon, BeaconKnob, Treasure, Arrow }

/**
 * Something on the map the pointer can take hold of (create/overlay.ts Hit): a point or its
 * knob (by name), a bend or its knob (path, bend), a path (and where on it), a prop or its ring, a
 * meadow, its rim or knob, a brook point, a beacon or its knob, a treasure, a junction's arrow
 * (node, path).
 */
public sealed record Hit(HitKind Kind, string Name = "", int Index = -1, int K = -1, Vector3 At = default);

/** A handle the picker can find: what it is, where, and its rank among handles under the pointer. */
public readonly record struct Handle(Hit Hit, Vector3 At, int Rank);

/** What the overlay shows, per tool. */
public sealed record Show(bool Pucks = false, bool Knobs = false, bool Beads = false, bool Lands = false, bool Brooks = false, bool Light = false, bool Arrows = false, bool Treasures = false, float Paths = 1);

/**
 * The instant layer (create/overlay.ts): the level as you shape it, drawn over the island and
 * rebuilt on every change (every pointer move in a drag). Paths are felt ribbons tinted by slope
 * (green fine, butter steep, rose too steep), links in their kind's colour (dashed while closed),
 * points are felt pucks (entrance, home, junctions in their colours), with knobs on stalks to
 * lift them, beads for bends (faded when their height is the automatic blend), and, as each tool
 * needs them, meadow rims, brooks, light lanes, junction arrows, treasures and the flow test's
 * footprints.
 */
public sealed class Overlay
{
	readonly Editor _ed;
	public readonly Node3D Group = new() { Name = "Overlay" };
	public readonly List<Handle> Handles = [];
	/** Handles' size factor in the last rebuild (knobs stand this much higher too). */
	public float S = 1;
	readonly Ribbons _paths, _extras;
	readonly Handles _pucks, _rings, _stalks, _knobs, _knobsFaint, _beads, _beadsFaint, _tiers, _feet, _gems, _arrows, _acorns;
	readonly Handles[] _all;

	static class Col
	{
		public static readonly Color Ok = Draw.Lin("#3f8f3a"), Steep = Draw.Lin("#ffb21e"), Bad = Draw.Lin("#f0506e"), Ink = Draw.Lin("#4a2818");
		public static readonly Color Entrance = Draw.Lin("#a57cf2"), Exit = Draw.Lin("#ffbf2a"), Junction = Draw.Lin("#ffc93c"), Point = Draw.Lin("#f9e6c8"), Void = Draw.Lin("#ff8cc0");
		public static readonly Color Sw = Draw.Lin("#3ecfc6"), Facet = Draw.Lin("#58b2f2"), Sel = Draw.Lin("#ffd27a"), Hot = Draw.Lin("#fff4d8"), Home = Draw.Lin("#9df06a"), Lost = Draw.Lin("#ff6a5a");
		public static readonly Color Water = Draw.Lin("#58b2f2"), Land = Draw.Lin("#8cc860"), Lit = Draw.Lin("#ffc23a"), Dark = Draw.Lin("#9b7cff"), Gold = Draw.Lin("#ffbf2a");
		public static readonly Color Bead = Draw.Lin("#fff6e3"), Pale = Draw.Lin("#ffe6a8"), Grey = Draw.Lin("#c9b8a8");
	}

	static Color A(Color c, float a) => new(c.R, c.G, c.B, a);

	public Overlay(Editor ed, Node3D parent)
	{
		_ed = ed;
		parent.AddChild(Group);
		_extras = new Ribbons(Group);
		_paths = new Ribbons(Group);
		_rings = new Handles(Group, new TorusMesh { InnerRadius = 0.55f, OuterRadius = 0.69f, Rings = 28, RingSegments = 6 }, 64);
		_pucks = new Handles(Group, new CylinderMesh { TopRadius = 0.46f, BottomRadius = 0.5f, Height = 0.16f, RadialSegments = 20, Rings = 1 }, 220, new Vector3(0, 0.08f, 0));
		_stalks = new Handles(Group, new CylinderMesh { TopRadius = 0.035f, BottomRadius = 0.035f, Height = 1, RadialSegments = 6, Rings = 1 }, 400, new Vector3(0, 0.5f, 0));
		_knobs = new Handles(Group, new SphereMesh { Radius = 0.3f, Height = 0.6f, RadialSegments = 16, Rings = 8 }, 400);
		_knobsFaint = new Handles(Group, new SphereMesh { Radius = 0.26f, Height = 0.52f, RadialSegments = 14, Rings = 7 }, 400, default, 0.55f);
		_beads = new Handles(Group, new SphereMesh { Radius = 0.2f, Height = 0.4f, RadialSegments = 12, Rings = 6 }, 600);
		_beadsFaint = new Handles(Group, new SphereMesh { Radius = 0.17f, Height = 0.34f, RadialSegments = 10, Rings = 5 }, 600, default, 0.5f);
		_tiers = new Handles(Group, new CylinderMesh { TopRadius = 1.6f, BottomRadius = 1.6f, Height = 0.02f, RadialSegments = 32, Rings = 1 }, 16, default, 0.35f, false);
		_feet = new Handles(Group, new CylinderMesh { TopRadius = 0.1f, BottomRadius = 0.1f, Height = 0.01f, RadialSegments = 8, Rings = 1 }, 1600, default, 0.85f, false);
		_gems = new Handles(Group, new SphereMesh { Radius = 0.26f, Height = 0.83f, RadialSegments = 4, Rings = 2 }, 64);
		_arrows = new Handles(Group, new CylinderMesh { TopRadius = 0, BottomRadius = 0.3f, Height = 0.8f, RadialSegments = 4, Rings = 1 }, 200);
		_acorns = new Handles(Group, new SphereMesh { Radius = 0.22f, Height = 0.44f, RadialSegments = 12, Rings = 6 }, 64);
		_all = [_pucks, _rings, _stalks, _knobs, _knobsFaint, _beads, _beadsFaint, _tiers, _feet, _gems, _arrows, _acorns];
	}

	public bool Visible
	{
		get => Group.Visible;
		set => Group.Visible = value;
	}

	/** One of every handle drawn (behind the loading card), so switching tools never compiles a shader mid-edit. */
	public void Prime()
	{
		foreach (var h in _all) h.Prime();
	}

	void HandleAt(Hit hit, Vector3 at, int rank) => Handles.Add(new Handle(hit, at, rank));

	/** Rebuild everything from the spec and the editor's state. */
	public void Rebuild()
	{
		var ed = _ed;
		var s = ed.Spec;
		var show = ed.Showing;
		var sel = ed.Sel;
		var hover = ed.Hover;
		Handles.Clear();
		var S = this.S = ed.ViewScale();
		var W = MathF.Max(1, S * 0.75f);
		foreach (var x in _all) x.K = S;
		_feet.K = MathF.Max(1, S * 0.6f);
		_rings.K = MathF.Max(1, S * 0.75f);
		_pucks.K = MathF.Max(1, S * 0.85f);
		_tiers.K = 1;
		var selNode = sel?.Kind == SelKind.Node ? sel.Name : null;
		var hoverNode = hover is { Kind: HitKind.Node or HitKind.Knob } ? hover.Name : null;
		var strips = new List<Strip>();
		var extras = new List<Strip>();
		var legal = new HashSet<string>(Levels.Validator.WORLD_KINDS.GetValueOrDefault(Str(s, "world")) ?? []);

		// ─── Paths and links ───────────────────────────────────────────────
		var edges = Edges(s);
		for (var k = 0; k < edges.Count; k++)
		{
			if (edges[k] is not JsObject e) continue;
			var pts = EdgePoints(s, e);
			if (pts.Length < 2) continue;
			var kind = Kind(e);
			var info = Art.Kind(kind);
			var on = (sel?.Kind == SelKind.Edge && sel.Index == k) || (sel?.Kind == SelKind.Via && sel.Index == k);
			var hot = hover?.Kind == HitKind.Edge && hover.Index == k;
			var a = show.Paths;
			if (on || hot) strips.Add(new Strip { Pts = pts, Width = (on ? 1.5f : 1.2f) * W, Color = A(on ? Col.Sel : Col.Hot, on ? 1 : 0.7f), Plain = true, Lift = 0.05f });
			if (OnGround(kind))
			{
				var sl = Slopes(pts);
				var c = new Color[pts.Length];
				var b = kind == "walk" ? A(Col.Ok, a) : A(Draw.Lin(info.Color), a);
				for (var i = 0; i < pts.Length; i++) c[i] = sl[i] > TooSteep ? A(Col.Bad, a) : sl[i] > Steep ? A(Col.Steep, a) : b;
				strips.Add(new Strip { Pts = pts, Width = (kind == "walk" ? 0.78f : 0.86f) * W, Colors = c, Dashed = info.Closed });
			}
			else strips.Add(new Strip { Pts = pts, Width = 0.86f * W, Color = A(Draw.Lin(info.Color), legal.Contains(kind) ? a : a * 0.6f), Dashed = info.Closed });
		}

		// ─── Points ────────────────────────────────────────────────────────
		foreach (var x in new[] { _pucks, _rings, _stalks, _knobs, _knobsFaint, _beads, _beadsFaint }) x.Begin();
		foreach (var (name, v) in Nodes(s).Entries)
		{
			if (v is not JsObject n || NodePos(s, name) is not { } p) continue;
			var deg = Degree(s, name);
			var col = Flag(n, "entrance") ? Col.Entrance : Flag(n, "exit") ? Col.Exit : Flag(n, "void") ? Col.Void : Flag(n, "switch") ? Col.Sw : Flag(n, "facet") ? Col.Facet : deg >= 3 ? Col.Junction : Col.Point;
			var big = Flag(n, "entrance") || Flag(n, "exit") ? 1.25f : 1;
			var picked = name == selNode || ed.Doc.Multi.Contains(name);
			var kk = (picked ? 1.2f : name == hoverNode ? 1.12f : 1) * big;
			// A point floating over (or sunk into) the island as last grown: a stalk to the ground.
			var gy = ed.GroundAt(p.X, p.Z);
			if (!Flag(n, "void") && MathF.Abs(gy - p.Y) > 0.35f) _stalks.Add(new Vector3(p.X, MathF.Min(gy, p.Y), p.Z), new Vector3(1.3f, MathF.Abs(gy - p.Y) / S, 1.3f), Col.Ink);
			if (show.Pucks || Flag(n, "entrance") || Flag(n, "exit"))
			{
				_pucks.Add(p, kk, col);
				if (show.Pucks) HandleAt(new Hit(HitKind.Node, name), p, 2);
			}
			if (picked) _rings.Add(p + new Vector3(0, 0.1f, 0), kk * 1.15f, Col.Sel);
			if (show.Knobs && !Flag(n, "void"))
			{
				var top = p + new Vector3(0, 1.5f * S, 0);
				_stalks.Add(p, new Vector3(1, 1.5f, 1), Col.Ink);
				_knobs.Add(top, picked ? 1.3f : name == hoverNode ? 1.18f : 1, col);
				HandleAt(new Hit(HitKind.Knob, name), top, 3);
				if (!show.Pucks) HandleAt(new Hit(HitKind.Node, name), p, 1);
			}
		}
		// Bends: beads on the path (faded while their height is the automatic blend).
		if (show.Beads || show.Knobs)
			for (var k = 0; k < edges.Count; k++)
			{
				if (edges[k] is not JsObject e || Via(e) is not { } via) continue;
				for (var i = 0; i < via.Count; i++)
				{
					var (vh, own) = ViaHeight(s, k, i);
					var (vx, vz) = XZ(via[i]);
					var p = new Vector3((float)vx, BaseY + vh, (float)vz);
					var on = sel?.Kind == SelKind.Via && sel.Index == k && sel.K == i;
					var hot = hover is { Kind: HitKind.Via or HitKind.ViaKnob } && hover.Index == k && hover.K == i;
					var sc = on ? 1.35f : hot ? 1.2f : 1;
					if (show.Beads)
					{
						(own ? _beads : _beadsFaint).Add(p + new Vector3(0, 0.12f, 0), sc, on ? Col.Sel : Col.Bead);
						HandleAt(new Hit(HitKind.Via, Index: k, K: i), p, 2);
					}
					if (show.Knobs)
					{
						var top = p + new Vector3(0, 1.1f * S, 0);
						_stalks.Add(p, new Vector3(0.8f, 1.1f, 0.8f), Col.Ink);
						(own ? _knobs : _knobsFaint).Add(top, sc * 0.8f, on ? Col.Sel : own ? Col.Bead : Col.Point);
						HandleAt(new Hit(HitKind.ViaKnob, Index: k, K: i), top, 3);
					}
				}
			}

		// ─── Tiers: where the level's other heights are, round a height being dragged ──
		_tiers.Begin();
		if (ed.TierAt is { } tier)
		{
			var hs = new SortedSet<double>();
			foreach (var (_, v) in Nodes(s).Entries) if (v is JsObject n && !Flag(n, "void")) hs.Add(H(n));
			foreach (var h in hs.Take(12))
			{
				var y = BaseY + (float)h;
				var near = MathF.Abs(y - tier.Y) < 0.01f;
				_tiers.Add(new Vector3(tier.X, y + 0.03f, tier.Z), near ? 1.15f : 1, near ? A(Col.Sel, 1) : Col.Point);
			}
		}
		_tiers.End();

		// ─── Meadows and brooks ────────────────────────────────────────────
		if (show.Lands && List(s, "lands") is { } lands)
			for (var i = 0; i < lands.Count; i++)
			{
				if (lands[i] is not JsObject l) continue;
				var (lx, lz) = At(l);
				float r = (float)Num(l, "r"), y = BaseY + (float)Num(l, "h");
				var on = sel?.Kind == SelKind.Land && sel.Index == i;
				extras.Add(new Strip { Pts = Circle((float)lx, y, (float)lz, r), Width = (on ? 0.42f : 0.3f) * W, Color = A(on ? Col.Sel : Col.Land, 0.95f), Dashed = !on, Lift = 0.15f });
				var c = new Vector3((float)lx, y, (float)lz);
				_pucks.Add(c, on ? 1 : 0.8f, Col.Land);
				HandleAt(new Hit(HitKind.Land, Index: i), c, 2);
				var rim = new Vector3((float)lx + r, y + 0.15f, (float)lz);
				_beads.Add(rim, 1.6f, on ? Col.Sel : Col.Land);
				HandleAt(new Hit(HitKind.LandRim, Index: i), rim, 3);
				if (on)
				{
					var top = c + new Vector3(0, 1.5f * S, 0);
					_stalks.Add(c, new Vector3(1, 1.5f, 1), Col.Ink);
					_knobs.Add(top, 1.15f, Col.Land);
					HandleAt(new Hit(HitKind.LandKnob, Index: i), top, 4);
				}
			}
		if (List(s, "brooks") is { Count: > 0 } brooks)
			for (var i = 0; i < brooks.Count; i++)
			{
				if (brooks[i] is not JsArray b) continue;
				var pts = new Vector3[b.Count];
				for (var k = 0; k < b.Count; k++)
				{
					var (x, z) = XZ(b[k]);
					pts[k] = new Vector3((float)x, ed.GroundAt((float)x, (float)z) + 0.1f, (float)z);
				}
				var on = sel?.Kind == SelKind.Brook && sel.Index == i;
				if (show.Brooks || on) extras.Add(new Strip { Pts = pts, Width = (on ? 0.9f : 0.7f) * W, Color = A(on ? Col.Sel : Col.Water, show.Brooks ? 0.95f : 0.4f), Lift = 0.12f });
				if (!show.Brooks) continue;
				for (var k = 0; k < pts.Length; k++)
				{
					_beads.Add(pts[k], on && sel!.K == k ? 1.5f : 1.2f, Col.Water);
					HandleAt(new Hit(HitKind.BrookPt, Index: i, K: k), pts[k], 3);
				}
				if (pts.Length > 0) HandleAt(new Hit(HitKind.Brook, Index: i, At: pts[0]), pts[0], 0);
			}

		// ─── Light: beacons, lanes (lit or dark), prism spots ─────────────
		_gems.Begin();
		var beacons = Obj(s, "beacons");
		var lightSpec = Obj(s, "light");
		if (show.Light || beacons != null || lightSpec != null)
		{
			var L = ed.Light;
			(byte[] Beams, byte[] Points)? lit = L is { } ll ? Sim.Light.Shine(ll.Graph, Sim.Light.LanesAt(ll.Graph.Points.Length, ll.Graph.Lanes), p => ll.Prisms.Contains(ll.Names[p])) : null;
			bool IsLit(string name) => L != null && lit != null && L.Names.IndexOf(name) is var ix && ix >= 0 && lit.Value.Points[ix] != 0;
			var sources = Sources(s);
			if (beacons != null)
				foreach (var (name, v) in beacons.Entries)
				{
					if (v is not JsObject b || LightPos(s, name) is not { } p) continue;
					var on = sel?.Kind == SelKind.Beacon && sel.Name == name;
					_gems.Add(p, on ? 1.35f : 1, IsLit(name) ? Col.Lit : Col.Dark);
					if (sources.Contains(name)) _rings.Add(p - new Vector3(0, 0.2f, 0), 1.1f, Col.Lit);
					var gy = ed.GroundAt(p.X, p.Z);
					_stalks.Add(new Vector3(p.X, gy, p.Z), new Vector3(0.8f, MathF.Max(0.01f, p.Y - gy) / S, 0.8f), Col.Ink);
					if (show.Light) HandleAt(new Hit(HitKind.Beacon, name), p, 3);
					if (show.Light && on)
					{
						var top = p + new Vector3(0, 1.2f * S, 0);
						_knobs.Add(top, 1, Col.Lit);
						HandleAt(new Hit(HitKind.BeaconKnob, name), top, 4);
					}
				}
			foreach (var name in sources) if (NodePos(s, name) is { } np) _rings.Add(np, 1.3f, Col.Lit);
			foreach (var (a, b) in Lanes(s))
			{
				if (LightPos(s, a) is not { } pa || LightPos(s, b) is not { } pb) continue;
				var on = false;
				if (L != null && lit != null)
				{
					var lanes = L.Graph.Lanes;
					for (var li = 0; li < lanes.Length; li++)
						if ((L.Names[lanes[li].A] == a && L.Names[lanes[li].B] == b) || (L.Names[lanes[li].A] == b && L.Names[lanes[li].B] == a))
						{
							on = lit.Value.Beams[li * 2] != 0 || lit.Value.Beams[li * 2 + 1] != 0;
							break;
						}
				}
				extras.Add(new Strip { Pts = [pa, pb], Width = (on ? 0.32f : 0.2f) * W, Color = A(on ? Col.Lit : Col.Dark, show.Light ? (on ? 0.95f : 0.6f) : 0.35f), Plain = true, Lift = 0.9f });
			}
		}
		_gems.End();

		// ─── Junction arrows (Ways) ───────────────────────────────────────
		_arrows.Begin();
		if (show.Arrows)
			foreach (var name in Nodes(s).Keys)
			{
				if (Degree(s, name) < 3 || NodePos(s, name) is not { } p) continue;
				var ways = ed.WaysAt(name);
				var chosen = new Dictionary<int, bool>();
				foreach (var w in ways.Values) chosen[w.to] = chosen.GetValueOrDefault(w.to) || w.own;
				for (var k = 0; k < edges.Count; k++)
				{
					if (edges[k] is not JsObject e || (From(e) != name && To(e) != name)) continue;
					var pts = EdgePoints(s, e);
					if (pts.Length < 2) continue;
					var len = MathF.Max(1, PathLen(pts));
					var along = From(e) == name ? PointAlong(pts, MathF.Min(0.5f, 1.6f / len)) : PointAlong(pts, MathF.Max(0.5f, 1 - 1.6f / len));
					var dir = new Vector3(along.X - p.X, 0, along.Z - p.Z).Normalized();
					var at = new Vector3(p.X + dir.X * 1.5f * S, p.Y + 0.45f * S, p.Z + dir.Z * 1.5f * S);
					var isChosen = chosen.TryGetValue(k, out var own);
					var hot = hover?.Kind == HitKind.Arrow && hover.Name == name && hover.Index == k;
					// A cone points up: lay it down along the way (tipped a little up).
					var fwd = (dir + new Vector3(0, 0.18f, 0)).Normalized();
					var turn = new Basis(new Quaternion(Vector3.Up, fwd));
					_arrows.Add(at, hot ? 1.35f : isChosen ? 1.15f : 0.9f, own ? Col.Gold : isChosen ? Col.Pale : Col.Grey, turn);
					HandleAt(new Hit(HitKind.Arrow, name, k), at, 4);
				}
			}
		_arrows.End();

		// ─── Treasures ─────────────────────────────────────────────────────
		_acorns.Begin();
		if (List(s, "collectibles") is { } treasures)
			for (var i = 0; i < treasures.Count; i++)
			{
				if (treasures[i] is not JsObject c) continue;
				var k = Ops.EdgeRef(s, Str(c, "edge"));
				if (Edge(s, k) is not { } e) continue;
				var p = PointAlong(EdgePoints(s, e), (float)Num(c, "at"));
				var at = p + new Vector3(0, 0.7f * S, 0);
				var on = sel?.Kind == SelKind.Treasure && sel.Index == i;
				_acorns.Add(at, on ? 1.4f : 1, Col.Gold);
				if (show.Treasures) HandleAt(new Hit(HitKind.Treasure, Index: i), at, 3);
			}
		_acorns.End();

		// ─── The ring on the picked prop ──────────────────────────────────
		if (sel?.Kind == SelKind.Prop && List(s, "props")?[sel.Index] is JsObject pr)
		{
			var (px, pz) = At(pr);
			var y = ed.GroundAt((float)px, (float)pz) + 0.12f;
			var r = MathF.Max(0.9f, ed.Props.Radius(sel.Index, s) * 1.15f);
			extras.Add(new Strip { Pts = Circle((float)px, y, (float)pz, r), Width = 0.18f * W, Color = A(Col.Sel, 0.95f) });
			var rot = (float)Num(pr, "rot") * MathF.PI / 180;
			var knob = new Vector3((float)px + MathF.Cos(-rot) * r, y + 0.1f, (float)pz + MathF.Sin(-rot) * r);
			_knobs.Add(knob, 1, Col.Sel);
			HandleAt(new Hit(HitKind.PropRing, Index: sel.Index), knob, 5);
		}

		// ─── The line being drawn ─────────────────────────────────────────
		if (ed.Draft is { } draft && draft.pts.Count >= 2)
		{
			extras.Add(new Strip { Pts = [.. draft.pts], Width = 0.5f * W, Color = A(draft.color, 0.95f), Dashed = true, Lift = 0.12f });
			for (var i = 0; i < draft.pts.Count - 1; i++) _beads.Add(draft.pts[i] + new Vector3(0, 0.15f, 0), 1.1f, draft.color);
		}

		// ─── Footprints (the flow test) ───────────────────────────────────
		_feet.Begin();
		// Little footprints, left and right of the way they walked: green for those who got home.
		if (ed.Footprints is { } f && show.Paths > 0.5f)
			for (int i = 0, n = 0; i + 3 < f.Length; i += 4, n++)
			{
				var side = n % 2 == 1 ? 0.16f : -0.16f;
				_feet.Add(new Vector3(f[i] + side, f[i + 1] + 0.14f, f[i + 2] - side * 0.6f), 0.8f, f[i + 3] > 0.5f ? Col.Home : Col.Lost);
			}
		_feet.End();

		_paths.Set(strips);
		_extras.Set(extras);
		foreach (var x in new[] { _pucks, _rings, _stalks, _knobs, _knobsFaint, _beads, _beadsFaint }) x.End();
	}

	static Vector3[] Circle(float cx, float y, float cz, float r)
	{
		var ring = new Vector3[49];
		for (var a = 0; a <= 48; a++)
		{
			var t = a / 48f * MathF.Tau;
			ring[a] = new Vector3(cx + MathF.Cos(t) * r, y, cz + MathF.Sin(t) * r);
		}
		return ring;
	}
}
