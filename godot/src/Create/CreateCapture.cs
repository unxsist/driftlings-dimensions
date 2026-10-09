using System;
using System.Collections.Generic;
using Driftlings.Js;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * Captures of the editor (`--create --shot <png>`): once the island has grown, plays a little
 * script through the same pointer paths a finger or a mouse takes (`--script <name>`), waits, saves
 * the frame and quits. Scripts: start, paths (a path being drawn), inspect (a point picked), shape
 * (a knob lifted), links, ways, land, dress, sky, rules, checklist, menu (a long press on a path),
 * drawer (upright: the drawer open), islands (My islands), test (off to play it), keep (back from a
 * winning test: the keep-the-clear card).
 */
public partial class CreateCapture : Node
{
	readonly List<(float wait, Action act)> _steps = [];
	int _frame;
	float _t, _next = -1;
	bool _ready;
	Editor Ed => GetParent<Editor>();

	Vector2 Screen(Vector3 p) => Ed.Rig.Camera.UnprojectPosition(p);
	Vector2 NodeAt(string n) => Screen(Geometry.NodePos(Ed.Spec, n) ?? Vector3.Zero);
	Vector2 EdgeAt(int k, float t) => Screen(Geometry.PointAlong(Geometry.EdgePoints(Ed.Spec, k), t));
	string Node(int k) => SP.Nodes(Ed.Spec).Keys[k];

	void Step(float wait, Action act) => _steps.Add((wait, act));
	void Tap(Vector2 at, bool touch = true)
	{
		Ed.Simulate(new Ptr(at, touch), 0);
		Ed.Simulate(new Ptr(at, touch), 2);
	}

	void Plan(string script)
	{
		var touch = Main.Args.GetValueOrDefault("pointer", "touch") != "mouse";
		switch (script)
		{
			case "paths":
				// From home, two bends over open ground, the line following the pointer on.
				Step(0.5f, () => Tap(NodeAt(Node(1)), touch));
				Step(0.4f, () => Tap(EdgeAt(0, 0.5f) + new Vector2(-150, 110), touch));
				Step(0.4f, () => Tap(EdgeAt(0, 0.5f) + new Vector2(-50, 200), touch));
				Step(0.3f, () => Ed.Simulate(new Ptr(EdgeAt(0, 0.5f) + new Vector2(80, 240), false), 1));
				break;
			case "inspect":
				Step(0.5f, () => Tap(NodeAt(Node(1)), touch));
				Step(0.2f, () => Ed.Tool.Cancel());
				break;
			case "shape":
				Step(0.5f, () => Ed.SetTool("shape"));
				Step(0.6f, () =>
				{
					var top = Screen((Geometry.NodePos(Ed.Spec, Node(1)) ?? Vector3.Zero) + new Vector3(0, 1.5f * Ed.Overlay.S, 0));
					Ed.Simulate(new Ptr(top, touch), 0);
					for (var k = 1; k <= 8; k++) Ed.Simulate(new Ptr(top - new Vector2(0, 12 * k), touch), 1);
				});
				break;
			case "links":
				Step(0.5f, () => Ed.SetTool("links"));
				Step(0.4f, () => Tap(EdgeAt(0, 0.5f), touch));
				break;
			case "ways":
				// A branch drawn from open ground into the path's middle (a fork), then its arrows.
				Step(0.5f, () => Tap(EdgeAt(0, 0.5f) + new Vector2(-170, 120), touch));
				Step(0.5f, () => Tap(EdgeAt(0, 0.5f), touch));
				Step(0.5f, () => Ed.SetTool("ways"));
				Step(0.5f, () => Ed.Doc.Select(Sel.OfNode(Ops.IdWord("fork") + "1")));
				break;
			case "land":
				Step(0.5f, () => Ed.SetTool("land"));
				Step(0.4f, () => Ed.Doc.Select(Sel.OfLand(0)));
				break;
			case "dress":
				Step(0.5f, () => Ed.SetTool("dress"));
				Step(2.5f, () => Ed.Refresh("tool"));
				break;
			case "light":
				// (With `--world crystal`.) Two beacons over open ground, a lane between them.
				Step(0.5f, () => Ed.SetTool("light"));
				Step(0.4f, () => Tap(EdgeAt(0, 0.3f) + new Vector2(-120, 120), touch));
				Step(0.4f, () => Tap(EdgeAt(0, 0.7f) + new Vector2(-60, 160), touch));
				Step(0.4f, () => Ed.Doc.Edit(s => Ops.ToggleLane(s, Ops.IdWord("beacon") + "1", Ops.IdWord("beacon") + "2")));
				break;
			case "sky":
				Step(0.5f, () => Ed.SetTool("sky"));
				break;
			case "rules":
				Step(0.5f, () => Ed.SetTool("rules"));
				break;
			case "checklist":
				Step(0.5f, () => Ed.SetTool("checklist"));
				break;
			case "menu":
				Step(0.5f, () => Ed.Simulate(new Ptr(EdgeAt(0, 0.4f), true), 0));
				Step(0.9f, () => { });
				break;
			case "drawer":
				Step(0.5f, () => Ed.SetTool("rules"));
				Step(0.3f, () => Ed.Ui.Drawer(true));
				break;
			case "islands":
				Step(0.5f, () => IslandsCard.Open(Ed, Ed.Ui));
				break;
			case "test":
				// Off to play: Main takes over (its own capture saves the frame).
				Step(600, () => Ed.Ui.Test());
				break;
			case "share":
				// The level left alone kept as its clear, then shared (point it at a local server: `--api`).
				Step(0.6f, () =>
				{
					if (LeftAlone() is not { } r || Ed.Compiled is not { } comp) return;
					Ed.Record.Clear = new KeptClear { Replay = r.Replay, Saved = r.Saved, Total = r.Total, Score = r.Score, Stars = r.Stars, Ticks = r.Ticks, Key = comp.key, At = Drafts.Now };
					_ = Shared();
				});
				Step(8, () => { });
				break;
			case "keep":
				// Back from a test with a winning run (the level left alone wins it): the keep-the-clear card.
				Step(0.6f, () => Ed.Ui.BackFromTest(LeftAlone()));
				break;
		}
	}

	async System.Threading.Tasks.Task Shared()
	{
		var o = await Publish.Run(Ed);
		GD.Print($"[create] shared: ok {o.Ok}, code {o.Code}, url {o.Url}, why {o.Why}: {o.Message} {string.Join("; ", o.Problems ?? [])}");
	}

	/** The level played left alone, as a finished run. */
	TestRun.Run? LeftAlone()
	{
		if (Ed.Compiled is not { } c) return null;
		var sim = new Sim.PathSim(c.level, 1);
		while (!sim.Finished && sim.Tick < c.level.TimeLimit) sim.Step();
		var score = Sim.Scoring.Score(c.level, sim.Stats, sim.Tick, sim.Skills);
		var replay = Sim.ReplayCodec.Encode(new Sim.Replay(Sim.Version.SIM_VERSION, 1, sim.Tick, []));
		return new TestRun.Run(replay, score.Saved, c.level.Driftlings, score.Total, score.Stars, sim.Tick, score.Passed);
	}

	public override void _Process(double delta)
	{
		_frame++;
		_t += (float)delta;
		if (!_ready)
		{
			if (Ed.Island.Current == null || _frame < 20) return;
			_ready = true;
			Plan(Main.Args.GetValueOrDefault("script", "start"));
			_next = _t + 1;
			return;
		}
		if (_t < _next) return;
		if (_steps.Count > 0)
		{
			var (wait, act) = _steps[0];
			_steps.RemoveAt(0);
			act();
			_next = _t + wait;
			return;
		}
		if (_next > 0 && _frame < int.Parse(Main.Args.GetValueOrDefault("frames", "90"))) return;
		_next = float.MaxValue;
		var path = Main.Args["shot"];
		var img = GetViewport().GetTexture().GetImage();
		var err = path.EndsWith(".jpg") ? img.SaveJpg(path, 0.9f) : img.SavePng(path);
		GD.Print($"[capture] {path} {img.GetWidth()}x{img.GetHeight()} ({err})");
		GetTree().Quit();
		new System.Threading.Thread(() =>
		{
			System.Threading.Thread.Sleep(5000);
			OS.Kill(OS.GetProcessId());
		}) { IsBackground = true }.Start();
	}
}
