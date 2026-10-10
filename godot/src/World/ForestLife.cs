using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World;

/**
 * The Mushroom forest's small life (apps/game/src/v2/world/forestLife.ts): frogs puffing out their
 * glowing throats (one on the village pond's big pad), snails creeping round the undergrowth, moths
 * with glowing wings looping round the giant caps, and spores drifting down from the caps' gills.
 */
public partial class ForestLife : Node3D
{
	/** Where the frogs and snails will be, chosen before the grass grows (each gets a little clearing). */
	public sealed class Plan
	{
		public readonly List<(Vector3 at, float yaw, float s)> Frogs = [];
		public readonly List<(Vector3 home, float r)> Snails = [];
		public readonly List<(float x, float z, float r, float k)> Clearings = [];
	}

	const int Moths = 2;
	const int Spores = 70;

	static Func<float> Seeded(LevelWorld w)
	{
		var isl = w.Scenery.Island;
		long seed = (long)MathF.Round((float)isl.Cx * 53 + (float)isl.Cz * 29) + 5;
		return () => (seed = seed * 16807 % 2147483647) / 2147483647f;
	}

	static float Hyp(float a, float b) => MathF.Sqrt(a * a + b * b);

	/** Choose the frogs' and snails' spots: off the paths, on level land, clear of the giants and of `avoid` (the village). */
	public static Plan PlanLife(LevelWorld w, List<(Vector3 at, float yaw)> frogSpots, IReadOnlyList<(float x, float z, float r)> avoid)
	{
		var isl = w.Scenery.Island;
		float cx = (float)isl.Cx, cz = (float)isl.Cz, rx = (float)isl.Rx, rz = (float)isl.Rz;
		var rnd = Seeded(w);
		var plan = new Plan();
		foreach (var f in frogSpots) plan.Frogs.Add((f.at, f.yaw, 1.5f));
		Vector3? Spot(float minPath, float flatR)
		{
			for (var tries = 0; tries < 400; tries++)
			{
				float x = cx + (rnd() * 2 - 1) * rx, z = cz + (rnd() * 2 - 1) * rz;
				if (!w.OnLand(x, z)) continue;
				if (w.TrailDist(x, z) < minPath) continue;
				if (w.Scenery.Trees.Any(t => Hyp((float)t.X - x, (float)t.Z - z) < 2.2f)) continue;
				if (avoid.Any(a => Hyp(a.x - x, a.z - z) < a.r + flatR + 0.3f) || plan.Clearings.Any(a => Hyp(a.x - x, a.z - z) < a.r + flatR + 0.3f)) continue;
				var h = w.GroundAt(x, z);
				if (new[] { (flatR, 0f), (-flatR, 0f), (0f, flatR), (0f, -flatR) }.Any(d => !w.OnLand(x + d.Item1, z + d.Item2) || MathF.Abs(w.GroundAt(x + d.Item1, z + d.Item2) - h) > 0.25f)) continue;
				return new Vector3(x, h, z);
			}
			return null;
		}
		for (var k = plan.Frogs.Count; k < 2; k++)
		{
			if (Spot(1.6f, 0.5f) is not { } p) continue;
			var yaw = rnd() * MathF.PI * 2;
			plan.Frogs.Add((p - new Vector3(0, 0.02f, 0), yaw, 1.7f + rnd() * 0.3f));
			plan.Clearings.Add((p.X, p.Z, 0.55f, 0.25f));
		}
		for (var k = 0; k < 2; k++)
		{
			var r = 0.5f + rnd() * 0.3f;
			if (Spot(2.2f, r + 0.4f) is not { } p) continue;
			plan.Snails.Add((p, r));
			plan.Clearings.Add((p.X, p.Z, r + 0.45f, 0.3f));
		}
		return plan;
	}

	sealed class Frog
	{
		public Node3D Body = null!, Sac = null!;
		public float Base, Period, Phase;
	}

	sealed class Snail
	{
		public Node3D O = null!;
		public Vector3 Home;
		public float R, Speed, Phase, Dir, Base;
	}

	readonly List<Frog> _frogs = [];
	readonly List<Snail> _snails = [];
	readonly List<(Vector3 c, float r, float y, float speed, float phase)> _moths = [];
	MultiMesh? _mothBody, _mothLeft, _mothRight;
	GlowParticles? _spores;
	float[] _life = [], _span = [], _drift = [], _tint = [];
	List<Vector3> _centres = [];
	Func<float> _rnd = null!;
	LevelWorld _w = null!;
	float _t;

	public static ForestLife? Build(Node parent, LevelWorld w, Plan plan)
	{
		var parts = Kits.Load("mushroom");
		if (!parts.ContainsKey("frog")) return null;
		var f = new ForestLife { Name = "ForestLife", _w = w, _rnd = Seeded(w) };
		parent.AddChild(f);
		f.Grow(plan, parts);
		return f;
	}

	void Grow(Plan plan, Dictionary<string, Node3D> parts)
	{
		var rnd = _rnd;
		// ─── Frogs: on the pond's pad, and a couple in the grass ───
		foreach (var (at, yaw, s) in plan.Frogs)
		{
			if (Kits.Part("mushroom", "frog") is not { } body || Kits.Part("mushroom", "frog_sac") is not { } sacSrc) continue;
			// The throat puffs about its own middle: hang it in a holder there.
			var c = Centre(sacSrc);
			var sac = new Node3D { Position = c };
			sacSrc.Position = -c;
			sac.AddChild(sacSrc);
			body.AddChild(sac);
			body.Position = at;
			body.Rotation = new Vector3(0, yaw, 0);
			body.Scale = Vector3.One * s;
			Props.NoShadows(body);
			AddChild(body);
			_frogs.Add(new Frog { Body = body, Sac = sac, Base = s, Period = 3.2f + rnd() * 3, Phase = rnd() * 10 });
		}
		// ─── Snails: slow circles through the undergrowth ───
		foreach (var (home, r) in plan.Snails)
		{
			if (Kits.Part("mushroom", "snail") is not { } o) continue;
			var s = 2.1f + rnd() * 0.4f;
			o.Scale = Vector3.One * s;
			Props.NoShadows(o);
			AddChild(o);
			var speed = 0.07f + rnd() * 0.04f;
			var phase = rnd() * MathF.PI * 2;
			_snails.Add(new Snail { O = o, Home = home, R = r, Speed = speed, Phase = phase, Dir = rnd() < 0.5f ? -1 : 1, Base = s });
		}
		// ─── Moths: three MultiMeshes (body, left and right wing) ───
		_centres = _w.Scenery.Trees.Select(t => new Vector3((float)t.X, _w.GroundAt((float)t.X, (float)t.Z) + MathF.Min((float)t.Height, 7) * 0.62f, (float)t.Z)).ToList();
		var nMoths = _centres.Count > 0 ? Moths : 0;
		for (var k = 0; k < nMoths; k++)
		{
			var c = _centres[(int)MathF.Floor(rnd() * _centres.Count)];
			var r = 1.6f + rnd() * 1.4f;
			var y = -0.8f - rnd() * 1.6f;
			var speed = (0.45f + rnd() * 0.35f) * (rnd() < 0.5f ? -1 : 1);
			_moths.Add((c, r, y, speed, rnd() * 10));
		}
		var bm = parts.TryGetValue("moth_body", out var bodySrc) ? Kits.MeshesOf(bodySrc).FirstOrDefault().mesh : null;
		var wm = parts.TryGetValue("moth_wing", out var wingSrc) ? Kits.MeshesOf(wingSrc).FirstOrDefault().mesh : null;
		if (_moths.Count > 0 && bm != null && wm != null)
		{
			MultiMesh Make(Mesh m)
			{
				var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = m, InstanceCount = _moths.Count };
				AddChild(new MultiMeshInstance3D { Multimesh = mm, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)) });
				return mm;
			}
			_mothBody = Make(bm);
			_mothLeft = Make(wm);
			// The right wing: the left mirrored.
			_mothRight = Make(Mirrored(wm));
		}
		// ─── Spores: drifting down from the caps' gills, fading in and out ───
		var nSpores = _centres.Count > 0 ? Spores : 0;
		if (nSpores > 0)
		{
			_spores = new GlowParticles(nSpores) { Name = "Spores" };
			_life = new float[nSpores];
			_span = new float[nSpores];
			_drift = new float[nSpores * 3];
			_tint = new float[nSpores * 3];
			for (var i = 0; i < nSpores; i++) Respawn(i, true);
			AddChild(_spores);
		}
		PlaceMoths(0, true);
		PlaceSnails(0);
	}

	/** A mesh mirrored in x (its triangles turned round so they still face out). */
	static ArrayMesh Mirrored(Mesh src)
	{
		var m = new ArrayMesh();
		for (var s = 0; s < src.GetSurfaceCount(); s++)
		{
			var a = src.SurfaceGetArrays(s);
			var v = a[(int)Mesh.ArrayType.Vertex].AsVector3Array();
			for (var i = 0; i < v.Length; i++) v[i].X = -v[i].X;
			a[(int)Mesh.ArrayType.Vertex] = v;
			if (a[(int)Mesh.ArrayType.Normal].VariantType == Variant.Type.PackedVector3Array)
			{
				var n = a[(int)Mesh.ArrayType.Normal].AsVector3Array();
				for (var i = 0; i < n.Length; i++) n[i].X = -n[i].X;
				a[(int)Mesh.ArrayType.Normal] = n;
			}
			// (Tangents would need the same; the kit's moths have none worth keeping.)
			a[(int)Mesh.ArrayType.Tangent] = default;
			if (a[(int)Mesh.ArrayType.Index].VariantType == Variant.Type.PackedInt32Array)
			{
				var idx = a[(int)Mesh.ArrayType.Index].AsInt32Array();
				for (var i = 0; i + 2 < idx.Length; i += 3) (idx[i + 1], idx[i + 2]) = (idx[i + 2], idx[i + 1]);
				a[(int)Mesh.ArrayType.Index] = idx;
			}
			m.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, a);
			m.SurfaceSetMaterial(s, src.SurfaceGetMaterial(s));
		}
		return m;
	}

	static Vector3 Centre(Node3D o)
	{
		Aabb? box = null;
		foreach (var (mesh, local, _) in Kits.MeshesOf(o))
		{
			var b = local * mesh.GetAabb();
			box = box is { } a ? a.Merge(b) : b;
		}
		return box?.GetCenter() ?? Vector3.Zero;
	}

	static readonly float[][] Tints = [[0.75f, 0.6f, 1], [0.5f, 0.95f, 0.9f], [1, 0.8f, 0.45f]];

	void Respawn(int i, bool fresh)
	{
		var rnd = _rnd;
		var c = _centres[(int)MathF.Floor(rnd() * _centres.Count)];
		var a = rnd() * MathF.PI * 2;
		var d = 0.4f + MathF.Sqrt(rnd()) * 2.4f;
		var P = _spores!.Pos;
		P[i * 4] = c.X + MathF.Cos(a) * d;
		P[i * 4 + 1] = c.Y - rnd() * 0.6f;
		P[i * 4 + 2] = c.Z + MathF.Sin(a) * d;
		P[i * 4 + 3] = 0.05f + rnd() * 0.05f;
		_drift[i * 3] = (rnd() - 0.5f) * 0.25f;
		_drift[i * 3 + 1] = -0.08f - rnd() * 0.12f;
		_drift[i * 3 + 2] = (rnd() - 0.5f) * 0.25f;
		var tint = Tints[(int)MathF.Floor(rnd() * Tints.Length)];
		_tint[i * 3] = tint[0];
		_tint[i * 3 + 1] = tint[1];
		_tint[i * 3 + 2] = tint[2];
		_span[i] = 6 + rnd() * 5;
		_life[i] = fresh ? rnd() * _span[i] : 0;
	}

	void PlaceMoths(float t, bool still)
	{
		if (_mothBody == null) return;
		for (var i = 0; i < _moths.Count; i++)
		{
			var m = _moths[i];
			var th = (still ? 0 : t) * m.speed + m.phase;
			var pos = new Vector3(m.c.X + MathF.Cos(th) * m.r, m.c.Y + m.y + MathF.Sin(th * 2.3f) * 0.35f + MathF.Sin(t * 3.1f + m.phase) * 0.05f, m.c.Z + MathF.Sin(th) * m.r * 0.8f);
			// Heading along the loop (the moth's head is +Z), banking into the turn.
			float dx = -MathF.Sin(th) * m.speed, dz = MathF.Cos(th) * 0.8f * m.speed;
			var basis = new Basis(Vector3.Up, MathF.Atan2(dx, dz)) * new Basis(Vector3.Right, -0.25f);
			var t4 = new Transform3D(basis.Scaled(Vector3.One * 1.7f), pos);
			_mothBody.SetInstanceTransform(i, t4);
			var flap = still ? 0.5f : 0.25f + MathF.Sin(t * 15 + m.phase * 7) * 0.75f;
			_mothLeft!.SetInstanceTransform(i, t4 * new Transform3D(new Basis(Vector3.Back, flap), Vector3.Zero));
			_mothRight!.SetInstanceTransform(i, t4 * new Transform3D(new Basis(Vector3.Back, -flap), Vector3.Zero));
		}
	}

	void PlaceSnails(float t)
	{
		foreach (var s in _snails)
		{
			var th = t * s.Speed * s.Dir / s.R + s.Phase;
			float x = s.Home.X + MathF.Cos(th) * s.R, z = s.Home.Z + MathF.Sin(th) * s.R;
			s.O.Position = new Vector3(x, _w.GroundAt(x, z) - 0.02f, z);
			// Facing along the circle (the snail's head is +Z).
			s.O.Rotation = new Vector3(0, MathF.Atan2(-MathF.Sin(th) * s.Dir, MathF.Cos(th) * s.Dir), 0);
			s.O.Scale = new Vector3(s.Base, s.Base, s.Base * (1 + 0.06f * MathF.Sin(t * 2.2f + s.Phase)));
		}
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("ForestLife");
		// (Everything here holds still with reduced motion.)
		var dt = Ui.Settings.Current.Access.ReduceMotion ? 0 : MathF.Min((float)delta, 0.1f);
		_t += dt;
		var t = _t;
		foreach (var f in _frogs)
		{
			var u = (t + f.Phase) % f.Period;
			// Two quick puffs, then a rest; the body breathes.
			var puff = u < 1.3f ? MathF.Max(0, MathF.Sin(u / 0.65f * MathF.PI)) : 0;
			var k = 0.45f + puff * 0.9f;
			f.Sac.Scale = new Vector3(k, k * 0.92f, k);
			f.Body.Scale = new Vector3(f.Base, f.Base * (1 + 0.02f * MathF.Sin(t * 2.4f + f.Phase)), f.Base);
		}
		PlaceSnails(t);
		PlaceMoths(t, false);
		if (_spores is not { } sp) return;
		float[] P = sp.Pos, C = sp.Col;
		for (var i = 0; i < sp.Count; i++)
		{
			_life[i] += dt;
			if (_life[i] > _span[i]) Respawn(i, false);
			var l = _life[i] / _span[i];
			P[i * 4] += (_drift[i * 3] + MathF.Sin(t * 0.7f + i) * 0.05f) * dt;
			P[i * 4 + 1] += _drift[i * 3 + 1] * dt;
			P[i * 4 + 2] += (_drift[i * 3 + 2] + MathF.Cos(t * 0.6f + i * 1.3f) * 0.05f) * dt;
			var a = MathF.Sin(l * MathF.PI) * (0.6f + 0.4f * MathF.Sin(t * 2.3f + i * 3.1f));
			C[i * 4] = _tint[i * 3] * a;
			C[i * 4 + 1] = _tint[i * 3 + 1] * a;
			C[i * 4 + 2] = _tint[i * 3 + 2] * a;
			C[i * 4 + 3] = a;
		}
		sp.Commit();
	}
}
