using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.World;
using Driftlings.World.Critters;
using Godot;

namespace Driftlings.Galaxy;

/**
 * The galaxy's life (apps/game/src/v2/galaxy/life.ts), the levels' own cast in miniature (the
 * critter kit, one MultiMesh per kind):
 * - swifts circling over the Meadow, and now and then a flock crossing from one world to another;
 * - doves round the Cloud Sea's temple, gulls gliding round Coral Cove, bats flitting under the
 *   Mushroom Forest's caps, glowing moths round the Crystal Caverns' islands;
 * - a sky whale and her calf swimming slowly round the galaxy through the cloud sea, rising out of
 *   it and sinking back;
 * - hot-air balloons and an airship drifting round the Cloud Sea;
 * - fireflies round every shrine (thicker round the lit ones), smoke curling from the Meadow's
 *   chimneys, glints on the crystals, and dust motes catching the light.
 * Under reduced motion everything keeps still (the crossing flock stays away).
 */
public partial class Life : Node3D
{
	/** What life needs to know about a world. */
	public sealed record World(string Id, Vector3 Centre, Node3D Group, List<(Vector3 pos, bool lit)> Shrines, string Glow, string Accent);

	/** Where the Meadow's chimneys smoke and the crystals glint (relative to their world's middle). */
	public sealed class Spots
	{
		public readonly List<(string world, Vector3 at)> Chimneys = [];
		public readonly List<(string world, Vector3 at, float r)> Glints = [];
	}

	const float Tau = MathF.PI * 2;

	/** One bird (or bat, or moth) going round and round, with its own wobble. */
	sealed class Flier
	{
		public int At;
		/** The middle it circles, radius, height, angular speed (+ counter-clockwise), phase, size. */
		public Vector3 C;
		public float R, H, W, Ph, S, Seed;
		/** How it flies: wingbeat, how much of the time it glides, how jittery it is. */
		public float Flap, Glide, Wobble;
		public bool Glows;
	}

	sealed record Craft(Node3D O, float R, float A, float W, float H, float Bob, bool Orbit, Node3D? Prop);

	long _seed = 11;
	float Rnd() => (_seed = _seed * 16807 % 2147483647) / 2147483647f;
	readonly List<Herd> _herds = [];
	readonly List<(Herd herd, List<Flier> ones)> _fliers = [];
	readonly List<Craft> _craft = [];
	List<World> _worlds = [];
	World? _cloud;
	Herd? _swifts, _whales;
	int _nSwift, _nCross;
	// The crossing flock.
	float _crossT0 = -1, _crossWait, _crossDur = 1;
	Vector3 _crossFrom, _crossTo;
	float _was = -1;

	public static Life Build(Node3D scene, List<World> worlds, Spots spots, bool low)
	{
		var life = new Life { Name = "Life", _worlds = worlds };
		scene.AddChild(life);
		life.Grow(spots, low);
		return life;
	}

	static Color[] Tints(params string[] hex) => hex.Select(WorldTheme.Lin).ToArray();

	Herd? NewHerd(string kind, int n)
	{
		if (n <= 0 || !Kit.Kinds.TryGetValue(kind, out var shape)) return null;
		var h = new Herd(shape, n, false);
		AddChild(h);
		_herds.Add(h);
		return h;
	}

	void Circle(Herd? h, int at, int n, Vector3 c, (float, float) r, (float, float) hgt, float w, float s, float flap, float glide, float wobble, float spread, Color[] colours, bool glow = false)
	{
		if (h == null) return;
		var set = _fliers.Find(f => f.herd == h).ones;
		if (set == null) _fliers.Add((h, set = []));
		var ph0 = Rnd() * Tau;
		for (var i = 0; i < n; i++)
		{
			var o = new Flier { At = at + i, C = c, Flap = flap, Glide = glide, Wobble = wobble, Glows = glow };
			o.R = r.Item1 + Rnd() * (r.Item2 - r.Item1);
			o.H = hgt.Item1 + Rnd() * (hgt.Item2 - hgt.Item1);
			o.W = w * (0.9f + Rnd() * 0.2f);
			o.Ph = ph0 + i * spread + Rnd() * spread;
			o.S = s * (0.85f + Rnd() * 0.3f);
			o.Seed = Rnd() * 100;
			set.Add(o);
			h.Tint(at + i, colours[i % colours.Length], glow ? 1 : 0);
		}
	}

	void Grow(Spots spots, bool low)
	{
		var k = low ? 0.5f : 1;
		int Many(int n) => Math.Max(1, (int)MathF.Round(n * k));
		World? Of(string id) => _worlds.Find(w => w.Id == id);
		World? meadow = Of("meadow"), cloud = _cloud = Of("cloud"), cove = Of("cove"), mush = Of("mushroom"), crystal = Of("crystal");
		// ─── Birds, bats and moths, each going round its world ───
		_nSwift = meadow != null ? Many(6) : 0;
		_nCross = Many(7);
		_swifts = NewHerd("swift", _nSwift + _nCross);
		if (meadow != null) Circle(_swifts, 0, _nSwift, meadow.Centre, (11, 15), (7, 10), 0.16f, 2.2f, 11, 0.4f, 0.5f, 0.16f, Tints("#4e3266", "#3a3a7a", "#5a3a6a"));
		int nDove = cloud != null ? Many(5) : 0, nGull = cove != null ? Many(6) : 0;
		var doves = NewHerd("dove", nDove + nGull);
		if (cloud != null) Circle(doves, 0, nDove, cloud.Centre, (8, 13), (5, 8), -0.13f, 2.2f, 14, 0.5f, 0.3f, 0.5f, Tints("#fbf6ee", "#ece4ff", "#ffe8d8"));
		if (cove != null) Circle(doves, nDove, nGull, cove.Centre, (9, 17), (3, 8), 0.11f, 2.4f, 12, 0.8f, 0.2f, 1.05f, Tints("#ffffff", "#f4f6ff", "#fff8f0"));
		if (mush != null) Circle(NewHerd("bat", Many(6)), 0, Many(6), mush.Centre, (6, 13), (3, 7), 0.32f, 2.6f, 19, 0, 1.4f, 1.1f, Tints("#4a3a6a", "#3a2e58"));
		if (crystal != null) Circle(NewHerd("moth", Many(8)), 0, Many(8), crystal.Centre, (5, 14), (3, 8), 0.2f, 3, 17, 0.1f, 1.1f, 0.8f, Tints("#5ff0ff", "#b48cff", "#ff8cd0", "#ffc04a"), true);
		// A flock crossing from one world to another, now and then (a loose V, high over the cloud sea).
		_crossWait = 6 + Rnd() * 6;
		var crossTints = Tints("#4e3266", "#3a3a7a");
		if (_swifts != null)
			for (var i = 0; i < _nCross; i++)
			{
				_swifts.Tint(_nSwift + i, crossTints[i % 2], 0);
				_swifts.Hide(_nSwift + i);
			}
		// ─── The sky whale and her calf ───
		_whales = NewHerd("whale", 2);
		if (_whales != null)
		{
			_whales.Tint(0, WorldTheme.Lin("#7c8cf2"), 0.9f);
			_whales.Tint(1, WorldTheme.Lin("#9aa6ff"), 1);
		}
		// ─── Balloons and an airship round the Cloud Sea ───
		if (cloud != null)
		{
			void Fly(string name, float r, float h, float w, float s, bool orbit)
			{
				if (Props.Assemble("cloud", name) is not { } o) return;
				o.Scale = Vector3.One * s;
				Props.NoShadows(o);
				AddChild(o);
				Node3D? prop = null;
				void Find(Node n)
				{
					if (n is Node3D n3 && n3.HasMeta(Props.MotionMeta)) prop = n3;
					foreach (var c in n.GetChildren()) Find(c);
				}
				Find(o);
				_craft.Add(new Craft(o, r, Rnd() * Tau, w, h, Rnd() * 6, orbit, prop));
			}
			Fly("balloon", 17, cloud.Centre.Y + 5, 0.03f, 0.42f, false);
			Fly("balloon_small", 21, cloud.Centre.Y + 8, 0.022f, 0.4f, false);
			if (!low) Fly("balloon", 24, cloud.Centre.Y + 2, 0.026f, 0.34f, false);
			Fly("airship", 27, cloud.Centre.Y + 11, 0.028f, 0.5f, true);
		}
		// ─── Fireflies, smoke, glints and dust ───
		for (var wi = 0; wi < _worlds.Count; wi++)
		{
			var w = _worlds[wi];
			// Round every shrine, thicker round the lit ones (local to the world, so they bob with it).
			var at = new List<Vector3>();
			foreach (var (pos, lit) in w.Shrines)
				for (var i = 0; i < (lit ? 7 : 2); i++)
				{
					float a = Rnd() * Tau, d = 0.6f + Rnd() * 1.6f;
					var y = pos.Y - w.Centre.Y - 1.1f + Rnd() * 2.4f;
					at.Add(new Vector3(pos.X - w.Centre.X + MathF.Cos(a) * d, y, pos.Z - w.Centre.Z + MathF.Sin(a) * d));
				}
			var n = Math.Max(1, (int)MathF.Round(at.Count * (low ? 0.5f : 1)));
			w.Group.AddChild(Motes.Make(new Motes.Set(n, (i, _) => at[i % at.Count], (0.12f, 0.24f), ["#ffd27a", "#fff0a0", w.Glow], Motes.Motion.Wander, 0.7f, 0.45f, 0.95f, Seed: 300 + wi)));
		}
		foreach (var (world, cat) in spots.Chimneys)
		{
			if (Of(world) is not { } w) continue;
			w.Group.AddChild(Motes.Make(new Motes.Set(low ? 5 : 9, (_, _) => cat + new Vector3(0, 0.1f, 0), (0.3f, 0.42f), ["#b4a4bc", "#c4b4c4", "#a898b0"], Motes.Motion.Smoke, 1, 2.4f, 0.42f, Additive: false, Seed: (int)(500 + cat.X))));
		}
		foreach (var group in spots.Glints.GroupBy(g => g.world))
		{
			if (Of(group.Key) is not { } w) continue;
			var gl = group.ToList();
			w.Group.AddChild(Motes.Make(new Motes.Set(gl.Count * 2, (i, r) =>
			{
				var g = gl[i % gl.Count];
				float x = g.at.X + (r() - 0.5f) * g.r, y = g.at.Y + (r() - 0.3f) * g.r, z = g.at.Z + (r() - 0.5f) * g.r;
				return new Vector3(x, y, z);
			}, (0.35f, 0.7f), ["#ffffff", w.Accent, w.Glow], Motes.Motion.Sparkle, 0.8f, 0, 1, Flare: true, Seed: 700)));
		}
		// Dust catching the light, drifting through the whole galaxy at every depth.
		AddChild(Motes.Make(new Motes.Set(low ? 40 : 90, (_, r) =>
		{
			float x = -3 + (r() - 0.5f) * 150, y = -8 + r() * 34, z = -10 + (r() - 0.5f) * 130;
			return new Vector3(x, y, z);
		}, (0.3f, 0.75f), ["#fff4dc", "#ffe0b0", "#ffd0e8"], Motes.Motion.Drift, 0.6f, 4, 0.4f, Seed: 919)));
	}

	/** Each frame (t: the galaxy's clock, which stands still for reduced motion). */
	public void Update(float t, float dt, bool still)
	{
		if (still)
		{
			// Everything keeps still; the crossing flock goes.
			if (_swifts != null && _crossT0 >= 0)
			{
				for (var i = 0; i < _nCross; i++) _swifts.Hide(_nSwift + i);
				_crossT0 = -1;
			}
			if (_was != t)
			{
				_was = t;
				Step(t, 0);
			}
			foreach (var h in _herds) h.Commit();
			return;
		}
		Step(t, dt);
		Crossing(t, dt);
		foreach (var h in _herds) h.Commit();
	}

	void Crossing(float t, float dt)
	{
		if (_swifts == null || _worlds.Count < 2) return;
		if (_crossT0 < 0)
		{
			_crossWait -= dt;
			if (_crossWait > 0) return;
			var a = _worlds[(int)MathF.Floor(Rnd() * _worlds.Count)];
			var b = _worlds[(int)MathF.Floor(Rnd() * _worlds.Count)];
			if (b == a) b = _worlds[(_worlds.IndexOf(a) + 1) % _worlds.Count];
			_crossFrom = a.Centre + new Vector3(0, 9, 0);
			_crossTo = b.Centre + new Vector3(0, 9, 0);
			_crossDur = _crossFrom.DistanceTo(_crossTo) / 5;
			_crossT0 = t;
		}
		var u = (t - _crossT0) / _crossDur;
		if (u > 1)
		{
			_crossT0 = -1;
			_crossWait = 25 + Rnd() * 30;
			for (var i = 0; i < _nCross; i++) _swifts.Hide(_nSwift + i);
			return;
		}
		var dir = (_crossTo - _crossFrom).Normalized();
		var side = new Vector3(-dir.Z, 0, dir.X);
		var yaw = MathF.Atan2(dir.X, dir.Z);
		for (var i = 0; i < _nCross; i++)
		{
			var c = i - (_nCross - 1) / 2f;
			var pos = _crossFrom.Lerp(_crossTo, u) + dir * (-MathF.Abs(c) * 0.9f) + side * (c * 0.8f);
			pos.Y += MathF.Sin(u * MathF.PI) * 6 + MathF.Sin(t * 0.9f + i) * 0.3f;
			_swifts.Place(_nSwift + i, pos.X, pos.Y, pos.Z, 2.2f, yaw, 0, MathF.Sin(t * 0.7f + i) * 0.12f);
			_swifts.Pose(_nSwift + i, 0, 0, MathF.Sin(t * 0.6f + i * 0.4f) > 0.3f ? 0.08f : MathF.Sin(t * 13 + i * 1.3f) * 0.85f, 0);
		}
	}

	/**
	 * Round the galaxy (a wide ellipse clear of every world), rising out of the cloud sea and sinking
	 * back. From the overview she's seen on the far side, beyond the worlds; she starts there.
	 */
	static Vector3 WhaleAt(float t, float lag)
	{
		const float cx = -5, cz = -8, rx = 82, rz = 78, w = 0.0105f, a0 = 3.5f;
		var a = a0 + t * w - lag;
		return new Vector3(cx + MathF.Cos(a) * rx, -5.5f + MathF.Sin(t * 0.05f - lag * 3) * 4.5f, cz + MathF.Sin(a) * rz);
	}

	void Swim(float t)
	{
		if (_whales == null) return;
		for (var i = 0; i < 2; i++)
		{
			// The calf a little behind her and above.
			var lag = i * 0.05f;
			Vector3 wa = WhaleAt(t, lag), wb = WhaleAt(t + 0.5f, lag);
			if (i == 1)
			{
				wa += new Vector3(0, 1.4f, 0);
				wb += new Vector3(0, 1.4f, 0);
			}
			var yaw = MathF.Atan2(wb.X - wa.X, wb.Z - wa.Z);
			var climb = MathF.Atan2(wb.Y - wa.Y, new Vector2(wb.X - wa.X, wb.Z - wa.Z).Length());
			var s = i == 1 ? 1.5f : 2.8f;
			_whales.Place(i, wa.X, wa.Y, wa.Z, s, yaw, -climb, MathF.Sin(t * 0.3f + i) * 0.06f + 0.1f);
			_whales.Pose(i, 0, 0, MathF.Sin(t * (0.9f + i * 0.4f) + 1) * 0.25f, 0, 0, MathF.Sin(t * (0.9f + i * 0.4f)) * 0.4f, 0, MathF.Sin(t * 0.45f) * 0.015f);
		}
	}

	void Sail(float t, float dt)
	{
		if (_cloud == null) return;
		foreach (var d in _craft)
		{
			// Balloons wander slowly to and fro round the world; the airship goes round and round.
			var a = d.Orbit ? d.A + t * d.W : d.A + MathF.Sin(t * d.W + d.Bob) * 1.1f;
			d.O.Position = new Vector3(_cloud.Centre.X + MathF.Cos(a) * d.R, d.H + MathF.Sin(t * 0.4f + d.Bob) * 0.35f, _cloud.Centre.Z + MathF.Sin(a) * d.R * 0.8f);
			d.O.Rotation = new Vector3(0, d.Orbit ? -a - MathF.PI / 2 : t * 0.04f + d.Bob, 0);
			d.Prop?.RotateObjectLocal(Vector3.Right, dt * 9);
		}
	}

	void Step(float t, float dt)
	{
		foreach (var (h, ones) in _fliers)
			foreach (var o in ones)
			{
				var a = o.Ph + t * o.W;
				var r = o.R * (1 + 0.12f * MathF.Sin(a * 0.7f + o.Seed));
				var wb = o.Wobble;
				var x = o.C.X + MathF.Cos(a) * r + MathF.Sin(t * 2.3f + o.Seed) * 0.5f * wb;
				var z = o.C.Z + MathF.Sin(a) * r * 0.85f + MathF.Cos(t * 1.9f + o.Seed) * 0.5f * wb;
				var y = o.C.Y + o.H + MathF.Sin(a * 2 + o.Seed) * 0.7f + MathF.Sin(t * 3.1f + o.Seed) * 0.35f * wb;
				// Heading along the circle (its way round), banking into the turn.
				var yaw = MathF.Atan2(-MathF.Sin(a) * MathF.Sign(o.W), MathF.Cos(a) * 0.85f * MathF.Sign(o.W));
				h.Place(o.At, x, y, z, o.S, yaw, 0, -0.3f * MathF.Sign(o.W));
				var gliding = MathF.Sin(t * 0.55f + o.Seed) * 0.5f + 0.5f < o.Glide;
				h.Pose(o.At, 0, 0, gliding ? 0.12f : MathF.Sin(t * o.Flap + o.Seed) * 0.85f, 0);
				if (o.Glows) h.Glow(o.At, 0.65f + 0.35f * MathF.Sin(t * 2.2f + o.Seed));
			}
		Swim(t);
		Sail(t, dt);
	}
}
