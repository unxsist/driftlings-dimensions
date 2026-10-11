using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * What the links look like before (and after) anyone uses them, so a level reads at a glance
 * (apps/game/src/v2/path/linkProps.ts):
 *   lifts: a column of light (faint for a wisp's, strong for a float-stone's, with its rune
 *     stone floating over a pedestal), motes drifting up it;
 *   climbs: two ropes with rungs and vines down the cliff face;
 *   digs: a cracked ring in the ground;
 *   bridges: posts on each bank with a sagging rope between (the bridge-to-be);
 *   crumbling paths: a rickety plank bridge with a felt knot on its post for each crossing left;
 *     the planks loosen as it's used and tumble into the gap when it goes;
 *   gates: a garden gate that swings open while its switch stone (glowing) is held;
 *   mine carts: rails along the ride; each rider gets a cart under it;
 *   treasures: a golden acorn turning over the path until someone takes it;
 * and, in their own modules, light and crystal doors (LightProps, LightBeams), teleport runes
 * (Runes), with the sparkles they share and the clock their shimmer runs on (Glimmer).
 */
public partial class LinkProps : Node3D
{
	const float Q = 1024;
	static Vector3 V(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	sealed class Column
	{
		public Vector3 A, B;
		public bool Strong;
		public int? Power;
		public ShaderMaterial Mat = null!;
		public float Lit;
	}

	sealed class Crumble
	{
		public int Edge;
		public readonly List<(MeshInstance3D m, float y, float yaw, float tilt)> Planks = [];
		public readonly List<MeshInstance3D> Knots = [];
		public readonly List<MeshInstance3D> Ropes = [];
		public float Fall;
	}

	sealed class Gate
	{
		public int Edge;
		public Node3D Leaf = null!;
		public float Base, Swing;
		public StandardMaterial3D? Rune;
	}

	readonly List<Column> _columns = [];
	readonly List<Crumble> _crumbles = [];
	readonly List<Gate> _gates = [];
	readonly List<(Node3D m, int k, Vector3 at)> _treasures = [];
	readonly List<(Node3D o, float y, int k)> _floaters = [];
	readonly Dictionary<string, StandardMaterial3D> _flat = [];
	GlowParticles? _motes;
	float[] _life = [];
	PathLevel _level = null!;
	readonly Random _rnd = new(3);

	StandardMaterial3D Flat(string hex, float rough = 0.85f, float metal = 0)
	{
		var key = $"{hex}/{rough}/{metal}";
		return _flat.TryGetValue(key, out var m) ? m : _flat[key] = new StandardMaterial3D { AlbedoColor = new Color(hex), Roughness = rough, Metallic = metal };
	}

	MeshInstance3D Add(Mesh mesh, Material mat, Vector3 at, bool shadow = true)
	{
		var mi = new MeshInstance3D { Mesh = mesh, MaterialOverride = mat, Position = at, CastShadow = shadow ? GeometryInstance3D.ShadowCastingSetting.On : GeometryInstance3D.ShadowCastingSetting.Off };
		AddChild(mi);
		return mi;
	}

	/** A basis whose long (y) axis lies along `along`, on its side: for rungs. */
	static Basis Lying(Vector3 along)
	{
		var y = along.Normalized();
		var x = y.Cross(Vector3.Up).Normalized();
		return new Basis(x, y, x.Cross(y));
	}

	/** Sparkles, and the clock the mechanics' shimmer runs on. */
	public Glimmer Glimmer { get; private set; } = null!;
	/** Light, prisms and crystal doors (Crystal Caverns). */
	public LightProps Light { get; private set; } = null!;
	/** Teleport runes. */
	public Runes Runes { get; private set; } = null!;
	/** Mine carts: one under each rider, made ahead (one made mid-play is a hitch). */
	readonly List<Node3D> _carts = [];

	/**
	 * `ground`: the island's height under (x, z), NaN off it; `low`: the low graphics tier; `air`:
	 * the drawn lines of the links that leave the ground (ropes and columns follow them).
	 */
	public static LinkProps Build(Node parent, PathLevel level, Func<float, float, float> ground, bool low, AirPaths? air = null)
	{
		var lp = new LinkProps { Name = "LinkProps", _level = level };
		parent.AddChild(lp);
		lp.AddChild(lp.Glimmer = new Glimmer());
		lp.Light = LightProps.Build(lp, level, lp.Glimmer, ground, low);
		lp.Runes = Runes.Build(lp, level, lp.Glimmer, ground);
		var carts = false;
		var wood = lp.Flat("#6e4b31", 0.9f);
		var rope = lp.Flat("#c9b38a", 1);
		var vine = lp.Flat("#4f7d3a", 0.9f);
		for (var e = 0; e < level.Edges.Length; e++)
		{
			var E = level.Edges[e];
			Vector3 a = V(E.Pts[0]), b = V(E.Pts[^1]);
			var dir = new Vector3(b.X - a.X, 0, b.Z - a.Z).Normalized();
			var side = new Vector3(-dir.Z, 0, dir.X);
			switch (E.Kind)
			{
				case EdgeKind.Lift:
					lp.Lift(E, a, b, dir, air?.Line(e));
					break;
				case EdgeKind.Climb:
				{
					// Two ropes down the face with rungs, vines curling round them: from just before
					// its foot to a little over the lip, along the line the climbers are drawn on
					// (AirPaths), which hugs the real face.
					var line = new List<Vector3>();
					if (air?.Line(e) is { } drawn) line.AddRange(drawn);
					else foreach (var p in E.Pts) line.Add(V(p));
					var k0 = line.FindIndex(p => p.Y > a.Y + 0.08f);
					var k1 = line.FindIndex(p => p.Y > b.Y - 0.05f);
					if (k0 < 0) k0 = 0;
					if (k1 < 0) k1 = line.Count - 1;
					var pts = line.GetRange(Math.Max(0, k0 - 2), Math.Min(line.Count, k1 + 5) - Math.Max(0, k0 - 2));
					if (pts.Count < 2) pts = line;
					foreach (var off in new[] { -0.28f, 0.28f })
					{
						var r = pts.ConvertAll(p => p + side * off + dir * 0.15f);
						lp.Add(Shapes.Tube(r, 40, 0.035f, 5), rope, Vector3.Zero);
						var v = new List<Vector3>();
						for (var k = 0; k < pts.Count; k++) v.Add(pts[k] + side * off + dir * (0.1f + MathF.Sin(k) * 0.05f));
						lp.Add(Shapes.Tube(v, 40, 0.05f, 5), vine, Vector3.Zero);
					}
					var rung = Shapes.Cylinder(0.03f, 0.03f, 0.6f, 5);
					var rise = line.GetRange(k0, Math.Max(k0 + 1, k1) - k0);
					for (var t = 0.1f; t < 0.95f; t += 0.1f)
					{
						var p = air?.Has(e) == true ? rise[(int)MathF.Round(t * (rise.Count - 1))] : V(PathSim.EdgePoint(E, (int)(E.Length * (0.15f + t * 0.7f))));
						var mi = lp.Add(rung, wood, p + dir * 0.15f);
						mi.Basis = Lying(side);
					}
					break;
				}
				case EdgeKind.Dig:
				{
					lp.Add(Shapes.Ring(0.55f, 1.05f, 18), new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/crack.gdshader") }, a + new Vector3(0, 0.04f, 0), false);
					break;
				}
				case EdgeKind.Crumble:
					lp.CrumbleBridge(e, E, a, b, dir, side, wood, rope);
					break;
				case EdgeKind.Gate:
					lp.GardenGate(e, E, dir, side, wood);
					break;
				case EdgeKind.Cart:
					lp.Rails(E, wood);
					carts = true;
					break;
				case EdgeKind.Bridge:
				{
					// Posts on each bank and a sagging rope: a bridge could go here.
					var post = Shapes.Cylinder(0.06f, 0.08f, 0.9f);
					foreach (var end in new[] { a, b })
						foreach (var s in new[] { -0.75f, 0.75f })
							lp.Add(post, wood, end + side * s + new Vector3(0, 0.45f, 0));
					foreach (var s in new[] { -0.75f, 0.75f })
						lp.Add(lp.Sag(a + side * s, b + side * s, 0.85f, 0.5f, 0.025f), rope, Vector3.Zero);
					break;
				}
			}
		}
		lp.Treasures(level, wood);
		if (carts)
			for (var k = 0; k < 4; k++) lp._carts.Add(lp.MakeCart());
		if (lp._columns.Count > 0)
		{
			lp._motes = new GlowParticles(lp._columns.Count * 40);
			lp._life = new float[lp._motes.Count];
			for (var i = 0; i < lp._life.Length; i++) lp._life[i] = lp._rnd.NextSingle();
			lp.AddChild(lp._motes);
		}
		return lp;
	}

	/** A mine cart's ride: iron rails on wooden sleepers along it (the sleepers one draw). */
	void Rails(PathEdge E, Material wood)
	{
		var pts = new List<Vector3>();
		foreach (var p in E.Pts) pts.Add(V(p));
		var iron = Flat("#7c7f86", 0.5f, 0.6f);
		foreach (var off in new[] { -0.34f, 0.34f })
		{
			var rail = new List<Vector3>();
			for (var k = 0; k < pts.Count; k++)
			{
				Vector3 q = pts[Math.Min(pts.Count - 1, k + 1)], r = pts[Math.Max(0, k - 1)];
				var d = new Vector3(q.X - r.X, 0, q.Z - r.Z).Normalized();
				rail.Add(pts[k] + new Vector3(-d.Z, 0, d.X) * off + new Vector3(0, 0.08f, 0));
			}
			Add(Shapes.Tube(rail, Math.Max(8, pts.Count * 2), 0.04f, 5), iron, Vector3.Zero);
		}
		var len = E.Length / Q;
		var at = new List<Transform3D>();
		for (var d = 0.3f; d < len; d += 0.6f)
		{
			Vector3 p = V(PathSim.EdgePoint(E, (int)(d * Q))), q = V(PathSim.EdgePoint(E, (int)(MathF.Min(len, d + 0.2f) * Q)));
			at.Add(new Transform3D(new Basis(Vector3.Up, MathF.Atan2(q.X - p.X, q.Z - p.Z) + MathF.PI / 2), p + new Vector3(0, 0.03f, 0)));
		}
		var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = new BoxMesh { Size = new Vector3(1.0f, 0.07f, 0.18f) } };
		Kits.Fill(mm, at.Count, i => at[i]);
		AddChild(new MultiMeshInstance3D { Name = "Sleepers", Multimesh = mm, MaterialOverride = wood });
	}

	/** A mine cart (the crystal kit's), hidden until someone rides it. */
	Node3D MakeCart()
	{
		var g = new Node3D { Name = "Cart", Visible = false };
		if (Kits.Part("crystal", "mine_cart") is { } kit)
		{
			kit.Rotation = new Vector3(0, MathF.PI / 2, 0);
			g.AddChild(kit);
		}
		else
		{
			// Without the kit: a plain box on four wheels.
			g.AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = new Vector3(0.8f, 0.5f, 1.1f) }, MaterialOverride = Flat("#8a5a36"), Position = new Vector3(0, 0.4f, 0) });
			g.AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = new Vector3(0.86f, 0.08f, 1.16f) }, MaterialOverride = Flat("#6d7078", 0.5f, 0.6f), Position = new Vector3(0, 0.66f, 0) });
			var wheel = Shapes.Cylinder(0.16f, 0.16f, 0.08f, 10);
			foreach (var x in new[] { -0.42f, 0.42f })
				foreach (var z in new[] { -0.35f, 0.35f })
					g.AddChild(new MeshInstance3D { Mesh = wheel, MaterialOverride = Flat("#4b4d52", 0.5f, 0.7f), Position = new Vector3(x, 0.16f, z), Rotation = new Vector3(0, 0, MathF.PI / 2) });
		}
		AddChild(g);
		return g;
	}

	/** What can appear in play: a cart and a prism, for the warm-up (copies, shown). */
	public IEnumerable<Node3D> WarmModels()
	{
		if (_carts.Count > 0 && Kits.Part("crystal", "mine_cart") is { } cart) yield return cart;
		foreach (var n in Light.WarmModels()) yield return n;
	}

	/** A rope hanging between two posts' tops: `up` above each end, sagging `sag` in the middle. */
	ArrayMesh Sag(Vector3 a, Vector3 b, float up, float sag, float r)
	{
		Vector3 p0 = a + new Vector3(0, up, 0), p1 = b + new Vector3(0, up, 0);
		var mid = p0.Lerp(p1, 0.5f);
		mid.Y = MathF.Min(p0.Y, p1.Y) - sag;
		return Shapes.Tube([p0, mid, p1], 16, r, 4);
	}

	/** A lift's column of light, where the riders go up (`line`: its drawn line), else halfway across. */
	void Lift(PathEdge E, Vector3 a, Vector3 b, Vector3 dir, Vector3[]? line)
	{
		var h = b.Y - a.Y + 1.2f;
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/lift_column.gdshader") };
		mat.SetShaderParameter("height", h);
		mat.SetShaderParameter("strength", E.Stone ? 0.22f : 0.08f);
		var mid = line != null ? line[Math.Min(line.Length - 1, (int)MathF.Round(line.Length * 0.45f))] : a.Lerp(b, 0.5f);
		var mesh = new CylinderMesh { TopRadius = 0.75f, BottomRadius = 0.9f, Height = h, RadialSegments = 24, Rings = 1, CapTop = false, CapBottom = false };
		Add(mesh, mat, new Vector3(mid.X, a.Y + h / 2 - 0.3f, mid.Z), false);
		_columns.Add(new Column { A = a, B = b, Strong = E.Stone, Power = E.Power, Mat = mat });
		if (!E.Stone) return;
		// A float-stone lift: its rune stone floats over a pedestal beside the foot, lit violet.
		var across = new Vector3(-dir.Z, 0, dir.X);
		if (Kits.Part("cloud", "rune_stone") is { } stone)
		{
			var at = a + across * 0.9f + new Vector3(0, 1.3f, 0);
			stone.Position = at;
			stone.Rotation = new Vector3(0, MathF.Atan2(dir.X, dir.Z), 0);
			AddChild(stone);
			_floaters.Add((stone, at.Y, _floaters.Count));
		}
		if (Kits.Part("cloud", "rune_pedestal") is { } pedestal)
		{
			pedestal.Position = a - new Vector3(0, 0.02f, 0);
			AddChild(pedestal);
		}
		AddChild(new OmniLight3D { LightColor = new Color("#bda9ff"), LightEnergy = 2.2f / MathF.PI, OmniRange = 6, OmniAttenuation = 1.6f, Position = a + new Vector3(0, 1.4f, 0) });
	}

	/** A rickety plank bridge; knots on the near post count the crossings left. */
	void CrumbleBridge(int e, PathEdge E, Vector3 a, Vector3 b, Vector3 dir, Vector3 side, Material wood, Material rope)
	{
		var c = new Crumble { Edge = e };
		var len = E.Length / Q;
		var old = Flat("#8a6a4a", 0.95f);
		var n = 0;
		for (var d = 0.25f; d < len - 0.1f; d += 0.42f, n++)
		{
			var p = V(PathSim.EdgePoint(E, (int)(d * Q)));
			var m = Add(new BoxMesh { Size = new Vector3(1.25f + (n % 3) * 0.08f, 0.08f, 0.32f) }, old, p - new Vector3(0, 0.03f, 0));
			// Across the way, between the ropes, a touch askew.
			var yaw = MathF.Atan2(dir.X, dir.Z) + ((n * 37) % 7 - 3) * 0.02f;
			m.Rotation = new Vector3(0, yaw, 0);
			c.Planks.Add((m, m.Position.Y, yaw, ((n * 53) % 9 - 4) * 0.03f));
		}
		foreach (var sd in new[] { -0.7f, 0.7f })
			c.Ropes.Add(Add(Sag(a + side * sd, b + side * sd, 0.75f, 0.25f, 0.022f), rope, Vector3.Zero));
		var post = Shapes.Cylinder(0.06f, 0.08f, 0.95f);
		foreach (var end in new[] { a, b })
			foreach (var sd in new[] { -0.7f, 0.7f })
				Add(post, wood, end + side * sd + new Vector3(0, 0.47f, 0));
		var felt = Flat("#d9573f", 0.95f);
		var knot = new SphereMesh { Radius = 0.11f, Height = 0.22f, RadialSegments = 10, Rings = 8 };
		var holds = E.Crossings ?? 3;
		for (var k = 0; k < holds; k++)
			c.Knots.Add(Add(knot, felt, a - side * 0.7f - dir * 0.1f + new Vector3(0, 0.22f + k * 0.21f, 0)));
		_crumbles.Add(c);
	}

	/** A garden gate at the near end, hinged on its left post; its switch stone glows while held. */
	void GardenGate(int e, PathEdge E, Vector3 dir, Vector3 side, Material wood)
	{
		var at = V(PathSim.EdgePoint(E, Math.Min(E.Length / 2, (int)(0.9f * Q))));
		const float W = 1.5f;
		var post = Shapes.Cylinder(0.09f, 0.11f, 1.3f);
		foreach (var sd in new[] { -W / 2, W / 2 }) Add(post, wood, at + side * sd + new Vector3(0, 0.65f, 0));
		var leaf = new Node3D { Position = at - side * (W / 2), Rotation = new Vector3(0, MathF.Atan2(side.X, side.Z) - MathF.PI / 2, 0) };
		AddChild(leaf);
		var honey = Flat("#c08a4e", 0.85f);
		void Part(Mesh m, Vector3 p) => leaf.AddChild(new MeshInstance3D { Mesh = m, MaterialOverride = honey, Position = p });
		var rail = new BoxMesh { Size = new Vector3(W - 0.12f, 0.1f, 0.06f) };
		foreach (var y in new[] { 0.3f, 0.8f }) Part(rail, new Vector3((W - 0.12f) / 2 + 0.06f, y, 0));
		var slat = new BoxMesh { Size = new Vector3(0.1f, 0.85f, 0.05f) };
		for (var n = 0; n < 4; n++) Part(slat, new Vector3(0.2f + n * ((W - 0.4f) / 3), 0.55f, 0.02f));
		var g = new Gate { Edge = e, Leaf = leaf, Base = leaf.Rotation.Y };
		if (E.Pad is int pad)
		{
			var pp = V(_level.Nodes[pad].Pos);
			Add(Shapes.Cylinder(0.55f, 0.62f, 0.12f, 20), Flat("#a29c90", 0.8f), pp + new Vector3(0, 0.03f, 0));
			g.Rune = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = RuneColour(0), CullMode = BaseMaterial3D.CullModeEnum.Disabled };
			Add(Shapes.Ring(0.22f, 0.34f, 6), g.Rune, pp + new Vector3(0, 0.1f, 0), false);
		}
		_gates.Add(g);
	}

	/** The switch stone's rune: #9fe0ff, brighter (past white, for the bloom) the more it's held. */
	static Color RuneColour(float glow)
	{
		var k = glow * 2.2f + 0.35f;
		var c = new Color("#9fe0ff").SrgbToLinear();
		return new Color(c.R * k, c.G * k, c.B * k).LinearToSrgb();
	}

	/** Golden acorns hovering over the path. */
	void Treasures(PathLevel level, Material wood)
	{
		if (level.Collectibles is not { } cs) return;
		var gold = new StandardMaterial3D { AlbedoColor = new Color("#e8b64a"), Roughness = 0.3f, Metallic = 0.6f, EmissionEnabled = true, Emission = new Color("#b8701a"), EmissionEnergyMultiplier = 0.5f };
		var nut = new SphereMesh { Radius = 0.22f, Height = 0.44f, RadialSegments = 8, Rings = 4 };
		var cap = Shapes.Cylinder(0.2f, 0.24f, 0.12f, 10);
		for (var k = 0; k < cs.Length; k++)
		{
			var at = V(PathSim.EdgePoint(level.Edges[cs[k].Edge], cs[k].S)) + new Vector3(0, 1.1f, 0);
			var m = new Node3D { Position = at };
			m.AddChild(new MeshInstance3D { Mesh = nut, MaterialOverride = gold, Scale = new Vector3(1, 1.3f, 1) });
			m.AddChild(new MeshInstance3D { Mesh = cap, MaterialOverride = wood, Position = new Vector3(0, 0.24f, 0) });
			m.AddChild(new OmniLight3D { LightColor = new Color("#ffcf7a"), LightEnergy = 1.5f / MathF.PI, OmniRange = 4, OmniAttenuation = 1.6f });
			AddChild(m);
			_treasures.Add((m, k, at));
		}
	}

	static readonly StringName Strength = "strength";

	/** Carts: one under each rider, facing along the rails. */
	void Carts(PathSim sim, Func<int, Vector3?> posOf)
	{
		var n = 0;
		var L = sim.Lem;
		for (var i = 0; i < sim.Stats.Spawned; i++)
		{
			if (L.State[i] != (byte)LState.Ride || posOf(i) is not { } p) continue;
			if (n >= _carts.Count) _carts.Add(MakeCart());
			var c = _carts[n++];
			var ahead = V(PathSim.EdgePoint(_level.Edges[L.Edge[i]], L.S[i] + L.Dir[i] * 300));
			c.Visible = true;
			c.Position = p - new Vector3(0, 0.05f, 0);
			c.Rotation = new Vector3(0, MathF.Atan2(ahead.X - p.X, ahead.Z - p.Z), 0);
		}
		for (var k = n; k < _carts.Count; k++) _carts[k].Visible = false;
	}

	/**
	 * Each frame, from the sim: the light and what it powers, runes, columns lit, bridges crumbling,
	 * gates swinging, treasures taken, a cart under each rider (`posOf`: where Driftling i is drawn).
	 */
	public void Update(PathSim sim, float dt, float t, bool still, Func<int, Vector3?> posOf)
	{
		Glimmer.Still = still;
		Glimmer.Update(dt);
		Light.Update(dt, sim, still);
		Runes.Update(dt, sim, still, Light);
		if (_carts.Count > 0) Carts(sim, posOf);
		foreach (var c in _columns)
		{
			if (c.Power is not { } power) continue;
			var want = sim.Powered(power) ? 1 : 0;
			c.Lit += (want - c.Lit) * MathF.Min(1, dt * 2.5f);
			c.Strong = c.Lit > 0.5f;
			c.Mat.SetShaderParameter(Strength, Mathf.Lerp(0.08f, 0.24f, c.Lit));
		}
		foreach (var (o, y, k) in _floaters)
		{
			o.Position = o.Position with { Y = y + (still ? 0 : MathF.Sin(t * 1.3f + k) * 0.15f) };
			if (!still) o.Rotation = o.Rotation with { Y = o.Rotation.Y + dt * 0.5f };
		}
		// Crumbling paths: a knot gone per crossing, planks loosening, then the lot tumbles away.
		foreach (var c in _crumbles)
		{
			var used = sim.Used[c.Edge];
			var fallen = used == 255;
			for (var n = 0; n < c.Knots.Count; n++) c.Knots[n].Visible = !fallen && n < c.Knots.Count - used;
			if (fallen) c.Fall += dt;
			for (var n = 0; n < c.Planks.Count; n++)
			{
				var (m, y, yaw, tilt) = c.Planks[n];
				var loose = fallen ? 1 : MathF.Min(1, used / (float)Math.Max(1, c.Knots.Count));
				var f = MathF.Max(0, c.Fall - n * 0.06f);
				var wobble = loose > 0 && !still ? MathF.Sin(t * 6 + n) * 0.015f * loose : 0;
				m.Position = m.Position with { Y = y - f * f * 9 };
				m.Rotation = new Vector3(0, yaw, tilt * loose * 3 + f * (n % 2 == 1 ? 2.5f : -2.5f) + wobble);
				m.Visible = f < 2.5f;
			}
			foreach (var r in c.Ropes) r.Visible = c.Fall < 0.4f;
		}
		// Gates swing toward open while their switch is held.
		foreach (var g in _gates)
		{
			var want = sim.Open[g.Edge] != 0 ? 1 : 0;
			g.Swing += (want - g.Swing) * (still ? 1 : MathF.Min(1, dt * 4));
			g.Leaf.Rotation = new Vector3(0, g.Base - g.Swing * 1.75f, 0);
			if (g.Rune != null) g.Rune.AlbedoColor = RuneColour(g.Swing);
		}
		foreach (var (m, k, at) in _treasures)
		{
			m.Visible = sim.Taken[k] != 1;
			if (still) continue;
			m.Rotation = new Vector3(0, t * 1.4f, 0);
			m.Position = at + new Vector3(0, MathF.Sin(t * 2 + k) * 0.08f, 0);
		}
		if (_motes == null) return;
		var P = _motes.Pos;
		var C = _motes.Col;
		var nc = _columns.Count;
		for (var i = 0; i < _motes.Count; i++)
		{
			var c = _columns[i % nc];
			_life[i] = (_life[i] + dt * (c.Strong ? 0.3f : 0.18f)) % 1;
			var l = _life[i];
			var ang = i * 2.39f + t * 0.6f;
			var r = 0.25f + (i * 0.37f % 0.6f);
			P[i * 4] = c.A.X + (c.B.X - c.A.X) * l + MathF.Cos(ang) * r;
			P[i * 4 + 1] = c.A.Y + (c.B.Y - c.A.Y + 1) * l;
			P[i * 4 + 2] = c.A.Z + (c.B.Z - c.A.Z) * l + MathF.Sin(ang) * r;
			P[i * 4 + 3] = 0.05f;
			C[i * 4] = 0.7f;
			C[i * 4 + 1] = 0.8f;
			C[i * 4 + 2] = 1;
			C[i * 4 + 3] = MathF.Sin(l * MathF.PI) * (c.Strong ? 0.8f : 0.35f);
		}
		_motes.Commit();
	}
}
