using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.World;
using Godot;

namespace Driftlings.Create;

/** Where the island is: as last grown, waiting for edits to settle, or growing. */
public enum GrowState { Idle, Waiting, Growing }

/** An island grown for a level: the spec it grew from, its world (maps, baked field, meshes) and its bake (gzipped). */
public sealed record Grown(JsObject Spec, LevelWorld World, byte[] Bake, bool TerrainChanged);

/**
 * The island layer (create/island.ts): the terrain grows again on a worker thread about 400 ms
 * after an edit to the paths, points, meadows or brooks has settled, and the island is re-dressed
 * around it. Scenery-only edits (how much scenery, lantern posts, the world) re-dress on the bake
 * as it was. A bake still running when a newer edit comes in finishes unseen, and the newest edit
 * grows straight after it (the rules' bake can't be stopped part-way, so it's let run out rather
 * than started over and over).
 */
public sealed class Island
{
	public Grown? Current { get; private set; }
	public GrowState State { get; private set; } = GrowState.Idle;
	public event Action<GrowState>? StateChanged;
	/** The island has grown again (re-dress with this). */
	public event Action<Grown>? Grew;
	/** The island didn't grow (the level is too broken to shape one): why. */
	public event Action<string>? Failed;

	JsObject? _want;
	double _at;
	Task<Grown>? _task;
	string _terrainKey = "", _dressKey = "";
	readonly List<TaskCompletionSource> _waiters = [];

	/** The ground's height at (x, z) on the island as last grown (just under its base off it). */
	public float GroundAt(float x, float z) => Current?.World.GroundAt(x, z) ?? Spec.BaseY;

	/** On the island (not over the sky)? */
	public bool OnIsland(float x, float z)
	{
		var w = Current?.World;
		return w != null && !float.IsNaN(w.HeightAt(x, z)) && x >= 0 && z >= 0 && x < w.Size.X && z < w.Size.Z;
	}

	public bool Pending => _task != null || _want != null;

	void Set(GrowState s)
	{
		if (s == State) return;
		State = s;
		StateChanged?.Invoke(s);
	}

	/** The level changed: grow again once edits settle (if anything that shapes the island changed). */
	public void Request(JsObject spec, double now, float delay = 0.4f)
	{
		string tk = Loose.TerrainKey(spec), dk = Loose.DressKey(spec);
		if (tk == _terrainKey && dk == _dressKey && _task == null)
		{
			_want = null;
			if (State == GrowState.Waiting) Set(GrowState.Idle);
			return;
		}
		_want = Spec.Clone(spec);
		_at = now + delay;
		Set(_task != null ? GrowState.Growing : GrowState.Waiting);
	}

	/** Grow now, whatever's pending (the first island, a level just opened, before a test). */
	public Task Flush(double now)
	{
		_at = Math.Min(_at, now);
		if (!Pending) return Task.CompletedTask;
		var t = new TaskCompletionSource();
		_waiters.Add(t);
		return t.Task;
	}

	/** Each frame: start what's due, and hand over what has grown. */
	public void Tick(double now)
	{
		if (_task is { IsCompleted: true } done)
		{
			_task = null;
			if (done.IsCompletedSuccessfully)
			{
				var g = done.Result;
				// A newer edit came in meanwhile: that one wins (it grows next, straight away).
				if (_want == null || Loose.TerrainKey(_want) == Loose.TerrainKey(g.Spec))
				{
					Current = g;
					_terrainKey = Loose.TerrainKey(g.Spec);
					_dressKey = Loose.DressKey(g.Spec);
					if (_want != null && Loose.DressKey(_want) == _dressKey) _want = null;
					Grew?.Invoke(g);
				}
				else _at = now;
			}
			else
			{
				GD.PushWarning($"[create] the island didn't grow: {done.Exception?.InnerException?.Message}");
				Failed?.Invoke(done.Exception?.InnerException?.Message ?? "");
			}
			if (_want == null)
			{
				Set(GrowState.Idle);
				foreach (var w in _waiters) w.TrySetResult();
				_waiters.Clear();
			}
			else Set(GrowState.Waiting);
		}
		if (_task == null && _want != null && now >= _at) Kick();
	}

	void Kick()
	{
		var spec = _want!;
		_want = null;
		var terrain = Current == null || Loose.TerrainKey(spec) != _terrainKey;
		var bake = terrain ? null : Current!.Bake;
		var id = spec["id"]?.AsString ?? "isle";
		Set(GrowState.Growing);
		_task = Task.Run(() =>
		{
			var t0 = Time.GetTicksMsec();
			// The island without its hand-placed props: the editor shows those live (PropLayer).
			var bare = Spec.Clone(spec);
			bare.Remove("props");
			var gen = Loose.Generate(new LevelSpec(bare));
			var w = LevelWorld.From(id, gen, bake);
			w.GrassPlan = World.Decor.PlanGrass(w);
			GD.Print($"[create] island grown in {Time.GetTicksMsec() - t0} ms ({(bake == null ? "baked" : "same bake")})");
			return new Grown(spec, w, w.FreshBake ?? bake!, terrain);
		});
	}
}
