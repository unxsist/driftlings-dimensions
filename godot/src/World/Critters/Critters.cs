using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World.Critters;

/**
 * The worlds' ambient life (apps/game/src/v2/world/critters.ts): felt creatures and drifting
 * things, render-only (the sim never hears of them). A few of each kind, living away from the
 * paths, and the big moments on a rhythm of their own. Each world has its own cast:
 * - Meadow: rabbits popping out of their burrows, a duck and three ducklings on one brook, lily
 *   pads and frogs, a leaping koi, a dragonfly, a sleeping fox, bees round the hives, songbirds,
 *   hens and a cat by the cottages, chimney smoke, petals, a flock now and then.
 * - Cloud: doves on the pillars, the sky whale, a visiting rabbit, a flock.
 * - Crystal: glowing moths, crystal beetles, glow-worms, glowing flakes.
 * - Mushroom: a hedgehog, bats under the caps, glow-worms.
 * - Coral Cove: gulls on the palms and the lighthouse, crabs on the sand, petals, a flock.
 * Every kind is one MultiMesh posed in the vertex shader; what comes and goes is only hidden in
 * between, so nothing new is ever compiled mid-game.
 */
public partial class Critters : Node3D
{
	/** How much bigger than life each kind is drawn: toy-like next to a Driftling. */
	static readonly Dictionary<string, float> Toy = new()
	{
		["rabbit"] = 1.8f, ["duck"] = 1.6f, ["duckling"] = 1.7f, ["fox"] = 1.45f, ["bee"] = 1.6f, ["songbird"] = 1.7f, ["chicken"] = 1.4f, ["cat"] = 1.45f, ["frog"] = 1.8f, ["lilypad"] = 1.5f, ["fish"] = 1.5f,
		["dragonfly"] = 1.5f, ["dove"] = 1.6f, ["moth"] = 1.6f, ["beetle"] = 2.3f, ["bat"] = 1.6f, ["hedgehog"] = 1.8f, ["glowworm"] = 1.3f, ["petal"] = 1.5f, ["crab"] = 1.8f,
	};
	/** Kinds on the ground that the grass bends away from. */
	static readonly string[] Tramplers = ["fox", "rabbit", "chicken", "hedgehog", "beetle", "frog", "crab"];
	/** Kinds that cast shadows (the bigger ones on the ground). */
	static readonly HashSet<string> Shadows = ["rabbit", "chicken", "fox", "cat", "hedgehog", "duck"];
	/** Kinds that drift by (and go under reduced motion). */
	static readonly HashSet<string> Drifters = ["petal", "swift"];

	sealed record Plan(string Kind, int N, Func<Herd, int, ILife> Make);

	Field _f = null!;
	readonly List<ILife> _lifes = [];
	readonly Dictionary<string, Herd> _herds = [];
	Camera3D _camera = null!;
	float _keepScan;
	bool _first = true, _wasStill;
	float _t;
	readonly List<Vector3> _trample = [];
	List<Herd> _walkers = [];

	static Color[] Tints(params string[] hexes) => hexes.Select(h => WorldTheme.Lin(h)).ToArray();

	/**
	 * The island's critters: `features` what the dressing's props offer, `flowers` where wild
	 * flowers grow (bees visit them), `merged` scenery that comes already merged (the homesteads).
	 */
	public static Critters? Build(Node parent, LevelWorld w, WorldTheme theme, Features F, List<Vector3> flowers, List<Vector3> homes, Node3D? merged, Camera3D camera)
	{
		var kit = Kit.Kinds;
		if (kit.Count == 0) return null;
		var c = new Critters { Name = "Critters", _camera = camera };
		parent.AddChild(c);
		c.Grow(w, theme, F, flowers, homes, merged, kit);
		// The grass bends round the critters on the ground too.
		if (parent is Main m && m.Decor.Grass is { } g)
		{
			c._grass = g;
			g.Also = feet => c.TramplersWith(feet, Grass.MaxTramplers);
		}
		return c;
	}

	void Grow(LevelWorld w, WorldTheme theme, Features F, List<Vector3> flowers, List<Vector3> homes, Node3D? merged, Dictionary<string, Kit.Shape> kit)
	{
		var f = _f = new Field(w);
		foreach (var o in F.Obstacles) f.Block(o);
		var perches = new List<Perch>(F.Perches);
		if (merged != null)
			// The homesteads' high points, spread out: barrels, crates, a well, shrubs.
			foreach (var p in f.BlockUnder(merged))
				if (perches.Count < 40 && perches.All(q => MathF.Sqrt((q.X - p.X) * (q.X - p.X) + (q.Z - p.Z) * (q.Z - p.Z)) > 1.6f)) perches.Add(new Perch(p.X, p.Y, p.Z, true));
		var low = Ui.Settings.Current.Graphics.Preset == "low";
		var (rx, rz) = (f.Island.Rx, f.Island.Rz);
		// A little more life on bigger islands; half as much on the low preset.
		var k = Math.Clamp(MathF.PI * rx * rz / 1300, 0.7f, 1.25f) * (low ? 0.5f : 1);
		int Many(int n) => Math.Max(n > 0 ? 1 : 0, (int)MathF.Round(n * k));
		var plans = new List<Plan>();
		void Add(string kind, int n, Func<Herd, int, ILife> make)
		{
			if (n > 0 && kit.ContainsKey(kind)) plans.Add(new Plan(kind, n, make));
		}
		// Open spots spread over the island, at least `apart` from each other.
		List<Vector2> Spread(int n, float clear, float apart, List<(float x, float z, float r)>? near = null)
		{
			var o = new List<Vector2>();
			for (var tries = 0; o.Count < n && tries < n * 40; tries++)
			{
				(float x, float z, float r)? c = near is { Count: > 0 } ? near[(int)MathF.Floor(f.Rnd() * near.Count)] : null;
				var p = c is { } cc ? f.Spot(cc.x, cc.z, cc.r, clear, 6) : f.Anywhere(clear, 6);
				if (p is { } q && o.All(r => r.DistanceTo(q) > apart)) o.Add(q);
			}
			return o;
		}
		Puffs? puffs = null;
		void Splash(float x, float y, float z, int n) => puffs?.Splash(x, y, z, n);
		// One brook's life (a duck family, lily pads, a fish): one place to find it, not every stream.
		var brooks = f.Brooks.Where(b => b.Pts.Count > 6).Take(1).ToList();
		// What the camera sees now, for visitors that come out where you're looking.
		Seen ViewNow() => (x, y, z) =>
		{
			var v = new Vector3(x, y + 0.2f, z);
			if (v.DistanceTo(_camera.GlobalPosition) > 55 || _camera.IsPositionBehind(v)) return false;
			var vp = _camera.GetViewport().GetVisibleRect().Size;
			var s = _camera.UnprojectPosition(v);
			float px = s.X / vp.X * 2 - 1, py = 1 - s.Y / vp.Y * 2;
			return MathF.Abs(px) < 0.75f && py > -0.5f && py < 0.42f;
		};
		int kidsAt = 0, frogsAt = 0;
		switch (theme.Id)
		{
			case "meadow":
			{
				var rabbits = Spread(Many(2), 3, 6);
				Add("rabbit", rabbits.Count, (h, _) => new Rabbits(h, f, rabbits, Tints("#fff4e6", "#f0b070", "#b07850"), ViewNow));
				// A fox asleep in a quiet corner, by a tree if there's one.
				var dens = Spread(1, 2.6f, 0, F.Trunks.Select(t => (t.x, t.z, t.r + 1.8f)).ToList());
				Vector2? den = dens.Count > 0 ? dens[0] : Spread(1, 2.6f, 0).Cast<Vector2?>().FirstOrDefault();
				if (den is { } d) Add("fox", 1, (h, _) => new Sleepers(h, f, [(d.X, d.Y, f.Rnd() * MathF.PI * 2)]));
				// A couple of hens about the cottages (or the homes), and a cat on a roof (or a rock).
				var yards = F.Ridges.Count > 0 ? F.Ridges.Select(r => (r.x, r.z, 3.5f)).ToList() : homes.Select(p => (p.X, p.Z, 4f)).ToList();
				var hens = yards.Count > 0 ? Spread(Many(2), 1.8f, 0.7f, yards) : [];
				Add("chicken", hens.Count, (h, _) => new Walkers(h, f, hens, Tints("#fff8ee", "#f0a050", "#c8582c"), WalkStyle.Chicken));
				(float x, float y, float z, float yaw)? seat = F.Ridges.Count > 0 ? F.Ridges[0] : F.Perches.Where(p => p.Low).Select(p => (p.X, p.Y, p.Z, f.Rnd() * 6.28f)).Cast<(float, float, float, float)?>().FirstOrDefault();
				if (seat is { } st) Add("cat", 1, (h, _) => new Watchers(h, f, [st], Tints("#ff8a3c", "#8c9ad8", "#4a3858")));
				if (perches.Count >= 2) Add("songbird", Many(3), (h, at) => new Perchers(h, at, Many(3), f, perches, PerchStyle.Songbird, Tints("#3c84f0", "#e8343c", "#ffc93c")));
				// Bees: a few round the hives and the flowers near them.
				var stops = new List<Vector3>(F.Hives);
				var hiveIds = Enumerable.Range(0, F.Hives.Count).ToList();
				bool NearHive(Vector3 p) => F.Hives.Count == 0 || F.Hives.Any(h => MathF.Sqrt((h.X - p.X) * (h.X - p.X) + (h.Z - p.Z) * (h.Z - p.Z)) < 6);
				for (var i = 0; i < flowers.Count && stops.Count < 24; i += 7) if (NearHive(flowers[i])) stops.Add(flowers[i]);
				var bees = F.Hives.Count > 0 ? Math.Min(3, Many(F.Hives.Count + 1)) : stops.Count > 0 ? Many(2) : 0;
				if (stops.Count > 0) Add("bee", bees, (h, at) => new Buzzers(h, at, bees, f, stops, hiveIds, BuzzStyle.Bee, Tints("#ffffff")));
				foreach (var b in brooks)
				{
					Add("duck", 1, (h, at) =>
					{
						_herds.TryGetValue("duckling", out var kids);
						var kAt = kidsAt;
						kidsAt += 3;
						return new DuckFamily(h, at, kids, kAt, kids != null ? 3 : 0, f, b);
					});
					Add("duckling", 3, (_, _) => new Idle());
					var pads = Many(4);
					Add("lilypad", pads, (h, at) =>
					{
						_herds.TryGetValue("frog", out var frogs);
						var fAt = frogsAt;
						frogsAt += 2;
						return new LilyPond(h, at, pads, frogs, fAt, frogs != null ? 2 : 0, f, b, Tints("#5ed43c", "#9ee04c", "#3ecf8a"), Splash);
					});
					Add("frog", 2, (_, _) => new Idle());
					Add("fish", 1, (h, at) => new Leapers(h, at, 1, f, b, Splash));
					Add("dragonfly", 1, (h, at) => new Darters(h, at, 1, f, b, Tints("#28c8c0", "#a57cf2")));
				}
				Add("petal", Many(10), (h, at) => new Petals(h, at, Many(10), f, Tints("#ff8cc0", "#fff6ee", "#ffd84a", "#8cc860", "#ff9a7a"), 0.15f));
				Add("swift", 5, (h, at) => new Flock(h, at, 5, f, Tints("#4e3266", "#3a3a7a")));
				break;
			}
			case "cloud":
			{
				if (perches.Count >= 2) Add("dove", Many(4), (h, at) => new Perchers(h, at, Many(4), f, perches, PerchStyle.Dove, Tints("#fbf6ee", "#ece4ff", "#ffe8d8")));
				Add("whale", 1, (h, at) => new SkyWhale(h, at, f, _camera, Tints("#7c8cf2")[0]));
				var rabbits = Spread(1, 3, 4);
				Add("rabbit", rabbits.Count, (h, _) => new Rabbits(h, f, rabbits, Tints("#e8b07a"), ViewNow));
				foreach (var b in brooks) Add("fish", 1, (h, at) => new Leapers(h, at, 1, f, b, Splash));
				Add("swift", 5, (h, at) => new Flock(h, at, 5, f, Tints("#8a7ac8", "#5a4a9a")));
				break;
			}
			case "crystal":
			{
				if (F.Lights.Count > 0) Add("moth", Many(4), (h, at) => new Buzzers(h, at, Many(4), f, F.Lights, [], BuzzStyle.Moth, Tints("#5ff0ff", "#b48cff", "#ffc04a")));
				var beetles = Spread(Many(3), 2.4f, 4);
				Add("beetle", beetles.Count, (h, _) => new Walkers(h, f, beetles, Tints("#34e0cf", "#ff6ec8", "#ffbf2a"), WalkStyle.Beetle));
				var worms = GlowSpots(f, Many(10), []);
				Add("glowworm", worms.Count, (h, at) => new Glowworms(h, at, worms, f, Tints("#5ff0ff", "#34e0cf", "#b48cff", "#ff8cd0")));
				Add("petal", Many(8), (h, at) => new Petals(h, at, Many(8), f, Tints("#9af0ff", "#d0b0ff", "#ff9ce0"), 1.4f));
				break;
			}
			case "mushroom":
			{
				var hogs = Spread(1, 2.6f, 5);
				Add("hedgehog", hogs.Count, (h, _) => new Walkers(h, f, hogs, Tints("#9a6450"), WalkStyle.Hedgehog));
				if (F.Roosts.Count > 0) Add("bat", Many(3), (h, at) => new Bats(h, at, Many(3), f, F.Roosts, Tints("#ffffff")));
				var capped = F.Caps.SelectMany(c => new[] { 0, 1, 2 }.Select(j => new Vector3(c.x + MathF.Cos(j * 2.1f + c.x) * c.r * 0.55f, c.under - 0.02f, c.z + MathF.Sin(j * 2.1f + c.x) * c.r * 0.55f))).ToList();
				var worms = GlowSpots(f, Many(6), capped);
				Add("glowworm", worms.Count, (h, at) => new Glowworms(h, at, worms, f, Tints("#8ce8d8", "#b4a0ff")));
				break;
			}
			case "cove":
			{
				if (perches.Count >= 2) Add("dove", Many(3), (h, at) => new Perchers(h, at, Many(3), f, perches, PerchStyle.Gull, Tints("#ffffff", "#f4f6ff", "#fff8f0")));
				var crabs = Spread(Many(3), 2.4f, 4);
				Add("crab", crabs.Count, (h, _) => new Walkers(h, f, crabs, Tints("#ff5a3c", "#ff7a4c", "#ff4a6a"), WalkStyle.Crab));
				Add("petal", Many(8), (h, at) => new Petals(h, at, Many(8), f, Tints("#ff7e9a", "#fff2e2", "#ffb47a", "#ff5a8c"), 0.2f));
				Add("swift", 5, (h, at) => new Flock(h, at, 5, f, Tints("#fbfbff", "#e8ecf8")));
				break;
			}
		}
		if (F.Chimneys.Count > 0 || brooks.Count > 0)
		{
			puffs = new Puffs(F.Chimneys, low ? 12 : 22, brooks.Count > 0 ? (low ? 24 : 48) : 0);
			AddChild(puffs.Fx);
			_lifes.Add(puffs);
		}
		// One herd per kind, sized for every plan of that kind; ducklings and frogs first (made
		// before the families and ponds that move them, as their herds are looked up then).
		var totals = new Dictionary<string, int>();
		foreach (var p in plans) totals[p.Kind] = totals.GetValueOrDefault(p.Kind) + p.N;
		foreach (var (kind, n) in totals)
		{
			var h = new Herd(kit[kind], n, !low && Shadows.Contains(kind), Toy.GetValueOrDefault(kind, 1));
			_herds[kind] = h;
			AddChild(h);
		}
		var used = new Dictionary<string, int>();
		foreach (var p in plans)
		{
			var at = used.GetValueOrDefault(p.Kind);
			used[p.Kind] = at + p.N;
			_lifes.Add(p.Make(_herds[p.Kind], at));
		}
		_walkers = Tramplers.Where(_herds.ContainsKey).Select(k => _herds[k]).ToList();
		GD.Print($"[critters] {string.Join(", ", _herds.Select(h => $"{h.Key} {h.Value.Count}"))}");
	}

	/** A kind with nothing to do of its own (ducklings and frogs: their families move them). */
	sealed class Idle : ILife
	{
		public void Update(float t, float dt) { }
	}

	/**
	 * Where glow-worms hang: under the given spots (mushroom caps) and from cliff lips round the
	 * island (out in front of the cliff face, clear of the paths), spread apart.
	 */
	static List<Vector3> GlowSpots(Field f, int n, List<Vector3> under)
	{
		var o = under.Take((int)MathF.Ceiling(n / 2f)).ToList();
		(float, float)[] dirs = [(1, 0), (-1, 0), (0, 1), (0, -1), (0.7f, 0.7f), (-0.7f, 0.7f), (0.7f, -0.7f), (-0.7f, -0.7f)];
		for (var tries = 0; o.Count < n && tries < 900; tries++)
		{
			float x = f.Island.Cx + (f.Rnd() * 2 - 1) * f.Island.Rx, z = f.Island.Cz + (f.Rnd() * 2 - 1) * f.Island.Rz;
			var h = f.H(x, z);
			if (h < f.Top - 8 || f.PathDist(x, z) < 0.9f) continue;
			var (dx, dz) = dirs[(int)MathF.Floor(f.Rnd() * dirs.Length)];
			if (!(f.H(x + dx * 1.5f, z + dz * 1.5f) < h - 1.2f)) continue;
			// Find the lip, then hang just out from it.
			float a = 0, b = 1.5f;
			for (var i = 0; i < 6; i++)
			{
				var m = (a + b) / 2;
				if (f.H(x + dx * m, z + dz * m) < h - 0.4f) b = m;
				else a = m;
			}
			var p = new Vector3(x + dx * (a + 0.14f), h - 0.04f, z + dz * (a + 0.14f));
			if (o.All(q => MathF.Sqrt((q.X - p.X) * (q.X - p.X) + (q.Z - p.Z) * (q.Z - p.Z)) > 1.3f)) o.Add(p);
		}
		return o;
	}

	/** The Driftlings, then the critters on the ground, for the grass to bend round (up to `max`). */
	public IReadOnlyList<Vector3> TramplersWith(IReadOnlyList<Vector3> driftlings, int max)
	{
		if (_walkers.Count == 0) return driftlings;
		_trample.Clear();
		for (var i = 0; i < driftlings.Count && _trample.Count < max - 10; i++) _trample.Add(driftlings[i]);
		foreach (var h in _walkers)
			for (var i = 0; i < h.Count && _trample.Count < max; i++)
				if (h.PositionOf(i) is { } p) _trample.Add(p);
		return _trample;
	}

	Herd[]? _lineup;

	/**
	 * `--critter-lineup` (captures): one of every kind in a row at the island's middle, standing
	 * still and untinted, the camera close on them, to check the kit's posing.
	 */
	void Lineup()
	{
		var kinds = Kit.Kinds.Keys.Where(k => k != "whale").OrderBy(k => k).ToArray();
		var (cx, cz) = (_f.Island.Cx, _f.Island.Cz);
		if (_lineup == null)
		{
			_lineup = kinds.Select(k => new Herd(Kit.Kinds[k], 1, false, Toy.GetValueOrDefault(k, 1.5f))).ToArray();
			foreach (var h in _lineup) AddChild(h);
			foreach (var h in _herds.Values) h.Visible = false;
		}
		for (var i = 0; i < kinds.Length; i++)
		{
			float x = cx + (i % 6 - 2.5f) * 0.9f, z = cz + (i / 6) * 1.1f;
			var h = _lineup[i];
			h.Place(0, x, _f.H(x, z) + (Drifters.Contains(kinds[i]) || kinds[i] is "bee" or "dragonfly" or "moth" or "bat" ? 0.6f : 0), z, 1, 0.5f);
			h.Pose(0, 0, 0, 0, 0);
			h.Commit();
		}
		if (GetParent() is Main m)
		{
			m.Rig.FocusOn(new Vector3(cx, _f.H(cx, cz), cz + 1.1f));
			m.Rig.ZoomGoal = 0.95f;
		}
	}

	/** Where the Driftlings are this frame (the grass hears of them from the session). */
	Grass? _grass;

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Critters");
		var dt = MathF.Min((float)delta, 0.1f);
		_t += dt;
		_f.Driftlings = _grass?.Feet ?? [];
		if ((_keepScan -= dt) <= 0)
		{
			_keepScan = 1;
			// Before the first frame: anything out of the opening view moves into it, so there's life to see from the start.
			if (_first)
			{
				var cam = _camera;
				bool Seen(float x, float y, float z)
				{
					var v = new Vector3(x, y + 0.2f, z);
					if (v.DistanceTo(cam.GlobalPosition) > 42 || cam.IsPositionBehind(v)) return false;
					var vp = cam.GetViewport().GetVisibleRect().Size;
					var s = cam.UnprojectPosition(v);
					float px = s.X / vp.X * 2 - 1, py = 1 - s.Y / vp.Y * 2;
					return MathF.Abs(px) < 0.8f && py > -0.75f && py < 0.55f;
				}
				foreach (var l in _lifes) l.Settle(Seen);
			}
		}
		var still = Ui.Settings.Current.Access.ReduceMotion;
		if (still && !_first)
		{
			if (!_wasStill)
				foreach (var (kind, h) in _herds)
					if (Drifters.Contains(kind))
						for (var i = 0; i < h.Count; i++) h.Hide(i);
			_wasStill = true;
			foreach (var h in _herds.Values) h.Commit();
			return;
		}
		_wasStill = false;
		_first = false;
		foreach (var l in _lifes) l.Update(_t, dt);
		foreach (var h in _herds.Values) h.Commit();
		if (Main.Args.ContainsKey("critter-lineup")) Lineup();
		// (`--look-critter <kind>`: the camera goes to the first of a kind, for captures.)
		if (Main.Args.TryGetValue("look-critter", out var look) && _herds.TryGetValue(look, out var herd) && GetParent() is Main m)
			for (var i = 0; i < herd.Count; i++)
				if (herd.PositionOf(i) is { } at)
				{
					m.Rig.FocusOn(at);
					m.Rig.ZoomGoal = 0.85f;
					break;
				}
	}
}

/**
 * A few swifts circling high over the island (apps/game/src/v2/world/birds.ts): the open-sky day
 * worlds have three, the others none. Loud things (bombs) scatter them; they drift back.
 */
public partial class Swifts : Node3D
{
	sealed class Bird
	{
		public float Phase, R, H, Speed, Scare, Px, Py, Pz;
	}

	readonly List<Bird> _birds = [];
	Herd? _herd;
	Vector3 _centre;
	float _t;

	public static Swifts? Build(Node parent, Vector3 centre, int count)
	{
		if (count == 0 || !Kit.Kinds.TryGetValue("swift", out var shape)) return null;
		var s = new Swifts { Name = "Swifts", _centre = centre };
		parent.AddChild(s);
		var rnd = new Random(23);
		for (var i = 0; i < count; i++)
			s._birds.Add(new Bird { Phase = i / (float)count * MathF.PI * 2 + (float)rnd.NextDouble() * 0.4f, R = 16 + (float)rnd.NextDouble() * 8, H = 10 + (float)rnd.NextDouble() * 5, Speed = 0.18f + (float)rnd.NextDouble() * 0.06f });
		s._herd = new Herd(shape, count, false);
		Color[] tints = [WorldTheme.Lin("#4e3266"), WorldTheme.Lin("#3a3a7a"), WorldTheme.Lin("#5a3a6a")];
		for (var i = 0; i < count; i++) s._herd.Tint(i, tints[i % 3]);
		s.AddChild(s._herd);
		s.Step(0);
		return s;
	}

	/** Something loud happened here: the swifts nearby scatter. */
	public void Scatter(Vector3 at)
	{
		foreach (var b in _birds)
			if (new Vector3(b.Px, b.Py, b.Pz).DistanceTo(at) < 22) b.Scare = 1;
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Critters");
		if (Ui.Settings.Current.Access.ReduceMotion) return;
		Step(MathF.Min((float)delta, 0.1f));
	}

	void Step(float dt)
	{
		_t += dt;
		var h = _herd!;
		for (var i = 0; i < _birds.Count; i++)
		{
			var b = _birds[i];
			b.Phase += dt * b.Speed * (1 + b.Scare * 2.5f);
			b.Scare = MathF.Max(0, b.Scare - dt * 0.12f);
			var r = b.R + b.Scare * 25;
			var x = _centre.X + MathF.Cos(b.Phase) * r;
			var z = _centre.Z + MathF.Sin(b.Phase) * r * 0.75f;
			var y = _centre.Y + b.H + MathF.Sin(b.Phase * 3) * 0.8f + b.Scare * 18;
			var yaw = dt > 0 ? MathF.Atan2(x - b.Px, z - b.Pz) : 0;
			b.Px = x;
			b.Py = y;
			b.Pz = z;
			h.Place(i, x, y, z, 3.2f, yaw, 0, -0.25f);
			var glide = MathF.Sin(_t * 0.5f + i * 1.7f) > 0.4f && b.Scare < 0.1f;
			h.Pose(i, 0, 0, glide ? 0.1f : MathF.Sin(_t * (b.Scare > 0.1f ? 22 : 9) + b.Phase * 10) * 0.8f, 0);
		}
		h.Commit();
	}
}
