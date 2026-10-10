using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The cards over a level (apps/game/src/v2/hud/cards.ts, play/cards.ts): the intro before the
 * Driftlings set out (where it is, what to do, and what's new to the player), and the pause menu.
 */
public static class Cards
{
	/** The pause menu (Escape): carry on, start again, how it works, settings, or back to the galaxy. */
	public static Card Pause(Node parent, Action resume, Action restart, Action settings, Action galaxy, Action? how = null)
	{
		var c = Card.Open(parent, Words.T("pause.title"), 460);
		c.Line(Words.T("pause.sub"), 15, UiKit.Ink2);
		var col = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter };
		col.AddThemeConstantOverride("separation", 8);
		c.Body.AddChild(col);
		void Row(string text, string colour, string icon, Action then, bool glow = false)
		{
			var b = c.Button(text, colour, icon, then, glow, col);
			b.CustomMinimumSize = new Vector2(310, 54);
			b.Alignment = HorizontalAlignment.Left;
			b.AddThemeFontSizeOverride("font_size", 21);
		}
		Row(Words.T("pause.resume"), "moss", "play", resume, true);
		Row(Words.T("pause.restart"), "sky", "restart", restart);
		if (how != null) Row(Words.T("lib.title"), "lilac", "book", how);
		Row(Words.T("settings.title"), "teal", "gear", settings);
		Row(Words.T("pause.galaxy"), "pink", "map", galaxy);
		c.OnKey(Key.Escape, resume);
		return c;
	}

	/** What a level's intro card says, and the lessons it marks as seen when it closes. */
	public sealed record IntroWords(string World, int N, string Name, int Total, int Quota, string Par, string? Hint, string? Story, List<Lesson> Fresh, List<string> Keys, string? Calm = null);

	public static Card Intro(Node parent, IntroWords w, Action go, Action? how = null, Action<Card, List<Control>>? slot = null) =>
		Intro(parent, w.World, w.N, w.Name, w.Total, w.Quota, w.Par, w.Hint, w.Story, w.Fresh, go, how, slot, w.Calm);

	/**
	 * The intro card's calm line in the campaign's first levels (play/readyStart.ts dressIntro):
	 * take your time, they wait at the portal and the clock only counts toward stars (or, starting
	 * straight away, that the clock never runs out). Null elsewhere, or with tips off.
	 */
	public static string? CalmLine(string level) =>
		Play.ReadyTags.Early(level) && Settings.Current.Gameplay.Hints
			? Words.T(Settings.Current.Gameplay.StartLevels == "now" ? "intro.calmNow" : "intro.calm")
			: null;

	/** At most this many "New here" lines (more point to How it works). */
	const int MaxNew = 4;

	/**
	 * The level's intro: its world and number, the world's story the first time, the goal and par,
	 * the hint, and what's new to the player. The Driftlings wait until it's closed (`go`).
	 */
	public static Card Intro(Node parent, string world, int n, string name, int total, int quota, string par, string? hint, string? story, List<Lesson> fresh, Action go, Action? how = null, Action<Card, List<Control>>? slot = null, string? calm = null)
	{
		// (Its "New here" lines, for the live demo beside them: Teach/IntroDemos.cs.)
		var rows = new List<Control>();
		var c = Card.Open(parent, name, 560);
		c.Line(Words.T("intro.sub", ("world", world), ("n", n)), 15, UiKit.Ink2);
		if (story != null) c.Rich(story, 16, UiKit.Ink2, italic: true);
		c.Rich($"{Words.T("intro.goal", ("quota", quota), ("total", total))} · {par}", 19, UiKit.InkStrong);
		if (calm != null) c.Line(calm, 14, UiKit.Ok, "body", 800);
		if (hint != null) c.Rich(Words.T("intro.quote", ("hint", hint)), 16, UiKit.Ink);
		if (fresh.Count > 0 || how != null)
		{
			c.Body.AddChild(new HSeparator { Modulate = new Color(0.55f, 0.4f, 0.3f, 0.5f) });
			var nh = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
			nh.AddThemeConstantOverride("separation", 12);
			nh.AddChild(UiKit.Text(fresh.Count > 0 ? Words.T("intro.new") : Words.T("lib.title"), 22, UiKit.InkStrong, "title", 600));
			if (how != null)
			{
				var q = UiKit.Disc("butter", "book", 40);
				q.TooltipText = Words.T("lib.title");
				q.Pressed += how;
				nh.AddChild(q);
			}
			c.Body.AddChild(nh);
			var more = Math.Max(0, fresh.Count - MaxNew);
			var shown = fresh.GetRange(0, Math.Min(fresh.Count, more > 0 ? MaxNew - 1 : MaxNew));
			foreach (var l in shown)
			{
				var row = new HBoxContainer();
				row.AddThemeConstantOverride("separation", 12);
				row.AddChild(Badge(l, 52));
				var words = UiKit.Rich($"[b]{l.Name}[/b] {l.Text}", 16, UiKit.Ink);
				words.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
				row.AddChild(words);
				c.Body.AddChild(row);
				rows.Add(row);
			}
			if (more > 0)
			{
				var names = new List<string>();
				for (var i = MaxNew - 1; i < fresh.Count; i++) names.Add(fresh[i].Name);
				c.Rich(Words.T("intro.more", ("n", more + 1), ("list", Words.List(names))) + (how != null ? " " + Words.T("intro.seeHow") : ""), 15, UiKit.Ink2);
			}
		}
		Play.IntroBoard.Mount(c, parent);
		slot?.Invoke(c, rows);
		c.Button(Words.T("intro.go"), "gold", "play", go, true);
		c.OnKey(Key.Enter, go);
		c.OnKey(Key.Space, go);
		c.OnKey(Key.Escape, go);
		return c;
	}

	/** A lesson's felt badge: a skill's disc and icon, or a mechanic's dot with its stitched line icon. */
	public static Control Badge(Lesson l, float size)
	{
		if (l.Skill != null)
		{
			var d = UiKit.Disc(l.Felt, l.Skill, size);
			d.MouseFilter = Control.MouseFilterEnum.Ignore;
			return d;
		}
		var dot = UiKit.Picture($"disc_{l.Felt}", size);
		if (Lesson.IconTexture(l.Thing, (int)(size * 0.56f)) is { } ic)
		{
			var r = new TextureRect { Texture = ic, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, MouseFilter = Control.MouseFilterEnum.Ignore };
			r.SetAnchorsPreset(Control.LayoutPreset.FullRect);
			r.OffsetLeft = r.OffsetTop = size * 0.22f;
			r.OffsetRight = r.OffsetBottom = -size * 0.22f;
			dot.AddChild(r);
		}
		return dot;
	}
}
