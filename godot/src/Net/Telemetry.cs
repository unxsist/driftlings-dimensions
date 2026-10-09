using System;
using System.Collections.Generic;
using System.Text.Json;
using Godot;

namespace Driftlings.Net;

/**
 * Anonymous play statistics (apps/game/src/v2/net/telemetry.ts): which screens and levels get
 * played, where players get stuck, what they play on and how smoothly, so the game can get better.
 * On unless the player switches it off (Settings › Account), and never in scripted runs.
 *
 * - No account, no address: an install is a random id in user://net.json, sent only with these
 *   events and forgotten (with the session) the moment statistics are switched off.
 * - Never in the game's way: an event is a push onto a small queue, which goes as one request every
 *   minute and as a screen is left. Offline it waits (at most a hundred events); a send that fails
 *   is dropped, never retried. What's said as the game closes waits for the next start.
 * - The web's `renderer` and `browser` don't fit a native game: it says "none" and "other".
 */
public static class Telemetry
{
	/** A session ends after this long without an event. */
	const long SessionIdleMs = 30 * 60_000;

	static readonly List<StatEvent> Pending = [];

	public static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

	/**
	 * Statistics are being shared: the player's setting, and never for scripted runs (`--stats` with
	 * `--api` turns them on for one, to try them against another server).
	 */
	public static bool Sharing => Ui.Settings.Current.Privacy.ShareStats && (!Ui.Settings.Scripted || (Main.Args.ContainsKey("stats") && Main.Args.ContainsKey("api")));

	static string RandomId() => Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(16)).Replace('+', '-').Replace('/', '_').TrimEnd('=');

	static string InstallId()
	{
		var d = NetStore.Data;
		if (d.Install is not { Length: >= 16 and <= 40 })
		{
			d.Install = RandomId();
			NetStore.Save();
		}
		return d.Install;
	}

	/** This session (a new one after half an hour of nothing, which says so with a `session` event). */
	static StatSession Session(long now)
	{
		var d = NetStore.Data;
		if (d.Session == null || now - d.Session.Last > SessionIdleMs)
		{
			d.Session = new StatSession { Id = RandomId(), Last = now };
			Pending.Add(new StatEvent { K = "session", T = now });
		}
		return d.Session;
	}

	/** Note an event (nothing while statistics are off). */
	public static void Track(StatEvent e)
	{
		try
		{
			if (!Sharing) return;
			var s = Session(e.T);
			s.Last = Math.Max(s.Last, e.T);
			Pending.Add(e);
			// Keep it small: the oldest fps samples go first, then the oldest of anything.
			while (Pending.Count > Limits.EventsPerBatch)
			{
				var k = Pending.FindIndex(x => x.K == "fps");
				Pending.RemoveAt(k >= 0 ? k : 0);
			}
			// (The session's last moment is kept as things happen; an fps sample can wait for the next.)
			if (Closing) Keep();
			else if (e.K != "fps") NetStore.Save();
		}
		catch (Exception)
		{
			/* statistics never get in the game's way */
		}
	}

	/** The device and settings, once a session. */
	public static void SendEnv(Vector2 screenPoints)
	{
		var s = NetStore.Data.Session;
		if (s?.Env == true || !Sharing) return;
		var lang = Ui.Settings.Current.Gameplay.Language;
		var w = screenPoints.X;
		Track(new StatEvent
		{
			K = "env", T = Now, Device = Device(), Browser = "other", Renderer = "none", Preset = Ui.Settings.Current.Graphics.Preset,
			Lang = lang.Length == 2 ? lang : "other",
			Screen = w < 768 ? "0" : w < 1024 ? "768" : w < 1366 ? "1024" : w < 1920 ? "1366" : w < 2560 ? "1920" : "2560",
		});
		if (NetStore.Data.Session is { } now)
		{
			now.Env = true;
			NetStore.Save();
		}
	}

	/** desktop: a mouse or trackpad; tablet: a touch screen at least 600 points on its short side; touch: a smaller one. */
	static string Device()
	{
		if (!OS.HasFeature("mobile") && !DisplayServer.IsTouchscreenAvailable()) return "desktop";
		var screen = (Vector2)DisplayServer.ScreenGetSize() / MathF.Max(1, DisplayServer.ScreenGetScale());
		return MathF.Min(screen.X, screen.Y) >= 600 ? "tablet" : "touch";
	}

	/** Send what's waiting: one request, never retried. */
	public static void Flush()
	{
		try
		{
			if (Pending.Count == 0 || !Sharing) return;
			var s = NetStore.Data.Session;
			if (s == null) return;
			var batch = new EventBatch { Install = InstallId(), Session = s.Id, At = Now, Events = [.. Pending] };
			Pending.Clear();
			_ = Api.Send("/api/events", JsonSerializer.Serialize(batch, NetJson.Default.EventBatch));
		}
		catch (Exception)
		{
			Pending.Clear();
		}
	}

	/** The game is closing: anything said from now on is kept for the next start. */
	public static bool Closing;

	/** The game is closing: what's waiting is kept for the next start (a request may not get out in time). */
	public static void Keep()
	{
		if (Pending.Count == 0 || !Sharing) return;
		NetStore.Data.Unsent = [.. NetStore.Data.Unsent ?? [], .. Pending];
		Pending.Clear();
		NetStore.Save();
	}

	/** At start: what was said as the game closed last time goes first. */
	public static void Restore()
	{
		var d = NetStore.Data;
		if (d.Unsent is not { Count: > 0 } kept) return;
		d.Unsent = null;
		NetStore.Save();
		if (!Sharing) return;
		Pending.InsertRange(0, kept);
	}

	/** Forget everything: the queue, the session and the install id (statistics were switched off). */
	public static void Forget()
	{
		Pending.Clear();
		var d = NetStore.Data;
		d.Install = null;
		d.Session = null;
		d.Unsent = null;
		NetStore.Save();
	}

	/** Whether this session has said nothing for long enough to count as over. */
	public static bool Idle => NetStore.Data.Session is not { } s || Now - s.Last > SessionIdleMs;
}
