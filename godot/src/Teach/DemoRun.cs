using System;
using System.Collections.Generic;
using Driftlings.Actors;
using Driftlings.Play;
using Driftlings.Sim;
using Godot;
using Input = Driftlings.Sim.Input;

namespace Driftlings.Teaching;

/**
 * Plays a demo island (apps/game/src/v2/teach/demoPlayer.ts): its solution's inputs replayed in a
 * fresh simulation, exactly as the level would play them, with the Driftlings, planks, signposts,
 * links and terrain following it, over and over (a soft fade between plays). The sim decides
 * everything; this only draws it. With reduced motion it holds still frames instead: the demo's
 * poster, and a few moments either side of it to step through. No sounds and no banners: it's a
 * picture in a card.
 */
public sealed class DemoRun
{
	const float Q = 1024;
	const float DT = 1f / PathSim.TPS;
	/** The quiet before the first Driftling comes out goes by this much faster. */
	const float LeadIn = 4;
	/** Seconds held on the finished island, and to fade out or in between two plays. */
	const float Hold = 1.4f, FadeTime = 0.35f;
	const int ArriveTicks = 50;

	public readonly DemoIsland Island;
	PathSim _sim = null!;
	int _next;
	float _acc;
	enum Phase { In, Play, Hold, Out }
	Phase _phase = Phase.In;
	float _phaseT;
	/** How much of the picture shows (it fades to the window's dusk between plays). */
	public float Fade { get; private set; }
	/** Reduced motion: the still frames (ticks), and the one shown. */
	public readonly List<int> Frames = [];
	public int Frame { get; private set; }
	public bool Still { get; private set; }
	/** Still frames: draw a few more frames (a step's carving lands a frame later). */
	int _redraw;
	/** Heard when the still frame shown changes (the step buttons' label). */
	public event Action? FrameChanged;

	Vector3[] _prev = [], _cur = [];
	float[] _heading = [], _swayX = [], _swayZ = [];
	readonly List<ActorPose> _poses = [];
	readonly List<(Vector3 at, float r, bool smash)> _brushes = [];
	Vector3? _arriveFrom;
	float _now;

	public DemoRun(DemoIsland island)
	{
		Island = island;
		_posOf = island.Driftlings.PositionOf;
		if (island.Stage.Entrance is { } portal) _arriveFrom = portal.Core;
		var n = island.Level.Driftlings;
		_prev = new Vector3[n];
		_cur = new Vector3[n];
		_heading = new float[n];
		_swayX = new float[n];
		_swayZ = new float[n];
		Start();
	}

	/** From the top: the run (or, with reduced motion, the poster frame). */
	public void Start()
	{
		Still = Ui.Settings.Current.Access.ReduceMotion;
		Island.Driftlings.Still = Still;
		var ends = Island.Ends;
		var poster = Island.Poster;
		Frames.Clear();
		foreach (var k in new[] { 0.12f, 0.3f, 0.55f, 0.78f, 0.96f })
		{
			var t = (int)MathF.Round(ends * k);
			if (Math.Abs(t - poster) > 45 && !Frames.Contains(t)) Frames.Add(t);
		}
		if (!Frames.Contains(poster)) Frames.Add(poster);
		Frames.Sort();
		Frame = Frames.IndexOf(poster);
		if (Still) Seek(poster);
		else
		{
			Restart();
			_phase = Phase.In;
			_phaseT = 0;
		}
	}

	/** Reduced motion: the still frame `k` steps on (or back). */
	public void StepFrames(int k)
	{
		if (Frames.Count == 0) return;
		Frame = (Frame + k + Frames.Count) % Frames.Count;
		Seek(Frames[Frame]);
	}

	/** Back to the start of the run: a fresh sim, the island as baked. */
	void Restart()
	{
		var isl = Island;
		_sim = new PathSim(isl.Level, 1);
		_next = 0;
		_acc = 0;
		isl.Planks.Clear();
		isl.Junctions.Clear();
		isl.Decor.Grass?.ClearHoles();
		isl.Driftlings.Reset();
		isl.Driftlings.Hovered = -1;
		isl.Terrain.Update(isl.World.Reset());
		Array.Clear(_swayX);
		Array.Clear(_swayZ);
	}

	/** Reduced motion: the island as it stands at `tick`, still. */
	void Seek(int tick)
	{
		Restart();
		while (_sim.Tick < tick && !_sim.Finished) Tick(true);
		if (_brushes.Count > 0) Carve();
		Fade = 1;
		_redraw = 3;
		FrameChanged?.Invoke();
	}

	/** One tick of the sim, and the world following it (`quiet`: seeking, carves gathered for after). */
	void Tick(bool quiet)
	{
		while (_next < Island.Inputs.Count && Island.Inputs[_next].Tick <= _sim.Tick) _sim.Push(Island.Inputs[_next++]);
		var n = _sim.Stats.Spawned;
		for (var i = 0; i < n; i++) _prev[i] = _cur[i];
		Echo(_sim.Step(), quiet);
		for (var i = 0; i < _sim.Stats.Spawned; i++)
		{
			_cur[i] = Place(i);
			if (i >= n) _prev[i] = _cur[i];
		}
	}

	/** Visual echoes of what happened (play/simEvents.ts, as PlaySession.Handle does in a level). */
	void Echo(List<SimEvent> events, bool quiet)
	{
		var isl = Island;
		var dirt = isl.Dirt;
		var lv = _sim.Level;
		foreach (var ev in events)
		{
			isl.Mech.Handle(ev, _sim);
			switch (ev)
			{
				case SpawnEvent:
					isl.Stage.Entrance?.Spawn();
					break;
				case LandEvent l:
					isl.Driftlings.Landed(l.Id, _now);
					break;
				case AssignEvent a:
					isl.Driftlings.Picked(a.Id, _now);
					break;
				case SavedEvent:
					foreach (var (_, h) in isl.Stage.Homes)
					{
						h.Cheer();
						if (!quiet) dirt.Burst(h.Hub, 16, 0.6f, new Color(1.0f, 0.85f, 0.5f));
					}
					break;
				case DeathEvent d when d.Cause != Cause.Exploded && !quiet:
					dirt.Burst(Lem(d.Id), 24, 0.7f, new Color(0.37f, 0.52f, 0.86f));
					break;
				case PostEvent p:
					isl.Junctions.Post(p.Node, p.Edge);
					if (!quiet) dirt.Burst(V(lv.Nodes[p.Node].Pos) + new Vector3(0.5f, 1.2f, 0.3f), 14, 0.5f, new Color(1.0f, 0.85f, 0.5f));
					break;
				case UnpostEvent u:
					isl.Junctions.Unpost(u.Node);
					break;
				case WorkEvent w:
					Work(w, quiet);
					if (w.Kind != EdgeKind.Bridge && !quiet) dirt.Burst(V(w.Pos) + new Vector3(0, 0.6f, 0), 10, 0.5f);
					break;
				case ExplodeEvent x:
					var p0 = V(x.Pos);
					_brushes.Add((p0 + new Vector3(0, 1.0f, 0), 1.6f, false));
					foreach (var k in x.Opened) _brushes.Add((V(PathSim.BlastPoint(lv.Edges[k])) + new Vector3(0, 1.6f, 0), 2.2f, true));
					isl.Decor.Grass?.AddHole(p0, 1.8f);
					if (!quiet) dirt.Burst(p0, 90, 1.6f);
					break;
				case OpenEvent o when !quiet:
					dirt.Burst(Middle(o.Edge) + new Vector3(0, 0.8f, 0), 30, 0.8f, new Color(0.7f, 0.92f, 1.0f));
					break;
				case CrumbleEvent c when !quiet:
					dirt.Burst(Middle(c.Edge), 40, 1, new Color(0.55f, 0.42f, 0.3f));
					break;
				case PrismEvent pe:
					isl.Links.Light.PrismPlaced(pe.Node);
					break;
				case DoorEvent de:
					isl.Links.Light.DoorChanged(de.Edge, de.Open);
					break;
				case WarpEvent we when !quiet:
					isl.Links.Runes.Warped(we.Edge, Lem(we.Id));
					break;
			}
		}
		if (!quiet && _brushes.Count > 0) Carve();
	}

	/** A builder's plank, a basher's bore, a digger's shaft. */
	void Work(WorkEvent w, bool settled)
	{
		var isl = Island;
		var p = V(w.Pos);
		if (w.Kind == EdgeKind.Bridge)
		{
			var d = PathSim.DepartDirOf(_sim.Level.Edges[w.Edge]);
			isl.Planks.Add(p, MathF.Atan2(d.X, d.Z), settled);
		}
		else if (w.Kind == EdgeKind.Tunnel)
		{
			_brushes.Add((p + new Vector3(0, 1.08f, 0), 1.12f, false));
			isl.Decor.Grass?.AddHole(p, 1.2f);
		}
		else if (w.Kind == EdgeKind.Dig)
		{
			_brushes.Add((p + new Vector3(0, 0.74f, 0), 0.78f, false));
			isl.Decor.Grass?.AddHole(p, 1);
			isl.Probe.AddHole(p, 0.78f);
		}
	}

	void Carve()
	{
		var w = Island.World;
		var changed = w.Carve(_brushes);
		w.Noted(changed);
		Island.Terrain.Update(changed);
		_brushes.Clear();
	}

	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	Vector3 Middle(int e)
	{
		var E = _sim.Level.Edges[e];
		return V(PathSim.EdgePoint(E, E.Length / 2));
	}

	Vector3 Lem(int i) => i < _cur.Length && _cur[i] != Vector3.Zero ? _cur[i] : V(_sim.PosOf(i));

	/** Where Driftling i is drawn this tick, and which way it faces (as PlaySession.Place, in a level). */
	Vector3 Place(int i)
	{
		var L = _sim.Lem;
		var lv = _sim.Level;
		var E = lv.Edges[L.Edge[i]];
		var st = (LState)L.State[i];
		var p = Island.Air?.Of(_sim, i) ?? V(PathSim.EdgePoint(E, L.S[i]));
		var ahead = PathSim.EdgePoint(E, Math.Clamp(L.S[i] + L.Dir[i] * 200, 0, E.Length));
		var behind = PathSim.EdgePoint(E, Math.Clamp(L.S[i] - L.Dir[i] * 200, 0, E.Length));
		float dx = ahead.X - behind.X, dz = ahead.Z - behind.Z;
		if (MathF.Abs(dx) + MathF.Abs(dz) > 40) _heading[i] = MathF.Atan2(dx, dz);
		if (st == LState.Guide && L.GNode[i] >= 0)
		{
			p = V(lv.Nodes[L.GNode[i]].Pos);
			if (L.GEdge[i] >= 0)
			{
				var d = Junctions.Departing(lv, L.GEdge[i], L.GNode[i]);
				_heading[i] = MathF.Atan2(d.X, d.Z);
			}
		}
		if (st == LState.Warp)
		{
			var far = L.Timer[i] <= PathSim.WARP_TICKS / 2;
			return V(E.Pts[far == (L.Dir[i] > 0) ? E.Pts.Length - 1 : 0]);
		}
		var walking = st is LState.Walk or LState.Guide;
		var want = walking ? ((PathSim.H32((int)_sim.Seed, i, 11) % 1000) / 1000f - 0.5f) * 0.55f + MathF.Sin(L.S[i] / 1400f + i * 1.7f) * 0.12f : 0;
		var h = _heading[i];
		_swayX[i] += (MathF.Cos(h) * want - _swayX[i]) * 0.08f;
		_swayZ[i] += (-MathF.Sin(h) * want - _swayZ[i]) * 0.08f;
		p += new Vector3(_swayX[i], 0, _swayZ[i]);
		p = Island.Mech.Place(_sim, i, p, ref _heading[i]);
		if (st == LState.Arrive && _arriveFrom is { } f)
		{
			var t = L.Timer[i] / (float)ArriveTicks;
			p = new Vector3(f.X + (p.X - f.X) * (1 - t), p.Y + (f.Y - p.Y) * t * t, f.Z + (p.Z - f.Z) * (1 - t));
		}
		return p;
	}

	/** The next Driftling a skill goes to, ringed a moment before. */
	void Cue()
	{
		var who = -1;
		for (var k = _next; k < Island.Inputs.Count; k++)
		{
			var inp = Island.Inputs[k];
			if (inp.Kind is not (InputKind.Assign or InputKind.Point or InputKind.Release)) continue;
			if (inp.Tick - _sim.Tick < 50) who = inp.Driftling;
			break;
		}
		var st = who >= 0 && who < _sim.Stats.Spawned ? (LState)_sim.Lem.State[who] : LState.Dead;
		Island.Driftlings.Hovered = st is not (LState.Dead or LState.Saved) ? who : -1;
	}

	/**
	 * One frame: run the demo on and pose the island for it. Returns whether the picture needs
	 * drawing (still frames are drawn a few times, then held).
	 */
	public bool Update(float dt, float now)
	{
		_now = now;
		if (Still != Ui.Settings.Current.Access.ReduceMotion)
		{
			Start();
			return true;
		}
		var isl = Island;
		if (Still)
		{
			Fade = 1;
			if (_redraw <= 0) return false;
			_redraw--;
		}
		else
		{
			_phaseT += dt;
			switch (_phase)
			{
				case Phase.In:
					Fade = MathF.Min(1, _phaseT / FadeTime);
					if (_phaseT >= FadeTime) _phase = Phase.Play;
					break;
				case Phase.Hold when _phaseT >= Hold:
					_phase = Phase.Out;
					_phaseT = 0;
					break;
				case Phase.Out:
					Fade = MathF.Max(0, 1 - _phaseT / FadeTime);
					if (_phaseT >= FadeTime)
					{
						if (!isl.Loop) return false;
						Restart();
						_phase = Phase.In;
						_phaseT = 0;
					}
					break;
			}
			if (_phase != Phase.Out)
			{
				_acc += dt * (_sim.Stats.Spawned == 0 ? LeadIn : 1);
				var steps = 0;
				while (_acc >= DT && steps < 12)
				{
					_acc -= DT;
					Tick(false);
					steps++;
					if (_sim.Finished) break;
				}
				if ((_sim.Finished || _sim.Tick > isl.Ends + 90) && _phase == Phase.Play)
				{
					_phase = Phase.Hold;
					_phaseT = 0;
				}
				Cue();
			}
		}
		var alpha = Still ? 1 : Math.Clamp(_acc / DT, 0, 1);
		_poses.Clear();
		var L = _sim.Lem;
		for (var i = 0; i < _sim.Stats.Spawned; i++)
		{
			var st = (LState)L.State[i];
			_poses.Add(new ActorPose
			{
				Shown = st != LState.Saved && st != LState.Dead,
				Pos = _prev[i].Lerp(_cur[i], alpha),
				Heading = _heading[i],
				State = st,
				Speed = st == LState.Ride ? 0 : L.Speed[i] == 0 ? PathSim.WALK_SPEED : L.Speed[i],
				Flags = L.Flags[i],
				Timer = L.Timer[i],
				Fuse = L.Fuse[i],
				Planks = st == LState.Build ? L.WorkN[i] - L.Work[i] : 0,
				Bubble = st == LState.Arrive,
				Prism = L.Kit[i] == (byte)Kit.Prism,
				Tick = _sim.Tick,
				Ground = Footing.Of(st, _sim.Level.Edges[L.Edge[i]].Kind),
			});
		}
		var moving = Still ? 0 : dt;
		isl.Driftlings.Eye = isl.Camera.GlobalPosition;
		// (Still frames: the walk cycles a step on, so nobody stands stiff mid-stride.)
		isl.Driftlings.Update(_poses, now, Still ? 0.4f : dt, Still ? 0 : 1);
		isl.Links.Update(_sim, Still ? 1 : dt, now, Still, _posOf);
		isl.Mech.Update(_sim, moving, now, Still, _poses);
		isl.Junctions.Update(isl.Camera, Far, false, null, now, moving);
		return true;
	}

	/** Where Driftling i is drawn (made once: a delegate a frame is garbage). */
	readonly Func<int, Vector3?> _posOf;

	/** A pointer nowhere near (the junctions' arrows stay closed in a demo). */
	static readonly Vector2 Far = new(-1e5f, -1e5f);
}
