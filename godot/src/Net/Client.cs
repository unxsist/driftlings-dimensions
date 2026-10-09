using System;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using System.Threading;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.Net;

/**
 * The bottom of the community client (apps/game/src/v2/net/client.ts): one `Api.Call()` that knows
 * where the server is, carries this device's token, and turns every failure into one of two errors:
 * - `OfflineError`: no server answered (no network, a timeout, a gateway error, or a host that
 *   isn't the API);
 * - `ApiError`: the server answered with one of its error codes.
 * The request runs off the main thread; the caller's `await` comes back on it.
 */

/** No server answered: the community is out of reach for now. */
public sealed class OfflineError(string message = "The community island is out of reach right now.", Exception? cause = null) : Exception(message, cause);

/** The server answered with an error (`Code` is one of the contract's codes). */
public sealed class ApiError(int status, ApiErrorBody data) : Exception(data.Message != "" ? data.Message : data.Error)
{
	public int Status { get; } = status;
	public string Code { get; } = data.Error;
	public ApiErrorBody Body { get; } = data;

	/** True for an `ApiError` with one of these codes (any code if none are given). */
	public static bool Is(Exception e, params string[] codes) => e is ApiError a && (codes.Length == 0 || Array.IndexOf(codes, a.Code) >= 0);
}

/**
 * What this device keeps for the community, in user://net.json (written whole, through a temporary
 * file): its token, the runs waiting for the server, and the statistics' random ids. Scripted runs
 * (captures, the bot) keep it in memory only, and start with nothing.
 */
public static class NetStore
{
	const string File = "user://net.json";
	static NetSave? _data;

	public static NetSave Data
	{
		get
		{
			if (_data != null) return _data;
			_data = new NetSave();
			if (Ui.Settings.Scripted || !Godot.FileAccess.FileExists(File)) return _data;
			try
			{
				_data = JsonSerializer.Deserialize(Godot.FileAccess.GetFileAsString(File), NetJson.Default.NetSave) ?? new NetSave();
			}
			catch (Exception e)
			{
				GD.PushWarning($"[net] couldn't read {File}, starting afresh: {e.Message}");
			}
			return _data;
		}
	}

	/** Keep what's changed. */
	public static void Save()
	{
		if (Ui.Settings.Scripted) return;
		try
		{
			var tmp = File + ".tmp";
			using (var f = Godot.FileAccess.Open(tmp, Godot.FileAccess.ModeFlags.Write))
			{
				if (f == null) return;
				f.StoreString(JsonSerializer.Serialize(Data, NetJson.Default.NetSave));
			}
			DirAccess.RenameAbsolute(ProjectSettings.GlobalizePath(tmp), ProjectSettings.GlobalizePath(File));
		}
		catch (Exception e)
		{
			GD.PushWarning($"[net] couldn't keep {File}: {e.Message}");
		}
	}

	public static string? Token
	{
		get => Data.Token;
		set
		{
			Data.Token = value;
			Save();
		}
	}
}

/** Options for one call. */
public sealed record CallOptions(bool Anonymous = false, int TimeoutMs = Api.TimeoutMs, byte[]? Raw = null, string? Type = null, CancellationToken Cancel = default);

public static class Api
{
	/** The live community server (`--api <url>` points the game at another, such as `pnpm dev:api`). */
	public const string Live = "https://api.driftlings.example";
	/** How long a request may take before we call the server out of reach. */
	public const int TimeoutMs = 10_000;

	/** Where the API lives. */
	public static string Base { get; } = (Main.Args.TryGetValue("api", out var a) && a != "1" ? a : Live).Trim().TrimEnd('/');

	/**
	 * May this run write to the server (runs, likes, accounts, statistics)? A player's game, yes;
	 * scripted runs (captures, the bot) only when pointed at another server with `--api`.
	 */
	public static bool Writes => !Ui.Settings.Scripted || Main.Args.ContainsKey("api");

	/** A full URL for an API path (thumbnails, share links). */
	public static string Url(string path) => Base + path;

	static readonly System.Net.Http.HttpClient Http = new() { Timeout = Timeout.InfiniteTimeSpan };

	/** A request body as JSON. */
	public static string Body<T>(T value, JsonTypeInfo<T> type) => JsonSerializer.Serialize(value, type);

	/**
	 * Call the API: JSON in (`body`, already written) and out (`type`); the token goes along when
	 * there is one. Throws `OfflineError` when no API answered, `ApiError` when it refused.
	 */
	public static async Task<T> Call<T>(string method, string path, JsonTypeInfo<T> type, string? body = null, CallOptions? opts = null)
	{
		var o = opts ?? new CallOptions();
		var token = o.Anonymous ? null : NetStore.Token;
		using var req = new HttpRequestMessage(new HttpMethod(method), Url(path));
		req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
		if (token != null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
		if (o.Raw != null)
		{
			req.Content = new ByteArrayContent(o.Raw);
			req.Content.Headers.ContentType = new MediaTypeHeaderValue(o.Type ?? "application/octet-stream");
		}
		else if (body != null) req.Content = new StringContent(body, Encoding.UTF8, "application/json");

		using var timer = CancellationTokenSource.CreateLinkedTokenSource(o.Cancel);
		timer.CancelAfter(o.TimeoutMs);
		HttpResponseMessage res;
		string text;
		try
		{
			res = await Http.SendAsync(req, timer.Token).ConfigureAwait(false);
			text = await res.Content.ReadAsStringAsync(timer.Token).ConfigureAwait(false);
		}
		catch (Exception e)
		{
			// The caller gave up: that's theirs to handle, not "offline".
			if (o.Cancel.IsCancellationRequested) throw new OperationCanceledException(o.Cancel);
			throw new OfflineError(cause: e);
		}
		using (res)
		{
			var status = (int)res.StatusCode;
			var json = res.Content.Headers.ContentType?.MediaType?.Contains("application/json") == true;
			if (res.IsSuccessStatusCode && json)
			{
				try
				{
					return JsonSerializer.Deserialize(text, type)!;
				}
				catch (JsonException e)
				{
					throw new OfflineError($"The community server's answer didn't make sense ({status}).", e);
				}
			}
			if (res.IsSuccessStatusCode && res.StatusCode == HttpStatusCode.NoContent) return default!;
			ApiErrorBody? err = null;
			if (json)
				try
				{
					err = JsonSerializer.Deserialize(text, NetJson.Default.ApiErrorBody);
				}
				catch (JsonException)
				{
					err = null;
				}
			// A gateway in the way, or a host that isn't the API (a static site answering with HTML).
			if (status is 502 or 503 or 504 || err == null || err.Error == "") throw new OfflineError($"No community server answered ({status}).");
			throw new ApiError(status, err);
		}
	}

	/** A plain GET of bytes from the API's host (a thumbnail), or null if it isn't there. */
	public static async Task<byte[]?> Bytes(string path, CancellationToken cancel = default)
	{
		using var timer = CancellationTokenSource.CreateLinkedTokenSource(cancel);
		timer.CancelAfter(TimeoutMs);
		try
		{
			using var res = await Http.GetAsync(Url(path), timer.Token).ConfigureAwait(false);
			return res.IsSuccessStatusCode ? await res.Content.ReadAsByteArrayAsync(timer.Token).ConfigureAwait(false) : null;
		}
		catch (Exception)
		{
			return null;
		}
	}

	/** Fire and forget a body to the API (play statistics): never retried, never in the way. */
	public static async Task Send(string path, string body)
	{
		try
		{
			using var content = new StringContent(body, Encoding.UTF8, "text/plain");
			using var timer = new CancellationTokenSource(TimeoutMs);
			using var res = await Http.PostAsync(Url(path), content, timer.Token).ConfigureAwait(false);
		}
		catch (Exception)
		{
			/* statistics never get in the game's way */
		}
	}
}
