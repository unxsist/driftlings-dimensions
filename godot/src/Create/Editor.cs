using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Driftlings.Gfx;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;
using Driftlings.World;
using Godot;
using static Driftlings.Create.Geometry;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/** The light baked straight from the spec, for the lit preview. */
public sealed record LightPreview(LightGraph Graph, List<string> Names, HashSet<string> Prisms);

/**
 * Create (create.html; create/main.ts, create/editor.ts): the island editor, the root of
 * scenes/create.tscn. It opens the island you had open last (or a new one), grows it, and puts the
 * editor on it: the level being made (`Doc`), the island it grows, and three feedback layers.
 *
 *   instant  every change: check and compile on the main thread, redraw the overlay (paths tinted
 *            by slope, points, handles) and the labels;
 *   flow     ~250 ms later: a worker thread plays it left alone (and the kept clear) → footprints;
 *   island   ~400 ms after a path, land or brook edit settles: the terrain grows again on a worker
 *            thread and the island is re-dressed (props and weather never wait for that).
 *
 * It routes the pointer to the current tool, turns the camera when a drag grabs nothing (one
 * finger orbits, two pinch, pan and twist), opens the menu on a long press or a right-click, and
 * keeps the draft saved.
 */
public partial class Editor : Node3D
{
	public Doc Doc { get; private set; } = null!;
	public Island Island { get; } = new();
	public Flow Flow { get; } = new();
	public Overlay Overlay { get; private set; } = null!;
	public Labels Labels { get; private set; } = null!;
	public Picker Pick { get; private set; } = null!;
	public PropLayer Props { get; private set; } = null!;
	public CameraRig Rig { get; private set; } = null!;
	public Play.FreeCam Cam { get; private set; } = null!;
	public WorldShell Shell { get; private set; } = null!;
	public EditorUi Ui { get; private set; } = null!;
	public IslandRecord Record { get; set; } = null!;
	public readonly Dictionary<string, Tool> Tools = [];
	public Tool Tool { get; private set; } = null!;
	Node3D _sky = null!, _ground = null!;
	IslandView? _view;
	Ui.LoadingCard? _loading;

	// ─── What the overlay reads ──────────────────────────────────────────────
	public Hit? Hover { get; private set; }
	public (List<Vector3> pts, Color color)? Draft;
	public Vector3? TierAt;
	public float[]? Footprints;
	public LightPreview? Light { get; private set; }
	/** Show the light as if a prism stood on every prism spot. */
	public bool PrismPreview;

	// ─── The level as it stands ──────────────────────────────────────────────
	public List<Problem> Problems { get; private set; } = [];
	/** The compiled level and its clear key, when the level compiles. */
	public (PathLevel level, string key)? Compiled { get; private set; }
	public FlowResult? FlowResult { get; private set; }
	/** Extra labels a tool shows (the height bubble…). */
	public readonly List<MapLabel> Bubbles = [];
	/** Snapshotting or leaving for a test: the editor's markings and pointer are off. */
	public bool Away;

	/** The UI listens (the sign, the panel, the checklist): why it should look again. */
	public event Action<string>? Refreshed;
	public event Action<string, string>? Toasted;
	public event Action<List<MenuItem>, Vector2>? MenuAsked;

	public JsObject Spec => Doc.Spec;
	public Sel? Sel => Doc.Sel;
	public Show Showing => Tool.Show;
	public double Now => Time.GetTicksMsec() / 1000.0;

	/** The gameplay key a kept clear holds for: the level's fingerprint, leaving out stars, par and the time limit. */
	public static string ClearKey(PathLevel level)
	{
		var j = level.ToJson();
		j.Set("stars", new JsArray().Add(0).Add(0));
		j.Set("parTime", 0);
		j.Set("timeLimit", 0);
		return Sim.Version.Fingerprint(j);
	}

	// ─── Which island ────────────────────────────────────────────────────────
	static IslandRecord FirstIsland()
	{
		var world = Main.Args.GetValueOrDefault("world");
		if (TestRun.Back is { } back && Drafts.Get(back.Id) is { } fromTest) return fromTest;
		if (Main.Args.TryGetValue("island", out var want) && Drafts.Get(want) is { } asked) return asked;
		if (world == null)
		{
			if (Drafts.Last is { } last && Drafts.Get(last) is { } lastRec) return lastRec;
			if (Drafts.List() is { Count: > 0 } all) return all[0];
		}
		return Drafts.Make(world is "meadow" or "crystal" or "cloud" or "mushroom" or "cove" ? world : "meadow");
	}

	public override void _Ready()
	{
		// (Quiet, as the web's workshop: no title music here.)
		Audio.Sound.Me?.SetWorld(Audio.Sound.Quiet);
		Driftlings.Ui.Settings.Changed += Graphics;
		// A touch screen: help says "tap" (a mouse moving says "click" again).
		if (DisplayServer.IsTouchscreenAvailable()) Driftlings.Ui.Words.Touch = true;
		Record = FirstIsland();
		Drafts.Last = Record.Id;
		Doc = new Doc(SP.Clone(Record.Tree));
		_loading = Driftlings.Ui.LoadingCard.Show(this, Record.Tree["name"]?.AsString ?? "");
		_loading.Stage(Driftlings.Ui.Words.T("load.growing"));
		Rig = new CameraRig { Name = "Rig" };
		AddChild(Rig);
		Rig.Yaw = 0.8f;
		Rig.PitchBias = 0.1f;
		Rig.Zoom = Rig.ZoomGoal = 0.2f;
		Rig.SetOverview(new Vector3(25, 14, 25));
		Cam = new Play.FreeCam(Rig, (x, z) => Island.GroundAt(x, z) is var h && h < 12 ? 14 : h, new Rect2(0, 0, 240, 240));
		Cam.Gesture += TwoFingers;
		_sky = new Node3D { Name = "Sky" };
		AddChild(_sky);
		_ground = new Node3D { Name = "Ground" };
		AddChild(_ground);
		EnsureShell();
		Props = new PropLayer(_ground, (x, z) => Island.GroundAt(x, z));
		Overlay = new Overlay(this, this);
		Pick = new Picker(this);
		Tools["paths"] = new PathsTool(this);
		Tools["shape"] = new ShapeTool(this);
		Tools["links"] = new LinksTool(this);
		Tools["ways"] = new WaysTool(this);
		Tools["land"] = new LandTool(this);
		Tools["light"] = new LightTool(this);
		Tools["dress"] = new DressTool(this);
		Tools["sky"] = new SkyTool(this);
		Tools["rules"] = new RulesTool(this);
		Tools["checklist"] = new ChecklistTool(this);
		Tool = Tools.TryGetValue(Main.Args.GetValueOrDefault("tool", "paths"), out var first) ? first : Tools["paths"];
		Ui = EditorUi.Build(this);
		Labels = new Labels(Ui.Layer, Rig.Camera);
		Doc.Changed += Changed;
		Doc.Selected += () =>
		{
			Overlay.Rebuild();
			Relabel();
			Refreshed?.Invoke("select");
		};
		Flow.Answered += r =>
		{
			FlowResult = r;
			Footprints = r.Ok ? r.Dots : null;
			Overlay.Rebuild();
			Refreshed?.Invoke("flow");
		};
		Island.Grew += Grew;
		Island.StateChanged += _ => Refreshed?.Invoke("grow-state");
		// (An island too broken to grow keeps the last one; the checklist says what's wrong.)
		Changed(ChangeWhy.Load);
		Island.Request(Spec, Now, 0);
		Tool.Enter();
		Overlay.Prime();
		if (Main.Args.ContainsKey("shot")) AddChild(new CreateCapture());
	}

	/** The sky, light and far isles for the level's world (made again when the world changes). */
	void EnsureShell()
	{
		var world = SP.Str(Spec, "world");
		if (Shell != null && Shell.Theme.Id == WorldTheme.Of(world).Id) return;
		foreach (var c in _sky.GetChildren()) c.QueueFree();
		var theme = WorldTheme.Of(world);
		var size = Island.Current?.World.Size ?? new Vector3(56, 40, 56);
		Shell = WorldShell.Build(_sky, theme, size, Tod(theme), SP.Obj(Spec, "weather"));
		Graphics(Driftlings.Ui.Settings.Current);
		KitLife.SetLook(theme);
		Backdrop.Build(_sky, theme.Id, new Vector3(size.X / 2, 12, size.Z / 2), size, Shell.Haze, Shell.Day);
	}

	/** The time of day: the level's own, else the world's (daytime worlds in the golden hour at the latest). */
	float Tod(WorldTheme theme)
	{
		var tod = (float)(SP.Obj(Spec, "decor")?["tod"]?.AsNumber ?? theme.Tod);
		if (!theme.Night && tod > 0.3f) tod = MathF.Min(tod, 0.5f);
		if (SP.Obj(Spec, "weather")?["tod"]?.AsNumber is { } wt) tod = (float)wt;
		return tod;
	}

	// ─── Tools ───────────────────────────────────────────────────────────────
	public void SetTool(string id)
	{
		if (Tool.Id == id || !Tools.TryGetValue(id, out var next)) return;
		Tool.Cancel();
		Tool.Leave();
		Tool = next;
		Hover = null;
		Draft = null;
		Tool.Enter();
		Overlay.Rebuild();
		Relabel();
		Refreshed?.Invoke("tool");
	}

	/** Light is a Crystal Caverns thing (or for a level that already has light). */
	public bool ToolAllowed(string id) => id != "light" || SP.Str(Spec, "world") == "crystal" || SP.Obj(Spec, "light") != null || SP.Obj(Spec, "beacons") != null;

	public void Refresh(string why) => Refreshed?.Invoke(why);
	public void Toast(string text, string tone = "ok") => Toasted?.Invoke(text, tone);

	// ─── Changes ─────────────────────────────────────────────────────────────
	/** Check and compile now (the instant layer), redraw, and start the slower layers. */
	void Changed(ChangeWhy why)
	{
		var s = Spec;
		Problems = Validator.Validate(s);
		Compiled = null;
		if (!Problems.Any(p => p.IsError))
		{
			try
			{
				var level = Compiler.Compile(new LevelSpec(s)).Level;
				Compiled = (level, ClearKey(level));
			}
			catch (Exception e)
			{
				var error = e.Message.Contains(": ") ? e.Message[(e.Message.IndexOf(": ", StringComparison.Ordinal) + 2)..] : e.Message;
				var prms = new JsObject().Set("error", error);
				Problems.Insert(0, new Problem("compile", "error", "compile", prms, Validator.ProblemWords(Validator.PROBLEM_TEXT, "compile", prms), null));
			}
		}
		Light = LightPreviewOf();
		Props.Sync(s);
		if (Island.Current != null) EnsureShell();
		Shell.SetWeather(SP.Obj(s, "weather"), Tod(Shell.Theme));
		Overlay.Rebuild();
		Relabel();
		// The flow test follows every change (a drag too); the island waits until it's let go.
		Flow.Request(s, Record.Clear?.Replay, Now);
		if (why != ChangeWhy.Live)
		{
			Island.Request(s, Now, why == ChangeWhy.Load ? 0 : 0.4f);
			SaveSoon();
		}
		Refreshed?.Invoke(why switch { ChangeWhy.Live => "live", ChangeWhy.Commit => "commit", ChangeWhy.History => "history", _ => "load" });
	}

	/** The kept clear still holds for the level as it is. */
	public bool ClearValid() => Record.Clear != null && Compiled is { } c && Record.Clear.Key == c.key;

	/** Redo the light preview (prisms shown or not). */
	public void RefreshLight()
	{
		Light = LightPreviewOf();
		Overlay.Rebuild();
	}

	/** The light, baked straight from the spec (even while the level doesn't compile). */
	LightPreview? LightPreviewOf()
	{
		var s = Spec;
		var beacons = SP.Obj(s, "beacons") ?? new JsObject();
		var named = new HashSet<string>(SP.Sources(s));
		foreach (var (a, b) in SP.Lanes(s))
		{
			named.Add(a);
			named.Add(b);
		}
		foreach (var v in SP.Edges(s)) if (v is JsObject e && e["power"]?.AsString is { } pw) named.Add(pw);
		var nodeNames = SP.Nodes(s).Keys;
		var names = new List<string>(beacons.Keys);
		names.AddRange(nodeNames.Where(n => named.Contains(n) && !beacons.Has(n)));
		if (names.Count == 0 || SP.Obj(s, "light") == null) return null;
		var pts = names.Select(n => LightPos(s, n) is { } p ? new QVec(JsMath.RoundToInt(p.X * 1024), JsMath.RoundToInt(p.Y * 1024), JsMath.RoundToInt(p.Z * 1024)) : new QVec(0, 0, 0)).ToArray();
		var lanes = SP.Lanes(s).Where(l => names.Contains(l.A) && names.Contains(l.B) && l.A != l.B).Select(l => (names.IndexOf(l.A), names.IndexOf(l.B))).ToArray();
		var sources = SP.Sources(s).Select(n => names.IndexOf(n)).Where(k => k >= 0).ToArray();
		var graph = Sim.Light.BakeLight(pts, names.Select(n => beacons.Has(n) ? -1 : nodeNames.IndexOf(n)).ToArray(), lanes, sources);
		var prisms = new HashSet<string>(PrismPreview ? nodeNames.Where(n => SP.Node(s, n) is { } o && SP.Flag(o, "facet")) : []);
		return new LightPreview(graph, names, prisms);
	}

	double _saveAt = -1;

	/** Keep the draft (a moment after the last change). */
	public void SaveSoon() => _saveAt = Now + 0.6;

	public void Save()
	{
		_saveAt = -1;
		Record.Tree = SP.Clone(Spec);
		Record.Updated = Drafts.Now;
		Drafts.Put(Record);
	}

	// ─── Labels ──────────────────────────────────────────────────────────────
	/** A height as the editor writes it: whole steps plain, half steps to one place. */
	public static string FmtH(double h) => Math.Abs(h % 1) < 1e-9 ? Driftlings.Ui.Words.Num(h) : Driftlings.Ui.Words.Num(h, 1);

	/** The words on the map, for the level as it is and the current tool. */
	public void Relabel()
	{
		if (Labels == null) return;
		var s = Spec;
		var show = Showing;
		var o = new List<MapLabel>();
		var close = Rig.Zoom > 0.22f;
		foreach (var (name, v) in SP.Nodes(s).Entries)
		{
			if (v is not JsObject n || NodePos(s, name) is not { } at) continue;
			var isSel = Sel?.Kind == SelKind.Node && Sel.Name == name;
			var isHot = Hover is { Kind: HitKind.Node or HitKind.Knob } && Hover.Name == name;
			if (SP.Flag(n, "entrance")) o.Add(new($"n:{name}:role", at, Driftlings.Ui.Words.T("inspect.wayIn"), LabelLook.WayIn, show.Knobs ? 84 : 30));
			else if (SP.Flag(n, "exit")) o.Add(new($"n:{name}:role", at, Driftlings.Ui.Words.T("create.home"), LabelLook.Home, show.Knobs ? 74 : 30));
			else if ((show.Pucks || show.Knobs) && (close || isSel || isHot || Degree(s, name) >= 3)) o.Add(new($"n:{name}", at, name, isSel ? LabelLook.Picked : LabelLook.Name, show.Knobs ? 74 : 26));
			if (show.Knobs && (isSel || isHot) && !SP.Flag(n, "void")) o.Add(new($"n:{name}:h", at, Driftlings.Ui.Words.T("shape.h", ("h", FmtH(SP.H(n)))), LabelLook.Bubble, -16));
		}
		// Links: their picture where they are (so a level reads at a glance).
		if (show.Paths > 0.5f)
		{
			var edges = SP.Edges(s);
			for (var k = 0; k < edges.Count; k++)
			{
				if (edges[k] is not JsObject e) continue;
				var kind = SP.Kind(e);
				var pts = EdgePoints(s, e);
				if (pts.Length < 2) continue;
				if (kind != "walk") o.Add(new($"e:{k}", PointAlong(pts, 0.5f), "", LabelLook.Kind, 22, Kind: kind));
				// Too steep to walk: say so where it is, and offer the fix.
				if (OnGround(kind) && (show.Pucks || show.Knobs || show.Beads))
				{
					var sl = Slopes(pts);
					float worst = 0;
					var at = 0;
					for (var i = 0; i < sl.Length; i++) if (sl[i] > worst) (worst, at) = (sl[i], i);
					if (worst <= TooSteep) continue;
					var up = (SP.Node(s, SP.From(e)) is { } A ? SP.H(A) : 0) < (SP.Node(s, SP.To(e)) is { } B ? SP.H(B) : 0);
					var kk = k;
					o.Add(new($"steep:{k}", pts[at], Driftlings.Ui.Words.T(up ? "create.steepClimb" : "create.steepDrop"), LabelLook.Steep, 40, () =>
					{
						Doc.Edit(sp => Ops.SetKind(sp, kk, up ? "climb" : "drop"));
						Doc.Select(Create.Sel.OfEdge(kk));
						Toast(Driftlings.Ui.Words.T(up ? "create.nowClimb" : "create.nowDrop"), "ok");
					}));
				}
			}
		}
		if (show.Light && SP.Obj(s, "beacons") is { } beacons)
			foreach (var (name, _) in beacons.Entries)
				if (LightPos(s, name) is { } p) o.Add(new($"b:{name}", p, name, LabelLook.Light, 30));
		o.AddRange(Bubbles);
		Labels.Set(o);
	}

	// ─── Picking helpers for the tools ───────────────────────────────────────
	public Hit? HandleAt(Ptr p, params HitKind[] kinds) => Pick.Handle(p.At, kinds, p.Touch);
	public (int index, Vector3 at)? EdgeAt(Ptr p, Func<int, bool>? filter = null) => Pick.Edge(p.At, p.Touch, filter);
	public int? PropAt(Ptr p) => Pick.Prop(p.At);

	/** The ground under the pointer: the island, or the level plane at height y0 over the sky. */
	public (Vector3 p, bool onIsland)? GroundUnder(Ptr p, float y0 = SP.BaseY)
	{
		var g = Pick.Ground(p.At, y0);
		if (g is { onIsland: true } gg && !Island.OnIsland(gg.p.X, gg.p.Z)) return (gg.p, false);
		return g;
	}

	public float GroundAt(float x, float z) => Island.GroundAt(x, z);

	/** How much bigger handles must be to keep their size on screen. */
	public float ViewScale() => Math.Clamp(Rig.Camera.GlobalPosition.DistanceTo(Rig.Target) / 24, 1, 3.2f);

	/** The way unguided Driftlings go at a junction, for each way they arrive (as the game decides). */
	public Dictionary<int, (int to, bool own)> WaysAt(string node)
	{
		var s = Spec;
		var o = new Dictionary<int, (int, bool)>();
		var at = Ops.EdgesAt(s, node);
		if (NodePos(s, node) is not { } p) return o;
		(float x, float z) DirOf(int k, bool leaving)
		{
			var e = SP.Edge(s, k)!;
			var pts = EdgePoints(s, e);
			var near = SP.From(e) == node ? pts[Math.Min(pts.Length - 1, 4)] : pts[Math.Max(0, pts.Length - 5)];
			float dx = near.X - p.X, dz = near.Z - p.Z, l = MathF.Sqrt(dx * dx + dz * dz);
			if (l == 0) l = 1;
			return leaving ? (dx / l, dz / l) : (-dx / l, -dz / l);
		}
		List<string> Refs(int k)
		{
			var e = SP.Edge(s, k)!;
			var other = SP.From(e) == node ? SP.To(e) : SP.From(e);
			var list = new List<string>();
			if (e["name"]?.AsString is { Length: > 0 } nm) list.Add(nm);
			list.Add(other);
			list.Add($"{SP.From(e)}-{SP.To(e)}");
			return list;
		}
		var defaults = SP.List(s, "defaults");
		foreach (var inc in at)
		{
			var e = SP.Edge(s, inc)!;
			// One-way links that only leave this point aren't a way in.
			if (Ops.IsOneWay(SP.Kind(e)) && SP.From(e) == node) continue;
			string? want = null;
			if (defaults != null)
				foreach (var dv in defaults.Items)
					if (dv is JsObject d && SP.Str(d, "node") == node && Refs(inc).Contains(SP.Str(d, "from")))
					{
						want = SP.Str(d, "to");
						break;
					}
			var to = want != null ? at.FindIndex(k => k != inc && Refs(k).Contains(want)) : -1;
			if (to >= 0)
			{
				o[inc] = (at[to], true);
				continue;
			}
			if (EdgePoints(s, e).Length < 2) continue;
			var (ax, az) = DirOf(inc, false);
			var best = -1;
			var bestDot = float.NegativeInfinity;
			foreach (var k in at)
			{
				if (k == inc) continue;
				var ek = SP.Edge(s, k)!;
				if (Ops.IsOneWay(SP.Kind(ek)) && SP.To(ek) == node) continue;
				if (EdgePoints(s, ek).Length < 2) continue;
				var (ox, oz) = DirOf(k, true);
				var dot = ax * ox + az * oz;
				if (dot > bestDot)
				{
					bestDot = dot;
					best = k;
				}
			}
			if (best >= 0) o[inc] = (best, false);
		}
		return o;
	}

	// ─── The camera ──────────────────────────────────────────────────────────
	/**
	 * Look at the whole island, in the part of the screen the rail and the panel leave free (the
	 * island's middle in the middle of that, all of it in view).
	 */
	public void FrameIsland(bool instant = false, bool wholeScreen = false)
	{
		var b = Bounds(Spec, 5);
		if (Island.Current?.World.Scenery.Island is { } isl)
		{
			b.x0 = MathF.Min(b.x0, (float)(isl.Cx - isl.Rx));
			b.x1 = MathF.Max(b.x1, (float)(isl.Cx + isl.Rx));
			b.z0 = MathF.Min(b.z0, (float)(isl.Cz - isl.Rz));
			b.z1 = MathF.Max(b.z1, (float)(isl.Cz + isl.Rz));
		}
		var view = GetViewport().GetVisibleRect().Size;
		var free = wholeScreen ? new Rect2(Vector2.Zero, view) : Ui.FreeArea();
		var span = MathF.Max(b.x1 - b.x0, b.z1 - b.z0);
		// Solve for the zoom whose distance shows the span across the free width (distance and fov follow the rig).
		var z = 0f;
		for (var k = 0; k <= 40; k++)
		{
			var zz = k / 40f;
			float dist = Mathf.Lerp(78f, 4.2f, MathF.Pow(zz, 0.7f)), fov = Mathf.Lerp(30f, 42f, zz);
			var visH = 2 * dist * MathF.Tan(Mathf.DegToRad(fov) / 2);
			var visW = visH * (view.X / view.Y) * (free.Size.X / view.X);
			if (MathF.Min(visW, visH * free.Size.Y / view.Y * 1.5f) >= span * 1.12f) z = zz;
		}
		float d = Mathf.Lerp(78f, 4.2f, MathF.Pow(z, 0.7f)), f = Mathf.Lerp(30f, 42f, z);
		var perPx = 2 * d * MathF.Tan(Mathf.DegToRad(f) / 2) / view.Y;
		// Shift so the island sits in the middle of the free area, not the screen.
		var c = free.GetCenter();
		float offX = (view.X / 2 - c.X) * perPx, offY = (view.Y / 2 - c.Y) * perPx;
		var yaw = Rig.Yaw;
		var cx = (b.x0 + b.x1) / 2 + MathF.Cos(yaw) * offX + MathF.Sin(yaw) * offY * 1.4f;
		var cz = (b.z0 + b.z1) / 2 - MathF.Sin(yaw) * offX + MathF.Cos(yaw) * offY * 1.4f;
		Rig.Goal = new Vector3(cx, b.y, cz);
		Rig.ZoomGoal = z;
		if (instant)
		{
			Rig.Target = Rig.Goal;
			Rig.Zoom = z;
		}
	}

	/** Bring a spot to the middle of the view (a little closer if far out). */
	public void FlyTo(Vector3 at, float? zoom = null)
	{
		Cam.CentreOn(at);
		var g = Rig.Goal;
		g.Y = at.Y;
		Rig.Goal = g;
		if (zoom is { } zz) Rig.ZoomGoal = zz;
		else if (Rig.ZoomGoal < 0.25f) Rig.ZoomGoal = 0.32f;
	}

	/** Where a selection is. */
	public Vector3? WhereIs(Sel? sel)
	{
		var s = Spec;
		if (sel == null) return null;
		switch (sel.Kind)
		{
			case SelKind.Node: return NodePos(s, sel.Name);
			case SelKind.Edge: return SP.Edge(s, sel.Index) is { } e ? PointAlong(EdgePoints(s, e), 0.5f) : null;
			case SelKind.Via:
				if (SP.Edge(s, sel.Index) is not { } ve || SP.Via(ve)?[sel.K] is not JsArray v) return null;
				var (vx, vz) = SP.XZ(v);
				return new Vector3((float)vx, GroundAt((float)vx, (float)vz), (float)vz);
			case SelKind.Prop:
			case SelKind.Brook:
				var item = SP.List(s, sel.Kind == SelKind.Prop ? "props" : "brooks")?[sel.Index];
				var xz = item is JsObject po ? SP.At(po) : item is JsArray ba ? SP.XZ(ba[0]) : (0, 0);
				return new Vector3((float)xz.X, GroundAt((float)xz.X, (float)xz.Z), (float)xz.Z);
			case SelKind.Land:
				if (SP.List(s, "lands")?[sel.Index] is not JsObject l) return null;
				var (lx, lz) = SP.At(l);
				return new Vector3((float)lx, SP.BaseY + (float)SP.Num(l, "h"), (float)lz);
			case SelKind.Beacon: return LightPos(s, sel.Name);
			default: return null;
		}
	}

	void Orbit(float dx, float dy)
	{
		var prefs = Driftlings.Ui.Settings.Current.Controls.Camera;
		Rig.Yaw -= dx * 0.006f * prefs.Rotate;
		Rig.PitchBias = Math.Clamp(Rig.PitchBias + dy * 0.004f * prefs.Rotate * (prefs.InvertY ? -1 : 1), -0.3f, 0.75f);
	}

	// ─── The pointer ─────────────────────────────────────────────────────────
	enum GestureKind { Pending, Orbit, Pan, Tool }

	sealed class Gesture
	{
		public GestureKind Kind;
		public Vector2 At;
		public float Moved;
		public MouseButton Button;
		public bool Touch, Shift;
		public double T;
	}

	Gesture? _gesture;
	Ptr _lastPtr;

	/** Two fingers landed: whatever one finger was doing stops (a pinch never edits). */
	void TwoFingers()
	{
		if (_gesture?.Kind == GestureKind.Tool)
		{
			Tool.Release(_lastPtr);
			Doc.End();
		}
		_gesture = null;
	}

	public override void _UnhandledInput(InputEvent e)
	{
		if (Away || Ui.Blocked) return;
		if (Cam.Touch(e)) return;
		switch (e)
		{
			case InputEventMouseButton mb:
				var touch = mb.Device == InputEvent.DeviceIdEmulation;
				if (touch) Driftlings.Ui.Words.Touch = true;
				switch (mb.ButtonIndex)
				{
					case MouseButton.WheelUp or MouseButton.WheelDown when mb.Pressed:
						Cam.Wheel(0, (mb.ButtonIndex == MouseButton.WheelUp ? -100 : 100) * (mb.Factor > 0 ? mb.Factor : 1), null);
						Ui.CloseMenu();
						return;
					case MouseButton.WheelLeft or MouseButton.WheelRight when mb.Pressed:
						Cam.Wheel((mb.ButtonIndex == MouseButton.WheelLeft ? -100 : 100) * (mb.Factor > 0 ? mb.Factor : 1), 0, null);
						return;
					case MouseButton.WheelUp or MouseButton.WheelDown or MouseButton.WheelLeft or MouseButton.WheelRight:
						return;
				}
				var p = new Ptr(mb.Position, touch, mb.ShiftPressed || mb.CtrlPressed || mb.MetaPressed, mb.ButtonIndex);
				if (mb.Pressed) Down(p);
				else Up(p);
				break;
			case InputEventMouseMotion mm:
				if (mm.Device != InputEvent.DeviceIdEmulation && Driftlings.Ui.Words.Touch && !DisplayServer.IsTouchscreenAvailable()) Driftlings.Ui.Words.Touch = false;
				Move(new Ptr(mm.Position, mm.Device == InputEvent.DeviceIdEmulation, mm.ShiftPressed));
				break;
			case InputEventMagnifyGesture mg:
				Cam.Magnify(mg.Factor, null);
				break;
			case InputEventPanGesture pg:
				Cam.Wheel(pg.Delta.X * 20, pg.Delta.Y * 20, null);
				break;
			case InputEventKey { Pressed: true, Echo: false } k:
				Key(k);
				break;
		}
	}

	void Down(Ptr p)
	{
		Ui.CloseMenu();
		_lastPtr = p;
		var g = new Gesture { At = p.At, Button = p.Button, Touch = p.Touch, Shift = p.Shift, T = Now };
		if (p.Button == MouseButton.Right)
		{
			g.Kind = GestureKind.Orbit;
			_gesture = g;
			return;
		}
		if (p.Button == MouseButton.Middle || (p.Button == MouseButton.Left && Godot.Input.IsKeyPressed(Godot.Key.Space)))
		{
			g.Kind = GestureKind.Pan;
			_gesture = g;
			return;
		}
		if (p.Button != MouseButton.Left) return;
		if (Tool.Grab(p))
		{
			g.Kind = GestureKind.Tool;
			_gesture = g;
			Overlay.Rebuild();
			Relabel();
			return;
		}
		g.Kind = GestureKind.Pending;
		_gesture = g;
	}

	void Move(Ptr p)
	{
		var g = _gesture;
		_lastPtr = p;
		if (g != null)
		{
			var d = p.At - g.At;
			g.Moved += MathF.Abs(d.X) + MathF.Abs(d.Y);
			g.At = p.At;
			if (Cam.TwoFingers) return;
			var slop = g.Touch ? 12 : 5;
			if (g.Kind == GestureKind.Pending && g.Moved > slop) g.Kind = GestureKind.Orbit;
			if (g.Kind == GestureKind.Orbit && g.Moved > slop) Orbit(d.X, d.Y);
			else if (g.Kind == GestureKind.Pan) Cam.PanScreen(d.X, d.Y);
			else if (g.Kind == GestureKind.Tool) Tool.Drag(p with { Touch = g.Touch, Shift = g.Shift });
			return;
		}
		if (!p.Touch) SetHover(Tool.Hover(p));
	}

	void Up(Ptr p, bool cancelled = false)
	{
		var g = _gesture;
		if (g == null || p.Button != g.Button) return;
		_gesture = null;
		p = p with { Touch = g.Touch, Shift = g.Shift };
		var slop = g.Touch ? 12 : 5;
		if (g.Kind == GestureKind.Tool)
		{
			Tool.Release(p);
			Doc.End();
			// A handle pressed and let go without moving: that's a tap on it.
			if (!cancelled && g.Moved <= slop) Tool.Tap(p);
			Overlay.Rebuild();
			Relabel();
			return;
		}
		if (cancelled) return;
		if (g.Kind == GestureKind.Pending && g.Moved <= slop) Tool.Tap(p);
		else if (g.Kind == GestureKind.Orbit && g.Button == MouseButton.Right && g.Moved <= slop) Context(p);
	}

	/** A pointer as captures drive it (0 down, 1 move, 2 up), through the same paths as a finger or a mouse. */
	public void Simulate(Ptr p, int phase)
	{
		if (phase == 0) Down(p);
		else if (phase == 1) Move(p);
		else Up(p);
	}

	/** The menu for what's under the pointer (a long press, a right-click). */
	public void Context(Ptr p)
	{
		var items = Tool.Menu(p);
		if (items is { Count: > 0 }) MenuAsked?.Invoke(items, p.At);
	}

	public void SetHover(Hit? h)
	{
		if (h == Hover) return;
		Hover = h;
		Overlay.Rebuild();
		Relabel();
		Godot.Input.SetDefaultCursorShape(h != null ? Godot.Input.CursorShape.PointingHand : Godot.Input.CursorShape.Arrow);
	}

	static readonly string[] Order = ["paths", "shape", "links", "ways", "land", "light", "dress", "sky", "rules", "checklist"];

	void Key(InputEventKey e)
	{
		var mod = e.CtrlPressed || e.MetaPressed;
		if (mod && e.Keycode == Godot.Key.Z)
		{
			if (e.ShiftPressed) Doc.Redo();
			else Doc.Undo();
			return;
		}
		if (mod && e.Keycode == Godot.Key.Y)
		{
			Doc.Redo();
			return;
		}
		if (mod) return;
		switch (e.Keycode)
		{
			case Godot.Key.Escape:
				if (Ui.CloseMenu()) return;
				if (!Tool.Cancel()) Doc.Select(null);
				Doc.Multi.Clear();
				Overlay.Rebuild();
				return;
			case Godot.Key.Enter or Godot.Key.KpEnter:
				Tool.Finish();
				return;
			case Godot.Key.Delete or Godot.Key.Backspace:
				Tool.Remove();
				return;
			case Godot.Key.F:
				FrameIsland();
				return;
			case Godot.Key.F11:
				Main.ToggleFullscreen();
				return;
		}
		var n = "1234567890".IndexOf((char)e.Unicode);
		if (n >= 0 && ToolAllowed(Order[n])) SetTool(Order[n]);
	}

	// ─── The island ──────────────────────────────────────────────────────────
	bool _first = true;
	Driftlings.Tools.HitchLog? _hitches;

	/** The island grew: dress it, stand the props and the portal and home on it, redraw. */
	void Grew(Grown g)
	{
		EnsureShell();
		_view?.QueueFree();
		_view = IslandView.Build(_ground, g, Shell);
		Props.Sync(Spec);
		Overlay.Rebuild();
		Relabel();
		Refreshed?.Invoke("grow");
		if (!_first) return;
		_first = false;
		FrameIsland(true);
		_loading?.Close();
		_loading = null;
		Refreshed?.Invoke("tool");
		// Hitches (and with `--alloc-check`, garbage) logged, as in play.
		_hitches ??= Driftlings.Tools.HitchLog.Attach(this, "create");
		// Pictures of the catalogue's parts for Dress, now the island is up.
		Thumbs.Start(this, DressTool.CatalogOf(SP.Str(Spec, "world")));
		if (TestRun.Back is { } back)
		{
			TestRun.Back = null;
			Ui.BackFromTest(back.Best);
		}
	}

	// ─── A frame ─────────────────────────────────────────────────────────────
	float _life;
	static readonly StringName LifeClock = "life_clock", CavernClock = "cavern_clock";

	public override void _Process(double delta)
	{
		using var probe = new Driftlings.Tools.AllocProbe("Create");
		var now = Now;
		var dt = MathF.Min((float)delta, 0.1f);
		Island.Tick(now);
		Flow.Tick(now);
		if (!Driftlings.Ui.Settings.Current.Access.ReduceMotion) _life += dt;
		RenderingServer.GlobalShaderParameterSet(LifeClock, _life);
		RenderingServer.GlobalShaderParameterSet(CavernClock, _life);
		// A finger held still opens the menu for what's under it (even a handle it took hold of).
		if (_gesture is { Touch: true } g && g.Kind is GestureKind.Pending or GestureKind.Tool && g.Moved <= 10 && now - g.T > 0.52)
		{
			if (g.Kind == GestureKind.Tool)
			{
				Tool.Release(_lastPtr);
				Doc.Cancel();
			}
			_gesture = null;
			Context(new Ptr(g.At, true));
		}
		// (Typing in a field: the keys are the field's, not the camera's.)
		if (GetViewport().GuiGetFocusOwner() is not (LineEdit or TextEdit)) Cam.Update(dt, null);
		// Handles keep their size on screen: redraw when the camera has moved in or out enough.
		if (MathF.Abs(ViewScale() - Overlay.S) / Overlay.S > 0.08f)
		{
			Overlay.Rebuild();
			Relabel();
		}
		Labels.Place();
		if (_saveAt > 0 && now >= _saveAt) Save();
		// New part pictures: Dress's shelf shows them (twice a second at most).
		if (_thumbs && Tool.Id == "dress" && now - _thumbsAt > 0.5)
		{
			_thumbs = false;
			_thumbsAt = now;
			Refreshed?.Invoke("tool");
		}
	}

	bool _thumbs;
	double _thumbsAt;

	void ThumbArrived() => _thumbs = true;

	public override void _EnterTree() => Thumbs.Arrived += ThumbArrived;

	public override void _ExitTree()
	{
		Thumbs.Arrived -= ThumbArrived;
		Driftlings.Ui.Settings.Changed -= Graphics;
	}

	/** The player's graphics settings, on the editor's world (its look, shadows, haze; how it's drawn). */
	void Graphics(Driftlings.Ui.Settings s)
	{
		Gfx.Quality.ApplyView(GetViewport(), s.Graphics);
		if (Shell != null) Gfx.Quality.ApplyShell(Shell, s.Graphics);
		RenderingServer.GlobalShaderParameterSet(Gfx.Quality.Wind, s.Graphics.Wind);
	}

	public override void _Notification(int what)
	{
		// Leaving (the window closing, another scene): the draft is kept.
		if (what == NotificationWMCloseRequest && _saveAt > 0) Save();
	}

	/** Back to the main menu (the draft kept). */
	public void Leave()
	{
		Save();
		GetTree().ChangeSceneToFile("res://scenes/menu.tscn");
	}

	/** Open another island (My islands). */
	public void Open(IslandRecord rec)
	{
		Save();
		Drafts.Last = rec.Id;
		Record = rec;
		FlowResult = null;
		Footprints = null;
		_first = true;
		Doc.Load(SP.Clone(rec.Tree));
		Island.Request(Spec, Now, 0);
		Refreshed?.Invoke("tool");
	}

	/** Wait for the island to be current (before a test or a picture). */
	public Task Settle() => Island.Flush(Now);
}
