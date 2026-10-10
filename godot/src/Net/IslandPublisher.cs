using System;
using System.Linq;
using System.Threading.Tasks;
using Driftlings.Create;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Net;

/**
 * Sharing an island from Create (create/publish.ts, its server side): the server reached and
 * current, an account made if there isn't one, the island and its clear sent, then its picture;
 * the share link back. Registered as `Create.Publish.Publisher` when the client starts.
 */
public sealed class IslandPublisher : IIslandPublisher
{
	public async Task<PublishOutcome> Publish(Create.PublishRequest r)
	{
		switch (await Health.Status(true))
		{
			case ServerStatus.Offline: return new(false, Why: "offline", Message: Words.T("share.offline"));
			case ServerStatus.Outdated: return new(false, Why: "outdated", Message: Words.T("share.outdated"));
		}
		try
		{
			await Account.Ensure();
			var res = await Islands.Publish(r.Spec, r.Replay, new ClaimedResult { Saved = r.Saved, Score = r.Score, Ticks = r.Ticks });
			if (r.Picture is { } picture)
				try
				{
					await Islands.UploadThumb(res.Code, picture);
				}
				catch (Exception e)
				{
					GD.PushWarning($"[create] the picture didn't upload: {e.Message}");
				}
			return new(true, res.Code, Islands.ShareUrl(res.Code));
		}
		catch (OfflineError)
		{
			return new(false, Why: "offline", Message: Words.T("share.offline"));
		}
		catch (ApiError e)
		{
			// What the server found, in the player's language where the rules have words for it.
			var problems = (e.Body.Problems ?? []).Select(Said).ToList();
			return new(false, Why: "refused", Message: Hub.Look.Fail(e, "share"), Problems: problems);
		}
	}

	/** A problem the server found, as create/problems.ts problemText words it. */
	static string Said(Problem p)
	{
		var prms = p.Params is { Count: > 0 } ps ? Js.Json5.Parse(System.Text.Json.JsonSerializer.Serialize(ps, NetJson.Default.DictionaryStringJsonElement)) as Js.JsObject : null;
		return Create.Problems.Text(p.Code, p.Msg, prms, p.Text);
	}
}
