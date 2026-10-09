using System;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * An island's card in the hub's grid (hub/cards.ts levelCard): its picture, title, maker, likes,
 * plays and how hard players find it, on a stitched cream patch. A tap opens its sheet.
 */
public static class IslandCard
{
	public static Pressable Make(LevelCard card, Action<LevelCard> open)
	{
		var b = Patch.Make<Pressable>(Look.Card, 22, 10, 8);
		b.Tilt = true;
		b.Name = card.Code;
		b.TooltipText = Words.T("hub.cardLabel", ("title", card.Title), ("author", card.Author.Name), ("world", Look.Chip(card.World)));
		if (b.GetThemeStylebox("panel") is StyleBoxFlat box) box.ContentMarginBottom = 12;
		var col = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		col.AddThemeConstantOverride("separation", 2);
		b.AddChild(col);
		col.AddChild(Picture.Make(card));
		var title = UiKit.Text(card.Title, 19, UiKit.InkStrong, "title", 600);
		title.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		title.MaxLinesVisible = 2;
		title.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		title.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		var tm = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		tm.AddThemeConstantOverride("margin_left", 4);
		tm.AddThemeConstantOverride("margin_right", 4);
		tm.AddThemeConstantOverride("margin_top", 7);
		tm.AddChild(title);
		col.AddChild(tm);
		var by = Look.By(card.Author.Name, 14);
		var bm = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		bm.AddThemeConstantOverride("margin_left", 4);
		bm.AddThemeConstantOverride("margin_right", 4);
		bm.AddChild(by);
		col.AddChild(bm);
		// Likes, plays, and how hard it is.
		var stats = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, CustomMinimumSize = new Vector2(0, 32) };
		stats.AddThemeConstantOverride("separation", 12);
		stats.AddChild(Stat("heart", "#ff5d7a", card.Likes, Words.T("hub.likes", ("n", card.Likes))));
		stats.AddChild(Stat("play", "#3f9a22", card.Plays, Words.T("hub.plays", ("n", card.Plays))));
		stats.AddChild(new Control { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Ignore });
		if (Difficulty(card.Difficulty) is { } d) stats.AddChild(d);
		var sm = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		sm.AddThemeConstantOverride("margin_left", 4);
		sm.AddThemeConstantOverride("margin_right", 2);
		sm.AddThemeConstantOverride("margin_top", 6);
		sm.AddChild(stats);
		col.AddChild(sm);
		b.Tapped += () => open(card);
		return b;
	}

	static HBoxContainer Stat(string icon, string colour, int n, string hint)
	{
		var s = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, TooltipText = hint };
		s.AddThemeConstantOverride("separation", 4);
		s.AddChild(Look.Icon(icon, 17, colour, 2.2f));
		var l = UiKit.Text(Look.Count(n), 15, Look.Ink3, "body", 800);
		l.VerticalAlignment = VerticalAlignment.Center;
		s.AddChild(l);
		return s;
	}

	/** The difficulty pill, or null before enough players have tried. */
	public static PanelContainer? Difficulty(string? d, float height = 32, int size = 14)
	{
		if (d == null || !Look.Difficulty.TryGetValue(d, out var felt)) return null;
		var p = Look.Tag(Words.T($"hub.diff.{d}"), felt, size, height);
		p.TooltipText = Words.T($"hub.diff.{d}.hint");
		return p;
	}

	/** A felt card-shaped placeholder while a page loads. */
	public static Control Skeleton()
	{
		var p = Patch.Make(Look.Card, 22, 10, 8);
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		var col = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		col.AddThemeConstantOverride("separation", 10);
		p.AddChild(col);
		var pic = new AspectRatioContainer { Ratio = 16f / 9f, StretchMode = AspectRatioContainer.StretchModeEnum.WidthControlsHeight, MouseFilter = Control.MouseFilterEnum.Ignore };
		pic.AddChild(Bar(0, 15));
		col.AddChild(pic);
		foreach (var (w, h) in new[] { (0.72f, 18f), (0.46f, 14f), (0.6f, 14f) })
		{
			var row = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
			var bar = Bar(h, 8);
			bar.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
			bar.SizeFlagsStretchRatio = w;
			row.AddChild(bar);
			row.AddChild(new Control { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsStretchRatio = 1 - w, MouseFilter = Control.MouseFilterEnum.Ignore });
			col.AddChild(row);
		}
		// A soft sheen breathing over it (still for reduced motion).
		if (!Settings.Current.Access.ReduceMotion)
			p.Ready += () =>
			{
				var tw = p.CreateTween().SetLoops();
				tw.TweenProperty(p, "modulate", new Color(1.05f, 1.04f, 1.02f), 0.7f).SetTrans(Tween.TransitionType.Sine);
				tw.TweenProperty(p, "modulate", Colors.White, 0.7f).SetTrans(Tween.TransitionType.Sine);
			};
		return p;
	}

	static Panel Bar(float height, int radius)
	{
		var b = new Panel { CustomMinimumSize = new Vector2(0, height), MouseFilter = Control.MouseFilterEnum.Ignore };
		b.AddThemeStyleboxOverride("panel", new StyleBoxFlat { BgColor = new Color("#e8d8ba"), CornerRadiusTopLeft = radius, CornerRadiusTopRight = radius, CornerRadiusBottomLeft = radius, CornerRadiusBottomRight = radius });
		return b;
	}
}
