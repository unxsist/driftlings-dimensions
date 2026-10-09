using System;
using Driftlings.Levels;
using Driftlings.Play;
using Driftlings.Sim;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Teaching;

/**
 * The first lesson's coach (apps/game/src/v2/teach/coach.ts): felt speech bubbles that teach the
 * game one step at a time, by doing, over a play session on the prologue's islet. It holds the
 * game still where the player has something to do (no ticks run: the sim is never touched), holds
 * the fork's arrows open and lights the one to pick, turns away clicks that would spoil the lesson
 * (with a word why), and takes over the finish: a celebration, then on to the first level.
 *
 * The steps, in order: look round, zoom, the portal, home, let them out, watch them walk, plant a
 * signpost at the fork (the game held still), see the first stand guide, let the guide go once
 * the other is past (held again), and home. On a touch screen it speaks of fingers and taps.
 */
public partial class Coach : CanvasLayer, ISessionCoach
{
	public enum Step { Look, Zoom, Portal, Home, LetOut, Walk, Plant, Planted, Guide, Homeward, End }

	/** How close (world units along the path) the lead Driftling comes to the fork before the lesson holds. */
	const float HoldAt = 3.2f;
	const float Q = 1024;

	Main _main = null!;
	PlaySession _s = null!;
	int _fork, _homeEdge, _startEdge;
	/** The step on show (`--coach <step>` starts at one, for captures). */
	public Step Now { get; private set; } = Step.Look;
	public bool Holding { get; private set; }
	public (int node, int edge)? HotArrow { get; private set; }
	/** Where the bubble points (screen points), for scripts. */
	public Vector2? Spot { get; private set; }

	CoachBubble _bubble = null!;
	CoachRing _ring = null!;
	string _shown = "";
	/** A short word over the step's own (a click turned away), until this time. */
	string? _aside;
	float _asideUntil;
	float _since, _now;
	(float yaw, float pitch, float x, float z, float zoom) _cam0;
	PathSim _sim = null!;
	/** The lesson's opening view (where the camera goes back to before they're let out). */
	(Vector3 focus, float zoom) _opening;
	Card? _card;
	bool _gone;
	/** `--coach-to`: the step the lesson plays itself up to. */
	Step? _autoTo;
	/** A step change waiting on a timer (the zoom's), and its generation (a later step cancels it). */
	int _later;
	bool _waits;

	/** The coach over the prologue's session (Main's, once the islet is ready). */
	public static Coach Attach(Main main)
	{
		var c = new Coach { Name = "Coach", Layer = 6, _main = main, _s = main.Session };
		main.AddChild(c);
		c.Begin();
		return c;
	}

	void Begin()
	{
		var L = _s.Sim.Level;
		var names = _main.World.Gen.Compiled.NodeNames;
		_fork = Math.Max(0, names.IndexOf("fork"));
		var home = Array.FindIndex(L.Nodes, n => n.Exit);
		_homeEdge = Array.FindIndex(L.Edges, e => (e.A == _fork && e.B == home) || (e.B == _fork && e.A == home));
		_startEdge = L.EntranceEdge;
		_sim = _s.Sim;
		var rig = _main.Rig;
		_opening = (rig.Goal, rig.ZoomGoal);
		_s.Coach = this;
		// The lesson walks a little slower than a level.
		_s.Pace = 0.75f;
		_s.Hud.Quiet = true;
		_bubble = new CoachBubble();
		_bubble.Skip += SkipLesson;
		_bubble.Next += NextStep;
		AddChild(_bubble);
		_ring = new CoachRing { Visible = false };
		AddChild(_ring);
		Words.Touch |= _s.Aim.TouchMode;
		var start = Main.Args.TryGetValue("coach", out var at) && Enum.TryParse<Step>(at, true, out var st) ? st : Step.Look;
		if (Main.Args.TryGetValue("coach-to", out var to) && Enum.TryParse<Step>(to, true, out var target)) _autoTo = target;
		Go(start);
	}

	// ─── What the session asks ───

	public bool MayLetOut()
	{
		// Play pressed while the lesson is still showing round: on to letting them out.
		if (Now is Step.Look or Step.Zoom or Step.Portal or Step.Home) Go(Step.LetOut);
		return Now == Step.LetOut;
	}

	public void LetOut() => Go(Step.Walk);

	public bool Allow(Target t)
	{
		var sim = _s.Sim;
		var atFork = t.Kind is TargetKind.Arrow or TargetKind.Post && t.Node == _fork;
		var isGuide = t.Kind == TargetKind.Driftling && sim.Lem.State[t.Driftling] == (byte)LState.Guide;
		// Only the home way at the fork, ever: the other leads to the cliff.
		if (t.Kind == TargetKind.Arrow && atFork && t.Edge != _homeEdge) return Say("coach.wrongWay");
		if (Now == Step.Guide) return isGuide || t.Kind == TargetKind.Post;
		// The guide stays until the others are past.
		if (isGuide || (t.Kind == TargetKind.Post && sim.GuideAt(_fork) >= 0)) return Say("coach.notYet");
		// A signpost pulled up (or a guide given to a walker) would only muddle the lesson.
		if (t.Kind is TargetKind.Post or TargetKind.Driftling) return false;
		return true;
	}

	public bool Finish(bool passed)
	{
		Holding = false;
		Now = Step.End;
		_bubble.Visible = false;
		_ring.Visible = false;
		if (passed) Celebrate();
		else TryAgain();
		return true;
	}

	// ─── Each frame ───

	public void Frame(float now, float dt)
	{
		using var probe = new Tools.AllocProbe("Coach");
		_now = now;
		var s = _s;
		// Started again (the pause menu's "Start again", or the lesson's own "Try again"): from letting them out.
		if (s.Sim != _sim)
		{
			_sim = s.Sim;
			if (_card != null && IsInstanceValid(_card)) _card.Close();
			_card = null;
			if (s.Waiting && Now is not (Step.Look or Step.Zoom or Step.Portal or Step.Home)) Go(Step.LetOut);
		}
		// The let-out button waits for its step.
		s.Hud.HoldLetOut = Now != Step.LetOut;
		// A finger on the glass: the words speak of fingers and taps from now on.
		if (s.Aim.TouchMode && !Words.Touch)
		{
			Words.Touch = true;
			_shown = "";
		}
		if (Now == Step.End) return;
		Autopilot();
		var rig = _main.Rig;
		switch (Now)
		{
			case Step.Look:
			{
				var c = _cam0;
				var moved = MathF.Abs(rig.Yaw - c.yaw) + MathF.Abs(rig.PitchBias - c.pitch) + new Vector2(rig.Target.X - c.x, rig.Target.Z - c.z).Length() / 6;
				if (moved > 0.45f && now - _since > 0.7f) Go(Step.Zoom);
				break;
			}
			case Step.Zoom:
				if (MathF.Abs(rig.ZoomGoal - _cam0.zoom) > 0.07f && now - _since > 0.5f && !_waits) Later(Step.Zoom, Step.Portal, 0.7f);
				break;
			case Step.Walk or Step.Plant or Step.Planted:
				Midway();
				break;
			case Step.Guide:
				if (s.Sim.GuideAt(_fork) < 0) Go(Step.Homeward);
				break;
		}
		Place(dt);
	}

	/**
	 * `--coach-to <step>` (captures, checks): the lesson plays itself up to that step, as a player
	 * would: on past the showing round, let out, the glowing arrow clicked, the signpost clicked.
	 */
	void Autopilot()
	{
		if (_autoTo is not { } target || Now >= target) return;
		if (_now - _since < 0.6f) return;
		var cam = _main.Rig.Camera;
		switch (Now)
		{
			case Step.Look: Go(Step.Zoom); break;
			case Step.Zoom: Go(Step.Portal); break;
			case Step.Portal or Step.Home: NextStep(); break;
			case Step.LetOut: _s.LetOut(); break;
			case Step.Plant when _s.JunctionView.ArrowAt(_fork, _homeEdge) is { } a:
				_s.Click(cam.UnprojectPosition(a));
				break;
			case Step.Guide:
			{
				var n = _s.Sim.Level.Nodes[_fork].Pos;
				_s.Click(cam.UnprojectPosition(new Vector3(n.X / Q, n.Y / Q + 1, n.Z / Q)));
				break;
			}
		}
	}

	/** Between letting them out and the guide's release: what the sim says decides the step. */
	void Midway()
	{
		var sim = _s.Sim;
		var L = sim.Lem;
		var g = sim.GuideAt(_fork);
		var pointed = (g >= 0 && L.GEdge[g] == _homeEdge) || sim.Posts[_fork] == _homeEdge;
		if (!pointed)
		{
			if (LeadNearFork())
			{
				if (Now != Step.Plant) Go(Step.Plant);
			}
			else if (Now != Step.Walk) Go(Step.Walk);
			return;
		}
		if (Now is Step.Plant or Step.Walk) Go(Step.Planted);
		// Everyone but the guide past the fork, on the way home: time to let the guide go.
		var last = _s.Sim.Level.Driftlings - 1;
		if (g >= 0 && sim.Stats.Spawned > last && OthersPast(g)) Go(Step.Guide);
	}

	/** A Driftling still to come walking up to the fork, nearly there. */
	bool LeadNearFork()
	{
		var sim = _s.Sim;
		var L = sim.Lem;
		var E = sim.Level.Edges[_startEdge];
		for (var i = 0; i < sim.Stats.Spawned; i++)
		{
			var st = (LState)L.State[i];
			if (st is not (LState.Walk or LState.Arrive) || L.Edge[i] != _startEdge) continue;
			var toFork = (L.Dir[i] > 0 ? E.B : E.A) == _fork;
			var ahead = L.Dir[i] > 0 ? E.Length - L.S[i] : L.S[i];
			if (toFork && ahead < HoldAt * Q) return true;
		}
		return false;
	}

	/** Every Driftling but the guide is past the fork (on the way home, or home). */
	bool OthersPast(int guide)
	{
		var sim = _s.Sim;
		var L = sim.Lem;
		for (var i = 0; i < sim.Stats.Spawned; i++)
		{
			var st = (LState)L.State[i];
			if (i == guide || st is LState.Saved or LState.Exiting) continue;
			if (L.Edge[i] != _homeEdge) return false;
		}
		return true;
	}

	// ─── Steps ───

	void Go(Step step)
	{
		var s = _s;
		var rig = _main.Rig;
		var was = Holding;
		Now = step;
		_since = _now;
		_later++;
		_waits = false;
		_aside = null;
		Holding = step is Step.Plant or Step.Guide;
		// A hold that ends leaves the game running (a Space pressed meanwhile doesn't leave it paused).
		if (was && !Holding) s.Paused = false;
		var plant = step == Step.Plant;
		HotArrow = plant ? (_fork, _homeEdge) : null;
		s.Aim.HoldJunction = plant ? _fork : -1;
		if (plant && s.Selected != Skill.Guide) s.Selected = Skill.Guide;
		// The guide's job is done: nothing in hand, so nothing at the fork asks for anything.
		if (step == Step.Homeward) s.Selected = null;
		if (step is Step.Look or Step.Zoom) _cam0 = (rig.Yaw, rig.PitchBias, rig.Target.X, rig.Target.Z, rig.ZoomGoal);
		if (step is Step.Plant or Step.Guide) Audio.Sound.Me?.Sfx("pause");
		if (step is Step.Planted or Step.Homeward) Audio.Sound.Me?.Sfx("uiClick", null, 1.2f);
		FrameFor(step);
	}

	/** After a moment: on to `to`, if still at `from`. */
	async void Later(Step from, Step to, float seconds)
	{
		_waits = true;
		var gen = _later;
		await ToSignal(GetTree().CreateTimer(seconds), SceneTreeTimer.SignalName.Timeout);
		if (!_gone && gen == _later && Now == from) Go(to);
	}

	/**
	 * The camera for a step: the portal and home brought into view at a comfortable distance (after
	 * the zoom lesson it may be anywhere), the whole islet again before they're let out, the fork
	 * close enough for its arrows; otherwise what the step is about only when it's off screen.
	 */
	void FrameFor(Step step)
	{
		var rig = _main.Rig;
		void ZoomTo(float lo, float hi) => rig.ZoomGoal = Math.Clamp(rig.ZoomGoal, lo, hi);
		void Move(Vector3 p)
		{
			_s.Cam.CentreOn(p);
			if (!Settings.Current.Access.ReduceMotion) return;
			// (Reduced motion: straight there.)
			rig.Goal = rig.Target = new Vector3(p.X, rig.Target.Y, p.Z);
			rig.Zoom = rig.ZoomGoal;
		}
		var at = Anchor();
		if (step is Step.Portal or Step.Home)
		{
			ZoomTo(0.2f, 0.42f);
			if (at is { } a) Move(a - new Vector3(0, 1.3f, 0));
		}
		else if (step == Step.LetOut)
		{
			rig.ZoomGoal = _opening.zoom;
			Move(_opening.focus);
		}
		else if (step == Step.Plant)
		{
			ZoomTo(0.36f, 0.6f);
			if (at is { } a) Move(a - new Vector3(0, 1, 0));
		}
		else if (at is { } a && step is not (Step.Look or Step.Zoom) && !OnScreen(a, 0.15f)) Move(a);
	}

	void NextStep()
	{
		if (Now == Step.Portal) Go(Step.Home);
		else if (Now == Step.Home) Go(Step.LetOut);
	}

	/** The world point a step is about (where its bubble points), if any. */
	Vector3? Anchor()
	{
		var st = _main.Stage;
		var sim = _s.Sim;
		switch (Now)
		{
			case Step.Portal:
				return st.Entrance is { } portal ? portal.Core + new Vector3(0, 1.3f, 0) : null;
			case Step.Home:
				return st.Homes.Count > 0 ? st.Homes[0].tree.Hub + new Vector3(0, 2.2f, 0) : null;
			case Step.Walk or Step.Homeward:
			{
				var i = Now == Step.Homeward ? GuideIndex() : Lead();
				return i >= 0 && _main.Driftlings.PositionOf(i) is { } p ? p + new Vector3(0, 1.3f, 0) : null;
			}
			case Step.Plant or Step.Planted:
			{
				var p = sim.Level.Nodes[_fork].Pos;
				return new Vector3(p.X / Q, p.Y / Q + 1.0f, p.Z / Q);
			}
			case Step.Guide:
			{
				var g = sim.GuideAt(_fork);
				return g >= 0 && _main.Driftlings.PositionOf(g) is { } p ? p + new Vector3(0, 1.2f, 0) : null;
			}
			default:
				return null;
		}
	}

	int Lead()
	{
		var sim = _s.Sim;
		for (var i = 0; i < sim.Stats.Spawned; i++)
			if ((LState)sim.Lem.State[i] is not (LState.Saved or LState.Dead)) return i;
		return -1;
	}

	/** The one let go: the last still walking. */
	int GuideIndex()
	{
		var sim = _s.Sim;
		for (var i = sim.Stats.Spawned - 1; i >= 0; i--)
			if ((LState)sim.Lem.State[i] is LState.Walk or LState.Exiting) return i;
		return -1;
	}

	bool OnScreen(Vector3 p, float margin)
	{
		var cam = _main.Rig.Camera;
		if (cam.IsPositionBehind(p)) return false;
		var size = cam.GetViewport().GetVisibleRect().Size;
		var at = cam.UnprojectPosition(p) / size * 2 - Vector2.One;
		return MathF.Abs(at.X) < 1 - margin && MathF.Abs(at.Y) < 1 - margin;
	}

	/** The words for the step on show. */
	string Words_()
	{
		if (_aside != null && _now < _asideUntil) return _aside;
		return Now switch
		{
			Step.Look => Settings.Current.Controls.Camera.Scheme == "strategy" && !Words.Touch ? "coach.lookRight" : "coach.look",
			Step.Zoom => "coach.zoom",
			Step.Portal => "coach.portal",
			Step.Home => "coach.home",
			Step.LetOut => "coach.letOut",
			Step.Walk => "coach.walk",
			Step.Plant => "coach.plant",
			Step.Planted => "coach.planted",
			Step.Guide => "coach.guide",
			Step.Homeward => "coach.homeward",
			_ => "",
		};
	}

	/** A word over the step's own for a moment (a click turned away). Returns false (the click doesn't act). */
	bool Say(string key)
	{
		_aside = key;
		_asideUntil = _now + 2.8f;
		Audio.Sound.Me?.Sfx("uiBack");
		return false;
	}

	// ─── Drawing ───

	/** The bubble by what it's about (or under the beam), the glowing ring on what to press. */
	void Place(float dt)
	{
		var key = Words_();
		// (Under a card, the coach keeps quiet: the card has the floor.)
		var hidden = key == "" || CardUp();
		_bubble.Visible = !hidden;
		if (hidden)
		{
			_ring.Visible = false;
			return;
		}
		if (key != _shown)
		{
			_shown = key;
			_bubble.Say(Words.T(key));
		}
		_bubble.HasNext = Now is Step.Portal or Step.Home;
		var cam = _main.Rig.Camera;
		Vector2? px = null;
		(Vector2 at, float r)? ring = null;
		if (Now == Step.LetOut)
		{
			var r = _s.Hud.LetOutRect;
			if (r.Size.X > 0) px = new Vector2(r.Position.X + r.Size.X / 2, r.Position.Y - 6);
		}
		else if (Now == Step.Plant)
		{
			if (_s.JunctionView.ArrowAt(_fork, _homeEdge) is { } a && !cam.IsPositionBehind(a))
			{
				var p = cam.UnprojectPosition(a);
				px = p - new Vector2(0, 30);
				ring = (p, 46);
			}
		}
		else if (Now == Step.Guide)
		{
			// The signpost by the guide: a tap on it lets the guide go (it walks the way it points).
			var n = _s.Sim.Level.Nodes[_fork].Pos;
			var post = new Vector3(n.X / Q, n.Y / Q + 1, n.Z / Q);
			if (!cam.IsPositionBehind(post))
			{
				var p = cam.UnprojectPosition(post);
				px = p - new Vector2(0, 30);
				ring = (p, 40);
			}
		}
		else if (Anchor() is { } at && OnScreen(at, 0)) px = cam.UnprojectPosition(at);
		Spot = ring?.at ?? px;
		_ring.Visible = ring != null;
		if (ring is { } rg) _ring.Put(rg.at, rg.r);
		var view = GetViewport().GetVisibleRect().Size;
		_bubble.PlaceAt(px, view);
	}

	/** A card is up over the game. */
	bool CardUp()
	{
		for (var i = _main.GetChildCount() - 1; i >= 0; i--)
			if (_main.GetChild(i) is Card { Visible: true }) return true;
		return false;
	}

	// ─── The end ───

	async void Celebrate()
	{
		Prologue.MarkDone(true);
		await ToSignal(GetTree().CreateTimer(1.6f), SceneTreeTimer.SignalName.Timeout);
		if (_gone) return;
		// The campaign's first level, by name and how many Driftlings it has.
		var first = Campaign.CAMPAIGN3[0];
		var spec = LevelSpec.Parse(Main.LevelText(first));
		var name = Words.LevelName(first, spec.Name);
		var c = Card.Open(_main, Words.T("coach.doneTitle"), 500);
		c.Rich(Words.T("coach.done", ("name", name), ("n", spec.Driftlings)), 17, UiKit.Ink2);
		var tree = GetTree();
		if (Progress.LastPlayed != null) c.Button(Words.T("coach.galaxy"), "sage", "map", () => tree.ChangeSceneToFile("res://scenes/galaxy.tscn"));
		c.Button(Words.T("coach.onward", ("name", name)), "gold", "play", () => Prologue.Play(tree, first), true);
		c.OnKey(Key.Enter, () => Prologue.Play(tree, first));
		_card = c;
	}

	async void TryAgain()
	{
		await ToSignal(GetTree().CreateTimer(0.9f), SceneTreeTimer.SignalName.Timeout);
		if (_gone) return;
		var c = Card.Open(_main, Words.T("prologue.name"), 500);
		c.Rich(Words.T("coach.lost"), 17, UiKit.Ink2);
		void Again()
		{
			_card = null;
			Now = Step.LetOut;
			_s.Restart();
		}
		c.Button(Words.T("coach.again"), "gold", "restart", Again, true);
		c.OnKey(Key.Enter, Again);
		_card = c;
	}

	void SkipLesson()
	{
		Prologue.MarkDone();
		Audio.Sound.Me?.Sfx("uiClick");
		Prologue.Play(GetTree(), Campaign.CAMPAIGN3[0]);
	}

	public override void _ExitTree()
	{
		_gone = true;
		if (IsInstanceValid(_s))
		{
			_s.Aim.HoldJunction = -1;
			if (_s.Coach == this) _s.Coach = null;
		}
	}
}
