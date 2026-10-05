using System;
using System.Collections.Generic;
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
	QVec[] _prev = [];
	QVec[] _cur = [];
	float[] _heading = [];
	bool _finishedShown;
	bool _nukeArmed;
	float _nukeArmedUntil;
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
		s._state.Level = name;
		s._state.Par = level.ParTime / (float)PathSim.TPS;
		s._state.Quota = level.SaveQuota;
		s._state.Total = level.Driftlings;
		s.FillSkills();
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
		foreach (Skill k in Enum.GetValues<Skill>())
			if (_level.Skills.Has(k)) _state.Skills.Add((k.ToString().ToLowerInvariant(), Sim.Left(k)));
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
		foreach (var p in _planks) p.QueueFree();
		_planks.Clear();
		_main.Terrain.Update(_main.World.Reset());
		_main.Decor.Grass?.ClearHoles();
		_prev = [];
		_cur = [];
		_waiting = true;
		_paused = false;
		_finishedShown = false;
		_results?.QueueFree();
		_results = null;
		FillSkills();
	}

	/** The sim's events, as the world reacts to them (play/simEvents.ts, the slice's share). */
	void Handle(List<SimEvent> events)
	{
		foreach (var ev in events)
		{
			switch (ev)
			{
				case SpawnEvent:
					_main.Stage.Entrance?.Spawn();
					break;
				case SavedEvent:
					foreach (var (_, h) in _main.Stage.Homes) h.Cheer();
					break;
				case PostEvent p:
					_junctions.Post(p.Node, p.Edge);
					break;
				case UnpostEvent u:
					_junctions.Unpost(u.Node);
					break;
				case AssignEvent a:
					_main.Driftlings.Picked(a.Id, _now);
					break;
				case WorkEvent w:
					Work(w);
					break;
				case ExplodeEvent x:
					Explode(x);
					break;
			}
		}
	}

	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	readonly List<Node3D> _planks = [];

	/**
	 * A builder's plank, a basher's bore, a digger's shaft (play/simEvents.ts terrainFor): planks
	 * laid along the bridge, the island carved where the Driftlings work, the grass taken with it.
	 */
	void Work(WorkEvent w)
	{
		var p = V(w.Pos);
		if (w.Kind == EdgeKind.Bridge)
		{
			if (World.Kits.Part("bridge", "plank") is not { } plank) return;
			var d = PathSim.DepartDirOf(Sim.Level.Edges[w.Edge]);
			plank.Position = p - new Vector3(0, 0.13f, 0);
			plank.Rotation = new Vector3(0, MathF.Atan2(d.X, d.Z), 0);
			_main.AddChild(plank);
			_planks.Add(plank);
		}
		else if (w.Kind == EdgeKind.Tunnel)
		{
			// Floored at the path (a bore any lower leaves walkers floating over its floor).
			Carve([(p + new Vector3(0, 1.08f, 0), 1.12f, false)]);
			_main.Decor.Grass?.AddHole(p, 1.2f);
		}
		else if (w.Kind == EdgeKind.Dig)
		{
			Carve([(p + new Vector3(0, 0.74f, 0), 0.78f, false)]);
			_main.Decor.Grass?.AddHole(p, 1);
		}
	}

	/** A bomb: a shallow crater, and a breach through each crumbly wall it opened. */
	void Explode(ExplodeEvent x)
	{
		var p = V(x.Pos);
		var spheres = new List<(Vector3, float, bool)> { (p + new Vector3(0, 1.0f, 0), 1.6f, false) };
		foreach (var k in x.Opened) spheres.Add((V(PathSim.BlastPoint(Sim.Level.Edges[k])) + new Vector3(0, 1.6f, 0), 2.2f, true));
		Carve(spheres);
		_main.Decor.Grass?.AddHole(p, 1.8f);
	}

	void Carve(List<(Vector3 at, float r, bool smash)> spheres)
	{
		var changed = _main.World.Carve(spheres);
		_main.World.Noted(changed);
		_main.Terrain.Update(changed);
	}

	void Tick()
	{
		var n = Sim.Stats.Spawned;
		if (_prev.Length < Sim.Level.Driftlings)
		{
			Array.Resize(ref _prev, Sim.Level.Driftlings);
			Array.Resize(ref _cur, Sim.Level.Driftlings);
			Array.Resize(ref _heading, Sim.Level.Driftlings);
		}
		for (var i = 0; i < n; i++) _prev[i] = _cur[i];
		Handle(Sim.Step());
		for (var i = 0; i < Sim.Stats.Spawned; i++)
		{
			var p = Sim.PosOf(i);
			if (i >= n) _prev[i] = p;
			_cur[i] = p;
			// Heading: along its edge, the way it walks.
			var E = Sim.Level.Edges[Sim.Lem.Edge[i]];
			var s = Sim.Lem.S[i];
			var dir = Sim.Lem.Dir[i];
			var ahead = PathSim.EdgePoint(E, Math.Clamp(s + dir * 200, 0, E.Length));
			var here = PathSim.EdgePoint(E, Math.Clamp(s - dir * 200, 0, E.Length));
			float dx = ahead.X - here.X, dz = ahead.Z - here.Z;
			if (dx * dx + dz * dz > 400) _heading[i] = MathF.Atan2(dx, dz);
		}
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
		var feet = new List<Vector3>();
		for (var i = 0; i < Sim.Stats.Spawned; i++)
		{
			var st = (LState)Sim.Lem.State[i];
			var a = V(_prev[i]);
			var b = V(_cur[i]);
			var pos = a.Lerp(b, alpha);
			// A guide at its post stands still and waves the crowd on.
			var standing = st == LState.Guide && a.DistanceSquaredTo(b) < 1e-6f;
			_poses.Add(new ActorPose
			{
				Shown = st != LState.Saved && st != LState.Dead,
				Pos = pos,
				Heading = _heading[i],
				State = standing ? DriftlingView.STANDS : (int)st,
				Speed = Sim.Lem.Speed[i] == 0 ? PathSim.WALK_SPEED : Sim.Lem.Speed[i],
				Flags = Sim.Lem.Flags[i],
				Timer = Sim.Lem.Timer[i],
			});
			if (st is LState.Walk or LState.Guide) feet.Add(pos);
		}
		_main.Driftlings.Hovered = _hoverDriftling;
		_main.Driftlings.Update(_poses, _now, dt, stepping ? _speed : 0);
		_main.Decor.Grass?.SetTramplers(feet);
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
		_state.Picked = _selected?.ToString().ToLowerInvariant() ?? "";
		for (var k = 0; k < _state.Skills.Count; k++)
		{
			var (name, _) = _state.Skills[k];
			if (Enum.TryParse<Skill>(name, true, out var sk)) _state.Skills[k] = (name, Sim.Left(sk));
		}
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
				case >= Key.Key1 and <= Key.Key9:
					var idx = (int)(k.PhysicalKeycode - Key.Key1);
					if (idx < _state.Skills.Count && Enum.TryParse<Skill>(_state.Skills[idx].skill, true, out var sk)) _selected = sk;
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
	public Hud Hud => _hud;

	void BackToLevels() => GetTree().ChangeSceneToFile("res://scenes/menu.tscn");

	/** Play a level's own solution (for captures and checks): its inputs, as the server would. */
	public void PlaySolution(IEnumerable<Input> inputs)
	{
		foreach (var inp in inputs) Send(inp);
		LetOut();
	}
}
