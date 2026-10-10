using System;
using Godot;

namespace Driftlings.World;

/**
 * Camera-facing soft glow particles (apps/game/src/v2/world/particles.ts GlowParticles):
 * simulated here, drawn as one MultiMesh. Each particle is `Pos` (x, y, z, size) and `Col`
 * (r, g, b, alpha; HDR, so the bloom picks it up). `Commit()` hands a frame's state over in one
 * call, from arrays made once (no garbage a frame).
 */
public partial class GlowParticles : MultiMeshInstance3D
{
	public readonly float[] Pos;
	public readonly float[] Col;
	public readonly int Count;
	readonly float[] _buffer;
	readonly ShaderMaterial _mat;

	public GlowParticles(int count, bool additive = true)
	{
		Count = count;
		Pos = new float[count * 4];
		Col = new float[count * 4];
		_buffer = new float[count * 16];
		Multimesh = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseColors = true, Mesh = new QuadMesh { Size = Vector2.One }, InstanceCount = count };
		_mat = new ShaderMaterial { Shader = GD.Load<Shader>(additive ? "res://shaders/fx/glow_particle.gdshader" : "res://shaders/fx/soft_particle.gdshader") };
		MaterialOverride = _mat;
		CastShadow = ShadowCastingSetting.Off;
		// They're anywhere: never culled (frustumCulled = false).
		CustomAabb = new Aabb(new Vector3(-1e5f, -1e5f, -1e5f), new Vector3(2e5f, 2e5f, 2e5f));
		Commit(0);
	}

	public float Intensity
	{
		set => _mat.SetShaderParameter("intensity", value);
	}

	/** This frame's particles, the first `n` of them (all, unset). */
	public void Commit(int n = -1)
	{
		if (n < 0) n = Count;
		var b = _buffer;
		for (var i = 0; i < n; i++)
		{
			int o = i * 16, p = i * 4;
			var s = Pos[p + 3];
			b[o] = s; b[o + 1] = 0; b[o + 2] = 0; b[o + 3] = Pos[p];
			b[o + 4] = 0; b[o + 5] = s; b[o + 6] = 0; b[o + 7] = Pos[p + 1];
			b[o + 8] = 0; b[o + 9] = 0; b[o + 10] = s; b[o + 11] = Pos[p + 2];
			b[o + 12] = Col[p]; b[o + 13] = Col[p + 1]; b[o + 14] = Col[p + 2]; b[o + 15] = Col[p + 3];
		}
		Multimesh.Buffer = b;
		Multimesh.VisibleInstanceCount = n;
	}
}

/** Clumps of soil (and puffs of anything) that fly and fall (world/dirt.ts). */
public partial class Dirt : Node3D
{
	const int N = 260;
	readonly GlowParticles _fx = new(N, false);
	readonly float[] _vel = new float[N * 3];
	readonly float[] _life = new float[N];
	// (Seeded, so captures and goldens come out the same every time.)
	readonly Random _rnd = new(1);
	int _n;
	bool _quiet = true;

	public Dirt()
	{
		Name = "Dirt";
		Array.Fill(_life, 9f);
		AddChild(_fx);
	}

	static readonly Color Soil = new(0.45f, 0.3f, 0.2f);

	/** `count` bits from `at`, thrown with `power`, in `colour` (soil unset). */
	/** Nothing thrown up (play replayed quickly, for a rewind). */
	public bool Muted;

	public void Burst(Vector3 at, int count = 40, float power = 1, Color? colour = null)
	{
		if (Muted) return;
		var c = colour ?? Soil;
		for (var k = 0; k < count; k++)
		{
			var i = _n++ % N;
			_fx.Pos[i * 4] = at.X;
			_fx.Pos[i * 4 + 1] = at.Y + 0.3f;
			_fx.Pos[i * 4 + 2] = at.Z;
			_fx.Pos[i * 4 + 3] = 0.12f + _rnd.NextSingle() * 0.16f;
			_vel[i * 3] = (_rnd.NextSingle() - 0.5f) * 5 * power;
			_vel[i * 3 + 1] = (_rnd.NextSingle() * 5 + 2) * power;
			_vel[i * 3 + 2] = (_rnd.NextSingle() - 0.5f) * 5 * power;
			_fx.Col[i * 4] = c.R;
			_fx.Col[i * 4 + 1] = c.G;
			_fx.Col[i * 4 + 2] = c.B;
			_fx.Col[i * 4 + 3] = 1;
			_life[i] = 0;
		}
		_quiet = false;
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Particles");
		if (_quiet) return;
		var dt = MathF.Min((float)delta, 0.1f);
		var live = false;
		for (var i = 0; i < N; i++)
		{
			_life[i] += dt;
			var l = _life[i];
			_vel[i * 3 + 1] -= 12 * dt;
			for (var a = 0; a < 3; a++) _fx.Pos[i * 4 + a] += _vel[i * 3 + a] * dt;
			_fx.Col[i * 4 + 3] = l < 1.2f ? 1 - l / 1.2f : 0;
			live |= l < 1.2f;
		}
		_fx.Commit();
		// Nothing left in the air: stop until the next burst.
		if (!live) _quiet = true;
	}
}

/** Soft mist puffs streaming down a waterfall and billowing where it meets the clouds (particles.ts Mist). */
public partial class Mist : Node3D
{
	readonly GlowParticles _fx;
	readonly float[] _life;
	readonly Func<Random, Vector3> _src;
	readonly Random _rnd = new(7);

	public Mist(int count, Func<Random, Vector3> src)
	{
		Name = "Mist";
		_fx = new GlowParticles(count, false);
		_life = new float[count];
		_src = src;
		for (var i = 0; i < count; i++)
		{
			_life[i] = _rnd.NextSingle();
			Respawn(i);
		}
		AddChild(_fx);
	}

	void Respawn(int i)
	{
		var p = _src(_rnd);
		_fx.Pos[i * 4] = p.X + (_rnd.NextSingle() - 0.5f) * 1.5f;
		_fx.Pos[i * 4 + 1] = p.Y;
		_fx.Pos[i * 4 + 2] = p.Z + (_rnd.NextSingle() - 0.5f) * 1.5f;
		_fx.Pos[i * 4 + 3] = 1;
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Particles");
		var dt = MathF.Min((float)delta, 0.1f);
		var P = _fx.Pos;
		var C = _fx.Col;
		for (var i = 0; i < _fx.Count; i++)
		{
			_life[i] += dt * 0.18f;
			if (_life[i] > 1)
			{
				_life[i] = 0;
				Respawn(i);
			}
			var l = _life[i];
			P[i * 4 + 1] -= dt * 3.5f * (1 - l * 0.6f);
			P[i * 4] += dt * 0.6f;
			P[i * 4 + 3] = 1.2f + l * 5;
			C[i * 4] = 1.0f;
			C[i * 4 + 1] = 0.96f;
			C[i * 4 + 2] = 0.92f;
			C[i * 4 + 3] = MathF.Sin(l * MathF.PI) * 0.35f;
		}
		_fx.Commit();
	}
}
