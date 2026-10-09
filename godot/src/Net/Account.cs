using System;
using System.Collections.Generic;
using System.Text.Json.Serialization.Metadata;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.Net;

/**
 * This device's community account (apps/game/src/v2/net/account.ts). Players start anonymous: the
 * first thing that needs an account (a like, a run) quietly makes one (`POST /api/auth/anon`).
 * Linking an email, Google or Discord later keeps it across devices; the server folds the
 * anonymous player into the linked one. A sign-in comes back to the game as a one-time code, which
 * `Redeem()` swaps for a session (`--auth <code>` hands one to the game for now; the app link
 * `driftlings://auth#auth=<code>` comes with the server's app redirect, PLAN §3.8).
 */
public static class Account
{
	/** Something worth telling the player about, alongside a change: "linked", "signed-out" or "auth-error". */
	public sealed record Notice(string Kind, bool Merged = false, string Code = "");

	/** Null until this device has an account (or after signing out). */
	public static Player? Player { get; private set; }
	/** The sign-ins linked to it (empty for an anonymous player). */
	public static List<Identity> Identities { get; private set; } = [];

	/** Heard on every change (with a notice for sign-ins, sign-outs and failed links). Screens unhook on exit. */
	public static event Action<Notice?>? Changed;

	/**
	 * Where a sign-in comes back to on the web game's site (it shows there with its code). The
	 * server's app redirect (PLAN §3.8) replaces this with the app link.
	 */
	public const string AppRedirect = "/app-sign-in";

	static Task<Player>? _pending;
	static Task<ProvidersResponse>? _providers;

	static void Set(Player? p, List<Identity> ids, Notice? notice = null)
	{
		Player = p;
		Identities = ids;
		Changed?.Invoke(notice);
	}

	/** Forget the token and the player (the server no longer knows it). */
	static void DropToken()
	{
		NetStore.Token = null;
		if (Player != null) Set(null, []);
	}

	/** This device's player, making an anonymous one the first time it's needed. */
	public static Task<Player> Ensure()
	{
		if (Player != null && NetStore.Token != null) return Task.FromResult(Player);
		return _pending ??= Make();

		static async Task<Player> Make()
		{
			try
			{
				if (NetStore.Token != null)
				{
					try
					{
						return (await LoadMe()).Player;
					}
					catch (ApiError e) when (e.Code == "unauthorized")
					{
						DropToken();
					}
				}
				var a = await Api.Call("POST", "/api/auth/anon", NetJson.Default.AnonResponse, null, new CallOptions(Anonymous: true));
				NetStore.Token = a.Token;
				Set(a.Player, []);
				return a.Player;
			}
			finally
			{
				_pending = null;
			}
		}
	}

	static async Task<MeResponse> LoadMe()
	{
		var r = await Api.Call("GET", "/api/me", NetJson.Default.MeResponse);
		Set(r.Player, r.Identities);
		return r;
	}

	/**
	 * A call that needs an account: makes one first if needed. If the server has forgotten the
	 * token (401), it's dropped, a fresh anonymous account made, and the call tried once more.
	 */
	public static async Task<T> Authed<T>(string method, string path, JsonTypeInfo<T> type, string? body = null, CallOptions? opts = null)
	{
		await Ensure();
		try
		{
			return await Api.Call(method, path, type, body, opts);
		}
		catch (ApiError e) when (e.Code == "unauthorized")
		{
			DropToken();
			await Ensure();
			return await Api.Call(method, path, type, body, opts);
		}
	}

	/**
	 * A call that's better with an account but doesn't need one (browsing: it adds "you liked this"
	 * and "your best"). A stale token is dropped and the call made again without it.
	 */
	public static async Task<T> MaybeAuthed<T>(string method, string path, JsonTypeInfo<T> type, string? body = null, CallOptions? opts = null)
	{
		try
		{
			return await Api.Call(method, path, type, body, opts);
		}
		catch (ApiError e) when (e.Code == "unauthorized" && NetStore.Token != null)
		{
			DropToken();
			return await Api.Call(method, path, type, body, (opts ?? new CallOptions()) with { Anonymous = true });
		}
	}

	/** The player and their linked sign-ins, fresh from the server (makes an account if needed). */
	public static async Task<MeResponse> Me()
	{
		var r = await Authed("GET", "/api/me", NetJson.Default.MeResponse);
		Set(r.Player, r.Identities);
		return r;
	}

	/** The player's account if this device already has one, without making one. */
	public static async Task<MeResponse?> MeIfAny()
	{
		if (NetStore.Token == null) return null;
		try
		{
			return await LoadMe();
		}
		catch (ApiError e) when (e.Code == "unauthorized")
		{
			DropToken();
			return null;
		}
	}

	/** A new cozy name. Throws ApiError bad_name, name_taken, profanity or rate_limited. */
	public static async Task<MeResponse> Rename(string name)
	{
		var r = await Authed("PATCH", "/api/me", NetJson.Default.MeResponse, Api.Body(new RenameRequest { Name = name }, NetJson.Default.RenameRequest));
		Set(r.Player, r.Identities);
		return r;
	}

	/** Which sign-ins this server offers (asked once a run). */
	public static Task<ProvidersResponse> Providers()
	{
		return _providers ??= Ask();

		static async Task<ProvidersResponse> Ask()
		{
			try
			{
				return await Api.Call("GET", "/api/auth/providers", NetJson.Default.ProvidersResponse, null, new CallOptions(Anonymous: true));
			}
			catch
			{
				_providers = null;
				throw;
			}
		}
	}

	/** Send a magic link to `email`; opening it links that address to this device's player. */
	public static Task StartEmail(string email) =>
		Authed("POST", "/api/auth/email/start", NetJson.Default.JsonElement, Api.Body(new EmailStartRequest { Email = email, Redirect = AppRedirect }, NetJson.Default.EmailStartRequest));

	/** Off to Google or Discord in the system's browser to sign in. */
	public static async Task StartOAuth(string provider)
	{
		var r = await Authed("POST", $"/api/auth/oauth/{provider}", NetJson.Default.OAuthStartResponse, Api.Body(new OAuthStartRequest { Redirect = AppRedirect }, NetJson.Default.OAuthStartRequest));
		OS.ShellOpen(r.Url);
	}

	/** Sign this device out (it becomes a fresh anonymous player the next time it needs one). */
	public static async Task Logout()
	{
		try
		{
			if (NetStore.Token != null) await Api.Call("POST", "/api/auth/logout", NetJson.Default.JsonElement);
		}
		catch
		{
			/* gone already, or offline: forgetting the token is what matters */
		}
		finally
		{
			NetStore.Token = null;
			Set(null, [], new Notice("signed-out"));
		}
	}

	/**
	 * Finish a sign-in: swap its one-time code for a session (or report why not). The notice goes
	 * to everyone listening, and back.
	 */
	public static async Task<Notice> Redeem(string code)
	{
		Notice notice;
		try
		{
			var r = await Api.Call("POST", "/api/auth/redeem", NetJson.Default.RedeemResponse, Api.Body(new RedeemRequest { Code = code.Trim() }, NetJson.Default.RedeemRequest), new CallOptions(Anonymous: true));
			NetStore.Token = r.Token;
			Player = r.Player;
			Identities = [];
			try
			{
				await LoadMe();
			}
			catch
			{
				/* the identities can wait */
			}
			notice = new Notice("linked", r.Merged);
		}
		catch (Exception e)
		{
			notice = new Notice("auth-error", Code: e is ApiError a ? a.Code : "offline");
		}
		Changed?.Invoke(notice);
		return notice;
	}
}
