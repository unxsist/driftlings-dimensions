using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World.Critters;

/** A splash on the water (droplets), from the critters' puffs. */
public delegate void Splash(float x, float y, float z, int n);

/** Where along a brook water life keeps to (clear of the spring and the waterfall's lip). */
static class Banks
{
	public const float Head = 0.8f, Lip = 2.4f;
}

/**
 * A mother duck paddling up and down a brook with her ducklings in a row behind her, following the
 * very line she swam (apps/game/src/v2/world/critters/water.ts). She turns at the ends, bobs, now
 * and then tips up tail-first to dabble, and paddles off faster when a Driftling comes to the bank.
 */
public sealed class DuckFamily : ILife
{
	readonly Herd _mum;
	readonly int _mumAt;
	readonly Herd? _kidsHerd;
	readonly int _kidAt;
	readonly Field _f;
	readonly Brook _b;
	float _s, _v, _dirn = 1, _lat, _latGoal = 0.3f, _x, _z, _y, _yaw, _dabble = -1, _next;
	readonly float[] _trail = new float[512 * 3];
	int _head, _filled;
	float _lastX = float.NaN, _lastZ = float.NaN;
	readonly List<(float yaw, float dab, float seed)> _kids = [];

	public DuckFamily(Herd mum, int mumAt, Herd? ducklings, int kidAt, int kids, Field f, Brook brook)
	{
		_mum = mum;
		_mumAt = mumAt;
		_kidsHerd = ducklings;
		_kidAt = kidAt;
		_f = f;
		_b = brook;
		_s = Banks.Head + f.Rnd() * MathF.Max(0.1f, brook.Length - Banks.Head - Banks.Lip);
		_next = 6 + f.Rnd() * 10;
		for (var k = 0; k < kids; k++) _kids.Add((0, -1, f.Rnd() * 100));
		Update(0, 0);
	}

	public void Update(float t, float dt)
	{
		var b = _b;
		var f = _f;
		var (td, tx, tz) = f.Threat(_x, _y, _z);
		var startled = td < 1.5f;
		float lo = Banks.Head, hi = MathF.Max(lo + 0.5f, b.Length - Banks.Lip);
		if (_s > hi && _dirn > 0) _dirn = -1;
		if (_s < lo && _dirn < 0) _dirn = 1;
		if (startled && _dabble < 0)
		{
			b.At(_s, out var d0);
			var away = (_x - tx) * d0.X + (_z - tz) * d0.Z;
			_dirn = away >= 0 ? 1 : -1;
			if ((_dirn > 0 && _s > hi - 0.3f) || (_dirn < 0 && _s < lo + 0.3f)) _dirn = -_dirn;
		}
		_next -= dt;
		if (_next <= 0 && _dabble < 0 && !startled)
		{
			_dabble = 0;
			_next = 9 + f.Rnd() * 14;
		}
		if (_dabble >= 0)
		{
			_dabble += dt / 2.6f;
			if (_dabble >= 1) _dabble = -1;
		}
		var want = _dabble >= 0 ? 0 : _dirn * (startled ? 0.5f : 0.17f);
		_v = Field.Ease(_v, want, startled ? 3 : 0.9f, dt);
		_s += _v * dt;
		if (f.Rnd() < dt * 0.15f) _latGoal = (f.Rnd() - 0.5f) * 0.8f;
		_lat = Field.Ease(_lat, _latGoal * (MathF.Abs(_v) > 0.05f ? 1 : 0.6f), 0.6f, dt);
		var at = b.At(_s, out var dir);
		var side = new Vector3(-dir.Z, 0, dir.X);
		float nx = at.X + side.X * _lat, nz = at.Z + side.Z * _lat;
		if (dt > 0 && (nx != _x || nz != _z))
		{
			var mv = MathF.Sqrt((nx - _x) * (nx - _x) + (nz - _z) * (nz - _z));
			if (mv > 1e-5f) _yaw = Field.Turn(_yaw, MathF.Atan2(nx - _x, nz - _z), 2.5f * dt);
		}
		else if (dt == 0) _yaw = MathF.Atan2(dir.X * _dirn, dir.Z * _dirn);
		_x = nx;
		_z = nz;
		_y = at.Y;
		// Her wake, for the ducklings to follow.
		if (!(MathF.Sqrt((_x - _lastX) * (_x - _lastX) + (_z - _lastZ) * (_z - _lastZ)) < 0.03f))
		{
			_head = (_head + 1) % 512;
			_trail[_head * 3] = _x;
			_trail[_head * 3 + 1] = _y;
			_trail[_head * 3 + 2] = _z;
			_filled = Math.Min(512, _filled + 1);
			_lastX = _x;
			_lastZ = _z;
		}
		var dab = _dabble >= 0 ? MathF.Sin(MathF.Min(1, _dabble * 1.4f) * MathF.PI) : 0;
		var bob = MathF.Sin(t * 2.1f) * 0.006f;
		_mum.Place(_mumAt, _x, _y + 0.03f + bob - dab * 0.05f, _z, 1, _yaw, 1.75f * Field.Smooth(dab), MathF.Sin(t * 1.3f) * 0.04f);
		_mum.Pose(_mumAt, MathF.Sin(t * 0.9f) * 0.1f * (1 - dab), MathF.Sin(t * 0.5f) * 0.3f * (1 - dab), startled ? MathF.Sin(t * 22) * 0.5f : 0, 0,
			MathF.Sin(t * (dab > 0 ? 14 : 3)) * (0.15f + dab * 0.3f), 0.2f * dab, 1.5f, 0);
		if (_kidsHerd == null) return;
		for (var i = 0; i < _kids.Count; i++)
		{
			var (kyaw, kdab, seed) = _kids[i];
			var back = 0.42f + i * 0.27f;
			var steps = Math.Min(_filled - 1, (int)MathF.Round(back / 0.03f));
			int j = ((_head - Math.Max(0, steps)) % 512 + 512) % 512, j2 = (j - 1 + 512) % 512;
			float x = _trail[j * 3], y = _trail[j * 3 + 1], z = _trail[j * 3 + 2];
			if (_filled < 2)
			{
				x = _x - MathF.Sin(_yaw) * back;
				z = _z - MathF.Cos(_yaw) * back;
				y = _y;
			}
			float px = _trail[j2 * 3], pz = _trail[j2 * 3 + 2];
			if (_filled > 2 && MathF.Sqrt((x - px) * (x - px) + (z - pz) * (z - pz)) > 1e-4f) kyaw = Field.Turn(kyaw, MathF.Atan2(x - px, z - pz), 4 * MathF.Max(dt, 0.016f));
			var wob = MathF.Sin(t * 3 + seed) * 0.03f;
			if (kdab < 0 && dab > 0.5f && f.Rnd() < dt * 0.6f) kdab = 0;
			if (kdab >= 0) kdab = kdab + dt / 1.6f >= 1 ? -1 : kdab + dt / 1.6f;
			var kd = kdab >= 0 ? MathF.Sin(kdab * MathF.PI) : 0;
			_kids[i] = (kyaw, kdab, seed);
			_kidsHerd.Place(_kidAt + i, x + MathF.Cos(kyaw) * wob, y + 0.03f + MathF.Sin(t * 2.7f + seed) * 0.005f, z - MathF.Sin(kyaw) * wob, 1, kyaw, 1.6f * Field.Smooth(kd), 0);
			_kidsHerd.Pose(_kidAt + i, MathF.Sin(t * 1.7f + seed) * 0.15f, MathF.Sin(t * 0.9f + seed) * 0.4f, startled ? MathF.Sin(t * 25 + i) * 0.6f : MathF.Max(0, MathF.Sin(t * 0.7f + seed)) * 0.2f, 0,
				MathF.Sin(t * 6 + seed) * 0.2f, 0, 0, 0);
		}
	}
}

/** Koi gliding under a brook's surface, now and then leaping clear in a bright arc with a splash. */
public sealed class Leapers : ILife
{
	sealed class Fish
	{
		public float S, Dirn, Lat, Leap = -1, Wait, Fx, Fz, Tx, Tz, Y0, Y1, Yaw, Seed;
	}

	readonly List<Fish> _fish = [];
	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly Brook _b;
	readonly Splash _splash;

	public Leapers(Herd herd, int at, int n, Field f, Brook brook, Splash splash)
	{
		_h = herd;
		_at = at;
		_f = f;
		_b = brook;
		_splash = splash;
		for (var k = 0; k < n; k++)
		{
			var o = new Fish();
			o.S = Banks.Head + f.Rnd() * MathF.Max(0.1f, brook.Length - Banks.Head - Banks.Lip);
			o.Dirn = f.Rnd() < 0.5f ? 1 : -1;
			o.Lat = (f.Rnd() - 0.5f) * 0.6f;
			o.Wait = 8 + f.Rnd() * 14;
			o.Seed = f.Rnd() * 100;
			_fish.Add(o);
		}
	}

	public void Update(float t, float dt)
	{
		var b = _b;
		float lo = Banks.Head, hi = MathF.Max(lo + 0.5f, b.Length - Banks.Lip);
		for (var i = 0; i < _fish.Count; i++)
		{
			var o = _fish[i];
			if (o.Leap < 0)
			{
				o.S += o.Dirn * 0.12f * dt;
				if (o.S > hi) o.Dirn = -1;
				if (o.S < lo) o.Dirn = 1;
				var p = b.At(o.S, out var dir);
				var side = new Vector3(-dir.Z, 0, dir.X);
				var lat = o.Lat + MathF.Sin(t * 0.7f + o.Seed) * 0.15f;
				o.Yaw = MathF.Atan2(dir.X * o.Dirn, dir.Z * o.Dirn);
				_h.Place(_at + i, p.X + side.X * lat, p.Y - 0.13f, p.Z + side.Z * lat, 1, o.Yaw, 0, 0);
				_h.Pose(_at + i, 0, 0, 0, 0, MathF.Sin(t * 5 + o.Seed) * 0.35f, 0, 0, 0);
				o.Wait -= dt;
				if (o.Wait <= 0)
				{
					// Leap: from here, forward along the brook, clear of the water.
					var s1 = Math.Clamp(o.S + o.Dirn * 0.95f, lo, hi);
					o.Fx = p.X + side.X * lat;
					o.Fz = p.Z + side.Z * lat;
					o.Y0 = p.Y;
					var q = b.At(s1);
					o.Tx = q.X + side.X * lat;
					o.Tz = q.Z + side.Z * lat;
					o.Y1 = q.Y;
					o.S = s1;
					o.Leap = 0;
					o.Wait = 18 + _f.Rnd() * 22;
					_splash(o.Fx, o.Y0, o.Fz, 7);
				}
				continue;
			}
			o.Leap += dt / 0.8f;
			var u = MathF.Min(1, o.Leap);
			float x = o.Fx + (o.Tx - o.Fx) * u, z = o.Fz + (o.Tz - o.Fz) * u;
			var y = o.Y0 + (o.Y1 - o.Y0) * u - 0.13f + MathF.Sin(MathF.PI * u) * 0.62f;
			var pitch = -MathF.Cos(MathF.PI * u) * 1.1f;
			_h.Place(_at + i, x, y, z, 1, MathF.Atan2(o.Tx - o.Fx, o.Tz - o.Fz), pitch, MathF.Sin(u * MathF.PI * 2) * 0.2f);
			_h.Pose(_at + i, 0, 0, 0, 0, MathF.Sin(t * 22 + o.Seed) * 0.6f, 0, 0, 0);
			if (o.Leap >= 1)
			{
				o.Leap = -1;
				_splash(o.Tx, o.Y1, o.Tz, 9);
			}
		}
	}
}

/**
 * Lily pads floating at a brook's edges (some with a pink bloom), and frogs sitting on them:
 * croaking, hopping pad to pad, and plopping into the water when a Driftling comes to the bank, to
 * pop up again on a pad a little later.
 */
public sealed class LilyPond : ILife
{
	sealed class Pad
	{
		public float X, Y, Z, Yaw, Dip, Seed;
		public bool Bloom;
	}

	sealed class Frog
	{
		public int PadAt, To;
		public float X, Y, Z, Yaw, Jump = -1, Fx, Fy, Fz, Tx, Ty, Tz, Under, Croak, Wait, S, Seed;
	}

	readonly List<Pad> _pads = [];
	readonly List<Frog> _frogs = [];
	readonly Herd _padHerd;
	readonly int _padAt;
	readonly Herd? _frogHerd;
	readonly int _frogAt;
	readonly Field _f;
	readonly Splash _splash;

	public LilyPond(Herd padHerd, int padAt, int padCount, Herd? frogHerd, int frogAt, int frogCount, Field f, Brook brook, Color[] colours, Splash splash)
	{
		_padHerd = padHerd;
		_padAt = padAt;
		_frogHerd = frogHerd;
		_frogAt = frogAt;
		_f = f;
		_splash = splash;
		float lo = Banks.Head + 0.4f, hi = MathF.Max(lo + 0.5f, brook.Length - Banks.Lip - 0.4f);
		for (var k = 0; k < padCount; k++)
		{
			var s = lo + (k + 0.5f) / padCount * (hi - lo) + (f.Rnd() - 0.5f) * 0.6f;
			var p = brook.At(s, out var dir);
			var sgn = k % 2 == 0 ? 1 : -1;
			var lat = sgn * (0.42f + f.Rnd() * 0.25f);
			var pad = new Pad { X = p.X - dir.Z * lat, Y = p.Y + 0.008f, Z = p.Z + dir.X * lat };
			pad.Yaw = f.Rnd() * MathF.PI * 2;
			pad.Seed = f.Rnd() * 100;
			pad.Bloom = f.Rnd() < 0.45f;
			_pads.Add(pad);
		}
		for (var k = 0; k < frogCount && k < padCount; k++)
		{
			var at = (int)MathF.Floor((k + 0.5f) * (padCount / (float)frogCount));
			var p = _pads[at];
			var fr = new Frog { PadAt = at, X = p.X, Y = p.Y, Z = p.Z, To = at };
			fr.Yaw = f.Rnd() * MathF.PI * 2;
			fr.Wait = 6 + f.Rnd() * 10;
			fr.S = 0.95f + f.Rnd() * 0.2f;
			fr.Seed = f.Rnd() * 100;
			_frogs.Add(fr);
			frogHerd?.Tint(frogAt + k, colours[k % colours.Length]);
		}
		Update(0, 0);
	}

	int FreePad(float nx, float nz, float maxD, int except)
	{
		int best = -1;
		var bd = float.PositiveInfinity;
		for (var i = 0; i < _pads.Count; i++)
		{
			if (i == except || _frogs.Exists(fr => fr.PadAt == i || fr.To == i)) continue;
			var p = _pads[i];
			var d = MathF.Sqrt((p.X - nx) * (p.X - nx) + (p.Z - nz) * (p.Z - nz));
			if (d < maxD && d + _f.Rnd() * 0.8f < bd)
			{
				bd = d;
				best = i;
			}
		}
		return best;
	}

	static void Jump(Frog fr, float tx, float ty, float tz, int to)
	{
		fr.Fx = fr.X;
		fr.Fy = fr.Y;
		fr.Fz = fr.Z;
		fr.Tx = tx;
		fr.Ty = ty;
		fr.Tz = tz;
		fr.To = to;
		fr.Jump = 0;
		fr.Yaw = MathF.Atan2(tx - fr.X, tz - fr.Z);
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		for (var i = 0; i < _pads.Count; i++)
		{
			var p = _pads[i];
			p.Dip = MathF.Max(0, p.Dip - dt * 0.8f);
			_padHerd.Place(_padAt + i, p.X, p.Y + MathF.Sin(t * 1.3f + p.Seed) * 0.004f - p.Dip * 0.025f, p.Z, 1, p.Yaw + MathF.Sin(t * 0.2f + p.Seed) * 0.08f, 0, 0);
			// A bloom on some; the others keep theirs tucked under the pad.
			_padHerd.Pose(_padAt + i, p.Bloom ? 0 : MathF.PI, 0, 0, 0);
		}
		if (_frogHerd == null) return;
		for (var i = 0; i < _frogs.Count; i++)
		{
			var fr = _frogs[i];
			var at = _frogAt + i;
			if (fr.Under > 0)
			{
				fr.Under -= dt;
				_frogHerd.Hide(at);
				if (fr.Under <= 0)
				{
					var pad = FreePad(fr.X, fr.Z, 6, -1);
					if (pad < 0)
					{
						fr.Under = 1;
						continue;
					}
					var p = _pads[pad];
					fr.PadAt = fr.To = pad;
					fr.Jump = 0;
					fr.Fx = p.X + MathF.Sin(fr.Yaw) * 0.25f;
					fr.Fz = p.Z + MathF.Cos(fr.Yaw) * 0.25f;
					fr.Fy = p.Y - 0.15f;
					fr.Tx = p.X;
					fr.Ty = p.Y;
					fr.Tz = p.Z;
					_splash(fr.Fx, p.Y, fr.Fz, 5);
				}
				continue;
			}
			if (fr.Jump >= 0)
			{
				fr.Jump += dt / 0.55f;
				var u = MathF.Min(1, fr.Jump);
				fr.X = fr.Fx + (fr.Tx - fr.Fx) * u;
				fr.Z = fr.Fz + (fr.Tz - fr.Fz) * u;
				fr.Y = fr.Fy + (fr.Ty - fr.Fy) * u + MathF.Sin(MathF.PI * u) * 0.25f;
				_frogHerd.Place(at, fr.X, fr.Y, fr.Z, fr.S, fr.Yaw, -0.6f * MathF.Cos(MathF.PI * u), 0);
				_frogHerd.Pose(at, 0, 0, 0, 1.2f * MathF.Sin(MathF.PI * u), 0, 0, 0, 0.15f * MathF.Sin(MathF.PI * u));
				if (fr.Jump >= 1)
				{
					fr.Jump = -1;
					if (fr.To < 0)
					{
						_splash(fr.X, fr.Ty, fr.Z, 8);
						fr.Under = 3 + f.Rnd() * 4;
						fr.PadAt = -1;
					}
					else
					{
						fr.PadAt = fr.To;
						_pads[fr.PadAt].Dip = 1;
					}
				}
				continue;
			}
			var pd = _pads[fr.PadAt];
			fr.X = pd.X;
			fr.Z = pd.Z;
			fr.Y = pd.Y + MathF.Sin(t * 1.3f + pd.Seed) * 0.004f - pd.Dip * 0.025f;
			var (td, tx, tz) = f.Threat(fr.X, fr.Y, fr.Z);
			fr.Wait -= dt;
			if (td < 1.6f)
			{
				// Plop: a hop away from the bank into open water.
				float ax = fr.X - tx, az = fr.Z - tz, ad = MathF.Sqrt(ax * ax + az * az);
				if (ad == 0) ad = 1;
				Jump(fr, fr.X + ax / ad * 0.45f, fr.Y - 0.2f, fr.Z + az / ad * 0.45f, -1);
				continue;
			}
			if (fr.Wait <= 0)
			{
				fr.Wait = 12 + f.Rnd() * 16;
				if (f.Rnd() < 0.5f)
				{
					var to = FreePad(fr.X, fr.Z, 1.8f, fr.PadAt);
					if (to >= 0)
					{
						var q = _pads[to];
						Jump(fr, q.X, q.Y, q.Z, to);
						continue;
					}
				}
				fr.Croak = 1.6f;
				fr.Yaw += (f.Rnd() - 0.5f) * 1.2f;
			}
			fr.Croak = MathF.Max(0, fr.Croak - dt);
			var puff = fr.Croak > 0 ? MathF.Max(0, MathF.Sin(fr.Croak * 12)) : 0;
			_frogHerd.Place(at, fr.X, fr.Y, fr.Z, fr.S, fr.Yaw, 0, 0);
			_frogHerd.Pose(at, 0, 0, 0, 0, 0, 0, 0, -0.12f * puff + 0.01f * MathF.Sin(t * 2 + fr.Seed));
		}
	}
}

/** Dragonflies over the water: hovering still on a blur of wings, then darting off somewhere new. */
public sealed class Darters : ILife
{
	sealed class Fly
	{
		public float X, Y, Z, Fx, Fy, Fz, Tx, Ty, Tz, Dart = -1, Wait, Yaw, S, Seed;
	}

	readonly List<Fly> _flies = [];
	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly Brook _b;

	public Darters(Herd herd, int at, int n, Field f, Brook brook, Color[] colours)
	{
		_h = herd;
		_at = at;
		_f = f;
		_b = brook;
		for (var k = 0; k < n; k++)
		{
			var p = Pick();
			var o = new Fly { X = p.X, Y = p.Y, Z = p.Z, Fx = p.X, Fy = p.Y, Fz = p.Z, Tx = p.X, Ty = p.Y, Tz = p.Z };
			o.Wait = f.Rnd() * 3;
			o.Yaw = f.Rnd() * MathF.PI * 2;
			o.S = 0.9f + f.Rnd() * 0.3f;
			o.Seed = f.Rnd() * 100;
			_flies.Add(o);
			herd.Tint(at + k, colours[k % colours.Length]);
		}
	}

	Vector3 Pick()
	{
		var p = _b.At(Banks.Head + _f.Rnd() * MathF.Max(0.1f, _b.Length - Banks.Head - Banks.Lip), out var dir);
		var lat = (_f.Rnd() - 0.5f) * 1.6f;
		return new Vector3(p.X - dir.Z * lat, p.Y + 0.3f + _f.Rnd() * 0.5f, p.Z + dir.X * lat);
	}

	public void Update(float t, float dt)
	{
		for (var i = 0; i < _flies.Count; i++)
		{
			var o = _flies[i];
			if (o.Dart >= 0)
			{
				o.Dart += dt / 0.4f;
				var u = Field.Smooth(MathF.Min(1, o.Dart));
				o.X = o.Fx + (o.Tx - o.Fx) * u;
				o.Y = o.Fy + (o.Ty - o.Fy) * u;
				o.Z = o.Fz + (o.Tz - o.Fz) * u;
				if (o.Dart >= 1)
				{
					o.Dart = -1;
					o.Wait = 1 + _f.Rnd() * 3.5f;
				}
			}
			else
			{
				o.Wait -= dt;
				if (o.Wait <= 0)
				{
					// Dart: mostly short hops along the water, sometimes a long sweep.
					var p = Pick();
					var here = new Vector3(o.X, o.Y, o.Z);
					if (p.DistanceTo(here) > 2.5f) p = here.Lerp(p, 2.5f / p.DistanceTo(here));
					o.Fx = o.X;
					o.Fy = o.Y;
					o.Fz = o.Z;
					o.Tx = p.X;
					o.Ty = p.Y;
					o.Tz = p.Z;
					o.Dart = 0;
					o.Yaw = MathF.Atan2(p.X - o.X, p.Z - o.Z);
				}
			}
			var hover = o.Dart < 0 ? MathF.Sin(t * 3 + o.Seed) * 0.02f : 0;
			_h.Place(_at + i, o.X, o.Y + hover, o.Z, o.S, o.Yaw, 0, o.Dart >= 0 ? 0.25f * MathF.Sin(o.Dart * MathF.PI) : 0);
			_h.Pose(_at + i, 0, 0, MathF.Sin(t * 70 + o.Seed) * 0.35f, 0);
		}
	}
}
