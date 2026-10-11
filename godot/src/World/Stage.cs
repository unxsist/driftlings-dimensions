using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.World;

/**
 * The stone portal just behind a level's entrance and a lantern-tree home at each way home
 * (apps/game/src/v2/path/stage.ts, world/home3d.ts).
 */
public partial class Stage : Node3D
{
	const float Q = 1024;
	public Portal? Entrance { get; private set; }
	public readonly List<(int node, HomeTree tree)> Homes = [];

	static Vector3 Wv(QVec p) => new(p.X / Q, p.Y / Q, p.Z / Q);

	/** The heading (radians, 0 = +z) leaving node `n` along edge `e`: its first stretch. */
	public static float DepartYaw(PathLevel level, int e, int n)
	{
		var E = level.Edges[e];
		var pts = E.Pts;
		var fromA = E.A == n;
		var a = Wv(pts[fromA ? 0 : pts.Length - 1]);
		// A little way along, so a kink at the very end doesn't turn it.
		var b = Wv(pts[fromA ? Math.Min(pts.Length - 1, 4) : Math.Max(0, pts.Length - 5)]);
		return MathF.Atan2(b.X - a.X, b.Z - a.Z);
	}

	public static Stage Build(Node parent, PathLevel level)
	{
		var s = new Stage { Name = "Stage" };
		parent.AddChild(s);
		var entNode = level.EntranceNode;
		var entYaw = DepartYaw(level, level.EntranceEdge, entNode);
		var fwd = new Vector3(MathF.Sin(entYaw), 0, MathF.Cos(entYaw));
		s.Entrance = new Portal(Wv(level.Nodes[entNode].Pos) - fwd * 1.3f, entYaw);
		s.AddChild(s.Entrance);
		for (var k = 0; k < level.Nodes.Length; k++)
		{
			if (!level.Nodes[k].Exit) continue;
			var yaw = 0f;
			for (var e = 0; e < level.Edges.Length; e++)
				if (level.Edges[e].A == k || level.Edges[e].B == k)
				{
					yaw = DepartYaw(level, e, k);
					break;
				}
			var tree = new HomeTree(Wv(level.Nodes[k].Pos), yaw);
			s.AddChild(tree);
			s.Homes.Add((k, tree));
		}
		return s;
	}

	/** A material from one of the kit shaders. */
	public static ShaderMaterial Mat(string shader) => new() { Shader = GD.Load<Shader>($"res://shaders/kit/{shader}.gdshader") };

	/** Swap a part's materials by name. */
	public static void Restyle(Node n, Func<string, StandardMaterial3D, Material?> pick)
	{
		if (n is MeshInstance3D mi && mi.Mesh != null)
			for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
				if (mi.Mesh.SurfaceGetMaterial(s) is StandardMaterial3D m && pick(m.ResourceName, m) is { } to) mi.SetSurfaceOverrideMaterial(s, to);
		foreach (var c in n.GetChildren()) Restyle(c, pick);
	}
}

/** The stone portal: its ring, runes and a turning core the Driftlings come out of. */
public partial class Portal : Node3D
{
	static readonly StringName Swirl = "swirl", Pulse = "pulse";
	readonly ShaderMaterial _inner = Stage.Mat("portal_core");
	readonly ShaderMaterial _shell = Stage.Mat("portal_core");
	readonly ShaderMaterial _halo = Stage.Mat("halo");
	readonly OmniLight3D _light = new() { LightColor = new Color("#cbb8ff"), OmniRange = 9, OmniAttenuation = 1.6f, LightEnergy = 3 / MathF.PI };
	float _swirl, _kick;
	/** World position of the core (Driftlings emerge here). */
	public Vector3 Core { get; private set; }

	public Portal(Vector3 at, float yaw)
	{
		Name = "Portal";
		var core = new Vector3(0, 2.35f, 0);
		var stone = Stage.Mat("portal_stone");
		var rune = Stage.Mat("rune");
		foreach (var (name, part) in Kits.Load("portal", true))
		{
			var p = (Node3D)part.Duplicate();
			if (name == "core")
			{
				core = p.Position;
				continue;
			}
			Stage.Restyle(p, (n, _) => n == "stone" ? stone : n == "rune" ? rune : null);
			AddChild(p);
		}
		_inner.SetShaderParameter("inner", true);
		_shell.SetShaderParameter("inner", false);
		AddChild(new MeshInstance3D { Mesh = new SphereMesh { Radius = 0.5f, Height = 1, RadialSegments = 32, Rings = 20 }, MaterialOverride = _inner, Position = core, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		AddChild(new MeshInstance3D { Mesh = new SphereMesh { Radius = 0.95f, Height = 1.9f, RadialSegments = 48, Rings = 32 }, MaterialOverride = _shell, Position = core, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		AddChild(new MeshInstance3D { Mesh = new QuadMesh { Size = new Vector2(4.2f, 4.2f) }, MaterialOverride = _halo, Position = core, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		_light.Position = core;
		AddChild(_light);
		Position = at;
		Rotation = new Vector3(0, yaw, 0);
		Core = at + core.Rotated(Vector3.Up, yaw);
	}

	/** A Driftling just came through. */
	public void Spawn() => _kick = 1;

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Stage");
		var dt = (float)delta;
		var t = (float)Time.GetTicksMsec() / 1000f;
		_kick *= MathF.Exp(-dt * 2.5f);
		_swirl += dt * (0.6f + _kick * 2.4f);
		_inner.SetShaderParameter(Swirl, _swirl);
		_inner.SetShaderParameter(Pulse, _kick);
		_shell.SetShaderParameter(Swirl, _swirl);
		_shell.SetShaderParameter(Pulse, _kick);
		_halo.SetShaderParameter(Pulse, _kick);
		_light.LightEnergy = (3 + _kick * 5 + MathF.Sin(t * 1.7f) * 0.4f) / MathF.PI;
	}
}

/**
 * The exit: the lantern-tree home, a wide old trunk with a round door, warm windows, a porch and
 * paper lanterns round its crown. Every arrival makes the windows and lanterns glow.
 */
public partial class HomeTree : Node3D
{
	static readonly StringName Glow = "glow";
	readonly ShaderMaterial _glass = Stage.Mat("glow");
	readonly ShaderMaterial _paper = Stage.Mat("glow");
	readonly List<Node3D> _crown = [];
	readonly List<OmniLight3D> _lights = [];
	float _cheer;
	/** Where Driftlings go in (the door). */
	public Vector3 Hub { get; private set; }

	public HomeTree(Vector3 door, float yaw)
	{
		Name = "Home";
		_paper.SetShaderParameter("paper", true);
		var bark = Stage.Mat("bark");
		// (Its crown gives way to the view in the cutaway window, as the island does.)
		var leaves = Stage.Mat("leaves_cut");
		var hubLocal = new Vector3(0, 0.9f, -1.5f);
		Vector3? lamp = null;
		foreach (var (name, part) in Kits.Load("home", true))
		{
			if (name == "hub") hubLocal = part.Position;
			if (name == "porchLamp") lamp = part.Position;
			if (name is "hub" or "smoke" or "porchLamp") continue;
			var p = (Node3D)part.Duplicate();
			Stage.Restyle(p, (n, m) =>
			{
				switch (n)
				{
					case "canopy":
						var c = Stage.Mat("canopy_cut");
						c.SetShaderParameter("tint", m.AlbedoColor);
						c.SetShaderParameter("noise_scale", 1.1f);
						return c;
					case "leaves":
						leaves.SetShaderParameter("leaf_map", m.AlbedoTexture);
						return leaves;
					case "bark": return bark;
					case "window": return _glass;
					case "paper": return _paper;
					default: return null;
				}
			});
			if (name is "canopy" or "leaves") _crown.Add(p);
			AddChild(p);
		}
		Rotation = new Vector3(0, yaw, 0);
		Position = door - new Vector3(hubLocal.X, 0, hubLocal.Z).Rotated(Vector3.Up, yaw);
		Hub = Position + hubLocal.Rotated(Vector3.Up, yaw);
		void Light(string hex, float energy, float range, float decay, Vector3 at)
		{
			var l = new OmniLight3D { LightColor = new Color(hex), LightEnergy = energy / MathF.PI, OmniRange = range, OmniAttenuation = decay, Position = at, ShadowEnabled = false };
			AddChild(l);
			_lights.Add(l);
		}
		Light("#ffb766", 4, 7, 1.5f, hubLocal + new Vector3(0, 0.4f, -0.3f));
		if (lamp is { } lp)
		{
			var lm = Stage.Mat("glow");
			lm.SetShaderParameter("paper", true);
			lm.SetShaderParameter("tinted", false);
			AddChild(new MeshInstance3D { Mesh = new SphereMesh { Radius = 0.13f, Height = 0.26f }, MaterialOverride = lm, Position = lp, Scale = new Vector3(1, 1.3f, 1) });
			Light("#ffc27a", 2.2f, 5, 1.6f, lp);
		}
		Light("#ffcf82", 3, 10, 1.4f, new Vector3(0, 5, 0));
	}

	/** Someone came home: the windows and lanterns glow brighter for a while. */
	public void Cheer(float strength = 1) => _cheer = MathF.Min(3, _cheer + strength);

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Stage");
		var dt = (float)delta;
		var t = (float)Time.GetTicksMsec() / 1000f;
		_cheer *= MathF.Exp(-dt * 1.5f);
		var glow = 1 + _cheer * 0.35f;
		_glass.SetShaderParameter(Glow, glow);
		_paper.SetShaderParameter(Glow, glow);
		foreach (var c in _crown) c.Rotation = new Vector3(MathF.Sin(t * 0.8f) * 0.008f, 0, MathF.Cos(t * 0.6f) * 0.007f);
	}
}
