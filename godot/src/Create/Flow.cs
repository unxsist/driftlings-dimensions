using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Create;

/** How the level plays left alone (and the kept clear on it as it is now). */
public sealed record FlowResult(int Gen, bool Ok, int Saved, int Lost, int Total, int Quota, int Ticks, float[] Dots, (int Saved, bool Passed, long Score, int Stars)? Clear, string? Error);

/**
 * The flow layer (create/flow.ts, flowWorker.ts): about 250 ms after the level changes, a worker
 * thread plays it left alone (nobody guides anyone), and the kept clear if there is one, and the
 * editor shows the footprints and "left alone, 12 of 20 get home". Only the latest request's
 * answer counts; a request made while one runs waits its turn.
 */
public sealed class Flow
{
	/** Longest a flow test runs (five minutes of play), and how many footprints it keeps. */
	const int MaxTicks = 60 * 60 * 5, MaxDots = 700;

	public FlowResult? Result { get; private set; }
	public event Action<FlowResult>? Answered;
	int _gen;
	(int gen, string spec, string? clear)? _next;
	double _at;
	Task<FlowResult>? _task;

	public void Request(JsObject spec, string? clear, double now, float delay = 0.25f)
	{
		_next = (++_gen, Spec.Write(spec), clear);
		_at = now + delay;
	}

	public void Tick(double now)
	{
		if (_task is { IsCompleted: true } t)
		{
			_task = null;
			if (t.IsCompletedSuccessfully && t.Result.Gen == _gen)
			{
				Result = t.Result;
				Answered?.Invoke(t.Result);
			}
		}
		if (_task == null && _next is { } n && now >= _at)
		{
			_next = null;
			Start(n);
		}
	}

	/** (Its own method: a lambda capturing `n` in Tick would allocate its closure on every call.) */
	void Start((int gen, string spec, string? clear) n) => _task = Task.Run(() => Run(n.gen, n.spec, n.clear));

	static FlowResult Run(int gen, string text, string? clear)
	{
		var spec = LevelSpec.Parse(text);
		try
		{
			var level = Compiler.Compile(spec).Level;
			var sim = new PathSim(level, 1);
			var trails = new List<List<float>>();
			while (!sim.Finished && sim.Tick < Math.Min(MaxTicks, level.TimeLimit))
			{
				sim.Step();
				if (sim.Tick % 24 != 0) continue;
				for (var i = 0; i < sim.Stats.Spawned; i++)
				{
					var s = (LState)sim.Lem.State[i];
					if (s is LState.Dead or LState.Saved or LState.Arrive) continue;
					var p = sim.PosOf(i);
					while (trails.Count <= i) trails.Add([]);
					trails[i].Add(p.X / 1024f);
					trails[i].Add(p.Y / 1024f);
					trails[i].Add(p.Z / 1024f);
				}
			}
			var total = 0;
			foreach (var tr in trails) total += tr.Count / 3;
			var every = Math.Max(1, (int)Math.Ceiling(total / (double)MaxDots));
			var dots = new List<float>();
			for (var i = 0; i < trails.Count; i++)
			{
				var st = (LState)sim.Lem.State[i];
				var home = st is LState.Saved or LState.Exiting ? 1f : 0f;
				var tr = trails[i];
				for (var k = 0; k < tr.Count / 3; k += every) dots.AddRange([tr[k * 3], tr[k * 3 + 1], tr[k * 3 + 2], home]);
			}
			(int, bool, long, int)? kept = null;
			if (clear != null)
			{
				try
				{
					var v = ReplayCodec.Verify(level, ReplayCodec.Decode(clear));
					kept = (v.Saved, v.Passed, v.Score, v.Stars);
				}
				catch (Exception)
				{
					kept = (0, false, 0, 0);
				}
			}
			return new FlowResult(gen, true, sim.Stats.Saved, sim.Stats.Dead, level.Driftlings, level.SaveQuota, sim.Tick, [.. dots], kept, null);
		}
		catch (Exception e)
		{
			return new FlowResult(gen, false, 0, 0, (int)(spec.Raw["driftlings"]?.AsNumber ?? 0), (int)(spec.Raw["quota"]?.AsNumber ?? 0), 0, [], null, e.Message);
		}
	}
}
