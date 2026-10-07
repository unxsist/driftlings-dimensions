using Godot;

namespace Driftlings;

/**
 * Lives as long as the game (an autoload): the kits' parts and the UI's sprites stay loaded from
 * one level to the next, and are freed only when the game quits, before the engine goes (Godot
 * objects left in static caches past that crash the exported build on the way out).
 */
public partial class Lifetime : Node
{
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
	}
}
