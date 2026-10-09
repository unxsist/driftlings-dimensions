using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * How the hub dresses things (hub/cards.ts, hub.css): each world's felt, icon and picture colours,
 * how hard an island is in felt, the hub's own line icons, and its ink.
 */
public static class Look
{
	public static readonly string[] Worlds = ["meadow", "crystal", "cloud", "mushroom", "cove"];

	/** A world's felt and its icon (LineIcons). */
	public static readonly Dictionary<string, (string felt, string icon)> World = new()
	{
		["meadow"] = ("sage", "leaf"),
		["crystal"] = ("lilac", "crystal"),
		["cloud"] = ("sky", "cloud"),
		["mushroom"] = ("pink", "mushroom"),
		["cove"] = ("teal", "cove"),
	};

	/** A world's picture while there's no thumbnail: a glow, and the felt's two colours (top left to bottom right). */
	public static readonly Dictionary<string, (Color glow, Color a, Color b)> Felt = new()
	{
		["meadow"] = (new Color("#c4ec8c"), new Color("#86cc3e"), new Color("#3f9a22")),
		["crystal"] = (new Color("#e2ccff"), new Color("#a65cf2"), new Color("#6a3aa8")),
		["cloud"] = (new Color("#ff9a45"), new Color("#c7e8ff"), new Color("#3eabff")),
		["mushroom"] = (new Color("#ffc4d2"), new Color("#ff5d7a"), new Color("#2a6f8a")),
		["cove"] = (new Color("#bff4ee"), new Color("#5fd9cc"), new Color("#14907f")),
	};

	/** How players fare on an island, as felt. */
	public static readonly Dictionary<string, string> Difficulty = new() { ["gentle"] = "sage", ["tricky"] = "butter", ["tough"] = "peach" };

	public static readonly Color Ink3 = new("#6e3a22");
	public static readonly Color Rose = new("#ff5d7a");
	public static readonly Color Moss = new("#3f9a22");
	public static readonly Color Warn = new("#b0402c");
	public static readonly Color Card = new(1, 0.98f, 0.94f, 0.84f);

	/** A world's short name ("Meadow", "Crystal"…). */
	public static string Chip(string world) => Words.Has($"world.{world}.chip") ? Words.T($"world.{world}.chip") : world;

	static bool _icons;

	/** The hub's own icons, added to the UI's line icons once. */
	public static void Icons()
	{
		if (_icons) return;
		_icons = true;
		var p = LineIcons.Paths;
		p.TryAdd("crystal", "<path d=\"M12 2.8l5.2 6.4L12 21.2 6.8 9.2z\"/><path d=\"M6.8 9.2h10.4M12 2.8l-2 6.4 2 12 2-12z\"/>");
		p.TryAdd("cloud", "<path d=\"M6.5 18.5h11a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4 3.3 3.3 0 0 0-.6 6.6z\"/>");
		p.TryAdd("mushroom", "<path d=\"M3.5 12.5a8.5 7.5 0 0 1 17 0z\"/><path d=\"M9.8 12.5v5.5a2.2 2.2 0 0 0 4.4 0v-5.5\"/><circle cx=\"9\" cy=\"8.6\" r=\"1\" fill=\"currentColor\"/><circle cx=\"14.5\" cy=\"7.6\" r=\"1.2\" fill=\"currentColor\"/>");
		p.TryAdd("cove", "<path d=\"M3 15c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M3 19c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M12 11V4.5M12 4.5c-2.5 0-4.5 1.2-5.5 3M12 4.5c2.5 0 4.5 1.2 5.5 3\"/>");
		p.TryAdd("hot", "<path d=\"M12 21c-4 0-6.5-2.7-6.5-6.2 0-4.3 4-6.3 4.5-10.3 3 1.6 4.6 4.6 4.3 7.3 1-.6 1.8-1.7 2-3 1.6 1.5 2.2 3.6 2.2 5.6 0 3.9-2.6 6.6-6.5 6.6z\"/>");
		p.TryAdd("featured", "<path d=\"M12 3l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16l-5.2 2.9L8 13.1l-4.4-4 5.9-.7z\"/><path d=\"M12 16v5\"/>");
		p.TryAdd("trophy", "<path d=\"M7.5 4h9v4.5a4.5 4.5 0 0 1-9 0z\"/><path d=\"M7.5 6H5a2.5 2.5 0 0 0 2.8 3.4M16.5 6H19a2.5 2.5 0 0 1-2.8 3.4\"/><path d=\"M12 13v3.5M8.5 20h7l-1-3.5h-5z\"/>");
		p.TryAdd("search", "<circle cx=\"10.5\" cy=\"10.5\" r=\"6\"/><path d=\"M15 15l5.5 5.5\"/>");
		p.TryAdd("clear", "<path d=\"M7 7l10 10M17 7L7 17\"/>");
		p.TryAdd("close", "<path d=\"M6.5 6.5l11 11M17.5 6.5l-11 11\"/>");
		p.TryAdd("heart", "<path d=\"M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z\"/>");
		p.TryAdd("share", "<circle cx=\"18\" cy=\"5.5\" r=\"2.5\"/><circle cx=\"6\" cy=\"12\" r=\"2.5\"/><circle cx=\"18\" cy=\"18.5\" r=\"2.5\"/><path d=\"M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1\"/>");
		p.TryAdd("flag", "<path d=\"M5.5 21V4\"/><path d=\"M5.5 4.5c4-2 6.5 2 11 0v8.5c-4.5 2-7-2-11 0\"/>");
		p.TryAdd("mail", "<rect x=\"3\" y=\"5.5\" width=\"18\" height=\"13\" rx=\"2.5\"/><path d=\"M3.5 7l8.5 6.5L20.5 7\"/>");
		p.TryAdd("link", "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1\"/><path d=\"M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>");
		p.TryAdd("caret", "<path d=\"M7 10l5 5 5-5\"/>");
	}

	/** An icon as a picture in a row (`size` points, in `colour`). */
	public static TextureRect Icon(string name, int size, string colour = "#6e3a22", float width = 2.2f)
	{
		Icons();
		return new TextureRect
		{
			Texture = LineIcons.Get(name, size, colour, width),
			StretchMode = TextureRect.StretchModeEnum.KeepCentered,
			MouseFilter = Control.MouseFilterEnum.Ignore,
			SizeFlagsVertical = Control.SizeFlags.ShrinkCenter,
		};
	}

	/** A label that keeps to one line, trimmed with an ellipsis. */
	public static Label Line(string text, int size, Color colour, string family = "body", int weight = 800)
	{
		var l = UiKit.Text(text, size, colour, family, weight);
		l.ClipText = true;
		l.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		l.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		return l;
	}

	/** Words wrapping to their width. */
	public static Label Para(string text, int size, Color colour, string family = "body", int weight = 700, bool centre = false)
	{
		var l = UiKit.Text(text, size, colour, family, weight);
		l.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		l.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		if (centre) l.HorizontalAlignment = HorizontalAlignment.Center;
		return l;
	}

	/** "by Mossy Wanderer", the maker's name in bold (wherever the language puts it). */
	public static RichTextLabel By(string name, int size)
	{
		var parts = Words.T("hub.by").Split("{name}");
		var r = new RichTextLabel { BbcodeEnabled = true, FitContent = true, ScrollActive = false, AutowrapMode = TextServer.AutowrapMode.Off, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Ignore, ClipContents = true };
		r.AddThemeFontOverride("normal_font", UiKit.Font("body", 700));
		r.AddThemeFontOverride("bold_font", UiKit.Font("body", 900));
		r.AddThemeFontSizeOverride("normal_font_size", size);
		r.AddThemeFontSizeOverride("bold_font_size", size);
		r.AddThemeColorOverride("default_color", UiKit.Ink2);
		// (Player-made words go in as text, never as markup.)
		r.AppendText(Esc(parts[0]));
		r.PushColor(Ink3);
		r.PushBold();
		r.AddText(name);
		r.Pop();
		r.Pop();
		if (parts.Length > 1) r.AppendText(Esc(parts[1]));
		return r;
	}

	static string Esc(string s) => s.Replace("[", "[lb]");

	/** A felt pill as a label (a world's tag, how hard an island is). */
	public static PanelContainer Tag(string text, string felt, int size = 14, float height = 32, string? icon = null)
	{
		var light = felt is "cream" or "gold" or "butter" or "peach" or "stone";
		var p = UiKit.Panel(UiKit.Pill(felt, height, 12, 2));
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		// (Drawn at its own height: a felt pill squashed shorter loses its round ends.)
		p.CustomMinimumSize = new Vector2(height * 1.6f, height);
		p.SizeFlagsHorizontal = Control.SizeFlags.ShrinkBegin;
		p.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
		var row = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
		row.AddThemeConstantOverride("separation", 5);
		if (icon != null) row.AddChild(Icon(icon, size + 1, light ? "#52291a" : "#fffaf0", 2.4f));
		var l = UiKit.Text(text, size, light ? UiKit.InkStrong : new Color("#fffaf0"), "title", 600);
		if (!light)
		{
			l.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.6f));
			l.AddThemeConstantOverride("outline_size", 4);
		}
		row.AddChild(l);
		p.AddChild(row);
		return p;
	}

	/** A count as the cards say it (1234 → "1.2k"). */
	public static string Count(int n) => n < 1000 ? n.ToString() : n < 10_000 ? $"{Words.Num(System.Math.Round(n / 100.0) / 10)}k" : $"{Words.Num(System.Math.Round(n / 1000.0))}k";

	/** Friendly words for why something didn't work (hub/sheet.ts failText). */
	public static string Fail(System.Exception e, string what)
	{
		if (e is Net.OfflineError) return Words.T("fail.offline");
		if (e is Net.ApiError a)
		{
			var key = $"fail.{a.Code}";
			return Words.Has(key) ? Words.T(key, ("min", Net.Limits.NameMin), ("max", Net.Limits.NameMax)) : Words.T("fail.other");
		}
		return Words.T($"fail.what.{what}");
	}
}
