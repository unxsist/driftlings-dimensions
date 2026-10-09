using System.Text.Json.Serialization;

namespace Driftlings.Ui;

/**
 * What the game keeps as JSON (the settings, the progress, the sound bank's index), serialised by
 * generated code rather than reflection: the iPad's build is compiled ahead of time and trimmed,
 * and reflection-based JSON is off there.
 */
[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, WriteIndented = true)]
[JsonSerializable(typeof(Settings))]
[JsonSerializable(typeof(Progress.Data))]
internal sealed partial class SaveJson : JsonSerializerContext;

/** The sound bank's index (written by scripts/port/audio-bank.mjs), read whatever its names' case. */
[JsonSourceGenerationOptions(PropertyNameCaseInsensitive = true)]
[JsonSerializable(typeof(Audio.Sound.Bank))]
internal sealed partial class BankJson : JsonSerializerContext;
