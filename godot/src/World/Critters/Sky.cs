using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World.Critters;

/**
 * A great felt sky whale (apps/game/src/v2/world/critters/sky.ts) that now and then rises out of
 * the cloud sea where the camera will see it (behind the play, over the far rim, if it can), glides
 * past in a long slow arc, flukes beating and starry back glowing, and sinks back into the clouds.
 * The first pass comes in the first half minute, then one every three or four minutes.
 */
public sealed class SkyWhale : ILife
{
	/** The cloud sea's top, how long a pass lasts and how wide it is. */
	const float Clouds = -30, Pass = 100, Span = 1.5f;
	/** Where a pass may go, in turn: round from the camera's side (radians) and out (× its usual radius). */
	static readonly (float off, float k)[] Ways = [(MathF.PI, 1), (MathF.PI, 1.3f), (MathF.PI - 0.8f, 1), (MathF.PI + 0.8f, 1), (1.5f, 0.9f), (-1.5f, 0.9f), (0.8f, 0.8f), (-0.8f, 0.8f), (0, 0.75f)];

	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly Camera3D _camera;
	readonly float _r0;
	float _r, _lift = -8, _pass = -1, _a0, _dir = 1, _y = Clouds;
	readonly Rhythm _rhythm;

	public SkyWhale(Herd herd, int at, Field f, Camera3D camera, Color colour)
	{
		_h = herd;
		_at = at;
		_f = f;
		_camera = camera;
		_r0 = _r = MathF.Max(f.Island.Rx, f.Island.Rz) * 1.5f + 16;
		_rhythm = new Rhythm(f, (18, 32), (150, 230));
		herd.Tint(at, colour, 0.9f);
		herd.Hide(at);
	}

	/** Whether the camera would see the whale there: in the frame (clear of the shelf below), the island not in the way. */
	bool Sees(float x, float y, float z)
	{
		var at = new Vector3(x, y, z);
		if (_camera.IsPositionBehind(at)) return false;
		var vp = _camera.GetViewport().GetVisibleRect().Size;
		var s = _camera.UnprojectPosition(at);
		float px = s.X / vp.X * 2 - 1, py = 1 - s.Y / vp.Y * 2;
		if (!(MathF.Abs(px) < 0.9f && py > -0.5f && py < 0.85f)) return false;
		var c = _camera.GlobalPosition;
		for (var k = 1; k < 24; k++)
		{
			var u = k / 24f;
			float qx = c.X + (x - c.X) * u, qy = c.Y + (y - c.Y) * u, qz = c.Z + (z - c.Z) * u;
			if (_f.Land(qx, qz) && qy < _f.H(qx, qz) + 1) return false;
		}
		return true;
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		if (_pass < 0)
		{
			if (!_rhythm.Due(dt)) return;
			var cam = _camera.GlobalPosition;
			var camAz = MathF.Atan2(cam.Z - f.Island.Cz, cam.X - f.Island.Cx);
			var lifts = new List<float>();
			for (var l = -28; l <= 8; l += 4) if (f.Top + l > Clouds + 8) lifts.Add(l);
			var mid = float.NaN;
			foreach (var (off, k) in Ways)
			{
				foreach (var lift in lifts)
				{
					float R = _r0 * k, y = f.Top + lift, a = camAz + off;
					var all = true;
					foreach (var du in new[] { -0.18f, 0, 0.18f })
						if (!Sees(f.Island.Cx + MathF.Cos(a + du * Span) * R, y, f.Island.Cz + MathF.Sin(a + du * Span) * R))
						{
							all = false;
							break;
						}
					if (!all) continue;
					_lift = lift;
					_r = R;
					mid = a;
					break;
				}
				if (!float.IsNaN(mid)) break;
			}
			if (float.IsNaN(mid))
			{
				_rhythm.Later(20);
				return;
			}
			_dir = f.Rnd() < 0.5f ? 1 : -1;
			_a0 = mid - _dir * Span / 2;
			_pass = 0;
			_y = Clouds - 8;
		}
		_pass += dt;
		var u = _pass / Pass;
		if (u >= 1)
		{
			_pass = -1;
			_rhythm.Again();
			_h.Hide(_at);
			return;
		}
		var ang = _a0 + _dir * Span * u;
		float x = f.Island.Cx + MathF.Cos(ang) * _r, z = f.Island.Cz + MathF.Sin(ang) * _r;
		static float S(float u, float a, float b)
		{
			var k = Math.Clamp((u - a) / (b - a), 0, 1);
			return k * k * (3 - 2 * k);
		}
		var up = S(u, 0, 0.33f) * (1 - S(u, 0.67f, 1));
		var cruise = f.Top + _lift + MathF.Sin(t * 0.05f) * 2;
		var yy = Clouds - 8 + (cruise - (Clouds - 8)) * up;
		var speed = _r * Span / Pass;
		var climb = MathF.Max(-0.5f, MathF.Min(0.5f, MathF.Atan2((yy - _y) / MathF.Max(dt, 1e-3f), speed)));
		_y = yy;
		var yaw = MathF.Atan2(-MathF.Sin(ang) * _dir, MathF.Cos(ang) * _dir);
		_h.Place(_at, x, yy, z, 2.2f, yaw, -climb, MathF.Sin(t * 0.3f) * 0.06f + 0.12f * _dir);
		_h.Pose(_at, 0, 0, MathF.Sin(t * 0.9f + 1) * 0.25f, 0, 0, MathF.Sin(t * 0.9f) * 0.4f, 0, MathF.Sin(t * 0.45f) * 0.015f);
	}
}

/** Now and then a flock of swifts crosses the sky high over the island in a loose V. */
public sealed class Flock : ILife
{
	readonly Herd _h;
	readonly int _at, _n;
	readonly Field _f;
	readonly Rhythm _rhythm;
	float _t0 = -1, _dur = 1;
	Vector3 _from, _dir, _side;

	public Flock(Herd herd, int at, int n, Field f, Color[] colours)
	{
		_h = herd;
		_at = at;
		_n = n;
		_f = f;
		_rhythm = new Rhythm(f, (35, 70), (130, 240));
		for (var k = 0; k < n; k++)
		{
			herd.Tint(at + k, colours[k % colours.Length]);
			herd.Hide(at + k);
		}
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		var reach = MathF.Max(f.Island.Rx, f.Island.Rz);
		if (_t0 < 0)
		{
			if (!_rhythm.Due(dt)) return;
			// A new crossing: over the island, from one side of the sky to the other.
			var a = f.Rnd() * MathF.PI * 2;
			var R = reach * 2 + 25;
			_dir = new Vector3(MathF.Cos(a), 0, MathF.Sin(a));
			_side = new Vector3(-_dir.Z, 0, _dir.X);
			var off = (f.Rnd() - 0.5f) * reach;
			_from = new Vector3(f.Island.Cx, f.Top + 7 + f.Rnd() * 5, f.Island.Cz) - _dir * R + _side * off;
			_dur = 2 * R / 4.5f;
			_t0 = t;
		}
		var u = (t - _t0) / _dur;
		if (u > 1)
		{
			_t0 = -1;
			_rhythm.Again();
			for (var k = 0; k < _n; k++) _h.Hide(_at + k);
			return;
		}
		var yaw = MathF.Atan2(_dir.X, _dir.Z);
		for (var k = 0; k < _n; k++)
		{
			var c = k - (_n - 1) / 2f;
			float back = MathF.Abs(c) * 0.9f, sideways = c * 0.85f;
			var d = u * _dur * 4.5f - back;
			var x = _from.X + _dir.X * d + _side.X * sideways + MathF.Sin(t * 0.8f + k) * 0.2f;
			var z = _from.Z + _dir.Z * d + _side.Z * sideways;
			var y = _from.Y + MathF.Sin(t * 0.9f + k * 0.7f) * 0.4f - MathF.Abs(c) * 0.15f;
			var glide = MathF.Sin(t * 0.6f + k * 0.4f) > 0.3f;
			_h.Place(_at + k, x, y, z, 2.4f, yaw, 0, MathF.Sin(t * 0.7f + k) * 0.12f);
			_h.Pose(_at + k, 0, 0, glide ? 0.08f : MathF.Sin(t * 13 + k * 1.3f) * 0.85f, 0);
		}
	}
}

/** Petals and leaves (or glowing flakes) carried over the island on the breeze, tumbling as they fall. */
public sealed class Petals : ILife
{
	sealed class One
	{
		public float X, Y, Z, Sx, Sy, Sz, Ph, Fall, S;
	}

	readonly List<One> _o = [];
	readonly Herd _h;
	readonly int _at;
	readonly Field _f;
	readonly Vector3 _wind;

	public Petals(Herd herd, int at, int n, Field f, Color[] colours, float glow)
	{
		_h = herd;
		_at = at;
		_f = f;
		var a = 0.6f + f.Rnd() * 0.6f;
		_wind = new Vector3(MathF.Cos(a), 0, MathF.Sin(a));
		for (var k = 0; k < n; k++)
		{
			var o = new One();
			o.Sx = 0.7f + f.Rnd() * 1.4f;
			o.Sy = 0.5f + f.Rnd() * 1.2f;
			o.Sz = 0.6f + f.Rnd() * 1.3f;
			o.Ph = f.Rnd() * 100;
			o.Fall = 0.18f + f.Rnd() * 0.22f;
			o.S = 0.8f + f.Rnd() * 0.6f;
			Spawn(o, true);
			_o.Add(o);
			herd.Tint(at + k, colours[k % colours.Length], glow);
		}
	}

	void Spawn(One o, bool anywhere)
	{
		var f = _f;
		var R = MathF.Max(f.Island.Rx, f.Island.Rz) * 1.15f;
		if (anywhere)
		{
			o.X = f.Island.Cx + (f.Rnd() * 2 - 1) * R;
			o.Z = f.Island.Cz + (f.Rnd() * 2 - 1) * R;
			o.Y = f.Top - 1 + f.Rnd() * 7;
		}
		else
		{
			// Upwind, out over the edge, high up.
			var s = (f.Rnd() * 2 - 1) * R;
			o.X = f.Island.Cx - _wind.X * R - _wind.Z * s;
			o.Z = f.Island.Cz - _wind.Z * R + _wind.X * s;
			o.Y = f.Top + 2 + f.Rnd() * 5;
		}
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		var R = MathF.Max(f.Island.Rx, f.Island.Rz) * 1.25f;
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			var gust = 0.7f + 0.3f * MathF.Sin(t * 0.3f + o.Ph * 0.1f);
			o.X += (_wind.X * 0.8f * gust + MathF.Sin(t * 1.3f + o.Ph) * 0.25f) * dt;
			o.Z += (_wind.Z * 0.8f * gust + MathF.Cos(t * 1.1f + o.Ph) * 0.25f) * dt;
			o.Y += (-o.Fall + MathF.Sin(t * 2.1f + o.Ph) * 0.15f) * dt;
			if (o.Y < f.Top - 8 || MathF.Abs(o.X - f.Island.Cx) > R || MathF.Abs(o.Z - f.Island.Cz) > R) Spawn(o, false);
			// three's Euler (x, y, z), order "XYZ".
			var q = new Quaternion(Vector3.Right, t * o.Sx + o.Ph) * new Quaternion(Vector3.Up, t * o.Sy) * new Quaternion(Vector3.Back, t * o.Sz + o.Ph * 0.5f);
			_h.PlaceQ(_at + i, o.X, o.Y, o.Z, o.S, q);
		}
	}
}

/** Glow-worm threads hanging from cliff lips and mushroom caps, beaded with glowing drops that pulse and sway. */
public sealed class Glowworms : ILife
{
	readonly List<(float seed, float s)> _o = [];
	readonly Herd _h;
	readonly int _at;

	public Glowworms(Herd herd, int at, List<Vector3> spots, Field f, Color[] colours)
	{
		_h = herd;
		_at = at;
		for (var k = 0; k < spots.Count; k++)
		{
			var p = spots[k];
			var yaw = f.Rnd() * MathF.PI * 2;
			var s = 0.7f + f.Rnd() * 0.8f;
			var seed = f.Rnd() * 100;
			_o.Add((seed, s));
			herd.Tint(at + k, colours[k % colours.Length]);
			herd.Place(at + k, p.X, p.Y, p.Z, s, yaw);
		}
	}

	public void Update(float t, float dt)
	{
		for (var i = 0; i < _o.Count; i++)
		{
			var (seed, _) = _o[i];
			_h.Pose(_at + i, 0, 0, 0, 0, 0, MathF.Sin(t * 0.8f + seed) * 0.09f, 0, 0);
			_h.Glow(_at + i, 0.55f + 0.45f * MathF.Sin(t * 1.3f + seed));
		}
	}
}
