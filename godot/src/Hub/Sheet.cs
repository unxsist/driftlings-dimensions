using System;
using System.Collections.Generic;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * An island's sheet (hub/sheet.ts): the island up close, with Play, Like, Share and Report, and
 * its leaderboard, on a felt panel over the hub. Two columns on a wide screen, one on an upright
 * tablet; it scrolls by dragging when it's taller than the screen. Every player-made word on it
 * goes in as plain text.
 */
public partial class Sheet : CanvasLayer
{
	/** Report reasons, in the order players see them. */
	static readonly string[] Reasons = ["rude", "broken", "spam", "copied", "other"];

	public event Action<LevelCard>? Changed;
	public event Action<string>? Hidden;
	public event Action? Closed;

	LevelCard _card = null!;
	LevelDetailResponse? _detail;
	bool _liked, _liking, _closing;
	Control _root = null!, _panel = null!, _close = null!;
	Label _likes = null!, _about = null!;
	Button _like = null!, _play = null!;
	VBoxContainer _report = null!, _board = null!, _delete = null!;
	Button _reportLink = null!;

	public static Sheet Open(Node parent, LevelCard card, LevelDetailResponse? detail = null)
	{
		var s = new Sheet { Layer = 10, Name = "Sheet", _card = card, _detail = detail };
		parent.AddChild(s);
		s.Build();
		s.Fetch();
		return s;
	}

	bool Narrow => _root.GetViewportRect().Size.X <= 1000;

	void Build()
	{
		_root = new Control { MouseFilter = Control.MouseFilterEnum.Stop };
		_root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		AddChild(_root);
		var dim = new TextureRect
		{
			Texture = new GradientTexture2D
			{
				Gradient = new Gradient { Colors = [new Color(70 / 255f, 45 / 255f, 70 / 255f, 0.25f), new Color(70 / 255f, 30 / 255f, 90 / 255f, 0.5f)], Offsets = [0, 1] },
				Fill = GradientTexture2D.FillEnum.Radial, FillFrom = new Vector2(0.5f, 0.5f), FillTo = new Vector2(1.1f, 1.1f), Width = 64, Height = 64,
			},
			ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = Control.MouseFilterEnum.Stop,
		};
		dim.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		dim.GuiInput += e =>
		{
			if (e is InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) Close();
		};
		_root.AddChild(dim);
		Render();
		_root.Resized += Render;
	}

	/** Lay the sheet out for the screen as it is (again when it turns). */
	void Render()
	{
		if (_panel != null && IsInstanceValid(_panel)) _panel.QueueFree();
		if (_close != null && IsInstanceValid(_close)) _close.QueueFree();
		var view = _root.GetViewportRect().Size;
		var narrow = Narrow;
		var w = MathF.Min(narrow ? 720 : 1060, view.X - 24);
		var panel = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(22, 18)));
		_panel = panel;
		_root.AddChild(panel);
		var scroll = new DragScroll { CustomMinimumSize = new Vector2(w - 44, 0) };
		panel.AddChild(scroll);
		var content = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Pass };
		content.AddThemeConstantOverride("separation", 10);
		scroll.AddChild(content);

		var cols = narrow ? (BoxContainer)new VBoxContainer() : new HBoxContainer();
		cols.MouseFilter = Control.MouseFilterEnum.Pass;
		cols.AddThemeConstantOverride("separation", narrow ? 12 : 28);
		content.AddChild(cols);
		if (narrow) cols.AddChild(new Control { CustomMinimumSize = new Vector2(0, 30), MouseFilter = Control.MouseFilterEnum.Ignore });
		cols.AddChild(Left());
		cols.AddChild(Right());
		content.AddChild(BoardBox());

		// The close disc, at the panel's corner.
		var close = UiKit.Disc("cream", "back", 50);
		_close = close;
		if (close.GetNodeOrNull<TextureRect>("Icon") is { } ic) ic.Texture = LineIcons.Get("close", 22, "#5a3a22", 2.8f);
		close.TooltipText = Words.T("sheet.close");
		close.Pressed += Close;
		_root.AddChild(close);
		// As tall as it needs, no taller than the screen allows; in the middle.
		void Fit()
		{
			if (!IsInstanceValid(panel)) return;
			var room = view.Y - 24 - 36;
			scroll.CustomMinimumSize = new Vector2(w - 44, MathF.Min(content.GetCombinedMinimumSize().Y, room));
			panel.ResetSize();
			panel.Position = (view - panel.Size) / 2;
			panel.PivotOffset = panel.Size / 2;
			close.Position = panel.Position + new Vector2(panel.Size.X - 64, 14);
		}
		content.MinimumSizeChanged += Fit;
		Fit();
		// It drops in, settling (not for reduced motion).
		if (!Settings.Current.Access.ReduceMotion && !_shown)
		{
			_shown = true;
			panel.Modulate = new Color(1, 1, 1, 0);
			panel.RotationDegrees = -0.8f;
			var tw = panel.CreateTween().SetParallel();
			tw.TweenProperty(panel, "modulate:a", 1f, 0.25f);
			tw.TweenProperty(panel, "rotation_degrees", 0f, 0.45f).SetTrans(Tween.TransitionType.Back).SetEase(Tween.EaseType.Out);
		}
		PaintLike();
	}

	bool _shown;

	/** The picture, the numbers and the code. */
	Control Left()
	{
		var col = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsStretchRatio = 1.08f, MouseFilter = Control.MouseFilterEnum.Pass };
		col.AddThemeConstantOverride("separation", 12);
		col.AddChild(Picture.Make(_card, true));
		var facts = new GridContainer { Columns = 4, MouseFilter = Control.MouseFilterEnum.Ignore };
		facts.AddThemeConstantOverride("h_separation", 8);
		_likes = Fact(facts, Words.T("sheet.likes"), Look.Count(_card.Likes));
		Fact(facts, Words.T("sheet.plays"), Look.Count(_card.Plays));
		Fact(facts, Words.T("sheet.cleared"), _card.Plays > 0 ? Words.Pct(_card.Clears / (double)Math.Max(1, _card.Plays)) : "–");
		Fact(facts, Words.T("sheet.shared"), Since(_card.PublishedAt));
		col.AddChild(facts);
		var code = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		code.AddThemeConstantOverride("separation", 6);
		code.AddChild(UiKit.Text(Words.T("sheet.code"), 14, UiKit.Ink2, "body", 700));
		code.AddChild(UiKit.Text(Islands.Pretty(_card.Code), 16, Look.Ink3, "title", 600));
		col.AddChild(code);
		return col;
	}

	static Label Fact(GridContainer into, string name, string value)
	{
		var p = Patch.Make(new Color(1, 0.985f, 0.95f, 0.7f), 16, 6, 2);
		p.SeamIn = 4;
		p.Seam = new Color(160 / 255f, 120 / 255f, 80 / 255f, 0.38f);
		p.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		var v = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		v.AddThemeConstantOverride("separation", -2);
		var n = UiKit.Text(name, 13, UiKit.Ink2, "body", 800);
		n.HorizontalAlignment = HorizontalAlignment.Center;
		var val = UiKit.Text(value, 21, UiKit.InkStrong, "title", 600);
		val.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(n);
		v.AddChild(val);
		p.AddChild(v);
		into.AddChild(p);
		return val;
	}

	/** The world and how hard it is, the title and maker, the blurb, the actions and the report. */
	Control Right()
	{
		var col = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Pass };
		col.AddThemeConstantOverride("separation", 6);
		var kicker = new HFlowContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		kicker.AddThemeConstantOverride("h_separation", 6);
		var (felt, icon) = Look.World.GetValueOrDefault(_card.World, Look.World["meadow"]);
		kicker.AddChild(Look.Tag(Look.Chip(Look.World.ContainsKey(_card.World) ? _card.World : "meadow"), felt, 14, 34, icon));
		if (IslandCard.Difficulty(_card.Difficulty, 34) is { } d) kicker.AddChild(d);
		if (_card.Featured) kicker.AddChild(Look.Tag(Words.T("hub.featured"), "gold", 14, 34));
		var km = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		km.AddThemeConstantOverride("margin_right", Narrow ? 0 : 56);
		km.AddChild(kicker);
		col.AddChild(km);
		col.AddChild(Look.Para(_card.Title, Narrow ? 30 : 36, UiKit.InkStrong, "title", 600));
		col.AddChild(Look.By(_card.Author.Name, 16));
		_about = Look.Para(_detail != null ? About(_detail) : "…", 17, UiKit.InkStrong, "body", 700);
		var am = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		am.AddThemeConstantOverride("margin_top", 6);
		am.AddChild(_about);
		col.AddChild(am);
		var actions = new HFlowContainer { MouseFilter = Control.MouseFilterEnum.Pass };
		actions.AddThemeConstantOverride("h_separation", 8);
		actions.AddThemeConstantOverride("v_separation", 8);
		_play = UiKit.PillButton(Words.T("sheet.play"), "moss", "play", 64, true, 24);
		_play.CustomMinimumSize = new Vector2(136, 64);
		_play.Pressed += Play;
		actions.AddChild(_play);
		_like = UiKit.PillButton(Words.T("sheet.like"), "pink", null, 58, fontSize: 20);
		_like.Pressed += Like;
		actions.AddChild(_like);
		var share = UiKit.PillButton(Words.T("sheet.share"), "sky", null, 58, fontSize: 20);
		share.Icon = LineIcons.Get("share", 24, "#fffaf0", 2.2f);
		share.Pressed += Share;
		actions.AddChild(share);
		var acm = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Pass };
		acm.AddThemeConstantOverride("margin_top", 10);
		acm.AddChild(actions);
		col.AddChild(acm);
		_reportLink = new Button { Text = Words.T("sheet.report"), Flat = true, FocusMode = Control.FocusModeEnum.None, Icon = LineIcons.Get("flag", 16, "#8f5236", 2), CustomMinimumSize = new Vector2(0, 44), SizeFlagsHorizontal = Control.SizeFlags.ShrinkBegin, MouseDefaultCursorShape = Control.CursorShape.PointingHand };
		_reportLink.AddThemeFontOverride("font", UiKit.Font("body", 800));
		_reportLink.AddThemeFontSizeOverride("font_size", 15);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) _reportLink.AddThemeColorOverride(k, UiKit.Ink2);
		_reportLink.Pressed += () => ToggleReport(!_report.Visible);
		_report = new VBoxContainer { Visible = false };
		_report.AddThemeConstantOverride("separation", 8);
		_delete = new VBoxContainer { Visible = false };
		_delete.AddThemeConstantOverride("separation", 8);
		// The maker's own island: Delete in place of Report.
		if (Mine)
		{
			var del = new Button { Text = Words.T("create.delete"), Flat = true, FocusMode = Control.FocusModeEnum.None, Icon = LineIcons.Get("close", 16, "#c0405a", 2.4f), CustomMinimumSize = new Vector2(0, 44), SizeFlagsHorizontal = Control.SizeFlags.ShrinkBegin, MouseDefaultCursorShape = Control.CursorShape.PointingHand };
			del.AddThemeFontOverride("font", UiKit.Font("body", 800));
			del.AddThemeFontSizeOverride("font_size", 15);
			foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) del.AddThemeColorOverride(k, new Color("#b03a50"));
			del.Pressed += AskDelete;
			col.AddChild(del);
			col.AddChild(_delete);
			_reportLink.QueueFree();
			_report.QueueFree();
		}
		else
		{
			col.AddChild(_reportLink);
			col.AddChild(_report);
		}
		return col;
	}

	string About(LevelDetailResponse d) => d.Level.About != "" ? d.Level.About : Words.T("sheet.noAbout");

	/** The island's leaderboard. */
	Control BoardBox()
	{
		var box = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Pass };
		box.AddThemeConstantOverride("separation", 6);
		var head = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		head.AddThemeConstantOverride("separation", 8);
		head.AddChild(Look.Icon("star", 20, "#6f8f45", 2.2f));
		head.AddChild(UiKit.Text(Words.T("sheet.board"), 21, UiKit.InkStrong, "title", 600));
		box.AddChild(head);
		_board = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		_board.AddThemeConstantOverride("separation", 6);
		_board.AddChild(Muted(Words.T("sheet.fetchingBoard")));
		box.AddChild(_board);
		if (_boardData is { } b) PaintBoard(b);
		else if (_boardAway) Swap(_board, Muted(Words.T("sheet.boardAway")));
		return box;
	}

	static Label Muted(string text) => Look.Para(text, 15, UiKit.Ink2, "body", 700);

	static void Swap(Node box, params Control[] with)
	{
		foreach (var c in box.GetChildren()) c.QueueFree();
		foreach (var w in with) box.AddChild(w);
	}

	LeaderboardResponse? _boardData;
	bool _boardAway;

	/** The details (about, the player's like) and the board. */
	async void Fetch()
	{
		if (_detail == null)
			try
			{
				_detail = await Islands.Get(_card.Code);
			}
			catch (Exception e)
			{
				if (!IsInstanceValid(this) || _closing) return;
				_about.Text = e is ApiError { Code: "not_found" } ? Words.T("fail.not_found") : Words.T("sheet.fetchFailed");
			}
		if (_detail != null && IsInstanceValid(this) && !_closing)
		{
			_liked = _detail.MyLike;
			_card.Likes = _detail.Level.Likes;
			_card.Plays = _detail.Level.Plays;
			_card.Clears = _detail.Level.Clears;
			if (IsInstanceValid(_about)) _about.Text = About(_detail);
			PaintLike();
		}
		try
		{
			_boardData = await Runs.Board($"u:{_card.Code}", true, 10);
			if (IsInstanceValid(this) && !_closing) PaintBoard(_boardData);
		}
		catch
		{
			_boardAway = true;
			if (IsInstanceValid(this) && !_closing && IsInstanceValid(_board)) Swap(_board, Muted(Words.T("sheet.boardAway")));
		}
	}

	void PaintBoard(LeaderboardResponse b)
	{
		if (!IsInstanceValid(_board)) return;
		if (b.Top.Count == 0)
		{
			Swap(_board, Muted(Words.T("sheet.noScores")));
			return;
		}
		// Two columns side by side on a wide sheet, one on a narrow one.
		var rows = BoardList.Make(b.Top, b.Me, b.Around ?? [], watch: WatchRun);
		Control list = rows;
		if (!Narrow)
		{
			var kids = new List<Control>();
			foreach (var c in rows.GetChildren()) if (c is Control k) kids.Add(k);
			var half = (kids.Count + 1) / 2;
			var two = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
			two.AddThemeConstantOverride("separation", 14);
			foreach (var part in new[] { kids.GetRange(0, half), kids.GetRange(half, kids.Count - half) })
			{
				var col = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, MouseFilter = Control.MouseFilterEnum.Ignore };
				col.AddThemeConstantOverride("separation", 4);
				foreach (var k in part)
				{
					rows.RemoveChild(k);
					col.AddChild(k);
				}
				two.AddChild(col);
			}
			rows.QueueFree();
			list = two;
		}
		Swap(_board, list, Muted(Words.T("sheet.players", ("n", b.Total))));
	}

	void PaintLike()
	{
		if (!IsInstanceValid(_like)) return;
		_like.Text = _liked ? Words.T("sheet.liked") : Words.T("sheet.like");
		_like.Icon = LineIcons.Get("heart", 24, "#c0405a", 2.4f);
		if (_liked)
		{
			LineIcons.Paths.TryAdd("heartFull", LineIcons.Paths["heart"].Replace("/>", " fill=\"currentColor\"/>"));
			_like.Icon = LineIcons.Get("heartFull", 24, "#c0405a", 2.4f);
		}
		if (IsInstanceValid(_likes)) _likes.Text = Look.Count(_card.Likes);
	}

	async void Like()
	{
		if (_liking) return;
		_liking = true;
		var before = (_liked, _card.Likes);
		// Optimistic: show it at once, settle with the server's numbers.
		_liked = !_liked;
		_card.Likes = Math.Max(0, _card.Likes + (_liked ? 1 : -1));
		PaintLike();
		Changed?.Invoke(_card);
		if (_liked && !Settings.Current.Access.ReduceMotion)
		{
			_like.PivotOffset = _like.Size / 2;
			var tw = _like.CreateTween();
			tw.TweenProperty(_like, "scale", Vector2.One * 1.1f, 0.14f);
			tw.TweenProperty(_like, "scale", Vector2.One, 0.2f).SetTrans(Tween.TransitionType.Back);
		}
		try
		{
			if (!Api.Writes) throw new OfflineError();
			var r = await Islands.ToggleLike(_card.Code);
			_liked = r.Liked;
			_card.Likes = r.Likes;
		}
		catch (Exception e)
		{
			(_liked, _card.Likes) = before;
			if (IsInstanceValid(this)) Toast.Show(this, Look.Fail(e, "like"), true);
		}
		finally
		{
			_liking = false;
			if (IsInstanceValid(this))
			{
				PaintLike();
				Changed?.Invoke(_card);
			}
		}
	}

	void Share()
	{
		DisplayServer.ClipboardSet(Islands.ShareUrl(_card.Code));
		Toast.Show(this, Words.T("sheet.copied"));
	}

	async void Play()
	{
		_play.Disabled = true;
		try
		{
			var d = _detail ?? await Islands.Get(_card.Code);
			Island.Play(GetTree(), d);
		}
		catch (Exception e)
		{
			if (!IsInstanceValid(this)) return;
			_play.Disabled = false;
			Toast.Show(this, e is ApiError { Code: "not_found" } ? Words.T("load.islandGone") : Words.T("load.islandAway"), true);
		}
	}

	/** Watch a row's run on this island (Play/Watch.cs); back from it, this sheet opens again. */
	void WatchRun(BoardRow row) =>
		Driftlings.Play.Watch.Start(GetTree(), $"u:{_card.Code}", row, null, why =>
		{
			if (IsInstanceValid(this)) Toast.Show(this, why, true);
		});

	/** The island is the player's own (its maker may take it down). */
	bool Mine => Account.Player is { } me && me.Id == _card.Author.Id;

	/** "Delete": asked once more, then the island taken down from the community. */
	void AskDelete()
	{
		Swap(_delete);
		_delete.Visible = true;
		var box = Patch.Make(new Color(1, 0.965f, 0.91f, 0.75f), 18, 14, 0);
		box.Seam = new Color(192 / 255f, 80 / 255f, 58 / 255f, 0.45f);
		var v = new VBoxContainer();
		v.AddThemeConstantOverride("separation", 8);
		box.AddChild(v);
		v.AddChild(Look.Para(Words.T("isles.confirmDelete", ("name", _card.Title)), 16, UiKit.InkStrong, "body", 800));
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 12);
		var yes = UiKit.PillButton(Words.T("create.delete"), "rose", null, 50, fontSize: 17);
		row.AddChild(yes);
		var no = new Button { Text = Words.T("sheet.neverMind"), Flat = true, FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand, CustomMinimumSize = new Vector2(0, 44) };
		no.AddThemeFontOverride("font", UiKit.Font("body", 800));
		no.AddThemeFontSizeOverride("font_size", 15);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) no.AddThemeColorOverride(k, UiKit.Ink2);
		no.Pressed += () =>
		{
			Swap(_delete);
			_delete.Visible = false;
		};
		row.AddChild(no);
		v.AddChild(row);
		var msg = Look.Para("", 14, Look.Warn, "body", 800);
		msg.Visible = false;
		v.AddChild(msg);
		yes.Pressed += async () =>
		{
			yes.Disabled = true;
			try
			{
				if (!Api.Writes) throw new OfflineError();
				await Islands.Delete(_card.Code);
				// (The island's draft in Create is no longer shared.)
				foreach (var d in Create.Drafts.List())
					if (d.Published?.Code == _card.Code)
					{
						d.Published = null;
						Create.Drafts.Put(d);
					}
				if (!IsInstanceValid(this)) return;
				Toast.Show(GetParent(), Words.T("sheet.deleted"));
				Hidden?.Invoke(_card.Code);
				Close();
			}
			catch (Exception e)
			{
				if (!IsInstanceValid(msg)) return;
				msg.Text = Look.Fail(e, "delete");
				msg.Visible = true;
				yes.Disabled = false;
			}
		};
		_delete.AddChild(box);
	}

	void ToggleReport(bool open)
	{
		_report.Visible = open;
		if (open) BuildReport();
	}

	void BuildReport()
	{
		Swap(_report);
		var box = Patch.Make(new Color(1, 0.965f, 0.91f, 0.75f), 18, 14, 0);
		box.Seam = new Color(192 / 255f, 80 / 255f, 58 / 255f, 0.45f);
		var v = new VBoxContainer();
		v.AddThemeConstantOverride("separation", 8);
		box.AddChild(v);
		v.AddChild(UiKit.Text(Words.T("sheet.ask"), 17, UiKit.InkStrong, "title", 600));
		string? reason = null;
		var chips = new HFlowContainer();
		chips.AddThemeConstantOverride("h_separation", 6);
		chips.AddThemeConstantOverride("v_separation", 4);
		var buttons = new List<Button>();
		var send = UiKit.PillButton(Words.T("sheet.send"), "peach", null, 50, fontSize: 17);
		send.Disabled = true;
		foreach (var r in Reasons)
		{
			var b = UiKit.PillButton(Words.T($"sheet.reason.{r}"), "stone", null, 44, fontSize: 15);
			var id = r;
			b.Pressed += () =>
			{
				reason = id;
				for (var k = 0; k < buttons.Count; k++)
					foreach (var s in new[] { "normal", "hover", "pressed", "focus", "disabled" })
						buttons[k].AddThemeStyleboxOverride(s, UiKit.Pill(Reasons[k] == id ? "peach" : "stone", 44, 18, 6));
				send.Disabled = false;
			};
			buttons.Add(b);
			chips.AddChild(b);
		}
		v.AddChild(chips);
		var note = new TextEdit { PlaceholderText = Words.T("sheet.notePlaceholder"), CustomMinimumSize = new Vector2(0, 66), WrapMode = TextEdit.LineWrappingMode.Boundary, TooltipText = Words.T("sheet.noteLabel") };
		var nb = new StyleBoxFlat { BgColor = new Color("#fffaf0"), CornerRadiusTopLeft = 14, CornerRadiusTopRight = 14, CornerRadiusBottomLeft = 14, CornerRadiusBottomRight = 14, ContentMarginLeft = 12, ContentMarginRight = 12, ContentMarginTop = 8, ContentMarginBottom = 8, BorderColor = new Color(160 / 255f, 120 / 255f, 80 / 255f, 0.5f) };
		nb.SetBorderWidthAll(2);
		note.AddThemeStyleboxOverride("normal", nb);
		note.AddThemeStyleboxOverride("focus", nb);
		note.AddThemeFontOverride("font", UiKit.Font("body", 700));
		note.AddThemeFontSizeOverride("font_size", 15);
		note.AddThemeColorOverride("font_color", UiKit.InkStrong);
		note.AddThemeColorOverride("font_placeholder_color", new Color(UiKit.Ink2, 0.75f));
		note.TextChanged += () =>
		{
			if (note.Text.Length > Limits.ReportNoteMax) note.Text = note.Text[..Limits.ReportNoteMax];
		};
		v.AddChild(note);
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 12);
		row.AddChild(send);
		var cancel = new Button { Text = Words.T("sheet.neverMind"), Flat = true, FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand, CustomMinimumSize = new Vector2(0, 44) };
		cancel.AddThemeFontOverride("font", UiKit.Font("body", 800));
		cancel.AddThemeFontSizeOverride("font_size", 15);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) cancel.AddThemeColorOverride(k, UiKit.Ink2);
		cancel.Pressed += () => ToggleReport(false);
		row.AddChild(cancel);
		v.AddChild(row);
		var msg = Look.Para("", 14, Look.Warn, "body", 800);
		msg.Visible = false;
		v.AddChild(msg);
		send.Pressed += async () =>
		{
			if (reason == null) return;
			send.Disabled = true;
			try
			{
				if (!Api.Writes) throw new OfflineError();
				var r = await Islands.Report(_card.Code, reason, note.Text);
				if (!IsInstanceValid(box)) return;
				var thanks = Look.Para(r.Hidden ? Words.T("sheet.thanksHidden") : Words.T("sheet.thanks"), 15, UiKit.Ok, "body", 800);
				Swap(v, thanks);
				if (r.Hidden) Hidden?.Invoke(_card.Code);
			}
			catch (Exception e)
			{
				if (!IsInstanceValid(msg)) return;
				msg.Text = Look.Fail(e, "report");
				msg.Visible = true;
				send.Disabled = false;
			}
		};
		_report.AddChild(box);
	}

	/** When it was shared, in a word or two. */
	static string Since(long at)
	{
		var days = (int)Math.Floor((Telemetry.Now - at) / 86_400_000.0);
		if (days < 1) return Words.T("sheet.today");
		if (days < 2) return Words.T("sheet.yesterday");
		if (days < 30) return Words.T("sheet.days", ("n", days));
		if (days < 365) return Words.T("sheet.months", ("n", days / 30));
		return Words.T("sheet.years", ("n", days / 365));
	}

	public void Close()
	{
		if (_closing) return;
		_closing = true;
		Closed?.Invoke();
		var tw = CreateTween();
		tw.TweenProperty(_root, "modulate:a", 0f, 0.18f);
		tw.TweenCallback(Callable.From(QueueFree));
	}

	public override void _Input(InputEvent e)
	{
		if (_closing || e is not InputEventKey { Pressed: true, Echo: false, Keycode: Key.Escape }) return;
		GetViewport().SetInputAsHandled();
		Close();
	}
}
