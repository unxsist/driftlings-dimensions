using System;
using System.Collections.Generic;
using System.Threading;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * The community hub (apps/game/src/v2/hub/hub.ts; scenes/community.tscn): islands other players
 * made, on a felt board in a frame of lashed logs. Tabs (New, Top, Hot, Featured, Mine), a search,
 * world chips, and pages of island cards that keep coming as you scroll. Tapping a card opens its
 * sheet (play, like, share, report, leaderboard). The Leaderboards tab has the campaign's boards
 * (Boards.cs). When no server answers, the board says so kindly instead.
 *
 * Arguments: `--hub` starts here; `--tab <id>`, `--board <pick>`, `--world <id>`, `--q <words>`,
 * `--open <code>` (an island's sheet), `--account` (the chip's popover); `--ugc <code>` plays an
 * island straight away.
 */
public partial class HubPage : Control
{
	/** The hub's tabs: the island lists, and the campaign's leaderboards (felt, icon). */
	static readonly (string id, string felt, string icon)[] TabList =
	[
		("new", "moss", "spark"), ("top", "sky", "star"), ("hot", "coral", "hot"), ("featured", "lilac", "featured"), ("mine", "pink", "driftling"), ("boards", "stone", "trophy"),
	];

	/** An island whose sheet opens on arrival (back from playing it), and a tab and board to show. */
	public static string? Open;
	public static (string tab, string? board)? Want;

	string _tab = "new";
	string? _world;
	string _q = "";
	string? _cursor;
	readonly List<LevelCard> _cards = [];
	bool _loading;
	ServerStatus? _status;
	int _seq;
	CancellationTokenSource? _cancel;

	Shell _shell = null!;
	readonly List<Button> _tabs = [];
	DragScroll _scroll = null!;
	VBoxContainer _list = null!;
	Control _toolbar = null!;
	GridContainer _grid = null!;
	Button _more = null!;
	CenterContainer _state = null!;
	LineEdit _search = null!;
	Button _clear = null!;
	readonly List<(string world, PanelContainer chip)> _chips = [];
	Boards _boards = null!;
	Sheet? _sheet;
	LoadingCard? _card;
	double _debounce = -1;

	/** `--hub` or `--ugc <code>` at launch: the level scene hands over to the hub. True if it did. */
	public static bool Starts(Node main)
	{
		var a = Main.Args;
		if (!a.ContainsKey("hub") && !a.ContainsKey("ugc")) return false;
		// (Once: the level scene comes back later for whatever is played.)
		if (a.TryGetValue("ugc", out var code) && code != "1") _ugc = code;
		a.Remove("hub");
		a.Remove("ugc");
		main.GetTree().CallDeferred(SceneTree.MethodName.ChangeSceneToFile, "res://scenes/community.tscn");
		return true;
	}

	public override void _Ready()
	{
		SetAnchorsPreset(LayoutPreset.FullRect);
		Look.Icons();
		// (Quiet, as the web's hub: no title music here.)
		Audio.Sound.Me?.SetWorld(Audio.Sound.Quiet);
		var a = Main.Args;
		// Where to start: what the last screen asked for, else the arguments (captures).
		var board = a.GetValueOrDefault("board");
		if (Want is { } w)
		{
			_tab = w.tab;
			Want = null;
			board = w.board ?? board;
		}
		if (a.TryGetValue("tab", out var tab) && Array.Exists(TabList, t => t.id == tab)) _tab = tab;
		if (a.TryGetValue("world", out var world) && Array.IndexOf(Look.Worlds, world) >= 0) _world = world;
		if (a.TryGetValue("q", out var q) && q != "1") _q = q;
		var open = Open ?? (a.TryGetValue("open", out var o) && o != "1" ? o : null);
		Open = null;
		Island.Forget();

		_shell = Shell.Build(this, Words.T("hub.title"), Words.T("hub.menu"));
		_shell.Back.Pressed += ToMenu;
		_shell.Back.TooltipText = Words.T("hub.menuAria");
		foreach (var (id, felt, icon) in TabList)
		{
			var b = Shell.Tab(Words.T($"hub.tab.{id}"), icon, felt);
			b.Pressed += () => PickTab(id);
			_shell.Tabs.AddChild(b);
			_tabs.Add(b);
		}
		_shell.Tabs.Resized += FitTabs;

		// The islands: a toolbar and the cards, in one list that drags.
		_scroll = new DragScroll { SizeFlagsVertical = SizeFlags.ExpandFill };
		_scroll.GetVScrollBar().ValueChanged += _ => NearEnd();
		_shell.Board.AddChild(_scroll);
		_list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
		_list.AddThemeConstantOverride("separation", 14);
		_scroll.AddChild(_list);
		_toolbar = Toolbar();
		_list.AddChild(_toolbar);
		_grid = new GridContainer { Columns = 4, SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
		_grid.AddThemeConstantOverride("h_separation", 16);
		_grid.AddThemeConstantOverride("v_separation", 18);
		_list.AddChild(_grid);
		_more = UiKit.PillButton(Words.T("hub.more"), "cream", null, 52, fontSize: 18);
		_more.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
		_more.Visible = false;
		_more.Pressed += () => LoadPage(false);
		_list.AddChild(_more);
		_state = new CenterContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill, Visible = false, MouseFilter = MouseFilterEnum.Pass };
		_list.AddChild(_state);
		_scroll.Resized += FitGrid;

		// The campaign's boards.
		_boards = new Boards(board);
		_boards.Visible = false;
		_boards.Offline += Health.MarkOffline;
		_shell.Board.AddChild(_boards);

		PaintControls();
		Health.Changed += ApplyStatus;
		Words.Changed += Relaunch;
		if (a.ContainsKey("shot")) AddChild(new Tools.Capture());
		Start(open);
	}

	public override void _ExitTree()
	{
		Health.Changed -= ApplyStatus;
		Words.Changed -= Relaunch;
		_cancel?.Cancel();
	}

	/** The words changed language: the hub comes again in them. */
	void Relaunch() => GetTree().ReloadCurrentScene();

	async void Start(string? open)
	{
		_card = LoadingCard.Show(this, Words.T("hub.title"));
		_card.Stage(Words.T("load.rowing"));
		// `--ugc <code>`: straight into an island (the hub only shows if it can't come, and says why).
		string? missed = null;
		if (_ugc is { } ugc)
		{
			_ugc = null;
			missed = await Island.Fetch(GetTree(), ugc);
			if (missed == null) return;
		}
		Quietly(Account.MeIfAny());
		var status = await Health.Status();
		if (!IsInsideTree()) return;
		_card.Stage(Words.T("load.unpacking"));
		ApplyStatus(status);
		// The first page (or a state card) before the loading card goes.
		while (_loading && IsInsideTree()) await ToSignal(GetTree().CreateTimer(0.05), SceneTreeTimer.SignalName.Timeout);
		if (!IsInsideTree()) return;
		_card.Close();
		_card = null;
		if (missed != null) Toast.Show(this, missed, true);
		if (open != null && status == ServerStatus.Online)
		{
			try
			{
				var d = await Islands.Get(Islands.Clean(open));
				if (IsInsideTree()) OpenSheet(d.Level, d);
			}
			catch (Exception e)
			{
				GD.Print($"[hub] couldn't open {open}: {e.Message}");
			}
		}
		if (Main.Args.ContainsKey("account")) _shell.Chip.Toggle(true);
	}

	/** An island to play at once (`--ugc <code>`). */
	static string? _ugc;

	/** Ask, and never mind if it doesn't come (the chip shows "Guest" meanwhile). */
	static async void Quietly(System.Threading.Tasks.Task t)
	{
		try
		{
			await t;
		}
		catch (Exception)
		{
			/* out of reach: the chip says "Guest" */
		}
	}

	void ToMenu() => GetTree().ChangeSceneToFile("res://scenes/menu.tscn");

	// ─── The toolbar: search and world chips ───

	Control Toolbar()
	{
		var bar = new HFlowContainer { MouseFilter = MouseFilterEnum.Pass };
		bar.AddThemeConstantOverride("h_separation", 14);
		bar.AddThemeConstantOverride("v_separation", 10);
		var search = UiKit.Panel(UiKit.Pill("cream", 54, 18, 0));
		search.CustomMinimumSize = new Vector2(300, 54);
		search.SizeFlagsHorizontal = SizeFlags.ExpandFill;
		search.SizeFlagsVertical = SizeFlags.ShrinkCenter;
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 6);
		row.AddChild(Look.Icon("search", 22, "#6e3a22", 2.4f));
		_search = new LineEdit { Text = _q, PlaceholderText = Words.T("hub.search"), MaxLength = 100, SizeFlagsHorizontal = SizeFlags.ExpandFill, Flat = true, CaretBlink = true, VirtualKeyboardType = LineEdit.VirtualKeyboardTypeEnum.Default };
		_search.AddThemeFontOverride("font", UiKit.Font("body", 700));
		_search.AddThemeFontSizeOverride("font_size", 17);
		_search.AddThemeColorOverride("font_color", UiKit.InkStrong);
		_search.AddThemeColorOverride("font_placeholder_color", new Color(UiKit.Ink2, 0.75f));
		_search.AddThemeColorOverride("caret_color", UiKit.InkStrong);
		_search.AddThemeStyleboxOverride("normal", new StyleBoxEmpty());
		_search.AddThemeStyleboxOverride("focus", new StyleBoxEmpty());
		_search.TooltipText = Words.T("hub.searchLabel");
		_search.TextChanged += t =>
		{
			_clear.Visible = t != "";
			_debounce = 0.32;
		};
		_search.TextSubmitted += t =>
		{
			_debounce = -1;
			SetQuery(t);
		};
		row.AddChild(_search);
		_clear = new Button { Flat = true, FocusMode = FocusModeEnum.None, CustomMinimumSize = new Vector2(44, 44), Icon = LineIcons.Get("clear", 18, "#6e3a22", 2.6f), Visible = _q != "", MouseDefaultCursorShape = CursorShape.PointingHand, TooltipText = Words.T("hub.clearSearch") };
		_clear.Pressed += () => SetQuery("", true);
		row.AddChild(_clear);
		search.AddChild(row);
		bar.AddChild(search);
		// (The chips stay one row: beside the search where there's room, else under it.)
		var chips = new HBoxContainer { MouseFilter = MouseFilterEnum.Pass, SizeFlagsHorizontal = SizeFlags.ShrinkEnd, SizeFlagsVertical = SizeFlags.ShrinkCenter };
		chips.AddThemeConstantOverride("separation", 6);
		foreach (var w in Look.Worlds)
		{
			var chip = new PanelContainer { MouseFilter = MouseFilterEnum.Stop, MouseDefaultCursorShape = CursorShape.PointingHand, CustomMinimumSize = new Vector2(0, 48) };
			var cr = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
			cr.AddThemeConstantOverride("separation", 6);
			chip.AddChild(cr);
			var world = w;
			chip.GuiInput += e =>
			{
				if (e is InputEventMouseButton { ButtonIndex: MouseButton.Left, Pressed: false } mb && chip.GetGlobalRect().HasPoint(mb.GlobalPosition))
				{
					Audio.Sound.Me?.Sfx("uiClick");
					PickWorld(_world == world ? null : world);
				}
			};
			chip.MouseEntered += () => Audio.Sound.Me?.Sfx("uiHover");
			chips.AddChild(chip);
			_chips.Add((w, chip));
		}
		bar.AddChild(chips);
		return bar;
	}

	/** A world chip, picked (its felt) or not (stone). */
	void PaintChip(string world, PanelContainer chip)
	{
		var on = _world == world;
		var (felt, icon) = Look.World[world];
		chip.AddThemeStyleboxOverride("panel", UiKit.Pill(on ? felt : "stone", 48, 16, 4));
		var row = chip.GetChild<HBoxContainer>(0);
		foreach (var c in row.GetChildren()) c.QueueFree();
		var ink = on ? "#fffaf0" : "#6e3a22";
		row.AddChild(Look.Icon(icon, 18, ink, 2.2f));
		var l = UiKit.Text(Look.Chip(world), 16, on ? new Color("#fffaf0") : Look.Ink3, "title", 600);
		if (on)
		{
			l.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.6f));
			l.AddThemeConstantOverride("outline_size", 4);
		}
		l.VerticalAlignment = VerticalAlignment.Center;
		row.AddChild(l);
		chip.Modulate = on ? new Color(1.06f, 1.05f, 1.0f) : Colors.White;
	}

	// ─── State ───

	void PaintControls()
	{
		var online = _status == ServerStatus.Online;
		for (var k = 0; k < TabList.Length; k++)
		{
			Shell.PaintTab(_tabs[k], TabList[k].id == _tab, _tight, !online && _status != null);
			_tabs[k].Disabled = _status != null && !online;
		}
		foreach (var (w, chip) in _chips) PaintChip(w, chip);
	}

	bool _tight;

	/** The tabs' names each on one line: where a language's don't all fit, the row goes a little tighter (no icons). */
	void FitTabs()
	{
		var room = _shell.Tabs.Size.X - 24;
		var need = 0f;
		foreach (var t in _tabs) need += t.GetCombinedMinimumSize().X + 6;
		var tight = _tight ? need + _tabs.Count * 50 > room : need > room;
		if (tight == _tight) return;
		_tight = tight;
		CallDeferred(MethodName.PaintControls);
	}

	/** Islands or leaderboards on the board (while the community is reachable). */
	void PaintView()
	{
		var online = _status == ServerStatus.Online;
		var onBoards = online && _tab == "boards";
		_toolbar.Visible = online && !onBoards;
		_scroll.Visible = !onBoards;
		_boards.Visible = onBoards;
		if (onBoards)
		{
			_more.Visible = false;
			_state.Visible = false;
			_boards.Open();
		}
	}

	void PickTab(string tab)
	{
		if (tab == _tab) return;
		_tab = tab;
		PaintControls();
		PaintView();
		if (tab != "boards") LoadPage(true);
	}

	void PickWorld(string? w)
	{
		_world = w;
		PaintControls();
		LoadPage(true);
	}

	void SetQuery(string q, bool focus = false)
	{
		if (_search.Text != q) _search.Text = q;
		_clear.Visible = q != "";
		if (focus) _search.GrabFocus();
		if (q.Trim() == _q.Trim()) return;
		_q = q;
		LoadPage(true);
	}

	public override void _Process(double delta)
	{
		if (_debounce < 0) return;
		_debounce -= delta;
		if (_debounce < 0) SetQuery(_search.Text);
	}

	// ─── Pages of cards ───

	/** Columns for the board's width: cards at least 236 points wide (210 on a narrower screen). */
	void FitGrid()
	{
		var w = _scroll.Size.X - 14;
		var narrow = GetViewportRect().Size.X <= 1000;
		var min = narrow ? 210f : 236f;
		var gap = narrow ? 12f : 16f;
		var cols = Math.Max(1, (int)((w + gap) / (min + gap)));
		_grid.AddThemeConstantOverride("h_separation", (int)gap);
		_grid.AddThemeConstantOverride("v_separation", narrow ? 14 : 18);
		if (_grid.Columns != cols) _grid.Columns = cols;
		// (Every card the same width: each at least the least, the rest of the room shared out.)
		var least = MathF.Min(min, (w - gap * (cols - 1)) / cols);
		foreach (var c in _grid.GetChildren())
			if (c is Control k)
			{
				k.CustomMinimumSize = new Vector2(least, 0);
				k.SizeFlagsHorizontal = SizeFlags.ExpandFill;
			}
	}

	void OpenCard(LevelCard card) => OpenSheet(card, null);

	void OpenSheet(LevelCard card, LevelDetailResponse? detail)
	{
		_sheet?.Close();
		_sheet = Sheet.Open(this, card, detail);
		_sheet.Changed += c =>
		{
			var k = _cards.FindIndex(x => x.Code == c.Code);
			if (k >= 0) _cards[k] = c;
			Replace(c);
		};
		_sheet.Hidden += code =>
		{
			_cards.RemoveAll(x => x.Code == code);
			_grid.GetNodeOrNull(code)?.QueueFree();
		};
		_sheet.Closed += () => _sheet = null;
	}

	void Replace(LevelCard c)
	{
		if (_grid.GetNodeOrNull<Control>(c.Code) is not { } old) return;
		var at = old.GetIndex();
		var fresh = IslandCard.Make(c, OpenCard);
		fresh.CustomMinimumSize = old.CustomMinimumSize;
		old.Name = "old";
		old.QueueFree();
		_grid.AddChild(fresh);
		_grid.MoveChild(fresh, at);
	}

	async void LoadPage(bool reset)
	{
		if (_status != ServerStatus.Online || _tab == "boards") return;
		if (!reset && (_loading || _cursor == null)) return;
		var seq = ++_seq;
		_cancel?.Cancel();
		var cancel = _cancel = new CancellationTokenSource();
		_loading = true;
		if (reset)
		{
			_cards.Clear();
			_cursor = null;
			_scroll.Halt();
			_scroll.ScrollVertical = 0;
			foreach (var c in _grid.GetChildren()) c.QueueFree();
			for (var i = 0; i < 8; i++) _grid.AddChild(IslandCard.Skeleton());
		}
		else for (var i = 0; i < 4; i++) _grid.AddChild(IslandCard.Skeleton());
		FitGrid();
		_state.Visible = false;
		_more.Visible = false;
		try
		{
			var r = await Islands.List(new Islands.Query(_tab, _q, _world, reset ? null : _cursor), cancel.Token);
			if (seq != _seq || !IsInsideTree()) return;
			foreach (var c in _grid.GetChildren()) if (c is not Pressable) c.QueueFree();
			foreach (var c in r.Levels)
			{
				if (_cards.Exists(x => x.Code == c.Code)) continue;
				_cards.Add(c);
				_grid.AddChild(IslandCard.Make(c, OpenCard));
			}
			FitGrid();
			_cursor = r.Next;
			_more.Visible = r.Next != null;
			if (_cards.Count == 0) ShowEmpty();
		}
		catch (Exception e)
		{
			if (seq != _seq || cancel.IsCancellationRequested || !IsInsideTree()) return;
			foreach (var c in _grid.GetChildren()) c.QueueFree();
			if (e is OfflineError)
			{
				Health.MarkOffline();
				return;
			}
			ShowProblem(e is ApiError ? Look.Fail(e, "list") : Words.T("hub.fetchFailed"));
		}
		finally
		{
			if (seq == _seq) _loading = false;
		}
	}

	/** More cards as the end of the list comes into view. */
	void NearEnd()
	{
		var bar = _scroll.GetVScrollBar();
		if (_more.Visible && bar.Value + bar.Page > bar.MaxValue - 400) LoadPage(false);
	}

	// ─── Board states: empty, offline, outdated, a problem ───

	void StateCard(Control pic, string title, string text, params Control[] actions)
	{
		foreach (var c in _state.GetChildren()) c.QueueFree();
		var col = new VBoxContainer { CustomMinimumSize = new Vector2(MathF.Min(600, _scroll.Size.X - 20), 0), MouseFilter = MouseFilterEnum.Pass };
		col.AddThemeConstantOverride("separation", 8);
		pic.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
		col.AddChild(pic);
		var h = Look.Para(title, 30, UiKit.InkStrong, "title", 600, true);
		col.AddChild(h);
		var p = Look.Para(text, 17, UiKit.Ink2, "body", 700, true);
		p.CustomMinimumSize = new Vector2(0, 0);
		col.AddChild(p);
		if (actions.Length > 0)
		{
			var row = new HFlowContainer { Alignment = FlowContainer.AlignmentMode.Center };
			row.AddThemeConstantOverride("h_separation", 12);
			foreach (var a in actions) row.AddChild(a);
			var m = new MarginContainer();
			m.AddThemeConstantOverride("margin_top", 10);
			m.AddChild(row);
			col.AddChild(m);
		}
		_state.AddChild(col);
		_state.Visible = true;
		_state.CustomMinimumSize = new Vector2(0, MathF.Min(520, _scroll.Size.Y - 20));
	}

	void ShowEmpty()
	{
		var searching = _q.Trim() != "" || _world != null;
		var q = _q.Trim();
		var world = _world != null ? Words.T($"world.{_world}.name") : "";
		var text = searching
			? q != "" && world != "" ? Words.T("hub.noMatchBoth", ("q", q), ("world", world)) : q != "" ? Words.T("hub.noMatch", ("q", q)) : Words.T("hub.noMatchWorld", ("world", world))
			: Words.T($"hub.empty.{_tab}");
		var actions = new List<Control>();
		if (searching)
		{
			var all = UiKit.PillButton(Words.T("hub.showAll"), "cream", null, 56, fontSize: 19);
			all.Pressed += () =>
			{
				_world = null;
				PaintControls();
				_search.Text = "";
				_clear.Visible = false;
				_q = "";
				LoadPage(true);
			};
			actions.Add(all);
		}
		StateCard(UiKit.Picture("bloom", 150), searching ? Words.T("hub.nothing") : Words.T("hub.quiet"), text, [.. actions]);
	}

	void ShowProblem(string text)
	{
		var again = UiKit.PillButton(Words.T("hub.tryAgain"), "moss", null, 56, fontSize: 19);
		again.Pressed += () => LoadPage(true);
		StateCard(UiKit.Picture("head_home", 96), Words.T("hub.tangle"), text, again);
	}

	void ShowOffline()
	{
		foreach (var c in _grid.GetChildren()) c.QueueFree();
		_more.Visible = false;
		var waiting = Queue.Waiting.Count;
		var retry = UiKit.PillButton(Words.T("hub.tryAgain"), "moss", "restart", 56, fontSize: 19);
		retry.Pressed += async () =>
		{
			retry.Disabled = true;
			retry.Text = Words.T("hub.looking");
			var s = await Health.Status(true);
			if (s == ServerStatus.Offline && IsInstanceValid(retry))
			{
				retry.Disabled = false;
				retry.Text = Words.T("hub.tryAgain");
				// A little shake: still out of reach.
				if (!Settings.Current.Access.ReduceMotion)
				{
					var tw = retry.CreateTween();
					foreach (var r in new[] { -2f, 2f, -1f, 0f }) tw.TweenProperty(retry, "rotation_degrees", r, 0.1f);
				}
			}
		};
		var camp = new Button { Text = Words.T("hub.campaign"), FocusMode = FocusModeEnum.None, CustomMinimumSize = new Vector2(0, 56), MouseDefaultCursorShape = CursorShape.PointingHand };
		var plank = UiKit.Nine("plank", new(56, 60), new(18, 22), new(22, 6));
		foreach (var k in new[] { "normal", "hover", "pressed", "focus" }) camp.AddThemeStyleboxOverride(k, plank);
		camp.AddThemeFontOverride("font", UiKit.Font("title", 600));
		camp.AddThemeFontSizeOverride("font_size", 19);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color" }) camp.AddThemeColorOverride(k, UiKit.InkStrong);
		camp.Pressed += () => GetTree().ChangeSceneToFile("res://scenes/galaxy.tscn");
		// A lantern and a Driftling adrift together in the clouds.
		var pic = new Control { CustomMinimumSize = new Vector2(240, 180), MouseFilter = MouseFilterEnum.Ignore };
		var lantern = new TextureRect { Texture = UiKit.Sprite("lantern", 124f / 236f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, MouseFilter = MouseFilterEnum.Ignore };
		lantern.Size = new Vector2(76, 124);
		lantern.Position = new Vector2(44, 4);
		lantern.RotationDegrees = -6;
		pic.AddChild(lantern);
		var head = UiKit.Picture("head_home", 112);
		head.Position = new Vector2(240 - 40 - 112, 54);
		head.RotationDegrees = 8;
		pic.AddChild(head);
		if (!Settings.Current.Access.ReduceMotion)
			pic.Ready += () =>
			{
				var tw = pic.CreateTween().SetLoops();
				tw.TweenProperty(pic, "position:y", -9f, 2.5f).AsRelative().SetTrans(Tween.TransitionType.Sine);
				tw.TweenProperty(pic, "position:y", 9f, 2.5f).AsRelative().SetTrans(Tween.TransitionType.Sine);
			};
		StateCard(pic, Words.T("hub.offlineTitle"), waiting > 0 ? Words.T("hub.offlineWaiting", ("n", waiting)) : Words.T("hub.offline"), retry, camp);
	}

	void ShowOutdated()
	{
		foreach (var c in _grid.GetChildren()) c.QueueFree();
		_more.Visible = false;
		// (A native game updates through its store or a download, not here: "Check again" asks the
		// server once more, which says so if it's moved back or the game has been updated meanwhile.)
		var again = UiKit.PillButton(Words.T("hub.reload"), "moss", "restart", 56, fontSize: 19);
		again.Pressed += async () =>
		{
			again.Disabled = true;
			var s = await Health.Status(true);
			if (s == ServerStatus.Outdated && IsInstanceValid(again)) again.Disabled = false;
		};
		StateCard(UiKit.Picture("head_home", 96), Words.T("hub.outdatedTitle"), Words.T("hub.outdated"), again);
	}

	void ApplyStatus(ServerStatus s)
	{
		if (!IsInsideTree()) return;
		var was = _status;
		_status = s;
		PaintControls();
		PaintView();
		if (s == ServerStatus.Offline) ShowOffline();
		else if (s == ServerStatus.Outdated) ShowOutdated();
		else if (was != ServerStatus.Online && _tab != "boards") LoadPage(true);
	}

	// ─── Keys ───

	public override void _UnhandledInput(InputEvent e)
	{
		if (e is not InputEventKey { Pressed: true, Echo: false } k) return;
		if (k.Keycode == Key.Escape)
		{
			GetViewport().SetInputAsHandled();
			if (_shell.Chip.Open)
			{
				_shell.Chip.Toggle(false);
				return;
			}
			if (_sheet != null) return;
			if (_search.HasFocus() && _search.Text != "")
			{
				SetQuery("", true);
				return;
			}
			ToMenu();
		}
		else if (k.Keycode == Key.Slash && _toolbar.Visible && !_search.HasFocus())
		{
			GetViewport().SetInputAsHandled();
			_search.GrabFocus();
		}
		else if (k.Keycode == Key.F11) Main.ToggleFullscreen();
	}
}
