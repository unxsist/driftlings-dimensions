using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings;

/**
 * Lives as long as the game (an autoload): the kits' parts and the UI's sprites stay loaded from
 * one level to the next, and are freed only when the game quits, before the engine goes (Godot
 * objects left in static caches past that crash the exported build on the way out).
 */
public partial class Lifetime : Node
{
	public override void _Ready()
	{
		// Scripted runs play on the defaults and keep nothing (Ui/Settings.cs), in English unless
		// they ask (`--lang nl`).
		var a = Main.Args;
		Ui.Settings.Scripted = a.ContainsKey("shot") || a.ContainsKey("bot") || a.ContainsKey("quality") || a.ContainsKey("bake-islands") || a.ContainsKey("check-islands") || a.ContainsKey("menu-shot");
		if (Ui.Settings.Scripted) Ui.Settings.Current.Gameplay.Language = a.GetValueOrDefault("lang", "en");
		// (`--still`: with reduced motion, for captures.)
		if (Ui.Settings.Scripted && a.ContainsKey("still")) Ui.Settings.Current.Access.ReduceMotion = true;
		// The player's language, from their settings (first guessed from the system's).
		Ui.Words.SetLocale(Ui.Settings.Current.Gameplay.Language);
		Ui.Settings.Changed += s => Ui.Words.SetLocale(s.Gameplay.Language);
		// A touch screen with no mouse (a tablet; `--touch` to see its words): help says "tap" and "pinch".
		Ui.Words.Touch = OS.HasFeature("mobile") || a.ContainsKey("touch");
		// The interface is laid out in points, at the player's size (ui/kit.ts uiScale).
		FitUi();
		GetWindow().SizeChanged += FitUi;
		Ui.Settings.Changed += _ => FitUi();
	}

	/**
	 * The interface in points, as the web build's is in CSS pixels: the window's pixels over the
	 * screen's own scale (2 on a retina iPad or Mac), times the interface size in use: the player's
	 * choice, never below 0.8, and never more than the room allows (1 for every 1100 × 700 points,
	 * though always at least 1). So an upright iPad is 820 points wide and lays out as narrow.
	 */
	/** How far the screen's bottom edge is out of bounds for controls (an iPad's home gesture), in points. */
	public static float SafeBottom { get; private set; }

	void FitUi()
	{
		var w = GetWindow();
		var px = (Vector2)w.Size;
		if (px.X < 1 || px.Y < 1) return;
		var dpi = MathF.Max(1, DisplayServer.ScreenGetScale(w.CurrentScreen));
		var pts = px / dpi;
		var room = MathF.Min(pts.X / 1100, pts.Y / 700);
		var ui = MathF.Round(MathF.Max(0.8f, MathF.Min(Ui.Settings.Current.Access.UiScale, MathF.Max(1, room))) * 100) / 100;
		var k = dpi * ui;
		// A tablet's bottom edge belongs to its home gesture (the safe area, in points).
		if (OS.HasFeature("mobile"))
		{
			var safe = DisplayServer.GetDisplaySafeArea();
			SafeBottom = Math.Clamp((px.Y - safe.End.Y) / k, 0, 60);
		}
		var size = new Vector2I((int)MathF.Round(px.X / k), (int)MathF.Round(px.Y / k));
		if (w.ContentScaleSize == size) return;
		w.ContentScaleMode = Window.ContentScaleModeEnum.CanvasItems;
		w.ContentScaleAspect = Window.ContentScaleAspectEnum.Expand;
		w.ContentScaleSize = size;
	}

	public override void _Notification(int what)
	{
		// Godot can deadlock on its way out while it's still compiling shaders in the background
		// (seen on software Vulkan, where that takes minutes): the window never sits there frozen,
		// it goes after ten seconds whatever happens.
		if (what != NotificationWMCloseRequest) return;
		new System.Threading.Thread(() =>
		{
			System.Threading.Thread.Sleep(10000);
			OS.Kill(OS.GetProcessId());
		}) { IsBackground = true }.Start();
	}

	public override void _ExitTree()
	{
		World.Kits.Release();
		Ui.UiKit.Release();
		Gfx.PostChain.ReleaseShared();
		World.Billows.Release();
		Ui.LineIcons.Release();
		World.Critters.Kit.Release();
		World.Critters.Features.Release();
		Ui.Lesson.Release();
		Create.Art.Release();
		Create.Draw.Release();
		Create.Thumbs.Release();
	}
}
