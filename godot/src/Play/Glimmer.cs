using System;
using System.Collections.Generic;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * Glimmer (apps/game/src/v2/path/glimmer.ts): the little lights of the mechanics. Sparkles that
 * burst and rise (a prism set down, a door waking), swirl into or out of a rune, or stream along a
 * line (power reaching a door), all in one instanced draw. It also keeps the mechanics' clock,
 * `Flow`: the seconds their shimmer runs on, which stands still with reduced motion, handed to
 * every material that asks for it (`Clock`).
 */
public partial class Glimmer : Node3D
{
	const int N = 640;
	readonly GlowParticles _fx = new(N);
	readonly float[] _vel = new float[N * 3];
	readonly float[] _life = new float[N];
	readonly float[] _span = new float[N];
	/** 0: drift and slow, 1: swirl round a centre (a rune), 2: fly to a target. */
	readonly byte[] _mode = new byte[N];
	readonly float[] _centre = new float[N * 4];
	readonly List<ShaderMaterial> _clocked = [];
	// (Seeded, so captures come out the same every time.)
	readonly Random _rnd = new(5);
	int _n;
	/** Something is out: the particles need drawing (none: nothing to hand over, nothing drawn). */
	bool _busy;
	/** Seconds of motion so far (frozen while reduced motion is on). */
	public float Flow { get; private set; }
	public bool Still;

	static readonly StringName FlowParam = "flow";

	public Glimmer()
	{
		Name = "Glimmer";
		Array.Fill(_life, 9f);
		Array.Fill(_span, 1f);
		AddChild(_fx);
	}

	/** A material whose shimmer runs on the mechanics' clock (its `flow` uniform). */
	public ShaderMaterial Clock(ShaderMaterial m)
	{
		_clocked.Add(m);
		m.SetShaderParameter(FlowParam, Flow);
		return m;
	}

	int Next()
	{
		_busy = true;
		return _n++ % N;
	}

	float R() => _rnd.NextSingle();

	void Put(int i, Vector3 at, float size, Vector3 rgb, float alpha)
	{
		var P = _fx.Pos;
		var C = _fx.Col;
		P[i * 4] = at.X;
		P[i * 4 + 1] = at.Y;
		P[i * 4 + 2] = at.Z;
		P[i * 4 + 3] = size;
		C[i * 4] = rgb.X;
		C[i * 4 + 1] = rgb.Y;
		C[i * 4 + 2] = rgb.Z;
		C[i * 4 + 3] = alpha;
	}

	/** A burst of sparkles rising from `at`, in a colour (HDR, linear). */
	public void Burst(Vector3 at, int count, Vector3 rgb, float power = 1, float rise = 1)
	{
		for (var k = 0; k < count; k++)
		{
			var i = Next();
			float a = R() * MathF.Tau, r = R() * 0.25f;
			Put(i, new Vector3(at.X + MathF.Cos(a) * r, at.Y + R() * 0.2f, at.Z + MathF.Sin(a) * r), 0.07f + R() * 0.09f, rgb, 1);
			var sp = (0.6f + R() * 1.6f) * power;
			_vel[i * 3] = MathF.Cos(a) * sp;
			_vel[i * 3 + 1] = (0.8f + R() * 2.2f) * rise * power;
			_vel[i * 3 + 2] = MathF.Sin(a) * sp;
			_life[i] = 0;
			_span[i] = 0.8f + R() * 0.7f;
			_mode[i] = 0;
		}
	}

	/**
	 * Motes swirling round a vertical axis at `at`: inward and down (`dir` -1, sinking into a rune)
	 * or outward and up (`dir` 1, rising out of one).
	 */
	public void Swirl(Vector3 at, int count, Vector3 rgb, int dir)
	{
		for (var k = 0; k < count; k++)
		{
			var i = Next();
			var a = R() * MathF.Tau;
			var r = dir < 0 ? 0.55f + R() * 0.35f : 0.05f + R() * 0.15f;
			var y = dir < 0 ? 0.4f + R() * 0.9f : R() * 0.3f;
			_centre[i * 4] = at.X;
			_centre[i * 4 + 1] = at.Y;
			_centre[i * 4 + 2] = at.Z;
			_centre[i * 4 + 3] = a;
			// The velocity holds: radius, height, which way.
			_vel[i * 3] = r;
			_vel[i * 3 + 1] = y;
			_vel[i * 3 + 2] = dir;
			Put(i, new Vector3(at.X + MathF.Cos(a) * r, at.Y + y, at.Z + MathF.Sin(a) * r), 0.1f + R() * 0.08f, rgb, 1);
			_life[i] = 0;
			_span[i] = 0.6f + R() * 0.4f;
			_mode[i] = 1;
		}
	}

	/** One sparkle that hangs where it's made and fades (a trail, laid a dot a frame). */
	public void Dot(Vector3 at, Vector3 rgb, float size = 0.12f, float secs = 0.45f)
	{
		var i = Next();
		Put(i, at, size, rgb, 1);
		_vel[i * 3] = 0;
		_vel[i * 3 + 1] = 0.15f;
		_vel[i * 3 + 2] = 0;
		_life[i] = 0;
		_span[i] = secs;
		_mode[i] = 0;
	}

	/** Sparkles streaming from `from` to `to` (power reaching what it powers), spread over `secs`. */
	public void Stream(Vector3 from, Vector3 to, int count, Vector3 rgb, float secs = 0.9f)
	{
		for (var k = 0; k < count; k++)
		{
			var i = Next();
			_centre[i * 4] = to.X;
			_centre[i * 4 + 1] = to.Y;
			_centre[i * 4 + 2] = to.Z;
			Put(i, from, 0.08f + R() * 0.06f, rgb, 0);
			_vel[i * 3] = from.X;
			_vel[i * 3 + 1] = from.Y;
			_vel[i * 3 + 2] = from.Z;
			// A head start below zero staggers them along the way.
			_life[i] = -(k / (float)count) * secs * 0.6f;
			_span[i] = secs;
			_mode[i] = 2;
		}
	}

	public void Update(float dt)
	{
		if (!Still)
		{
			Flow += dt;
			foreach (var m in _clocked) m.SetShaderParameter(FlowParam, Flow);
		}
		if (!_busy) return;
		var P = _fx.Pos;
		var C = _fx.Col;
		var V = _vel;
		var live = false;
		for (var i = 0; i < N; i++)
		{
			var l = _life[i] += dt;
			var span = _span[i];
			if (l > span)
			{
				C[i * 4 + 3] = 0;
				continue;
			}
			live = true;
			var k = MathF.Max(0, l / span);
			if (Still && _mode[i] != 2)
			{
				// Reduced motion: they glow where they were made and fade, without flying about.
				C[i * 4 + 3] = MathF.Sin(MathF.Min(1, k) * MathF.PI) * 0.8f;
			}
			else if (_mode[i] == 0)
			{
				V[i * 3] *= MathF.Exp(-dt * 2.5f);
				V[i * 3 + 2] *= MathF.Exp(-dt * 2.5f);
				V[i * 3 + 1] = V[i * 3 + 1] * MathF.Exp(-dt * 1.5f) - dt * 0.6f;
				for (var a = 0; a < 3; a++) P[i * 4 + a] += V[i * 3 + a] * dt;
				C[i * 4 + 3] = MathF.Min(1, (1 - k) * 2) * (0.75f + 0.25f * MathF.Sin(l * 30 + i));
			}
			else if (_mode[i] == 1)
			{
				var dir = V[i * 3 + 2];
				var r = dir < 0 ? V[i * 3] * (1 - k * 0.9f) : V[i * 3] + k * 0.7f;
				var y = dir < 0 ? V[i * 3 + 1] * (1 - k) : V[i * 3 + 1] + k * 1.6f;
				var a = _centre[i * 4 + 3] + l * 7 * (dir < 0 ? 1.4f : 1);
				P[i * 4] = _centre[i * 4] + MathF.Cos(a) * r;
				P[i * 4 + 1] = _centre[i * 4 + 1] + y;
				P[i * 4 + 2] = _centre[i * 4 + 2] + MathF.Sin(a) * r;
				C[i * 4 + 3] = MathF.Sin(k * MathF.PI);
			}
			else
			{
				if (l < 0)
				{
					C[i * 4 + 3] = 0;
					continue;
				}
				var e = Still ? 1 : k * k * (3 - 2 * k);
				for (var a = 0; a < 3; a++) P[i * 4 + a] = V[i * 3 + a] + (_centre[i * 4 + a] - V[i * 3 + a]) * e;
				if (!Still) P[i * 4 + 1] += MathF.Sin(k * MathF.PI) * 0.6f;
				C[i * 4 + 3] = MathF.Sin(k * MathF.PI) * 0.9f + 0.1f;
			}
		}
		_fx.Commit();
		// All out: nothing to hand over until the next sparkle.
		if (!live) _busy = false;
	}
}
