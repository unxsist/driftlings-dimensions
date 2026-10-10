using System;
using System.Collections.Generic;
using System.Threading;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * The hub's Leaderboards tab (hub/boards.ts): every campaign board, grouped by world. On the left,
 * the boards to pick from: the overall board, each world's and each of its levels' (with the
 * player's stars and place on each); on the right, the board picked, with how it's counted, the
 * player's own standing and the rows around them. On an upright tablet the picks run across the
 * top and the whole board scrolls as one. Out of reach, the hub's own card shows instead.
 */
public partial class Boards : MarginContainer
{
	const int Top = 20;

	/** No server answered (the hub then says so). */
	public event Action? Offline;

	string _pick;
	StandingsIndexResponse? _index;
	int _seq;
	CancellationTokenSource? _cancel;
	bool? _narrow;
	VBoxContainer _nav = null!, _panel = null!;
	readonly Dictionary<string, Patch> _items = [];

	public Boards(string? pick)
	{
		_pick = IsPick(pick) ? pick! : "overall";
		SizeFlagsHorizontal = SizeFlags.ExpandFill;
		SizeFlagsVertical = SizeFlags.ExpandFill;
		MouseFilter = MouseFilterEnum.Pass;
		Resized += () =>
		{
			var narrow = GetViewportRect().Size.X <= 900;
			if (narrow == _narrow) return;
			_narrow = narrow;
			Lay();
		};
	}

	/** The board on show. */
	public string Pick => _pick;

	static bool IsPick(string? v) => v != null && (v == "overall" || (v.StartsWith("world:") && Array.IndexOf(Look.Worlds, v[6..]) >= 0) || (v.StartsWith("c:") && v.Length > 2));

	/** Show it (fetching the boards' index the first time). */
	public void Open()
	{
		Visible = true;
		if (_narrow == null)
		{
			_narrow = GetViewportRect().Size.X <= 900;
			Lay();
		}
		if (_index == null) Load();
	}

	/** Lay out the picks and the board for the width there is. */
	void Lay()
	{
		foreach (var c in GetChildren()) c.QueueFree();
		_items.Clear();
		_nav = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
		_nav.AddThemeConstantOverride("separation", 10);
		_panel = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
		_panel.AddThemeConstantOverride("separation", 12);
		if (_narrow == true)
		{
			var outer = new DragScroll { SizeFlagsVertical = SizeFlags.ExpandFill };
			AddChild(outer);
			var col = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
			col.AddThemeConstantOverride("separation", 16);
			outer.AddChild(col);
			var across = new DragScroll { HorizontalScrollMode = ScrollContainer.ScrollMode.ShowNever, VerticalScrollMode = ScrollContainer.ScrollMode.Disabled };
			_nav = new VBoxContainer { MouseFilter = MouseFilterEnum.Pass };
			across.AddChild(_navRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Pass });
			_navRow.AddThemeConstantOverride("separation", 10);
			col.AddChild(across);
			col.AddChild(_panel);
		}
		else
		{
			_navRow = null;
			var row = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
			row.AddThemeConstantOverride("separation", 22);
			AddChild(row);
			var left = new DragScroll { CustomMinimumSize = new Vector2(GetViewportRect().Size.X > 1100 ? 320 : 270, 0), SizeFlagsVertical = SizeFlags.ExpandFill };
			var nm = new MarginContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
			nm.AddThemeConstantOverride("margin_right", 8);
			nm.AddChild(_nav);
			left.AddChild(nm);
			row.AddChild(left);
			var right = new DragScroll { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill };
			var pm = new MarginContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Pass };
			pm.AddThemeConstantOverride("margin_right", 10);
			pm.AddChild(_panel);
			right.AddChild(pm);
			row.AddChild(right);
		}
		if (_index != null)
		{
			PaintNav();
			PaintBoard();
		}
		else Skeletons();
	}

	HBoxContainer? _navRow;

	void Skeletons()
	{
		Clear(_navRow ?? (Node)_nav);
		Clear(_panel);
		for (var i = 0; i < (_navRow != null ? 3 : 12); i++) (_navRow ?? (Container)_nav).AddChild(Bar(_navRow != null ? 260 : 0));
		for (var i = 0; i < 10; i++) _panel.AddChild(Bar(0));
	}

	static Control Bar(float w)
	{
		var b = new Panel { CustomMinimumSize = new Vector2(w, 40), MouseFilter = MouseFilterEnum.Ignore };
		b.AddThemeStyleboxOverride("panel", new StyleBoxFlat { BgColor = new Color("#e8d8ba"), CornerRadiusTopLeft = 18, CornerRadiusTopRight = 18, CornerRadiusBottomLeft = 18, CornerRadiusBottomRight = 18 });
		return b;
	}

	static void Clear(Node n)
	{
		foreach (var c in n.GetChildren()) c.QueueFree();
	}

	/** The campaign's levels in order ("level n"). */
	List<string> Order()
	{
		var o = new List<string>();
		foreach (var l in _index?.Levels ?? []) o.Add(l.Key[2..]);
		return o;
	}

	string Title(string p)
	{
		if (p == "overall") return Words.T("board.overall");
		if (p.StartsWith("world:")) return Words.T($"world.{p[6..]}.name");
		var l = _index?.Levels.Find(x => x.Key == p);
		return Words.LevelName(p[2..], l?.Name ?? p[2..]);
	}

	/** A star, a world's felt disc or a level's number, before a pick. */
	Control Badge(string p, float size = 38)
	{
		if (p == "overall") return BoardList.Star(size);
		if (p.StartsWith("world:"))
		{
			var (felt, icon) = Look.World.GetValueOrDefault(p[6..], Look.World["meadow"]);
			var d = UiKit.Picture($"disc_{felt}", size);
			d.SizeFlagsVertical = SizeFlags.ShrinkCenter;
			var ic = Look.Icon(icon, (int)(size / 2), "#ffffff", 2.2f);
			ic.SetAnchorsPreset(LayoutPreset.FullRect);
			d.AddChild(ic);
			return d;
		}
		var tag = BoardList.Rank(Order().IndexOf(p[2..]) + 1);
		if (size > 40) tag.CustomMinimumSize = new Vector2(52, 40);
		return tag;
	}

	Patch Item(string p, string sub, string kind)
	{
		var on = p == _pick;
		var b = Patch.Make<Pressable>(on ? BoardList.Gold : kind == "overall" ? new Color(1, 0.985f, 0.95f, 0.8f) : new Color(1, 1, 1, 0), kind == "overall" ? 22 : 17, 0, kind == "overall" ? 6 : 0);
		b.Seam = Colors.Transparent;
		b.Lift = 1;
		if (b.GetThemeStylebox("panel") is StyleBoxFlat box)
			(box.ContentMarginLeft, box.ContentMarginRight, box.ContentMarginTop, box.ContentMarginBottom) = kind == "overall" ? (8, 12, 6, 6) : (kind == "level" ? 8 : 6, 10, 4, 4);
		b.CustomMinimumSize = new Vector2(0, kind == "overall" ? 58 : kind == "level" ? 44 : 50);
		var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
		row.AddThemeConstantOverride("separation", 10);
		b.AddChild(row);
		row.AddChild(Badge(p));
		var txt = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
		txt.AddThemeConstantOverride("separation", -3);
		txt.AddChild(Look.Line(Title(p), kind == "level" ? 15 : 17, UiKit.InkStrong, kind == "level" ? "body" : "title", kind == "level" ? 800 : 600));
		if (sub != "") txt.AddChild(Look.Line(sub, 13, UiKit.Ink2, "body", 700));
		row.AddChild(txt);
		if (p.StartsWith("c:"))
		{
			var stars = Progress.BestOf(p[2..])?.Stars ?? 0;
			var st = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, TooltipText = Words.T("board.yourStars", ("n", stars)) };
			st.AddThemeConstantOverride("separation", -2);
			for (var k = 0; k < 3; k++) st.AddChild(BoardList.Star(17, k < stars));
			row.AddChild(st);
		}
		((Pressable)b).Tapped += () => Choose(p);
		_items[p] = b;
		return b;
	}

	void PaintNav()
	{
		if (_index is not { } ix) return;
		_items.Clear();
		string Place(Place? me, int players) => me != null ? Words.T("board.place", ("rank", Words.Num(me.Rank)), ("total", Words.Num(players))) : Words.T("sheet.players", ("n", players));
		var into = (Container?)_navRow ?? _nav;
		Clear(into);
		var overall = Item("overall", Place(ix.Overall.Me, ix.Overall.Players), "overall");
		if (_navRow != null)
		{
			overall.CustomMinimumSize = new Vector2(220, 58);
			overall.SizeFlagsVertical = SizeFlags.ShrinkBegin;
		}
		into.AddChild(overall);
		foreach (var w in Look.Worlds)
		{
			var levels = ix.Levels.FindAll(l => l.World == w);
			if (levels.Count == 0) continue;
			var wb = ix.Worlds.Find(x => x.World == w);
			var group = Patch.Make(new Color(1, 0.98f, 0.93f, 0.4f), 22, 6, 0);
			group.Seam = new Color(160 / 255f, 120 / 255f, 80 / 255f, 0.34f);
			group.MouseFilter = MouseFilterEnum.Pass;
			if (_navRow != null) group.CustomMinimumSize = new Vector2(270, 0);
			var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Pass };
			col.AddThemeConstantOverride("separation", 2);
			group.AddChild(col);
			col.AddChild(Item($"world:{w}", Place(wb?.Me, wb?.Players ?? 0), "world"));
			foreach (var l in levels)
			{
				var sub = l.Me != null ? Words.T("board.place", ("rank", Words.Num(l.Me.Rank)), ("total", Words.Num(l.Players))) : l.Players > 0 ? Words.T("sheet.players", ("n", l.Players)) : Words.T("board.nobodyYet");
				col.AddChild(Item(l.Key, sub, "level"));
			}
			into.AddChild(group);
		}
	}

	void Choose(string p)
	{
		if (p == _pick) return;
		var was = _pick;
		_pick = p;
		foreach (var (k, item) in _items)
			if (k == was || k == p) item.Fill(k == p ? BoardList.Gold : k == "overall" ? new Color(1, 0.985f, 0.95f, 0.8f) : new Color(1, 1, 1, 0));
		PaintBoard();
	}

	string How(string p) => p == "overall" ? Words.T("board.how.overall", ("n", _index?.Overall.Levels ?? 0))
		: p.StartsWith("world:") ? Words.T("board.how.world", ("world", Words.T($"world.{p[6..]}.name")))
		: Words.T("board.how.level");

	Control Head(string p)
	{
		var head = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
		head.AddThemeConstantOverride("separation", 14);
		head.AddChild(Badge(p, 56));
		var v = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
		v.AddThemeConstantOverride("separation", 2);
		v.AddChild(Look.Para(Title(p), 30, UiKit.InkStrong, "title", 600));
		v.AddChild(Look.Para(How(p), 15, UiKit.Ink2, "body", 700));
		head.AddChild(v);
		return head;
	}

	/** The player's own standing on the board: their place and best, or how to get on it. */
	Control Standing(string p, BoardRow? me, int total, int maxStars)
	{
		var box = Patch.Make(new Color(1, 0.985f, 0.95f, 0.88f), 22, 12, 6);
		box.MouseFilter = MouseFilterEnum.Pass;
		var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Pass };
		row.AddThemeConstantOverride("separation", 14);
		box.AddChild(row);
		string text;
		if (p.StartsWith("c:"))
		{
			var file = p[2..];
			var stars = Progress.BestOf(file)?.Stars ?? 0;
			var st = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
			st.AddThemeConstantOverride("separation", -3);
			for (var k = 0; k < 3; k++) st.AddChild(BoardList.Star(30, k < stars));
			row.AddChild(st);
			text = me != null ? Words.T("board.yourBest", ("score", Words.Num(me.Score)), ("rank", Words.Num(me.Rank)), ("total", Words.Num(total))) : Words.T("board.notOnLevel");
		}
		else
		{
			var disc = UiKit.Picture("disc_butter", 42);
			disc.SizeFlagsVertical = SizeFlags.ShrinkCenter;
			var ic = Look.Icon("star", 22, "#ffffff", 2.2f);
			ic.SetAnchorsPreset(LayoutPreset.FullRect);
			disc.AddChild(ic);
			row.AddChild(disc);
			text = me != null
				? Words.T("board.yourStanding", ("rank", Words.Num(me.Rank)), ("total", Words.Num(total)), ("stars", Words.Num(me.Stars ?? 0)), ("max", Words.Num(maxStars)), ("score", Words.Num(me.Score)))
				: p == "overall" ? Words.T("board.notOnOverall") : Words.T("board.notOnWorld", ("world", Words.T($"world.{p[6..]}.name")));
		}
		var l = Look.Para(text, 16, UiKit.InkStrong, "body", 800);
		l.SizeFlagsVertical = SizeFlags.ShrinkCenter;
		row.AddChild(l);
		if (p.StartsWith("c:") && Order() is var order && order.IndexOf(p[2..]) >= 0 && Progress.Unlocked(order, p[2..]))
		{
			var play = UiKit.PillButton(Words.T("sheet.play"), "moss", "play", 50, fontSize: 18);
			play.SizeFlagsVertical = SizeFlags.ShrinkCenter;
			var file = p[2..];
			play.Pressed += () =>
			{
				Main.Picked = file;
				GetTree().ChangeSceneToFile("res://scenes/main.tscn");
			};
			row.AddChild(play);
		}
		return box;
	}

	async void PaintBoard()
	{
		var my = ++_seq;
		_cancel?.Cancel();
		var cancel = _cancel = new CancellationTokenSource();
		var p = _pick;
		Clear(_panel);
		_panel.AddChild(Head(p));
		for (var i = 0; i < 8; i++) _panel.AddChild(Bar(0));
		try
		{
			List<BoardRow> top;
			BoardRow? me;
			List<BoardRow>? around;
			int total, max = 0;
			if (p.StartsWith("c:"))
			{
				var b = await Runs.Board(p, true, Top, cancel.Token);
				(top, me, around, total) = (b.Top, b.Me, b.Around, b.Total);
			}
			else
			{
				var s = await Runs.Standings(p, true, Top, cancel.Token);
				(top, me, around, total, max) = (s.Top, s.Me, s.Around, s.Total, s.MaxStars);
			}
			if (my != _seq || !IsInstanceValid(_panel)) return;
			Clear(_panel);
			_panel.AddChild(Head(p));
			_panel.AddChild(Standing(p, me, total, max));
			if (top.Count == 0) _panel.AddChild(Look.Para(p.StartsWith("c:") ? Words.T("sheet.noScores") : Words.T("board.emptyMany"), 15, UiKit.Ink2));
			else
			{
				// (A level's board: each row's run can be watched, and back from it is this board.)
				var list = BoardList.Make(top, me, around, watch: p.StartsWith("c:") ? row => Driftlings.Play.Watch.Start(GetTree(), p, row, p, why =>
				{
					if (IsInstanceValid(this)) Toast.Show(this, why, true);
				}) : null);
				list.CustomMinimumSize = new Vector2(0, 0);
				var cap = new MarginContainer { MouseFilter = MouseFilterEnum.Ignore };
				cap.AddThemeConstantOverride("margin_right", (int)MathF.Max(0, _panel.Size.X - 760));
				cap.AddChild(list);
				_panel.AddChild(cap);
				_panel.AddChild(Look.Para(Words.T("sheet.players", ("n", total)), 15, UiKit.Ink2));
			}
		}
		catch (Exception e)
		{
			if (my != _seq || cancel.IsCancellationRequested || !IsInstanceValid(_panel)) return;
			Problem(e);
		}
	}

	void Problem(Exception e)
	{
		if (e is OfflineError)
		{
			Offline?.Invoke();
			return;
		}
		Clear(_panel);
		var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Pass };
		col.AddThemeConstantOverride("separation", 6);
		var head = UiKit.Picture("head_home", 86);
		head.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
		col.AddChild(head);
		col.AddChild(Look.Para(Words.T("hub.tangle"), 26, UiKit.InkStrong, "title", 600, true));
		col.AddChild(Look.Para(e is ApiError ? Look.Fail(e, "list") : Words.T("board.fetchFailed"), 16, UiKit.Ink2, "body", 700, true));
		var again = UiKit.PillButton(Words.T("hub.tryAgain"), "moss", null, 52, fontSize: 18);
		again.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
		again.Pressed += Load;
		col.AddChild(again);
		var m = new MarginContainer();
		m.AddThemeConstantOverride("margin_top", 40);
		m.AddChild(col);
		_panel.AddChild(m);
	}

	async void Load()
	{
		var my = ++_seq;
		Skeletons();
		try
		{
			var got = await Runs.StandingsIndex();
			if (my != _seq || !IsInstanceValid(_panel)) return;
			_index = got;
			if (_pick.StartsWith("c:") && !got.Levels.Exists(l => l.Key == _pick)) _pick = "overall";
			PaintNav();
			PaintBoard();
		}
		catch (Exception e)
		{
			if (my != _seq || !IsInstanceValid(_panel)) return;
			Clear(_navRow ?? (Node)_nav);
			Problem(e);
		}
	}
}
