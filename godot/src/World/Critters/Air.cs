using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.World.Critters;

/** How a kind of little flier gets about (bees zip, moths flutter). */
public sealed record BuzzStyle(float Speed, (float, float) Orbit, (float, float) Height, (float, float) Stay, float Flap, float Swing, float Jitter, float Reach, bool Pulse = false)
{
	public static readonly BuzzStyle Bee = new(1.3f, (0.18f, 0.4f), (0.2f, 0.55f), (2, 6), 95, 0.55f, 0.25f, 5);
	public static readonly BuzzStyle Moth = new(0.9f, (0.35f, 0.8f), (0.5f, 1.6f), (6, 16), 17, 0.75f, 1, 7, Pulse: true);
}

/**
 * Bees and moths (apps/game/src/v2/world/critters/air.ts): each circles a stop (a hive, a flower, a
 * glowing crystal or lantern) for a while, then zips or flutters off to another nearby.
 */
public sealed class Buzzers : ILife
{
	sealed class One
	{
		public float X, Y, Z, Px, Pz;
		public int Stop, Mode;
		public float Timer, R, Hgt, Ph, Yaw, S, Seed;
	}

	readonly List<One> _o = [];
	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly List<Vector3> _stops;
	readonly List<int> _homes;
	readonly BuzzStyle _st;

	public Buzzers(Herd herd, int at, int n, Field f, List<Vector3> stops, List<int> homes, BuzzStyle st, Color[] colours)
	{
		_h = herd;
		_at = at;
		_f = f;
		_stops = stops;
		_homes = homes;
		_st = st;
		for (var k = 0; k < n; k++)
		{
			var stop = homes.Count > 0 ? homes[k % homes.Count] : (int)MathF.Floor(f.Rnd() * stops.Count);
			var s = stops[stop];
			var o = new One { X = s.X, Y = s.Y + 0.4f, Z = s.Z, Px = s.X, Pz = s.Z, Stop = stop };
			o.Timer = f.Rnd() * st.Stay.Item2;
			o.R = st.Orbit.Item1 + f.Rnd() * (st.Orbit.Item2 - st.Orbit.Item1);
			o.Hgt = st.Height.Item1 + f.Rnd() * (st.Height.Item2 - st.Height.Item1);
			o.Ph = f.Rnd() * MathF.PI * 2;
			o.S = 0.9f + f.Rnd() * 0.3f;
			o.Seed = f.Rnd() * 100;
			_o.Add(o);
			herd.Tint(at + k, colours[k % colours.Length]);
		}
	}

	int NextStop(One o)
	{
		var here = _stops[o.Stop];
		if (_homes.Count > 0 && !_homes.Contains(o.Stop) && _f.Rnd() < 0.3f) return _homes[(int)MathF.Floor(_f.Rnd() * _homes.Count)];
		for (var k = 0; k < 12; k++)
		{
			var i = (int)MathF.Floor(_f.Rnd() * _stops.Count);
			if (i != o.Stop && _stops[i].DistanceTo(here) < _st.Reach) return i;
		}
		return o.Stop;
	}

	public void Update(float t, float dt)
	{
		var st = _st;
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			var s = _stops[o.Stop];
			var j = st.Jitter;
			if (o.Mode == 0)
			{
				// Circling the stop, wavering.
				o.Ph += dt * (st.Speed / MathF.Max(0.15f, o.R)) * 0.45f;
				var r = o.R * (1 + 0.3f * MathF.Sin(t * 1.3f * j + o.Seed));
				var gx = s.X + MathF.Cos(o.Ph) * r + MathF.Sin(t * 7 * j + o.Seed) * 0.05f * j;
				var gz = s.Z + MathF.Sin(o.Ph * 1.13f) * r + MathF.Cos(t * 6.1f * j + o.Seed) * 0.05f * j;
				var gy = s.Y + o.Hgt + MathF.Sin(o.Ph * 1.7f + o.Seed) * 0.12f + MathF.Sin(t * 9 * j) * 0.03f * j;
				o.Timer -= dt;
				if (o.Timer <= 0)
				{
					o.Stop = NextStop(o);
					o.Mode = 1;
				}
				o.X = Field.Ease(o.X, gx, 6, dt);
				o.Y = Field.Ease(o.Y, gy, 6, dt);
				o.Z = Field.Ease(o.Z, gz, 6, dt);
			}
			else
			{
				float dx = s.X - o.X, dy = s.Y + o.Hgt - o.Y, dz = s.Z - o.Z, d = MathF.Sqrt(dx * dx + dy * dy + dz * dz);
				var v = MathF.Min(d, st.Speed * dt);
				var dd = d > 0 ? d : 1;
				o.X += dx / dd * v + MathF.Sin(t * 5 + o.Seed) * 0.4f * j * dt;
				o.Y += dy / dd * v + MathF.Sin(t * 3.7f + o.Seed) * 0.3f * j * dt;
				o.Z += dz / dd * v + MathF.Cos(t * 4.3f + o.Seed) * 0.4f * j * dt;
				if (d < o.R + 0.1f)
				{
					o.Mode = 0;
					o.Ph = MathF.Atan2(o.Z - s.Z, o.X - s.X);
					o.Timer = st.Stay.Item1 + _f.Rnd() * (st.Stay.Item2 - st.Stay.Item1);
				}
			}
			// Keep clear of Driftlings' heads.
			for (var pi = 0; pi < _f.Driftlings.Count; pi++)
			{
				var p = _f.Driftlings[pi];
				var d2 = (p.X - o.X) * (p.X - o.X) + (p.Z - o.Z) * (p.Z - o.Z);
				if (d2 < 0.25f && MathF.Abs(p.Y + 0.5f - o.Y) < 0.6f) o.Y = MathF.Max(o.Y, p.Y + 1.0f);
			}
			float vx = o.X - o.Px, vz = o.Z - o.Pz;
			if (vx * vx + vz * vz > 1e-7f) o.Yaw = Field.Turn(o.Yaw, MathF.Atan2(vx, vz), 8 * dt);
			o.Px = o.X;
			o.Pz = o.Z;
			_h.Place(_at + i, o.X, o.Y, o.Z, o.S, o.Yaw, 0.15f, 0);
			_h.Pose(_at + i, 0, 0, MathF.Sin(t * st.Flap + o.Seed) * st.Swing, 0);
			if (st.Pulse) _h.Glow(_at + i, 0.65f + 0.35f * MathF.Sin(t * 2.2f + o.Seed));
		}
	}
}

/** How a kind of perching bird behaves. */
public sealed record PerchStyle(bool Forages, bool Soars, float Flap, float Speed, float Fold)
{
	public static readonly PerchStyle Songbird = new(true, false, 32, 2.6f, 1.45f);
	public static readonly PerchStyle Dove = new(false, true, 20, 2.4f, 1.45f);
	/** Gulls: the dove's build, white, soaring more. */
	public static readonly PerchStyle Gull = new(false, true, 16, 2.8f, 1.45f);
}

/**
 * Songbirds, doves and gulls: sitting on posts, ridges, rocks and pillar tops (looking about,
 * flicking their tails, singing), hopping and pecking on the ground below, flying off in a flutter
 * when a Driftling comes too close; doves and gulls also go off for a soar round the island.
 */
public sealed class Perchers : ILife
{
	enum Mode { Perch, Ground, Fly, Soar }

	sealed class Bird
	{
		public Mode Mode;
		public int Perch, To;
		public float X, Y, Z, Yaw, T, Dur = 1, Fx, Fy, Fz, Tx, Ty, Tz, Arc = 0.5f, Timer, Look, LookGoal, Sing, Flick, Hop = -1, Hx, Hz, Ox, Oz, S, Seed, Ang, Pitch;
	}

	readonly List<Bird> _o = [];
	readonly int[] _used;
	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly List<Perch> _perches;
	readonly PerchStyle _st;

	public Perchers(Herd herd, int at, int n, Field f, List<Perch> perches, PerchStyle st, Color[] colours)
	{
		_h = herd;
		_at = at;
		_f = f;
		_perches = perches;
		_st = st;
		_used = new int[perches.Count];
		for (var k = 0; k < n; k++)
		{
			var p = FreePerch(-1, null);
			var o = new Bird { Mode = Mode.Perch, Perch = p, To = p };
			o.Yaw = f.Rnd() * MathF.PI * 2;
			o.Timer = 4 + f.Rnd() * 10;
			o.S = 0.95f + f.Rnd() * 0.15f;
			o.Seed = f.Rnd() * 100;
			Seat(o, p);
			_o.Add(o);
			herd.Tint(at + k, colours[k % colours.Length]);
		}
	}

	int FreePerch(int except, Vector2? from)
	{
		int best = 0;
		var score = float.NegativeInfinity;
		for (var k = 0; k < 10; k++)
		{
			var i = (int)MathF.Floor(_f.Rnd() * _perches.Count);
			if (i == except && _perches.Count > 1) continue;
			var p = _perches[i];
			var far = from is { } fr ? MathF.Min(12, MathF.Sqrt((p.X - fr.X) * (p.X - fr.X) + (p.Z - fr.Y) * (p.Z - fr.Y))) : 0;
			var s = -_used[i] * 10 + far * 0.3f + _f.Rnd() * 2 - (from != null && far > 11 ? 5 : 0);
			if (s > score)
			{
				score = s;
				best = i;
			}
		}
		return best;
	}

	void Seat(Bird o, int p)
	{
		var pp = _perches[p];
		_used[p]++;
		o.Perch = p;
		// Two can share a perch, side by side.
		var slot = _used[p] - 1;
		o.Ox = slot == 0 ? 0 : MathF.Cos(o.Seed) * 0.13f;
		o.Oz = slot == 0 ? 0 : MathF.Sin(o.Seed) * 0.13f;
		o.X = pp.X + o.Ox;
		o.Y = pp.Y;
		o.Z = pp.Z + o.Oz;
		o.Mode = Mode.Perch;
		o.Timer = 9 + _f.Rnd() * 14;
	}

	void FlyTo(Bird o, float tx, float ty, float tz, int to)
	{
		if (o.Mode == Mode.Perch) _used[o.Perch] = Math.Max(0, _used[o.Perch] - 1);
		o.Fx = o.X;
		o.Fy = o.Y;
		o.Fz = o.Z;
		o.Tx = tx;
		o.Ty = ty;
		o.Tz = tz;
		o.To = to;
		var d = MathF.Sqrt((tx - o.X) * (tx - o.X) + (ty - o.Y) * (ty - o.Y) + (tz - o.Z) * (tz - o.Z));
		o.Dur = 0.5f + d / _st.Speed;
		o.Arc = 0.3f + d * 0.12f;
		o.T = 0;
		o.Mode = Mode.Fly;
		if (to >= 0) _used[to]++;
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		var st = _st;
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			var at = _at + i;
			if (o.Mode == Mode.Fly)
			{
				o.T += dt / o.Dur;
				var u = MathF.Min(1, o.T);
				var e = Field.Smooth(u);
				float nx = o.Fx + (o.Tx - o.Fx) * e, nz = o.Fz + (o.Tz - o.Fz) * e;
				var ny = o.Fy + (o.Ty - o.Fy) * e + MathF.Sin(MathF.PI * u) * o.Arc;
				var vy = ny - o.Y;
				if (MathF.Sqrt((nx - o.X) * (nx - o.X) + (nz - o.Z) * (nz - o.Z)) > 1e-5f) o.Yaw = Field.Turn(o.Yaw, MathF.Atan2(nx - o.X, nz - o.Z), 10 * dt);
				o.Pitch = Field.Ease(o.Pitch, Math.Clamp(-vy / MathF.Max(1e-4f, dt) * 0.15f, -0.5f, 0.5f), 6, dt);
				o.X = nx;
				o.Y = ny;
				o.Z = nz;
				// Flapping hard off the perch, a glide, a flare to land.
				var flapping = u < 0.55f || u > 0.85f;
				var flap = flapping ? MathF.Sin(t * st.Flap + o.Seed) * 0.95f : 0.12f + MathF.Sin(t * 3) * 0.05f;
				_h.Place(at, o.X, o.Y, o.Z, o.S, o.Yaw, u > 0.85f ? -0.45f : o.Pitch, 0);
				_h.Pose(at, u > 0.85f ? -0.3f : 0.1f, 0, flap, -0.6f, 0, u > 0.85f ? 0.4f : -0.1f, 0, 0);
				if (u >= 1)
				{
					if (o.To >= 0)
					{
						_used[o.To] = Math.Max(0, _used[o.To] - 1);
						Seat(o, o.To);
					}
					else
					{
						o.Mode = Mode.Ground;
						o.Timer = 4 + f.Rnd() * 6;
						o.Hx = o.X;
						o.Hz = o.Z;
						o.Hop = -1;
					}
				}
				continue;
			}
			if (o.Mode == Mode.Soar)
			{
				// A wide circle over the island on spread wings, the odd lazy wingbeat.
				o.Timer -= dt;
				o.Ang += dt * 0.28f;
				var R = MathF.Max(f.Island.Rx, f.Island.Rz) * 0.7f;
				float cx = f.Island.Cx + MathF.Cos(o.Ang) * R, cz = f.Island.Cz + MathF.Sin(o.Ang) * R;
				var cy = f.Top + 3.5f + MathF.Sin(o.Ang * 2 + o.Seed) * 0.8f;
				float ny = Field.Ease(o.Y, cy, 1.5f, dt), nx = Field.Ease(o.X, cx, 1.5f, dt), nz = Field.Ease(o.Z, cz, 1.5f, dt);
				if (MathF.Sqrt((nx - o.X) * (nx - o.X) + (nz - o.Z) * (nz - o.Z)) > 1e-5f) o.Yaw = Field.Turn(o.Yaw, MathF.Atan2(nx - o.X, nz - o.Z), 3 * dt);
				o.X = nx;
				o.Y = ny;
				o.Z = nz;
				var beat = MathF.Sin(t * 0.7f + o.Seed) > 0.6f;
				_h.Place(at, o.X, o.Y, o.Z, o.S, o.Yaw, 0, -0.35f);
				_h.Pose(at, 0, 0, beat ? MathF.Sin(t * st.Flap) * 0.8f : 0.1f, -0.6f, 0, -0.1f, 0, 0);
				if (o.Timer <= 0)
				{
					var p = FreePerch(-1, new Vector2(o.X, o.Z));
					var pp = _perches[p];
					FlyTo(o, pp.X, pp.Y, pp.Z, p);
				}
				continue;
			}
			var (td, tx, tz) = f.Threat(o.X, o.Y, o.Z);
			var low = o.Mode == Mode.Ground || _perches[o.Perch].Low;
			if (low && td < (o.Mode == Mode.Ground ? 1.7f : 1.3f))
			{
				// Off in a flutter, to a perch away from the Driftling.
				var p = FreePerch(o.Mode == Mode.Perch ? o.Perch : -1, new Vector2(2 * o.X - tx, 2 * o.Z - tz));
				var pp = _perches[p];
				FlyTo(o, pp.X, pp.Y, pp.Z, p);
				continue;
			}
			o.Timer -= dt;
			if (o.Timer <= 0)
			{
				if (st.Soars && f.Rnd() < 0.4f)
				{
					if (o.Mode == Mode.Perch) _used[o.Perch] = Math.Max(0, _used[o.Perch] - 1);
					o.Mode = Mode.Soar;
					o.Ang = MathF.Atan2(o.Z - f.Island.Cz, o.X - f.Island.Cx);
					o.Timer = 10 + f.Rnd() * 14;
				}
				else if (st.Forages && o.Mode == Mode.Perch && f.Rnd() < 0.5f)
				{
					var pp = _perches[o.Perch];
					if (f.Spot(pp.X, pp.Z, 1.4f, 1.5f, 8) is { } g) FlyTo(o, g.X, f.H(g.X, g.Y), g.Y, -1);
					else o.Timer = 3;
				}
				else
				{
					var p = FreePerch(o.Mode == Mode.Perch ? o.Perch : -1, new Vector2(o.X, o.Z));
					var pp = _perches[p];
					FlyTo(o, pp.X, pp.Y, pp.Z, p);
				}
				continue;
			}
			// Sitting or pottering: looking about, tail flicks, a song now and then.
			if (f.Rnd() < dt * 0.9f) o.LookGoal = (f.Rnd() - 0.5f) * 2.2f;
			if (f.Rnd() < dt * 0.5f) o.Flick = 1;
			if (o.Mode == Mode.Perch && f.Rnd() < dt * 0.08f) o.Sing = 2.2f;
			o.Look = Field.Ease(o.Look, o.LookGoal, 12, dt);
			o.Flick = MathF.Max(0, o.Flick - dt * 4);
			o.Sing = MathF.Max(0, o.Sing - dt);
			float y = o.Y, legs = 0, peck = 0;
			if (o.Mode == Mode.Ground)
			{
				// Little two-footed hops and pecks.
				if (o.Hop < 0 && f.Rnd() < dt * 1.5f)
				{
					var a = f.Rnd() * MathF.PI * 2;
					float nx = o.X + MathF.Cos(a) * 0.14f, nz = o.Z + MathF.Sin(a) * 0.14f;
					if (f.Open(nx, nz, 1.2f) && MathF.Sqrt((nx - o.Hx) * (nx - o.Hx) + (nz - o.Hz) * (nz - o.Hz)) < 1.2f)
					{
						o.Hop = 0;
						o.Fx = o.X;
						o.Fz = o.Z;
						o.Tx = nx;
						o.Tz = nz;
						o.Yaw = MathF.Atan2(nx - o.X, nz - o.Z);
					}
				}
				if (o.Hop >= 0)
				{
					o.Hop += dt / 0.16f;
					var u = MathF.Min(1, o.Hop);
					o.X = o.Fx + (o.Tx - o.Fx) * u;
					o.Z = o.Fz + (o.Tz - o.Fz) * u;
					o.Y = f.H(o.X, o.Z);
					y = o.Y + MathF.Sin(MathF.PI * u) * 0.05f;
					legs = -0.5f * MathF.Sin(MathF.PI * u);
					if (o.Hop >= 1) o.Hop = -1;
				}
				else peck = MathF.Pow(MathF.Max(0, MathF.Sin(t * 7 + o.Seed)), 6);
			}
			var song = o.Sing > 0 ? MathF.Abs(MathF.Sin(o.Sing * 9)) : 0;
			_h.Place(at, o.X, y, o.Z, o.S, o.Yaw, peck * 0.4f, 0);
			_h.Pose(at, peck * 0.9f - song * 0.35f, o.Look * (1 - peck), 0, legs, MathF.Sin(t * 1.7f + o.Seed) * 0.1f, 0.5f * o.Flick, st.Fold, 0.04f * song);
		}
	}
}

/**
 * Bats: roosting (hung upside down under the mushroom caps, or clinging to the big crystals) and
 * now and then off on a jittery flit round the island before going back. A Driftling passing under
 * a roost sends them off early.
 */
public sealed class Bats : ILife
{
	sealed class Bat
	{
		public int Roost;
		public bool Flying;
		public float X, Y, Z, Yaw, Tx, Ty, Tz, Retarget, Timer, Bank, S, Seed;
	}

	readonly List<Bat> _o = [];
	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly List<Roost> _roosts;

	public Bats(Herd herd, int at, int n, Field f, List<Roost> roosts, Color[] colours)
	{
		_h = herd;
		_at = at;
		_f = f;
		_roosts = roosts;
		for (var k = 0; k < n; k++)
		{
			var r = k % roosts.Count;
			var p = roosts[r].P;
			var o = new Bat { Roost = r, Flying = k % 3 == 2, X = p.X, Y = p.Y, Z = p.Z, Yaw = roosts[r].Yaw, Tx = p.X, Ty = p.Y, Tz = p.Z };
			o.Timer = 4 + f.Rnd() * 14;
			o.S = 0.9f + f.Rnd() * 0.25f;
			o.Seed = f.Rnd() * 100;
			_o.Add(o);
			herd.Tint(at + k, colours[k % colours.Length]);
		}
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			var at = _at + i;
			var r = _roosts[o.Roost];
			o.Timer -= dt;
			if (!o.Flying)
			{
				var (td, _, _) = f.Threat(r.P.X, r.P.Y - 1.5f, r.P.Z);
				if (o.Timer <= 0 || td < 1.4f)
				{
					o.Flying = true;
					o.Timer = 10 + f.Rnd() * 16;
					o.Retarget = 0;
				}
				// Hanging: wings wrapped, a little sway.
				var sway = MathF.Sin(t * 0.9f + o.Seed) * 0.06f;
				if (r.Hang) _h.Place(at, r.P.X, r.P.Y, r.P.Z, o.S, r.Yaw, sway, MathF.PI);
				else _h.Place(at, r.P.X, r.P.Y, r.P.Z, o.S, r.Yaw, -1.2f + sway * 0.3f, 0);
				_h.Pose(at, 0, 0, -1.25f + MathF.Sin(t * 0.6f + o.Seed) * 0.05f, 0);
				o.X = r.P.X;
				o.Y = r.P.Y;
				o.Z = r.P.Z;
				continue;
			}
			// Flitting: zig-zag toward targets picked every half second or so, home when tired.
			var going = o.Timer <= 0;
			o.Retarget -= dt;
			if (going)
			{
				o.Tx = r.P.X;
				o.Ty = r.P.Y;
				o.Tz = r.P.Z;
			}
			else if (o.Retarget <= 0)
			{
				o.Retarget = 0.5f + f.Rnd() * 0.9f;
				var a = f.Rnd() * MathF.PI * 2;
				var d0 = MathF.Sqrt(f.Rnd()) * 0.8f;
				o.Tx = f.Island.Cx + MathF.Cos(a) * f.Island.Rx * d0;
				o.Tz = f.Island.Cz + MathF.Sin(a) * f.Island.Rz * d0;
				o.Ty = MathF.Max(f.H(o.Tx, o.Tz), f.Top - 2) + 1.4f + f.Rnd() * 3;
			}
			float dx = o.Tx - o.X, dy = o.Ty - o.Y, dz = o.Tz - o.Z, d = MathF.Sqrt(dx * dx + dy * dy + dz * dz);
			var want = MathF.Atan2(dx, dz);
			var before = o.Yaw;
			o.Yaw = Field.Turn(o.Yaw, want, 5 * dt);
			o.Bank = Field.Ease(o.Bank, Math.Clamp((o.Yaw - before) / MathF.Max(dt, 1e-3f) * 0.25f, -0.7f, 0.7f), 6, dt);
			var v = MathF.Min(d, (going && d < 2 ? 1.2f : 2.6f) * dt);
			o.X += MathF.Sin(o.Yaw) * v;
			o.Z += MathF.Cos(o.Yaw) * v;
			o.Y += Math.Clamp(dy, -1, 1) * 1.6f * dt;
			// Not through a Driftling.
			for (var pi = 0; pi < f.Driftlings.Count; pi++)
			{
				var p = f.Driftlings[pi];
				if ((p.X - o.X) * (p.X - o.X) + (p.Z - o.Z) * (p.Z - o.Z) < 1 && o.Y < p.Y + 1.2f) o.Y = p.Y + 1.2f;
			}
			_h.Place(at, o.X, o.Y, o.Z, o.S, o.Yaw, 0, -o.Bank);
			_h.Pose(at, 0, 0, MathF.Sin(t * 24 + o.Seed) * 0.95f, 0);
			if (going && d < 0.25f)
			{
				o.Flying = false;
				o.Timer = 8 + f.Rnd() * 16;
			}
		}
	}
}

/** Soft puffs in one draw: chimney smoke curling up from the cottages, and splashes where fish leap and frogs plop. */
public sealed class Puffs : ILife
{
	public readonly GlowParticles Fx;
	readonly List<Vector3> _chimneys;
	readonly int _smoke;
	readonly float[] _life;
	readonly (float x, float y, float z, float vx, float vy, float vz, float age)[] _drops;
	int _next;
	readonly Random _rnd = new(13);

	public Puffs(List<Vector3> chimneys, int perChimney, int splashes)
	{
		_chimneys = chimneys;
		_smoke = chimneys.Count * perChimney;
		Fx = new GlowParticles(Math.Max(1, _smoke + splashes), false) { Name = "Puffs" };
		_life = new float[_smoke];
		for (var i = 0; i < _smoke; i++) _life[i] = i % perChimney / (float)perChimney;
		_drops = new (float, float, float, float, float, float, float)[splashes];
		for (var i = 0; i < splashes; i++) _drops[i] = (0, -999, 0, 0, 0, 0, 9);
		Fx.Commit();
	}

	/** A splash at the water's surface: n droplets thrown up and out. */
	public void Splash(float x, float y, float z, int n)
	{
		for (var k = 0; k < n && _drops.Length > 0; k++)
		{
			var a = k / (float)n * MathF.PI * 2 + (float)_rnd.NextDouble() * 0.5f;
			var v = 0.5f + (float)_rnd.NextDouble() * 0.5f;
			_drops[_next] = (x, y + 0.02f, z, MathF.Cos(a) * v * 0.6f, 1.2f + (float)_rnd.NextDouble() * 0.9f, MathF.Sin(a) * v * 0.6f, 0);
			_next = (_next + 1) % _drops.Length;
		}
	}

	public void Update(float t, float dt)
	{
		float[] P = Fx.Pos, C = Fx.Col;
		var per = _chimneys.Count > 0 ? _smoke / (float)_chimneys.Count : 1;
		for (var i = 0; i < _smoke; i++)
		{
			var s = _chimneys[(int)MathF.Floor(i / per)];
			_life[i] = (_life[i] + dt * 0.11f) % 1;
			var l = _life[i];
			// Rising, swelling, curling on the breeze, and thinning away.
			P[i * 4] = s.X + MathF.Sin(l * 5 + i) * l * 0.45f + l * 0.9f;
			P[i * 4 + 1] = s.Y + l * 3.4f;
			P[i * 4 + 2] = s.Z + MathF.Cos(l * 4 + i) * l * 0.35f + l * 0.3f;
			P[i * 4 + 3] = 0.22f + l * 1.0f;
			C[i * 4] = 0.95f;
			C[i * 4 + 1] = 0.92f;
			C[i * 4 + 2] = 0.9f;
			C[i * 4 + 3] = MathF.Sin(MathF.Min(1, l * 1.4f) * MathF.PI) * 0.22f;
		}
		for (var k = 0; k < _drops.Length; k++)
		{
			var i = _smoke + k;
			var d = _drops[k];
			if (d.age > 0.8f)
			{
				P[i * 4 + 1] = -999;
				C[i * 4 + 3] = 0;
				continue;
			}
			d.age += dt;
			d.vy -= 5.5f * dt;
			d.x += d.vx * dt;
			d.y += d.vy * dt;
			d.z += d.vz * dt;
			_drops[k] = d;
			P[i * 4] = d.x;
			P[i * 4 + 1] = d.y;
			P[i * 4 + 2] = d.z;
			P[i * 4 + 3] = 0.05f + d.age * 0.04f;
			C[i * 4] = 0.9f;
			C[i * 4 + 1] = 0.97f;
			C[i * 4 + 2] = 1;
			C[i * 4 + 3] = (1 - d.age / 0.8f) * 0.75f;
		}
		Fx.Commit();
	}
}
