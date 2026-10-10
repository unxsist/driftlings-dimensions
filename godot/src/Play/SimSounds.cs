using System;
using System.Collections.Generic;
using Driftlings.Audio;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Play;

/**
 * What play sounds like (apps/game/src/v2/play/simEvents.ts, its audio): each sim event's sound,
 * placed where it happens, and the Driftlings' voices (a "hup" setting out, a "yay" home, an
 * "oh no" falling). Driftlings coming home one after another ring a little higher each time.
 */
public sealed class SimSounds
{
	/** Where things are in the world, from the session. */
	public interface IPlaces
	{
		Vector3 Driftling(int id);
		Vector3 EdgeMiddle(int edge);
		Vector3 EdgeStart(int edge);
		Vector3? Home { get; }
		Vector3 At(QVec p);
	}

	int _chain, _lastExit = -1000;
	/** How many came home in a quick run just now (for the HUD's cheer). */
	public int Chain => _chain;

	/** A new run (a restart, a rewind): the chain starts over. */
	public void Reset() => (_chain, _lastExit) = (0, -1000);

	/** One more home: a quick run goes on (play going back, a restart or a rewind, starts one afresh). */
	void Count(SavedEvent e)
	{
		_chain = e.Tick >= _lastExit && e.Tick - _lastExit <= 40 ? _chain + 1 : 1;
		_lastExit = e.Tick;
	}

	public void Hear(List<SimEvent> events, PathSim sim, IPlaces at)
	{
		var s = Sound.Me;
		if (s == null)
		{
			// (Silent, the run is still counted for the cheer.)
			foreach (var ev in events) if (ev is SavedEvent saved) Count(saved);
			return;
		}
		foreach (var ev in events)
			switch (ev)
			{
				case SpawnEvent e:
					if (e.Id == 0) s.Sfx("spawnDoor");
					s.Voice(e.Id % 3 == 0 ? "letsgo" : "hup", at.Driftling(e.Id), e.Id);
					break;
				case LandEvent e when sim.Tick < 400 || sim.Lem.Vel[e.Id] == 0:
					s.Sfx("collectGem", at.Driftling(e.Id) + new Vector3(0, 0.5f, 0), 1.6f);
					break;
				case SavedEvent e:
					Count(e);
					s.Sfx("exitSaved", at.Home, 1 + Math.Min(10, _chain - 1) * 0.06f);
					if (e.Id % 3 == 0) s.Voice("yay", at.Home, e.Id);
					break;
				case DeathEvent e:
					if (e.Cause != Cause.Exploded) s.Sfx("splatPoof", at.Driftling(e.Id));
					s.Voice("ohno", at.Driftling(e.Id), e.Id);
					break;
				case AssignEvent e:
					s.Sfx("assign", at.Driftling(e.Id));
					if (e.Skill == Skill.Raft) s.Sfx("raft", at.Driftling(e.Id));
					break;
				case GuideEvent e:
					s.Sfx("signpost", at.Driftling(e.Id));
					break;
				case ReleaseEvent e:
					s.Sfx("blockerPlant", at.Driftling(e.Id), 1.3f);
					break;
				case WorkEvent e:
					s.Sfx(e.Kind == EdgeKind.Bridge ? "brick" : e.Kind == EdgeKind.Tunnel ? "bash" : "dig", at.At(e.Pos));
					break;
				case OpenEvent e:
					s.Sfx("collectGolden", at.EdgeMiddle(e.Edge), 1.1f);
					break;
				case ExplodeEvent e:
					s.Sfx("explode", at.At(e.Pos));
					break;
				case CollectEvent:
					s.Stinger("secret");
					break;
				case BounceEvent e:
					s.Sfx("land", at.Driftling(e.Id), 1.7f);
					break;
				case LitEvent e:
					s.Sfx("collectGolden", at.EdgeMiddle(e.Edge), 1.4f);
					break;
				case CrackEvent e:
					s.Sfx("brick", at.Driftling(e.By), 0.45f + e.Left * 0.08f, 0.6f);
					break;
				case CrumbleEvent e:
					s.Sfx("bash", at.EdgeMiddle(e.Edge), 0.6f);
					break;
				case GateEvent e:
					s.Sfx(e.Open ? "signpost" : "uiBack", at.EdgeStart(e.Edge), e.Open ? 1.2f : 0.8f);
					break;
				case RideEvent e:
					s.Sfx("brick", at.Driftling(e.Id), 0.6f);
					break;
				case GlideEvent e:
					s.Sfx("gravityFlip", at.Driftling(e.Id), 0.8f);
					break;
				case LiftEvent e:
					s.Sfx("gravityFlip", at.Driftling(e.Id), 1.3f);
					break;
				case PrismEvent e:
					s.Sfx("collectGem", at.Driftling(e.By), 1.2f);
					break;
				case LightEvent e when sim.Tick > 1 && e.Beams.Length > 0:
					s.Sfx("perspectiveAlign", null, 1, 0.8f);
					break;
				case DoorEvent e:
					s.Sfx("shift", at.EdgeMiddle(e.Edge), e.Open ? 1 : 0.7f);
					break;
				case WarpEvent e:
					s.Sfx("teleport", at.Driftling(e.Id), 0.8f);
					break;
				case SoarEvent e:
					s.Sfx("gravityFlip", at.Driftling(e.Id), 1.15f);
					s.Voice("wheee", at.Driftling(e.Id), e.Id);
					break;
				case TideEvent e:
					s.Sfx(e.High ? "tideIn" : "tideOut", at.EdgeMiddle(e.Edge));
					break;
				case WaitEvent e when e.Id % 4 == 0:
					s.Voice("hmm", at.Driftling(e.Id), e.Id);
					break;
				case WashEvent e:
					s.Sfx("splash", at.Driftling(e.Id));
					s.Voice("wheee", at.Driftling(e.Id), e.Id);
					break;
				case PaddleEvent e:
					s.Sfx("paddle", at.Driftling(e.Id));
					break;
				case AshoreEvent e:
					s.Sfx("land", at.Driftling(e.Id), 0.9f, 0.7f);
					break;
			}
	}
}
