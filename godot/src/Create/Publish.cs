using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Create;

/** What publishing sends: the spec (JSON), the kept clear, what it claims, and the island's picture (WebP). */
public sealed record PublishRequest(string Spec, string Replay, int Saved, long Score, int Ticks, byte[]? Picture);

/**
 * How publishing went: shared (its code and link), or why not: "errors", "no-clear",
 * "stale-clear", "offline", "outdated", "refused" (with words for the player, and the server's
 * problems with the level, already in the player's language).
 */
public sealed record PublishOutcome(bool Ok, string Code = "", string Url = "", string Why = "", string Message = "", IReadOnlyList<string>? Problems = null);

/**
 * The community server's side of sharing an island (net/ in the web build: publishLevel,
 * uploadThumb, shareUrl). The port's network client (godot/src/Net) registers itself here as
 * `Publish.Publisher`; the editor never talks to the server itself.
 */
public interface IIslandPublisher
{
	Task<PublishOutcome> Publish(PublishRequest request);
}

/**
 * Sharing an island (create/publish.ts): it needs no errors and a kept clear that still wins it.
 * The clear is played again here on the level as it is (so the score sent is exactly the one the
 * server will find); then the level, the run and the picture go to the community server through
 * `Publisher`. A server out of reach (or no client yet) leaves the draft as it is.
 */
public static class Publish
{
	/** HOOK: the community client (godot/src/Net) sets this when it starts. */
	public static IIslandPublisher? Publisher;

	public static async Task<PublishOutcome> Run(Editor ed)
	{
		string T(string k) => Ui.Words.T(k);
		var spec = Spec.Write(ed.Spec);
		if (ed.Problems.Any(p => p.IsError)) return new(false, Why: "errors", Message: T("share.fixRed"));
		if (ed.Record.Clear is not { } clear) return new(false, Why: "no-clear", Message: T("share.noClear"));
		PathLevel level;
		try
		{
			level = Compiler.Compile(LevelSpec.Parse(spec)).Level;
		}
		catch (Exception e)
		{
			// (In the player's language, as the checklist says it: publish.ts problemText.)
			var error = e.Message.Contains(": ") ? e.Message[(e.Message.IndexOf(": ", StringComparison.Ordinal) + 2)..] : e.Message;
			var prms = new Js.JsObject().Set("error", error);
			return new(false, Why: "errors", Message: Problems.Text("compile", "compile", prms, error));
		}
		Verified v;
		try
		{
			v = ReplayCodec.Verify(level, ReplayCodec.Decode(clear.Replay));
			if (!v.Passed) return new(false, Why: "stale-clear", Message: T("share.staleLoses"));
		}
		catch (Exception)
		{
			return new(false, Why: "stale-clear", Message: T("share.staleOld"));
		}
		if (Publisher is not { } pub) return new(false, Why: "offline", Message: T("share.offline"));
		byte[]? picture = null;
		if (await Snapshot.Take(ed) is { } img)
		{
			Drafts.PutPicture(ed.Record.Id, img);
			picture = img.SaveWebpToBuffer(true, 0.82f);
		}
		PublishOutcome o;
		try
		{
			o = await pub.Publish(new PublishRequest(spec, clear.Replay, v.Saved, v.Score, v.Ticks, picture));
		}
		catch (Exception e)
		{
			return new(false, Why: "refused", Message: e.Message);
		}
		if (!o.Ok) return o;
		ed.Record.Published = new Shared { Code = o.Code, Url = o.Url, At = Drafts.Now, Key = ed.Compiled?.key ?? "" };
		ed.Save();
		return o;
	}
}
