using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Ui;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * The editor's screen (create/ui/shell.ts), built from the game's kit: a log beam across the top
 * with the island's sign (back, its name and world, undo and redo), a status board (how it plays
 * left alone, the island regrowing, the clear) and the big buttons (My islands, Test, Share) hung
 * from it; the tool rail down the left (felt discs, a name under each); the context panel on the
 * right; the map; a line of help; toasts and the long-press menu.
 *
 * Held upright (a tablet or a phone, taller than wide and no wider than 900 points) the rail runs
 * along the bottom, the panel is a drawer above it (its grip opens and tucks it), and the big
 * buttons hang from the island's sign. Turning the screen builds the screen again for the new way
 * up (the panel's content is built afresh on every change anyway).
 */
public partial class EditorUi : Node
{
	Editor _ed = null!;
	public CanvasLayer Layer { get; private set; } = null!;
	Control _root = null!, _beam = null!, _rail = null!, _drawerBox = null!, _menu = null!;
	PanelContainer _sign = null!, _acts = null!, _status = null!, _panel = null!, _tip = null!, _mini = null!;
	VBoxContainer _body = null!, _toasts = null!, _statusBody = null!;
	ScrollContainer _scroll = null!, _railScroll = null!;
	BoxContainer _railIn = null!;
	Label _name = null!, _world = null!, _panelName = null!;
	RichTextLabel _panelHelp = null!, _tipText = null!;
	TextureRect _panelArt = null!;
	TextureButton _undo = null!, _redo = null!, _frame = null!;
	Button _test = null!;
	Minimap? _map;
	readonly Dictionary<string, (Control box, TextureButton disc, Label badge)> _tools = [];
	bool _drawerOpen;
	Card? _modal;
	/** Laid out upright (the panel a drawer, the rail along the bottom). */
	public bool Upright { get; private set; }
	/** A short landscape screen (a tablet on its side): smaller discs on the rail. */
	bool _compact;

	/** A card is open over the editor: the map waits. */
	public bool Blocked => _modal != null && IsInstanceValid(_modal);

	public static EditorUi Build(Editor ed)
	{
		var ui = new EditorUi { Name = "EditorUi", _ed = ed };
		ed.AddChild(ui);
		ui.Layer = new CanvasLayer { Name = "EditorLayer", Layer = 4 };
		ui.AddChild(ui.Layer);
		ui.Make();
		ed.Refreshed += ui.Refresh;
		ed.Toasted += ui.Toast;
		ed.MenuAsked += ui.Menu;
		ui.GetViewport().SizeChanged += ui.Relayout;
		Words.Changed += ui.Remake;
		return ui;
	}

	static bool IsUpright(Vector2 v) => v.X <= 900 && v.Y >= v.X;

	/** Build the screen for the way the screen is held. */
	void Make()
	{
		var view = _ed.GetViewport().GetVisibleRect().Size;
		Upright = IsUpright(view);
		_compact = !Upright && view.Y < 860;
		_tools.Clear();
		_root = new Control { MouseFilter = Control.MouseFilterEnum.Ignore, Name = "Ui" };
		_root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		Layer.AddChild(_root);
		Beam();
		Sign();
		Acts();
		Status();
		Rail();
		PanelBox();
		Frame();
		if (!Upright) Map();
		Tip();
		_toasts = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Begin };
		_toasts.AddThemeConstantOverride("separation", 6);
		_root.AddChild(_toasts);
		_menu = new Control { Visible = false, MouseFilter = Control.MouseFilterEnum.Ignore };
		_root.AddChild(_menu);
		Relayout();
		Refresh("tool");
	}

	/** Build it all again (the screen turned, the language changed). */
	void Remake()
	{
		if (!IsInstanceValid(_root)) return;
		_root.QueueFree();
		_map = null;
		Make();
	}

	public override void _ExitTree()
	{
		Words.Changed -= Remake;
		GetViewport().SizeChanged -= Relayout;
	}

	public override void _Process(double delta)
	{
		using var probe = new Driftlings.Tools.AllocProbe("CreateUi");
		// (Hung boards settle their size a frame or two after they change: lay out again until then.)
		if (_fitFrames <= 0) return;
		_fitFrames--;
		Fit();
	}

	int _fitFrames = 4;

	/** Lay out again over the next few frames (something changed size). */
	void Relayout() => _fitFrames = 4;

	void Beam()
	{
		var beam = new NinePatchRect { Texture = UiKit.Sprite("beam", 62f / 190f), PatchMarginLeft = 32, PatchMarginRight = 32, MouseFilter = Control.MouseFilterEnum.Ignore };
		beam.SetAnchorsPreset(Control.LayoutPreset.TopWide);
		beam.OffsetTop = -18;
		beam.OffsetBottom = 44;
		_root.AddChild(beam);
		_beam = beam;
		Hang.Lantern(_root, beam, 14, 20, 40);
		Hang.Lantern(_root, beam, -16, 18, 38);
	}

	TextureButton ArtDisc(string felt, string art, float size, string tip)
	{
		var b = UiKit.Disc(felt, "plus", size);
		if (b.GetNodeOrNull<TextureRect>("Icon") is { } ic) ic.Texture = Art.Tool(art, (int)(size * 0.7f));
		b.TooltipText = tip;
		return b;
	}

	void Sign()
	{
		var box = UiKit.Sign(20, 10);
		(box.ContentMarginTop, box.ContentMarginBottom) = (18, 14);
		_sign = UiKit.Panel(box);
		_sign.Name = "Sign";
		_root.AddChild(_sign);
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 10);
		_sign.AddChild(row);
		var back = UiKit.Disc("rose", "home", 52);
		back.TooltipText = Words.T("create.backToMenu");
		back.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
		back.Pressed += () => _ed.Leave();
		row.AddChild(back);
		var names = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsVertical = Control.SizeFlags.ShrinkCenter };
		names.AddThemeConstantOverride("separation", -4);
		_world = UiKit.Text("", 11, UiKit.InkSoft, "body", 800);
		names.AddChild(_world);
		_name = UiKit.Text("", 24, UiKit.InkStrong, "title", 600);
		_name.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		_name.ClipText = true;
		names.AddChild(_name);
		row.AddChild(names);
		// (A Mac's shortcuts are on ⌘.)
		var mod = OS.HasFeature("macos") ? "⌘" : "Ctrl+";
		var shift = OS.HasFeature("macos") ? "⇧" : "Shift+";
		_undo = ArtDisc("cream", "undo", 46, $"{Words.T("create.undo")} ({mod}Z)");
		_undo.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
		_undo.Pressed += () => _ed.Doc.Undo();
		_redo = ArtDisc("cream", "redo", 46, $"{Words.T("create.redo")} ({mod}{shift}Z)");
		_redo.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
		_redo.Pressed += () => _ed.Doc.Redo();
		row.AddChild(_undo);
		row.AddChild(_redo);
		Hang.On(_sign, _beam, "30,-30", "20", 16, 0.25f);
	}

	Button Big(string text, string felt, string art, Action run, bool glow = false)
	{
		var b = UiKit.PillButton(text, felt, null, Upright ? 54 : 52, glow, Upright ? 19 : 18);
		b.Icon = art == "play" ? UiKit.Sprite("icon_play", 30f / 256f) : Art.Tool(art, 30);
		b.Pressed += run;
		return b;
	}

	void Acts()
	{
		var box = UiKit.Sign(16, 10);
		(box.ContentMarginTop, box.ContentMarginBottom) = (20, 14);
		_acts = UiKit.Panel(box);
		_acts.Name = "Acts";
		_root.AddChild(_acts);
		var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		row.AddThemeConstantOverride("separation", 10);
		_acts.AddChild(row);
		var islands = Big(Words.T("isles.title"), "cream", "islands", () => IslandsCard.Open(_ed, this));
		islands.TooltipText = Words.T("create.islandsTitle");
		row.AddChild(islands);
		_test = Big(Words.T("create.test"), "moss", "play", Test, true);
		_test.TooltipText = Words.T("create.testTitle");
		row.AddChild(_test);
		var share = Big(Words.T("sheet.share"), "gold", "publish", Share);
		share.TooltipText = Words.T("create.shareTitle");
		row.AddChild(share);
		if (Upright) Hang.On(_acts, _sign, "28,-28", "18", 22, 0.25f, tie: 0.86f);
		else Hang.On(_acts, _beam, "28,-28", "18", 16, 0.25f);
	}

	void Status()
	{
		var box = UiKit.Sign(16, 8);
		(box.ContentMarginTop, box.ContentMarginBottom) = (14, 10);
		_status = UiKit.Panel(box);
		_status.Name = "Status";
		_root.AddChild(_status);
		_statusBody = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		_statusBody.AddThemeConstantOverride("separation", 2);
		_status.AddChild(_statusBody);
	}

	static readonly string[] Rail0 = ["paths", "shape", "links", "ways", "land", "light", "dress", "sky", "rules", "checklist"];

	void Rail()
	{
		var shelf = UiKit.Panel(UiKit.Shelf(Upright ? 14 : 8, Upright ? 6 : 14));
		_rail = shelf;
		_root.AddChild(shelf);
		_railScroll = new ScrollContainer
		{
			HorizontalScrollMode = Upright ? ScrollContainer.ScrollMode.ShowNever : ScrollContainer.ScrollMode.Disabled,
			VerticalScrollMode = Upright ? ScrollContainer.ScrollMode.Disabled : ScrollContainer.ScrollMode.ShowNever,
		};
		shelf.AddChild(_railScroll);
		_railIn = Upright ? new HBoxContainer() : new VBoxContainer();
		_railIn.AddThemeConstantOverride("separation", Upright ? 4 : 2);
		_railScroll.AddChild(_railIn);
		for (var i = 0; i < Rail0.Length; i++)
		{
			var id = Rail0[i];
			var tool = _ed.Tools[id];
			var v = new VBoxContainer { CustomMinimumSize = new Vector2(Upright ? 84 : 104, 0), MouseFilter = Control.MouseFilterEnum.Ignore };
			v.AddThemeConstantOverride("separation", -2);
			var size = _compact ? 48 : 58;
			var holder = new CenterContainer { CustomMinimumSize = new Vector2(0, size + 4), MouseFilter = Control.MouseFilterEnum.Ignore };
			var disc = UiKit.Disc(tool.Felt, "plus", size);
			if (disc.GetNodeOrNull<TextureRect>("Icon") is { } ic)
			{
				ic.Texture = Art.Tool(id, (int)(size * 0.76f));
				ic.OffsetLeft = ic.OffsetTop = size * 0.12f;
				ic.OffsetRight = ic.OffsetBottom = -size * 0.12f;
			}
			disc.TooltipText = $"{tool.Name} ({(i + 1) % 10})";
			disc.Pressed += () =>
			{
				_ed.SetTool(id);
				// Upright: tools that are mostly their panel open the drawer; map tools leave the island in view.
				if (Upright) Drawer(id is "rules" or "checklist" or "sky" or "dress");
			};
			holder.AddChild(disc);
			// Its key (top left) and, on the checklist, how many things it has to say (top right).
			var key = UiKit.Text(((i + 1) % 10).ToString(), 10, UiKit.InkSoft, "body", 900);
			key.Position = new Vector2(-12, -4);
			disc.AddChild(key);
			var badge = UiKit.Text("", 12, new Color("#fffaf0"), "title", 600);
			var bg = new PanelContainer { MouseFilter = Control.MouseFilterEnum.Ignore, Position = new Vector2(size - 16, -6), Visible = false };
			bg.AddThemeStyleboxOverride("panel", new StyleBoxFlat { BgColor = new Color("#e0a020"), CornerRadiusBottomLeft = 10, CornerRadiusBottomRight = 10, CornerRadiusTopLeft = 10, CornerRadiusTopRight = 10, ContentMarginLeft = 6, ContentMarginRight = 6, BorderColor = new Color("#fff6e0"), BorderWidthBottom = 2, BorderWidthTop = 2, BorderWidthLeft = 2, BorderWidthRight = 2 });
			bg.AddChild(badge);
			disc.AddChild(bg);
			v.AddChild(holder);
			var nm = UiKit.Text(tool.Name, _compact ? 12 : 13, UiKit.InkStrong, "title", 600);
			nm.HorizontalAlignment = HorizontalAlignment.Center;
			v.AddChild(nm);
			_railIn.AddChild(v);
			_tools[id] = (v, disc, badge);
		}
	}

	void PanelBox()
	{
		_panel = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(18, 16)));
		_panel.Name = "Panel";
		_root.AddChild(_panel);
		var v = new VBoxContainer();
		v.AddThemeConstantOverride("separation", 8);
		_panel.AddChild(v);
		if (Upright)
		{
			var grip = new Button { Flat = true, CustomMinimumSize = new Vector2(0, 26), FocusMode = Control.FocusModeEnum.None, TooltipText = Words.T("create.grip") };
			var bar = new ColorRect { Color = new Color(0.45f, 0.3f, 0.2f, 0.45f), CustomMinimumSize = new Vector2(64, 6), MouseFilter = Control.MouseFilterEnum.Ignore };
			bar.SetAnchorsPreset(Control.LayoutPreset.Center);
			bar.GrowHorizontal = bar.GrowVertical = Control.GrowDirection.Both;
			grip.AddChild(bar);
			grip.Pressed += () => Drawer(!_drawerOpen);
			v.AddChild(grip);
		}
		var head = new HBoxContainer();
		head.AddThemeConstantOverride("separation", 10);
		_panelArt = new TextureRect { ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, CustomMinimumSize = new Vector2(52, 52), StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered };
		head.AddChild(_panelArt);
		var words = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		words.AddThemeConstantOverride("separation", 0);
		_panelName = UiKit.Text("", 24, UiKit.InkStrong, "title", 600);
		words.AddChild(_panelName);
		_panelHelp = UiKit.Rich("", 13, UiKit.Ink2);
		words.AddChild(_panelHelp);
		head.AddChild(words);
		v.AddChild(head);
		v.AddChild(new HSeparator { Modulate = new Color(0.55f, 0.4f, 0.28f, 0.5f) });
		_scroll = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled, SizeFlagsVertical = Control.SizeFlags.ExpandFill };
		v.AddChild(_scroll);
		_drawerBox = v;
		_body = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		_body.AddThemeConstantOverride("separation", 14);
		_scroll.AddChild(_body);
	}

	void Frame()
	{
		_frame = ArtDisc("cream", "frame", 56, Words.T("create.frame") + " (F)");
		_frame.Pressed += () => _ed.FrameIsland();
		_root.AddChild(_frame);
	}

	void Map()
	{
		_mini = UiKit.Panel(UiKit.Sign(10, 10));
		_mini.Name = "Map";
		_root.AddChild(_mini);
		_map = new Minimap(_ed) { CustomMinimumSize = new Vector2(200, 130) };
		_mini.AddChild(_map);
	}

	void Tip()
	{
		_tip = UiKit.Panel(UiKit.Pill("cream", 40, 22, 8));
		_tip.MouseFilter = Control.MouseFilterEnum.Ignore;
		_tipText = UiKit.Rich("", 14, UiKit.Ink2);
		_tipText.HorizontalAlignment = HorizontalAlignment.Center;
		_tip.AddChild(_tipText);
		_root.AddChild(_tip);
		_tip.Visible = !Upright;
	}

	/** The drawer (upright): open or tucked away. */
	public void Drawer(bool open)
	{
		_drawerOpen = open;
		Relayout();
	}

	/** Lay the pieces out for the screen's size (rebuilding first if it has turned). */
	void Fit()
	{
		if (!IsInstanceValid(_root)) return;
		var view = _root.GetViewportRect().Size;
		if (IsUpright(view) != Upright || (!Upright && view.Y < 860) != _compact)
		{
			Remake();
			return;
		}
		// (Clear of a tablet's home gesture along the bottom.)
		float w = view.X, h = view.Y - Lifetime.SafeBottom;
		if (Upright)
		{
			_sign.Position = new Vector2(14, _sign.Position.Y);
			_sign.CustomMinimumSize = new Vector2(w - 28, 0);
			_sign.Size = new Vector2(w - 28, 0);
			_acts.Position = new Vector2(14, _acts.Position.Y);
			var railH = 112f;
			_rail.Position = new Vector2(8, h - railH - 8);
			_rail.Size = new Vector2(w - 16, railH);
			_rail.CustomMinimumSize = _rail.Size;
			_scroll.Visible = _drawerOpen;
			// Tucked away: as tall as its heading needs (measured afresh: a size kept as the
			// minimum would never shrink again, and the drawer would cover the rail).
			_panel.CustomMinimumSize = Vector2.Zero;
			var closed = MathF.Max(120, _panel.GetCombinedMinimumSize().Y);
			var open = MathF.Max(closed, MathF.Min(h * 0.52f, h - 360));
			var ph = _drawerOpen ? open : closed;
			_panel.Position = new Vector2(8, _rail.Position.Y - ph - 2);
			_panel.CustomMinimumSize = new Vector2(w - 16, ph);
			_panel.Size = _panel.CustomMinimumSize;
			_status.Position = new Vector2(14, _panel.Position.Y - 92);
			_status.Size = new Vector2(MathF.Min(420, w - 120), 0);
			_frame.Position = new Vector2(w - 76, _panel.Position.Y - 70);
		}
		else
		{
			var narrow = w < 1250;
			var panelW = narrow ? 330f : 364f;
			var railW = 120f;
			_acts.Position = new Vector2(w - 24 - _acts.Size.X, _acts.Position.Y);
			var signMax = MathF.Min(470, _acts.Position.X - 14 - 24);
			_sign.Position = new Vector2(24, _sign.Position.Y);
			// As wide as the island's name wants, short of the big buttons.
			var nameW = _name.GetThemeFont("font").GetStringSize(_name.Text, HorizontalAlignment.Left, -1, _name.GetThemeFontSize("font_size")).X;
			var want = MathF.Min(signMax, MathF.Max(300, nameW + 52 + 46 * 2 + 30 + 40 + 4));
			_sign.CustomMinimumSize = new Vector2(want, 0);
			_sign.Size = new Vector2(want, 0);
			var top = 150f;
			var mapH = 168f;
			_rail.Position = new Vector2(12, top);
			_rail.Size = new Vector2(railW, h - top - 12 - (h < 860 ? 0 : 0));
			_rail.CustomMinimumSize = new Vector2(railW, 0);
			_rail.Size = new Vector2(railW, MathF.Min(_railIn.GetCombinedMinimumSize().Y + 30, h - top - 12));
			_panel.Position = new Vector2(w - 18 - panelW, 156);
			_panel.Size = new Vector2(panelW, h - 156 - 70);
			_panel.CustomMinimumSize = _panel.Size;
			_scroll.Visible = true;
			// The map in the corner past the rail's end (or where the rail leaves room).
			_mini.Position = new Vector2(railW + 22, h - mapH - 12);
			_mini.Size = new Vector2(224, mapH);
			_frame.Position = new Vector2(railW + 22 + 224 + 14, h - 72);
			// Room between the two signs: the status board hangs there; else a strip along the bottom.
			var from = _sign.Position.X + _sign.Size.X + 16;
			var to = _acts.Position.X - 16;
			if (to - from >= 300)
			{
				_status.Size = new Vector2(MathF.Min(320, to - from), 0);
				_status.Position = new Vector2((from + to - _status.Size.X) / 2, 36);
			}
			else
			{
				var x0 = _frame.Position.X + 70;
				_status.Size = new Vector2(MathF.Min(340, _panel.Position.X - 12 - x0), 0);
				_status.Position = new Vector2(x0, h - 12 - 84);
			}
			var tipX0 = _frame.Position.X + 70;
			var tipX1 = _panel.Position.X - 12;
			var statusAtBottom = _status.Position.Y > h / 2;
			if (statusAtBottom) tipX0 = _status.Position.X + _status.Size.X + 10;
			_tip.Visible = tipX1 - tipX0 > 260;
			// (Its words told their width first, so they wrap to it rather than to nothing.)
			_tipText.CustomMinimumSize = new Vector2(MathF.Max(40, tipX1 - tipX0 - 44), 0);
			_tip.Size = new Vector2(tipX1 - tipX0, 0);
			_tip.Position = new Vector2(tipX0, h - 12 - MathF.Max(64, _tip.Size.Y));
		}
		var free = FreeArea();
		_toasts.Position = new Vector2(free.GetCenter().X - 200, free.Position.Y + 10);
		_toasts.Size = new Vector2(400, 0);
	}

	/** The part of the screen the boards leave free, for framing the island (points). */
	public Rect2 FreeArea()
	{
		var view = _root.GetViewportRect().Size;
		float x0, x1, y0, y1;
		if (Upright)
		{
			x0 = 0;
			x1 = view.X;
			y0 = _acts.Position.Y + _acts.Size.Y;
			y1 = _panel.Position.Y;
		}
		else
		{
			x0 = _rail.Position.X + _rail.Size.X;
			x1 = _panel.Position.X;
			y0 = MathF.Max(_sign.Position.Y + _sign.Size.Y, 110);
			y1 = view.Y;
		}
		return new Rect2(x0, y0, MathF.Max(200, x1 - x0), MathF.Max(200, y1 - y0));
	}

	// ─── Refreshing ──────────────────────────────────────────────────────────
	void Refresh(string why)
	{
		if (!IsInstanceValid(_root)) return;
		var ed = _ed;
		var s = ed.Spec;
		_name.Text = SP.Str(s, "name");
		Relayout();
		_world.Text = Words.T($"world.{SP.Str(s, "world")}.name").ToUpperInvariant();
		_undo.Disabled = !ed.Doc.CanUndo;
		_undo.Modulate = new Color(1, 1, 1, ed.Doc.CanUndo ? 1 : 0.45f);
		_redo.Disabled = !ed.Doc.CanRedo;
		_redo.Modulate = new Color(1, 1, 1, ed.Doc.CanRedo ? 1 : 0.45f);
		if (why != "live") Status(why);
		var checks = ChecklistTool.Checks(ed);
		int errors = checks.Count(c => c.Level == "error"), warns = checks.Count(c => c.Level == "warn");
		foreach (var (id, (box, disc, badge)) in _tools)
		{
			box.Visible = ed.ToolAllowed(id);
			var on = ed.Tool.Id == id;
			disc.Scale = Vector2.One * (on ? 1.12f : 1);
			disc.SelfModulate = on ? new Color(1.15f, 1.1f, 1.0f) : Colors.White;
			if (id == "checklist")
			{
				badge.Text = (errors > 0 ? errors : warns).ToString();
				badge.GetParent<Control>().Visible = errors + warns > 0;
				(badge.GetParent<PanelContainer>().GetThemeStylebox("panel") as StyleBoxFlat)!.BgColor = errors > 0 ? new Color("#e0475f") : new Color("#e0a020");
			}
		}
		_test.Disabled = errors > 0;
		_test.Modulate = new Color(1, 1, 1, errors > 0 ? 0.6f : 1);
		_tipText.Text = Words.Bb($"[b]{ed.Tool.Name}[/b]  {ed.Tool.Help()}");
		_map?.Touch();
		if (why == "grow") _map?.Regrow();
		if (why == "live" || why == "grow-state") return;
		if (why == "flow" && ed.Tool.Id != "checklist") return;
		RenderPanel(why is "tool" or "select" or "load" or "history");
	}

	void RenderPanel(bool force)
	{
		var ed = _ed;
		// Don't pull a field out from under the player's typing (unless the tool or selection changed).
		if (!force && _body.GetViewport()?.GuiGetFocusOwner() is LineEdit or TextEdit && _body.IsAncestorOf(_body.GetViewport().GuiGetFocusOwner())) return;
		_panelArt.Texture = Art.Tool(ed.Tool.Id, 52);
		_panelName.Text = ed.Tool.Name;
		_panelHelp.Text = Words.Bb(ed.Tool.Help());
		var at = _scroll.ScrollVertical;
		foreach (var c in _body.GetChildren())
		{
			_body.RemoveChild(c);
			c.QueueFree();
		}
		ed.Tool.Panel(_body);
		_scroll.SetDeferred(ScrollContainer.PropertyName.ScrollVertical, at);
	}

	string _statusKey = "";

	void Status(string why)
	{
		var ed = _ed;
		// (Only when what it says has changed: rebuilding it lays it out again.)
		var f0 = ed.FlowResult;
		var key = $"{f0?.Ok}{f0?.Saved}/{f0?.Total}/{f0?.Quota}|{ed.Problems.Any(p => p.IsError)}|{ed.Island.State}|{ed.Record.Clear?.Score}{ed.ClearValid()}|{ed.Record.Published?.Code}|{Words.Locale}";
		if (key == _statusKey && _statusBody.GetChildCount() > 0) return;
		_statusKey = key;
		foreach (var c in _statusBody.GetChildren())
		{
			_statusBody.RemoveChild(c);
			c.QueueFree();
		}
		var f = ed.FlowResult;
		if (f is { Ok: true })
		{
			var heads = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
			heads.AddThemeConstantOverride("separation", 1);
			var n = Math.Min(f.Total, 12);
			var home = (int)Math.Round(f.Saved / (double)Math.Max(1, f.Total) * n);
			for (var i = 0; i < n; i++) heads.AddChild(UiKit.Picture(i < home ? "head_home" : "head_ghost", 22));
			_statusBody.AddChild(heads);
			var t = UiKit.Rich(Words.Bb($"{Words.T("status.leftAlone", ("n", f.Saved), ("total", f.Total))}  [i]{Words.T("results.needed", ("n", f.Quota))}[/i]"), 14, UiKit.Ink);
			// (One line, as wide as its words: no wrapping to lay out again.)
			t.AutowrapMode = TextServer.AutowrapMode.Off;
			t.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
			t.HorizontalAlignment = HorizontalAlignment.Center;
			_statusBody.AddChild(t);
		}
		else
		{
			var t = UiKit.Text(Words.T(ed.Problems.Any(p => p.IsError) ? "status.notPlayable" : "status.playing"), 14, ed.Problems.Any(p => p.IsError) ? new Color("#b0462a") : UiKit.Ink, "title", 600);
			t.HorizontalAlignment = HorizontalAlignment.Center;
			_statusBody.AddChild(t);
		}
		var chips = new HFlowContainer { Alignment = FlowContainer.AlignmentMode.Center };
		chips.AddThemeConstantOverride("h_separation", 4);
		void Chip(string text, string felt) => chips.AddChild(Pill(text, felt));
		if (ed.Island.State != GrowState.Idle) Chip(Words.T(ed.Island.State == GrowState.Growing ? "status.regrowing" : "status.willRegrow"), "sky");
		if (ed.Record.Clear is { } clear && ed.ClearValid()) Chip("★ " + Words.T("status.cleared", ("score", Words.Num(clear.Score))), "moss");
		else if (ed.Record.Clear != null) Chip(Words.T("status.clearOld"), "butter");
		if (ed.Record.Published is { } pub) Chip(Words.T("isles.shared", ("code", pub.Code)), "gold");
		if (chips.GetChildCount() > 0) _statusBody.AddChild(chips);
	}

	static PanelContainer Pill(string text, string felt)
	{
		var p = UiKit.Panel(UiKit.Pill(felt, 26, 10, 2));
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		var light = felt is "cream" or "butter" or "gold";
		var l = UiKit.Text(text, 12, light ? UiKit.InkStrong : new Color("#fffaf0"), "title", 600);
		if (!light)
		{
			l.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.5f));
			l.AddThemeConstantOverride("outline_size", 3);
		}
		p.AddChild(l);
		return p;
	}

	// ─── Toasts and the menu ─────────────────────────────────────────────────
	public void Toast(string text, string tone)
	{
		if (!IsInstanceValid(_toasts)) return;
		foreach (var c in _toasts.GetChildren()) if (c.HasMeta("text") && (string)c.GetMeta("text") == text) return;
		var p = UiKit.Panel(UiKit.Pill(tone == "ok" ? "cream" : tone == "warn" ? "butter" : "rose", 44, 20, 8));
		p.SetMeta("text", text);
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		p.SizeFlagsHorizontal = Control.SizeFlags.ShrinkCenter;
		var l = UiKit.Rich(Words.Bb(text), 15, tone == "bad" ? new Color("#fffaf0") : UiKit.InkStrong);
		l.CustomMinimumSize = new Vector2(MathF.Min(380, 9 * text.Length + 20), 0);
		l.HorizontalAlignment = HorizontalAlignment.Center;
		p.AddChild(l);
		_toasts.AddChild(p);
		var tw = p.CreateTween();
		tw.TweenInterval(3.6f);
		tw.TweenProperty(p, "modulate:a", 0f, 0.6f);
		tw.TweenCallback(Callable.From(p.QueueFree));
		while (_toasts.GetChildCount() > 3) _toasts.GetChild(0).Free();
	}

	/** The long-press (or right-click) menu, by the pointer. */
	public void Menu(List<MenuItem> items, Vector2 at)
	{
		CloseMenu();
		var panel = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(30, 30), new(12, 12)));
		var v = new VBoxContainer();
		v.AddThemeConstantOverride("separation", 4);
		panel.AddChild(v);
		foreach (var it in items)
		{
			var b = UiKit.PillButton(it.Label, it.Danger ? "rose" : "cream", null, 46, fontSize: 16);
			b.Alignment = HorizontalAlignment.Left;
			if (it.Kind != null) b.Icon = Art.KindIcon(it.Kind, 24, Art.Kind(it.Kind).Color);
			var run = it.Run;
			b.Pressed += () =>
			{
				CloseMenu();
				run();
			};
			v.AddChild(b);
		}
		_menu.AddChild(panel);
		_menu.Visible = true;
		var view = _root.GetViewportRect().Size;
		var size = panel.GetCombinedMinimumSize();
		panel.Position = new Vector2(Math.Clamp(at.X + 8, 8, view.X - size.X - 8), Math.Clamp(at.Y + 8, 8, view.Y - size.Y - 8));
		Audio.Sound.Me?.Sfx("uiClick");
	}

	/** Close the menu (true if it was open). */
	public bool CloseMenu()
	{
		if (!IsInstanceValid(_menu) || !_menu.Visible) return false;
		foreach (var c in _menu.GetChildren()) c.QueueFree();
		_menu.Visible = false;
		return true;
	}

	/** A card over the editor (keep the clear, share, my islands): the map waits while it's open. */
	public Card Modal(string title, float width = 520)
	{
		_modal?.Close();
		var c = Card.Open(_ed, title, width);
		_modal = c;
		c.Closed += () =>
		{
			if (_modal == c) _modal = null;
		};
		return c;
	}

	/** Hide the boards (for a picture of the island) or show them again. */
	public bool Visible
	{
		get => Layer.Visible;
		set => Layer.Visible = value;
	}

	// ─── Test ────────────────────────────────────────────────────────────────
	public void Test()
	{
		var ed = _ed;
		if (ed.Problems.Any(p => p.IsError))
		{
			Toast(Words.T("create.cantTest"), "warn");
			ed.SetTool("checklist");
			return;
		}
		Toast(Words.T(ed.Island.Pending ? "create.finishGrowing" : "create.offYouGo"), "ok");
		TestRun.Start(ed);
	}

	/** Back from a test: offer the best passing run as the clear. */
	public void BackFromTest(TestRun.Run? best)
	{
		var ed = _ed;
		if (best == null)
		{
			Toast(Words.T("create.backNoWin"), "ok");
			return;
		}
		if (ed.ClearValid() && ed.Record.Clear is { } old && old.Score >= best.Score)
		{
			Toast(Words.T("create.stillBest", ("score", Words.Num(old.Score))), "ok");
			return;
		}
		var c = Modal(Words.T("create.clearedIt"));
		var stars = c.Line(new string('★', best.Stars) + new string('☆', 3 - best.Stars), 36, new Color("#e0a020"), "title", 600);
		stars.AddThemeFontOverride("font", UiKit.Font("body", 900));
		c.Rich(Words.T("create.clearLine", ("n", best.Saved), ("total", best.Total), ("score", Words.Num(best.Score)), ("time", Words.Clock(Math.Ceiling(best.Ticks / 60.0)))));
		c.Rich(Words.T("create.keepAsk"), 14, UiKit.InkSoft);
		c.Button(Words.T("create.keepIt"), "moss", "check", () => Keep(best), true);
		c.Button(Words.T("create.notThis"), "stone", null, () => { });
		c.OnKey(Key.Escape, () => { });
	}

	void Keep(TestRun.Run r)
	{
		var ed = _ed;
		if (ed.Compiled is not { } comp) return;
		ed.Record.Clear = new KeptClear { Replay = r.Replay, Saved = r.Saved, Total = r.Total, Score = r.Score, Stars = r.Stars, Ticks = r.Ticks, Key = comp.key, At = Drafts.Now };
		ed.Save();
		ed.Flow.Request(ed.Spec, r.Replay, ed.Now, 0);
		Refresh("tool");
		Toast(Words.T("create.kept", ("score", Words.Num(r.Score))), "ok");
	}

	// ─── Share ───────────────────────────────────────────────────────────────
	async void Share()
	{
		var ed = _ed;
		var errors = ChecklistTool.Checks(ed).Count(c => c.Level == "error");
		if (errors > 0 || ed.Record.Clear == null || !ed.ClearValid())
		{
			var c = Modal(Words.T("share.almost"));
			c.Rich(Words.T("share.needs"));
			c.Rich((errors > 0 ? "✗ " + Words.T("share.redToFix", ("n", errors)) : "✓ " + Words.T("share.noRed")), 15, errors > 0 ? new Color("#b0462a") : UiKit.Ok);
			var valid = ed.ClearValid();
			c.Rich(valid ? "✓ " + Words.T("share.keptClear") : "✗ " + Words.T(ed.Record.Clear != null ? "share.clearNow" : "share.clearOnce"), 15, valid ? UiKit.Ok : new Color("#b0462a"));
			if (errors > 0) c.Button(Words.T("share.openChecklist"), "teal", null, () => ed.SetTool("checklist"), true);
			else c.Button(Words.T("share.testIt"), "moss", "play", Test, true);
			c.Button(Words.T("share.notNow"), "stone", null, () => { });
			return;
		}
		var wait = Modal(Words.T("share.sharing"));
		wait.Rich(Words.T("share.sending"));
		var o = await Publish.Run(ed);
		wait.Close();
		Refresh("tool");
		if (o.Ok)
		{
			var c = Modal(Words.T("share.outThere"));
			if (Drafts.Picture(ed.Record.Id) is { } pic) c.Body.AddChild(new TextureRect { Texture = pic, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(0, 160) });
			c.Rich(Words.T("share.anyone", ("code", o.Code)));
			var link = new LineEdit { Text = o.Url, Editable = false, CustomMinimumSize = new Vector2(0, 44) };
			c.Body.AddChild(link);
			c.Button(Words.T("share.copyLink"), "gold", null, () =>
			{
				DisplayServer.ClipboardSet(o.Url);
				Toast(Words.T("share.copied"), "ok");
			});
			c.Button(Words.T("credits.ok"), "moss", "check", () => { }, true);
		}
		else
		{
			var c = Modal(Words.T(o.Why == "offline" ? "share.awayTitle" : "share.notShared"));
			c.Rich(o.Message);
			foreach (var p in o.Problems ?? []) c.Rich("✗ " + p, 14, new Color("#b0462a"));
			c.Button(Words.T("share.alright"), "stone", null, () => { }, true);
		}
	}
}
