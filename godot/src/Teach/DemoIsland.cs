using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Driftlings.Actors;
using Driftlings.Js;
using Driftlings.Levels;
using Driftlings.Play;
using Driftlings.Sim;
using Driftlings.Terrain;
using Driftlings.World;
using Decor = Driftlings.World.Decor;
using Godot;
using Input = Driftlings.Sim.Input;

namespace Driftlings.Teaching;

/**
 * A demo island (apps/game/src/v2/teach/demoStage.ts), built and dressed exactly as a level's would
 * be (terrain, water, the portal and home, its world's scenery and grass, the links' props, the
 * signposts), with its own Driftlings, planks and puffs of dirt, and its own camera. It lives in
 * the teacher's little world (a SubViewport), in it only while it's the one on show. Its solution,
 * as inputs by tick, is worked out when it's built; `DemoRun` plays it.
 */
public partial class DemoIsland : Node3D
{
	const float Q = 1024;
	public string Key = "";
	public LevelWorld World = null!;
	public PathLevel Level => World.Level;
	public WorldTheme Theme = WorldTheme.Meadow;
	public float Tod;
	/** The level's own sky and air (its `weather`), for the shell. */
	public JsObject? Weather;
	public TerrainView Terrain = null!;
	public Stage Stage = null!;
	public Decor Decor = null!;
	public Junctions Junctions = null!;
	public LinkProps Links = null!;
	public Mechanics Mech = null!;
	public World.Planks Planks = null!;
	public Dirt Dirt = null!;
	public DriftlingView Driftlings = null!;
	/** Where its drawn island is solid (the Driftlings' feet), and the drawn lines of its links that leave the ground. */
	public GroundProbe Probe = null!;
	public AirPaths? Air;
	public Camera3D Camera = null!;
	/** The demo's solution, as inputs by tick, and the tick its run ends. */
	public List<Input> Inputs = [];
	public int Ends;
	/** The still frame shown with reduced motion (a tick), and whether it plays over and over. */
	public int Poster;
	public bool Loop = true;
	/** What the camera looks at, and the paths' points it frames. */
	Vector3 _focus;
	readonly List<Vector3> _ground = [];
	float _yaw, _pitch, _back = 1;

	/** Generated, baked and its solution run off the main thread; then its nodes, under `parent`. */
	public static async Task<DemoIsland> Build(Node parent, string key)
	{
		var text = DemoIslands.Text(key) ?? throw new ArgumentException($"no demo \"{key}\"");
		var name = DemoIslands.BakeName(key);
		var baked = BakedIslands.Find(name, text);
		var (w, plan) = await Task.Run(() =>
		{
			var lw = LevelWorld.Generate(name, text, baked);
			lw.GrassPlan = Decor.PlanGrass(lw);
			return (lw, Plan.RunSolution(lw.Gen.Compiled));
		});
		if (w.FreshBake is { } fresh) BakedIslands.Save(name, text, fresh);
		// (The page went while it was being made: nothing to put it in.)
		if (!IsInstanceValid(parent) || !parent.IsInsideTree()) throw new OperationCanceledException();
		var isl = new DemoIsland { Name = name, Key = key, World = w };
		parent.AddChild(isl);
		isl.Dress(plan.Sim.Tick, plan.Inputs);
		return isl;
	}

	void Dress(int ends, List<Input> inputs)
	{
		var w = World;
		var spec = w.Spec;
		Theme = WorldTheme.Of(spec.World);
		Weather = spec.Raw["weather"] as JsObject;
		Tod = (float)(Weather?["tod"]?.AsNumber ?? w.SpecNumber("decor", "tod") ?? Theme.Tod);
		Inputs = inputs;
		Ends = ends;
		var demo = spec.Demo;
		var cam = demo?["cam"] as JsObject;
		_yaw = (float)(cam?["yaw"]?.AsNumber ?? 0.25);
		_pitch = (float)(cam?["pitch"]?.AsNumber ?? 0.1);
		Loop = demo?["loop"] is not { } loop || JsValue.IsTruthy(loop);
		Poster = Math.Min(ends, (int)(demo?["poster"]?.AsNumber ?? Math.Round(ends / 2.0)));

		Terrain = TerrainView.Build(this, w);
		Water.Build(this, w);
		Stage = Stage.Build(this, Level);
		Vector3 NodeAt(int n) => new(Level.Nodes[n].Pos.X / Q, Level.Nodes[n].Pos.Y / Q, Level.Nodes[n].Pos.Z / Q);
		var homes = new List<Vector3>();
		for (var n = 0; n < Level.Nodes.Length; n++) if (Level.Nodes[n].Exit) homes.Add(NodeAt(n));
		Decor = Decor.Build(this, w, Theme, SunDir(), homes, [NodeAt(Level.EntranceNode)]);
		Decor.SetDay(Math.Clamp((Tod - 0.05f) / 0.5f, 0, 1));
		// A lighter lawn than a level's: the window is small, and the grass is most of its draws.
		if (Decor.Grass?.Multimesh is { } grass) grass.VisibleInstanceCount = (int)(grass.InstanceCount * 0.5f);
		Junctions = Junctions.Build(this, Level);
		// The ways a plain Driftling takes, stitched at the junctions (no path hints in a demo), as
		// Settings › Gameplay › Show defaults has it.
		Junctions.Cues = Ui.Settings.Current.Gameplay.ShowDefaults;
		var low = Gfx.Quality.Starting() == Gfx.Tier.Low;
		Probe = new GroundProbe(w);
		if (AirPaths.Enabled) Air = new AirPaths(Level, Probe);
		Links = LinkProps.Build(this, Level, w.HeightAt, low, Air);
		AddChild(Planks = new World.Planks());
		AddChild(Dirt = new Dirt());
		Driftlings = DriftlingView.Create(this, Level.Driftlings, spec.World, 0, Level.Skills.Has(Skill.Prism));
		if (Stage.Homes.Count > 0) Driftlings.ExitHub = Stage.Homes[0].tree.Hub;
		Driftlings.Footing.Probe = Probe;
		Mech = Mechanics.Build(this, Dirt, w.HeightAt, Level, i => Driftlings.PositionOf(i) ?? Vector3.Zero, Air);

		// What the camera frames: the level's own focus (else the island's middle), at the paths'
		// height there, and every path point that isn't a drop into the sky.
		var isl = w.Scenery.Island;
		var f = cam?["focus"] is JsArray fa && fa[0]?.AsNumber is { } fx && fa[1]?.AsNumber is { } fz ? new Vector2((float)fx, (float)fz) : new Vector2((float)isl.Cx, (float)isl.Cz);
		_focus = new Vector3(f.X, FocusHeight(f.X, f.Y), f.Y);
		var names = w.Gen.Compiled.NodeNames;
		foreach (var nodeName in spec.NodeNames)
		{
			if (spec.Node(nodeName).Void) continue;
			var k = names.IndexOf(nodeName);
			if (k >= 0) _ground.Add(NodeAt(k));
		}
		// A sea of cloud under it, as under a level.
		var sea = new MeshInstance3D { Mesh = new PlaneMesh { Size = new Vector2(600, 600) }, Position = new Vector3(w.Size.X / 2, _focus.Y - 18, w.Size.Z / 2), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		var seaMat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/cloud_sea.gdshader"), RenderPriority = -5 };
		seaMat.SetShaderParameter("centre", new Vector2(w.Size.X / 2, w.Size.Z / 2));
		sea.MaterialOverride = seaMat;
		AddChild(sea);

		Camera = new Camera3D { Fov = 30, Near = 0.1f, Far = 1500 };
		AddChild(Camera);
		(_yaw, _back) = ChooseView();
	}

	/** The sun's (or a night world's moon's) direction, as the shell works it out (World/WorldShell.cs). */
	public Vector3 SunDir()
	{
		var az = Weather?["sunAz"]?.AsNumber is { } a ? (float)(a * Math.PI / 180) : 0.3f;
		var el = Theme.Night ? Theme.MoonEl : -0.06f + Tod * 0.9f;
		return new Vector3(MathF.Sin(az) * MathF.Cos(el), MathF.Sin(el), MathF.Cos(az) * MathF.Cos(el)).Normalized();
	}

	/** How high the paths are near a point (the nearest path point's height; the ground there may be a cliff). */
	float FocusHeight(float x, float z)
	{
		var best = float.PositiveInfinity;
		var y = 0f;
		foreach (var e in Level.Edges)
			foreach (var p in e.Pts)
			{
				var d = (p.X / Q - x) * (p.X / Q - x) + (p.Z / Q - z) * (p.Z / Q - z);
				if (d < best)
				{
					best = d;
					y = p.Y / Q;
				}
			}
		return y;
	}

	/** The picture's shape (width over height): the camera frames the paths for it. */
	public float Aspect = 16f / 9f;

	/** Put the camera where the demo is seen from (for the window's shape). */
	public void Place()
	{
		var (pos, mid) = View(_yaw, _back);
		Camera.Position = pos;
		Camera.LookAt(new Vector3(mid.X, mid.Y + 0.3f, mid.Z), Vector3.Up);
	}

	/**
	 * Where the camera goes for a yaw, and the ground point it looks at: from the demo's yaw, a
	 * diorama's pitch (plus the demo's own), as close as it can be with the paths in the frame and a
	 * little room round them; centred between the paths' middle and the demo's focus, where the
	 * thing happens (the ends of a long path may run off: the Driftlings must read in a small window).
	 */
	(Vector3 pos, Vector3 mid) View(float yaw, float back)
	{
		var pitch = 0.8f + _pitch;
		var half = 30 * MathF.PI / 360;
		var halfW = MathF.Atan(MathF.Tan(half) * Aspect);
		float rx = MathF.Cos(yaw), rz = -MathF.Sin(yaw), fx = -MathF.Sin(yaw), fz = -MathF.Cos(yaw);
		float sp = MathF.Sin(pitch), cp = MathF.Cos(pitch);
		float x0 = float.PositiveInfinity, x1 = float.NegativeInfinity, y0 = float.PositiveInfinity, y1 = float.NegativeInfinity;
		foreach (var p in _ground)
		{
			float x = p.X * rx + p.Z * rz, y = (p.X * fx + p.Z * fz) * sp + p.Y * cp;
			x0 = MathF.Min(x0, x);
			x1 = MathF.Max(x1, x);
			y0 = MathF.Min(y0, y);
			y1 = MathF.Max(y1, y);
		}
		var f = _focus;
		float fxs = f.X * rx + f.Z * rz, fys = (f.X * fx + f.Z * fz) * sp + f.Y * cp;
		if (_ground.Count == 0)
		{
			x0 = x1 = fxs;
			y0 = y1 = fys;
		}
		float cx = (x0 + x1) / 2 * 0.4f + fxs * 0.6f, cy = (y0 + y1) / 2 * 0.4f + fys * 0.6f;
		var b = (cy - f.Y * cp) / sp;
		var mid = new Vector3(cx * rx + b * fx, f.Y, cx * rz + b * fz);
		float ex = Math.Clamp((x1 - x0) / 2 + 1.2f, 5.6f, 7.5f), ey = Math.Clamp((y1 - y0) / 2 + 1, 3.2f, 4.6f);
		var dist = MathF.Max(6, MathF.Max(ex / MathF.Tan(halfW), ey / MathF.Tan(half))) * back;
		return (new Vector3(mid.X - fx * cp * dist, mid.Y + sp * dist, mid.Z - fz * cp * dist), mid);
	}

	/**
	 * The demo's own yaw, unless that puts home between the camera and the paths, or a cliff hides
	 * them or crowds the near view: then the clearest of the view turned round or aside, near or a
	 * third further back (rays against the island's ground).
	 */
	(float yaw, float back) ChooseView()
	{
		var homeAt = -1;
		for (var n = 0; n < Level.Nodes.Length; n++) if (Level.Nodes[n].Exit) homeAt = n;
		float Toward(float y) => homeAt < 0 ? 0 : (Level.Nodes[homeAt].Pos.X / Q - _focus.X) * MathF.Sin(y) + (Level.Nodes[homeAt].Pos.Z / Q - _focus.Z) * MathF.Cos(y);
		bool Blocked(Vector3 from, Vector3 to, float share)
		{
			var d = to - from;
			var len = d.Length() * share;
			return len > 0.6f && World.RayGround(from, d, len) is { } hit && hit.DistanceTo(from) < len;
		}
		float Score(float t, float k)
		{
			var y = _yaw + t;
			var (pos, mid) = View(y, k);
			var hidden = 0;
			foreach (var p in _ground) if (Blocked(p + new Vector3(0, 0.5f, 0), pos, 1)) hidden++;
			if (Blocked(_focus + new Vector3(0, 0.5f, 0), pos, 1)) hidden++;
			var r = new Vector3(MathF.Cos(y), 0, -MathF.Sin(y));
			var fw = new Vector3(-MathF.Sin(y), 0, -MathF.Cos(y));
			var crowded = 0;
			foreach (var a in new[] { -4f, 0, 4 })
				foreach (var bb in new[] { -2.5f, 0, 2.5f })
					if (Blocked(pos, mid + r * a + fw * bb, 0.45f)) crowded++;
			return (Toward(y) > 0.5f ? 1 : 0) + hidden / (float)(_ground.Count + 1) * 3 + crowded / 9f * 3 + (t == 0 ? 0 : 0.25f) + (k - 1) * 1.5f;
		}
		var best = (_yaw, 1f);
		var low = float.PositiveInfinity;
		foreach (var t in new[] { 0, MathF.PI, MathF.PI / 2, -MathF.PI / 2, 0.6f, -0.6f })
			foreach (var k in new[] { 1f, 1.35f })
			{
				var s = Score(t, k);
				if (s < low)
				{
					low = s;
					best = (_yaw + t, k);
				}
			}
		return best;
	}
}
