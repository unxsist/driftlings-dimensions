using System;
using Driftlings.Sim;
using Driftlings.Terrain;
using Godot;

namespace Driftlings.Actors;

/** How a Driftling meets the world this frame (actors/footing.ts `Footing`). */
public enum Ground : byte
{
	/** In the air (falling, floating, riding a lift…): drawn where the session puts it. */
	Air,
	/** On the island: feet on the rock and soil drawn under them. */
	Land,
	/** On a bridge, a crumbling path or spirit glass: on its deck, or on the bank where that's higher. */
	Deck,
	/** On the water (a raft, or washed back by the tide): never lower than the sand under it. */
	Water,
	/** Dropping down a dug shaft: from wherever it stood at the rim, only ever down. */
	Shaft,
	/** Digging: on the floor of its hole, and down to the cave's floor once it breaks through. */
	Dig,
}

/**
 * Where drawn Driftlings meet the island (apps/game/src/v2/actors/footing.ts). The sim walks them
 * along its path lines, which run near the drawn ground but not on it: the island is grown round
 * the lines and smoothed, carved by digs and blasts, and rounded off at every lip. So each frame a
 * walker's feet are fitted to the ground drawn under it (a GroundProbe), with a quick ease where
 * that ground steps rather than a pop; its body is kept out of rock faces ahead of it (it stops at
 * the face of a hill it's about to tunnel, or the rim of a hole); it leans a little into slopes and
 * ducks under a low roof. With reduced motion every ease settles at once. Only the drawing moves.
 */
public sealed class Footing
{
	/** A step this big in the ground eases instead of snapping (anything smaller is just followed). */
	const float Step = 0.12f;
	/** The chest and the head: where a body first meets a rock face ahead. */
	const float Chest = 0.55f, Head = 0.92f, Ahead = 0.2f;

	public GroundProbe? Probe;
	float[] _y = [], _offX = [], _offZ = [], _drop = [], _lean = [], _squash = [], _lastX = [], _lastZ = [];
	bool[] _known = [];

	/** How a Driftling in sim state `st` on an edge of `kind` meets the world (path/pathView.ts footingOf). */
	public static Ground Of(LState st, EdgeKind kind) => st switch
	{
		LState.Dig => Ground.Dig,
		LState.Walk or LState.Guide or LState.Wait or LState.Build or LState.Bash or LState.Warp =>
			kind is EdgeKind.Bridge or EdgeKind.Crumble or EdgeKind.Spirit ? Ground.Deck : Ground.Land,
		LState.Fall => kind == EdgeKind.Dig ? Ground.Shaft : Ground.Air,
		LState.Wash or LState.Paddle => Ground.Water,
		_ => Ground.Air,
	};

	void Grow(int n)
	{
		if (_y.Length >= n) return;
		var m = Math.Max(n, Math.Max(_y.Length * 2, 16));
		var old = _squash.Length;
		Array.Resize(ref _y, m);
		Array.Resize(ref _offX, m);
		Array.Resize(ref _offZ, m);
		Array.Resize(ref _drop, m);
		Array.Resize(ref _lean, m);
		Array.Resize(ref _squash, m);
		Array.Resize(ref _lastX, m);
		Array.Resize(ref _lastZ, m);
		Array.Resize(ref _known, m);
		for (var i = old; i < m; i++) _squash[i] = 1;
	}

	/** Forget everyone (a restart, a rewind): the next fit starts afresh. */
	public void Reset()
	{
		Array.Clear(_known);
		Array.Clear(_offX);
		Array.Clear(_offZ);
		Array.Clear(_lean);
		Array.Fill(_squash, 1f);
	}

	/** Whether Driftling i is dropping where the ground fell away under it (a digger into the cave below). */
	public bool Dropping(int i) => i < _drop.Length && _drop[i] > 0;

	/** Driftling i left the ground (or was hidden): it starts afresh when it's back. */
	public void Lift(int i)
	{
		if (i < _known.Length) _known[i] = false;
	}

	/** Whether feet drawn at `p` are on the ground (a climber on its way to the face, or over its top). */
	public bool OnFoot(Vector3 p) => Probe?.Floor(p.X, p.Y, p.Z, 0.12f, 0.12f) is { } f && MathF.Abs(f - p.Y) < 0.08f;

	/**
	 * Fit Driftling i, drawn at `p` (the session's place for it, changed in place) facing `yaw`, to
	 * the ground. `mode`: how it meets the world. `dt`: seconds since the last frame. Gives how far
	 * it leans (radians, + forward) and how far it's squashed to duck under rock (1: upright).
	 */
	public void Fit(int i, ref Vector3 p, float yaw, Ground mode, float dt, bool still, out float pitch, out float duck)
	{
		pitch = 0;
		duck = 1;
		var g = Probe;
		Grow(i + 1);
		if (g == null || mode == Ground.Air)
		{
			_known[i] = false;
			_y[i] = p.Y;
			_offX[i] = _offZ[i] = _drop[i] = _lean[i] = 0;
			_squash[i] = 1;
			return;
		}
		float fx = MathF.Sin(yaw), fz = MathF.Cos(yaw);
		// Somewhere else at once (warped between rune stones): it starts afresh there, no easing over.
		if (_known[i] && MathF.Sqrt((p.X - _lastX[i]) * (p.X - _lastX[i]) + (p.Z - _lastZ[i]) * (p.Z - _lastZ[i])) > 1) _known[i] = false;
		_lastX[i] = p.X;
		_lastZ[i] = p.Z;
		if (mode == Ground.Shaft)
		{
			// Down a dug shaft from where it stood at its rim: off the rim into the middle, and only
			// ever down (the sim's line starts higher, at the path), onto the floor at the bottom.
			var kk = still ? 0 : MathF.Exp(-dt * 10);
			_offX[i] *= kk;
			_offZ[i] *= kk;
			p.X += _offX[i];
			p.Z += _offZ[i];
			if (_known[i] && p.Y > _y[i]) p.Y = _y[i];
			if (g.Floor(p.X, p.Y, p.Z, 0.05f, 0.6f) is { } fl && fl < p.Y) p.Y = fl;
			_y[i] = p.Y;
			_known[i] = true;
			return;
		}
		// Out of a rock face ahead: back along the way it faces until chest and head are clear.
		var back = 0f;
		for (var d = 0f; d <= 0.6f; d += 0.06f)
		{
			float x = p.X + fx * (Ahead - d), z = p.Z + fz * (Ahead - d);
			if (g.Density(x, p.Y + Chest, z) < -6 && g.Density(p.X - fx * d, p.Y + Head, p.Z - fz * d) < -6) break;
			back = d + 0.06f;
		}
		if (back > 0.6f) back = 0;
		var sim = p.Y;
		// At the rim of a hole (a shaft being dug, the end of a path at a lip): no ground under the
		// path ahead, so it stops on the rim rather than walking out over nothing.
		// (Next to a dug shaft, ground well under the path is the inside of the hole, not ground.)
		var holes = mode == Ground.Land && g.CarvedNear(p.X, p.Z);
		var side = 0f;
		if (mode == Ground.Land && Lost(g, p.X - fx * back, p.Z - fz * back, fx, fz, sim, holes))
		{
			// The nearest ground: back the way it came, or to one side (a path along a lip, a cave
			// open on one side). Of the spots as near as each other, the one nearest where it's drawn
			// now: no shuffling from side to side as the path moves on over the hole.
			float ox = _offX[i], oz = _offZ[i];
			for (var d = 0.1f; d <= 0.9f; d += 0.1f)
			{
				var best = float.PositiveInfinity;
				float nb = back, ns = 0;
				for (var s = 0; s < 3; s++)
				{
					// Back the way it came, or to either side, this far: the spot to test, and to step to.
					float tb = s == 0 ? back + d : back, ts = s == 0 ? 0 : s == 1 ? d : -d;
					float sb = s == 0 ? back + d + 0.05f : back, ss = s == 0 ? 0 : s == 1 ? d + 0.05f : -d - 0.05f;
					if (Lost(g, p.X - fx * tb + fz * ts, p.Z - fz * tb - fx * ts, fx, fz, sim, holes)) continue;
					float tx = -fx * sb + fz * ss, tz = -fz * sb - fx * ss, far = (tx - ox) * (tx - ox) + (tz - oz) * (tz - oz);
					if (far < best) (best, nb, ns) = (far, sb, ss);
				}
				if (best < float.PositiveInfinity)
				{
					back = nb;
					side = ns;
					break;
				}
			}
		}
		{
			// Toward that offset (quickly when it must step further, gently when it eases back).
			float tx = -fx * back + fz * side, tz = -fz * back - fx * side;
			float ox = _offX[i], oz = _offZ[i];
			var k = still || !_known[i] ? 1 : 1 - MathF.Exp(-dt * (tx * tx + tz * tz > ox * ox + oz * oz ? 30 : 10));
			_offX[i] = ox + (tx - ox) * k;
			_offZ[i] = oz + (tz - oz) * k;
		}
		p.X += _offX[i];
		p.Z += _offZ[i];
		// Feet on the ground drawn under it (a digger whose shaft has opened into a cave below drops
		// to its floor).
		var floor = g.Floor(p.X, sim, p.Z, 0.55f, mode == Ground.Deck ? 0.6f : 0.95f);
		if (floor == null && mode == Ground.Dig) floor = g.Floor(p.X, sim, p.Z, 0.3f, 4);
		var want = sim;
		if (mode is Ground.Land or Ground.Dig) want = floor ?? sim;
		// (A bridge's deck is the sim's line; the bank where that's higher.)
		else if (mode == Ground.Deck) want = floor is { } fd && fd > sim - 0.05f ? fd : sim;
		else if (mode == Ground.Water) want = floor is { } fw ? MathF.Max(sim, fw) : sim;
		var was = _y[i];
		if (!_known[i] || still || MathF.Abs(want - was) <= Step) _y[i] = want;
		else if (want < was - 0.3f)
		{
			// The ground fell away under it (a digger breaking into the cave below): it drops.
			// (Never slower than the usual ease: a short drop is over in a few frames.)
			_drop[i] += 30 * dt;
			_y[i] = MathF.Max(want, MathF.Min(was - _drop[i] * dt, was + (want - was) * (1 - MathF.Exp(-dt * 22))));
		}
		else _y[i] = was + (want - was) * (1 - MathF.Exp(-dt * (want > was ? 30 : 22)));
		if (want >= was - 0.3f) _drop[i] = 0;
		_known[i] = true;
		p.Y = _y[i];
		if (mode == Ground.Water) return;
		// Lean a little into the slope underfoot.
		var ahead = g.Floor(p.X + fx * 0.3f, p.Y, p.Z + fz * 0.3f, 0.4f, 0.4f);
		var behind = g.Floor(p.X - fx * 0.3f, p.Y, p.Z - fz * 0.3f, 0.4f, 0.4f);
		var slope = ahead is { } ah && behind is { } bh ? MathF.Atan2(ah - bh, 0.6f) : 0;
		var lean = Math.Clamp(slope * 0.3f, -0.22f, 0.22f);
		_lean[i] = still ? lean : _lean[i] + (lean - _lean[i]) * MathF.Min(1, dt * 8);
		pitch = _lean[i];
		// Duck under a low roof (a cave, a tunnel just bashed, an overhang).
		var roof = g.Ceiling(p.X, p.Y + 0.3f, p.Z, 1.0f);
		var low = roof is { } r ? Math.Clamp((r - p.Y - 0.04f) / 1.1f, 0.7f, 1) : 1;
		_squash[i] = still ? low : _squash[i] + (low - _squash[i]) * MathF.Min(1, dt * 12);
		duck = _squash[i];
	}

	/** No ground under the sole drawn at (x, z): its middle and both its sides (a sole is wider than a point). */
	static bool Lost(GroundProbe g, float x, float z, float fx, float fz, float sim, bool holes) =>
		Gone(g, x, z, sim, holes) || Gone(g, x + fz * 0.15f, z - fx * 0.15f, sim, holes) || Gone(g, x - fz * 0.15f, z + fx * 0.15f, sim, holes);

	static bool Gone(GroundProbe g, float x, float z, float sim, bool holes) => g.Floor(x, sim, z, 0.55f, 0.95f) is not { } f || (holes && f < sim - 0.3f);
}
