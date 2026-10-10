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
 * anonymous player into the linked one. A sign-in ends on the game's website, which shows a
 * one-time code; the player enters it in the account pane (or `--auth <code>` hands it over), and
 * `Redeem()` swaps it for a session.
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

	/** Where a sign-in comes back to: the game's website's sign-in page, which shows its one-time code. */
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

	/**
	 * A sign-in started here and not yet finished: "email" (a link is on its way) or "google" /
	 * "discord" (off in the browser); null when none is. It ends on the website, which shows a
	 * one-time code to enter in the game (`Redeem`).
	 */
	public static string? Awaiting { get; private set; }

	/** Send a magic link to `email`; opening it links that address to this device's player. */
	public static async Task StartEmail(string email)
	{
		await Authed("POST", "/api/auth/email/start", NetJson.Default.JsonElement, Api.Body(new EmailStartRequest { Email = email, Redirect = AppRedirect }, NetJson.Default.EmailStartRequest));
		Awaiting = "email";
		Changed?.Invoke(null);
	}

	/** Off to Google or Discord in the system's browser to sign in. */
	public static async Task StartOAuth(string provider)
	{
		var r = await Authed("POST", $"/api/auth/oauth/{provider}", NetJson.Default.OAuthStartResponse, Api.Body(new OAuthStartRequest { Redirect = AppRedirect }, NetJson.Default.OAuthStartRequest));
		OS.ShellOpen(r.Url);
		Awaiting = provider;
		Changed?.Invoke(null);
	}

	/** A sign-in code as typed or pasted: the code alone, or a whole `…#auth=<code>` link. */
	public static string CleanCode(string typed)
	{
		var s = typed.Trim();
		var at = s.LastIndexOf("auth=", StringComparison.Ordinal);
		if (at >= 0) s = s[(at + 5)..];
		var end = s.IndexOfAny(['&', ' ', '\n', '\r', '\t']);
		return end >= 0 ? s[..end] : s;
	}

	/**
	 * Take on another device's token (a browser save brought in, Ui/BrowserSave.cs), if this game
	 * has no linked account of its own: true if the token is good and now this game's. A token the
	 * server doesn't know, or a server out of reach, leaves everything as it was.
	 */
	public static async Task<bool> Adopt(string token)
	{
		if (token == "" || token == NetStore.Token) return false;
		if (Player?.Linked == true) return false;
		var old = NetStore.Token;
		try
		{
			// (This game's own account, if it has one, first: a linked one is never given up; one
			// the server has forgotten is nothing to keep.)
			if (old != null)
				try
				{
					if ((await LoadMe()).Player.Linked) return false;
				}
				catch (ApiError e) when (e.Code == "unauthorized")
				{
					old = null;
				}
			NetStore.Token = token;
			await LoadMe();
			Awaiting = null;
			return true;
		}
		catch (Exception)
		{
			if (NetStore.Token != old)
			{
				NetStore.Token = old;
				Player = null;
				Identities = [];
				Changed?.Invoke(null);
				if (old != null) _ = MeIfAnyQuietly();
			}
			return false;
		}
	}

	static async Task MeIfAnyQuietly()
	{
		try
		{
			await MeIfAny();
		}
		catch (Exception)
		{
			/* out of reach: the chip says "Guest" for now */
		}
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
			Awaiting = null;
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
			var r = await Api.Call("POST", "/api/auth/redeem", NetJson.Default.RedeemResponse, Api.Body(new RedeemRequest { Code = CleanCode(code) }, NetJson.Default.RedeemRequest), new CallOptions(Anonymous: true));
			NetStore.Token = r.Token;
			Player = r.Player;
			Identities = [];
			Awaiting = null;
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
