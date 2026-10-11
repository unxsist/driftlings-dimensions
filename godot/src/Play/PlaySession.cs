using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Actors;
using Driftlings.Gfx;
using Driftlings.Sim;
using Driftlings.Terrain;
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
	/** When the results card comes up (0: not waiting for it), and the score it shows. */
	float _resultsAt;
	Score3 _finalScore = null!;

	float _acc;
	/** How fast play runs while aiming (eases to 0.7 and back), and who's been aimed at since when. */
	float _focus = 1, _hoverSince;
	int _hoverWho = -1;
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
	public IReadOnlyList<Input> Log => _log;

	/** The camera's controls (mouse, keys, touch), and what the pointer or finger is aimed at. */
	FreeCam _cam = null!;
	readonly Aim _aim = new();
	/** Where the press that may become a click went down. */
	Vector2 _pressedAt;

	public static PlaySession Attach(Main main, PathLevel level, string name, string hint)
	{
		var s = new PlaySession { Name = "Session", _main = main, _level = level };
		main.AddChild(s);
		s.Sim = new PathSim(level);
		s._start = s.Sim.Snapshot();
		s._junctions = Junctions.Build(main, level);
		main.AddChild(s._planks = new World.Planks());
		var w = main.World;
		s.LayGround(main);
		s._links = LinkProps.Build(main, level, w.HeightAt, Gfx.Quality.Starting() == Gfx.Tier.Low, s._air);
		s._posOf = main.Driftlings.PositionOf;
		s._hints = PathHints.Build(main, level, (x, y, z) => float.IsNaN(w.HeightAt(x, z)) ? y : w.HeightAt(x, z));
		s._markers = LinkMarkers.Build(main, level, w.HeightAt, w.EdgeAt);
		s._mech = Mechanics.Build(main, level, s.Lem, s._air);
		s._state.Level = name;
		s._state.Par = level.ParTime / (float)PathSim.TPS;
		s._state.Quota = level.SaveQuota;
		s._state.Total = level.Driftlings;
		s.FillSkills();
		s._cliff = new bool[level.Nodes.Length];
		foreach (var e in level.Edges)
			if (e.Kind == EdgeKind.Drop && (e.Drop ?? 0) > PathSim.SPLAT_HEIGHT) s._cliff[e.A] = true;
		if (main.Stage.Entrance is { } portal) s._arriveFrom = portal.Core;
		// The first of the shelf's skills in hand.
		if (s._shelf.Count > 0) s._selected = s._shelf[0];
		s._speed = Settings.Current.Gameplay.FastStart ? 2 : 1;
		if (Main.Args.TryGetValue("speed", out var sp)) s._speed = int.Parse(sp);
		s._hud = Hud.Build(main, s._state, hint);
		if (Clean) s._hud.Visible = false;
		s._hud.LetOut += s.LetOut;
		s._hud.Pause += s.TogglePause;
		s._hud.Faster += s.CycleSpeed;
		s._hud.Restart += s.Restart;
		s._hud.Nuke += s.Nuke;
		s._hud.Rewind += s.Rewind;
		s._hud.Home += () =>
		{
			// (An island out of Create for a test goes back to the editor.)
			if (Create.TestRun.Testing) Create.TestRun.Leave(s.GetTree());
			else s.GetTree().ChangeSceneToFile("res://scenes/menu.tscn");
		};
		s._hud.Map += s.BackToLevels;
		s._hud.OpenSettings += s.ShowSettings;
		s.SetUpHud(main.World.Name);
		s._hud.Slower += () => s.SetRate(s.Sim.Rate - 10);
		s._hud.Quicker += () => s.SetRate(s.Sim.Rate + 10);
		s._hud.PickSkill += sk =>
		{
			s._selected = Enum.TryParse<Skill>(sk, true, out var v) ? v : null;
			s._aim.SkillPicked();
		};
		s._cam = new FreeCam(main.Rig, w.GroundAt, new Rect2(2, 2, w.Size.X - 4, w.Size.Z - 4));
		s._cam.Gesture += () => s._hot = null;
		if (main.Stage.Homes.Count > 0) main.Driftlings.ExitHub = main.Stage.Homes[0].tree.Hub;
		// (The first levels tag the portal and home while the Driftlings wait.)
		if (ReadyTags.Early(main.World.Name))
			s._tags = ReadyTags.Build(main, main.Rig.Camera, () => main.Stage.Entrance?.Core, () => main.Stage.Homes.Count > 0 ? main.Stage.Homes[0].tree.Hub : null, level.Driftlings);
		Net.LevelStats.Watch(s);
		return s;
	}

	/** Where the drawn island is solid, for the Driftlings' feet (Terrain/GroundProbe.cs). */
	GroundProbe _probe = null!;
	/** The drawn lines of the links that leave the ground (null: `--airpaths 0`). */
	AirPaths? _air;

	/**
	 * The Driftlings stand on what's drawn (session.ts): the island's ground, with a slab laid under
	 * every bit of a walking path the bake left bare (for good: restarts keep it), and the lines of
	 * the links that leave the ground shaped clear of the rock from it.
	 */
	void LayGround(Main main)
	{
		var w = main.World;
		_probe = new GroundProbe(w);
		if (PathFloor.Enabled)
		{
			var slabs = PathFloor.Of(_level, _probe);
			if (slabs.Count > 0)
			{
				main.Terrain.Update(w.Lay(slabs));
				GD.Print($"[floor] {slabs.Count} slabs under bare paths, at {string.Join(" ", slabs.ConvertAll(b => $"{b.X / 64f:0.#},{b.Y / 64f:0.#},{b.Z / 64f:0.#}"))}");
			}
		}
		var t0 = Time.GetTicksMsec();
		if (AirPaths.Enabled) _air = new AirPaths(_level, _probe);
		GD.Print($"[air] the links that leave the ground shaped in {Time.GetTicksMsec() - t0} ms");
		main.Driftlings.Footing.Probe = _probe;
	}

	void FillSkills()
	{
		_state.Skills.Clear();
		_shelf.Clear();
		foreach (var k in ShelfOrder)
			if (_level.Skills.Has(k))
			{
				_state.Skills.Add((SkillNames[(int)k], Sim.Left(k)));
				_shelf.Add(k);
			}
	}

	void Send(Input inp)
	{
		// (A run being watched plays as it went: nothing of the player's goes into it.)
		if (Watch.Now != null) return;
		Sim.Push(inp);
		_log.Add(inp);
		// Planned while nothing runs: it takes effect now (pause and plan).
		if (_waiting || _paused || Coach?.Holding == true) Handle(Sim.Settle());
	}

	public void LetOut()
	{
		if (!_waiting || Sim.Finished || Coach?.MayLetOut() == false) return;
		_waiting = false;
		_acc = 0;
		if (!Demo)
		{
			Audio.Sound.Me?.Sfx("unpause");
			_main.Stage.Entrance?.Spawn();
		}
		// The level's hint a while longer, if nothing was planned yet (the intro card said it before
		// the island was there to look at); else it goes.
		if (Settings.Current.Gameplay.Hints && _log.Count == 0 && Coach == null && !Demo) _hud.ShowHint(_now, 11);
		else _hud.HideHint();
		// (Once ever, a word on pausing to plan.)
		if (Coach == null && !Demo && !Settings.Scripted && Settings.Current.Gameplay.Hints && !Progress.HasSeen(PauseTip))
		{
			Progress.MarkSeen([PauseTip]);
			_hud.Say(Words.T("ready.tipPause"), _now, 7, after: true);
		}
		Coach?.LetOut();
	}

	const string PauseTip = "tip:pause-to-plan";

	public void TogglePause()
	{
		if (_waiting)
		{
			LetOut();
			return;
		}
		_paused = !_paused;
		Audio.Sound.Me?.Sfx(_paused ? "pause" : "unpause");
	}

	/** The title island: play runs by itself behind the menu, with no HUD and no input. */
	public bool Demo { get; private set; }

	public void StartDemo()
	{
		Demo = true;
		_hud.Visible = false;
		LetOut();
	}

	/** The card that's up (the intro or the pause menu), and whether the settings board is open. */
	Card? _card;
	bool _settingsOpen;

	/** The level's intro card: the Driftlings wait until it's closed. */
	public void ShowIntro(Cards.IntroWords words)
	{
		_card = Cards.Intro(_main, words, () =>
		{
			_card = null;
			Progress.MarkSeen(words.Keys);
			Audio.Sound.Me?.Sfx("uiClick");
			// "Start levels: now" lets them out as the card closes (Settings › Gameplay).
			if (Settings.Current.Gameplay.StartLevels == "now") LetOut();
		}, how: () => ShowHow(_introAt?.Invoke(), null, _card), slot: (c, rows) => _introAt = Teaching.IntroDemos.Mount(c, rows, words.Fresh, Teaching.Teacher.Of(_main)));
	}

	/** Escape, or the window losing focus: pause, with a menu. */
	public void ShowPause()
	{
		if (Demo || _card != null || _settingsOpen || _howOpen || Sim.Finished || _results != null) return;
		var was = _paused;
		_paused = true;
		Audio.Sound.Me?.Sfx("pause");
		void Done(bool resume)
		{
			_card = null;
			_paused = resume ? false : was;
		}
		_card = Cards.Pause(_main,
			resume: () =>
			{
				Done(true);
				Audio.Sound.Me?.Sfx("unpause");
			},
			restart: () =>
			{
				Done(false);
				Restart();
			},
			settings: () =>
			{
				Done(false);
				ShowSettings();
			},
			galaxy: BackToLevels,
			how: () =>
			{
				Done(false);
				ShowHow(null, ShowPause);
			});
	}

	// ─── Teaching (Teach/): How it works, and the first lesson's coach ───
	/** "How it works" is open; the intro card's demo on show (its lesson, for How it works to open at). */
	bool _howOpen;
	Func<string?>? _introAt;
	/** A layer that teaches over the session (the first lesson's coach), and how fast play runs under it. */
	public Teaching.ISessionCoach? Coach;
	public float Pace = 1;
	public bool Waiting => _waiting;
	/** How fast play runs (1, 2 or 4). */
	public int Speed { get => _speed; set => _speed = value; }
	public bool Paused { get => _paused; set => _paused = value; }
	public Skill? Selected { get => _selected; set => _selected = value; }
	public FreeCam Cam => _cam;
	public Aim Aim => _aim;
	public Main Host => _main;

	/** "How it works", over whatever is open (the game pauses under it); `after`: what follows its closing. */
	public void ShowHow(string? at = null, Action? after = null, Card? under = null)
	{
		if (_howOpen || _settingsOpen) return;
		var was = _paused;
		_paused = _howOpen = true;
		Audio.Sound.Me?.Sfx("uiClick");
		Teaching.Library.Open(_main, Teaching.Teacher.Of(_main), at, Lesson.OfLevel(_main.World.Spec).ConvertAll(l => l.Id), () =>
		{
			_howOpen = false;
			_paused = was;
			after?.Invoke();
		}, under);
	}

	/** The settings board, over a paused game. */
	public void ShowSettings()
	{
		if (_settingsOpen) return;
		var was = _paused;
		_paused = true;
		_settingsOpen = true;
		SettingsBoard.Open(_main, () =>
		{
			_settingsOpen = false;
			_paused = was;
		});
	}

	public override void _Notification(int what)
	{
		// The window losing focus pauses with the menu (Settings › Gameplay › Auto-pause).
		if (what == NotificationApplicationFocusOut && Settings.Current.Gameplay.AutoPause && !Settings.Scripted && !_paused && !_waiting) ShowPause();
		// (Edge panning only while the pointer is in a window that has the focus.)
		if (what == NotificationWMMouseExit || what == NotificationApplicationFocusOut) _pointerIn = false;
		else if (what == NotificationWMMouseEnter) _pointerIn = true;
	}

	bool _pointerIn = true;

	public void CycleSpeed()
	{
		if (_waiting)
		{
			LetOut();
			return;
		}
		_speed = _speed == 1 ? 2 : _speed == 2 ? 4 : 1;
		Audio.Sound.Me?.Sfx("uiClick", null, _speed / 2f + 0.5f);
	}

	public void SetRate(int r) => Send(new Input(Sim.Tick, InputKind.Rate, Rate: Math.Clamp(r, 1, 99)));

	public void Nuke()
	{
		if (Sim.Nuked) return;
		if (_waiting)
		{
			_hud.Say(Words.T("ready.notYet"), _now, 1.6f);
			return;
		}
		if (!_nukeArmed)
		{
			_nukeArmed = true;
			_nukeArmedUntil = _now + 2;
			_hud.Say(Words.T("play.nukeAgain"), _now, 1.8f);
			return;
		}
		_nukeArmed = false;
		Audio.Sound.Me?.Sfx("nuke");
		Send(new Input(Sim.Tick, InputKind.Nuke));
	}

	public void Restart() => Restart(1);

	/** Start the level again; `seed`: the sim's (the title island's runs each go their own way). */
	void Restart(long seed)
	{
		var retried = Sim.Tick > RealTry;
		// (A run being watched: the level is the player's own again.)
		Watch.Stop();
		Net.LevelStats.Restarted(this);
		_seed = seed;
		Sim = new PathSim(_level, seed);
		_log.Clear();
		_rewindsLeft = Rewinds;
		_junctions.Clear();
		_main.Driftlings.Reset();
		_planks.Clear();
		_main.Terrain.Update(_main.World.Reset());
		_main.Decor.Grass?.ClearHoles();
		_prev = [];
		_cur = [];
		_swayX = [];
		_swayZ = [];
		// (The first lesson always waits for its coach; "Start levels: now" doesn't wait at all.)
		_waiting = Coach != null || Settings.Current.Gameplay.StartLevels != "now";
		_paused = false;
		_speed = Settings.Current.Gameplay.FastStart ? 2 : 1;
		_acc = 0;
		_sounds.Reset();
		_finishedShown = false;
		_toldTide = false;
		_results?.QueueFree();
		_results = null;
		_resultsAt = 0;
		FillSkills();
		_selected = _shelf.Count > 0 ? _shelf[0] : null;
		// A restart says the level's hint in play (the intro card said it the first time).
		if (Settings.Current.Gameplay.Hints && Coach == null) _hud.ShowHint(_now, 10);
		else _hud.HideHint();
		OfferHow(retried);
	}

	const int Rewinds = 3, RewindTicks = 5 * PathSim.TPS;
	int _rewindsLeft = Rewinds;
	/** Rewound at least once since the level (re)started. */
	public bool Rewound => _rewindsLeft < Rewinds;
	long _seed = 1;
	/** Play being played again quickly (a rewind): no sounds, no bursts, the carves kept for the end. */
	bool _replaying;
	readonly List<(Vector3 at, float r, bool smash)> _replayed = [];

	/**
	 * Five seconds back (play/session.ts rewind): the sim started again and the inputs made before
	 * then played into it (the sim is exact), the island carved as it was by then, in one go.
	 */
	public void Rewind()
	{
		if (Demo || Sim.Finished || Watch.Now != null) return;
		if (_rewindsLeft <= 0)
		{
			_hud.Say(Words.T("play.noRewinds"), _now, 1.6f);
			return;
		}
		if (Sim.Tick < 60 || _waiting)
		{
			_hud.Say(Words.T("play.nothingToRewind"), _now, 1.4f);
			return;
		}
		var target = Math.Max(0, Sim.Tick - RewindTicks);
		_log.RemoveAll(i => i.Tick >= target);
		Sim = new PathSim(_level, _seed);
		foreach (var i in _log) Sim.Push(i);
		_junctions.Clear();
		_main.Driftlings.Reset();
		_planks.Clear();
		_main.Decor.Grass?.ClearHoles();
		var reset = _main.World.Reset();
		_prev = [];
		_cur = [];
		_swayX = [];
		_swayZ = [];
		_replayed.Clear();
		_replaying = _main.Dirt.Muted = true;
		try
		{
			while (Sim.Tick < target) Tick();
		}
		finally
		{
			_replaying = _main.Dirt.Muted = false;
		}
		_main.Terrain.Update(reset);
		if (_replayed.Count > 0) Carve(_replayed);
		_acc = 0;
		_sounds.Reset();
		_rewindsLeft--;
		Audio.Sound.Me?.Sfx("rewind");
		_hud.Banner(Words.T("play.rewound", ("n", _rewindsLeft)));
	}

	/** The sim's events, as the world reacts to them (play/simEvents.ts): carves, planks, bursts. */
	void Handle(List<SimEvent> events)
	{
		if (!Demo && !_replaying) _sounds.Hear(events, Sim, _places ??= new Places(this));
		var dirt = _main.Dirt;
		_brushes.Clear();
		foreach (var ev in events)
		{
			_mech.Handle(ev, Sim);
			if (!Demo && !_replaying) Cheer(ev);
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
					if (!_replaying) _main.Rig.Shake(0.3f);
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
		if (_brushes.Count > 0)
		{
			if (_replaying) _replayed.AddRange(_brushes);
			else Carve(_brushes);
		}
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

	/** What play sounds like (Play/SimSounds.cs), and where things are for it. */
	readonly SimSounds _sounds = new();
	Places? _places;

	sealed class Places(PlaySession s) : SimSounds.IPlaces
	{
		public Vector3 Driftling(int id) => s.Lem(id);
		public Vector3 EdgeMiddle(int edge) => s.Middle(edge);
		public Vector3 EdgeStart(int edge) => V(s.Sim.Level.Edges[edge].Pts[0]);
		public Vector3? Home => s._main.Stage.Homes.Count > 0 ? s._main.Stage.Homes[0].tree.Hub : null;
		public Vector3 At(QVec p) => V(p);
	}

	World.Planks _planks = null!;
	LinkProps _links = null!;
	/** Where Driftling i is drawn (made once: a delegate a frame is garbage). */
	Func<int, Vector3?> _posOf = null!;
	PathHints _hints = null!;
	ReadyTags? _tags;
	LinkMarkers _markers = null!;
	/** The later worlds' mechanics: wind, spirit glass, bounce caps, tides (Mechanics.cs). */
	Mechanics _mech = null!;
	/** How the paths are hinted: Settings › Gameplay › Path hints (`--hints full|subtle|off` for captures). */
	public static PathHintMode HintMode => ModeOf(Main.Args.GetValueOrDefault("hints") ?? Settings.Current.Gameplay.PathHints);
	static readonly int RewindAt = float.TryParse(Main.Args.GetValueOrDefault("rewind-at"), System.Globalization.CultureInfo.InvariantCulture, out var r) ? (int)(r * PathSim.TPS) : 0;
	/** Captures: `--clean` leaves the HUD out (stills for the website). */
	public static readonly bool Clean = Main.Args.ContainsKey("clean");
	/** Captures: `--preview <node>` traces a junction's ways as if pointed at. */
	static readonly int PreviewArg = int.TryParse(Main.Args.GetValueOrDefault("preview"), out var n) ? n : -1;
	static PathHintMode ModeOf(string s) => s switch { "full" => PathHintMode.Full, "off" => PathHintMode.Off, _ => PathHintMode.Subtle };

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
			// (A shaft to stop at the rim of, not ground to walk down into.)
			_probe.AddHole(p, 0.78f);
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
		// Off the ground (a fall, a lift, a climb…): along the link's line as drawn, clear of the
		// rock (AirPaths); on its feet, the sim's line, fitted to the drawn ground as it's drawn
		// (Actors/Footing.cs).
		var p = _air?.Of(Sim, i) ?? V(PathSim.EdgePoint(E, L.S[i]));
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
		p = _mech.Place(Sim, i, p, ref _heading[i]);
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
		using var probe = new Tools.AllocProbe("PlaySession");
		var dt = (float)delta;
		_now += dt;
		if (_nukeArmed && _now > _nukeArmedUntil) _nukeArmed = false;
		var stepping = !_waiting && !_paused && !Sim.Finished && Coach?.Holding != true;
		if (stepping)
		{
			// Aiming at a Driftling that can take the skill in hand slows play a little (the
			// player's choice, Settings › Gameplay), so a finger or a mouse catches it.
			if (_hoverDriftling != _hoverWho)
			{
				_hoverWho = _hoverDriftling;
				_hoverSince = _now;
			}
			var aiming = Settings.Current.Gameplay.AimSlowmo && _selected is { } held && _hoverDriftling >= 0 && _now - _hoverSince > 0.25f && Sim.CanAssign(_hoverDriftling, held);
			_focus += ((aiming ? 0.7f : 1) - _focus) * MathF.Min(1, dt * 5);
			_acc += dt * _speed * _focus * Pace;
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
				Ground = Footing.Of(st, Sim.Level.Edges[L.Edge[i]].Kind),
			});
		}
		AimNow();
		// (Reduced motion: the Driftlings, the props on the links, the hints and the markers hold still.)
		_main.Driftlings.Still = Settings.Current.Access.ReduceMotion;
		_main.Driftlings.Hovered = _hoverDriftling;
		_main.Driftlings.Eye = _main.Rig.Camera.GlobalPosition;
		_main.Driftlings.Update(_poses, _now, dt, stepping ? _speed : 0);
		// The grass parts where their feet are as drawn.
		for (var i = 0; i < _poses.Count; i++)
			if (_poses[i].State is LState.Walk or LState.Guide && _main.Driftlings.PositionOf(i) is { } at) feet.Add(at);
		_main.Decor.Grass?.SetTramplers(feet);
		_links.Update(Sim, dt, _now, _main.Driftlings.Still, _posOf);
		var armed = (_selected == Skill.Guide && Sim.Left(Skill.Guide) > 0) || Sim.PostsWaiting() > 0;
		var toward = _aim.ArrowsToward(_junctions, _main.Rig.Camera);
		var preview = Sim.Finished || _hud.Hovering ? -1 : _hot?.node ?? _junctions.Near(_main.Rig.Camera, toward);
		if (PreviewArg >= 0) preview = PreviewArg;
		_hints.Update(Sim, _paused ? 0 : dt, HintMode, _main.Driftlings.Still, preview, _hot?.edge ?? -1, armed, _main.Rig.Zoom);
		_markers.Update(Sim, _main.Rig.Camera, dt, _main.Driftlings.Still, _now);
		MarkerTip();
		_mech.Update(Sim, dt, _now, Ui.Settings.Current.Access.ReduceMotion, _poses);
		// (The hints' chevrons show what the junctions' default cues do, and more: one or the other.)
		_junctions.Cues = HintMode == PathHintMode.Off && Settings.Current.Gameplay.ShowDefaults;
		_junctions.Update(_main.Rig.Camera, toward, GuideArmed && !Sim.Finished, _hot ?? Coach?.HotArrow, _now, dt);
		if (!Demo) _cam.Update(dt, _aim.TouchMode || !_pointerIn ? null : _aim.Pointer);

		// (Captures: `--rewind-at <seconds>` rewinds once, then.)
		if (RewindAt > 0 && Sim.Tick >= RewindAt && _rewindsLeft == Rewinds) Rewind();
		_state.Seconds = Sim.Tick / (float)PathSim.TPS;
		_state.Rewinds = _rewindsLeft;
		_state.Saved = Sim.Stats.Saved;
		_state.Out = Sim.Stats.Spawned;
		_state.Rate = Sim.Rate;
		_state.Speed = _speed;
		_state.Paused = _paused;
		_state.Waiting = _waiting;
		_state.Picked = _selected is { } picked ? SkillNames[(int)picked] : "";
		for (var k = 0; k < _shelf.Count; k++) _state.Skills[k] = (_state.Skills[k].skill, Sim.Left(_shelf[k]));
		FrameHud(dt);
		_hud.Refresh(_state, _now);
		_tags?.Frame(!Clean && _waiting && !Demo && Coach == null && _card == null && !_settingsOpen && !_howOpen && Settings.Current.Gameplay.Hints);
		Coach?.Frame(_now, dt);

		// The title island starts again once nearly everyone's home (or it's over), a new run each time.
		if (Demo && (Sim.Finished || Sim.Stats.Saved >= _level.Driftlings - 2))
		{
			Restart(1 + (long)GD.Randi() % 1000);
			LetOut();
		}
		else if (Sim.Finished && !_finishedShown)
		{
			_finishedShown = true;
			var won = Sim.Stats.Saved >= _level.SaveQuota;
			Audio.Sound.Me?.Stinger(won ? "win" : "lose");
			if (won && _main.Stage.Homes.Count > 0) _main.Dirt.Burst(_main.Stage.Homes[0].tree.Hub + new Vector3(0, 1.2f, 0), 80, 1.3f, new Color(1.0f, 0.8f, 0.45f));
			if (Coach?.Finish(won) == true) return;
			var score = Scoring.Score(_level, Sim.Stats, Sim.Tick, Sim.Skills);
			GD.Print($"[play] finished at tick {Sim.Tick}: {Sim.Stats.Saved} home, score {score.Total}, {score.Stars} stars, hash {Sim.Hash()}");
			Create.TestRun.Finished(_level, Sim, _log, score);
			_finalScore = score;
			// (The card waits a moment: a win's burst at home first, a loss's a little less.)
			_resultsAt = _now + (Settings.Scripted ? 0 : won ? 1.8f : 0.9f);
		}
		if (_resultsAt > 0 && _now >= _resultsAt && _results == null && Sim.Finished)
		{
			_resultsAt = 0;
			var score = _finalScore;
			var how = !score.Passed && Lesson.OfLevel(_main.World.Spec).Count > 0 ? () => ShowHow() : (Action?)null;
			var leave = Create.TestRun.Testing ? Words.T("results.backToEditing") : Hub.Island.TextOf(_main.World.Name) != null ? Words.T("menu.community") : null;
			_results = ResultsCard.Show(_main, score, _level, Sim.Tick, how, leave);
			_results.Again += Restart;
			_results.Levels += BackToLevels;
		}
	}

	/**
	 * The guide in hand, with one left or one standing somewhere (a signpost, a guide) to move:
	 * junctions open their arrows (play/session.ts armedForJunctions).
	 */
	bool GuideArmed => _selected == Skill.Guide && (Sim.Left(Skill.Guide) > 0 || Sim.PostsWaiting() > 0 || AnyGuideStanding());

	bool AnyGuideStanding()
	{
		foreach (var n in _junctions.Nodes) if (Sim.GuideAt(n) >= 0) return true;
		return false;
	}

	/**
	 * This frame's aim (play/aim.ts frame()): the junction arrow or Driftling a click would go to.
	 * A finger only aims while it's down; a mouse wherever it hovers.
	 */
	void AimNow()
	{
		var cam = _main.Rig.Camera;
		if (_hud.Hovering || _cam.Dragging || _cam.TwoFingers || (_aim.TouchMode && !Godot.Input.IsMouseButtonPressed(MouseButton.Left)))
		{
			_hot = null;
			_hoverDriftling = -1;
			return;
		}
		_hot = _junctions.Pick(cam, _aim.Pointer, GuideArmed);
		_hoverDriftling = _hot != null ? -1 : _aim.Pick(Sim, _poses, cam, _selected, _hoverDriftling);
	}

	/** Follow the Driftling under the pointer, or look at the spot on the ground (a double-click or double-tap). */
	void LookThere()
	{
		var cam = _main.Rig.Camera;
		var i = _aim.Pick(Sim, _poses, cam, null, -1);
		if (i < 0)
		{
			if (_main.World.RayGround(cam.ProjectRayOrigin(_aim.Pointer), cam.ProjectRayNormal(_aim.Pointer)) is { } g) _cam.CentreOn(g);
			return;
		}
		_cam.Follow = () => i < _poses.Count && _poses[i].Shown ? _poses[i].Pos + new Vector3(0, 0.4f, 0) : null;
		_main.Rig.ZoomGoal = MathF.Max(_main.Rig.ZoomGoal, 0.7f);
	}

	Vector3? GroundUnder(Vector2 at) => _main.World.RayGround(_main.Rig.Camera.ProjectRayOrigin(at), _main.Rig.Camera.ProjectRayNormal(at));

	public override void _UnhandledInput(InputEvent e)
	{
		if (Demo) return;
		// Two fingers: pinch, pan and twist (the camera's); one finger arrives as an emulated mouse.
		if (_cam.Touch(e)) return;
		if (e is InputEventMouseMotion mm)
		{
			_pointerIn = true;
			_aim.Pointer = mm.Position;
			if (mm.Device != InputEvent.DeviceIdEmulation) _aim.TouchMode = false;
			if (_cam.PointerMove(mm.Position, mm.ShiftPressed, mm.AltPressed) && _spaceDown) _spaceDragged = true;
		}
		else if (e is InputEventMouseButton mb)
		{
			var touch = mb.Device == InputEvent.DeviceIdEmulation;
			switch (mb.ButtonIndex)
			{
				case MouseButton.WheelUp or MouseButton.WheelDown when mb.Pressed:
					_cam.Wheel(0, (mb.ButtonIndex == MouseButton.WheelUp ? -100 : 100) * (mb.Factor > 0 ? mb.Factor : 1), GroundUnder(mb.Position));
					return;
				case MouseButton.WheelLeft or MouseButton.WheelRight when mb.Pressed:
					_cam.Wheel((mb.ButtonIndex == MouseButton.WheelLeft ? -100 : 100) * (mb.Factor > 0 ? mb.Factor : 1), 0, null);
					return;
				case MouseButton.WheelUp or MouseButton.WheelDown or MouseButton.WheelLeft or MouseButton.WheelRight:
					return;
			}
			if (mb.Pressed)
			{
				_aim.Pointer = mb.Position;
				if (touch)
				{
					// No hover on a touch screen: aim where the finger lands; near a junction with the
					// guide in hand, the first tap opens its arrows and the next picks a way.
					if (_aim.FingerDown(mb.Position, _junctions, _main.Rig.Camera, _main.Rig.Zoom, GuideArmed)) Audio.Sound.Me?.Sfx("uiClick", null, 1.2f);
					AimNow();
				}
				else _aim.TouchMode = false;
				if (mb.DoubleClick && mb.ButtonIndex == MouseButton.Left && !touch) LookThere();
				_cam.PointerDown(mb.Position, mb.ButtonIndex, touch);
				_pressedAt = mb.Position;
			}
			else if (_cam.PointerUp() == MouseButton.Left)
			{
				Click(_pressedAt);
				// Two quick taps in one spot: the same as a double-click.
				if (touch && _aim.Tapped(mb.Position)) LookThere();
			}
		}
		else if (e is InputEventMagnifyGesture mg) _cam.Magnify(mg.Factor, GroundUnder(mg.Position));
		else if (e is InputEventPanGesture pg) _cam.Wheel(pg.Delta.X * 20, pg.Delta.Y * 20, GroundUnder(pg.Position));
		else if (e is InputEventKey key)
		{
			// (Under a card, the settings or How it works, the keys are theirs; Ctrl and Cmd are the system's.)
			if (_card != null || _settingsOpen || _howOpen || _results != null || key.CtrlPressed || key.MetaPressed) return;
			// Space pauses as it comes up, unless it was held to pan.
			if (key.Keycode == Key.Space)
			{
				if (key.Echo) return;
				if (key.Pressed) (_spaceDown, _spaceDragged) = (true, false);
				else if (_spaceDown)
				{
					_spaceDown = false;
					if (!_spaceDragged) TogglePause();
				}
				return;
			}
			if (key is not { Pressed: true, Echo: false } k) return;
			// H steps through the path hints; the rest as Settings › Controls has them.
			if (k.Keycode == Key.H)
			{
				Settings.Update(s => s.Gameplay.PathHints = HintMode switch { PathHintMode.Subtle => "full", PathHintMode.Full => "off", _ => "subtle" });
				return;
			}
			switch (Settings.ActionOf(k.Keycode))
			{
				case "pause": TogglePause(); break;
				case "speed": CycleSpeed(); break;
				case "restart": Restart(); break;
				case "nuke": Nuke(); break;
				case "rewind": Rewind(); break;
				case "rateDown": SetRate(Sim.Rate - 10); break;
				case "rateUp": SetRate(Sim.Rate + 10); break;
				case { Length: 6 } a when a.StartsWith("skill", StringComparison.Ordinal):
					var idx = a[5] - '1';
					if (idx >= 0 && idx < _shelf.Count)
					{
						_selected = _shelf[idx];
						_aim.SkillPicked();
						Audio.Sound.Me?.Sfx("uiClick");
					}
					break;
			}
		}
	}

	/** Space is down, and whether it's been held to pan (then it doesn't pause). */
	bool _spaceDown, _spaceDragged;

	/** Do what a click here does (session.ts act()). */
	public void Click(Vector2 at)
	{
		if (_results != null) return;
		if (_junctions.Pick(_main.Rig.Camera, at, GuideArmed) is { } t)
		{
			if (Coach?.Allow(new(t.edge < 0 ? Teaching.TargetKind.Post : Teaching.TargetKind.Arrow, t.node, t.edge)) == false) return;
			Send(t.edge < 0 ? new Input(Sim.Tick, InputKind.Unpost, Node: t.node) : Input.Post(Sim.Tick, t.node, t.edge));
			Audio.Sound.Me?.Sfx(t.edge < 0 ? "uiBack" : "signpost");
			return;
		}
		_aim.Pointer = at;
		var i = _aim.Pick(Sim, _poses, _main.Rig.Camera, _selected, _hoverDriftling);
		// A link's marker, when no Driftling is nearer: how that skill or mechanic works (a long
		// drop: Cliffs, unless the level has the umbrella that lands it).
		if (i < 0 && Coach == null && _markers.Pick(_main.Rig.Camera, at) is >= 0 and var mi)
		{
			var (thing, danger) = _markers.ThingAt(mi);
			if (danger && !Lesson.OfLevel(_main.World.Spec).Exists(l => l.Thing == thing)) thing = "drop";
			ShowHow(Lesson.Of(thing).Id);
			return;
		}
		if (i < 0 || Coach?.Allow(new(Teaching.TargetKind.Driftling, Driftling: i)) == false) return;
		// Clicking a guide lets it go (back into the crowd, the way it points), unless the skill in hand is for it.
		if (Sim.Lem.State[i] == (byte)LState.Guide && (_selected is null or Skill.Guide || !Sim.CanAssign(i, _selected.Value)))
		{
			Send(Input.Release(Sim.Tick, i));
			return;
		}
		if (_selected is { } sk && Sim.CanAssign(i, sk)) Send(Input.Assign(Sim.Tick, i, sk));
		else Audio.Sound.Me?.Sfx("uiBack");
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

	void BackToLevels()
	{
		if (Create.TestRun.Testing) Create.TestRun.Leave(GetTree());
		else Hub.Island.Back(GetTree());
	}

	/** Play a level's own solution (for captures and checks): its inputs, as the server would. */
	public void PlaySolution(IEnumerable<Input> inputs)
	{
		foreach (var inp in inputs) Send(inp);
		LetOut();
	}
}
