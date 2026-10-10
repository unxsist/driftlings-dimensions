using System;
using System.Collections.Generic;
using Driftlings.Net;
using Godot;

namespace Driftlings.Ui;

/**
 * A leaderboard's rows as felt strips (apps/game/src/v2/ui/boardList.ts): a wooden number tag, the
 * player's cozy name (theirs marked "(you)" and lit gold), their stars on a board over many
 * levels, and the score. The top rows, then, when the player is further down, a gap and the rows
 * around them. `small` for the cards over play and the galaxy's shrine card.
 */
public static class BoardList
{
	public static readonly Color Strip = new(1, 0.985f, 0.95f, 0.62f);
	public static readonly Color Gold = new("#f8d77e");

	/** `watch`: a level's board, whose rows each have a Watch button for their run (Play/Watch.cs). */
	public static VBoxContainer Make(IReadOnlyList<BoardRow> top, BoardRow? me = null, IReadOnlyList<BoardRow>? around = null, bool small = false, Action<BoardRow>? watch = null)
	{
		var list = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Ignore };
		list.AddThemeConstantOverride("separation", small ? 3 : 4);
		var myId = me?.PlayerId ?? Account.Player?.Id;
		var shown = new HashSet<string>();
		foreach (var e in top)
		{
			list.AddChild(Row(e, e.PlayerId == myId, small, watch));
			shown.Add(e.PlayerId);
		}
		var rest = new List<BoardRow>();
		foreach (var e in around ?? (me != null ? [me] : [])) if (!shown.Contains(e.PlayerId)) rest.Add(e);
		if (rest.Count > 0)
		{
			var gap = UiKit.Text("· · ·", small ? 12 : 15, UiKit.Ink2, "body", 800);
			gap.HorizontalAlignment = HorizontalAlignment.Center;
			list.AddChild(gap);
			foreach (var e in rest) list.AddChild(Row(e, e.PlayerId == myId, small, watch));
		}
		return list;
	}

	/** One strip: the number tag, the name, the stars (boards over many levels) and the score. */
	public static Control Row(BoardRow e, bool mine, bool small = false, Action<BoardRow>? watch = null)
	{
		var strip = Patch.Make(mine ? Gold : Strip, small ? 15 : 20, 0, mine ? 0 : 2);
		strip.Seam = Colors.Transparent;
		if (strip.GetThemeStylebox("panel") is StyleBoxFlat b)
		{
			(b.ContentMarginLeft, b.ContentMarginRight, b.ContentMarginTop, b.ContentMarginBottom) = small ? (3, 10, 1, 1) : (6, 14, 2, 2);
			if (mine)
			{
				b.BorderColor = new Color(1, 0.98f, 0.9f, 0.9f);
				b.SetBorderWidthAll(2);
				b.ShadowColor = new Color(1, 0.75f, 0.35f, 0.55f);
				b.ShadowSize = 8;
				b.ShadowOffset = Vector2.Zero;
			}
		}
		strip.CustomMinimumSize = new Vector2(0, small ? 28 : 40);
		strip.MouseFilter = Control.MouseFilterEnum.Ignore;
		var row = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		row.AddThemeConstantOverride("separation", 8);
		strip.AddChild(row);
		row.AddChild(Rank(e.Rank, small));
		var name = UiKit.Text(mine ? Words.T("sheet.you", ("name", e.Name)) : e.Name, small ? 14 : 16, UiKit.InkStrong, "body", 800);
		name.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		name.ClipText = true;
		name.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		name.VerticalAlignment = VerticalAlignment.Center;
		row.AddChild(name);
		if (e.Stars is { } stars)
		{
			var st = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, TooltipText = Words.T("board.starsTitle", ("n", stars)) };
			st.AddThemeConstantOverride("separation", 3);
			st.AddChild(Star(small ? 15 : 18));
			st.AddChild(UiKit.Text(Words.Num(stars), small ? 13 : 15, new Color("#6e3a22"), "title", 600));
			row.AddChild(st);
		}
		var score = UiKit.Text(Words.Num(e.Score), small ? 14 : 16, new Color("#6e3a22"), "title", 600);
		score.HorizontalAlignment = HorizontalAlignment.Right;
		score.CustomMinimumSize = new Vector2(small ? 0 : 66, 0);
		score.VerticalAlignment = VerticalAlignment.Center;
		row.AddChild(score);
		if (watch != null)
		{
			// Watch the run that made this score.
			var w = UiKit.Disc("sky", "play", small ? 26 : 34);
			w.TooltipText = Words.T("board.watchTitle", ("name", e.Name));
			w.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
			w.Pressed += () => watch(e);
			row.AddChild(w);
		}
		return strip;
	}

	/** A wooden number tag. */
	public static Control Rank(int rank, bool small = false)
	{
		var tag = UiKit.Panel(UiKit.Tag());
		tag.MouseFilter = Control.MouseFilterEnum.Ignore;
		tag.CustomMinimumSize = new Vector2(small ? 30 : 40, small ? 22 : 28);
		tag.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
		var l = UiKit.Text(rank.ToString(), small ? 13 : 15, UiKit.InkStrong, "title", 600);
		l.HorizontalAlignment = HorizontalAlignment.Center;
		l.VerticalAlignment = VerticalAlignment.Center;
		tag.AddChild(l);
		return tag;
	}

	/** A little gold star. */
	public static TextureRect Star(float size, bool on = true) => new()
	{
		Texture = GD.Load<Texture2D>(on ? "res://ui/star_on.png" : "res://ui/star_off.png"),
		ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
		StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
		CustomMinimumSize = new Vector2(size, size),
		SizeFlagsVertical = Control.SizeFlags.ShrinkCenter,
		MouseFilter = Control.MouseFilterEnum.Ignore,
	};
}
