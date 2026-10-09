using System;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * Light beams in the Crystal Caverns (apps/game/src/v2/path/lightBeams.ts): a glowing shaft along
 * every lit lane between two light points, all in one MultiMesh. Each beam is a soft tube, a bright
 * warm core fading to a lilac fringe (and a wide faint halo round it), with bands of brighter light
 * running away from the source and a few motes drifting along it. When a beam lights up, its light
 * runs out from the source end (the next beam along waits for it); when it goes dark it fades.
 * Everything is driven per instance, so beams coming and going never touch a shader.
 */
public partial class LightBeams : Node3D
{
	/** How fast a beam's light runs along it when it wakes (units a second). */
	const float Run = 16;
	/** Each beam further from the source waits this long, so the light spreads from it. */
	const float Stagger = 0.28f;

	readonly MultiMesh _mm;
	/** Per instance: glow 0…1, how far its light has run 0…1, direction ±1, halo 0|1. */
	readonly float[] _beam;
	/** The MultiMesh's buffer (transforms fixed, the custom data written each frame). */
	readonly float[] _buffer;
	readonly (Vector3 a, Vector3 b)[] _lanes;
	readonly float[] _len;
	/** Per lane: 1 lit a → b, -1 lit b → a, 2 both ways, 0 dark (as last seen). */
	readonly sbyte[] _state;
	readonly float[] _glow;
	readonly double[] _startAt;
	readonly GlowParticles _motes;
	readonly float[] _moteT;
	readonly int _perBeam;
	double _clock;

	public LightBeams(Vector3[] ends, (int A, int B)[] lanes, Glimmer glimmer, bool low)
	{
		Name = "LightBeams";
		var n = lanes.Length;
		_lanes = new (Vector3, Vector3)[n];
		_len = new float[n];
		_state = new sbyte[n];
		_glow = new float[n];
		_startAt = new double[n];
		for (var l = 0; l < n; l++)
		{
			_lanes[l] = (ends[lanes[l].A], ends[lanes[l].B]);
			_len[l] = MathF.Max(0.01f, (_lanes[l].b - _lanes[l].a).Length());
		}
		// Two instances a lane: the core (k < n) and a wide faint halo round it.
		var count = Math.Max(1, n * 2);
		_beam = new float[count * 4];
		_buffer = new float[count * 16];
		for (var l = 0; l < n; l++)
		{
			var (a, b) = _lanes[l];
			var up = (b - a) / _len[l];
			foreach (var (k, r) in new[] { (l, 0.1f), (l + n, 0.3f) })
			{
				var basis = Along(up) * Basis.FromScale(new Vector3(r, _len[l], r));
				var o = k * 16;
				_buffer[o] = basis.X.X; _buffer[o + 1] = basis.Y.X; _buffer[o + 2] = basis.Z.X; _buffer[o + 3] = a.X;
				_buffer[o + 4] = basis.X.Y; _buffer[o + 5] = basis.Y.Y; _buffer[o + 6] = basis.Z.Y; _buffer[o + 7] = a.Y;
				_buffer[o + 8] = basis.X.Z; _buffer[o + 9] = basis.Y.Z; _buffer[o + 10] = basis.Z.Z; _buffer[o + 11] = a.Z;
				_beam[k * 4 + 2] = 1;
				_beam[k * 4 + 3] = k >= n ? 1 : 0;
			}
		}
		_mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseCustomData = true, Mesh = Tube(14), InstanceCount = count };
		var mat = glimmer.Clock(new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/light_beam.gdshader") });
		AddChild(new MultiMeshInstance3D
		{
			Name = "Beams",
			Multimesh = _mm,
			MaterialOverride = mat,
			CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
			CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)),
		});
		Commit();
		// Motes drifting along each lit beam (fewer on the low tier).
		_perBeam = low ? 3 : 7;
		_motes = new GlowParticles(Math.Max(1, n * _perBeam));
		_moteT = new float[_motes.Count];
		var rnd = new Random(11);
		for (var i = 0; i < _moteT.Length; i++) _moteT[i] = rnd.NextSingle();
		AddChild(_motes);
	}

	/** A basis whose y axis runs along `up`. */
	static Basis Along(Vector3 up)
	{
		var y = up.Normalized();
		var x = (MathF.Abs(y.Y) < 0.99f ? Vector3.Up : Vector3.Back).Cross(y).Normalized();
		return new Basis(x, y, x.Cross(y));
	}

	/** An open tube of radius 1 from y = 0 to y = 1 (three's open CylinderGeometry, moved up half). */
	static ArrayMesh Tube(int sides)
	{
		var pos = new Vector3[(sides + 1) * 2];
		var nor = new Vector3[pos.Length];
		var idx = new int[sides * 6];
		for (var i = 0; i <= sides; i++)
		{
			var a = i / (float)sides * MathF.Tau;
			var d = new Vector3(MathF.Sin(a), 0, MathF.Cos(a));
			pos[i * 2] = d;
			pos[i * 2 + 1] = d + Vector3.Up;
			nor[i * 2] = nor[i * 2 + 1] = d;
			if (i == sides) continue;
			var o = i * 6;
			int b0 = i * 2, t0 = b0 + 1, b1 = b0 + 2, t1 = b0 + 3;
			idx[o] = b0; idx[o + 1] = t0; idx[o + 2] = b1;
			idx[o + 3] = b1; idx[o + 4] = t0; idx[o + 5] = t1;
		}
		var arrays = new Godot.Collections.Array();
		arrays.Resize((int)Mesh.ArrayType.Max);
		arrays[(int)Mesh.ArrayType.Vertex] = pos;
		arrays[(int)Mesh.ArrayType.Normal] = nor;
		arrays[(int)Mesh.ArrayType.Index] = idx;
		var m = new ArrayMesh();
		m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
		return m;
	}

	void Commit()
	{
		var count = _beam.Length / 4;
		for (var k = 0; k < count; k++)
			for (var c = 0; c < 4; c++) _buffer[k * 16 + 12 + c] = _beam[k * 4 + c];
		_mm.Buffer = _buffer;
	}

	/**
	 * Follow the light: `lit(2·l)` / `lit(2·l + 1)` say whether lane l is lit each way, and `depth`
	 * how many beams the light passed through to get there (for the stagger).
	 */
	public void Update(float dt, byte[] lit, Func<int, int> depth, bool still)
	{
		_clock += dt;
		var n = _lanes.Length;
		var B = _beam;
		var dirty = false;
		for (var l = 0; l < n; l++)
		{
			bool f = 2 * l < lit.Length && lit[2 * l] == 1, r = 2 * l + 1 < lit.Length && lit[2 * l + 1] == 1;
			sbyte st = f && r ? (sbyte)2 : f ? (sbyte)1 : r ? (sbyte)-1 : (sbyte)0;
			if (st != _state[l])
			{
				// Woken (or turned round): the light runs out again from its source end.
				if (st != 0) _startAt[l] = _clock + depth(st == -1 ? 2 * l + 1 : 2 * l) * Stagger;
				_state[l] = st;
			}
			var len = _len[l];
			var want = st != 0 ? 1 : 0;
			var g = _glow[l] + (want - _glow[l]) * MathF.Min(1, dt * (st != 0 ? 6 : 3.5f));
			_glow[l] = g;
			var run = st == 0 ? B[l * 4 + 1] : still ? 1 : (float)Math.Clamp((_clock - _startAt[l]) * Run / len, 0, 1);
			// Before its turn comes, a waiting beam stays dark.
			var shown = st != 0 && run <= 0 ? 0 : g;
			float dir = st == -1 ? -1 : 1;
			for (var j = 0; j < 2; j++)
			{
				var k = j == 0 ? l : l + n;
				if (B[k * 4] != shown || B[k * 4 + 1] != run || B[k * 4 + 2] != dir) dirty = true;
				B[k * 4] = shown;
				B[k * 4 + 1] = run;
				B[k * 4 + 2] = dir;
			}
		}
		if (dirty) Commit();
		if (n == 0) return;
		// Motes drift along each lit beam, away from its source.
		var P = _motes.Pos;
		var C = _motes.Col;
		var any = false;
		for (var i = 0; i < _motes.Count; i++)
		{
			var l = i / _perBeam;
			var (a, b) = _lanes[l];
			float len = _len[l], g = B[l * 4], run = B[l * 4 + 1], dir = B[l * 4 + 2];
			if (!still) _moteT[i] = (_moteT[i] + dt * 1.1f / MathF.Max(1, len)) % 1;
			var k = _moteT[i];
			var u = dir < 0 ? 1 - k : k;
			var wob = MathF.Sin(i * 12.9f + k * 9) * 0.07f;
			P[i * 4] = a.X + (b.X - a.X) * u + wob;
			P[i * 4 + 1] = a.Y + (b.Y - a.Y) * u + MathF.Cos(i * 7.1f + k * 7) * 0.07f;
			P[i * 4 + 2] = a.Z + (b.Z - a.Z) * u - wob;
			P[i * 4 + 3] = 0.07f;
			C[i * 4] = 3.0f;
			C[i * 4 + 1] = 2.2f;
			C[i * 4 + 2] = 1.2f;
			C[i * 4 + 3] = k < run ? g * MathF.Sin(k * MathF.PI) * 0.8f : 0;
			any |= g > 0;
		}
		// (All dark: nothing to hand over once they've faded.)
		if (any || _motesShown)
		{
			_motes.Commit();
			_motesShown = any;
		}
	}

	bool _motesShown = true;
}
