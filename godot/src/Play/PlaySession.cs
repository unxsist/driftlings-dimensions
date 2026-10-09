using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Actors;
using Driftlings.Gfx;
using Driftlings.Sim;
using Driftlings.Ui;
using Driftlings.World;
using Godot;
using Input = Driftlings.Sim.Input;

namespace Driftlings.Play;

/**
 * A level in play (apps/game/src/v2/play/session.ts): the sim on a fixed 60 Hz clock (paused,
 * 1×, 2×, 4×), the calm start (the Driftlings wait at the portal until let out; what's planned
 * meanwhile is settled at once), the player's inputs, the sim's events turned into the world's
 * reactions, the Driftlings drawn between ticks, and the HUD.
 */
public partial class PlaySession : Node
{
	const float Q = 1024;
	public PathSim Sim { get; private set; } = null!;
	PathLevel _level = null!;
	Main _main = null!;
	Hud _hud = null!;
	readonly HudState _state = new();
	Junctions _junctions = null!;
	Snapshot _start = null!;
	ResultsCard? _results;

	float _acc;
	int _speed = 1;
	bool _paused;
	bool _waiting = true;
	float _now;
	Skill? _selected = Skill.Guide;
	(int node, int edge)? _hot;
	int _hoverDriftling = -1;
	readonly List<ActorPose> _poses = [];
	// Where each Driftling is drawn (path/pathView.ts): last tick's and this tick's place, its
	// heading, and its drift to one side of the line (a loose single file, not beads on a wire).
	Vector3[] _prev = [];
	Vector3[] _cur = [];
	float[] _heading = [];
	float[] _swayX = [], _swayZ = [];
	/** Nodes where a drop that would be the end of an umbrella-less walker starts. */
	bool[] _cliff = [];
	/** Where arriving Driftlings come out of (the portal's core). */
	Vector3? _arriveFrom;
	bool _finishedShown;
	bool _nukeArmed;
	float _nukeArmedUntil;
	readonly List<Vector3> _feet = [];
	/** Each skill's name as the HUD knows it (made once, not every frame). */
	static readonly string[] SkillNames = [.. Enum.GetValues<Skill>().Select(k => k.ToString().ToLowerInvariant())];
	/** The HUD's skills, in its order. */
	readonly List<Skill> _shelf = [];
	/** Everything the player did, for the replay (and a server check). */
	readonly List<Input> _log = [];

	// Camera dragging.
	bool _dragging, _panning, _dragMoved;
	Vector2 _dragFrom;

	public static PlaySession Attach(Main main, PathLevel level, string name, string hint)
	{
		var s = new PlaySession { Name = "Session", _main = main, _level = level };
		main.AddChild(s);
		s.Sim = new PathSim(level);
		s._start = s.Sim.Snapshot();
		s._junctions = Junctions.Build(main, level);
		main.AddChild(s._planks = new World.Planks());
		var w = main.World;
		s._links = LinkProps.Build(main, level, w.HeightAt, Gfx.Quality.Starting() == Gfx.Tier.Low);
		s._posOf = main.Driftlings.PositionOf;
		s._hints = PathHints.Build(main, level, (x, y, z) => float.IsNaN(w.HeightAt(x, z)) ? y : w.HeightAt(x, z));
		s._markers = LinkMarkers.Build(main, level, w.HeightAt, w.EdgeAt);
		s._junctions.Cues = s.HintMode == PathHintMode.Off;
		s._state.Level = name;
		s._state.Par = level.ParTime / (float)PathSim.TPS;
		s._state.Quota = level.SaveQuota;
		s._state.Total = level.Driftlings;
		s.FillSkills();
		s._cliff = new bool[level.Nodes.Length];
		foreach (var e in level.Edges)
			if (e.Kind == EdgeKind.Drop && (e.Drop ?? 0) > PathSim.SPLAT_HEIGHT) s._cliff[e.A] = true;
		if (main.Stage.Entrance is { } portal) s._arriveFrom = portal.Core;
		// The first of the level's skills in hand.
		foreach (Skill k in Enum.GetValues<Skill>())
			if (level.Skills.Has(k))
			{
				s._selected = k;
				break;
			}
		if (Main.Args.TryGetValue("speed", out var sp)) s._speed = int.Parse(sp);
		s._hud = Hud.Build(main, s._state, hint);
		s._hud.LetOut += s.LetOut;
		s._hud.Pause += s.TogglePause;
		s._hud.Faster += s.CycleSpeed;
		s._hud.Restart += s.Restart;
		s._hud.Nuke += s.Nuke;
		s._hud.Home += s.BackToLevels;
		s._hud.Slower += () => s.SetRate(s.Sim.Rate - 10);
		s._hud.Quicker += () => s.SetRate(s.Sim.Rate + 10);
		s._hud.PickSkill += sk => s._selected = Enum.TryParse<Skill>(sk, true, out var v) ? v : null;
		if (main.Stage.Homes.Count > 0) main.Driftlings.ExitHub = main.Stage.Homes[0].tree.Hub;
		return s;
	}

	void FillSkills()
	{
		_state.Skills.Clear();
		_shelf.Clear();
		foreach (Skill k in Enum.GetValues<Skill>())
			if (_level.Skills.Has(k))
			{
				_state.Skills.Add((SkillNames[(int)k], Sim.Left(k)));
				_shelf.Add(k);
			}
	}

	void Send(Input inp)
	{
		Sim.Push(inp);
		_log.Add(inp);
		// Planned while nothing runs: it takes effect now (pause and plan).
		if (_waiting || _paused) Handle(Sim.Settle());
	}

	public void LetOut()
	{
		if (!_waiting) return;
		_waiting = false;
		_hud.ShowHint(_now, 0);
		_hud.HideHint();
	}

	public void TogglePause()
	{
		if (_waiting)
		{
			LetOut();
			return;
		}
		_paused = !_paused;
	}

	public void CycleSpeed() => _speed = _speed == 1 ? 2 : _speed == 2 ? 4 : 1;

	public void SetRate(int r) => Send(new Input(Sim.Tick, InputKind.Rate, Rate: Math.Clamp(r, 1, 99)));

	public void Nuke()
	{
		if (Sim.Nuked || _waiting) return;
		if (!_nukeArmed)
		{
			_nukeArmed = true;
			_nukeArmedUntil = _now + 2;
			return;
		}
		_nukeArmed = false;
		Send(new Input(Sim.Tick, InputKind.Nuke));
	}

	public void Restart()
	{
		Sim = new PathSim(_level);
		_log.Clear();
		_junctions.Clear();
		_main.Driftlings.Reset();
		_planks.Clear();
		_main.Terrain.Update(_main.World.Reset());
		_main.Decor.Grass?.ClearHoles();
		_prev = [];
		_cur = [];
		_swayX = [];
		_swayZ = [];
		_waiting = true;
		_paused = false;
		_finishedShown = false;
		_results?.QueueFree();
		_results = null;
		FillSkills();
	}

	/** The sim's events, as the world reacts to them (play/simEvents.ts): carves, planks, bursts. */
	void Handle(List<SimEvent> events)
	{
		var dirt = _main.Dirt;
		_brushes.Clear();
		foreach (var ev in events)
		{
			switch (ev)
			{
				case SpawnEvent:
					Tools.HitchLog.Note("spawn");
					_main.Stage.Entrance?.Spawn();
					break;
				case LandEvent l:
					if (Sim.Tick < 400 || Sim.Lem.Vel[l.Id] == 0) dirt.Burst(Lem(l.Id) + new Vector3(0, 0.5f, 0), 12, 0.5f, new Color(0.8f, 0.92f, 1.0f));
					_main.Driftlings.Landed(l.Id, _now);
					break;
				case SavedEvent:
					foreach (var (_, h) in _main.Stage.Homes)
					{
						h.Cheer();
						dirt.Burst(h.Hub, 16, 0.6f, new Color(1.0f, 0.85f, 0.5f));
					}
					break;
				case DeathEvent d when d.Cause != Cause.Exploded:
					dirt.Burst(Lem(d.Id), 30, 0.8f, new Color(0.37f, 0.52f, 0.86f));
					break;
				case PostEvent p:
					Tools.HitchLog.Note("signpost");
					_junctions.Post(p.Node, p.Edge);
					dirt.Burst(V(Sim.Level.Nodes[p.Node].Pos) + new Vector3(0.5f, 1.2f, 0.3f), 14, 0.5f, new Color(1.0f, 0.85f, 0.5f));
					break;
				case UnpostEvent u:
					_junctions.Unpost(u.Node);
					break;
				case AssignEvent a:
					Tools.HitchLog.Note($"assign {a.Skill}");
					_main.Driftlings.Picked(a.Id, _now);
					break;
				case WorkEvent w:
					Tools.HitchLog.Note($"work {w.Kind}");
					Work(w);
					if (w.Kind != EdgeKind.Bridge) dirt.Burst(V(w.Pos) + new Vector3(0, 0.6f, 0), 10, 0.5f);
					break;
				case OpenEvent o:
					dirt.Burst(Middle(o.Edge) + new Vector3(0, 0.8f, 0), 30, 0.8f, new Color(1.0f, 0.9f, 0.6f));
					break;
				case ExplodeEvent x:
					Tools.HitchLog.Note("explode");
					Explode(x);
					dirt.Burst(V(x.Pos), 90, 1.6f);
					_main.Rig.Shake(0.3f);
					break;
				case CollectEvent ce:
					dirt.Burst(Lem(ce.Id) + new Vector3(0, 1, 0), 40, 1, new Color(1.0f, 0.85f, 0.4f));
					break;
				case CrumbleEvent c:
					dirt.Burst(Middle(c.Edge), 70, 1.4f, new Color(0.55f, 0.42f, 0.3f));
					break;
				case LiftEvent l:
					dirt.Burst(Lem(l.Id), 20, 0.7f, new Color(0.75f, 0.9f, 1.0f));
					break;
				case PrismEvent pe:
					// A prism set down: it pops in with a sparkle, and the light shifts.
					Tools.HitchLog.Note("prism");
					_links.Light.PrismPlaced(pe.Node);
					break;
				case DoorEvent de:
					// Power streams to a crystal door from its lamp, and it sinks open (or rises shut).
					Tools.HitchLog.Note("door");
					_links.Light.DoorChanged(de.Edge, de.Open);
					break;
				case WarpEvent we:
					Tools.HitchLog.Note("warp");
					_links.Runes.Warped(we.Edge, Lem(we.Id));
					break;
				case RideEvent:
					Tools.HitchLog.Note("ride");
					break;
				case SoarEvent so:
					Tools.HitchLog.Note("soar");
					dirt.Burst(Lem(so.Id), 14, 0.5f, new Color(0.85f, 0.95f, 1.0f));
					break;
			}
		}
		// Everything carved this step, at once (the web applies a step's brushes together).
		if (_brushes.Count > 0) Carve(_brushes);
	}

	readonly List<(Vector3 at, float r, bool smash)> _brushes = [];

	/** Where Driftling i is drawn now. */
	Vector3 Lem(int i) => i < _cur.Length && _cur[i] != Vector3.Zero ? _cur[i] : V(Sim.PosOf(i));

	/** The middle of an edge, along its line. */
	Vector3 Middle(int e)
	{
		var E = Sim.Level.Edges[e];
		return V(PathSim.EdgePoint(E, E.Length / 2));
	}

	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	World.Planks _planks = null!;
	LinkProps _links = null!;
	/** Where Driftling i is drawn (made once: a delegate a frame is garbage). */
	Func<int, Vector3?> _posOf = null!;
	PathHints _hints = null!;
	LinkMarkers _markers = null!;
	/** How the paths are hinted: subtle, as the web build starts (`--hints full|subtle|off`). */
	public PathHintMode HintMode = Main.Args.GetValueOrDefault("hints", "subtle") switch { "full" => PathHintMode.Full, "off" => PathHintMode.Off, _ => PathHintMode.Subtle };

	/**
	 * A builder's plank, a basher's bore, a digger's shaft (play/simEvents.ts terrainFor): planks
	 * laid along the bridge, the island carved where the Driftlings work, the grass taken with it.
	 */
	void Work(WorkEvent w)
	{
		var p = V(w.Pos);
		if (w.Kind == EdgeKind.Bridge)
		{
			var d = PathSim.DepartDirOf(Sim.Level.Edges[w.Edge]);
			_planks.Add(p, MathF.Atan2(d.X, d.Z));
		}
		else if (w.Kind == EdgeKind.Tunnel)
		{
			// Floored at the path (a bore any lower leaves walkers floating over its floor).
			_brushes.Add((p + new Vector3(0, 1.08f, 0), 1.12f, false));
			_main.Decor.Grass?.AddHole(p, 1.2f);
		}
		else if (w.Kind == EdgeKind.Dig)
		{
			_brushes.Add((p + new Vector3(0, 0.74f, 0), 0.78f, false));
			_main.Decor.Grass?.AddHole(p, 1);
		}
	}

	/** A bomb: a shallow crater, and a breach through each crumbly wall it opened. */
	void Explode(ExplodeEvent x)
	{
		var p = V(x.Pos);
		_brushes.Add((p + new Vector3(0, 1.0f, 0), 1.6f, false));
		foreach (var k in x.Opened) _brushes.Add((V(PathSim.BlastPoint(Sim.Level.Edges[k])) + new Vector3(0, 1.6f, 0), 2.2f, true));
		_main.Decor.Grass?.AddHole(p, 1.8f);
	}

	void Carve(List<(Vector3 at, float r, bool smash)> spheres)
	{
		var t0 = Time.GetTicksUsec();
		var changed = _main.World.Carve(spheres);
		var t1 = Time.GetTicksUsec();
		_main.World.Noted(changed);
		_main.Terrain.Update(changed);
		Tools.HitchLog.Note($"carve {changed.Count} chunks ({(t1 - t0) / 1000} + {(Time.GetTicksUsec() - t1) / 1000} ms)");
	}

	void Tick()
	{
		var n = Sim.Stats.Spawned;
		var total = Sim.Level.Driftlings;
		if (_prev.Length < total)
		{
			Array.Resize(ref _prev, total);
			Array.Resize(ref _cur, total);
			Array.Resize(ref _heading, total);
			Array.Resize(ref _swayX, total);
			Array.Resize(ref _swayZ, total);
		}
		for (var i = 0; i < n; i++) _prev[i] = _cur[i];
		Handle(Sim.Step());
		for (var i = 0; i < Sim.Stats.Spawned; i++)
		{
			_cur[i] = Place(i);
			if (i >= n) _prev[i] = _cur[i];
		}
	}

	const int ArriveTicks = 50;

	/** Where Driftling i is drawn this tick, and which way it faces (pathView.ts sync). */
	Vector3 Place(int i)
	{
		var L = Sim.Lem;
		var lv = Sim.Level;
		var E = lv.Edges[L.Edge[i]];
		var st = (LState)L.State[i];
		var p = V(PathSim.EdgePoint(E, L.S[i]));
		// Heading: along the path the way it's going (kept when climbing straight up).
		var ahead = PathSim.EdgePoint(E, Math.Clamp(L.S[i] + L.Dir[i] * 200, 0, E.Length));
		var behind = PathSim.EdgePoint(E, Math.Clamp(L.S[i] - L.Dir[i] * 200, 0, E.Length));
		float dx = ahead.X - behind.X, dz = ahead.Z - behind.Z;
		if (MathF.Abs(dx) + MathF.Abs(dz) > 40) _heading[i] = MathF.Atan2(dx, dz);
		if (st == LState.Guide && L.GNode[i] >= 0)
		{
			// A guide stands at its junction facing the way it points.
			p = V(lv.Nodes[L.GNode[i]].Pos);
			if (L.GEdge[i] >= 0)
			{
				var d = Junctions.Departing(lv, L.GEdge[i], L.GNode[i]);
				_heading[i] = MathF.Atan2(d.X, d.Z);
			}
		}
		// Warping: sinking into the near rune, then (hidden) across, then rising from the far one. It
		// stands at whichever end it's at rather than drifting over the gap.
		if (st == LState.Warp)
		{
			var far = L.Timer[i] <= PathSim.WARP_TICKS / 2;
			return V(E.Pts[far == (L.Dir[i] > 0) ? E.Pts.Length - 1 : 0]);
		}
		// Loose single file: a personal offset to one side of the line, drifting slowly as they go
		// (eased in the world, so a walker turning round drifts across the path).
		var walking = st is LState.Walk or LState.Guide;
		var want = walking ? ((PathSim.H32((int)Sim.Seed, i, 11) % 1000) / 1000f - 0.5f) * 0.55f + MathF.Sin(L.S[i] / 1400f + i * 1.7f) * 0.12f : 0;
		var h = _heading[i];
		_swayX[i] += (MathF.Cos(h) * want - _swayX[i]) * 0.08f;
		_swayZ[i] += (-MathF.Sin(h) * want - _swayZ[i]) * 0.08f;
		p += new Vector3(_swayX[i], 0, _swayZ[i]);
		// Arriving: drifting out of the portal's core in a bubble, down onto the path.
		if (st == LState.Arrive && _arriveFrom is { } f)
		{
			var t = L.Timer[i] / (float)ArriveTicks;
			p = new Vector3(f.X + (p.X - f.X) * (1 - t), p.Y + (f.Y - p.Y) * t * t, f.Z + (p.Z - f.Z) * (1 - t));
		}
		return p;
	}

	/** Teetering: walking the last stretch before a node where a deadly drop starts, no umbrella. */
	bool Fear(int i)
	{
		var L = Sim.Lem;
		if ((LState)L.State[i] != LState.Walk || (L.Flags[i] & PathSim.FLAG_FLOATER) != 0) return false;
		var E = Sim.Level.Edges[L.Edge[i]];
		var end = L.Dir[i] > 0 ? E.B : E.A;
		var left = L.Dir[i] > 0 ? E.Length - L.S[i] : L.S[i];
		return _cliff[end] && left < 1.6f * Q;
	}

	public override void _Process(double delta)
	{
		var dt = (float)delta;
		_now += dt;
		if (_nukeArmed && _now > _nukeArmedUntil) _nukeArmed = false;
		var stepping = !_waiting && !_paused && !Sim.Finished;
		if (stepping)
		{
			_acc += dt * _speed;
			var steps = 0;
			while (_acc >= 1f / PathSim.TPS && steps < 12 * _speed)
			{
				_acc -= 1f / PathSim.TPS;
				Tick();
				steps++;
			}
			if (steps >= 12 * _speed) _acc = 0;
		}
		var alpha = stepping ? Math.Clamp(_acc * PathSim.TPS, 0, 1) : 1;
		_poses.Clear();
		var feet = _feet;
		feet.Clear();
		for (var i = 0; i < Sim.Stats.Spawned; i++)
		{
			var L = Sim.Lem;
			var st = (LState)L.State[i];
			var pos = _prev[i].Lerp(_cur[i], alpha);
			_poses.Add(new ActorPose
			{
				Shown = st != LState.Saved && st != LState.Dead,
				Pos = pos,
				Heading = _heading[i],
				State = st,
				Speed = st == LState.Ride ? 0 : L.Speed[i] == 0 ? PathSim.WALK_SPEED : L.Speed[i],
				Flags = L.Flags[i],
				Timer = L.Timer[i],
				Fuse = L.Fuse[i],
				Planks = st == LState.Build ? L.WorkN[i] - L.Work[i] : 0,
				Fear = Fear(i),
				Bubble = st == LState.Arrive,
				Prism = L.Kit[i] == (byte)Kit.Prism,
				Tick = Sim.Tick,
			});
			if (st is LState.Walk or LState.Guide) feet.Add(pos);
		}
		_main.Driftlings.Hovered = _hoverDriftling;
		_main.Driftlings.Eye = _main.Rig.Camera.GlobalPosition;
		_main.Driftlings.Update(_poses, _now, dt, stepping ? _speed : 0);
		_main.Decor.Grass?.SetTramplers(feet);
		_links.Update(Sim, dt, _now, _main.Driftlings.Still, _posOf);
		var armed = (_selected == Skill.Guide && Sim.Left(Skill.Guide) > 0) || Sim.PostsWaiting() > 0;
		var preview = Sim.Finished || _hud.Hovering ? -1 : _hot?.node ?? _junctions.Near(_main.Rig.Camera, GetViewport().GetMousePosition());
		_hints.Update(Sim, _paused ? 0 : dt, HintMode, _main.Driftlings.Still, preview, _hot?.edge ?? -1, armed, _main.Rig.Zoom);
		_markers.Update(Sim, _main.Rig.Camera, dt, _main.Driftlings.Still, _now);
		var mouse = GetViewport().GetMousePosition();
		var guide = _selected == Skill.Guide && Sim.Left(Skill.Guide) > 0;
		_junctions.Update(_main.Rig.Camera, mouse, guide || Sim.PostsWaiting() > 0, _hot, _now, dt);

		_state.Seconds = Sim.Tick / (float)PathSim.TPS;
		_state.Saved = Sim.Stats.Saved;
		_state.Out = Sim.Stats.Spawned;
		_state.Rate = Sim.Rate;
		_state.Speed = _speed;
		_state.Paused = _paused;
		_state.Waiting = _waiting;
		_state.Picked = _selected is { } picked ? SkillNames[(int)picked] : "";
		for (var k = 0; k < _shelf.Count; k++) _state.Skills[k] = (_state.Skills[k].skill, Sim.Left(_shelf[k]));
		_hud.Refresh(_state, _now);

		if (Sim.Finished && !_finishedShown)
		{
			_finishedShown = true;
			var score = Scoring.Score(_level, Sim.Stats, Sim.Tick, Sim.Skills);
			GD.Print($"[play] finished at tick {Sim.Tick}: {Sim.Stats.Saved} home, score {score.Total}, {score.Stars} stars, hash {Sim.Hash()}");
			_results = ResultsCard.Show(_main, score, _level, Sim.Tick);
			_results.Again += Restart;
			_results.Levels += BackToLevels;
		}
	}

	/** The Driftling nearest the pointer (within reach on screen), or -1. */
	int DriftlingAt(Vector2 mouse)
	{
		var cam = _main.Rig.Camera;
		var best = -1;
		var bestD = 34f;
		for (var i = 0; i < _poses.Count; i++)
		{
			if (!_poses[i].Shown) continue;
			var p = _poses[i].Pos + new Vector3(0, 0.35f, 0);
			if (cam.IsPositionBehind(p)) continue;
			var d = cam.UnprojectPosition(p).DistanceTo(mouse);
			if (d < bestD)
			{
				bestD = d;
				best = i;
			}
		}
		return best;
	}

	public override void _UnhandledInput(InputEvent e)
	{
		var rig = _main.Rig;
		if (e is InputEventMouseMotion mm)
		{
			if (_dragging || _panning)
			{
				var d = mm.Relative;
				if (mm.Position.DistanceTo(_dragFrom) > 4) _dragMoved = true;
				if (_dragging && _dragMoved)
				{
					rig.Yaw -= d.X * 0.006f;
					rig.PitchBias = Math.Clamp(rig.PitchBias + d.Y * 0.003f, -0.4f, 0.6f);
				}
				if (_panning)
				{
					var k = Mathf.Lerp(0.09f, 0.008f, rig.Zoom);
					var right = new Vector3(MathF.Cos(rig.Yaw), 0, -MathF.Sin(rig.Yaw));
					var fwd = new Vector3(-MathF.Sin(rig.Yaw), 0, -MathF.Cos(rig.Yaw));
					rig.Goal += (-right * d.X + fwd * d.Y) * k;
				}
			}
			else
			{
				var guide = (_selected == Skill.Guide && Sim.Left(Skill.Guide) > 0) || Sim.PostsWaiting() > 0;
				_hot = _hud.Hovering ? null : _junctions.Pick(rig.Camera, mm.Position, guide);
				_hoverDriftling = _hud.Hovering || _hot != null ? -1 : DriftlingAt(mm.Position);
			}
		}
		else if (e is InputEventMouseButton mb)
		{
			if (mb.ButtonIndex == MouseButton.WheelUp && mb.Pressed) rig.ZoomGoal = Math.Clamp(rig.ZoomGoal + 0.05f, 0, 1);
			else if (mb.ButtonIndex == MouseButton.WheelDown && mb.Pressed) rig.ZoomGoal = Math.Clamp(rig.ZoomGoal - 0.05f, 0, 1);
			else if (mb.ButtonIndex == MouseButton.Left)
			{
				if (mb.Pressed)
				{
					_dragging = !mb.ShiftPressed;
					_panning = mb.ShiftPressed;
					_dragMoved = false;
					_dragFrom = mb.Position;
				}
				else
				{
					if (!_dragMoved) Click(mb.Position);
					_dragging = _panning = false;
				}
			}
			else if (mb.ButtonIndex == MouseButton.Right)
			{
				_panning = mb.Pressed;
				_dragMoved = false;
				_dragFrom = mb.Position;
			}
		}
		else if (e is InputEventKey { Pressed: true, Echo: false } k)
		{
			switch (k.PhysicalKeycode)
			{
				case Key.Space or Key.P: TogglePause(); break;
				case Key.F: CycleSpeed(); break;
				case Key.R: Restart(); break;
				case Key.N: Nuke(); break;
				case Key.H:
					// The path hints: subtle, full, off (the web build's Settings › Gameplay).
					HintMode = HintMode switch { PathHintMode.Subtle => PathHintMode.Full, PathHintMode.Full => PathHintMode.Off, _ => PathHintMode.Subtle };
					_junctions.Cues = HintMode == PathHintMode.Off;
					break;
				case >= Key.Key1 and <= Key.Key9:
					var idx = (int)(k.PhysicalKeycode - Key.Key1);
					if (idx < _shelf.Count) _selected = _shelf[idx];
					break;
				case Key.Minus: SetRate(Sim.Rate - 10); break;
				case Key.Equal: SetRate(Sim.Rate + 10); break;
			}
		}
	}

	/** Do what a click here does (session.ts act()). */
	public void Click(Vector2 at)
	{
		if (_results != null) return;
		var guide = (_selected == Skill.Guide && Sim.Left(Skill.Guide) > 0) || Sim.PostsWaiting() > 0;
		if (_junctions.Pick(_main.Rig.Camera, at, guide) is { } t)
		{
			Send(t.edge < 0 ? new Input(Sim.Tick, InputKind.Unpost, Node: t.node) : Input.Post(Sim.Tick, t.node, t.edge));
			return;
		}
		var i = DriftlingAt(at);
		if (i < 0) return;
		if (Sim.Lem.State[i] == (byte)LState.Guide && (_selected == Skill.Guide || _selected == null))
		{
			Send(Input.Release(Sim.Tick, i));
			return;
		}
		if (_selected is { } sk && Sim.CanAssign(i, sk)) Send(Input.Assign(Sim.Tick, i, sk));
	}

	public Junctions JunctionView => _junctions;

	/** One of each thing play can add to the island (a plank, a signpost…), for the warm-up. */
	public IEnumerable<Node3D> WarmModels()
	{
		foreach (var n in _junctions.WarmModels()) yield return n;
		if (World.Kits.Part("bridge", "plank") is { } plank) yield return plank;
		foreach (var n in _links.WarmModels()) yield return n;
		// A sparkle (the glimmer draws nothing until the first one).
		var spark = new World.GlowParticles(1);
		spark.Pos[3] = 0.3f;
		spark.Col[0] = spark.Col[1] = spark.Col[2] = spark.Col[3] = 1;
		spark.Commit();
		yield return spark;
	}
	public Hud Hud => _hud;

	void BackToLevels() => GetTree().ChangeSceneToFile("res://scenes/menu.tscn");

	/** Play a level's own solution (for captures and checks): its inputs, as the server would. */
	public void PlaySolution(IEnumerable<Input> inputs)
	{
		foreach (var inp in inputs) Send(inp);
		LetOut();
	}
}
