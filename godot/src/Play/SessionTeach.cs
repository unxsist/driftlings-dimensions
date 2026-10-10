using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Play;

/**
 * Teaching where it helps, in play (apps/game/src/v2/play/session.ts offerHow and paths): the
 * "How it works" chip for someone stuck, and the name of the link marker pointed at, by it.
 */
public partial class PlaySession
{
	/** A try counts as a real one after this long in play (session.ts: ten seconds). */
	const int RealTry = 10 * Driftlings.Sim.PathSim.TPS;
	/** "Stuck? Here's how it works" has been said (once a visit). */
	bool _toldStuck;
	/** The marker the tip is for, and its words (made when it changes, never every frame). */
	int _tipFor = -1;
	string? _tipName, _tipSub, _tipLocale;
	bool _tipDanger, _tipTouch;

	/** Where link marker i's badge tops out (captures point at it), or null past the last. */
	public Vector3? MarkerTop(int i) => _markers.Count > i ? _markers.TopOf(i) : null;

	/** Say something in the hint pill for a while (a run being watched, say). */
	public void Tell(string text, float seconds) => _hud.Say(text, _now, seconds);

	/**
	 * The shelf's "How it works" chip: after a restart from a real try, the level's last two
	 * lessons (with a nudge, and once a visit a line saying so). Never more than that: it's there,
	 * not in the way. (The first lesson's coach does the teaching there.)
	 */
	void OfferHow(bool retried)
	{
		if (Demo || Coach != null || !retried || !Settings.Current.Gameplay.Hints)
		{
			_hud.SetHow(null);
			return;
		}
		var all = Lesson.OfLevel(_main.World.Spec);
		var items = new List<Lesson>();
		for (var k = all.Count - 1; k >= 0 && items.Count < 2; k--) items.Add(all[k]);
		_hud.SetHow(items, k => ShowHow(items[k].Id));
		if (items.Count == 0) return;
		_hud.NudgeHow();
		if (_toldStuck) return;
		_toldStuck = true;
		_hud.Say(Words.T("how.stuck"), _now, 5, after: true);
	}

	/** The tip over the marker the mouse is on (a mouse only: a finger opens the marker instead). */
	void MarkerTip()
	{
		var i = -1;
		if (!Demo && Coach == null && !Clean && HintMode != PathHintMode.Off && !_aim.TouchMode && _hot == null && _hoverDriftling < 0 && !_hud.Hovering && !_cam.Dragging
			&& _card == null && !_settingsOpen && !_howOpen && _results == null)
			i = _markers.Pick(_main.Rig.Camera, _aim.Pointer);
		if (i < 0)
		{
			_hud.MarkerTip(null);
			_tipFor = -1;
			return;
		}
		if (i != _tipFor || !ReferenceEquals(_tipLocale, Words.Locale) || _tipTouch != Words.Touch)
		{
			(_tipFor, _tipLocale, _tipTouch) = (i, Words.Locale, Words.Touch);
			var (thing, danger) = _markers.ThingAt(i);
			_tipDanger = danger;
			// (A drop too high to land: the fall, unless the level has the umbrella that lands it.)
			_tipName = danger ? Lesson.Of("drop").Name : Lesson.Of(thing).Name;
			_tipSub = danger ? Words.T("how.fall") : Words.T("how.marker");
		}
		_hud.MarkerTip(_main.Rig.Camera.UnprojectPosition(_markers.TopOf(i)), _tipName, _tipSub, _tipDanger);
	}
}
