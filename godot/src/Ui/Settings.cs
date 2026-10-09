using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Nodes;
using Godot;

namespace Driftlings.Ui;

/**
 * Everything the player can set (apps/game/src/v2/ui/settings.ts), kept in user://settings.json
 * and shared by every screen. `Settings.Changed` hears every change, so settings apply live. A
 * file from an older build keeps what it has and takes the defaults for anything new.
 */
public sealed class Settings
{
	public sealed class GraphicsSet
	{
		/** low, medium, high, ultra, or custom (the player changed a knob). */
		public string Preset { get; set; } = "high";
		/** Whether the player picked the preset (the ladder then leaves it alone). */
		public bool Chosen { get; set; }
		public float RenderScale { get; set; } = 1;
		public string Antialias { get; set; } = "smaa";
		public string Shadows { get; set; } = "high";
		public bool Ao { get; set; } = true;
		public float Bloom { get; set; } = 0.75f;
		/** Depth of field: the miniature tilt-shift, or none. */
		public string Dof { get; set; } = "tilt";
		public float DofStrength { get; set; } = 1;
		public float Vignette { get; set; } = 0.55f;
		public float Exposure { get; set; } = 1.05f;
		public float Saturation { get; set; } = 0.18f;
		public float Contrast { get; set; } = 1;
		public float Warmth { get; set; } = 0.06f;
		/** Grass density (0.2 … 1.5 × the default), haze, wind in the grass. */
		public float Grass { get; set; } = 1;
		public float Haze { get; set; } = 1;
		public float Wind { get; set; } = 1;
		/** Frames per second cap (0 = none). */
		public int FpsCap { get; set; }
		public string Stats { get; set; } = "off";
	}

	public sealed class AudioSet
	{
		public float Master { get; set; } = 0.8f;
		public float Music { get; set; } = 0.7f;
		public float Sfx { get; set; } = 0.85f;
		public float Voices { get; set; } = 0.8f;
		public float Ambience { get; set; } = 0.7f;
		public bool MuteInBackground { get; set; } = true;
		public bool Spatial { get; set; } = true;
		public bool MenuSounds { get; set; } = true;
	}

	public sealed class CameraSet
	{
		/** strategy, orbit or glade. */
		public string Scheme { get; set; } = "orbit";
		public float Pan { get; set; } = 1;
		public float Rotate { get; set; } = 1;
		public float Zoom { get; set; } = 1;
		public bool EdgePan { get; set; }
		public bool InvertY { get; set; }
	}

	public sealed class ControlsSet
	{
		public CameraSet Camera { get; set; } = new();
		public Dictionary<string, string> Keys { get; set; } = new(DefaultKeys);
	}

	public sealed class GameplaySet
	{
		public bool AimSlowmo { get; set; } = true;
		public bool ShowDefaults { get; set; } = true;
		public bool Hints { get; set; } = true;
		public bool AutoPause { get; set; } = true;
		public bool FastStart { get; set; }
		/** ready: the Driftlings wait at the portal; now: they set out when the intro card closes. */
		public string StartLevels { get; set; } = "ready";
		/** full, subtle or off. */
		public string PathHints { get; set; } = "subtle";
		public string Language { get; set; } = Words.Detect();
	}

	public sealed class AccessSet
	{
		public float UiScale { get; set; } = 1;
		public bool ReduceMotion { get; set; }
		public bool ScreenShake { get; set; } = true;
		public bool HighContrast { get; set; }
		public bool ColorSafe { get; set; }
	}

	public sealed class PrivacySet
	{
		public bool ShareStats { get; set; } = true;
	}

	public GraphicsSet Graphics { get; set; } = new();
	public AudioSet Audio { get; set; } = new();
	public ControlsSet Controls { get; set; } = new();
	public GameplaySet Gameplay { get; set; } = new();
	public AccessSet Access { get; set; } = new();
	public PrivacySet Privacy { get; set; } = new();

	public static readonly Dictionary<string, string> DefaultKeys = new()
	{
		["pause"] = "p", ["speed"] = "f", ["rewind"] = "z", ["restart"] = "r", ["nuke"] = "n", ["rateDown"] = "-", ["rateUp"] = "=",
		["panUp"] = "w", ["panDown"] = "s", ["panLeft"] = "a", ["panRight"] = "d", ["turnLeft"] = "q", ["turnRight"] = "e", ["menu"] = "escape",
		["skill1"] = "1", ["skill2"] = "2", ["skill3"] = "3", ["skill4"] = "4", ["skill5"] = "5", ["skill6"] = "6", ["skill7"] = "7", ["skill8"] = "8",
		["mute"] = "m", ["volUp"] = "]", ["volDown"] = "[", ["musicToggle"] = "j", ["ambienceToggle"] = "b",
	};

	/** The presets' knobs (ui/settings.ts PRESETS, as far as the port draws them). */
	public static void ApplyPreset(GraphicsSet g, string preset)
	{
		g.Preset = preset;
		(g.RenderScale, g.Antialias, g.Shadows, g.Ao, g.Bloom, g.Dof, g.DofStrength, g.Vignette, g.Grass) = preset switch
		{
			"low" => (0.7f, "fxaa", "low", false, 0.55f, "off", 1f, 0.45f, 0.35f),
			"medium" => (0.85f, "smaa", "medium", false, 0.7f, "tilt", 0.8f, 0.5f, 0.7f),
			"ultra" => (1f, "smaa", "ultra", true, 0.8f, "tilt", 1f, 0.55f, 1.4f),
			_ => (1f, "smaa", "high", true, 0.75f, "tilt", 1f, 0.55f, 1f),
		};
	}

	const string File = "user://settings.json";
	static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, WriteIndented = true };
	static Settings? _current;
	/** Whether this player had settings saved before (no: a first launch). */
	public static bool HadSaved { get; private set; }
	/** Heard on every change (the settings apply live). */
	public static event Action<Settings>? Changed;

	public static Settings Current => _current ??= Scripted ? new Settings() : Load();

	/**
	 * Scripted runs (captures, the bot, goldens) play on the defaults, never the player's saved
	 * settings, and keep nothing.
	 */
	public static bool Scripted;

	static Settings Load()
	{
		var text = Godot.FileAccess.FileExists(File) ? Godot.FileAccess.GetFileAsString(File) : null;
		HadSaved = !string.IsNullOrEmpty(text);
		var s = new Settings();
		if (!HadSaved)
		{
			// First launch (gfx/autoQuality.ts): a touch screen (a tablet) starts on medium, anything
			// else on high; the ladder then steps down until it holds its frame rate.
			if (OS.HasFeature("mobile") || DisplayServer.IsTouchscreenAvailable()) ApplyPreset(s.Graphics, "medium");
			return s;
		}
		try
		{
			// Over the defaults, part by part: a newer build's settings keep what the file doesn't say.
			var saved = JsonNode.Parse(text!) as JsonObject;
			var merged = JsonSerializer.SerializeToNode(s, Json) as JsonObject;
			Merge(merged!, saved!);
			s = merged.Deserialize<Settings>(Json) ?? new Settings();
		}
		catch (Exception e)
		{
			GD.PushWarning($"[settings] couldn't read them, starting afresh: {e.Message}");
		}
		return s;
	}

	static void Merge(JsonObject into, JsonObject from)
	{
		foreach (var (k, v) in from)
		{
			if (v == null || !into.ContainsKey(k)) continue;
			if (into[k] is JsonObject a && v is JsonObject b) Merge(a, b);
			else if (into[k]?.GetValueKind() == v.GetValueKind()) into[k] = v.DeepClone();
		}
	}

	/** A copy of these settings (to put back later). */
	public Settings Clone() => JsonSerializer.Deserialize<Settings>(JsonSerializer.Serialize(this, Json), Json)!;

	/** Put these settings in place of the current ones (keep them, tell everyone). */
	public static void Put(Settings s)
	{
		_current = s;
		Update(_ => { });
	}

	/** The defaults of one part (graphics, audio, controls, gameplay, access, privacy). */
	public static object DefaultsOf(string part) => typeof(Settings).GetProperty(char.ToUpperInvariant(part[0]) + part[1..])!.GetValue(new Settings())!;

	/** Change part of the settings, keep them, and tell everyone: `Settings.Update(s => s.Audio.Music = 0.5f)`. */
	public static void Update(Action<Settings> change)
	{
		change(Current);
		if (!Scripted)
			using (var f = Godot.FileAccess.Open(File, Godot.FileAccess.ModeFlags.Write)) f?.StoreString(JsonSerializer.Serialize(Current, Json));
		Changed?.Invoke(Current);
	}

	/** The action a key press means (keys as lower-case names, as the web build stores them). */
	public static string? ActionOf(Key key)
	{
		var k = KeyName(key);
		foreach (var (a, v) in Current.Controls.Keys) if (v == k) return a;
		return key switch
		{
			Key.Up => "panUp",
			Key.Down => "panDown",
			Key.Left => "panLeft",
			Key.Right => "panRight",
			Key.Plus or Key.KpAdd => "rateUp",
			Key.Underscore or Key.KpSubtract => "rateDown",
			Key.Backspace => "rewind",
			_ => null,
		};
	}

	/** A key as the web build names it ("escape", "a", "1", "=", "["). */
	public static string KeyName(Key key) => key switch
	{
		Key.Escape => "escape",
		Key.Minus => "-",
		Key.Equal => "=",
		Key.Bracketleft => "[",
		Key.Bracketright => "]",
		Key.Space => " ",
		>= Key.A and <= Key.Z => ((char)('a' + (key - Key.A))).ToString(),
		>= Key.Key0 and <= Key.Key9 => ((char)('0' + (key - Key.Key0))).ToString(),
		_ => OS.GetKeycodeString(key).ToLowerInvariant(),
	};
}
