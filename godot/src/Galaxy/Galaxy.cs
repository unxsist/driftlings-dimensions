using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Ui;
using Driftlings.World;
using Godot;
using Environment = Godot.Environment;

namespace Driftlings.Galaxy;

/**
 * The galaxy (apps/game/src/v2/galaxy/galaxy.ts): five worlds as clusters of floating islands
 * above a pastel cloud sea, each level a lantern shrine joined to the next by a glowing golden
 * thread, under a sky with a spiral galaxy turning in it. Drag to look round, scroll or pinch to
 * zoom, click a world to fly there, click a lit shrine to play.
 */
public partial class Galaxy : Node3D
{
	sealed record Palette(string Top, string Rock, string Accent, string Glow);
	static readonly Dictionary<string, Palette> Palettes = new()
	{
		["meadow"] = new("#6cc040", "#d8a070", "#f3c35a", "#ffd27a"),
		["crystal"] = new("#6a5ad8", "#43338a", "#3fc7c9", "#d8559e"),
		["cloud"] = new("#fff4ec", "#e8b890", "#a88fe0", "#f6bd96"),
		["mushroom"] = new("#3f6b62", "#2a2f5c", "#d44fc6", "#34e0cf"),
		["cove"] = new("#f2d39a", "#d4806c", "#3ecfc6", "#ffc04a"),
	};
	/** Which kit parts dress each world's islands, and how big (the galaxy is small-scale). */
	static readonly Dictionary<string, (string[] names, float scale)> Dress = new()
	{
		["meadow"] = (["windmill_body", "boulder_b", "beehive_skep", "sheep", "lantern_post", "cottage"], 0.75f),
		["crystal"] = (["crystal_giant", "crystal_cluster_b", "crystal_cluster_a", "stalagmite_b", "geode"], 0.8f),
		["cloud"] = (["arch", "pillar", "sail", "pillar_broken_a", "banner"], 0.62f),
		["mushroom"] = (["giant_mushroom_a", "mushroom_house_a", "giant_mushroom_b", "mushroom_house_c", "lantern_string", "mushroom_house_b"], 0.6f),
		["cove"] = (["palm_a", "lighthouse", "palm_b", "beach_hut", "palm_short", "beach_hut_b", "tiki_lantern"], 0.5f),
	};
	/** The felt each world's tag is made of. */
	static readonly Dictionary<string, string> WorldFelt = new() { ["meadow"] = "moss", ["crystal"] = "lilac", ["cloud"] = "sky", ["mushroom"] = "pink", ["cove"] = "coral" };
	/** The sky's colours at the golden end of the slow day, and at the rose end. */
	static readonly string[] SkyDay = ["#ffb88a", "#f48cba", "#9a78f0", "#2e2080"], SkyDusk = ["#ffa27c", "#ec7cb8", "#8c6aec", "#24186e"];
	static readonly string[] SeaDay = ["#f48ab4", "#ffb68e", "#7c5cd8"], SeaDusk = ["#ea7cb0", "#ffa47e", "#6e4ed2"];
	/** The galaxy camera's resting angle (islands are laid out so none overlap from here). */
	const float SlantYaw = 0.25f, SlantPitch = 0.42f;
	/** How the islands bob, each on its own phase. */
	const float BobSpeed = 0.55f, BobHeight = 0.22f;
	/** How long one drift from golden to rose and back takes (seconds). */
	const float Day = 210;
	static readonly StringName Rim = "rim", Flight = "flight";
	static readonly StringName LookTop = "look_top", LookLit = "look_lit", LookMid = "look_mid", LookShade = "look_shade", LookRim = "look_rim", LookHaze = "look_haze";
	static readonly StringName CloudBright = "cloud_bright", CloudLit = "cloud_lit", CloudShade = "cloud_shade", Fog = "fog";

	sealed class Shrine
	{
		public string World = "";
		public int Slot;
		public string? Level;
		public Vector3 Pos;
		public bool Lit;
	}

	sealed class WorldIsles
	{
		public string Id = "";
		public Vector3 Centre;
		public Node3D Group = null!;
		public readonly List<Shrine> Shrines = [];
		public bool Open;
		public readonly List<(Node3D g, float ph)> Isles = [];
		public Vector3 HomeAt;
		public float HomeSize;
		/** The home island's rock (the strollers' ground). */
		public Node3D HomeIsle = null!;
		public readonly List<Vector3[]> Outline = [];
		/** Each island as the clouds see it (where its rock is: they gather round its foot). */
		public readonly List<Clouds.Isle> Rocks = [];
		public PanelContainer Tag = null!;
	}

	readonly List<WorldIsles> _worlds = [];
	readonly List<Shrine> _shrines = [];
	readonly List<Node3D> _spinners = [], _falls = [];
	/** Where each waterfall thins out (spray), and how wide it is. */
	readonly List<(Vector3 at, float w)> _sprays = [];
	readonly Life.Spots _lifeSpots = new();
	Life? _life;
	Billows? _clouds;
	ShaderMaterial? _cloudLook, _shaftLook, _wispLook;
	MultiMeshInstance3D? _wisps;
	float _flight;
	int _wispFrames;
	Vector3 _lastEye;
	/** The neighbours' boxes (scenery: in the overview's frame, kept clear by tags and clouds). */
	List<Aabb> _neighbours = [];
	/** The mystery: a castle on a crag at dusk turning slowly inside a violet vortex, far off at the edge. */
	Node3D _mystery = null!;
	MeshInstance3D _vortex = null!;
	Vector3[] _mysteryOutline = [];
	PanelContainer _mysteryTag = null!;
	static readonly (Vector3 wide, Vector3 tall) MysteryAt = (new Vector3(-98, -38, -50), new Vector3(36, -8, -104));
	const float MysteryScale = 2.4f;
	Camera3D _camera = null!;
	DirectionalLight3D _sun = null!;
	ShaderMaterial _sky = null!;
	Gfx.PostChain _post = null!;
	float _clock;
	// The camera: where it is, and where it's easing to.
	float _yaw = SlantYaw, _pitch = SlantPitch, _dist = 116;
	Vector3 _focus = new(5, 0, 3);
	float _gYaw = SlantYaw, _gPitch = SlantPitch, _gDist = 116;
	Vector3 _gFocus = new(5, 0, 3);
	(float pitch, float dist, Vector3 focus) _home = (SlantPitch, 116, new Vector3(5, 0, 3));
	WorldIsles? _focused;
	bool _moved;
	// The HUD.
	Control _ui = null!, _sign = null!, _perch = null!, _beam = null!;
	PanelContainer _card = null!;
	Label _hint = null!, _title = null!;
	Tags _tags = null!;
	PanelContainer? _hintPill;
	TextureButton[] _discs = [];
	Control? _lantern;
	Sprite2D? _bloom;
	Shrine? _hover, _carded;
	// Pointer.
	bool _drag;
	float _dragMoved;
	Vector2 _last;
	bool _framed;
	readonly Dictionary<long, Vector2> _touches = [];

	LoadingCard? _loading;
	int _drawn;

	public override void _ExitTree()
	{
		Settings.Changed -= Graphics;
		Words.Changed -= Relabel;
		GetViewport().SizeChanged -= Resized;
	}

	/** The low graphics preset: half the stars, the ring's dust and each world's ambience (galaxy.ts lowFx). */
	static bool LowFx => Settings.Current.Graphics.Preset == "low";

	/** The player's graphics settings, here: how it's drawn, the look (a gentle tilt-shift at most), the sun's shadows. */
	void Graphics(Settings s)
	{
		Gfx.Quality.ApplyView(GetViewport(), s.Graphics);
		Gfx.Quality.ApplyLook(_post, s.Graphics, 1, 0.4f);
		_sun.ShadowEnabled = s.Graphics.Shadows != "off";
	}

	public override void _Ready()
	{
		// The loading card stays up over the first frames, while every shader compiles.
		_loading = LoadingCard.Show(this, Words.T("galaxy.title"));
		_loading.Stage(Words.T("load.galaxy"));
		Audio.Sound.Me?.SetWorld("constellation");
		BuildSky();
		var campaign = Driftlings.Levels.Campaign.CAMPAIGN3;
		var byWorld = new Dictionary<string, List<string>>();
		foreach (var lv in campaign)
		{
			var w = Ui.Menu.WorldOf(lv);
			if (!byWorld.TryGetValue(w, out var l)) byWorld[w] = l = [];
			l.Add(lv);
		}
		Build("meadow", new Vector3(-16, 0, 10), 7, byWorld);
		Build("crystal", new Vector3(-30, 6, -22), 11, byWorld);
		Build("cloud", new Vector3(4, 14, -40), 17, byWorld);
		Build("mushroom", new Vector3(28, 3, -8), 23, byWorld);
		Build("cove", new Vector3(30, -4, 28), 29, byWorld);
		// Scenery by the worlds: a castle village, a temple… and rock shards everywhere.
		_neighbours = Neighbours.Add(_worlds.Select(w => (w.Id, w.Group)), this, MathF.Atan2(MathF.Cos(SlantYaw), MathF.Sin(SlantYaw)));
		BuildMystery();
		if (Main.Args.GetValueOrDefault("life") != "0")
			_life = Life.Build(this, _worlds.Select(w => new Life.World(w.Id, w.Centre, w.Group, w.Shrines.Select(x => (x.Pos, x.Lit)).ToList(), Palettes[w.Id].Glow, Palettes[w.Id].Accent)).ToList(), _lifeSpots, LowFx);
		// A few Driftlings strolling round each open world's home island.
		if (Main.Args.GetValueOrDefault("strollers") != "0" && _worlds.Any(w => w.Open))
		{
			var kind = Actors.DriftlingView.Create(this, 0, null, 0);
			foreach (var w in _worlds)
				if (w.Open) w.Isles[0].g.AddChild(new Strollers(kind, w.Isles[0].g, w.HomeIsle, w.HomeAt, w.HomeSize));
		}
		// Threads between the worlds (dim until they open).
		for (var k = 0; k + 1 < _worlds.Count; k++)
			AddChild(Thread(_worlds[k].Shrines[^1].Pos, _worlds[k + 1].Shrines[0].Pos, "#c9b6ff", 0.35f, 5, 0.04f));
		// The logo's orbit: a ribbon of sparkle dust round the whole galaxy, a comet head sweeping it.
		var n = LowFx ? 700 : 1400;
		var ring = Motes.Make(new Motes.Set(n, (i, r) => new Vector3(i / (float)n * MathF.PI * 2, 62 + (r() - 0.5f) * 3.5f, (r() - 0.5f) * 1.6f), (0.25f, 0.7f), ["#b070ff", "#ff6ad8", "#5ae0ff", "#fff4dc"], Motes.Motion.Orbit, 1, 1, 0.9f, Seed: 77));
		var rm = (ShaderMaterial)ring.MaterialOverride;
		rm.SetShaderParameter("orbit_centre", new Vector3(-3, 4, -16));
		rm.SetShaderParameter("orbit_tilt", -0.08f);
		AddChild(ring);
		// Shooting stars now and then.
		foreach (var sd in new[] { 0.13f, 0.61f })
			AddChild(Motes.Make(new Motes.Set(40, (_, _) => Vector3.Zero, (2.4f, 4.5f), ["#fff8e8", "#5ae0ff"], Motes.Motion.Meteor, 1, 1, 1, Seed: (int)(3 + sd * 10), MeteorSeed: 3 + sd * 10)));
		_camera = new Camera3D { Fov = 38, Near = 0.1f, Far = 3000, Current = true };
		AddChild(_camera);
		LayClouds();
		if (Main.Args.GetValueOrDefault("shafts") != "0") Shafts(LowFx ? 4 : 7);
		BuildHud();
		Lens();
		// The window changing (an iPad turning): the HUD fits again and the view frames anew; words
		// follow the language.
		FitHud();
		GetViewport().SizeChanged += Resized;
		Words.Changed += Relabel;
		// (`--offer`: the first lesson's offer over the map, for captures.)
		if (Main.Args.ContainsKey("offer")) Teaching.LessonOffer.Show(this, Levels.Campaign.CAMPAIGN3[0]);
		if (Main.Args.ContainsKey("shot") || Main.Args.ContainsKey("clip")) AddChild(new Tools.Capture());
	}

	// ─── Sky, light, cloud sea ───

	void BuildSky()
	{
		_sky = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/galaxy/sky.gdshader") };
		var env = new Environment
		{
			BackgroundMode = Environment.BGMode.Sky,
			Sky = new Sky { SkyMaterial = _sky, ProcessMode = Sky.ProcessModeEnum.Realtime, RadianceSize = Sky.RadianceSizeEnum.Size256 },
			AmbientLightSource = Environment.AmbientSource.Sky,
			ReflectedLightSource = Environment.ReflectionSource.Sky,
			TonemapMode = Environment.ToneMapper.Linear,
		};
		_post = new Gfx.PostChain { Bloom = true, Tilt = 0.4f };
		AddChild(new WorldEnvironment { Environment = env, Compositor = new Compositor { CompositorEffects = [_post] } });
		_sun = new DirectionalLight3D { Position = new Vector3(-40, 60, 30), ShadowEnabled = true, DirectionalShadowMaxDistance = 260 };
		AddChild(_sun);
		_sun.LookAt(Vector3.Zero);
		Graphics(Settings.Current);
		Settings.Changed += Graphics;
		foreach (var s in Motes.Stars(0.9f, LowFx ? 350 : 700)) AddChild(s);
		DriftDay(0);
	}

	/** The slow day: the sky, sea and light drift between the golden sunset and a deeper rose one. */
	void DriftDay(float t)
	{
		var w = 0.5f - 0.5f * MathF.Cos(t / Day * MathF.PI * 2);
		Color L(string a, string b) => new Color(a).Lerp(new Color(b), w);
		for (var i = 0; i < 4; i++) _sky.SetShaderParameter($"sky{i}", L(SkyDay[i], SkyDusk[i]));
		// (The cloud sea is drawn by the sky: shaders/galaxy/sea.gdshaderinc.)
		for (var i = 0; i < 3; i++) _sky.SetShaderParameter($"sea{i}", L(SeaDay[i], SeaDusk[i]));
		_sun.LightColor = L("#ffc890", "#ffb47c");
		// The billows' colours (globals: a level sets its own world's when it opens).
		Vector3 G(string a, string b)
		{
			var c = L(a, b).SrgbToLinear();
			return new Vector3(c.R, c.G, c.B);
		}
		RenderingServer.GlobalShaderParameterSet(CloudBright, G("#fff2dc", "#ffeadc"));
		RenderingServer.GlobalShaderParameterSet(CloudLit, G("#ffc29a", "#ffbca4"));
		RenderingServer.GlobalShaderParameterSet(CloudShade, G("#7f62dc", "#8a6ae0"));
		var haze = L(SkyDay[0], SkyDusk[0]).Lerp(L("#f088bc", "#ee8cbc"), 0.55f).SrgbToLinear();
		RenderingServer.GlobalShaderParameterSet(Fog, new Vector3(haze.R, haze.G, haze.B));
		_shaftLook?.SetShaderParameter(Rim, L("#ffd08a", "#ffc488"));
		if (_cloudLook is { } cl)
		{
			cl.SetShaderParameter(LookTop, G("#fff2dc", "#ffeadc"));
			cl.SetShaderParameter(LookLit, G("#ffc29a", "#ffbca4"));
			cl.SetShaderParameter(LookMid, G("#f088bc", "#ee8cbc"));
			cl.SetShaderParameter(LookShade, G("#7f62dc", "#8a6ae0"));
			cl.SetShaderParameter(LookRim, G("#ffd08a", "#ffc488"));
			cl.SetShaderParameter(LookHaze, new Vector3(haze.R, haze.G, haze.B));
		}
		_sun.LightEnergy = (2.9f + (2.6f - 2.9f) * w) / MathF.PI;
		var hemiK = (1.15f + (1.05f - 1.15f) * w) / MathF.PI;
		var hs = L("#ffd8c8", "#ffc8c0").SrgbToLinear();
		var hg = L("#7a5aa8", "#6c4aa4").SrgbToLinear();
		_sky.SetShaderParameter("hemi_sky", new Vector3(hs.R, hs.G, hs.B) * hemiK);
		_sky.SetShaderParameter("hemi_ground", new Vector3(hg.R, hg.G, hg.B) * hemiK);
	}

	// ─── Worlds ───

	static ShaderMaterial Shaded(string name) => new() { Shader = GD.Load<Shader>($"res://shaders/galaxy/{name}.gdshader") };

	static readonly Dictionary<string, StandardMaterial3D> Flats = [];
	/** A plain lit colour (one material per colour, shared), glowing a little if asked. */
	static StandardMaterial3D Flat(string hex, string? emissive = null, float k = 1)
	{
		var key = $"{hex}|{emissive}|{k}";
		if (Flats.TryGetValue(key, out var m)) return m;
		m = new StandardMaterial3D { AlbedoColor = new Color(hex), Roughness = 0.8f };
		if (emissive != null)
		{
			m.EmissionEnabled = true;
			m.Emission = new Color(emissive);
			m.EmissionEnergyMultiplier = k;
		}
		return Flats[key] = m;
	}

	/** A copy of a galaxy kit part with our own material (by the kit's material names, or one for all). */
	static Node3D Place(string part, Material mat, Vector3 at, float s = 1, float yaw = 0, Dictionary<string, Material>? byName = null)
	{
		var o = Kits.Part("galaxy", part) ?? new Node3D();
		void Walk(Node n)
		{
			if (n is MeshInstance3D mi && mi.Mesh != null)
				for (var i = 0; i < mi.Mesh.GetSurfaceCount(); i++)
				{
					var name = mi.Mesh.SurfaceGetMaterial(i)?.ResourceName ?? "";
					mi.SetSurfaceOverrideMaterial(i, byName != null && byName.TryGetValue(name, out var by) ? by : mat);
				}
			foreach (var c in n.GetChildren()) Walk(c);
		}
		Walk(o);
		o.Position = at;
		o.Scale = Vector3.One * s;
		o.Rotation = new Vector3(0, yaw, 0);
		return o;
	}

	void Build(string id, Vector3 centre, long seed, Dictionary<string, List<string>> byWorld)
	{
		var p = Palettes[id];
		var dustSeed = (int)seed * 31;
		float R() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var group = new Node3D { Name = id, Position = centre };
		AddChild(group);
		var isle = Shaded("isle");
		isle.SetShaderParameter("rock", new Color(p.Rock));
		isle.SetShaderParameter("top", new Color(p.Top));
		var rootMat = Flat("#6b4a2e");
		var own = byWorld.GetValueOrDefault(id) ?? [];
		var count = Math.Max(8, own.Count);
		var spots = new List<Vector3>();
		for (var k = 0; k < count; k++)
		{
			var a = k / (float)count * MathF.PI * 2 + R() * 0.4f;
			var d = k == 0 ? 0 : 10.5f + R() * 5 + (count > 8 ? k % 2 * 2.5f : 0);
			var y = (R() - 0.5f) * 4 + (k == 0 ? 0 : 1);
			spots.Add(new Vector3(MathF.Cos(a) * d, y, MathF.Sin(a) * d * 0.8f));
		}
		// Nudge islands apart until none overlap on screen from the resting angle.
		float cy = MathF.Cos(SlantYaw), sy = MathF.Sin(SlantYaw), cp = MathF.Cos(SlantPitch), sp = MathF.Sin(SlantPitch);
		(float u, float v) OnScreen(Vector3 s) => (s.X * cy - s.Z * sy, s.Y * cp - (s.X * sy + s.Z * cy) * sp);
		void Shift(int i, float du, float dv)
		{
			var deep = -dv / sp;
			var s = spots[i];
			s.X += du * cy + deep * sy;
			s.Z += -du * sy + deep * cy;
			spots[i] = s;
		}
		for (var pass = 0; pass < 40; pass++)
			for (var i = 0; i < count; i++)
				for (var j = i + 1; j < count; j++)
				{
					var gap = i == 0 ? 8.5f : 6;
					var (au, av) = OnScreen(spots[i]);
					var (bu, bv) = OnScreen(spots[j]);
					float du = bu - au, dv = (bv - av) / 0.7f;
					var dist = MathF.Sqrt(du * du + dv * dv);
					if (dist >= gap) continue;
					var push = (gap - dist) / 2 / MathF.Max(dist, 0.01f);
					if (i == 0) Shift(j, du * push * 2, dv * 0.7f * push * 2);
					else
					{
						Shift(i, -du * push, -dv * 0.7f * push);
						Shift(j, du * push, dv * 0.7f * push);
					}
				}
		var w = new WorldIsles { Id = id, Centre = centre, Group = group, Open = own.Count > 0 };
		var dust = new List<(Vector3 s, float size)>();
		var kitParts = Dress[id];
		var kit = Kits.Load(id);
		for (var k = 0; k < spots.Count; k++)
		{
			var s = spots[k];
			var holder = new Node3D();
			group.AddChild(holder);
			w.Isles.Add((holder, R() * 10));
			var v = k % 3;
			var size = k == 0 ? 1.7f : 0.75f + R() * 0.3f;
			var isleMesh = Place($"isle_{v}", isle, s, size, R() * 6);
			holder.AddChild(isleMesh);
			var top = s + new Vector3(0, 0.2f * size, 0);
			if (k == 0)
			{
				w.HomeAt = top;
				w.HomeSize = size;
				w.HomeIsle = isleMesh;
			}
			holder.AddChild(Place($"roots_{v}", rootMat, s, size));
			for (var j = 0; j < (k == 0 ? 14 : 6); j++) dust.Add((s, size));
			// Water pouring off a few meadow, cloud and cove islands.
			if (id is "meadow" or "cloud" or "cove" && k is 0 or 3 or 6)
			{
				var lip = s + new Vector3(0.4f * size, 0.05f * size, 1.55f * size);
				var fall = Fall(lip, 7 + R() * 3, 0.4f * size + 0.25f, id == "meadow" ? "#8fe0ff" : id == "cove" ? "#7ff0e4" : "#e8f4ff");
				holder.AddChild(fall);
				_falls.Add(fall);
				_sprays.Add((centre + lip - new Vector3(0, ((PlaneMesh)fall.Mesh).Size.Y * 0.55f, 0), 0.4f * size + 0.25f));
			}
			for (var j = 0; j < (k == 0 ? 5 : 2); j++)
			{
				var a = R() * MathF.PI * 2;
				var d = (0.8f + R() * 1.6f) * size;
				var at = top + new Vector3(MathF.Cos(a) * d, 0, MathF.Sin(a) * d);
				var kitName = kitParts.names[(k + j) % kitParts.names.Length];
				if (Kits.Part(id, kitName) is not { } fromKit) continue;
				fromKit.Position = at;
				fromKit.Rotation = new Vector3(0, R() * 6, 0);
				fromKit.Scale = Vector3.One * kitParts.scale * (0.8f + R() * 0.4f);
				if (kitName == "windmill_body" && Kits.Part(id, "windmill_blades") is { } blades)
				{
					blades.Position = kit.TryGetValue("windmill_hub", out var hub) ? hub.Position : new Vector3(0, 3.36f, 1.06f);
					fromKit.AddChild(blades);
					_spinners.Add(blades);
				}
				holder.AddChild(fromKit);
				// Smoke from a cottage's chimney; glints on the crystals (Galaxy/Life.cs).
				if (kitName == "cottage" && kit.TryGetValue("cottage_hub", out var chimney))
					_lifeSpots.Chimneys.Add((id, fromKit.Position + (chimney.Position * fromKit.Scale.X).Rotated(Vector3.Up, fromKit.Rotation.Y)));
				if (kitName.StartsWith("crystal_"))
				{
					var b = BoxOf(fromKit, holder.Position, []);
					_lifeSpots.Glints.Add((id, new Vector3(b.GetCenter().X, b.Position.Y + b.Size.Y * 0.7f, b.GetCenter().Z), MathF.Max(0.4f, b.Size.Y * 0.45f)));
				}
				if ((kitName.StartsWith("mushroom_house_") || kitName.StartsWith("beach_hut") || kitName is "lighthouse" or "cottage") && Kits.Part(id, kitName + "_window") is { } win)
				{
					win.Transform = fromKit.Transform;
					holder.AddChild(win);
				}
			}
			// Coral Cove's islands each cradle a little turquoise lagoon.
			if (id == "cove" && k % 3 != 2)
			{
				var r = (k == 0 ? 0.85f : 0.55f) * size;
				holder.AddChild(new MeshInstance3D { Mesh = new PlaneMesh { Size = new Vector2(r * 2, r * 2) }, MaterialOverride = Shaded("lagoon"), Position = top + new Vector3(-0.5f * size, 0.09f * size, 0.3f * size) });
			}
			// Crystal shards hover over the Crystal islands.
			if (id == "crystal")
				for (var j = 0; j < (k == 0 ? 2 : 1); j++)
				{
					if (Kits.Part(id, j % 2 == 1 ? "floating_shard_b" : "floating_shard_a") is not { } shard) break;
					var a = R() * MathF.PI * 2;
					var d = (1.1f + R() * 0.6f) * size;
					var y = 2.2f + R() * 1.6f;
					shard.Position = top + new Vector3(MathF.Cos(a) * d, y, MathF.Sin(a) * d);
					shard.Rotation = new Vector3(0, R() * 6, 0);
					shard.Scale = Vector3.One * (0.45f + R() * 0.2f);
					holder.AddChild(shard);
				}
			if (k == 0 && id == "cloud") holder.AddChild(Place("spire", Flat("#f6f1e8", "#a88fe0", 0.15f), top + new Vector3(2.2f, 0, 0), 1.6f));
			// The level's shrine on the island's top.
			var sh = top + new Vector3(k == 0 ? 1.4f : 0, 0, 0);
			var levelName = k < own.Count ? own[k] : null;
			var lit = levelName != null && Progress.Unlocked(own, levelName);
			holder.AddChild(Place("shrine", Flat(lit ? "#d8cdb9" : "#a39d92"), sh, 1.2f, 0, new() { ["roof"] = Flat(lit ? "#8a5a3c" : "#6d6470") }));
			var lm = Shaded("lantern");
			lm.SetShaderParameter("tint", new Color(lit ? p.Glow : "#5b5566"));
			lm.SetShaderParameter("lit", lit);
			lm.SetShaderParameter("beat", (float)k);
			holder.AddChild(Place("shrine_light", lm, sh, 1.2f));
			if (lit)
			{
				// A warm glow round a lit lantern, breathing with it; a golden ring round the one to play next.
				var gm = Shaded("glow");
				gm.SetShaderParameter("tint", new Color(p.Glow));
				gm.SetShaderParameter("beat", (float)k);
				gm.RenderPriority = 5;
				holder.AddChild(new MeshInstance3D { Mesh = new QuadMesh { Size = new Vector2(4, 4) }, MaterialOverride = gm, Position = sh + new Vector3(0, 1.65f, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
				if ((levelName != null ? Progress.BestOf(levelName)?.Stars ?? 0 : 0) == 0)
				{
					var rm = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = new Color("#ffd27a") * 1.2f, BlendMode = BaseMaterial3D.BlendModeEnum.Add, RenderPriority = 5 };
					holder.AddChild(new MeshInstance3D { Mesh = new TorusMesh { InnerRadius = 1.43f, OuterRadius = 1.57f, Rings = 48, RingSegments = 6 }, MaterialOverride = rm, Position = sh + new Vector3(0, 0.1f, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
				}
			}
			var shrine = new Shrine { World = id, Slot = k, Level = levelName, Pos = sh + centre + new Vector3(0, 1.3f, 0), Lit = lit };
			w.Shrines.Add(shrine);
			_shrines.Add(shrine);
			// The island's outline: all of it but the water pouring off (that fades into the haze).
			var box = BoxOf(holder, centre, _falls);
			w.Outline.Add(Corners(box));
			var rock = BoxOf(isleMesh, centre + holder.Position, []);
			w.Rocks.Add(new Clouds.Isle(rock.GetCenter().X, rock.GetCenter().Z, MathF.Max(rock.Size.X, rock.Size.Z) / 2, top.Y + centre.Y, box.Position.Y));
		}
		// Golden threads from each shrine to the next.
		for (var k = 0; k + 1 < w.Shrines.Count; k++)
		{
			var a = w.Shrines[k].Pos - centre + new Vector3(0, 0.6f, 0);
			var b = w.Shrines[k + 1].Pos - centre + new Vector3(0, 0.6f, 0);
			var lit = w.Shrines[k + 1].Lit;
			group.AddChild(Thread(a, b, lit ? "#ffd27a" : "#b9b0d6", lit ? 1.3f : 0.55f, 2.5f, lit ? 0.11f : 0.07f));
		}
		// The dust off every island's roots, in the world's glow.
		group.AddChild(Motes.Make(new Motes.Set(dust.Count, (i, r) =>
		{
			var (s, size) = dust[i];
			return new Vector3(s.X + (r() - 0.5f) * 2.4f * size, s.Y - 1.2f * size, s.Z + (r() - 0.5f) * 2 * size);
		}, (0.12f, 0.26f), [p.Glow, p.Accent, "#fff4dc"], Motes.Motion.Fall, 1.4f, 7, 0.8f, Seed: dustSeed)));
		Ambience(id, group, p);
		_worlds.Add(w);
	}

	void BuildMystery()
	{
		_mystery = new Node3D { Name = "Mystery", Position = MysteryAt.wide };
		AddChild(_mystery);
		var stone = Shaded("mystery");
		var castle = Place("castle", stone, Vector3.Zero, MysteryScale);
		_mystery.AddChild(castle);
		_mysteryOutline = Corners(BoxOf(castle, MysteryAt.wide, []));
		var vm = Shaded("vortex");
		vm.RenderPriority = 4;
		_vortex = new MeshInstance3D { Mesh = new QuadMesh { Size = new Vector2(70, 70) }, MaterialOverride = vm, Position = new Vector3(0, 2, -11), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		_mystery.AddChild(_vortex);
	}

	/** Moves the mystery (and its outline) to the edge with room for it: left on a wide window, far right on a tall one. */
	void PlaceMystery(bool tall)
	{
		var to = tall ? MysteryAt.tall : MysteryAt.wide;
		var by = to - _mystery.Position;
		for (var i = 0; i < _mysteryOutline.Length; i++) _mysteryOutline[i] += by;
		_mystery.Position = to;
	}

	/** What floats round each world (half as much on the low preset), and the glow it spills on the clouds. */
	static void Ambience(string id, Node3D group, Palette p)
	{
		Func<int, Func<float>, Vector3> CloudAt(float rx, float y0, float y1) => (_, r) =>
		{
			var a = r() * MathF.PI * 2;
			var d = MathF.Sqrt(r()) * rx;
			return new Vector3(MathF.Cos(a) * d, y0 + r() * (y1 - y0), MathF.Sin(a) * d * 0.8f);
		};
		var k = LowFx ? 0.5f : 1;
		void A(Motes.Set s) => group.AddChild(Motes.Make(s with { Count = (int)MathF.Round(s.Count * k) }));
		// The world's light on the clouds: a soft glow under it, breathing slowly (atmosphere.ts aura).
		var aura = Shaded("aura");
		aura.SetShaderParameter("tint", new Color(p.Glow));
		aura.SetShaderParameter("strength", id is "mushroom" or "crystal" ? 0.35f : 0.2f);
		aura.RenderPriority = 6;
		group.AddChild(new MeshInstance3D { Name = "Aura", Mesh = new QuadMesh { Size = new Vector2(40, 40) }, MaterialOverride = aura, Position = new Vector3(0, -5, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		switch (id)
		{
			case "meadow":
				A(new(90, CloudAt(17, -1, 7), (0.22f, 0.4f), ["#ffd27a", "#fff0a0", "#ffb84a"], Motes.Motion.Wander, 0.8f, 1.2f, Seed: 41));
				A(new(40, CloudAt(16, 0, 6), (0.1f, 0.18f), ["#fffbe8", "#f8ffd0"], Motes.Motion.Drift, 1, 3, 0.7f, Seed: 42));
				break;
			case "crystal":
				A(new(110, CloudAt(17, -3, 9), (0.3f, 0.7f), [p.Accent, p.Glow, "#e8fbff"], Motes.Motion.Sparkle, 1.3f, 1, Flare: true, Seed: 43));
				break;
			case "cloud":
				A(new(50, CloudAt(18, -1, 9), (0.8f, 1.8f), ["#ffffff", "#f4ecff"], Motes.Motion.Drift, 0.9f, 5, 0.35f, Seed: 44));
				A(new(40, CloudAt(16, 0, 8), (0.2f, 0.4f), ["#ffe6a8", p.Accent], Motes.Motion.Sparkle, 1, 1, Flare: true, Seed: 45));
				break;
			case "mushroom":
				A(new(140, CloudAt(17, -3, 4), (0.16f, 0.34f), [p.Accent, p.Glow, "#9ffff0"], Motes.Motion.Rise, 1.2f, 9, Seed: 46));
				break;
			case "cove":
				A(new(90, CloudAt(17, -1, 5), (0.16f, 0.32f), [p.Accent, "#bffff6", "#fff4dc"], Motes.Motion.Sparkle, 1.1f, 1, Flare: true, Seed: 47));
				A(new(50, CloudAt(16, 0, 7), (0.2f, 0.36f), [p.Glow, "#ffb08a"], Motes.Motion.Wander, 0.7f, 1.4f, Seed: 48));
				break;
		}
	}

	static Aabb BoxOf(Node3D holder, Vector3 offset, List<Node3D> skip)
	{
		Aabb? box = null;
		void Walk(Node n, Transform3D t)
		{
			if (n is Node3D sk && skip.Contains(sk)) return;
			var here = n is Node3D n3 ? t * n3.Transform : t;
			if (n is MeshInstance3D mi && mi.Mesh != null)
			{
				var b = here * mi.Mesh.GetAabb();
				box = box is { } a ? a.Merge(b) : b;
			}
			foreach (var c in n.GetChildren()) Walk(c, here);
		}
		Walk(holder, new Transform3D(Basis.Identity, offset));
		return box ?? new Aabb(offset, Vector3.Zero);
	}

	static Vector3[] Corners(Aabb b)
	{
		var o = new Vector3[8];
		for (var i = 0; i < 8; i++) o[i] = new Vector3((i & 1) != 0 ? b.End.X : b.Position.X, (i & 2) != 0 ? b.End.Y : b.Position.Y, (i & 4) != 0 ? b.End.Z : b.Position.Z);
		return o;
	}

	static MeshInstance3D Fall(Vector3 top, float height, float width, string hex)
	{
		var m = Shaded("fall");
		m.SetShaderParameter("tint", new Color(hex));
		m.RenderPriority = 4;
		var mesh = new PlaneMesh { Size = new Vector2(width, height), Orientation = PlaneMesh.OrientationEnum.Z, CenterOffset = new Vector3(0, -height / 2, 0) };
		return new MeshInstance3D { Mesh = mesh, MaterialOverride = m, Position = top, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
	}

	static MeshInstance3D Thread(Vector3 a, Vector3 b, string hex, float strength, float lift, float radius)
	{
		var mid = a.Lerp(b, 0.5f) + new Vector3(0, lift + a.DistanceTo(b) * 0.08f, 0);
		var curve = new CatmullRom([a, mid, b]);
		var pts = new List<Vector3>();
		for (var i = 0; i <= 48; i++) pts.Add(curve.PointAt(i / 48f));
		var len = a.DistanceTo(b);
		var m = Shaded("thread");
		m.SetShaderParameter("tint", new Color(hex));
		m.SetShaderParameter("strength", strength);
		m.SetShaderParameter("len", len);
		m.SetShaderParameter("beads", MathF.Max(1, MathF.Round(len / 10)));
		m.RenderPriority = 5;
		return new MeshInstance3D { Mesh = Shapes.Tube(pts, 48, radius, 6), MaterialOverride = m, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
	}

	/** Shafts of sun slanting down through the gaps in the clouds, from high over the open sky between the worlds. */
	void Shafts(int n)
	{
		var down = -new Vector3(-40, 60, 30).Normalized();
		long seed = 61;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var middle = new Vector3(-3, 0, -6);
		var tops = new List<(Vector3 at, float width)>();
		for (var tries = 0; tops.Count < n && tries < 300; tries++)
		{
			float a = Rnd() * MathF.PI * 2, d = 10 + Rnd() * 70;
			var at = new Vector3(middle.X + MathF.Cos(a) * d, 34 + Rnd() * 12, middle.Z + MathF.Sin(a) * d);
			// Its foot (where it meets the cloud sea) clear of every world's middle.
			var foot = at + down * 60;
			if (_worlds.Any(w => new Vector2(w.Centre.X - foot.X, w.Centre.Z - foot.Z).Length() < 12)) continue;
			if (tops.Any(o => o.at.DistanceTo(at) < 18)) continue;
			tops.Add((at, 3 + Rnd() * 3.5f));
		}
		var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = new QuadMesh { Size = Vector2.One, SubdivideDepth = 5 }, InstanceCount = tops.Count };
		for (var i = 0; i < tops.Count; i++) mm.SetInstanceTransform(i, new Transform3D(new Basis(new Vector3(tops[i].width, 0, 0), Vector3.Zero, Vector3.Zero), tops[i].at));
		_shaftLook = Shaded("shaft");
		_shaftLook.SetShaderParameter("down", down);
		_shaftLook.RenderPriority = 6;
		AddChild(new MultiMeshInstance3D { Name = "Shafts", Multimesh = mm, MaterialOverride = _shaftLook, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)) });
	}

	/** The clouds: round the islands' feet, under each world, a cloud sea (Galaxy/Clouds.cs). */
	async void LayClouds()
	{
		if (Main.Args.GetValueOrDefault("clouds") == "0") return;
		var mystery = (wide: new Vector3(-98, -38, -50), tall: new Vector3(36, -8, -104));
		var eye = (wide: new Vector3(38, 46, 110), tall: new Vector3(26, 51, 75));
		var beds = _worlds.Select(w => new Clouds.WorldBed(w.Centre, w.Rocks, w.Id == "cloud" ? 2 : 1)).ToList();
		// The neighbours rise out of the clouds too.
		if (_neighbours.Count > 0)
			beds.Add(new Clouds.WorldBed(Vector3.Zero, _neighbours.Select(b => new Clouds.Isle(b.GetCenter().X, b.GetCenter().Z, MathF.Max(b.Size.X, b.Size.Z) / 2, b.Position.Y + b.Size.Y * 0.45f, b.Position.Y)).ToList()));
		var low = LowFx;
		var billows = Clouds.Lay(beds, _sprays, new Vector3(-3, 0, -16), [new(eye.wide, mystery.wide, 30), new(eye.tall, mystery.tall, 30)], low);
		var atlas = await Billows.Atlas(this);
		if (!IsInsideTree()) return;
		_clouds = new Billows(atlas, "Clouds");
		var m = (ShaderMaterial)_clouds.MaterialOverride;
		m.SetShaderParameter("far_k", new Vector3(120, 300, 0.5f));
		m.SetShaderParameter("near_k", new Vector2(4, 16));
		m.SetShaderParameter("lift", 0f);
		// The galaxy's cloud sea is crisp cumulus in its own sunset colours, soft where it meets an island.
		m.SetShaderParameter("feather", 0f);
		m.SetShaderParameter("own_look", true);
		m.SetShaderParameter("soft", true);
		_cloudLook = m;
		DriftDay(_clock);
		AddChild(_clouds);
		_clouds.Reset(billows);
		// Wisps of mist streaming past the camera as it flies.
		var n = low ? 6 : 12;
		long seed = 91;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = new QuadMesh { Size = Vector2.One }, InstanceCount = n };
		for (var i = 0; i < n; i++)
		{
			float x = Rnd() * 46, y = Rnd() * 23, z = Rnd() * 46, tile = MathF.Floor(Rnd() * 32);
			mm.SetInstanceTransform(i, new Transform3D(new Basis(new Vector3(tile, 0, 0), Vector3.Zero, Vector3.Zero), new Vector3(x, y, z)));
		}
		_wispLook = Shaded("wisp");
		_wispLook.SetShaderParameter("shapes", atlas);
		_wispLook.RenderPriority = 6;
		_wisps = new MultiMeshInstance3D { Name = "Wisps", Multimesh = mm, MaterialOverride = _wispLook, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f)) };
		AddChild(_wisps);
	}

	// ─── HUD ───

	void BuildHud()
	{
		// (`--clean`: footage for the website, without the HUD.)
		var layer = new CanvasLayer { Layer = 4, Visible = !Main.Args.ContainsKey("clean") };
		AddChild(layer);
		_ui = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
		_ui.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		layer.AddChild(_ui);
		var beam = new NinePatchRect { Texture = UiKit.Sprite("beam", 62f / 190f), PatchMarginLeft = 32, PatchMarginRight = 32, MouseFilter = Control.MouseFilterEnum.Ignore };
		beam.SetAnchorsPreset(Control.LayoutPreset.TopWide);
		beam.OffsetTop = -18;
		beam.OffsetBottom = 44;
		_ui.AddChild(beam);
		_beam = beam;
		var signBox = UiKit.Sign(24, 12);
		(signBox.ContentMarginTop, signBox.ContentMarginRight) = (20, 26);
		var sign = UiKit.Panel(signBox);
		sign.Position = new Vector2(64, 40);
		var title = _title = UiKit.Text(Words.T("galaxy.title"), 32, UiKit.InkStrong, "title", 600);
		sign.AddChild(title);
		_ui.AddChild(sign);
		_sign = sign;
		// Flowers tucked under its corner, a sprig over the other (sprites, so the panel leaves them be).
		var bloom = new Sprite2D { Texture = UiKit.Sprite("bloom", 0.5f), ZIndex = 1 };
		bloom.Scale = Vector2.One * (96f / bloom.Texture.GetWidth());
		var sprig = new Sprite2D { Texture = UiKit.Sprite("sprig", 0.5f), ZIndex = 1, RotationDegrees = -16 };
		sprig.Scale = Vector2.One * (56f / sprig.Texture.GetWidth());
		sign.AddChild(bloom);
		sign.AddChild(sprig);
		void Tuck()
		{
			bloom.Position = new Vector2((Narrow ? -36 : -58) + 48, sign.Size.Y + 52 - 96 / 1.42f / 2);
			sprig.Position = new Vector2(sign.Size.X + 42 - 28, 4 + 56 / 1.6f / 2);
		}
		sign.Resized += Tuck;
		Tuck();
		_bloom = bloom;
		// The log runs on 44 px past the discs at each end, and the ropes are tied round those bare ends.
		var perchBox = UiKit.Shelf(44, 8);
		(perchBox.ContentMarginTop, perchBox.ContentMarginBottom) = (6, 14);
		var perch = UiKit.Panel(perchBox);
		perch.SetAnchorsPreset(Control.LayoutPreset.TopRight);
		perch.GrowHorizontal = Control.GrowDirection.Begin;
		perch.OffsetRight = -64;
		perch.OffsetTop = 110;
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 8);
		perch.AddChild(row);
		var set = UiKit.Disc("cream", "gear", 76);
		set.TooltipText = Words.T("galaxy.settings");
		set.Pressed += () => SettingsBoard.Open(this);
		var all = UiKit.Disc("lilac", "planet", 76);
		all.TooltipText = Words.T("galaxy.all");
		all.Pressed += () => FlyTo(null);
		var home = UiKit.Disc("rose", "home", 76);
		home.TooltipText = Words.T("galaxy.home");
		home.Pressed += ToMenu;
		row.AddChild(set);
		row.AddChild(all);
		row.AddChild(home);
		_discs = [set, all, home];
		_ui.AddChild(perch);
		_perch = perch;
		// The sign and the perch hang from the beam on ropes; two lanterns hang from it too.
		Hang.On(sign, beam, "38,-38", "18", 18, 0.35f);
		Hang.On(perch, beam, "27,-27", "50%", 78, 0.3f, endKnot: true);
		_lantern = Hang.Lantern(_ui, beam, 16, 22, 44);
		Hang.Lantern(_ui, beam, -12, 128, 42);
		var labels = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
		labels.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		_ui.AddChild(labels);
		_ui.MoveChild(labels, 0);
		_tags = new Tags(labels, () => [beam.GetGlobalRect(), _sign.GetGlobalRect(), _perch.GetGlobalRect(), _hintPill is { Visible: true } hp ? hp.GetGlobalRect() : new Rect2()]);
		foreach (var w in _worlds)
		{
			var tag = UiKit.Panel(UiKit.Pill(w.Open ? WorldFelt.GetValueOrDefault(w.Id, "cream") : "stone", 48, 18, 4));
			w.Tag = tag;
			SayTag(w);
			tag.MouseFilter = Control.MouseFilterEnum.Stop;
			tag.MouseDefaultCursorShape = Control.CursorShape.PointingHand;
			var target = w;
			tag.GuiInput += e =>
			{
				if (e is InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) FlyTo(target);
			};
			var tied = w;
			_tags.Add(tag, below => tied.Group.Position + tied.Isles[0].g.Position + tied.HomeAt + new Vector3(0, (below ? -2.2f : 0.3f) * tied.HomeSize, 0));
		}
		_mysteryTag = UiKit.Panel(UiKit.Pill("lilac", 44, 18, 4));
		var q = UiKit.Text("???", 20, new Color("#ffffff"), "title", 600);
		q.AddThemeColorOverride("font_shadow_color", new Color(40 / 255f, 20 / 255f, 60 / 255f, 0.6f));
		q.AddThemeConstantOverride("shadow_offset_y", 1);
		q.HorizontalAlignment = HorizontalAlignment.Center;
		_mysteryTag.AddChild(q);
		_mysteryTag.TooltipText = Words.T("galaxy.mystery");
		_mysteryTag.MouseFilter = Control.MouseFilterEnum.Stop;
		_tags.Add(_mysteryTag, below => new Vector3(_mystery.Position.X, _mysteryOutline.Select(p => p.Y).Aggregate(below ? float.MaxValue : float.MinValue, (a, y) => below ? MathF.Min(a, y) : MathF.Max(a, y)), _mystery.Position.Z));
		_card = UiKit.Panel(UiKit.Nine("panel", new(92, 92), new(36, 36), new(16, 12)));
		_card.Visible = false;
		_card.MouseFilter = Control.MouseFilterEnum.Ignore;
		_ui.AddChild(_card);
		_hint = UiKit.Text(Words.T("galaxy.hint"), 15, UiKit.InkStrong, "body", 800);
		var hint = _hintPill = UiKit.Panel(UiKit.Pill("cream", 40, 18, 2));
		hint.AddChild(_hint);
		hint.SetAnchorsPreset(Control.LayoutPreset.CenterBottom);
		hint.GrowHorizontal = Control.GrowDirection.Both;
		hint.GrowVertical = Control.GrowDirection.Begin;
		hint.OffsetBottom = -12;
		hint.Visible = !Progress.HasSeen("tip:galaxy-nav");
		hint.MouseFilter = Control.MouseFilterEnum.Ignore;
		_ui.AddChild(hint);
	}

	/** A world's tag: its name, and its stars (or "coming soon"), in the player's language. */
	static void SayTag(WorldIsles w)
	{
		foreach (var c in w.Tag.GetChildren()) c.QueueFree();
		var v = new VBoxContainer();
		v.AddThemeConstantOverride("separation", -4);
		var light = !w.Open;
		var name = UiKit.Text(Words.T($"world.{w.Id}.name"), 20, light ? UiKit.InkStrong : new Color("#fffaf0"), "title", 600);
		if (!light)
		{
			name.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.55f));
			name.AddThemeConstantOverride("outline_size", 4);
		}
		name.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(name);
		var stars = w.Shrines.Sum(s => s.Level != null ? Progress.BestOf(s.Level)?.Stars ?? 0 : 0);
		var sub = UiKit.Text(w.Open ? Words.T("galaxy.stars", ("n", stars), ("max", w.Shrines.Count(s => s.Level != null) * 3)) : Words.T("galaxy.soon"), 13, light ? UiKit.Ink2 : new Color("#fffaf0"), "body", 800);
		sub.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(sub);
		w.Tag.AddChild(v);
	}

	/** Every word on the map again, in the language now in use (galaxy.ts sayGalaxy). */
	void Relabel()
	{
		_title.Text = Words.T("galaxy.title");
		(_discs[0].TooltipText, _discs[1].TooltipText, _discs[2].TooltipText) = (Words.T("galaxy.settings"), Words.T("galaxy.all"), Words.T("galaxy.home"));
		foreach (var w in _worlds) SayTag(w);
		_mysteryTag.TooltipText = Words.T("galaxy.mystery");
		_hint.Text = Words.T("galaxy.hint");
		// (The shrine card is made again for the next shrine pointed at.)
		_carded = null;
		_card.Visible = false;
		_tags.Measure();
	}

	void ShowCard(Shrine? s)
	{
		_card.Visible = s != null;
		if (s == null || s == _carded) return;
		_carded = s;
		foreach (var c in _card.GetChildren()) c.QueueFree();
		var v = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		v.AddThemeConstantOverride("separation", 2);
		_card.AddChild(v);
		var best = s.Level != null ? Progress.BestOf(s.Level) : null;
		var title = UiKit.Text(s.Level != null ? Words.LevelName(s.Level, s.Level) : Words.T("galaxy.unlit"), 22, UiKit.InkStrong, "title", 600);
		title.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(title);
		var total = _worlds.First(w => w.Id == s.World).Shrines.Count;
		var n = UiKit.Text(Words.T("galaxy.slot", ("world", Words.T($"world.{s.World}.name")), ("n", s.Slot + 1), ("total", total)), 13, UiKit.Ink2, "body", 800);
		n.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(n);
		var stars = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
		for (var i = 0; i < 3; i++)
			stars.AddChild(new TextureRect { Texture = GD.Load<Texture2D>(i < (best?.Stars ?? 0) ? "res://ui/star_on.png" : "res://ui/star_off.png"), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(30, 30) });
		v.AddChild(stars);
		if (best != null)
		{
			var b = UiKit.Text(Words.T("galaxy.best", ("score", Words.Num(best.Score)), ("n", best.Saved)), 13, UiKit.Ink2, "body", 800);
			b.HorizontalAlignment = HorizontalAlignment.Center;
			v.AddChild(b);
		}
		if (s.Level != null) ShrineBoard.Fill(v, s.Level);
		var go = UiKit.Text(s.Level == null ? Words.T("galaxy.soon") : s.Lit ? Words.T("galaxy.toPlay") : Words.T("galaxy.earn"), 14, s.Lit ? UiKit.Ok : UiKit.Ink2, "title", 600);
		go.HorizontalAlignment = HorizontalAlignment.Center;
		v.AddChild(go);
	}

	/** A narrow window (an upright tablet): smaller discs, the sign further left, the left lantern small at the edge. */
	bool Narrow => GetViewport().GetVisibleRect().Size.X <= 960;

	/** The window changed (a tablet turned): the HUD fits again, and the view frames anew. */
	void Resized()
	{
		FitHud();
		_tags.Measure();
		// (Once the HUD has laid itself out at the new size: the shot keeps clear of it.)
		if (_framed) CallDeferred(MethodName.FrameHome);
	}


	void FitHud()
	{
		var kd = Narrow ? 64f : 76f;
		foreach (var d in _discs) d.CustomMinimumSize = new Vector2(kd, kd);
		_perch.OffsetRight = Narrow ? -68 : -64;
		_perch.ResetSize();
		_sign.Position = new Vector2(Narrow ? 40 : 64, _sign.Position.Y);
		if (_lantern != null)
		{
			Hang.Slide(_lantern, Narrow ? 4 : 16);
		}
		_sign.EmitSignal(Control.SignalName.Resized);
	}

	/** Every island's box on screen, and whose it is (the tags keep off them). */
	List<Tags.Isle> IsleBoxes()
	{
		var o = new List<Tags.Isle>();
		foreach (var w in _worlds)
			foreach (var pts in w.Outline)
			{
				float l = float.MaxValue, t = float.MaxValue, r = float.MinValue, b = float.MinValue;
				var seen = true;
				foreach (var p0 in pts)
				{
					var p = p0 + new Vector3(0, w.Group.Position.Y - w.Centre.Y, 0);
					if (_camera.IsPositionBehind(p)) seen = false;
					var s = _camera.UnprojectPosition(p);
					l = MathF.Min(l, s.X);
					t = MathF.Min(t, s.Y);
					r = MathF.Max(r, s.X);
					b = MathF.Max(b, s.Y);
				}
				if (seen) o.Add(new Tags.Isle(new Rect2(l, t, r - l, b - t), w.Tag));
			}
		foreach (var (pts, owner) in _neighbours.Select(b => (Corners(b), (Control?)null)).Append((_mysteryOutline, _mysteryTag)))
		{
			float l = float.MaxValue, t = float.MaxValue, r = float.MinValue, b = float.MinValue;
			var seen = true;
			foreach (var p in pts)
			{
				if (_camera.IsPositionBehind(p)) seen = false;
				var sp = _camera.UnprojectPosition(p);
				l = MathF.Min(l, sp.X);
				t = MathF.Min(t, sp.Y);
				r = MathF.Max(r, sp.X);
				b = MathF.Max(b, sp.Y);
			}
			if (seen) o.Add(new Tags.Isle(new Rect2(l, t, r - l, b - t), owner));
		}
		return o;
	}

	// ─── Camera ───

	/** The lens: 38° on a wide window; a taller one widens it and looks further down. */
	void Lens()
	{
		var size = GetViewport().GetVisibleRect().Size;
		var a = size.X / size.Y;
		var half = MathF.Tan(Mathf.DegToRad(38 / 2f));
		var want = MathF.Max(half, half * 1.5f / a);
		_camera.Fov = Mathf.RadToDeg(2 * MathF.Atan(MathF.Min(want, MathF.Tan(Mathf.DegToRad(75 / 2f)))));
		_home.pitch = SlantPitch + (0.8f - SlantPitch) * Math.Clamp((1.5f / a - 1) / 2.25f, 0, 1);
	}

	static Transform3D OrbitAt(float yaw, float pitch, float dist, Vector3 focus)
	{
		var pos = new Vector3(focus.X + MathF.Sin(yaw) * MathF.Cos(pitch) * dist, focus.Y + MathF.Sin(pitch) * dist, focus.Z + MathF.Cos(yaw) * MathF.Cos(pitch) * dist);
		return Transform3D.Identity.Translated(pos).LookingAt(focus, Vector3.Up);
	}

	/**
	 * Frames a shot (galaxy/frame.ts): keeps its angle and finds the nearest distance, and the focus,
	 * at which everything to show is whole on screen inside the open sky (under the beam, clear of the
	 * sign and the buttons), as near the room's middle as they allow.
	 */
	(float dist, Vector3 focus) FrameShot(float yaw, float pitch, float startDist, Vector3 focus, List<Vector3[]> solids, float sway)
	{
		var size = GetViewport().GetVisibleRect().Size;
		float W = size.X, H = size.Y;
		var tanHalf = MathF.Tan(Mathf.DegToRad(_camera.Fov / 2));
		var aspect = W / H;
		var room = new Rect2(8, 50, W - 16, H - 50 - 6);
		var keepOut = new[] { _sign.GetGlobalRect().Grow(8), _perch.GetGlobalRect().Grow(8) };
		float[] yaws = sway > 0 ? [yaw - sway, yaw, yaw + sway] : [yaw];
		List<Rect2>? BoxesAt(float dist, Vector3 f)
		{
			var o = new List<Rect2>();
			foreach (var pts in solids)
			{
				float l = float.MaxValue, t = float.MaxValue, r = float.MinValue, b = float.MinValue;
				foreach (var y in yaws)
				{
					var cam = OrbitAt(y, pitch, dist, f);
					var inv = cam.AffineInverse();
					foreach (var p in pts)
					{
						var c = inv * p;
						if (c.Z > -0.1f) return null;
						float x = (c.X / (-c.Z * tanHalf * aspect) * 0.5f + 0.5f) * W, yy = (-c.Y / (-c.Z * tanHalf) * 0.5f + 0.5f) * H;
						l = MathF.Min(l, x);
						r = MathF.Max(r, x);
						t = MathF.Min(t, yy);
						b = MathF.Max(b, yy);
					}
				}
				o.Add(new Rect2(l, t, r - l, b - t));
			}
			return o;
		}
		Vector2? SlideFor(List<Rect2> boxes)
		{
			float l = float.MaxValue, t = float.MaxValue, r = float.MinValue, b = float.MinValue;
			foreach (var o in boxes)
			{
				l = MathF.Min(l, o.Position.X);
				t = MathF.Min(t, o.Position.Y);
				r = MathF.Max(r, o.End.X);
				b = MathF.Max(b, o.End.Y);
			}
			float x0 = room.Position.X - l, x1 = room.End.X - r, y0 = room.Position.Y - t, y1 = room.End.Y - b;
			if (x0 > x1 || y0 > y1) return null;
			float mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
			var tries = new List<(float x, float y, float d)>();
			for (var i = 0; i <= 10; i++)
				for (var j = 0; j <= 10; j++)
				{
					float x = x0 + (x1 - x0) * i / 10, y = y0 + (y1 - y0) * j / 10;
					tries.Add((x, y, MathF.Sqrt((x - mx) * (x - mx) + (y - my) * (y - my))));
				}
			foreach (var s in tries.OrderBy(s => s.d))
				if (boxes.All(o => keepOut.All(k => !new Rect2(o.Position + new Vector2(s.x, s.y), o.Size).Intersects(k)))) return new Vector2(s.x, s.y);
			return null;
		}
		var shotFocus = focus;
		var shotDist = startDist;
		for (var round = 0; round < 3; round++)
		{
			float lo = MathF.Log(16), hi = MathF.Log(600);
			var atFar = BoxesAt(600, shotFocus);
			if (atFar == null || SlideFor(atFar) is not { } farSlide) return (600, shotFocus);
			(float dist, Vector2 slide) best = (600, farSlide);
			for (var k = 0; k < 14; k++)
			{
				var mid = (lo + hi) / 2;
				var dist = MathF.Exp(mid);
				var boxes = BoxesAt(dist, shotFocus);
				if (boxes != null && SlideFor(boxes) is { } sl)
				{
					best = (dist, sl);
					hi = mid;
				}
				else lo = mid;
			}
			shotDist = best.dist;
			var cam = OrbitAt(yaw, pitch, shotDist, shotFocus);
			var px = 2 * shotDist * tanHalf / H;
			shotFocus += cam.Basis.X * (-best.slide.X * px) + cam.Basis.Y * (best.slide.Y * px);
			if (best.slide.Length() < 1) break;
		}
		return (shotDist, shotFocus);
	}

	void FrameHome()
	{
		Lens();
		var size = GetViewport().GetVisibleRect().Size;
		PlaceMystery(size.X / size.Y < 1);
		var solids = _worlds.SelectMany(w => w.Outline).Append(_mysteryOutline).Concat(_neighbours.Select(Corners)).ToList();
		var (dist, focus) = FrameShot(SlantYaw, _home.pitch, _home.dist, new Vector3(5, 0, 3), solids, 0.05f);
		_home = (_home.pitch, dist, focus);
		if (_focused != null) FlyTo(_focused);
		else if (!_moved)
		{
			_gPitch = _home.pitch;
			_gDist = _home.dist;
			_gFocus = _home.focus;
		}
	}

	void FlyTo(WorldIsles? w)
	{
		_focused = w;
		if (w != null && !Progress.HasSeen("tip:galaxy-nav"))
		{
			Progress.MarkSeen(["tip:galaxy-nav"]);
			_hintPill!.Visible = false;
		}
		if (w == null)
		{
			_moved = false;
			_gYaw = SlantYaw;
			_gPitch = _home.pitch;
			_gDist = _home.dist;
			_gFocus = _home.focus;
			return;
		}
		var (dist, focus) = FrameShot(_gYaw, 0.5f, 42, w.Centre + new Vector3(0, 1, 0), w.Outline, 0);
		_gPitch = 0.5f;
		_gDist = dist;
		_gFocus = focus;
	}

	void ToMenu() => GetTree().ChangeSceneToFile("res://scenes/menu.tscn");

	void Enter(string level)
	{
		// (Someone new, on the way into the first level: the first lesson is offered first, Teach/LessonOffer.cs.)
		if (Teaching.LessonOffer.Offer(this, level)) return;
		Main.Picked = level;
		Main.Args.Remove("level");
		GetTree().ChangeSceneToFile("res://scenes/main.tscn");
	}

	// ─── Input ───

	Shrine? PickShrine(Vector2 at)
	{
		var from = _camera.ProjectRayOrigin(at);
		var dir = _camera.ProjectRayNormal(at);
		Shrine? best = null;
		var bd = float.PositiveInfinity;
		foreach (var s in _shrines)
		{
			var w = _worlds.First(x => x.Id == s.World);
			var c = s.Pos - new Vector3(0, 0.3f, 0) + new Vector3(0, w.Group.Position.Y - w.Centre.Y, 0);
			var t = (c - from).Dot(dir);
			if (t < 0) continue;
			if ((from + dir * t).DistanceTo(c) < 1.4f && t < bd)
			{
				bd = t;
				best = s;
			}
		}
		return best;
	}

	void Click(Vector2 at)
	{
		if (PickShrine(at) is { } s)
		{
			Audio.Sound.Me?.Sfx("uiClick");
			if (s.Level != null && s.Lit) Enter(s.Level);
			else if (_focused?.Id != s.World) FlyTo(_worlds.First(w => w.Id == s.World));
			return;
		}
		// A click near a world's middle flies there.
		var from = _camera.ProjectRayOrigin(at);
		var dir = _camera.ProjectRayNormal(at);
		WorldIsles? best = null;
		var bd = float.PositiveInfinity;
		foreach (var w in _worlds)
		{
			var t = MathF.Max(0, (w.Centre - from).Dot(dir));
			var d = (from + dir * t).DistanceTo(w.Centre);
			if (d < 16 && d < bd)
			{
				bd = d;
				best = w;
			}
		}
		if (best != null) FlyTo(best);
	}

	public override void _UnhandledInput(InputEvent e)
	{
		var rot = Settings.Current.Controls.Camera.Rotate;
		switch (e)
		{
			case InputEventMouseButton { ButtonIndex: MouseButton.Left } b:
				if (b.Pressed)
				{
					_drag = true;
					_dragMoved = 0;
					_last = b.Position;
				}
				else
				{
					// (A finger wobbles more than a mouse: touches pretend to be the mouse, as emulation.)
					if (_drag && _dragMoved < (b.Device == InputEvent.DeviceIdEmulation ? 12 : 6)) Click(b.Position);
					_drag = false;
				}
				break;
			case InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.WheelUp or MouseButton.WheelDown } wb:
				_gDist = Math.Clamp(_gDist * MathF.Exp((wb.ButtonIndex == MouseButton.WheelUp ? -1 : 1) * 0.12f * Settings.Current.Controls.Camera.Zoom), 16, MathF.Max(170, _home.dist * 1.5f));
				_moved = true;
				break;
			case InputEventMouseMotion m when _drag && _touches.Count < 2:
				var d = m.Position - _last;
				_last = m.Position;
				_dragMoved += MathF.Abs(d.X) + MathF.Abs(d.Y);
				_gYaw -= d.X * 0.004f * rot;
				_gPitch = Math.Clamp(_gPitch + d.Y * 0.003f, 0.08f, 1.2f);
				if (_dragMoved > 6) _moved = true;
				break;
			case InputEventMagnifyGesture g:
				_gDist = Math.Clamp(_gDist / g.Factor, 16, MathF.Max(170, _home.dist * 1.5f));
				_moved = true;
				break;
			// A trackpad's two-finger scroll zooms, as the wheel does (in step with play's and Create's).
			case InputEventPanGesture pg when MathF.Abs(pg.Delta.Y) > 0:
				_gDist = Math.Clamp(_gDist * MathF.Exp(pg.Delta.Y * 0.024f * Settings.Current.Controls.Camera.Zoom), 16, MathF.Max(170, _home.dist * 1.5f));
				_moved = true;
				break;
			case InputEventScreenTouch t:
				if (t.Pressed) _touches[t.Index] = t.Position;
				else _touches.Remove(t.Index);
				break;
			case InputEventScreenDrag sd when _touches.Count >= 2:
				// Two fingers: pinch to come closer, twist to turn.
				var keys = _touches.Keys.ToList();
				var other = _touches[keys.First(k => k != sd.Index)];
				var before = _touches[sd.Index];
				var now = sd.Position;
				var k0 = (before - other).Length();
				var k1 = (now - other).Length();
				if (k0 > 1 && k1 > 1) _gDist = Math.Clamp(_gDist * k0 / k1, 16, MathF.Max(170, _home.dist * 1.5f));
				_gYaw += Mathf.AngleDifference((before - other).Angle(), (now - other).Angle()) * rot;
				// Both sliding up or down tilts (each finger moves the middle half as far).
				_gPitch = Math.Clamp(_gPitch + (now.Y - before.Y) / 2 * 0.003f, 0.08f, 1.2f);
				_touches[sd.Index] = now;
				_drag = false;
				_moved = true;
				break;
			case InputEventKey { Pressed: true, Keycode: Key.Escape }:
				if (_focused != null) FlyTo(null);
				else ToMenu();
				break;
		}
	}

	// ─── A frame ───

	static readonly StringName LifeClock = "life_clock", CavernClock = "cavern_clock";
	/** The first lesson's offer, while it's up over the map (Teach/LessonOffer.cs). */
	static readonly NodePath OfferPath = "LessonOffer";

	/** Whether a box on screen overlaps one of the HUD's pieces. */
	static bool Over(Rect2 box, Control piece) => piece.Visible && box.Intersects(piece.GetGlobalRect());

	public override void _Process(double delta)
	{
		var dt = MathF.Min((float)delta, 0.1f);
		var still = Settings.Current.Access.ReduceMotion;
		if (_loading != null && ++_drawn > 3)
		{
			_loading.Close();
			_loading = null;
		}
		if (!still) _clock += dt;
		RenderingServer.GlobalShaderParameterSet(LifeClock, _clock);
		// (The crystal kits' glow pulses on the caverns' clock.)
		RenderingServer.GlobalShaderParameterSet(CavernClock, _clock);
		if (!_framed)
		{
			_framed = true;
			FrameHome();
			if (Main.Args.TryGetValue("world", out var start) && _worlds.Find(w => w.Id == start) is { } there) FlyTo(there);
			(_yaw, _pitch, _dist, _focus) = (_gYaw, _gPitch, _gDist, _gFocus);
		}
		// At rest the overview sways a little round its angle; once turned, it drifts slowly on round.
		if (!_drag && _focused == null && !still)
		{
			if (_moved) _gYaw += dt * 0.012f;
			else _gYaw = SlantYaw + MathF.Sin(_clock * 0.05f) * 0.05f;
		}
		var k = 1 - MathF.Exp(-dt * 3.2f);
		_yaw += (_gYaw - _yaw) * k;
		_pitch += (_gPitch - _pitch) * k;
		_dist += (_gDist - _dist) * k;
		_focus = _focus.Lerp(_gFocus, k);
		_camera.GlobalTransform = OrbitAt(_yaw, _pitch, _dist, _focus);
		_clouds?.Step(_camera, _sun.GlobalPosition, _clock);
		// How much the camera is flying: the wisps rush by only then (none for reduced motion).
		var eye = _camera.GlobalPosition;
		var v = dt > 0 ? eye.DistanceTo(_lastEye) / dt : 0;
		_lastEye = eye;
		_flight += ((still ? 0 : Math.Clamp((v - 6) / 40, 0, 1)) - _flight) * (1 - MathF.Exp(-dt * 4));
		if (_wisps != null)
		{
			_wispLook!.SetShaderParameter(Flight, _flight);
			// (Drawn on the first frames too, so their shader compiles with everything else.)
			_wisps.Visible = ++_wispFrames < 4 || _flight > 0.01f;
		}
		DriftDay(_clock);
		for (var i = 0; i < _worlds.Count; i++)
		{
			var w = _worlds[i];
			w.Group.Position = w.Centre + new Vector3(0, MathF.Sin(_clock * 0.4f + i * 1.7f) * 0.35f, 0);
			if (!still)
				foreach (var (g, ph) in w.Isles) g.Position = new Vector3(0, MathF.Sin(_clock * BobSpeed + ph) * BobHeight, 0);
		}
		if (!still) foreach (var b in _spinners) b.RotateObjectLocal(Vector3.Back, dt * 0.5f);
		_mystery.Rotation = new Vector3(0, MathF.Sin(_clock * 0.05f) * 0.2f, 0);
		_life?.Update(_clock, still ? 0 : dt, still);
		_vortex.LookAt(_camera.GlobalPosition, Vector3.Up, true);
		// Waterfalls turn to face the camera (round their own upright).
		foreach (var f in _falls)
		{
			var wp = f.GlobalPosition;
			var c = _camera.GlobalPosition;
			f.GlobalRotation = new Vector3(0, MathF.Atan2(c.X - wp.X, c.Z - wp.Z), 0);
		}
		// The tags over the worlds; the card over the hovered shrine.
		foreach (var w in _worlds) w.Tag.Modulate = _focused == w ? new Color(1.1f, 1.08f, 1) : Colors.White;
		_tags.Place(_camera, IsleBoxes);
		var mouse = GetViewport().GetMousePosition();
		_hover = _drag && _dragMoved > 6 ? null : PickShrine(mouse);
		// (Under the first lesson's offer, the shrine's card keeps out of the way.)
		ShowCard(GetNodeOrNull(OfferPath) != null ? null : _hover);
		if (_hover != null && _card.Visible)
		{
			var p = _camera.UnprojectPosition(_hover.Pos + new Vector3(0, 1.4f, 0));
			var size = GetViewport().GetVisibleRect().Size;
			var hw = _card.Size.X / 2;
			var ch = _card.Size.Y;
			var x = Math.Clamp(p.X, hw + 8, size.X - hw - 8);
			// Over the shrine, whole on screen; never under the sign, the buttons or the beam: over
			// them, the card goes below the shrine instead (where there's room).
			var top = MathF.Max(p.Y - 22, ch + 8);
			var at = new Rect2(x - hw, top - ch, hw * 2, ch);
			if ((Over(at, _beam) || Over(at, _sign) || Over(at, _perch)) && p.Y + 30 + ch < size.Y - 8) at.Position = new Vector2(x - hw, p.Y + 30);
			_card.Position = at.Position;
		}
		Input.SetDefaultCursorShape(_hover != null ? (_hover.Lit ? Input.CursorShape.PointingHand : Input.CursorShape.Help) : _drag && _dragMoved > 6 ? Input.CursorShape.Drag : Input.CursorShape.Arrow);
	}
}
