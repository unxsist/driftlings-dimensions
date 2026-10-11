using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Tools;

/**
 * The capture director (PLAN §4.13), in its first form: waits `--frames` frames (90 unset), saves
 * the viewport to `--shot`, prints the frame time it saw and quits. `--at <s>` waits for the sim
 * to reach that second of play first (with `--speed 4` to get there sooner). `--follow <i>` keeps
 * the camera on Driftling i.
 */
public partial class Capture : Node
{
	int _frame;
	int _frames;
	int _over;
	readonly List<double> _times = [];

	public override void _Ready()
	{
		_frames = int.Parse(Main.Args.GetValueOrDefault("frames", "90"));
	}

	int _botStep;

	/**
	 * `--bot`: plays First Steps through the pointer, as a person would: lets them out, moves to
	 * the fork (its arrows open), clicks the way home.
	 */
	void Bot(Main main)
	{
		var s = main.Session;
		var level = s.Sim.Level;
		var cam = main.Rig.Camera;
		if (_botStep == 0 && _frame > 10)
		{
			s.LetOut();
			_botStep = 1;
		}
		if (_botStep is 1 or 2 && s.JunctionView.Nodes.Count > 0)
		{
			var n = s.JunctionView.Nodes[0];
			var home = -1;
			for (var e = 0; e < level.Edges.Length; e++)
			{
				var E = level.Edges[e];
				if ((E.A == n || E.B == n) && level.Nodes[E.A == n ? E.B : E.A].Exit) home = e;
			}
			if (home < 0 || s.JunctionView.ArrowAt(n, home) is not { } at) return;
			// (Unprojected into the stretched viewport; events come in as window pixels.)
			var px = cam.UnprojectPosition(at) * ((Vector2)DisplayServer.WindowGetSize() / GetViewport().GetVisibleRect().Size);
			Input.ParseInputEvent(new InputEventMouseMotion { Position = px, GlobalPosition = px });
			Input.WarpMouse(px);
			if (_botStep == 1)
			{
				_botStep = 2;
				_wait = _frame + 6;
				return;
			}
			if (_frame < _wait) return;
			Input.ParseInputEvent(new InputEventMouseButton { Position = px, GlobalPosition = px, ButtonIndex = MouseButton.Left, Pressed = true });
			Input.ParseInputEvent(new InputEventMouseButton { Position = px, GlobalPosition = px, ButtonIndex = MouseButton.Left, Pressed = false });
			GD.Print($"[bot] clicked the arrow home at the fork ({px.X:0}, {px.Y:0})");
			_botStep = 3;
		}
	}
	int _wait;
	int _holdUntil;
	bool _pressed;

	/**
	 * `--pick <skill>`: that skill in hand, as if just picked (its how-to on the shelf);
	 * `--aim <i>`: the mouse on Driftling i (what a click would do, its badge and ring).
	 */
	void Aiming(Main main)
	{
		var s = main.Session;
		if (s == null) return;
		if (Main.Args.TryGetValue("pick", out var pick) && Enum.TryParse<Driftlings.Sim.Skill>(pick, true, out var skill))
		{
			s.Selected = skill;
			s.Aim.SkillPicked();
		}
		// `--tip <i>`: the mouse on link marker i (its name, by it).
		if (Main.Args.TryGetValue("tip", out var tip) && s.MarkerTop(int.Parse(tip)) is { } top)
		{
			var px = main.Rig.Camera.UnprojectPosition(top - new Vector3(0, 0.25f, 0));
			Input.ParseInputEvent(new InputEventMouseMotion { Position = px, GlobalPosition = px });
		}
		if (Main.Args.TryGetValue("aim", out var who) && main.Driftlings.PositionOf(int.Parse(who)) is { } p)
		{
			var cam = main.Rig.Camera;
			var px = cam.UnprojectPosition(p + new Vector3(0, 0.5f, 0));
			Input.ParseInputEvent(new InputEventMouseMotion { Position = px, GlobalPosition = px });
		}
	}

	/** `--clip`: frames written so far (-1: not started). */
	int _clipped = -1;

	/**
	 * `--clip <dir>`: footage for the website. Once the moment's come (`--frames`, `--at`), every
	 * frame is written as a PNG (play back at its fixed rate: run Godot with `--fixed-fps 30`), for
	 * `--clip-frames` frames, then it quits. Play at `--speed` gets there sooner, then runs at 1×.
	 * `--orbit <rad/s>` turns the camera round all the while.
	 */
	bool Clip(double delta)
	{
		if (!Main.Args.TryGetValue("clip", out var dir)) return false;
		var main = GetParent() as Main;
		if (Main.Args.TryGetValue("orbit", out var os) && main != null)
			main.Rig.Yaw += float.Parse(os, System.Globalization.CultureInfo.InvariantCulture) * (float)delta;
		if (_clipped < 0)
		{
			if (_frame < _frames) return true;
			if (main != null && Main.Args.TryGetValue("at", out var at) && main.Session.Sim.Tick < float.Parse(at, System.Globalization.CultureInfo.InvariantCulture) * 60) return true;
			if (main != null) main.Session.Speed = 1;
			DirAccess.MakeDirRecursiveAbsolute(dir);
			_clipped = 0;
		}
		var total = int.Parse(Main.Args.GetValueOrDefault("clip-frames", "300"));
		GetViewport().GetTexture().GetImage().SavePng($"{dir}/f{_clipped:0000}.png");
		if (++_clipped >= total)
		{
			GD.Print($"[clip] {total} frames in {dir}");
			GetTree().Quit();
		}
		return true;
	}

	/** `--mouse x,y`: the pointer held there (window pixels), for what hovering shows. */
	static readonly Vector2? MouseAt = Main.Args.TryGetValue("mouse", out var m) && m.Split(',') is [var mx, var my]
		? new Vector2(float.Parse(mx, System.Globalization.CultureInfo.InvariantCulture), float.Parse(my, System.Globalization.CultureInfo.InvariantCulture))
		: null;

	/** `--key <name>[@<frame>]`: that key pressed once, at frame 40 or the one given (Escape on the title, say). */
	void Keys()
	{
		if (!Main.Args.TryGetValue("key", out var arg)) return;
		var (name, at) = arg.Split('@') is [var n, var f] ? (n, int.Parse(f)) : (arg, 40);
		if (_frame != at) return;
		var code = OS.FindKeycodeFromString(name);
		Input.ParseInputEvent(new InputEventKey { Keycode = code, PhysicalKeycode = code, Pressed = true });
		Input.ParseInputEvent(new InputEventKey { Keycode = code, PhysicalKeycode = code, Pressed = false });
	}

	public override void _Process(double delta)
	{
		_frame++;
		Keys();
		if (MouseAt is { } mouse && _frame > 2)
		{
			Input.WarpMouse(mouse);
			Input.ParseInputEvent(new InputEventMouseMotion { Position = mouse, GlobalPosition = mouse });
		}
		if (Main.Args.ContainsKey("bot")) Bot(GetParent<Main>());
		// `--follow <i>`: the camera keeps Driftling i in the middle (to look at what it carries).
		if (Main.Args.TryGetValue("follow", out var fi) && GetParent<Main>().Driftlings.PositionOf(int.Parse(fi)) is { } fp)
		{
			var rig = GetParent<Main>().Rig;
			rig.Goal = rig.Target = fp + new Vector3(0, 0.6f, 0);
		}
		if (Clip(delta)) return;
		if (_frame > 5) _times.Add(delta);
		if (GetParent() is Main play && _frame > 2) Aiming(play);
		if (!Main.Args.ContainsKey("shot") || _frame < _frames || _frame < _holdUntil) return;
		// `--at <seconds>`: wait for the sim to get there (play time, not frames).
		// (Off a level, the galaxy say, there's no sim to wait on.)
		if (GetParent() is Main main)
		{
			var sim = main.Session.Sim;
			if (Main.Args.TryGetValue("at", out var at) && sim.Tick < float.Parse(at, System.Globalization.CultureInfo.InvariantCulture) * 60 && !sim.Finished) return;
			// (With `--rewind-at`, `--at` counts from after the rewind.)
			if (Main.Args.ContainsKey("rewind-at") && !main.Session.Rewound) return;
			// (A level that's over: a few frames for its results card to come up.)
			if (sim.Finished && _over++ < 8) return;
			// `--nuke`: nuke pressed once, just before the shot (it lights, and says to press again).
			// `--banner <key>`: a cheer in the middle of the screen, caught at its height.
			if (!_pressed && (Main.Args.ContainsKey("nuke") || Main.Args.ContainsKey("banner")))
			{
				_pressed = true;
				if (Main.Args.ContainsKey("nuke")) main.Session.Nuke();
				if (Main.Args.TryGetValue("banner", out var key)) main.Session.Hud.Banner(Ui.Words.T(key));
				_holdUntil = _frame + 3;
				return;
			}
		}
		var path = Main.Args["shot"];
		var img = GetViewport().GetTexture().GetImage();
		var err = path.EndsWith(".jpg") ? img.SaveJpg(path, 0.9f) : img.SavePng(path);
		_times.Sort();
		var med = _times.Count > 0 ? _times[_times.Count / 2] * 1000 : 0;
		GD.Print($"[capture] {path} {img.GetWidth()}x{img.GetHeight()} ({err}); median frame {med:0.0} ms on {RenderingServer.GetVideoAdapterName()}");
		if (FootAudit.On) FootAudit.Report();
		GD.Print($"[capture] draws {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalDrawCallsInFrame)}, objects {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalObjectsInFrame)}, primitives {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.TotalPrimitivesInFrame)}, video memory {RenderingServer.GetRenderingInfo(RenderingServer.RenderingInfo.VideoMemUsed) / 1048576} MB");
		GetTree().Quit();
		// (A capture never waits on a slow shutdown: out after a few seconds whatever happens.)
		if (Main.Args.ContainsKey("no-watchdog")) return;
		new System.Threading.Thread(() =>
		{
			System.Threading.Thread.Sleep(5000);
			OS.Kill(OS.GetProcessId());
		}) { IsBackground = true }.Start();
	}
}
