using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * Teleport runes (apps/game/src/v2/path/runes.ts): a standing rune stone beside each end of a rune
 * path, its spiral glyph glowing cyan, and a circle of runes on the ground where the Driftlings step
 * on. A rune pair powered by a light point sleeps (glyphs dark, circles faint) until its lamp is
 * lit. A warping Driftling sinks into a swirl of motes at the near circle, a spark arcs across to
 * the far stone, and it rises out of a swirl there (Actors/Gear.cs shrinks and grows it to match).
 */
public partial class Runes : Node3D
{
	static readonly Vector3 Cyan = new(0.9f, 2.6f, 3.2f), Violet = new(2.2f, 1.3f, 3.4f), Spark = new(3.2f, 3.4f, 3.6f);
	/** Share of a warp spent sinking into the near stone, and rising out of the far one. */
	public const float WarpSink = 0.32f, WarpRise = 0.68f;

	sealed class Pair
	{
		public int Edge;
		public Vector3 A, B;
		public Vector3[] Stones = [];
		public int? Power;
		public List<StandardMaterial3D> Mats = [];
		public ShaderMaterial Circle = null!;
		public float Glow, On;
		public OmniLight3D[] Lights = [];
	}

	readonly List<Pair> _pairs = [];
	Glimmer _glimmer = null!;
	/** Each Driftling's warp progress last frame (-1: not warping). */
	float[] _was = [];
	readonly Random _rnd = new(13);
	static readonly StringName Awake = "awake";

	public static Runes Build(Node parent, PathLevel level, Glimmer glimmer, Func<float, float, float> ground)
	{
		var r = new Runes { Name = "Runes", _glimmer = glimmer };
		parent.AddChild(r);
		r._was = new float[level.Driftlings];
		Array.Fill(r._was, -1f);
		var shader = GD.Load<Shader>("res://shaders/fx/rune_circle.gdshader");
		var ring = Shapes.Ring(0.3f, 0.82f, 40);
		for (var e = 0; e < level.Edges.Length; e++)
		{
			var E = level.Edges[e];
			if (E.Kind != EdgeKind.Rune) continue;
			var on = E.Power == null ? 1 : 0;
			var pr = new Pair
			{
				Edge = e,
				A = Spots.V(E.Pts[0]),
				B = Spots.V(E.Pts[^1]),
				Stones = [Spots.BesidePath(level, E.A, ground, 1.15f), Spots.BesidePath(level, E.B, ground, 1.15f)],
				Power = E.Power,
				Glow = on,
				On = on,
				Circle = glimmer.Clock(new ShaderMaterial { Shader = shader }),
			};
			pr.Circle.SetShaderParameter(Awake, (float)on);
			pr.Lights = new OmniLight3D[2];
			for (var k = 0; k < 2; k++)
			{
				var at = k == 0 ? pr.A : pr.B;
				r.AddChild(new MeshInstance3D { Mesh = ring, MaterialOverride = pr.Circle, Position = at + new Vector3(0, 0.05f, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
				r.AddChild(pr.Lights[k] = Spots.Lamp("#7fe3ff", 1.6f, 4, 1.8f, at + new Vector3(0, 0.9f, 0)));
			}
			// Both stones of a pair share their glyph's glow (they wake together).
			List<StandardMaterial3D>? mats = null;
			for (var k = 0; k < 2; k++)
			{
				var at = pr.Stones[k];
				var face = k == 0 ? pr.A : pr.B;
				var yaw = MathF.Atan2(face.X - at.X, face.Z - at.Z);
				foreach (var name in new[] { "rune_stone", "rune_glyph" })
				{
					if (Kits.Part("crystal", name) is not { } o) continue;
					o.Position = at;
					o.Rotation = new Vector3(0, yaw, 0);
					r.AddChild(o);
					if (name != "rune_glyph") continue;
					if (mats == null) mats = Spots.OwnGlow(o);
					else Spots.Share(o, mats);
				}
			}
			pr.Mats = mats ?? [];
			r._pairs.Add(pr);
		}
		return r;
	}

	Pair? PairOf(int e)
	{
		foreach (var p in _pairs) if (p.Edge == e) return p;
		return null;
	}

	/** A Driftling steps onto the runes of edge `e` at `from`: motes swirl in. */
	public void Warped(int e, Vector3 from)
	{
		if (PairOf(e) != null) _glimmer.Swirl(from, 22, Cyan, -1);
	}

	/** Each frame: pairs waking with their lamp (`light` says where its beams meet it), warps sparkling. */
	public void Update(float dt, PathSim sim, bool still, LightProps light)
	{
		foreach (var pr in _pairs)
		{
			var on = pr.Power == null || sim.Powered(pr.Power) ? 1 : 0;
			// A pair waking up: its lamp's light streams to both stones.
			if (on == 1 && pr.On == 0 && pr.Power != null && light.EndOf(pr.Power) is { } from)
				foreach (var s in pr.Stones) _glimmer.Stream(from, s + new Vector3(0, 1.1f, 0), 14, Cyan, 1.1f);
			pr.On = on;
			pr.Glow = still ? on : pr.Glow + (on - pr.Glow) * MathF.Min(1, dt * 2.5f);
			pr.Circle.SetShaderParameter(Awake, pr.Glow);
			foreach (var m in pr.Mats) m.EmissionEnergyMultiplier = 0.04f + pr.Glow * 2.7f;
			foreach (var l in pr.Lights) Spots.Shine(l, 0.1f + pr.Glow * 1.7f);
		}
		if (_pairs.Count == 0) return;
		var L = sim.Lem;
		for (var i = 0; i < sim.Stats.Spawned && i < _was.Length; i++)
		{
			if (L.State[i] != (byte)LState.Warp)
			{
				_was[i] = -1;
				continue;
			}
			if (PairOf(L.Edge[i]) is not { } pr) continue;
			var p = 1 - L.Timer[i] / (float)PathSim.WARP_TICKS;
			var before = _was[i];
			_was[i] = p;
			// The end a warp going this way starts at (a) and finishes at (b).
			var fwd = L.Dir[i] > 0;
			Vector3 a = fwd ? pr.A : pr.B, b = fwd ? pr.B : pr.A;
			if (p < WarpSink && _rnd.NextSingle() < dt * 40) _glimmer.Swirl(a, 1, Cyan, -1);
			// In between: a spark arcs over from one stone to the other, leaving a trail.
			if (p > WarpSink - 0.08f && p < WarpRise + 0.04f)
			{
				var k = Math.Clamp((p - (WarpSink - 0.08f)) / (WarpRise + 0.04f - WarpSink + 0.08f), 0, 1);
				var e = k * k * (3 - 2 * k);
				var at = a.Lerp(b, e);
				at.Y += 0.9f + MathF.Sin(e * MathF.PI) * (1.2f + a.DistanceTo(b) * 0.12f);
				_glimmer.Dot(at, Spark, 0.8f, 0.12f);
				_glimmer.Dot(at, k < 0.5f ? Cyan : Violet, 0.38f, 0.7f);
			}
			if (before >= 0 && before < WarpRise && p >= WarpRise)
			{
				_glimmer.Swirl(b, 26, Cyan, 1);
				_glimmer.Burst(b + new Vector3(0, 0.4f, 0), 10, Violet, 0.5f);
			}
			if (p > WarpRise && _rnd.NextSingle() < dt * 30) _glimmer.Swirl(b, 1, Cyan, 1);
		}
	}
}
