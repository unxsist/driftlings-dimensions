using System;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.Net;

/** "online": the server answered and plays this game's simulation; "outdated": another one (update); "offline": nobody answered. */
public enum ServerStatus { Online, Outdated, Offline }

/**
 * Is the community reachable (apps/game/src/v2/net/health.ts)? One cached probe of
 * `GET /api/health`, asked at most once a minute (an offline answer sooner); a request that finds
 * nobody there marks it offline until the next probe.
 */
public static class Health
{
	const ulong FreshMs = 60_000, FreshOfflineMs = 15_000;

	static (ServerStatus status, ulong at)? _cached;
	static Task<ServerStatus>? _probing;

	/** Heard whenever the status changes (screens unhook on exit). */
	public static event Action<ServerStatus>? Changed;

	static async Task<ServerStatus> Probe()
	{
		try
		{
			var h = await Api.Call("GET", "/api/health", NetJson.Default.HealthResponse, null, new CallOptions(Anonymous: true, TimeoutMs: 6000));
			if (h == null || !h.Ok) return ServerStatus.Offline;
			return h.SimVersion == Sim.Version.SIM_VERSION.ToString() ? ServerStatus.Online : ServerStatus.Outdated;
		}
		catch (ApiError e) when (e.Code == "sim_outdated")
		{
			// The server answered but refused: something's there, yet not one we can talk to.
			return ServerStatus.Outdated;
		}
		catch
		{
			return ServerStatus.Offline;
		}
	}

	/** The community's status, probing at most once a minute (`fresh`: ask again now). */
	public static Task<ServerStatus> Status(bool fresh = false)
	{
		var now = Time.GetTicksMsec();
		if (!fresh && _cached is { } c && now - c.at < (c.status == ServerStatus.Offline ? FreshOfflineMs : FreshMs)) return Task.FromResult(c.status);
		return _probing ??= Ask();

		static async Task<ServerStatus> Ask()
		{
			var status = await Probe();
			var changed = _cached?.status != status;
			_cached = (status, Time.GetTicksMsec());
			_probing = null;
			if (changed) Changed?.Invoke(status);
			return status;
		}
	}

	/** The last known status without asking (null before the first probe). */
	public static ServerStatus? Last => _cached?.status;

	/** A request just failed for want of a server: remember that until the next probe. */
	public static void MarkOffline()
	{
		var was = _cached?.status;
		_cached = (ServerStatus.Offline, Time.GetTicksMsec());
		if (was != ServerStatus.Offline) Changed?.Invoke(ServerStatus.Offline);
	}
}
