using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * What drifts in every world's air (apps/game/src/v2/world/particles.ts, decor.ts, shell.ts):
 * fireflies that wander over the island and drift toward whatever the pointer is on, the sunlit
 * motes on the breeze, a few butterflies at the meadow's edges, and buds along the Driftlings' way
 * that pop open as one strolls past. The world says how many and how bright (WorldTheme), the
 * level's weather how many are out.
 */
public partial class Air : Node3D
{
	/** The world's own motes (room is made for twice, a level may want more). */
	const int MoteCount = 420;
	Fireflies _fireflies = null!;
	Motes _motes = null!;
	Butterflies? _butterflies;
	Buds? _buds;
	WorldTheme _theme = null!;
	Decor _decor = null!;
	float _t;

	public static Air Build(Node parent, LevelWorld w, WorldShell shell, Decor decor)
	{
		var a = new Air { Name = "Air", _theme = shell.Theme, _decor = decor };
		parent.AddChild(a);
		var th = shell.Theme;
		var isl = w.Scenery.Island;
		// (Seeded: the same island looks the same every visit, and captures match.)
		var rnd = new Random(11);
		Vector3 OnIsland()
		{
			for (var tries = 0; ; tries++)
			{
				float x = (float)isl.Cx + ((float)rnd.NextDouble() - 0.5f) * 2 * (float)isl.Rx;
				float z = (float)isl.Cz + ((float)rnd.NextDouble() - 0.5f) * 2 * (float)isl.Rz;
				var dx = (x - (float)isl.Cx) / (float)isl.Rx;
				var dz = (z - (float)isl.Cz) / (float)isl.Rz;
				if (dx * dx + dz * dz < 1 || tries > 200) return new Vector3(x, w.GroundAt(x, z) + 0.6f + (float)rnd.NextDouble() * 2.5f, z);
			}
		}
		a._fireflies = new Fireflies(th.Fireflies.count * 2, OnIsland);
		a.AddChild(a._fireflies.Fx);
		a._fireflies.Shown = Math.Min(th.Fireflies.count * 2, (int)MathF.Round(th.Fireflies.count * shell.FireflyShare));
		var centre = new Vector3(w.Size.X / 2, 14, w.Size.Z / 2);
		a._motes = new Motes(MoteCount * 2, centre, new Vector3(w.Size.X, 10, w.Size.Z), th.Motes);
		a._motes.Shown = Math.Min(MoteCount * 2, (int)MathF.Round(MoteCount * shell.MoteShare));
		a.AddChild(a._motes.Fx);
		a.SetDay(shell.Day);
		// A few butterflies, round flowers away from the paths.
		if (th.Butterflies && decor.FlowerSpots.Count > 0)
		{
			var quiet = decor.FlowerSpots.FindAll(p => w.TrailDist(p.X, p.Z) > 3);
			var blooms = quiet.Count >= 5 ? quiet : decor.FlowerSpots;
			var homes = new List<Vector3>();
			for (var i = 0; i < 4; i++)
			{
				var p = blooms[i * 97 % blooms.Count];
				homes.Add(p + new Vector3(0, 1.1f, 0));
			}
			a.AddChild(a._butterflies = new Butterflies(homes));
		}
		if (decor.BudSpots.Count > 0) a.AddChild(a._buds = new Buds(decor.BudSpots, th));
		return a;
	}

	/** The light (0 dusk … 1 day): fireflies come out as it gets dark. */
	public void SetDay(float day) => _fireflies.Fx.Intensity = (0.3f + (1 - day) * 2.5f) * _theme.Fireflies.bright;

	/** Close every bud again (a restart). */
	public void Reset() => _buds?.Reset();

	/** Where the pointer is on the island this frame, if anywhere (the fireflies drift to it). */
	public Vector3? Pointer;

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Air");
		var dt = MathF.Min((float)delta, 0.1f);
		_t += dt;
		_fireflies.Attract = Pointer;
		using (new Tools.AllocProbe("Air.fireflies")) _fireflies.Update(_t, dt);
		using (new Tools.AllocProbe("Air.motes")) _motes.Update(_t);
		var feet = _decor.Grass?.Feet ?? [];
		using (new Tools.AllocProbe("Air.butterflies")) _butterflies?.Update(_t, dt, feet);
		using (new Tools.AllocProbe("Air.buds")) _buds?.Update(feet, dt);
	}
}

/** Fireflies: lazy wandering glows that drift toward whatever the pointer points at. */
public sealed class Fireflies
{
	public readonly GlowParticles Fx;
	readonly float[] _vel, _home, _phase;
	public Vector3? Attract;
	/** How many are out (the level's weather may want fewer than were made). */
	public int Shown;

	public Fireflies(int count, Func<Vector3> sample)
	{
		Fx = new GlowParticles(count) { Name = "Fireflies" };
		Shown = count;
		_vel = new float[count * 3];
		_home = new float[count * 3];
		_phase = new float[count];
		var rnd = new Random(5);
		for (var i = 0; i < count; i++)
		{
			var p = sample();
			_home[i * 3] = p.X; _home[i * 3 + 1] = p.Y; _home[i * 3 + 2] = p.Z;
			Fx.Pos[i * 4] = p.X; Fx.Pos[i * 4 + 1] = p.Y; Fx.Pos[i * 4 + 2] = p.Z; Fx.Pos[i * 4 + 3] = 0.16f;
			_phase[i] = (float)rnd.NextDouble() * 100;
		}
	}

	public void Update(float t, float dt)
	{
		float[] P = Fx.Pos, C = Fx.Col, V = _vel, H = _home;
		for (var i = 0; i < Shown; i++)
		{
			var ph = _phase[i];
			float px = P[i * 4], py = P[i * 4 + 1], pz = P[i * 4 + 2];
			// Wander: smooth pseudo-noise steering plus a spring back home.
			var ax = MathF.Sin(t * 0.7f + ph) * 0.9f + (H[i * 3] - px) * 0.08f;
			var ay = MathF.Cos(t * 0.9f + ph * 1.3f) * 0.5f + (H[i * 3 + 1] - py) * 0.15f;
			var az = MathF.Sin(t * 0.6f + ph * 0.7f) * 0.9f + (H[i * 3 + 2] - pz) * 0.08f;
			if (Attract is { } at && i % 3 == 0)
			{
				float dx = at.X - px, dy = at.Y + 0.8f - py, dz = at.Z - pz;
				var d = MathF.Sqrt(dx * dx + dy * dy + dz * dz);
				if (d < 14)
				{
					var k = (1 - d / 14) * 2.2f;
					ax += dx / (d + 0.1f) * k;
					ay += dy / (d + 0.1f) * k;
					az += dz / (d + 0.1f) * k;
				}
			}
			V[i * 3] = V[i * 3] * 0.96f + ax * dt;
			V[i * 3 + 1] = V[i * 3 + 1] * 0.96f + ay * dt;
			V[i * 3 + 2] = V[i * 3 + 2] * 0.96f + az * dt;
			P[i * 4] = px + V[i * 3] * dt;
			P[i * 4 + 1] = py + V[i * 3 + 1] * dt;
			P[i * 4 + 2] = pz + V[i * 3 + 2] * dt;
			// Blink: slow pulses, now and then off.
			var b = MathF.Pow(MathF.Max(0, MathF.Sin(t * 1.7f + ph * 3)), 3);
			C[i * 4] = 3.2f * b;
			C[i * 4 + 1] = 2.6f * b;
			C[i * 4 + 2] = 0.9f * b;
			C[i * 4 + 3] = b;
			P[i * 4 + 3] = 0.12f + b * 0.08f;
		}
		Fx.Commit(Shown);
	}
}

/** Sunlit pollen and dust motes drifting on the breeze. */
public sealed class Motes
{
	public readonly GlowParticles Fx;
	readonly float[] _base;
	readonly Vector3 _tint;
	public int Shown;

	public Motes(int count, Vector3 centre, Vector3 extent, Vector3 tint)
	{
		Fx = new GlowParticles(count) { Name = "Motes" };
		Shown = count;
		_tint = tint;
		_base = new float[count * 4];
		var rnd = new Random(3);
		for (var i = 0; i < count; i++)
		{
			_base[i * 4] = centre.X + ((float)rnd.NextDouble() - 0.5f) * extent.X;
			_base[i * 4 + 1] = centre.Y + (float)rnd.NextDouble() * extent.Y;
			_base[i * 4 + 2] = centre.Z + ((float)rnd.NextDouble() - 0.5f) * extent.Z;
			_base[i * 4 + 3] = (float)rnd.NextDouble() * 100;
		}
	}

	public void Update(float t)
	{
		float[] P = Fx.Pos, C = Fx.Col, B = _base;
		for (var i = 0; i < Shown; i++)
		{
			var s = B[i * 4 + 3];
			P[i * 4] = B[i * 4] + MathF.Sin(t * 0.13f + s) * 2 + t * 0.15f % 30;
			P[i * 4 + 1] = B[i * 4 + 1] + MathF.Sin(t * 0.21f + s * 2) * 0.8f;
			P[i * 4 + 2] = B[i * 4 + 2] + MathF.Cos(t * 0.11f + s) * 2;
			P[i * 4 + 3] = 0.05f + s % 1 * 0.05f;
			var tw = 0.5f + 0.5f * MathF.Sin(t * 2 + s * 7);
			C[i * 4] = 1.6f * tw * _tint.X;
			C[i * 4 + 1] = 1.6f * tw * _tint.Y;
			C[i * 4 + 2] = 1.6f * tw * _tint.Z;
			C[i * 4 + 3] = 0.8f;
		}
		Fx.Commit(Shown);
	}
}

/**
 * A few butterflies at the meadow's edges: each sits on its flower, wings slowly fanning, then
 * takes off for a flutter round about (and now and then over to circle a Driftling's head) before
 * settling again. Their timing comes from the island, so it's the same every visit.
 */
public partial class Butterflies : Node3D
{
	sealed class Fly
	{
		public Node3D Root = null!, Wl = null!, Wr = null!;
		public Vector3 Home;
		public float Phase, Speed, Until, Rest, Flying;
		public int Target = -1;
	}

	readonly List<Fly> _flies = [];
	long _seed = 1;

	float Rnd() => (_seed = _seed * 16807 % 2147483647) / 2147483647f;

	static readonly string[] Tints = ["#ffb3c1", "#ffd36b", "#bfa7ff", "#9fd9ff", "#ffffff", "#ff9e7a"];

	public Butterflies(List<Vector3> homes)
	{
		Name = "Butterflies";
		_seed = (long)MathF.Round(MathF.Abs(homes[0].X * 131 + homes[0].Z * 71)) % 2147483646 + 1;
		var scene = GD.Load<PackedScene>("res://assets/models/butterfly.glb");
		for (var i = 0; i < homes.Count; i++)
		{
			var root = scene.Instantiate<Node3D>();
			root.Scale = Vector3.One * 2.6f;
			root.Position = homes[i];
			var tint = new Color(Tints[i % Tints.Length]);
			Node3D? wl = null, wr = null;
			void Walk(Node n)
			{
				if (n is MeshInstance3D m && n.Name.ToString().StartsWith("wing"))
				{
					for (var s = 0; s < m.Mesh.GetSurfaceCount(); s++)
					{
						if (m.Mesh.SurfaceGetMaterial(s) is not StandardMaterial3D sm) continue;
						var c = (StandardMaterial3D)sm.Duplicate();
						c.AlbedoColor = tint;
						c.EmissionEnabled = true;
						c.Emission = tint;
						c.EmissionEnergyMultiplier = 0.25f;
						m.SetSurfaceOverrideMaterial(s, c);
					}
				}
				if (n.Name == "wing_l") wl = (Node3D)n;
				if (n.Name == "wing_r") wr = (Node3D)n;
				foreach (var c in n.GetChildren()) Walk(c);
			}
			Walk(root);
			AddChild(root);
			_flies.Add(new Fly { Root = root, Wl = wl ?? root, Wr = wr ?? root, Home = homes[i], Phase = Rnd() * 10, Speed = 0.5f + Rnd() * 0.4f, Rest = 2 + Rnd() * 14 });
		}
	}

	public void Update(float t, float dt, IReadOnlyList<Vector3> driftlings)
	{
		foreach (var f in _flies)
		{
			if (f.Rest > 0)
			{
				// Sitting on its flower, wings slowly opening and closing.
				f.Rest -= dt;
				if (f.Rest <= 0) f.Flying = 6 + Rnd() * 7;
				f.Root.Position = f.Root.Position.Lerp(f.Home - new Vector3(0, 0.95f, 0), 1 - MathF.Exp(-dt * 3));
				var fan = 0.35f + 0.45f * MathF.Sin(t * 1.4f + f.Phase);
				f.Wl.Rotation = new Vector3(0, 0, fan);
				f.Wr.Rotation = new Vector3(0, 0, -fan);
				continue;
			}
			f.Flying -= dt;
			if (f.Target < 0 && Rnd() < dt * 0.012f && driftlings.Count > 0)
			{
				f.Target = (int)MathF.Floor(Rnd() * driftlings.Count);
				f.Until = t + 6 + Rnd() * 6;
				f.Flying = MathF.Max(f.Flying, 13);
			}
			if (f.Target >= 0 && (t > f.Until || f.Target >= driftlings.Count)) f.Target = -1;
			// Back down on its flower for a while.
			if (f.Flying <= 0 && f.Target < 0) f.Rest = 12 + Rnd() * 16;
			f.Phase += dt * f.Speed;
			var c = f.Target >= 0 ? driftlings[f.Target] + new Vector3(0, 1.35f, 0) : f.Home;
			var r = f.Target >= 0 ? 0.45f : 2.2f;
			var want = new Vector3(c.X + MathF.Cos(f.Phase * 2.1f) * r, c.Y + MathF.Sin(f.Phase * 3.3f) * 0.35f, c.Z + MathF.Sin(f.Phase * 1.7f) * r);
			var prev = f.Root.Position;
			f.Root.Position = prev.Lerp(want, 1 - MathF.Exp(-dt * (f.Target >= 0 ? 2.5f : 1.2f)));
			var vel = f.Root.Position - prev;
			vel.Y = 0;
			if (vel.LengthSquared() > 1e-8f) f.Root.Rotation = new Vector3(0, MathF.Atan2(vel.X, vel.Z), 0);
			var flap = MathF.Sin(t * 16 + f.Phase * 5) * 1.1f;
			f.Wl.Rotation = new Vector3(0, 0, flap);
			f.Wr.Rotation = new Vector3(0, 0, -flap);
		}
	}
}

/**
 * Flower buds along the Driftlings' way that pop open as one strolls past: the meadow notices
 * them. One MultiMesh per flower kind and mesh; only buds that are opening are written again.
 */
public partial class Buds : Node3D
{
	sealed class Bud
	{
		public Vector3 P;
		public float S, Rot;
		public int Kind, Idx;
		/** 0 closed … 1 fully open; below 0 not yet touched. */
		public float T = -1;
	}

	readonly List<Bud> _buds = [];
	readonly List<(MultiMesh mm, Transform3D local)>[] _kinds = [[], [], []];
	static readonly Color Closed = new(0.55f, 0.75f, 0.45f);

	static float EaseOutBack(float x) => 1 + 2.2f * MathF.Pow(x - 1, 3) + 1.2f * (x - 1) * (x - 1);

	public Buds(List<(Vector3 p, float s, int kind)> spots, WorldTheme theme)
	{
		Name = "Buds";
		var src = Kits.Load("flowers");
		string[] names = ["flower_a", "flower_b", "flower_c"];
		var counts = new int[3];
		foreach (var sp in spots) _buds.Add(new Bud { P = sp.p, S = sp.s, Kind = sp.kind, Idx = counts[sp.kind]++, Rot = (sp.p.X * 13.1f + sp.p.Z * 7.3f) % 6.28f });
		for (var k = 0; k < 3; k++)
		{
			if (counts[k] == 0 || !src.TryGetValue(names[k], out var proto)) continue;
			foreach (var (mesh, local, _) in Kits.MeshesOf(proto))
			{
				var m = (Mesh)mesh.Duplicate();
				for (var s = 0; s < m.GetSurfaceCount(); s++)
				{
					if (m.SurfaceGetMaterial(s) is not StandardMaterial3D sm) continue;
					var c = (StandardMaterial3D)sm.Duplicate();
					if (theme.FlowerTint.TryGetValue(c.ResourceName, out var hex)) c.AlbedoColor = new Color(hex);
					if (c.ResourceName != "stem")
					{
						c.EmissionEnabled = true;
						c.Emission = c.AlbedoColor;
						c.EmissionEnergyMultiplier = 0.18f;
					}
					// The bud's colour (green closed, white open) multiplies in.
					c.VertexColorUseAsAlbedo = true;
					m.SurfaceSetMaterial(s, c);
				}
				var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseColors = true, Mesh = m, InstanceCount = counts[k] };
				AddChild(new MultiMeshInstance3D { Multimesh = mm, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
				_kinds[k].Add((mm, local));
			}
		}
		Reset();
	}

	void Write(Bud b, float open)
	{
		var k = EaseOutBack(Math.Clamp(open, 0, 1));
		// A closed bud is a small green nub; opening, it swells past full size and settles.
		var basis = new Basis(Vector3.Up, b.Rot + (1 - open) * 1.2f).Scaled(new Vector3(b.S * (0.35f + 0.65f * k), b.S * (0.55f + 0.45f * k), b.S * (0.35f + 0.65f * k)));
		var t = new Transform3D(basis, b.P);
		var c = Closed.Lerp(Colors.White, MathF.Min(1, open * 1.4f));
		foreach (var (mm, local) in _kinds[b.Kind])
		{
			mm.SetInstanceTransform(b.Idx, t * local);
			mm.SetInstanceColor(b.Idx, c);
		}
	}

	/** Open the buds walkers come near. */
	public void Update(IReadOnlyList<Vector3> walkers, float dt)
	{
		foreach (var b in _buds)
		{
			if (b.T < 0)
			{
				for (var wi = 0; wi < walkers.Count; wi++)
				{
					var w = walkers[wi];
					if ((w.X - b.P.X) * (w.X - b.P.X) + (w.Z - b.P.Z) * (w.Z - b.P.Z) < 1.6f && MathF.Abs(w.Y - b.P.Y) < 1.5f)
					{
						b.T = 0;
						break;
					}
				}
				continue;
			}
			if (b.T >= 1) continue;
			b.T = MathF.Min(1, b.T + dt / 0.8f);
			Write(b, b.T);
		}
	}

	public void Reset()
	{
		foreach (var b in _buds)
		{
			b.T = -1;
			Write(b, 0);
		}
	}
}
