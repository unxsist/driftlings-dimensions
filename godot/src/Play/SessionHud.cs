using System;
using Driftlings.Actors;
using Driftlings.Sim;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Play;

/**
 * What the HUD says over a level in play (apps/game/src/v2/play/hudFrame.ts, and the banners of
 * play/simEvents.ts): the line above the shelf saying what a click will do or why it can't (and,
 * for a moment after picking a skill, how to use it), the badge over the Driftling a click goes
 * to, the skill trailing the mouse, the hover ring in the skill's colour, the bombs' countdowns
 * and what each Driftling carries, and the cheers and warnings play brings.
 */
public partial class PlaySession
{
	/** The shelf's order (hud/lanternHud.ts ORDER), as skills. */
	static readonly Skill[] ShelfOrder = [Skill.Guide, Skill.Builder, Skill.Basher, Skill.Digger, Skill.Floater, Skill.Bomber, Skill.Climber, Skill.Wisp, Skill.Lantern, Skill.Prism, Skill.Kite, Skill.Raft];
	/** Each skill's place in Hud.Order (the badges' textures), by skill. */
	static readonly int[] PlaceOf = MakePlaces();
	static int[] MakePlaces()
	{
		var p = new int[ShelfOrder.Length];
		for (var k = 0; k < ShelfOrder.Length; k++) p[(int)ShelfOrder[k]] = k;
		return p;
	}
	/** "three in a row!" to "ten in a row!" */
	static readonly string[] ChainKeys = ["play.chain3", "play.chain4", "play.chain5", "play.chain6", "play.chain7", "play.chain8", "play.chain9", "play.chain10"];
	/** How many of the campaign's first levels speak of par as a star to aim for (play/texts.ts SOFT_PAR_LEVELS). */
	const int SoftParLevels = 5;
	static readonly Color RingNo = new("#e0685a");

	/** What the line above the shelf says (play/hudFrame.ts guidance). */
	enum Say { None, LetGo, PullUp, NoGuides, PointHere, PlantHere, Repoint, Arrow, LetThisGo, NoneLeft, Already, Busy, Guided, Reach, What, Intro }

	/** The line said last, and its words (made again only when what it says changes). */
	(Say say, Skill skill, int n, bool touch, string locale) _said = (Say.None, Skill.Guide, 0, false, "");
	string? _saidText;
	/** The tide's rule has been told (once a run). */
	bool _toldTide;

	/** The HUD's words for this level (`key`: its file): par as the sign speaks of it, the shelf's "?", a language changed. */
	void SetUpHud(string key)
	{
		// (The first lesson says nothing of par: it's a lesson. The Meadow's first levels: a star to aim for.)
		var at = Array.IndexOf(Levels.Campaign.CAMPAIGN3, key);
		_state.ParWords = key == Teaching.Prologue.File ? ParWords.None : at >= 0 && at < SoftParLevels ? ParWords.Star : ParWords.Par;
		_hud.SkillInfo += sk => ShowHow(sk);
		Words.Changed += Retitle;
		TreeExiting += () => Words.Changed -= Retitle;
	}

	/** The level's name and hint in the language now in use. */
	void Retitle()
	{
		var w = _main.World;
		_state.Level = Words.LevelName(w.Name, w.Spec.Name);
		_hud.Retitle(Words.LevelHint(w.Name, w.Spec.Hint ?? ""));
		_said = default;
	}

	/** This frame's line, and how it reads: 1 what the click will do, -1 why it can't, 0 a how-to. */
	(Say say, int n, int tone) Guidance()
	{
		if (_selected is not { } sel || Sim.Finished) return (Say.None, 0, 0);
		var cam = _main.Rig.Camera;
		var guiding = sel == Skill.Guide;
		var near = guiding && !_cam.Dragging ? _aim.HoldJunction >= 0 ? _aim.HoldJunction : _aim.TouchMode ? _aim.TouchJunction : _junctions.Near(cam, _aim.Pointer) : -1;
		if (near >= 0)
		{
			var guide = Sim.GuideAt(near);
			var has = guide >= 0 || Sim.Posts[near] >= 0;
			if (_hot is { edge: < 0 }) return (guide >= 0 ? Say.LetGo : Say.PullUp, 0, 1);
			if (!has && Sim.Left(Skill.Guide) <= 0) return (Say.NoGuides, 0, -1);
			if (_hot != null) return (has ? Say.PointHere : Say.PlantHere, 0, 1);
			return (has ? Say.Repoint : Say.Arrow, 0, 0);
		}
		if (_hoverDriftling >= 0)
		{
			var i = _hoverDriftling;
			if (guiding && Sim.Lem.State[i] == (byte)LState.Guide) return (Say.LetThisGo, 0, 1);
			return Sim.WhyNot(i, sel) switch
			{
				null => (Say.What, 0, 1),
				AssignBlock.NoneLeft => (Say.NoneLeft, 0, -1),
				AssignBlock.Already => (Say.Already, 0, -1),
				AssignBlock.Busy => (Say.Busy, 0, -1),
				AssignBlock.Guided => (Say.Guided, 0, -1),
				_ => (Say.Reach, 0, -1),
			};
		}
		if (Time.GetTicksMsec() / 1000.0 - _aim.PickedAt < 2.6) return (Say.Intro, Sim.Left(sel), 0);
		return (Say.None, 0, 0);
	}

	/** The words of a line (made when it changes, never every frame). */
	static string? Line(Say say, Skill skill, int n)
	{
		var name = Hud.Order[PlaceOf[(int)skill]];
		return say switch
		{
			Say.LetGo => Words.T("aim.letGo"),
			Say.PullUp => Words.T("aim.pullUp"),
			Say.NoGuides => Words.T("aim.noGuides"),
			Say.PointHere => Words.T("aim.pointHere"),
			Say.PlantHere => Words.T("aim.plantHere"),
			Say.Repoint => Words.T("aim.repoint"),
			Say.Arrow => Words.T("aim.arrow"),
			Say.LetThisGo => Words.T("aim.letThisGo"),
			Say.NoneLeft => Words.T($"skill.{name}.noneLeft"),
			Say.Already => Words.T("aim.already"),
			Say.Busy => Words.T("aim.busy"),
			Say.Guided => Words.T("aim.guided"),
			Say.Reach => Words.T("aim.reach"),
			Say.What => Words.T($"skill.{name}.what"),
			Say.Intro => $"{Words.T($"skill.{name}.intro")} · {Words.T("aim.left", ("n", n))}",
			_ => null,
		};
	}

	/**
	 * The HUD's frame (play/hudFrame.ts syncHud and markers): the line, the ring, the badges over
	 * the target and at the cursor, the fuses and what each carries, and the counts.
	 */
	void FrameHud(float dt)
	{
		_state.Lost = Sim.Stats.Dead;
		_state.NukeArmed = _nukeArmed;
		var marks = _hud.Marks;
		var view = _main.Driftlings;
		// (Nothing over the world while a card's up or the level's over.)
		if (Demo || _card != null || _settingsOpen || _howOpen || _results != null)
		{
			marks.Clear();
			_hud.Status(null, 0);
			view.RingColour = DriftlingView.RingIdle;
			return;
		}
		var (say, n, tone) = Guidance();
		var sel = _selected ?? Skill.Guide;
		if (say != _said.say || sel != _said.skill || n != _said.n || Words.Touch != _said.touch || !ReferenceEquals(Words.Locale, _said.locale))
		{
			_said = (say, sel, n, Words.Touch, Words.Locale);
			_saidText = Line(say, sel, n);
		}
		_hud.Status(_saidText, tone);
		var ok = tone >= 0;
		var hc = Settings.Current.Access.HighContrast;
		var hovered = _hoverDriftling;
		view.RingColour = hovered >= 0 && _selected is { } held ? ok ? hc ? Colors.White : Hud.ColourOf(Hud.Order[PlaceOf[(int)held]]) : RingNo : DriftlingView.RingIdle;
		view.RingSize = hc ? 1.35f : 1;
		var cam = _main.Rig.Camera;
		Vector2? over = null;
		if (hovered >= 0 && _selected != null && hovered < _poses.Count)
		{
			var head = _poses[hovered].Pos + new Vector3(0, 1.55f, 0);
			if (!cam.IsPositionBehind(head)) over = cam.UnprojectPosition(head);
		}
		marks.Target(over, _selected is { } t ? PlaceOf[(int)t] : -1, ok);
		// The skill in hand follows the mouse (a finger has no cursor), not over an arrow or the HUD.
		var cursor = _aim.TouchMode || _cam.Dragging || _hud.Hovering || _hot != null || _selected is not { } c ? -1 : PlaceOf[(int)c];
		marks.Cursor(_aim.Pointer, cursor, hovered >= 0 && !ok);
		// Over each Driftling: its bomb's countdown, and small badges of what it carries.
		marks.Begin(dt);
		var L = Sim.Lem;
		for (var i = 0; i < Sim.Stats.Spawned && i < _poses.Count; i++)
		{
			var st = (LState)L.State[i];
			if (st is LState.Dead or LState.Saved or LState.Exiting || !_poses[i].Shown) continue;
			int b0 = -1, b1 = -1, b2 = -1, b3 = -1;
			void Badge(int place)
			{
				if (b0 < 0) b0 = place;
				else if (b1 < 0) b1 = place;
				else if (b2 < 0) b2 = place;
				else b3 = place;
			}
			var kit = (Kit)L.Kit[i];
			if (kit != Kit.None) Badge(PlaceOf[(int)(kit switch { Kit.Builder => Skill.Builder, Kit.Basher => Skill.Basher, Kit.Digger => Skill.Digger, _ => Skill.Prism })]);
			if ((L.Flags[i] & PathSim.FLAG_FLOATER) != 0) Badge(PlaceOf[(int)Skill.Floater]);
			if ((L.Flags[i] & PathSim.FLAG_CLIMBER) != 0) Badge(PlaceOf[(int)Skill.Climber]);
			if ((L.Flags[i] & PathSim.FLAG_WISP) != 0) Badge(PlaceOf[(int)Skill.Wisp]);
			var fuse = L.Fuse[i] >= 0 ? (L.Fuse[i] + PathSim.TPS - 1) / PathSim.TPS : 0;
			if (b0 < 0 && fuse == 0) continue;
			var top = _poses[i].Pos + new Vector3(0, 1.25f, 0);
			if (cam.IsPositionBehind(top)) continue;
			marks.Add(i, cam.UnprojectPosition(top), fuse, b0, b1, b2, b3);
		}
		marks.End();
	}

	/** The cheers and warnings an event brings (play/simEvents.ts): never while a rewind replays, nor on the title island. */
	void Cheer(SimEvent ev)
	{
		switch (ev)
		{
			case SavedEvent when _sounds.Chain >= 3:
				_hud.Banner(Words.T(ChainKeys[Math.Min(10, _sounds.Chain) - 3]));
				break;
			case ExplodeEvent x when x.Opened.Length > 0:
				_hud.Banner(Words.T("play.heroBlast"));
				break;
			case CollectEvent:
				_hud.Banner(Words.T("play.treasure"));
				break;
			case LitEvent:
				_hud.Banner(Words.T("play.spiritWakes"));
				break;
			case CrackEvent { Left: 0 }:
				// An old plank's last crossing.
				_hud.Say(Words.T("play.lastCrossing"), _now, 2.6f);
				break;
			// The first Driftling stopped by high water (not just queueing at low), or washed off:
			// the tide's rule, once the level's own hint has had its say.
			case WaitEvent w when !_toldTide && Sim.Flooded(w.Edge):
			case WashEvent when !_toldTide:
				_toldTide = true;
				_hud.Say(Words.T("play.tideIn"), _now, 3.6f, after: true);
				break;
		}
	}
}
