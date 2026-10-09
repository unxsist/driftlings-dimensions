using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Driftlings.Net;

/**
 * Community islands (apps/game/src/v2/net/levels.ts): browse, search, look closer, like, play,
 * report, publish and tidy up.
 */
public static class Islands
{
	/** A list's tab ("new", "top", "hot", "featured", "mine"), words to search for, a world, and the next page's cursor. */
	public sealed record Query(string Tab = "new", string? Q = null, string? World = null, string? Cursor = null);

	static string Code(string code) => Uri.EscapeDataString(code);

	/** A page of island cards. The "mine" tab needs an account; the others don't. */
	public static Task<LevelListResponse> List(Query q, CancellationToken cancel = default)
	{
		var parts = new List<string>();
		if (q.Tab != "") parts.Add($"tab={Uri.EscapeDataString(q.Tab)}");
		if (!string.IsNullOrWhiteSpace(q.Q)) parts.Add($"q={Uri.EscapeDataString(q.Q.Trim())}");
		if (q.World != null) parts.Add($"world={Uri.EscapeDataString(q.World)}");
		if (q.Cursor != null) parts.Add($"cursor={Uri.EscapeDataString(q.Cursor)}");
		var path = $"/api/levels?{string.Join('&', parts)}";
		var o = new CallOptions(Cancel: cancel);
		return q.Tab == "mine" ? Account.Authed("GET", path, NetJson.Default.LevelListResponse, null, o) : Account.MaybeAuthed("GET", path, NetJson.Default.LevelListResponse, null, o);
	}

	/** One island: its card, blurb, spec, compiled level, and the player's like and best. */
	public static Task<LevelDetailResponse> Get(string code) => Account.MaybeAuthed("GET", $"/api/levels/{Code(code)}", NetJson.Default.LevelDetailResponse);

	/** Like it, or take the like back. */
	public static Task<LikeResponse> ToggleLike(string code) => Account.Authed("POST", $"/api/levels/{Code(code)}/like", NetJson.Default.LikeResponse);

	/** Count a play (once a run ends, with whether it cleared). */
	public static Task<PlayResponse> RecordPlay(string code, bool cleared) =>
		Account.Authed("POST", $"/api/levels/{Code(code)}/play", NetJson.Default.PlayResponse, Api.Body(new PlayRequest { Cleared = cleared }, NetJson.Default.PlayRequest));

	/** Tell the moderators something's wrong with an island. */
	public static Task<ReportResponse> Report(string code, string reason, string? note = null) =>
		Account.Authed("POST", $"/api/levels/{Code(code)}/report", NetJson.Default.ReportResponse,
			Api.Body(new ReportRequest { Reason = reason, Note = string.IsNullOrWhiteSpace(note) ? null : note.Trim() }, NetJson.Default.ReportRequest));

	/** Share an island: its spec (JSON) and the author's clear (the sim's replay text). */
	public static Task<PublishResponse> Publish(string specJson, string replay, ClaimedResult claimed)
	{
		using var spec = JsonDocument.Parse(specJson);
		var body = new PublishRequest { Spec = spec.RootElement.Clone(), Replay = replay, Claimed = claimed, SimVersion = Sim.Version.SIM_VERSION.ToString() };
		return Account.Authed("POST", "/api/levels", NetJson.Default.PublishResponse, Api.Body(body, NetJson.Default.PublishRequest));
	}

	/** Set an island's picture (WebP or PNG, at most `Limits.ThumbBytes`). */
	public static Task<ThumbResponse> UploadThumb(string code, byte[] image, string type = "image/webp") =>
		Account.Authed("PUT", $"/api/levels/{Code(code)}/thumb", NetJson.Default.ThumbResponse, null, new CallOptions(Raw: image, Type: type));

	/** Take an island down (its author, or a moderator). */
	public static Task<DeleteLevelResponse> Delete(string code) => Account.Authed("DELETE", $"/api/levels/{Code(code)}", NetJson.Default.DeleteLevelResponse);

	/** The share link for an island: `/l/<code>` on the API's host. */
	public static string ShareUrl(string code) => Api.Url($"/l/{Code(code)}");

	/** "7VR946CF" → "7VR9-46CF": easier to read out. */
	public static string Pretty(string code) => code.Length == 8 ? $"{code[..4]}-{code[4..]}" : code;

	/** A code as typed or shared ("7vr9-46cf") as the server knows it. */
	public static string Clean(string code)
	{
		var s = new System.Text.StringBuilder();
		foreach (var c in code.ToUpperInvariant()) if (c is >= 'A' and <= 'Z' or >= '0' and <= '9') s.Append(c);
		return s.ToString();
	}
}
