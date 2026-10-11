using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The island's scenery (apps/game/src/v2/world/dressing.ts, decor.ts, themeDecor.ts): its trees,
 * rocks, the Meadow's scatter (boulders, hives, sheep, reeds, a windmill), grass and flowers.
 * Placement follows the web build's seeds and rules, so the same things stand in the same spots.
 */
public partial class Decor : Node3D
{
	readonly List<(Node3D crown, float seed)> _crowns = [];
	public Grass? Grass { get; private set; }
	/** What stands where (x, z, room), for whatever's placed next to keep clear of. */
	public readonly List<(string name, float x, float z, float r)> Placed = [];

	public WorldTheme Theme { get; private set; } = WorldTheme.Meadow;
	/** Where the wild flowers grow (butterflies sit on them), and the buds waiting along the way. */
	public readonly List<Vector3> FlowerSpots = [];
	public readonly List<(Vector3 p, float s, int kind)> BudSpots = [];
	Props.Movers? _movers;
	/** The Mushroom forest's village. */
	public Village? Village { get; private set; }
	/** The Cloud Sea's temple gardens and sky life. */
	public CloudGardens? Gardens { get; private set; }
	readonly List<StandardMaterial3D> _mushGlow = [];
	/** What the props offer the critters (perches, hives, chimneys, caps…), noted as they're placed. */
	public readonly Critters.Features Features = new();

	public static Decor Build(Node parent, LevelWorld w, WorldTheme theme, Vector3 sunDir, IReadOnlyList<Vector3> homes, IReadOnlyList<Vector3> portals)
	{
		var d = new Decor { Name = "Decor", Theme = theme };
		parent.AddChild(d);
		if (theme.Trees == TreeKind.Oak) d.Trees(w);
		else d.Bigs(w, theme);
		d.Rocks(w, theme);
		d.Mushrooms(w);
		var props = Props.OfLevel(w.Spec.Raw);
		// Ground the level's own props cover, for what's placed round them to keep clear of.
		var hand = new List<(float x, float z, float r)>();
		foreach (var p in props) hand.Add((p.X, p.Z, (Catalog.Of(p.Kit, p.Part)?.Reach ?? 1.2f) * p.Scale));
		// The Cloud Sea's temple gardens first (they need the most room), clear of what stands and
		// of the level's own props; the scatter and the homesteads keep clear of them.
		if (theme.Id == "cloud")
		{
			var around = new List<(float x, float z, float r)>(hand);
			foreach (var s in d.Placed) if (s.name == "rock") around.Add((s.x, s.z, s.r));
			if (CloudGardens.Build(d, w, Landmarks.Of(w.Level), around) is { } gardens)
			{
				d.Gardens = gardens;
				foreach (var g in gardens.Standing) d.Avoid.Add((g.x, g.z, g.r));
				foreach (var g in gardens.Standing) d.Features.Obstacles.Add(new(g.x, g.z, g.r));
			}
		}
		// The Mushroom forest's Driftlings live in villages: built before the grass, which keeps off
		// its ponds and tables, and before the scatter, which keeps off all of it. Its small life
		// (frogs, snails) gets little clearings in the grass too.
		var bare = new List<(float x, float z, float r, float k)>();
		ForestLife.Plan? life = null;
		if (theme.Id == "mushroom")
		{
			var marks = Landmarks.Of(w.Level);
			d.Village = Village.Build(d, w, marks, hand);
			var avoid = new List<(float x, float z, float r)>(d.Village?.Taken ?? []);
			avoid.AddRange(hand);
			life = ForestLife.PlanLife(w, d.Village?.FrogSpots ?? [], avoid);
			foreach (var b in d.Village?.Bare ?? []) bare.Add((b.x, b.z, b.r, 0));
			bare.AddRange(life.Clearings);
			d.Avoid.AddRange(d.Village?.Taken ?? []);
			foreach (var c in life.Clearings) d.Avoid.Add((c.x, c.z, c.r));
		}
		d.Avoid.AddRange(hand);
		// Signposts at the junctions, lantern posts at the ends: the scatter and the homesteads keep clear.
		if (Signposts.Build(d, w, theme, Gfx.Quality.Starting() != Gfx.Tier.Low) != null)
			foreach (var (x, _, z) in w.Scenery.Lanterns)
			{
				d.Avoid.Add(((float)x, (float)z, 0.7f));
				d.Placed.Add(("lantern_post", (float)x, (float)z, 0.5f));
			}
		d.Scatter(w, theme, homes, portals);
		if (d.Gardens != null) d.Placed.AddRange(d.Gardens.Standing);
		if (life != null) ForestLife.Build(d, w, life);
		if (props.Count > 0)
		{
			d.AddChild(Props.Place(props, w.GroundAt, (part, o) =>
			{
				var kit = Props.KitOf(props.Find(p => p.Part == part)?.Kit ?? "meadow") ?? "meadow";
				Vector3? hub = Kits.Load(kit).TryGetValue($"{part}_hub", out var h) ? h.Position : null;
				d.Features.Prop(part, o, o.Transform, hub);
			}));
			foreach (var p in props) d.Placed.Add((p.Part, p.X, p.Z, (PropRoom.TryGetValue(p.Part, out var r) ? r : 0.8f) * p.Scale));
		}
		// The Crystal Caverns lie in a grotto, and are lived in: clear of the rocks, the scatter and the
		// level's props; the homesteads keep clear of what they put down in turn.
		if (theme.Id == "crystal")
		{
			Grotto.Build(d, w);
			if (Caverns.Build(d, w, Landmarks.Of(w.Level), d.Placed) is { } caverns) d.Placed.AddRange(caverns.Own);
		}
		// Grass is scattered at the densest setting; the world says how much of it grows (and the
		// player's setting how much of that is drawn: Gfx/Quality.cs).
		d.Grass = Grass.Build(d, w, w.GrassPlan ?? PlanGrass(w), MathF.Min(1, theme.GrassK), sunDir, bare);
		d.Flowers(w, theme, d.Grass.Roots);
		d._movers = new Props.Movers(d);
		return d;
	}

	/** Ground a level's placed props cover (radius at scale 1), for the homesteads to keep clear of. */
	static readonly Dictionary<string, float> PropRoom = new()
	{
		["cottage"] = 2.7f, ["windmill_body"] = 2.4f, ["pine_a"] = 1.0f, ["pine_b"] = 1.2f, ["fence"] = 1.05f, ["picket_fence"] = 1.05f, ["lantern_post"] = 0.5f, ["boulder_a"] = 0.7f, ["boulder_b"] = 1.0f,
		["sheep"] = 0.6f, ["beehive_skep"] = 0.5f, ["beehive_box"] = 0.5f, ["well"] = 1.0f, ["garden_patch"] = 1.3f, ["washing_line"] = 1.55f,
		["crystal_spire"] = 1.6f, ["gem_arch"] = 2.3f, ["dwarf_door"] = 2.0f, ["miner_tent"] = 1.5f, ["light_fall"] = 1.6f, ["crystal_pool"] = 1.4f, ["campfire_kettle"] = 1.3f, ["lantern_line"] = 2.4f,
		["bat_roost"] = 1.3f, ["geode_open"] = 1.2f, ["ore_vein_rock"] = 1.0f, ["mossy_stalagmite"] = 0.9f, ["crate_stack"] = 0.9f, ["barrels"] = 0.8f, ["pickaxe_rack"] = 0.9f,
	};

	/** What stands where the level's trees go, per world (world/themeDecor.ts BIGS): "kit:part" for another kit's. */
	static readonly Dictionary<TreeKind, (string kit, string[] parts)> BigParts = new()
	{
		[TreeKind.Crystal] = ("crystal", ["crystal_giant", "caverns:crystal_spire", "crystal_giant", "stalagmite_b", "caverns:crystal_spire", "crystal_cluster_b"]),
		[TreeKind.Ruin] = ("cloud", ["blossom_tree", "arch", "topiary_cypress", "pillar", "blossom_tree", "sail", "pillar_broken_a"]),
		// The Mushroom forest's giants in a moonlit few colours.
		[TreeKind.Mushroom] = ("mushroom", ["toadstool_indigo", "giant_mushroom_b", "hollow_tree", "toadstool_trio", "giant_mushroom_a", "toadstool_indigo", "mushroom_house", "giant_mushroom_b"]),
		[TreeKind.Palm] = ("cove", ["palm_a", "palm_b", "palm_a", "palm_short", "palm_b"]),
	};

	/** The world's big props where the level's trees go: giant crystals, ruins, giant mushrooms, palms. */
	void Bigs(LevelWorld w, WorldTheme theme)
	{
		var (kit, parts) = BigParts[theme.Trees];
		var heights = new Dictionary<string, float>();
		var trees = w.Scenery.Trees;
		// A world with heroes: its tallest few stand full height, the rest smaller round them.
		var heroes = new HashSet<int>();
		if (theme.Heroes > 0)
		{
			var order = new List<int>();
			for (var i = 0; i < trees.Count; i++) order.Add(i);
			order.Sort((a, b) => trees[b].Height.CompareTo(trees[a].Height));
			for (var i = 0; i < Math.Min(theme.Heroes, order.Count); i++) heroes.Add(order[i]);
		}
		var group = new Node3D { Name = "Bigs" };
		AddChild(group);
		for (var i = 0; i < trees.Count; i++)
		{
			var t = trees[i];
			float x = (float)t.X, z = (float)t.Z;
			var h = (float)t.Height * (theme.Heroes == 0 || heroes.Contains(i) ? 1 : theme.Understory);
			var full = parts[t.Seed % parts.Length];
			var (k, name) = full.Contains(':') ? (full.Split(':')[0], full.Split(':')[1]) : (kit, full);
			var o = (k == kit ? Props.Assemble(k, name) : Kits.Part(k, name)) ?? Kits.Part(kit, parts[0]);
			if (o == null) continue;
			if (!heights.TryGetValue(full, out var nat)) heights[full] = nat = Kits.HeightOf(o);
			// Trees want 4.8–9.3 tall; the big props keep closer to their own size.
			var want = name == "mushroom_house" ? 3.6f : name.StartsWith("pillar") ? 3.5f : MathF.Min(h, nat * 1.5f);
			o.Scale = Vector3.One * MathF.Max(0.6f, want / nat);
			o.Position = new Vector3(x, w.GroundAt(x, z) - 0.1f, z);
			o.Rotation = new Vector3(0, (float)t.Rot, 0);
			group.AddChild(o);
			// (The giants aren't counted as standing, as on the web; the critters still perch on them.)
			Features.Prop(name, o, o.Transform);
		}
	}

	/** Mushroom clusters (world/decor.ts makeMushrooms): their cream gills glow as the light falls. */
	void Mushrooms(LevelWorld w)
	{
		var src = Kits.Load("mushrooms");
		string[] names = ["mush_a", "mush_b", "mush_c"];
		var at = new List<Transform3D>[] { [], [], [] };
		foreach (var m in w.Scenery.Mushrooms)
			for (var k = 0; k < m.Count; k++)
			{
				var a = k * 2.4f + (float)m.X;
				var r = 0.4f + k % 3 * 0.35f;
				float x = (float)m.X + MathF.Cos(a) * r, z = (float)m.Z + MathF.Sin(a) * r;
				var s = 1.4f + k % 4 * 0.35f;
				at[k % 3].Add(new Transform3D(new Basis(Vector3.Up, a).Scaled(Vector3.One * s), new Vector3(x, w.GroundAt(x, z) - 0.03f, z)));
				Features.Obstacles.Add(new(x, z, 0.45f));
			}
		for (var k = 0; k < 3; k++)
		{
			if (at[k].Count == 0 || !src.TryGetValue(names[k], out var proto)) continue;
			foreach (var (mesh, _, _) in Kits.MeshesOf(proto))
				for (var i = 0; i < mesh.GetSurfaceCount(); i++)
					if (mesh.SurfaceGetMaterial(i) is StandardMaterial3D sm && sm.ResourceName == "mush_cream" && !_mushGlow.Contains(sm))
					{
						sm.EmissionEnabled = true;
						sm.Emission = new Color("#ffd28a");
						_mushGlow.Add(sm);
					}
			AddChild(Kits.Instance(proto, at[k], true));
		}
		SetDay(1);
	}

	/** The light (0 dusk … 1 day): mushrooms glow as it gets dark (a night world's as the world says). */
	public void SetDay(float day)
	{
		var glow = Theme.Night ? Theme.MushroomGlow : MathF.Max((1 - day) * 1.6f, Theme.MushroomGlow);
		foreach (var m in _mushGlow) m.EmissionEnergyMultiplier = glow;
	}

	/** Where the grass grows: everywhere grassy but the brooks, shorter along the trails (plain C#, off the main thread). */
	public static Grass.Plan PlanGrass(LevelWorld w)
	{
		var brooks = new List<Vector3>();
		foreach (var b in w.Scenery.Brooks)
			foreach (var p in b) brooks.Add(new Vector3((float)p.X, (float)p.Y, (float)p.Z));
		var brookDist = LevelWorld.NearestOn(brooks);
		// Coral Cove: nothing grows where the tide can reach.
		var wet = TideWater.UnderWater(w.Level, w.GroundAt);
		bool Exclude(float x, float y, float z) => brookDist(x, z) < 1.5f || wet(x, y, z);
		float HeightScale(float x, float z) => Math.Clamp((w.TrailDist(x, z) - 0.6f) / 1.3f, 0, 1);
		return Grass.Scatter(w, Grass.Densest * float.Parse(Main.Args.GetValueOrDefault("grass", "1"), System.Globalization.CultureInfo.InvariantCulture), Exclude, HeightScale);
	}

	void Trees(LevelWorld w)
	{
		var src = Kits.Load("tree", true);
		var proto = new Node3D { Name = "tree" };
		foreach (var (_, p) in src) proto.AddChild(p.Duplicate());
		// Rich, dappled canopy and leaf cards (world/props.ts).
		var leaves = Stage.Mat("leaves");
		leaves.SetShaderParameter("emission_tint", new Vector3(1f, 0.578f, 0.144f) * 0.05f);
		Stage.Restyle(proto, (n, m) =>
		{
			if (n == "leaves")
			{
				leaves.SetShaderParameter("leaf_map", m.AlbedoTexture);
				return leaves;
			}
			if (n != "canopy") return null;
			var c = Stage.Mat("canopy");
			c.SetShaderParameter("tint", m.AlbedoColor);
			return c;
		});
		var treeH = Kits.HeightOf(proto);
		foreach (var t in w.Scenery.Trees)
		{
			float x = (float)t.X, z = (float)t.Z, h = (float)t.Height, rot = (float)t.Rot, seed = t.Seed;
			var tree = (Node3D)proto.Duplicate();
			tree.Position = new Vector3(x, w.GroundAt(x, z) - 0.15f, z);
			tree.Scale = Vector3.One * (h / treeH);
			tree.Rotation = new Vector3(0, rot, 0);
			AddChild(tree);
			Features.Tree(tree);
			foreach (var c in tree.GetChildren())
				if (c is Node3D n && (n.Name.ToString().StartsWith("canopy") || n.Name.ToString().StartsWith("leaves"))) _crowns.Add((n, seed));
		}
		// (The pattern never joins the scene, so nothing else would free it.)
		proto.Free();
	}

	void Rocks(LevelWorld w, WorldTheme theme)
	{
		var src = Kits.Load("rocks");
		var protos = new List<Node3D>(src.Values);
		if (protos.Count == 0) return;
		// Rocks take on the world's stone (a multiply tint on their materials).
		var tint = new Color(theme.RockTint);
		Material? Tinted(Material m)
		{
			if (theme.RockTint == "#ffffff" || m is not StandardMaterial3D sm) return null;
			var c = (StandardMaterial3D)sm.Duplicate();
			c.AlbedoColor = (sm.AlbedoColor.SrgbToLinear() * tint.SrgbToLinear()).LinearToSrgb();
			return c;
		}
		long rs = 7;
		float Rr() => (rs = rs * 16807 % 2147483647) / 2147483647f;
		var byKind = new Dictionary<int, List<Transform3D>>();
		foreach (var r in w.Scenery.Rocks)
		{
			float x = (float)r.X, z = (float)r.Z, sc = (float)r.Scale;
			var k = (int)MathF.Floor(Rr() * protos.Count);
			var rot = Rr() * 6.28f;
			if (!byKind.TryGetValue(k, out var l)) byKind[k] = l = [];
			l.Add(new Transform3D(Basis.FromEuler(new Vector3(0, rot, 0)).Scaled(Vector3.One * sc), new Vector3(x, w.GroundAt(x, z) - 0.08f, z)));
			Placed.Add(("rock", x, z, sc * 0.9f));
			Features.Obstacles.Add(new(x, z, 0.25f + sc * 0.5f));
		}
		foreach (var (k, at) in byKind) AddChild(Kits.Instance(protos[k], at, true, Tinted));
	}

	/**
	 * Props scattered off the paths, per world: which parts, how many per 100 m² of land, how far
	 * from any path. With `Reach`, the ground must be land and level (within `Flat`) that far round
	 * (a fairy ring, a log). With a clump, each gathers a few smaller parts round it. `Light`: some
	 * of them carry a lamp.
	 */
	sealed record Clump(string[] Parts, int N0, int N1, float S0, float S1);
	sealed record Rule(string Kit, string[] Parts, float Per100, float Clear, float S0, float S1, string? Light = null, float Reach = 0, float Flat = 0.8f, Clump? Clump = null);

	/** themeDecor.ts SCATTER (the Crystal Caverns scatter their own). */
	static readonly Dictionary<string, Rule[]> Rules = new()
	{
		["meadow"] =
		[
			new("meadow", ["boulder_a", "boulder_b"], 0.9f, 2.2f, 0.8f, 1.3f),
			new("meadow", ["beehive_skep", "beehive_box", "sheep", "sheep"], 0.35f, 2.6f, 0.9f, 1.1f),
			new("meadow", ["reeds", "stepping_stones"], 0.3f, 2, 0.9f, 1.2f),
			new("meadow", ["windmill_body"], 0.06f, 4, 1, 1),
		],
		["crystal"] = [],
		["cloud"] =
		[
			new("cloud", ["pillar_broken_a", "pillar_broken_b", "pillar", "nest_pillar"], 0.55f, 2.4f, 0.85f, 1.15f),
			new("cloud", ["cloud_bush", "flower_bed", "cloud_bush", "flower_pots", "planter_urn", "topiary_ball", "planter_box"], 1.2f, 1.7f, 0.85f, 1.2f),
			new("cloud", ["blossom_tree", "topiary_cypress", "blossom_tree", "hedge"], 0.4f, 2.4f, 0.85f, 1.2f),
			new("cloud", ["banner", "bird_nest", "kite_post", "sundial"], 0.25f, 2.2f, 0.9f, 1.1f),
			new("cloud", ["steps", "marble_stairs", "rune_pedestal", "mosaic_floor"], 0.15f, 2.6f, 1, 1),
		],
		// A calm night forest: a few fallen logs and old trunks, the undergrowth in little clumps.
		["mushroom"] =
		[
			new("mushroom", ["fairy_ring"], 0.04f, 3, 0.9f, 1.1f, Reach: 1.6f, Flat: 0.35f),
			new("mushroom", ["mossy_log", "shelf_trunk", "moss_curtain", "mossy_log"], 0.25f, 2.6f, 0.85f, 1.1f, Reach: 1.4f, Flat: 0.5f),
			new("mushroom", ["moss_rock", "shelf_fungi", "moss_rock", "glow_plants"], 0.35f, 2.3f, 0.85f, 1.15f,
				Clump: new(["cap_cluster", "puffballs", "cap_cluster", "glow_flowers", "puffballs", "coral_fungi"], 2, 3, 0.85f, 1.2f)),
			new("mushroom", ["lantern_string"], 0.1f, 3.4f, 1, 1, Light: "#ffb45a"),
			new("mushroom", ["spirit_post", "firefly_jar"], 0.08f, 2.4f, 1, 1.15f),
		],
		["cove"] =
		[
			new("cove", ["dune_grass", "dune_grass", "shells", "driftwood", "dune_grass"], 1.5f, 1.6f, 0.85f, 1.25f),
			new("cove", ["coral_a", "coral_b", "coral_c", "tidepool_rocks", "starfish", "crab"], 0.7f, 1.8f, 0.8f, 1.2f),
			new("cove", ["palm_short", "parasol", "sandcastle", "rowboat"], 0.3f, 2.4f, 0.9f, 1.1f),
			new("cove", ["tiki_lantern"], 0.22f, 2, 1, 1, Light: "#ffb45a"),
		],
	};

	/** Spots the world's own dressing keeps for itself (a village, the gardens): the scatter keeps clear. */
	public readonly List<(float x, float z, float r)> Avoid = [];

	void Scatter(LevelWorld w, WorldTheme theme, IReadOnlyList<Vector3> homes, IReadOnlyList<Vector3> portals)
	{
		var rules = Rules[theme.Id];
		if (rules.Length == 0) return;
		var isl = w.Scenery.Island;
		float cx = (float)isl.Cx, cz = (float)isl.Cz, rx = (float)isl.Rx, rz = (float)isl.Rz;
		var area = MathF.PI * rx * rz;
		long seed = (long)MathF.Round(cx * 131 + cz * 71) + 7;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var placed = new List<(float x, float z, float r)>(Avoid);
		foreach (var h in homes) placed.Add((h.X, h.Z, 4));
		foreach (var e in portals) placed.Add((e.X, e.Z, 2.6f));
		float? Fits(Rule s, float x, float z, float clear, float room)
		{
			if (!w.OnLand(x, z)) return null;
			if (w.TrailDist(x, z) < clear) return null;
			foreach (var p in placed) if (MathF.Sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)) < p.r + room) return null;
			var h = w.HeightAt(x, z);
			foreach (var (dx, dz) in new[] { (1.2f, 0f), (-1.2f, 0f), (0f, 1.2f), (0f, -1.2f) })
				if (MathF.Abs(w.HeightAt(x + dx, z + dz) - h) > 0.8f || float.IsNaN(w.HeightAt(x + dx, z + dz))) return null;
			if (s.Reach > 0)
			{
				float r = s.Reach, rd = r * 0.7f;
				// Clear of the giants' roots too.
				foreach (var t in w.Scenery.Trees) if (MathF.Sqrt(((float)t.X - x) * ((float)t.X - x) + ((float)t.Z - z) * ((float)t.Z - z)) < r + 1.6f) return null;
				foreach (var (dx, dz) in new[] { (r, 0f), (-r, 0f), (0f, r), (0f, -r), (rd, rd), (-rd, rd), (rd, -rd), (-rd, -rd) })
					if (!w.OnLand(x + dx, z + dz) || MathF.Abs(w.HeightAt(x + dx, z + dz) - h) > s.Flat) return null;
			}
			return h;
		}
		// Still parts batch by name; parts that move (a windmill's sails) stand on their own.
		var still = new Dictionary<(string kit, string part), List<Transform3D>>();
		void Put(string kit, string name, Transform3D t)
		{
			if (!still.TryGetValue((kit, name), out var l)) still[(kit, name)] = l = [];
			l.Add(t);
		}
		var lights = 0;
		foreach (var s in rules)
		{
			var want = Math.Max(s.Parts.Length > 3 ? 2 : 0, (int)MathF.Round(area / 100 * s.Per100));
			for (int k = 0, tries = 0; k < want && tries < want * 60; tries++)
			{
				float x = cx + (Rnd() * 2 - 1) * rx, z = cz + (Rnd() * 2 - 1) * rz;
				if (Fits(s, x, z, s.Clear, s.Clear * 0.6f) is not { } h) continue;
				var name = s.Parts[(int)MathF.Floor(Rnd() * s.Parts.Length)];
				if (!Kits.Load(s.Kit).ContainsKey(name)) continue;
				var sc = s.S0 + Rnd() * (s.S1 - s.S0);
				var t = new Transform3D(new Basis(Vector3.Up, Rnd() * MathF.PI * 2).Scaled(Vector3.One * sc), new Vector3(x, h - 0.05f, z));
				if (name == "windmill_body" && Props.Assemble(s.Kit, name) is { } mill)
				{
					mill.Transform = t;
					Features.Prop(name, mill, t);
					AddChild(mill);
				}
				else Put(s.Kit, name, t);
				if (Kits.Load(s.Kit).TryGetValue(name, out var surveyed)) Features.Prop(name, surveyed, t);
				placed.Add((x, z, s.Clump != null ? 0.45f : s.Clear * 0.6f));
				Placed.Add((name, x, z, s.Clump != null ? 0.45f : s.Clear * 0.6f));
				if (s.Light != null && lights < 6 && Rnd() < 0.35f)
				{
					AddChild(new OmniLight3D { LightColor = new Color(s.Light), LightEnergy = 3 / MathF.PI, OmniRange = 7, OmniAttenuation = 1.8f, Position = new Vector3(x, h + 1.2f, z) });
					lights++;
				}
				k++;
				if (s.Clump is not { } c) continue;
				// Its little ones round it, close in (but still clear of the paths), then room kept round the whole clump.
				var n = c.N0 + (int)MathF.Floor(Rnd() * (c.N1 - c.N0 + 1));
				for (var j = 0; j < n; j++)
					for (var tr = 0; tr < 10; tr++)
					{
						var a = Rnd() * MathF.PI * 2;
						var dd = 0.75f + Rnd() * 0.9f;
						float mx = x + MathF.Cos(a) * dd, mz = z + MathF.Sin(a) * dd;
						if (Fits(s, mx, mz, s.Clear * 0.85f, 0.3f) is not { } mh) continue;
						var mn = c.Parts[(int)MathF.Floor(Rnd() * c.Parts.Length)];
						if (!Kits.Load(s.Kit).ContainsKey(mn)) break;
						var ms = c.S0 + Rnd() * (c.S1 - c.S0);
						var mt = new Transform3D(new Basis(Vector3.Up, Rnd() * MathF.PI * 2).Scaled(Vector3.One * ms), new Vector3(mx, mh - 0.05f, mz));
						Put(s.Kit, mn, mt);
						if (Kits.Load(s.Kit).TryGetValue(mn, out var little)) Features.Prop(mn, little, mt);
						placed.Add((mx, mz, 0.4f));
						Placed.Add((mn, mx, mz, 0.4f));
						break;
					}
				placed.Add((x, z, 1.6f + s.Clear * 0.3f));
			}
		}
		foreach (var ((kit, name), at) in still)
			if (Props.Assemble(kit, name) is { } proto)
			{
				AddChild(Kits.Instance(proto, at, true));
				proto.Free();
			}
	}

	/** Value noise (packages/field/src/bake.ts), for where the flowers drift. */
	static float VNoise(float x, float y, float z)
	{
		static float H(int i, int j, int k)
		{
			var n = unchecked(i * 374761393 + j * 668265263 + k * 1274126177);
			n = unchecked((int)((uint)(n ^ (int)((uint)n >> 13)) * 1274126177u));
			return (uint)(n ^ (int)((uint)n >> 16)) / 4294967296f;
		}
		int xi = (int)MathF.Floor(x), yi = (int)MathF.Floor(y), zi = (int)MathF.Floor(z);
		float xf = x - xi, yf = y - yi, zf = z - zi;
		float u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), ww = zf * zf * (3 - 2 * zf);
		static float L(float a, float b, float t) => a + (b - a) * t;
		return L(
			L(L(H(xi, yi, zi), H(xi + 1, yi, zi), u), L(H(xi, yi + 1, zi), H(xi + 1, yi + 1, zi), u), v),
			L(L(H(xi, yi, zi + 1), H(xi + 1, yi, zi + 1), u), L(H(xi, yi + 1, zi + 1), H(xi + 1, yi + 1, zi + 1), u), v),
			ww);
	}

	public static float Fbm(float x, float y, float z, int oct)
	{
		float s = 0, a = 0.5f, f = 1;
		for (var i = 0; i < oct; i++)
		{
			s += a * VNoise(x * f, y * f, z * f);
			f *= 2.03f;
			a *= 0.5f;
		}
		return s;
	}

	static float Frac(float v) => ((v % 1) + 1) % 1;

	/** Wild flowers among the grass: mostly white daisies and buttercups, a few bells. */
	void Flowers(LevelWorld w, WorldTheme theme, List<Vector3> roots)
	{
		var src = Kits.Load("flowers");
		string[] names = ["flower_a", "flower_b", "flower_c"];
		var at = new List<Transform3D>[] { [], [], [] };
		int Kind(float drift)
		{
			var u = Frac(drift * 97);
			return u < 0.5f ? 0 : u < 0.82f ? 1 : 2;
		}
		for (var i = 0; i < roots.Count; i += 7)
		{
			var p = roots[i];
			var drift = Fbm(p.X * 0.13f, 0, p.Z * 0.13f, 3);
			var near = w.TrailDist(p.X, p.Z);
			var chance = near < 1.0f ? 0 : ((drift > 0.56f ? (drift - 0.56f) * 5 : 0) + (near < 2.1f ? 0.35f : 0)) * theme.FlowerK;
			if (Frac(p.X * 928.37f + p.Z * 311.9f) >= chance) continue;
			FlowerSpots.Add(p);
			var s = (1.1f + Frac(p.X * 17.3f) * 0.9f) * theme.FlowerSize;
			var rot = (p.X * 13.1f + p.Z * 7.3f) % 6.28f;
			at[Kind(drift)].Add(new Transform3D(Basis.FromEuler(new Vector3(0, rot, 0)).Scaled(Vector3.One * s), p));
		}
		// Along the Driftlings' way some flowers wait as buds and open as Driftlings pass (Air.cs).
		for (var i = 0; i < roots.Count && BudSpots.Count < 140; i += 3)
		{
			var p = roots[i];
			var d = w.TrailDist(p.X, p.Z);
			if (d > 0.85f && d < 1.8f && Frac(p.X * 517.3f + p.Z * 91.7f) < 0.22f)
				BudSpots.Add((p, 1.2f + Frac(p.X * 7.7f) * 0.7f, Kind(Frac(p.X * 3.1f + p.Z * 5.3f) / 97 + 0.5f / 97)));
		}
		var tint = theme.FlowerTint;
		for (var k = 0; k < 3; k++)
		{
			if (at[k].Count == 0 || !src.TryGetValue(names[k], out var proto)) continue;
			var proto2 = (Node3D)proto.Duplicate();
			// Petals glow faintly so they catch the bloom at golden hour (the Meadow's bells are pink).
			foreach (var (mesh, _, _) in Kits.MeshesOf(proto2))
				for (var sI = 0; sI < mesh.GetSurfaceCount(); sI++)
				{
					if (mesh.SurfaceGetMaterial(sI) is not StandardMaterial3D m || m.ResourceName == "stem") continue;
					if (tint.TryGetValue(m.ResourceName, out var hex)) m.AlbedoColor = new Color(hex);
					m.EmissionEnabled = true;
					m.Emission = m.AlbedoColor;
					m.EmissionEnergyMultiplier = 0.12f;
				}
			AddChild(Kits.Instance(proto2, at[k], false));
			proto2.Free();
		}
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Decor");
		// (The crowns and the kits' moving parts hold still with reduced motion.)
		var dt = Ui.Settings.Current.Access.ReduceMotion ? 0 : (float)delta;
		var t = _t += dt;
		foreach (var (c, s) in _crowns)
		{
			var ax = MathF.Sin(t * 0.9f + s) * 0.012f + MathF.Sin(t * 2.3f + s * 2) * 0.004f;
			var az = MathF.Cos(t * 0.7f + s * 1.3f) * 0.01f;
			c.Rotation = new Vector3(ax, 0, az);
		}
		_movers?.Step(dt);
	}

	float _t;
}
