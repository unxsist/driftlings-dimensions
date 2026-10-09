using System;
using Godot;

namespace Driftlings.Net;

/**
 * A level's play statistics (apps/game/src/v2/play/stats.ts): started, started again, finished
 * (stars and game time), or left mid-run. Campaign levels and community islands only. Times are
 * game time, in whole seconds. It rides along under the play session, so leaving the level (to the
 * galaxy, the menu, or closing the game) says "quit" if the run was under way.
 */
public partial class LevelStats : Node
{
	string _level = "";
	Play.PlaySession _session = null!;
	bool _quitSaid;

	static int Secs(int ticks) => (int)Math.Round(ticks / 60.0);

	/** Watch a session that's just begun (it says "start"). */
	public static void Watch(Play.PlaySession s)
	{
		var key = Hub.Island.KeyOf(s.GetParentOrNull<Main>()?.World?.Name);
		if (key == null) return;
		s.AddChild(new LevelStats { Name = "LevelStats", _level = key, _session = s });
		Telemetry.Track(new StatEvent { K = "start", T = Telemetry.Now, Level = key });
	}

	static LevelStats? Of(Play.PlaySession s) => s.GetNodeOrNull<LevelStats>("LevelStats");

	/** The level starts again (mid-run, or after the end): call before the old run goes. */
	public static void Restarted(Play.PlaySession s)
	{
		if (Of(s) is not { } w) return;
		w._quitSaid = false;
		Telemetry.Track(new StatEvent { K = "restart", T = Telemetry.Now, Level = w._level, Secs = Secs(s.Sim.Tick) });
	}

	/** The run ended (not the level's own solution). */
	public static void Finished(Play.PlaySession s, bool passed, int stars, int ticks)
	{
		if (Of(s) is not { } w) return;
		Telemetry.Track(new StatEvent { K = "finish", T = Telemetry.Now, Level = w._level, Passed = passed, Stars = passed ? stars : 0, Secs = Secs(ticks) });
	}

	/** Left mid-run (said once). */
	void Quit()
	{
		var sim = IsInstanceValid(_session) ? _session.Sim : null;
		if (_quitSaid || sim == null || sim.Finished || sim.Tick == 0) return;
		_quitSaid = true;
		Telemetry.Track(new StatEvent { K = "quit", T = Telemetry.Now, Level = _level, Secs = Secs(sim.Tick) });
	}

	public override void _ExitTree() => Quit();

	public override void _Notification(int what)
	{
		if (what == NotificationWMCloseRequest) Quit();
	}
}
