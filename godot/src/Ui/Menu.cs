using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.Ui;

/**
 * The main menu (apps/game/src/v2/menu.ts): the logo standing free over the sky, and the menu as a
 * wayfinder, a signpost on a little floating islet of its own with a plank for every way you can go
 * (Ui/Wayfinder.cs). Side by side on a wide screen (the logo top left, the signpost right); stacked
 * on an upright one (the logo across the top, the signpost under it). Laid over the title island.
 */
public partial class Menu : Control
{
	/** The logo's shape (1160 × 870). */
	const float LogoAspect = 870f / 1160f;

	Wayfinder _way = null!;
	TextureRect _logo = null!;
	Label _foot = null!;
	float _t, _logoTop;
	int _frame;

	/** Over the title island (Main's title mode); on its own, the menu scene is only the way there. */
	public bool Overlay;

	/** Where the menu leaves room for the island, laid out again (a resize): the logo's box, the signpost's, and whether they stand stacked. */
	public event Action<Rect2, Rect2, bool>? Fitted;

	public override void _Ready()
	{
		SetAnchorsPreset(LayoutPreset.FullRect);
		if (!Overlay)
		{
			// The main menu stands over the title island, alive (Main's title mode).
			Main.Picked = null;
			Callable.From(() => GetTree().ChangeSceneToFile("res://scenes/main.tscn")).CallDeferred();
			return;
		}
		Audio.Sound.Me?.SetWorld("title");
		MouseFilter = MouseFilterEnum.Ignore;
		_logo = new TextureRect { Texture = GD.Load<Texture2D>("res://ui/logo_driftlings.webp"), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, MouseFilter = MouseFilterEnum.Ignore };
		AddChild(_logo);
		_way = new Wayfinder(Items());
		AddChild(_way);
		var last = Progress.LastPlayed;
		var lastName = last != null && Driftlings.Levels.Campaign.CAMPAIGN3.Contains(last) ? Words.LevelName(last, last) : "";
		_foot = UiKit.Text(Words.T("menu.foot") + (lastName != "" ? " · " + Words.T("menu.lastPlayed", ("name", lastName)) : ""), 13, new Color(1, 0.98f, 0.94f, 0.85f), "body", 700);
		_foot.AddThemeColorOverride("font_shadow_color", new Color(60 / 255f, 35 / 255f, 60 / 255f, 0.6f));
		_foot.AddThemeConstantOverride("shadow_offset_y", 1);
		AddChild(_foot);
		Fit();
		GetViewport().SizeChanged += Fit;
		_way.CallDeferred(Wayfinder.MethodName.FocusFirst);
	}


	/** The menu's planks, top to bottom. */
	List<Wayfinder.Item> Items()
	{
		var campaign = Driftlings.Levels.Campaign.CAMPAIGN3;
		var firstUnstarred = campaign.FirstOrDefault(n => (Progress.BestOf(n)?.Stars ?? 0) == 0) ?? campaign[0];
		var last = Progress.LastPlayed;
		var items = new List<Wayfinder.Item> { new("play", Words.T("menu.play"), "play", "moss", () => Play(Teaching.Prologue.Wanted ? Teaching.Prologue.File : firstUnstarred)) };
		// Before the first level there's nothing to go back to (and Play starts it), so no plank yet.
		if (last != null && campaign.Contains(last)) items.Add(new("continue", Words.T("menu.continue"), "head", "sky", () => Play(last)));
		items.Add(new("galaxy", Words.T("menu.galaxy"), "planet", "lilac", () => GetTree().ChangeSceneToFile("res://scenes/galaxy.tscn")));
		items.Add(new("create", Words.T("menu.create"), "hammer", "butter", () => GetTree().ChangeSceneToFile("res://scenes/create.tscn")));
		items.Add(new("community", Words.T("menu.community"), "heads", "pink", () => GetTree().ChangeSceneToFile("res://scenes/community.tscn")));
		items.Add(new("settings", Words.T("menu.settings"), "gear", "teal", () => SettingsBoard.Open(this, Rebuild)));
		items.Add(new("credits", Words.T("menu.credits"), "book", "coral", Credits));
		// (A desktop game can be left from its menu; an iPad's app is left by its own gesture.)
		if (Quits) items.Add(new("quit", Words.T("menu.quit"), "back", "cream", Quit));
		return items;
	}

	/** On a desktop: a Quit plank, and Escape on the title asks to quit. */
	static bool Quits => OS.HasFeature("pc");

	Card? _asking;

	/** "Off so soon?": a small card, Quit or Stay. */
	void AskQuit()
	{
		if (_asking != null && IsInstanceValid(_asking)) return;
		var c = _asking = Card.Open(this, Words.T("menu.quitTitle"), 440);
		c.Line(Words.T("menu.quitAsk"), 16, UiKit.Ink2);
		c.Button(Words.T("menu.quitStay"), "cream", "back", () => { });
		c.Button(Words.T("menu.quit"), "coral", null, Quit, true);
		c.OnKey(Key.Escape, () => { });
		c.OnKey(Key.Enter, Quit);
	}

	/** Leave the game (as closing its window does: what's still to say is kept for next time). */
	void Quit()
	{
		var tree = GetTree();
		tree.Root.PropagateNotification((int)NotificationWMCloseRequest);
		tree.Quit();
	}

	static bool Stacked(Vector2 size) => size.X <= 900 && size.Y > size.X;

	/** The logo and the signpost fit the screen: side by side, or stacked on an upright, narrow one. */
	void Fit()
	{
		var size = GetViewportRect().Size;
		float logoW, left;
		if (Stacked(size))
		{
			logoW = MathF.Min(MathF.Min(size.X * 0.86f, 460), size.Y * 0.44f);
			_logoTop = 8;
			left = (size.X - logoW) / 2;
		}
		else
		{
			logoW = MathF.Min(MathF.Min(size.X * 0.34f, 540), size.Y * 0.76f);
			_logoTop = Math.Clamp(size.Y * 0.03f, 8, 40);
			left = Math.Clamp(size.X * 0.03f, 12, 64);
		}
		var logoH = logoW * LogoAspect;
		_logo.Position = new Vector2(left, _logoTop);
		_logo.Size = new Vector2(logoW, logoH);
		_logo.PivotOffset = _logo.Size / 2;
		var bottom = Math.Clamp(size.Y * 0.02f, 4, 28);
		if (Stacked(size))
		{
			var below = _logoTop + logoH + 12;
			var room = new Rect2(12, below, size.X - 24, size.Y - 16 - below);
			_way.Fit(room);
			// Centred under the logo.
			_way.Position = new Vector2((size.X - _way.Natural.X * _way.Scale.X) / 2, room.End.Y - _way.Natural.Y * _way.Scale.Y);
		}
		else
		{
			var right = Math.Clamp(size.X * 0.03f, 8, 64);
			var gap = MathF.Min(64, MathF.Max(8, size.X * 0.03f));
			var x0 = left + logoW + 16 + gap;
			_way.Fit(new Rect2(x0, 14, size.X - right - x0, size.Y - bottom - 14));
		}
		_foot.Position = new Vector2(18, size.Y - 12 - 18);
		Fitted?.Invoke(new Rect2(_logo.Position, _logo.Size), new Rect2(_way.Position, _way.Natural * _way.Scale), Stacked(size));
	}

	/** Lay out again now (the island's camera wants to know where the room is). */
	public void Refit() => Fit();

	public override void _Process(double delta)
	{
		// The logo drifts a little.
		if (!Settings.Current.Access.ReduceMotion) _t += (float)delta;
		var w = 0.5f - 0.5f * MathF.Cos(_t / 7 * MathF.PI);
		_logo.Position = new Vector2(_logo.Position.X, _logoTop - 8 * w);
		_logo.RotationDegrees = -0.6f + 1.1f * w;
		// `--menu-shot <png>`: a picture of the menu, then quit (for the review).
		if (!Main.Args.TryGetValue("menu-shot", out var path) || ++_frame < 20) return;
		GetViewport().GetTexture().GetImage().SavePng(path);
		GetTree().Quit();
	}

	void Credits()
	{
		var c = Card.Open(this, Words.T("credits.title"), 520);
		c.Rich(Words.T("credits.about"));
		c.Rich(Words.T("credits.people"));
		c.Rich(Words.T("credits.built"));
		c.Button(Words.T("credits.ok"), "moss", "check", () => c.Close(), true);
	}

	/** Which world a level is in (its file's `world`). */
	public static string WorldOf(string file)
	{
		var res = $"res://data/levels/{file}.level.json5";
		var text = Godot.FileAccess.FileExists(res) ? Godot.FileAccess.GetFileAsString(res) : System.IO.File.ReadAllText(System.IO.Path.Combine(ProjectSettings.GlobalizePath("res://"), "..", "packages", "levels3", "levels", $"{file}.level.json5"));
		var m = WorldLine.Match(text);
		return m.Success ? m.Groups[1].Value : "meadow";
	}

	static readonly System.Text.RegularExpressions.Regex WorldLine = new("world:\\s*['\"](\\w+)['\"]");

	void Play(string file)
	{
		Main.Picked = file;
		// The level shows its own loading card while it grows.
		GetTree().ChangeSceneToFile("res://scenes/main.tscn");
	}

	/** The menu again (after the language changes, say). */
	void Rebuild()
	{
		GetViewport().SizeChanged -= Fit;
		foreach (var c in GetChildren()) c.QueueFree();
		CallDeferred(MethodName._Ready);
	}

	public override void _UnhandledInput(InputEvent e)
	{
		if (e is not InputEventKey { Pressed: true, Echo: false } k) return;
		if (k.Keycode == Key.F11) Main.ToggleFullscreen();
		// Escape on the title: leave the game? (The settings board and cards take their own Escape first.)
		else if (k.Keycode == Key.Escape && Quits && Overlay)
		{
			GetViewport().SetInputAsHandled();
			AskQuit();
		}
	}
}
