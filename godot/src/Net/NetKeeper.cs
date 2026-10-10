using System;
using Godot;

namespace Driftlings.Net;

/**
 * The community's caretaker, for as long as the game runs (an autoload; net/index.ts initNet and
 * the page side of telemetry.ts): at the start it finishes a sign-in handed to the game
 * (`--auth <code>`) and sends any runs that waited, and again whenever the community comes back.
 * It notes which screen is up (menu, galaxy, play, hub, create) for the statistics, how long each was, an
 * fps sample every half minute on the 3D screens, and sends them every minute and as a screen
 * goes. Nothing here runs per frame.
 */
public partial class NetKeeper : Node
{
	const double FlushSeconds = 60, FpsSeconds = 30;

	/** The screen being counted, since when (ms), and the frames drawn when the fps sample began. */
	string? _page;
	long _shownAt;
	int _frames;
	ulong _framesAt;
	Node? _scene;

	public override void _Ready()
	{
		ProcessMode = ProcessModeEnum.Always;
		// The island editor shares through this client.
		Create.Publish.Publisher = new IslandPublisher();
		GetTree().SceneChanged += () => Seen(GetTree().CurrentScene);
		Every(FlushSeconds, Telemetry.Flush);
		Every(FpsSeconds, SampleFps);
		Health.Changed += s =>
		{
			if (s == ServerStatus.Online && Queue.Waiting.Count > 0 && Api.Writes) _ = Queue.Flush();
		};
		var sharing = Telemetry.Sharing;
		Ui.Settings.Changed += s =>
		{
			var now = Telemetry.Sharing;
			if (now == sharing) return;
			sharing = now;
			if (!now) Telemetry.Forget();
			else if (_page != null)
			{
				// Switched back on: a fresh install id, from here on.
				Telemetry.Track(new StatEvent { K = "page", T = Telemetry.Now, Page = _page });
				Telemetry.SendEnv(Points());
			}
		};
		if (!Telemetry.Sharing && !Ui.Settings.Scripted) Telemetry.Forget();
		Telemetry.Restore();
		CallDeferred(MethodName.Start);
	}

	/** Once the first screen is up: the sign-in handed over, the runs that waited, and the first screen counted. */
	async void Start()
	{
		Seen(GetTree().CurrentScene);
		// (`--import-save <file>`: a browser save brought in at the start, for checks: Ui/BrowserSave.cs.)
		if (Main.Args.TryGetValue("import-save", out var save) && save != "1")
		{
			var o = await Ui.BrowserSave.Bring(save);
			var said = o != null ? Ui.BrowserSave.Said(o) : Ui.Words.T("save.badFile");
			GD.Print($"[save] {said}");
			// (Once the first screen has settled: a launch may hand over to another scene first.)
			await ToSignal(GetTree().CreateTimer(1.5), SceneTreeTimer.SignalName.Timeout);
			if (GetTree().CurrentScene is { } scene) Ui.Toast.Show(scene, said, o == null);
		}
		// (`--watch <level key>`: the top run on that level's board, watched, for checks: Play/Watch.cs.)
		if (Main.Args.TryGetValue("watch", out var watch) && watch != "1")
			try
			{
				var board = await Runs.Board(watch, false, 1);
				if (board.Top.Count > 0) Play.Watch.Start(GetTree(), watch, board.Top[0], watch.StartsWith("c:") ? watch : null, why => GD.Print($"[watch] {why}"));
			}
			catch (Exception e)
			{
				GD.Print($"[watch] {e.Message}");
			}
		if (!Api.Writes) return;
		try
		{
			if (Main.Args.TryGetValue("auth", out var code) && code != "1") await Account.Redeem(code);
			if (Queue.Waiting.Count > 0 && await Health.Status() == ServerStatus.Online) await Queue.Flush();
		}
		catch (Exception e)
		{
			GD.Print($"[net] start: {e.Message}");
		}
	}

	void Every(double seconds, Action then)
	{
		var t = new Timer { WaitTime = seconds, Autostart = true, ProcessCallback = Timer.TimerProcessCallback.Idle };
		t.Timeout += then;
		AddChild(t);
	}

	/** Which statistics page a screen is (null: not one that's counted). */
	static string? PageOf(Node? scene) => scene switch
	{
		Ui.Menu => "menu",
		Galaxy.Galaxy => "galaxy",
		Main => "play",
		Hub.HubPage => "hub",
		Create.Editor => "create",
		_ => null,
	};

	/** The interface's size in points (the screen bucket). */
	Vector2 Points() => GetViewport().GetVisibleRect().Size;

	/** A new screen is up: the last one was left, this one is shown. */
	void Seen(Node? scene)
	{
		if (scene == _scene) return;
		_scene = scene;
		Leave();
		// (Main hands a plain launch to the menu, or a `--galaxy` one to the galaxy, at once: not a visit.)
		if (scene is Main m && m.World == null && !Main.Args.ContainsKey("level") && Main.Picked == null) return;
		_page = PageOf(scene);
		if (_page == null) return;
		_shownAt = Telemetry.Now;
		_frames = Engine.GetFramesDrawn();
		_framesAt = Time.GetTicksMsec();
		Telemetry.Track(new StatEvent { K = "page", T = _shownAt, Page = _page });
		Telemetry.SendEnv(Points());
	}

	/** The screen goes (or the game is put away): how long it was up, and everything sent. */
	void Leave()
	{
		if (_page == null) return;
		Telemetry.Track(new StatEvent { K = "leave", T = Telemetry.Now, Page = _page, Secs = (int)Math.Round((Telemetry.Now - _shownAt) / 1000.0) });
		_page = null;
		Telemetry.Flush();
	}

	/** The fps over the last half minute, on a 3D screen past its loading card, while the game was in view. */
	void SampleFps()
	{
		var now = Time.GetTicksMsec();
		var frames = Engine.GetFramesDrawn();
		var secs = (now - _framesAt) / 1000.0;
		var n = frames - _frames;
		_frames = frames;
		_framesAt = now;
		if (_page is not ("play" or "galaxy") || _scene?.GetNodeOrNull("Loading") != null || secs < 5 || n == 0) return;
		if (GetWindow().Mode == Window.ModeEnum.Minimized) return;
		Telemetry.Track(new StatEvent { K = "fps", T = Telemetry.Now, Fps = (int)Math.Round(n / secs), Preset = Ui.Settings.Current.Graphics.Preset, Page = _page });
	}

	public override void _Notification(int what)
	{
		switch ((long)what)
		{
			// Put away (a tablet's home button): the screen was left; back again, it's shown anew.
			case NotificationApplicationPaused:
				Leave();
				break;
			case NotificationApplicationResumed:
				var scene = _scene;
				_scene = null;
				Seen(scene);
				break;
			case NotificationWMCloseRequest:
				if (_page != null) Telemetry.Track(new StatEvent { K = "leave", T = Telemetry.Now, Page = _page, Secs = (int)Math.Round((Telemetry.Now - _shownAt) / 1000.0) });
				_page = null;
				Telemetry.Closing = true;
				Telemetry.Keep();
				break;
		}
	}

	public override void _ExitTree()
	{
		// The game is going: what's still to say waits for the next start.
		Telemetry.Closing = true;
		Telemetry.Keep();
		// (Nothing the engine made outlives it.)
		Thumbs.Release();
		Hub.Picture.Release();
	}
}
