using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Driftlings.Net;

/*
 * The community API's contract (packages/net/src/types.ts): every request and response the game
 * and the server exchange, as plain classes. Names are the contract's in camelCase on the wire
 * (NetJson). Times are milliseconds since the epoch. Only what the game uses is here: moderation
 * and the owner's insights stay on the web.
 */

/** Hard limits the server enforces (the client checks some first, for friendlier words). */
public static class Limits
{
	public const int NameMin = 3, NameMax = 24;
	public const int ReportNoteMax = 500;
	public const int LeaderboardDefault = 10;
	public const int PageSize = 24;
	public const int EventsPerBatch = 100;
	public const int ThumbBytes = 200 * 1024;
}

/** A problem with a level (levels3's `validate`, or the server's own checks). */
public sealed class Problem
{
	public string Code { get; set; } = "";
	public string Level { get; set; } = "";
	public string? Msg { get; set; }
	public Dictionary<string, JsonElement>? Params { get; set; }
	public string Text { get; set; } = "";
}

/** What the server says when it refuses (`error` is one of its codes: bad_request, not_found…). */
public sealed class ApiErrorBody
{
	public string Error { get; set; } = "";
	public string Message { get; set; } = "";
	public List<Problem>? Problems { get; set; }
	public double? RetryAfter { get; set; }
	public string? SimVersion { get; set; }
}

// ─── Players and sign-in ───

public sealed class Player
{
	public string Id { get; set; } = "";
	public string Name { get; set; } = "";
	/** "player" or "admin". */
	public string Role { get; set; } = "player";
	public long CreatedAt { get; set; }
	/** Signed in with at least one provider (not only this device's anonymous token). */
	public bool Linked { get; set; }
	public bool Banned { get; set; }
}

public sealed class Identity
{
	/** "email", "google" or "discord". */
	public string Provider { get; set; } = "";
	public string? Email { get; set; }
}

public sealed class AnonResponse
{
	public string Token { get; set; } = "";
	public Player Player { get; set; } = new();
}

public sealed class MeResponse
{
	public Player Player { get; set; } = new();
	public List<Identity> Identities { get; set; } = [];
}

public sealed class RenameRequest
{
	public string Name { get; set; } = "";
}

public sealed class ProvidersResponse
{
	public bool Email { get; set; }
	public bool Google { get; set; }
	public bool Discord { get; set; }
}

public sealed class EmailStartRequest
{
	public string Email { get; set; } = "";
	public string? Redirect { get; set; }
}

public sealed class OAuthStartRequest
{
	public string? Redirect { get; set; }
}

public sealed class OAuthStartResponse
{
	public string Url { get; set; } = "";
}

public sealed class RedeemRequest
{
	public string Code { get; set; } = "";
}

public sealed class RedeemResponse
{
	public string Token { get; set; } = "";
	public Player Player { get; set; } = new();
	/** This device's anonymous player was folded into the signed-in one. */
	public bool Merged { get; set; }
}

public sealed class HealthResponse
{
	public bool Ok { get; set; }
	public string SimVersion { get; set; } = "";
	public string Rules { get; set; } = "";
	public long Time { get; set; }
}

// ─── Runs and leaderboards ───

public sealed class ClaimedResult
{
	public int Saved { get; set; }
	public long Score { get; set; }
	public int Ticks { get; set; }
}

/** `POST /api/runs` (and what the offline queue keeps). */
public sealed class RunRequest
{
	/** `c:<campaign file>` or `u:<community code>`. */
	public string LevelKey { get; set; } = "";
	/** The sim's replay text, played with seed 1. */
	public string Replay { get; set; } = "";
	public ClaimedResult Claimed { get; set; } = new();
	public string SimVersion { get; set; } = "";
	/** The compiled level's fingerprint. */
	public string Fingerprint { get; set; } = "";
}

public sealed class BestScore
{
	public long Score { get; set; }
	public int Ticks { get; set; }
	public int Saved { get; set; }
	public long At { get; set; }
}

public sealed class RunResponse
{
	public bool Passed { get; set; }
	public long Score { get; set; }
	public bool Improved { get; set; }
	public BestScore? Best { get; set; }
	public int? Rank { get; set; }
	public int Total { get; set; }
}

/** A row on a board: a level's (score), or a campaign board's over many levels (stars too). */
public sealed class BoardRow
{
	public int Rank { get; set; }
	public string PlayerId { get; set; } = "";
	public string Name { get; set; } = "";
	public long Score { get; set; }
	public int Ticks { get; set; }
	public int Saved { get; set; }
	/** Boards over many levels: the player's stars there (null on a level's own board). */
	public int? Stars { get; set; }
	public int? Levels { get; set; }
}

public sealed class LeaderboardResponse
{
	public string LevelKey { get; set; } = "";
	public int Total { get; set; }
	public List<BoardRow> Top { get; set; } = [];
	public BoardRow? Me { get; set; }
	public List<BoardRow>? Around { get; set; }
}

public sealed class ReplayResponse
{
	public string LevelKey { get; set; } = "";
	public string PlayerId { get; set; } = "";
	public string Name { get; set; } = "";
	public string Replay { get; set; } = "";
	public string SimVersion { get; set; } = "";
	public string Fingerprint { get; set; } = "";
	public long Score { get; set; }
	public int Ticks { get; set; }
	public int Saved { get; set; }
}

// ─── Community islands ───

public sealed class Author
{
	public string Id { get; set; } = "";
	public string Name { get; set; } = "";
}

/** An island as the lists show it. */
public class LevelCard
{
	public string Code { get; set; } = "";
	public string Title { get; set; } = "";
	public Author Author { get; set; } = new();
	public string World { get; set; } = "meadow";
	public int Likes { get; set; }
	public int Plays { get; set; }
	public int Clears { get; set; }
	public double? ClearRate { get; set; }
	/** "gentle", "tricky", "tough", or null before enough have tried. */
	public string? Difficulty { get; set; }
	/** A path under the API (`/api/thumbs/<key>`), or null. */
	public string? Thumb { get; set; }
	public bool Featured { get; set; }
	public long PublishedAt { get; set; }
	/** "live", "hidden" or "removed" (only shown to its author and admins). */
	public string? Status { get; set; }
}

/** An island up close: its card with its blurb. */
public sealed class LevelDetailCard : LevelCard
{
	public string About { get; set; } = "";
	public bool Reviewed { get; set; }
}

public sealed class LevelListResponse
{
	public List<LevelCard> Levels { get; set; } = [];
	public string? Next { get; set; }
}

public sealed class LevelDetailResponse
{
	public LevelDetailCard Level { get; set; } = new();
	/** The level as written (levels3's spec). */
	public JsonElement Spec { get; set; }
	/** The compiled level the server verifies runs against. */
	public JsonElement Compiled { get; set; }
	public string Fingerprint { get; set; } = "";
	public string SimVersion { get; set; } = "";
	public long AuthorScore { get; set; }
	public bool MyLike { get; set; }
	public BestScore? MyBest { get; set; }
}

public sealed class PublishRequest
{
	public JsonElement Spec { get; set; }
	public string Replay { get; set; } = "";
	public ClaimedResult Claimed { get; set; } = new();
	public string SimVersion { get; set; } = "";
}

public sealed class PublishResponse
{
	public string Code { get; set; } = "";
	public string Url { get; set; } = "";
	public string Fingerprint { get; set; } = "";
}

public sealed class ThumbResponse
{
	public string Thumb { get; set; } = "";
}

public sealed class LikeResponse
{
	public bool Liked { get; set; }
	public int Likes { get; set; }
}

public sealed class PlayRequest
{
	public bool Cleared { get; set; }
}

public sealed class PlayResponse
{
	public int Plays { get; set; }
	public int Clears { get; set; }
}

public sealed class ReportRequest
{
	/** "rude", "spam", "broken", "copied" or "other". */
	public string Reason { get; set; } = "";
	public string? Note { get; set; }
}

public sealed class ReportResponse
{
	public bool Reported { get; set; }
	public bool Hidden { get; set; }
}

public sealed class DeleteLevelResponse
{
	public string Status { get; set; } = "";
}

// ─── Campaign boards ───

public sealed class StandingsResponse
{
	/** "overall" or "world:<id>". */
	public string Scope { get; set; } = "";
	public int Levels { get; set; }
	public int MaxStars { get; set; }
	public int Total { get; set; }
	public List<BoardRow> Top { get; set; } = [];
	public BoardRow? Me { get; set; }
	public List<BoardRow>? Around { get; set; }
}

public sealed class Place
{
	public int Rank { get; set; }
	public long Score { get; set; }
	public int Stars { get; set; }
}

public sealed class StandingLevel
{
	public string Key { get; set; } = "";
	public string World { get; set; } = "";
	public string Name { get; set; } = "";
	public int Players { get; set; }
	public Place? Me { get; set; }
}

public sealed class StandingWorld
{
	public string World { get; set; } = "";
	public int Levels { get; set; }
	public int Players { get; set; }
	public Place? Me { get; set; }
}

public sealed class StandingOverall
{
	public int Levels { get; set; }
	public int Players { get; set; }
	public Place? Me { get; set; }
}

public sealed class StandingsIndexResponse
{
	public List<StandingLevel> Levels { get; set; } = [];
	public List<StandingWorld> Worlds { get; set; } = [];
	public StandingOverall Overall { get; set; } = new();
}

// ─── Play statistics ───

/**
 * One play statistic (the contract's `StatEvent`): `k` says which, and only its own fields are
 * sent (the rest stay null and are left out).
 */
public sealed class StatEvent
{
	public string K { get; set; } = "";
	public long T { get; set; }
	public string? Page { get; set; }
	public string? Level { get; set; }
	public bool? Passed { get; set; }
	public int? Stars { get; set; }
	public int? Secs { get; set; }
	public int? Fps { get; set; }
	public string? Preset { get; set; }
	public string? Device { get; set; }
	public string? Browser { get; set; }
	public string? Renderer { get; set; }
	public string? Lang { get; set; }
	public string? Screen { get; set; }
}

public sealed class EventBatch
{
	public int V { get; set; } = 1;
	public string Install { get; set; } = "";
	public string Session { get; set; } = "";
	public long At { get; set; }
	public List<StatEvent> Events { get; set; } = [];
}

// ─── What this device keeps (user://net.json) ───

/** A run waiting for the server. */
public sealed class QueuedRun
{
	public string Id { get; set; } = "";
	public RunRequest Run { get; set; } = new();
	public long At { get; set; }
	/** Failed attempts that might work later (server errors). */
	public int Tries { get; set; }
}

public sealed class StatSession
{
	public string Id { get; set; } = "";
	/** The last event's time. */
	public long Last { get; set; }
	/** The device and settings have been sent this session. */
	public bool Env { get; set; }
}

public sealed class NetSave
{
	/** This device's bearer token. */
	public string? Token { get; set; }
	public List<QueuedRun> Queue { get; set; } = [];
	/** The statistics' random install id and session, and events said as the game closed. */
	public string? Install { get; set; }
	public StatSession? Session { get; set; }
	public List<StatEvent>? Unsent { get; set; }
}

/**
 * Every type the client reads or writes, serialised by generated code (no reflection, so it
 * survives trimming and NativeAOT on iOS).
 */
[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(ApiErrorBody))]
[JsonSerializable(typeof(AnonResponse))]
[JsonSerializable(typeof(MeResponse))]
[JsonSerializable(typeof(RenameRequest))]
[JsonSerializable(typeof(ProvidersResponse))]
[JsonSerializable(typeof(EmailStartRequest))]
[JsonSerializable(typeof(OAuthStartRequest))]
[JsonSerializable(typeof(OAuthStartResponse))]
[JsonSerializable(typeof(RedeemRequest))]
[JsonSerializable(typeof(RedeemResponse))]
[JsonSerializable(typeof(HealthResponse))]
[JsonSerializable(typeof(RunRequest))]
[JsonSerializable(typeof(RunResponse))]
[JsonSerializable(typeof(LeaderboardResponse))]
[JsonSerializable(typeof(ReplayResponse))]
[JsonSerializable(typeof(LevelListResponse))]
[JsonSerializable(typeof(LevelDetailResponse))]
[JsonSerializable(typeof(PublishRequest))]
[JsonSerializable(typeof(PublishResponse))]
[JsonSerializable(typeof(ThumbResponse))]
[JsonSerializable(typeof(LikeResponse))]
[JsonSerializable(typeof(PlayRequest))]
[JsonSerializable(typeof(PlayResponse))]
[JsonSerializable(typeof(ReportRequest))]
[JsonSerializable(typeof(ReportResponse))]
[JsonSerializable(typeof(DeleteLevelResponse))]
[JsonSerializable(typeof(StandingsResponse))]
[JsonSerializable(typeof(StandingsIndexResponse))]
[JsonSerializable(typeof(EventBatch))]
[JsonSerializable(typeof(NetSave))]
[JsonSerializable(typeof(Dictionary<string, JsonElement>))]
[JsonSerializable(typeof(JsonElement))]
public sealed partial class NetJson : JsonSerializerContext;
