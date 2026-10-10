using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Godot;

namespace Driftlings.Ui;

/**
 * The game's words in the player's language (apps/game/src/v2/i18n): `Words.T("menu.play")`,
 * `Words.T("hud.home", ("n", 3))`. The tables are the web build's, as JSON (godot/i18n,
 * scripts/port/i18n.ts). English is the source and always loaded; a missing word falls back to it.
 *
 * In a message:
 *   - `{name}`: a value (numbers are written the language's way: 1,250 / 1.250 / 1 250);
 *   - `{tap:Tap|Click}`: the first words on a touch screen, the second with a mouse; `{flag:yes|no}`
 *     likewise picks by a true or false value;
 *   - plural forms (`{ one, other }`) are picked by the language's rules from `n`.
 */
public static partial class Words
{
	public static readonly string[] Locales = ["en", "nl", "fr", "de"];
	/** Each language by its own name (the settings list them so, with no flags). */
	public static readonly Dictionary<string, string> LocaleNames = new() { ["en"] = "English", ["nl"] = "Nederlands", ["fr"] = "Français", ["de"] = "Deutsch" };

	sealed class Pack
	{
		public readonly Dictionary<string, JsonElement> Ui = [];
		public readonly Dictionary<string, (string name, string hint)> Levels = [];
		public readonly Dictionary<string, string> Problems = [];
		public readonly Dictionary<string, string> Demos = [];
	}

	static Pack? _en, _pack;
	public static string Locale { get; private set; } = "en";
	/** Heard when the language changes (screens say their words again). */
	public static event Action? Changed;
	/** On a touch screen without a mouse, help says "tap" (`{tap:…|…}`). */
	public static bool Touch;

	static Pack Load(string lang)
	{
		var p = new Pack();
		var text = Godot.FileAccess.GetFileAsString($"res://i18n/{lang}.json");
		if (string.IsNullOrEmpty(text)) return p;
		using var doc = JsonDocument.Parse(text);
		var root = doc.RootElement;
		foreach (var e in root.GetProperty("ui").EnumerateObject()) p.Ui[e.Name] = e.Value.Clone();
		if (root.TryGetProperty("levels", out var lv))
			foreach (var e in lv.EnumerateObject())
				p.Levels[e.Name] = (e.Value.GetProperty("name").GetString() ?? "", e.Value.TryGetProperty("hint", out var h) ? h.GetString() ?? "" : "");
		if (root.TryGetProperty("problems", out var pr))
			foreach (var e in pr.EnumerateObject()) p.Problems[e.Name] = e.Value.GetString() ?? "";
		if (root.TryGetProperty("demos", out var dm))
			foreach (var e in dm.EnumerateObject())
				if (e.Value.ValueKind == JsonValueKind.Object && e.Value.TryGetProperty("caption", out var c)) p.Demos[e.Name] = c.GetString() ?? "";
		return p;
	}

	static Pack En => _en ??= Load("en");

	/** Switch language (English for anything unknown), and tell whoever listens. */
	public static void SetLocale(string lang)
	{
		if (Array.IndexOf(Locales, lang) < 0) lang = "en";
		if (lang == Locale && (_pack != null || lang == "en")) return;
		Locale = lang;
		_pack = lang == "en" ? null : Load(lang);
		_culture = null;
		Changed?.Invoke();
	}

	/** The player's language from the system's (nl*, fr*, de*, else English). */
	public static string Detect()
	{
		var code = OS.GetLocaleLanguage().ToLowerInvariant();
		return Array.IndexOf(Locales, code) >= 0 ? code : "en";
	}

	/** The words for `key`, in the player's language (the key itself if there are none). */
	public static string T(string key, params (string name, object value)[] vars)
	{
		if (!(_pack?.Ui.TryGetValue(key, out var m) ?? false) && !En.Ui.TryGetValue(key, out m)) return key;
		return Fill(PickForm(m, vars), vars);
	}

	/** A level problem's words by message (levels3's PROBLEM_TEXT), in the player's language where it has them. */
	public static IReadOnlyDictionary<string, string> ProblemTexts => _pack?.Problems is { Count: > 0 } p ? p : En.Problems;

	/** Whether there are words for a key made from data (a prop, a problem). */
	public static bool Has(string key) => En.Ui.ContainsKey(key);

	/** A campaign level's name and hint in the player's language (`own`: the level file's, the English). */
	public static string LevelName(string level, string own) =>
		_pack?.Levels.TryGetValue(level, out var l) == true ? l.name : En.Levels.TryGetValue(level, out var e) ? e.name : own;
	public static string LevelHint(string level, string own) => _pack?.Levels.TryGetValue(level, out var l) == true && l.hint != "" ? l.hint : own;
	/** A teaching demo's caption in the player's language (`own`: the demo file's, the English). */
	public static string DemoCaption(string key, string own) => _pack?.Demos.TryGetValue(key, out var c) == true && c != "" ? c : own;

	static string PickForm(JsonElement m, (string name, object value)[] vars)
	{
		if (m.ValueKind == JsonValueKind.String) return m.GetString() ?? "";
		double n = 0;
		foreach (var (name, value) in vars) if (name == "n") n = Convert.ToDouble(value, CultureInfo.InvariantCulture);
		var form = Plural(n);
		return m.TryGetProperty(form, out var f) ? f.GetString() ?? "" : m.GetProperty("other").GetString() ?? "";
	}

	/** The plural form for `n` (Intl.PluralRules, for the four languages' integers and fractions). */
	static string Plural(double n) => Locale switch
	{
		// French: 0 and 1 (and anything under 2) are singular.
		"fr" => n >= 0 && n < 2 ? "one" : "other",
		_ => n == 1 ? "one" : "other",
	};

	[GeneratedRegex(@"\{(\w+)(?::([^{}]*))?\}")]
	private static partial Regex Place();

	/** Fill a message's placeholders. */
	public static string Fill(string text, params (string name, object value)[] vars) => Place().Replace(text, match =>
	{
		var name = match.Groups[1].Value;
		object? v = null;
		foreach (var (n, value) in vars) if (n == name) v = value;
		if (match.Groups[2].Success)
		{
			var choice = match.Groups[2].Value.Split('|');
			var on = name == "tap" && v == null ? Touch : v is bool b ? b : v != null;
			return on ? choice[0] : choice.Length > 1 ? choice[1] : "";
		}
		return v switch
		{
			null => match.Value,
			int i => Num(i),
			long l => Num(l),
			float f => Num(f),
			double d => Num(d),
			_ => v.ToString() ?? "",
		};
	});

	static CultureInfo? _culture;
	static CultureInfo Culture => _culture ??= CultureInfo.GetCultureInfo(Locale switch { "nl" => "nl-NL", "fr" => "fr-FR", "de" => "de-DE", _ => "en-GB" });

	/** A number the language's way (1,250 · 1.250 · 1 250), with `digits` decimals if given. */
	public static string Num(double n, int? digits = null)
	{
		var s = digits is { } d ? n.ToString("N" + d, Culture) : Math.Abs(n % 1) < 1e-9 ? n.ToString("N0", Culture) : n.ToString("#,##0.###", Culture);
		// (Invariant-globalisation builds have no culture data: write the separators ourselves.)
		if (CultureInfo.CurrentCulture.Name == "" && Locale != "en") s = Regroup(s);
		return s;
	}

	static string Regroup(string s)
	{
		var sb = new StringBuilder(s.Length);
		foreach (var c in s)
			sb.Append(c switch
			{
				',' => Locale == "fr" ? ' ' : '.',
				'.' => ',',
				_ => c,
			});
		return sb.ToString();
	}

	/** A share as a percentage (0.85 → 85% · 85 %). */
	public static string Pct(double v) => Locale is "fr" or "de" ? $"{Num(Math.Round(v * 100))} %" : $"{Num(Math.Round(v * 100))}%";

	/** "a, b and c" in the language's words. */
	public static string List(IReadOnlyList<string> items)
	{
		if (items.Count == 0) return "";
		if (items.Count == 1) return items[0];
		var and = Locale switch { "nl" => "en", "fr" => "et", "de" => "und", _ => "and" };
		return string.Join(", ", System.Linq.Enumerable.Take(items, items.Count - 1)) + $" {and} " + items[^1];
	}

	/** A message's little markup (`<b>`, `<i>`, `<br>`) as Godot's BBCode, for a RichTextLabel. */
	public static string Bb(string html) => html
		.Replace("<b>", "[b]").Replace("</b>", "[/b]")
		.Replace("<i>", "[i]").Replace("</i>", "[/i]")
		.Replace("<br>", "\n").Replace("<br/>", "\n").Replace("<br />", "\n");

	/** A message with its markup taken out (for a plain label). */
	public static string Plain(string html) => Bb(html).Replace("[b]", "").Replace("[/b]", "").Replace("[i]", "").Replace("[/i]", "");

	/** Minutes and seconds, "1:05". */
	public static string Clock(double seconds)
	{
		var s = Math.Max(0, (int)Math.Floor(seconds));
		return $"{s / 60}:{s % 60:00}";
	}
}
