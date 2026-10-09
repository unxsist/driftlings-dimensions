using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Driftlings.World;
using Godot;

namespace Driftlings.Play;

/**
 * Light in the Crystal Caverns, and what it powers (apps/game/src/v2/path/lightProps.ts). Crystal
 * lamps (the sources) shine from their hubs; light runs along the lanes as beams (LightBeams) to
 * receivers, which wake from a dull amber to a bright glow, and to prism spots: a stone pedestal
 * beside the path with a faint ghost of the prism that goes there, until a Driftling sets one down
 * and it pops in with a sparkle. Crystal doors stand across their paths, the violet crystal leaf
 * glowing softly while shut and sinking into the ground when the lamp that powers them lights.
 * Lamps that hang above the ground stand on a rock spire (or, over the void, on a floating rock).
 */
public partial class LightProps : Node3D
{
	const float Q = 1024;
	/** Where a part's hub sits above its pivot (tools/blender/props_crystal_e.py). */
	const float HubBeam = 0.8f, HubPrism = 0.55f, HubReceiver = 1.0f;
	/** The prism's optical centre above its bottom tip: where beams meet it. */
	const float PrismHeart = 0.23f;
	/** Pedestals and their prisms are drawn this much bigger than the kit, to stand clear of the grass. */
	const float FacetScale = 1.5f;
	/** How far a crystal door's leaf sinks to open. */
	const float LeafDrop = 2.05f;
	static readonly Vector3 Gold = new(3.2f, 2.3f, 1.0f), Lilac = new(1.9f, 1.3f, 3.2f);

	sealed class Facet
	{
		public int Node;
		public Vector3 At, Hub;
		public Node3D? Prism, Ghost;
		public List<StandardMaterial3D> Mats = [];
		public OmniLight3D Light = null!;
		public float Pop, Spin;
		public bool Placed;
	}

	sealed class Receiver
	{
		public int P;
		public List<StandardMaterial3D> Mats = [];
		public OmniLight3D Light = null!;
		public float Glow;
	}

	sealed class Door
	{
		public int Edge;
		public Vector3 At;
		public float Yaw;
		public int? Power;
		public Node3D? Leaf;
		public List<StandardMaterial3D> Mats = [];
		public OmniLight3D Light = null!;
		public float Open;
	}

	PathLevel _level = null!;
	Glimmer _glimmer = null!;
	/** Where beams meet each light point (a lamp's hub, a prism's heart). */
	Vector3[] _ends = [];
	LightBeams? _beams;
	readonly List<Facet> _facets = [];
	readonly List<Receiver> _receivers = [];
	readonly List<Door> _doors = [];
	byte[] _seen = [];
	short[] _depth = [];
	Func<int, int> _depthOf = null!;

	public static LightProps Build(Node parent, PathLevel level, Glimmer glimmer, Func<float, float, float> ground, bool low)
	{
		var lp = new LightProps { Name = "LightProps", _level = level, _glimmer = glimmer };
		parent.AddChild(lp);
		lp.Make(ground, low);
		return lp;
	}

	static Vector3 V(QVec p) => Spots.V(p);

	void Make(Func<float, float, float> ground, bool low)
	{
		var level = _level;
		var g = level.Light;
		var pts = g?.Points ?? [];
		_depth = new short[pts.Length];
		_depthOf = Depth;
		var ghostMat = _glimmer.Clock(new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/ghost_prism.gdshader") });
		// Prism spots: a pedestal beside the path (never on it), on the side the light comes from.
		for (var k = 0; k < level.Nodes.Length; k++)
		{
			if (!level.Nodes[k].Facet) continue;
			// Toward the light it's part of, so beams don't cross the walkers.
			var toward = Vector3.Zero;
			var at0 = V(level.Nodes[k].Pos);
			var p = g != null ? Array.IndexOf(g.Node, k) : -1;
			if (g != null && p >= 0)
				foreach (var (a, b) in g.Lanes)
				{
					var o = a == p ? b : b == p ? a : -1;
					if (o < 0) continue;
					var d = V(g.Points[o]) - at0;
					toward += new Vector3(d.X, 0, d.Z).Normalized();
				}
			var at = Spots.BesidePath(level, k, ground, 1.05f, toward);
			var hub = at + new Vector3(0, HubPrism * FacetScale, 0);
			var light = Spots.Lamp("#c7a4ff", 0, 4.5f, 1.6f, hub + new Vector3(0, 0.3f, 0));
			AddChild(light);
			_facets.Add(new Facet { Node = k, At = at, Hub = hub, Light = light });
		}
		_ends = new Vector3[pts.Length];
		for (var p = 0; p < pts.Length; p++)
		{
			var node = g!.Node[p];
			var facet = node >= 0 ? _facets.Find(f => f.Node == node) : null;
			if (facet != null) _ends[p] = facet.Hub + new Vector3(0, PrismHeart * FacetScale, 0);
			else _ends[p] = node >= 0 ? V(pts[p]) with { Y = pts[p].Y / Q + 1.0f } : V(pts[p]);
		}
		if (g != null && g.Lanes.Length > 0) AddChild(_beams = new LightBeams(_ends, g.Lanes, _glimmer, low));
		for (var e = 0; e < level.Edges.Length; e++)
		{
			var E = level.Edges[e];
			if (E.Kind != EdgeKind.Door) continue;
			var s = Math.Min(E.Length / 2, (int)(1.1f * Q));
			var at = V(PathSim.EdgePoint(E, s));
			Vector3 a = V(PathSim.EdgePoint(E, Math.Max(0, s - 300))), b = V(PathSim.EdgePoint(E, Math.Min(E.Length, s + 300)));
			var light = Spots.Lamp("#a98cff", 1.2f, 4, 1.8f, at + new Vector3(0, 1.6f, 0));
			AddChild(light);
			_doors.Add(new Door { Edge = e, At = at, Yaw = MathF.Atan2(b.X - a.X, b.Z - a.Z), Power = E.Power, Light = light });
		}
		// The kit's parts.
		foreach (var f in _facets)
		{
			if (Kits.Part("crystal", "prism_pedestal") is { } ped)
			{
				ped.Position = f.At;
				ped.Scale = Vector3.One * FacetScale;
				AddChild(ped);
			}
			if (Kits.Part("crystal", "prism") is not { } prism) continue;
			f.Mats = Spots.OwnGlow(prism, "prism_glow");
			prism.Position = f.Hub;
			prism.Scale = Vector3.One * FacetScale;
			prism.Visible = false;
			AddChild(prism);
			f.Prism = prism;
			var ghost = Ghost(ghostMat);
			ghost.Position = f.Hub;
			ghost.Scale = Vector3.One * FacetScale * 1.02f;
			AddChild(ghost);
			f.Ghost = ghost;
		}
		for (var p = 0; p < pts.Length; p++)
		{
			if (g!.Node[p] >= 0) continue;
			var end = _ends[p];
			var source = Array.IndexOf(g.Sources, p) >= 0;
			if (Kits.Part("crystal", source ? "light_source" : "light_receiver") is not { } o) continue;
			var foot = end - new Vector3(0, source ? HubBeam : HubReceiver, 0);
			var yaw = p * 2.399f % MathF.Tau;
			o.Position = foot;
			o.Rotation = new Vector3(0, yaw, 0);
			AddChild(o);
			Footing(foot, p, ground);
			if (source)
			{
				AddChild(Spots.Lamp("#ffc77a", 3.2f, 8, 1.5f, end));
				continue;
			}
			var r = new Receiver { P = p };
			if (Kits.Part("crystal", "light_receiver_glow") is { } glow)
			{
				r.Mats = Spots.OwnGlow(glow, "receiver_glow");
				glow.Position = foot;
				glow.Rotation = new Vector3(0, yaw, 0);
				AddChild(glow);
			}
			r.Light = Spots.Lamp("#ffb45e", 0, 6, 1.6f, end);
			AddChild(r.Light);
			_receivers.Add(r);
		}
		foreach (var d in _doors)
		{
			if (Kits.Part("crystal", "crystal_door") is { } frame)
			{
				frame.Position = d.At;
				frame.Rotation = new Vector3(0, d.Yaw, 0);
				AddChild(frame);
			}
			if (Kits.Part("crystal", "crystal_door_leaf") is not { } leaf) continue;
			d.Mats = Spots.OwnGlow(leaf, "door_crystal");
			leaf.Position = d.At;
			leaf.Rotation = new Vector3(0, d.Yaw, 0);
			AddChild(leaf);
			d.Leaf = leaf;
		}
	}

	/** A prism's ghost: its shape in the faint breathing lilac. */
	static Node3D Ghost(Material mat)
	{
		var ghost = Kits.Part("crystal", "prism") ?? new Node3D();
		void Walk(Node n)
		{
			if (n is MeshInstance3D mi)
			{
				mi.MaterialOverride = mat;
				mi.CastShadow = GeometryInstance3D.ShadowCastingSetting.Off;
			}
			foreach (var c in n.GetChildren()) Walk(c);
		}
		Walk(ghost);
		return ghost;
	}

	/**
	 * A lamp hanging in the air stands on a rock spire grown from the ground below, or over the
	 * void sits on a floating rock with a stalactite hanging under it.
	 */
	void Footing(Vector3 foot, int k, Func<float, float, float> ground)
	{
		var h = ground(foot.X, foot.Z);
		var gap = float.IsNaN(h) ? float.PositiveInfinity : foot.Y - h;
		if (gap < 0.25f) return;
		if (gap < 9)
		{
			if (Kits.Part("crystal", "stalagmite_b") is not { } spire) return;
			spire.Position = new Vector3(foot.X, h - 0.15f, foot.Z);
			spire.Scale = new Vector3(0.8f, (gap + 0.2f) / 2.7f, 0.8f);
			spire.Rotation = new Vector3(0, k * 1.7f, 0);
			AddChild(spire);
			return;
		}
		if (Kits.Part("crystal", "stalactite_c") is not { } rock) return;
		rock.Position = foot + new Vector3(0, 0.05f, 0);
		rock.Scale = new Vector3(0.8f, 0.7f, 0.8f);
		rock.Rotation = new Vector3(0, k * 1.3f, 0);
		AddChild(rock);
	}

	/** A prism was set down at spot `node`: its sparkle (where, for the sound). */
	public Vector3? PrismPlaced(int node)
	{
		var f = _facets.Find(x => x.Node == node);
		if (f == null) return null;
		var heart = f.Hub + new Vector3(0, PrismHeart * FacetScale, 0);
		_glimmer.Burst(heart, 34, Lilac, 0.9f);
		_glimmer.Burst(heart, 16, Gold, 0.6f);
		return heart;
	}

	/** A crystal door opened or shut: power streams to it from its lamp (where, for the sound). */
	public Vector3? DoorChanged(int e, bool open)
	{
		var d = _doors.Find(x => x.Edge == e);
		if (d == null) return null;
		var top = d.At + new Vector3(0, 2.3f, 0);
		if (open && d.Power is int p && p >= 0 && p < _ends.Length)
		{
			_glimmer.Stream(_ends[p], top, 26, Gold, 1.0f);
			_glimmer.Burst(d.At + new Vector3(0, 1, 0), 30, Lilac, 0.7f, 0.6f);
		}
		return top;
	}

	/** Where light point p's beams meet it (for whatever it powers to draw a line from). */
	public Vector3? EndOf(int? p) => p is int q && q >= 0 && q < _ends.Length ? _ends[q] : null;

	/** How many beams the light passed through to reach each point (sources are 0). */
	void Relight(PathSim sim)
	{
		var g = _level.Light!;
		var D = _depth;
		Array.Fill(D, (short)999);
		foreach (var s in g.Sources) D[s] = 0;
		for (var pass = 0; pass < g.Points.Length; pass++)
		{
			var changed = false;
			for (var h = 0; h < sim.LitBeam.Length; h++)
			{
				if (sim.LitBeam[h] == 0) continue;
				var (a, b) = g.Lanes[h >> 1];
				int from = (h & 1) == 1 ? b : a, to = (h & 1) == 1 ? a : b;
				if (D[from] + 1 < D[to])
				{
					D[to] = (short)(D[from] + 1);
					changed = true;
				}
			}
			if (!changed) break;
		}
	}

	int Depth(int h)
	{
		var (a, b) = _level.Light!.Lanes[h >> 1];
		return Math.Min(12, (int)_depth[(h & 1) == 1 ? b : a]);
	}

	public void Update(float dt, PathSim sim, bool still)
	{
		var g = _level.Light;
		if (g != null && _beams != null)
		{
			var changed = _seen.Length != sim.LitBeam.Length;
			for (var k = 0; !changed && k < sim.LitBeam.Length; k++) changed = _seen[k] != sim.LitBeam[k];
			if (changed)
			{
				if (_seen.Length != sim.LitBeam.Length) _seen = new byte[sim.LitBeam.Length];
				Array.Copy(sim.LitBeam, _seen, _seen.Length);
				Relight(sim);
			}
			_beams.Update(dt, sim.LitBeam, _depthOf, still);
		}
		float Ease(float v, float want, float k) => v + (want - v) * MathF.Min(1, dt * k);
		foreach (var r in _receivers)
		{
			r.Glow = Ease(r.Glow, sim.LitPoint[r.P] == 1 ? 1 : 0, 3);
			foreach (var m in r.Mats) m.EmissionEnergyMultiplier = 0.3f + r.Glow * 3.4f;
			Spots.Shine(r.Light, r.Glow * 2.6f);
		}
		foreach (var f in _facets)
		{
			var placed = sim.Prisms[f.Node] == 1;
			if (placed && !f.Placed) f.Pop = still ? 1 : 0;
			f.Placed = placed;
			if (f.Ghost != null) f.Ghost.Visible = !placed;
			if (f.Prism == null) continue;
			f.Prism.Visible = placed;
			if (!placed)
			{
				Spots.Shine(f.Light, 0);
				continue;
			}
			f.Pop = MathF.Min(1, f.Pop + dt * 2.2f);
			// Pops in with a little overshoot, then turns slowly while light runs through it.
			var p = f.Pop;
			var s = p >= 1 ? 1 : 1 + 2.2f * MathF.Pow(p - 1, 3) + 1.2f * MathF.Pow(p - 1, 2);
			var p0 = g != null ? Array.IndexOf(g.Node, f.Node) : -1;
			var lit = p0 >= 0 && sim.LitPoint[p0] == 1;
			if (!still) f.Spin += dt * (lit ? 0.9f : 0.25f);
			f.Prism.Transform = new Transform3D(new Basis(Vector3.Up, f.Spin).Scaled(Vector3.One * MathF.Max(0.01f, s) * FacetScale), f.Hub);
			foreach (var m in f.Mats) m.EmissionEnergyMultiplier = lit ? 3.4f : 1.4f;
			Spots.Shine(f.Light, lit ? 1.8f : 0.5f);
		}
		foreach (var d in _doors)
		{
			var want = sim.Open[d.Edge] != 0 ? 1 : 0;
			d.Open = still ? want : d.Open + (want - d.Open) * MathF.Min(1, dt * 2.6f);
			if (d.Leaf != null)
			{
				d.Leaf.Position = d.At - new Vector3(0, d.Open * LeafDrop, 0);
				d.Leaf.Visible = d.Open < 0.985f;
			}
			// Shut, the crystal glows softly; powered, it flares as it sinks away.
			foreach (var m in d.Mats) m.EmissionEnergyMultiplier = 1.1f + MathF.Sin(MathF.Min(1, d.Open) * MathF.PI) * 3;
			Spots.Shine(d.Light, 0.9f + want * 1.4f);
		}
	}

	/** What can appear in play: a prism set down (lit), for the warm-up. */
	public IEnumerable<Node3D> WarmModels()
	{
		if (_facets.Count > 0 && Kits.Part("crystal", "prism") is { } prism)
		{
			foreach (var m in Spots.OwnGlow(prism, "prism_glow")) m.EmissionEnergyMultiplier = 3.4f;
			yield return prism;
		}
	}
}
