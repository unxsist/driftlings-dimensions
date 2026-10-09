using System;
using System.Collections.Generic;
using Driftlings.Actors;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * Coral Cove's Driftlings by the water (apps/game/src/v2/path/pathView.ts, actors/ripples.ts):
 * those waiting for low water gather in a little crowd on the dry shore, facing out over it, in rows
 * of three by their place in the queue; those washed back by the tide bob in it, and those paddling
 * a raft ride on it; rings spread on the water round everyone in it, so it reads as wading, not as
 * legs through the sand (one draw). With reduced motion one ring holds still.
 */
public partial class Wading : Node3D
{
	/** Rings for this many Driftlings in the water at once. */
	const int Max = 64;

	PathLevel _level = null!;
	Func<float, float, float> _ground = null!;
	Tides _tides = null!;
	/** The run these places belong to (a restart starts a fresh one). */
	PathSim? _sim;
	/** Each Driftling's step aside into the waiting crowd (eased), and the water it's in (NaN: none). */
	float[] _offX = [], _offZ = [], _water = [];
	MultiMeshInstance3D _rings = null!;
	ShaderMaterial _mat = null!;
	readonly float[] _buffer = new float[Max * 16];
	int _shown = -1;
	static readonly StringName Flow = "flow";

	public static Wading Build(Node parent, PathLevel level, Func<float, float, float> ground, Tides tides)
	{
		var w = new Wading { Name = "Wading", _level = level, _ground = ground, _tides = tides };
		var n = level.Driftlings;
		w._offX = new float[n];
		w._offZ = new float[n];
		w._water = new float[n];
		Array.Fill(w._water, float.NaN);
		w._mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/ripple.gdshader"), RenderPriority = 4 };
		var mm = new MultiMesh
		{
			TransformFormat = MultiMesh.TransformFormatEnum.Transform3D,
			UseCustomData = true,
			Mesh = new PlaneMesh { Size = Vector2.One },
			InstanceCount = Max,
			VisibleInstanceCount = 1,
		};
		// (One ring of no size from the start, so its shader is ready before anyone gets wet.)
		w._rings = new MultiMeshInstance3D
		{
			Name = "Ripples",
			Multimesh = mm,
			MaterialOverride = w._mat,
			CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
			CustomAabb = new Aabb(new Vector3(-1e5f, -1e5f, -1e5f), new Vector3(2e5f, 2e5f, 2e5f)),
		};
		w.AddChild(w._rings);
		parent.AddChild(w);
		w.Commit(0);
		return w;
	}

	/** Where Driftling i is drawn this tick (`p`: on its path, its sway added), and which way it faces. */
	public Vector3 Place(PathSim sim, int i, Vector3 p, ref float heading)
	{
		if (sim != _sim)
		{
			_sim = sim;
			Array.Clear(_offX);
			Array.Clear(_offZ);
			Array.Fill(_water, float.NaN);
		}
		if (i >= _offX.Length) return p;
		var L = sim.Lem;
		var st = (LState)L.State[i];
		float wantX = 0, wantZ = 0;
		_water[i] = float.NaN;
		if (st == LState.Wait)
		{
			// Waiting for low water: a little crowd on the shore, facing out over the water, in rows
			// of three by its place in the queue (the next to step onto the sand at the front).
			var e = L.Edge[i];
			var E = _level.Edges[e];
			var n = L.Dir[i] > 0 ? E.A : E.B;
			var d = Junctions.Departing(_level, e, n);
			heading = MathF.Atan2(d.X, d.Z);
			float fx = MathF.Sin(heading), fz = MathF.Cos(heading);
			var rank = 0;
			for (var j = 0; j < sim.Stats.Spawned; j++)
			{
				if (j == i || L.State[j] != (byte)LState.Wait || L.Edge[j] != e || L.Dir[j] != L.Dir[i]) continue;
				if (L.Timer[j] < L.Timer[i] || (L.Timer[j] == L.Timer[i] && j < i)) rank++;
			}
			float Jit(int k) => ((PathSim.H32((int)sim.Seed, i, k) % 1000) / 1000f - 0.5f) * 0.22f;
			float back = 0.35f + rank / 3 * 0.5f + Jit(21), side = (rank % 3 - 1) * 0.55f + Jit(22);
			// On the dry shore, not out in the sea: a place whose ground runs down under the path (a
			// beach sloping into the water) closes in toward the path, then steps further back.
			for (var k = 0; k < 5 && Low(p, fx, fz, back, side); k++)
			{
				if (MathF.Abs(side) > 0.12f) side *= 0.4f;
				else back += 0.45f;
			}
			wantX = -fx * back + fz * side;
			wantZ = -fz * back - fx * side;
		}
		else if (st is LState.Wash or LState.Paddle)
		{
			// Bobbing in the water, or riding a raft on it (on the path where that's above the water).
			var b = _tides.BodyOf[L.Edge[i]];
			if (b >= 0)
			{
				var w = TideWater.Level(_tides.Bodies[b], sim.Tick);
				p.Y = st == LState.Paddle ? MathF.Max(p.Y, w + 0.05f) : MathF.Max(p.Y, w - 0.2f);
				_water[i] = w;
			}
		}
		// Stepping into (and out of) a place in the waiting crowd, a little at a time.
		_offX[i] += (wantX - _offX[i]) * 0.07f;
		_offZ[i] += (wantZ - _offZ[i]) * 0.07f;
		if (st is not (LState.Arrive or LState.Warp)) p += new Vector3(_offX[i], 0, _offZ[i]);
		return p;
	}

	/** No firm ground at the crowd's place `back` behind and `side` beside the path (sea, or a drop). */
	bool Low(Vector3 p, float fx, float fz, float back, float side)
	{
		var f = _ground(p.X - (fx * back - fz * side), p.Z - (fz * back + fx * side));
		return float.IsNaN(f) || f < p.Y - 0.2f || f > p.Y + 0.5f;
	}

	/** Each frame: rings round everyone in the water. */
	public void Update(bool still, IReadOnlyList<ActorPose> poses)
	{
		_mat.SetShaderParameter(Flow, still ? 0f : 1f);
		var n = 0;
		var b = _buffer;
		for (var i = 0; i < poses.Count && i < _water.Length && n < Max; i++)
		{
			var w = _water[i];
			if (float.IsNaN(w) || !poses[i].Shown) continue;
			var p = poses[i].Pos;
			var o = n * 16;
			b[o] = 1.5f; b[o + 1] = 0; b[o + 2] = 0; b[o + 3] = p.X;
			b[o + 4] = 0; b[o + 5] = 1; b[o + 6] = 0; b[o + 7] = w + 0.01f;
			b[o + 8] = 0; b[o + 9] = 0; b[o + 10] = 1.5f; b[o + 11] = p.Z;
			b[o + 12] = i * 0.37f % 1; b[o + 13] = 0; b[o + 14] = 0; b[o + 15] = 0;
			n++;
		}
		// (Nothing in the water, and nothing was: leave it be.)
		if (n == 0 && _shown == 0) return;
		Commit(n);
	}

	/** This frame's rings (none: one of no size, so the draw stays warm). */
	void Commit(int n)
	{
		if (n == 0) Array.Clear(_buffer, 0, 16);
		_rings.Multimesh.Buffer = _buffer;
		_rings.Multimesh.VisibleInstanceCount = Math.Max(1, n);
		_shown = n;
	}
}
