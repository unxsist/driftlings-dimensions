using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World.Critters;

/**
 * Rabbits (apps/game/src/v2/world/critters/ground.ts): sit about their patch twitching their noses,
 * hop somewhere new now and then, sit up to watch a Driftling go by, and bolt when one comes close.
 * With `visit` they live in burrows instead and come out now and then, one at a time, somewhere in
 * view: pop up, look round, potter about for half a minute, hop home and duck back down.
 */
public sealed class Rabbits : ILife
{
	const float Tau = MathF.PI * 2;
	static readonly (float, float) Stay = (22, 38), Away = (75, 150);

	sealed class Bunny
	{
		public float X, Z, Y, Yaw, Hx, Hz, Hop = -1, Dur = 0.3f, Fx, Fz, Nx, Nz, Tx, Tz;
		public int Hops;
		public bool Fast;
		public float Wait, Alert, Look, LookGoal, Glance, Flick, Groom, S, Seed;
		public bool Out, Sink;
		public float Rise = 1, StayLeft, AwayLeft, Peek;
	}

	readonly List<Bunny> _b = [];
	readonly Herd _h;
	readonly Field _f;
	readonly Func<Seen>? _visit;

	public Rabbits(Herd herd, Field f, List<Vector2> homes, Color[] colours, Func<Seen>? visit = null)
	{
		_h = herd;
		_f = f;
		_visit = visit;
		for (var i = 0; i < homes.Count; i++)
		{
			var h = homes[i];
			var s = 0.95f + f.Rnd() * 0.25f;
			var b = new Bunny { X = h.X, Z = h.Y, Y = f.H(h.X, h.Y), Yaw = f.Rnd() * Tau, Hx = h.X, Hz = h.Y, S = s };
			b.Wait = 1 + f.Rnd() * 4;
			b.Seed = f.Rnd() * 100;
			b.Out = visit == null;
			b.AwayLeft = i == 0 ? 7 + f.Rnd() * 8 : 50 + i * 40 + f.Rnd() * 30;
			_b.Add(b);
			herd.Tint(i, colours[i % colours.Length]);
			if (visit != null) herd.Hide(i);
			else Write(i, 0);
		}
	}

	public void Settle(Seen seen)
	{
		// (Visitors are in their burrows: they come out when it's their time.)
		if (_visit != null) return;
		for (var i = 0; i < _b.Count; i++)
		{
			var b = _b[i];
			if (!_f.Misplaced(seen, i, b.X, b.Y, b.Z)) continue;
			var p = _f.InView(seen, 2.0f) ?? (_f.Crowded(b.X, b.Z) ? _f.Anywhere(2.0f) : null);
			if (p is not { } q) continue;
			b.X = b.Hx = q.X;
			b.Z = b.Hz = q.Y;
			b.Y = _f.H(q.X, q.Y);
			b.Hop = -1;
			Write(i, 0);
		}
	}

	void Plan(Bunny b, float tx, float tz, bool fast)
	{
		b.Tx = tx;
		b.Tz = tz;
		b.Fast = fast;
		b.Hops = Math.Max(1, (int)MathF.Ceiling(MathF.Sqrt((tx - b.X) * (tx - b.X) + (tz - b.Z) * (tz - b.Z)) / (fast ? 0.55f : 0.36f)));
		NextHop(b);
	}

	void NextHop(Bunny b)
	{
		float dx = b.Tx - b.X, dz = b.Tz - b.Z, d = MathF.Sqrt(dx * dx + dz * dz);
		var len = MathF.Min(d, (b.Fast ? 0.55f : 0.36f) * (0.85f + _f.Rnd() * 0.3f));
		b.Fx = b.X;
		b.Fz = b.Z;
		var dd = d > 0 ? d : 1;
		float nx = b.X + dx / dd * len, nz = b.Z + dz / dd * len;
		// Never hop onto a path or off the level: stop where it is instead.
		if (!_f.Open(nx, nz, 1.1f))
		{
			b.Hops = 0;
			b.Hop = -1;
			b.Wait = 0.6f + _f.Rnd();
			return;
		}
		b.Nx = nx;
		b.Nz = nz;
		b.Hop = 0;
		b.Dur = b.Fast ? 0.26f : 0.34f;
		b.Yaw = MathF.Atan2(dx, dz);
	}

	bool Emerge(Bunny b)
	{
		if (_f.InView(_visit!(), 2.5f, 200) is not { } p) return false;
		b.X = b.Hx = p.X;
		b.Z = b.Hz = p.Y;
		b.Y = _f.H(p.X, p.Y);
		b.Yaw = _f.Rnd() * Tau;
		b.Out = true;
		b.Rise = 0;
		b.Sink = false;
		b.Hop = -1;
		b.Hops = 0;
		b.StayLeft = Stay.Item1 + _f.Rnd() * (Stay.Item2 - Stay.Item1);
		b.Wait = 3 + _f.Rnd() * 2;
		b.Peek = 2.6f;
		return true;
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		for (var i = 0; i < _b.Count; i++)
		{
			var b = _b[i];
			if (!b.Out)
			{
				if ((b.AwayLeft -= dt) > 0) continue;
				if (!Emerge(b))
				{
					b.AwayLeft = 1;
					continue;
				}
			}
			var (td, tx0, tz0) = f.Threat(b.X, b.Y, b.Z);
			// Bolt from a Driftling that comes close.
			if (td < 1.9f && !(b.Hop >= 0 && b.Fast) && !b.Sink)
			{
				float ax = b.X - tx0, az = b.Z - tz0, ad = MathF.Sqrt(ax * ax + az * az);
				if (ad == 0) ad = 1;
				foreach (var turnBy in new[] { 0f, 0.6f, -0.6f, 1.2f, -1.2f, 2f })
				{
					float c = MathF.Cos(turnBy), s = MathF.Sin(turnBy);
					float ux = (ax * c - az * s) / ad, uz = (ax * s + az * c) / ad;
					float nx = b.X + ux * 3.2f, nz = b.Z + uz * 3.2f;
					if (!f.Open(nx, nz, 1.4f)) continue;
					Plan(b, nx, nz, true);
					b.Hx = nx;
					b.Hz = nz;
					if (_visit != null) b.StayLeft = MathF.Min(b.StayLeft, 0.5f);
					break;
				}
			}
			b.Alert = Field.Ease(b.Alert, (td < 3.8f || b.Peek > 0) && b.Hop < 0 ? 1 : 0, 3, dt);
			b.Peek = MathF.Max(0, b.Peek - dt);
			if (b.Hop >= 0)
			{
				b.Hop += dt / b.Dur;
				var u = MathF.Min(1, b.Hop);
				b.X = b.Fx + (b.Nx - b.Fx) * u;
				b.Z = b.Fz + (b.Nz - b.Fz) * u;
				b.Y = f.H(b.X, b.Z);
				if (b.Hop >= 1 + (b.Fast ? 0.15f : 0.45f))
				{
					b.Hops--;
					if (b.Hops > 0) NextHop(b);
					else
					{
						b.Hop = -1;
						b.Wait = (b.Fast ? 3 : 2) + f.Rnd() * 5;
					}
				}
			}
			else if (_visit != null && b.StayLeft <= 0)
			{
				// Time to go: hop home to the burrow, then down it.
				if (!b.Sink && MathF.Sqrt((b.X - b.Hx) * (b.X - b.Hx) + (b.Z - b.Hz) * (b.Z - b.Hz)) > 0.4f && b.StayLeft > -6) Plan(b, b.Hx, b.Hz, false);
				else b.Sink = true;
			}
			else
			{
				b.Wait -= dt;
				if (b.Wait <= 0)
				{
					var back = MathF.Sqrt((b.X - b.Hx) * (b.X - b.Hx) + (b.Z - b.Hz) * (b.Z - b.Hz)) > 3;
					if (f.Spot(back ? b.Hx : b.X, back ? b.Hz : b.Z, back ? 1 : 2.2f, 1.6f, 10) is { } p) Plan(b, p.X, p.Y, false);
					else b.Wait = 1 + f.Rnd() * 2;
				}
				b.Glance -= dt;
				if (b.Glance <= 0)
				{
					b.Glance = 1.2f + f.Rnd() * 3;
					b.LookGoal = (f.Rnd() - 0.5f) * 1.2f;
					if (f.Rnd() < 0.25f) b.Groom = 1.4f;
					if (f.Rnd() < 0.5f) b.Flick = 1;
				}
				b.Groom = MathF.Max(0, b.Groom - dt);
				b.Flick = MathF.Max(0, b.Flick - dt * 3);
			}
			if (_visit != null)
			{
				b.StayLeft -= dt;
				b.Rise = b.Sink ? b.Rise - dt / 0.4f : MathF.Min(1, b.Rise + dt / 0.5f);
				if (b.Sink && b.Rise <= 0)
				{
					b.Out = false;
					b.AwayLeft = Away.Item1 + f.Rnd() * (Away.Item2 - Away.Item1);
					_h.Hide(i);
					continue;
				}
			}
			var goal = b.Alert > 0.3f && td < 3.8f ? Math.Clamp(Field.AngleTo(b.Yaw, MathF.Atan2(tx0 - b.X, tz0 - b.Z)), -1, 1) : b.Peek > 0 ? MathF.Sin(t * 2.4f + b.Seed) * 0.9f : b.LookGoal;
			b.Look = Field.Ease(b.Look, goal, 5, dt);
			Write(i, t);
		}
	}

	void Write(int i, float t)
	{
		var b = _b[i];
		if (b.Hop >= 0 && b.Hop < 1)
		{
			var u = b.Hop;
			var arc = MathF.Sin(MathF.PI * u);
			var hgt = (b.Fast ? 0.2f : 0.13f) * arc;
			_h.Place(i, b.X, b.Y + hgt, b.Z, b.S, b.Yaw, -0.32f * MathF.Sin(Tau * u) * 0.9f, 0);
			_h.Pose(i, 0.15f * MathF.Sin(Tau * u), 0, 0, 0.95f * arc, 0, 0.3f * arc, 0.25f * arc, 0.14f * arc - (u > 0.85f ? (u - 0.85f) * 0.9f : 0));
			return;
		}
		var land = b.Hop >= 1 ? MathF.Max(0, 1 - (b.Hop - 1) * 6) : 0;
		var sitUp = b.Alert;
		var groom = b.Groom > 0 ? MathF.Sin(MathF.Min(1, b.Groom / 1.4f) * MathF.PI) : 0;
		var twitch = MathF.Sin(t * 21 + b.Seed) * 0.035f * (1 - groom);
		float r = b.Rise, down = (1 - r) * 0.32f * b.S, pop = MathF.Sin(MathF.PI * r) * 0.12f;
		_h.Place(i, b.X, b.Y - down, b.Z, b.S * (0.6f + 0.4f * r), b.Yaw, -0.42f * sitUp, 0);
		_h.Pose(i, 0.38f * sitUp + 0.55f * groom + twitch, b.Look * (1 - groom), 0, -0.15f * sitUp, MathF.Sin(t * 2 + b.Seed) * 0.15f, 0.1f * b.Flick,
			0.08f * MathF.Sin(t * 0.8f + b.Seed) + 0.35f * b.Flick * MathF.Sin(t * 30) - 0.1f * sitUp, 0.06f * sitUp - 0.08f * land + 0.012f * MathF.Sin(t * 2.6f + b.Seed) + pop);
	}
}

/** How a kind of walker goes about: its pace and gait, how it idles, and what it does when startled. */
public sealed record WalkStyle(float Speed, float Turn, float Stride, float Swing, float Bob, string Idle, string Startle, float Near, float Roam, float Folded, (float, float) Scale, bool Pulse = false, bool Sideways = false)
{
	public static readonly WalkStyle Chicken = new(0.32f, 3, 9, 0.55f, 0.012f, "peck", "run", 1.6f, 2.2f, 1.45f, (0.9f, 1.1f));
	public static readonly WalkStyle Hedgehog = new(0.22f, 2.5f, 18, 0.6f, 0.004f, "snuffle", "curl", 1.8f, 2.6f, 0, (0.95f, 1.2f));
	public static readonly WalkStyle Beetle = new(0.11f, 2.5f, 40, 0.45f, 0.002f, "still", "scurry", 1.4f, 1.8f, 0, (0.9f, 1.3f), Pulse: true);
	public static readonly WalkStyle Crab = new(0.3f, 4, 34, 0.5f, 0.003f, "still", "scurry", 1.7f, 2.4f, 0, (0.85f, 1.2f), Sideways: true);
}

/**
 * Things that potter about on foot (chickens, hedgehogs, crystal beetles, crabs): wander their
 * patch with a proper gait, stop to peck or snuffle, and when a Driftling comes close run off
 * flapping, curl up into a spiky ball, or scuttle away, as befits them.
 */
public sealed class Walkers : ILife
{
	sealed class One
	{
		public float X, Z, Y, Yaw, Hx, Hz, Tx, Tz;
		public bool Walking;
		public float Wait, Phase, Peck, React, Fleeing, S, Seed, Look;
		public int Pecks;
	}

	readonly List<One> _o = [];
	readonly Herd _h;
	readonly Field _f;
	readonly WalkStyle _st;

	public Walkers(Herd herd, Field f, List<Vector2> homes, Color[] colours, WalkStyle st)
	{
		_h = herd;
		_f = f;
		_st = st;
		for (var i = 0; i < homes.Count; i++)
		{
			var p = homes[i];
			var w = new One { X = p.X, Z = p.Y, Y = f.H(p.X, p.Y), Hx = p.X, Hz = p.Y, Tx = p.X, Tz = p.Y };
			w.Yaw = f.Rnd() * MathF.PI * 2;
			w.Wait = f.Rnd() * 3;
			w.Phase = f.Rnd() * 10;
			w.S = st.Scale.Item1 + f.Rnd() * (st.Scale.Item2 - st.Scale.Item1);
			w.Seed = f.Rnd() * 100;
			_o.Add(w);
			herd.Tint(i, colours[i % colours.Length]);
			Write(i, 0);
		}
	}

	public void Settle(Seen seen)
	{
		for (var i = 0; i < _o.Count; i++)
		{
			var w = _o[i];
			if (!_f.Misplaced(seen, i, w.X, w.Y, w.Z)) continue;
			var p = _f.InView(seen, 1.6f) ?? (_f.Crowded(w.X, w.Z) ? _f.Anywhere(1.6f) : null);
			if (p is not { } q) continue;
			w.X = w.Hx = w.Tx = q.X;
			w.Z = w.Hz = w.Tz = q.Y;
			w.Y = _f.H(q.X, q.Y);
			w.Walking = false;
			Write(i, 0);
		}
	}

	public void Update(float t, float dt)
	{
		var f = _f;
		var st = _st;
		for (var i = 0; i < _o.Count; i++)
		{
			var w = _o[i];
			var (td, tx, tz) = f.Threat(w.X, w.Y, w.Z);
			var scared = td < st.Near;
			if (st.Startle is "run" or "scurry")
			{
				if (scared && w.Fleeing <= 0)
				{
					float ax = w.X - tx, az = w.Z - tz, ad = MathF.Sqrt(ax * ax + az * az);
					if (ad == 0) ad = 1;
					foreach (var k in new[] { 0f, 0.7f, -0.7f, 1.4f, -1.4f })
					{
						float nx = w.X + (ax * MathF.Cos(k) - az * MathF.Sin(k)) / ad * 2.4f, nz = w.Z + (ax * MathF.Sin(k) + az * MathF.Cos(k)) / ad * 2.4f;
						if (!f.Open(nx, nz, 1.3f)) continue;
						w.Tx = nx;
						w.Tz = nz;
						w.Walking = true;
						w.Fleeing = 2.2f;
						break;
					}
				}
			}
			// Curl up while a Driftling is near, and a moment after.
			else w.React = scared ? MathF.Min(1, w.React + dt * 3) : w.React > 0 ? MathF.Max(0, w.React - dt * 0.5f) : 0;
			w.Fleeing = MathF.Max(0, w.Fleeing - dt);
			var held = st.Startle == "curl" && w.React > 0;
			if (w.Walking && !held)
			{
				float dx = w.Tx - w.X, dz = w.Tz - w.Z, d = MathF.Sqrt(dx * dx + dz * dz);
				w.Yaw = Field.Turn(w.Yaw, MathF.Atan2(dx, dz), st.Turn * (w.Fleeing > 0 ? 2.5f : 1) * dt);
				var facing = MathF.Cos(Field.AngleTo(w.Yaw, MathF.Atan2(dx, dz)));
				var v = st.Speed * (w.Fleeing > 0 ? (st.Startle == "run" ? 3.2f : 3.8f) : 1) * MathF.Max(0, facing);
				float nx = w.X + MathF.Sin(w.Yaw) * v * dt, nz = w.Z + MathF.Cos(w.Yaw) * v * dt;
				if (f.Open(nx, nz, 1.0f) || (w.Fleeing > 0 && f.Land(nx, nz) && f.PathDist(nx, nz) > 0.8f))
				{
					w.X = nx;
					w.Z = nz;
					w.Phase += v * dt * st.Stride;
				}
				else w.Walking = false;
				if (d < 0.08f)
				{
					w.Walking = false;
					w.Wait = 1.5f + f.Rnd() * 4;
					w.Pecks = st.Idle == "peck" ? 2 + (int)MathF.Floor(f.Rnd() * 4) : 0;
				}
				w.Y = f.H(w.X, w.Z);
			}
			else if (!held)
			{
				w.Wait -= dt;
				if (w.Wait <= 0)
				{
					var back = MathF.Sqrt((w.X - w.Hx) * (w.X - w.Hx) + (w.Z - w.Hz) * (w.Z - w.Hz)) > st.Roam * 1.5f;
					if (f.Spot(back ? w.Hx : w.X, back ? w.Hz : w.Z, back ? 0.8f : st.Roam, 1.3f, 10) is { } p)
					{
						w.Tx = p.X;
						w.Tz = p.Y;
						w.Walking = true;
					}
					else w.Wait = 1 + f.Rnd() * 2;
				}
				// Pecks: a quick dip of the head, a few at a time.
				if (w.Pecks > 0)
				{
					w.Peck += dt * 5;
					if (w.Peck >= 1)
					{
						w.Peck = 0;
						w.Pecks--;
						if (w.Pecks == 0) w.Pecks = f.Rnd() < 0.4f ? 2 + (int)MathF.Floor(f.Rnd() * 3) : 0;
					}
				}
				else if (st.Idle == "peck" && f.Rnd() < dt * 0.4f) w.Pecks = 2;
				if (f.Rnd() < dt * 0.5f) w.Look = (f.Rnd() - 0.5f) * 1.2f;
			}
			Write(i, t);
		}
	}

	void Write(int i, float t)
	{
		var w = _o[i];
		var st = _st;
		var gait = w.Walking ? MathF.Sin(w.Phase) : 0;
		var bob = w.Walking ? MathF.Abs(MathF.Sin(w.Phase)) * st.Bob : 0;
		var r = w.React;
		if (st.Pulse) _h.Glow(i, 0.75f + 0.25f * MathF.Sin(t * 1.6f + w.Seed));
		switch (st.Startle)
		{
			case "run":
			{
				// A hen: head bobbing with each step, pecking, and wings flapping when she runs.
				var running = w.Fleeing > 0;
				var peck = w.Pecks > 0 ? MathF.Sin(MathF.Min(1, w.Peck) * MathF.PI) : 0;
				_h.Place(i, w.X, w.Y + bob, w.Z, w.S, w.Yaw, peck * 0.25f + (running ? -0.1f : 0), 0);
				_h.Pose(i, 0.9f * peck + (w.Walking ? MathF.Sin(w.Phase * 2) * 0.12f : 0) - (running ? 0.3f : 0), w.Walking ? 0 : w.Look * (1 - peck), running ? 0.4f + MathF.Sin(t * 30) * 0.7f : 0,
					gait * st.Swing, MathF.Sin(t * 1.3f + w.Seed) * 0.08f, 0, running ? 0.5f : st.Folded, 0);
				break;
			}
			case "curl":
				// A hedgehog snuffling about, or rolled up tight.
				_h.Place(i, w.X, w.Y + bob, w.Z, w.S, w.Yaw, 0.55f * r, 0);
				_h.Pose(i, 0.25f * (1 - r) + MathF.Sin(t * 13 + w.Seed) * 0.06f * (1 - r) + 1.0f * r, MathF.Sin(t * 3.1f + w.Seed) * 0.3f * (1 - r), 0, gait * st.Swing - 0.7f * r, 0, 0, 0,
					-0.14f * r + 0.015f * MathF.Sin(t * 3 + w.Seed));
				break;
			default:
				if (st.Sideways)
				{
					// A crab scuttling sideways, claws up and waving when startled, clacking now and then.
					var up = w.Fleeing > 0 ? 0.75f + MathF.Sin(t * 14) * 0.25f : 0.12f + MathF.Pow(MathF.Max(0, MathF.Sin(t * 0.9f + w.Seed)), 8) * 0.5f;
					_h.Place(i, w.X, w.Y + bob, w.Z, w.S, w.Yaw + MathF.PI / 2, 0, 0);
					_h.Pose(i, 0, 0, 0, gait * st.Swing, 0, 0, up, 0);
					break;
				}
				// A beetle trundling, legs in a ripple.
				_h.Place(i, w.X, w.Y + bob, w.Z, w.S, w.Yaw, 0, 0);
				_h.Pose(i, MathF.Sin(t * 2 + w.Seed) * 0.1f, w.Look * 0.4f, 0, gait * st.Swing, 0, 0, 0, 0);
				break;
		}
	}
}

/**
 * A fox curled up asleep in a quiet corner, breathing slow; its ears twitch now and then, and when a
 * Driftling wanders by it lifts its head to watch, then settles back down.
 */
public sealed class Sleepers : ILife
{
	sealed class One
	{
		public float X, Y, Z, Yaw, Awake, Look, Flick, Seed;
	}

	readonly List<One> _o = [];
	readonly Herd _h;
	readonly Field _f;

	public Sleepers(Herd herd, Field f, List<(float x, float z, float yaw)> spots)
	{
		_h = herd;
		_f = f;
		for (var i = 0; i < spots.Count; i++)
		{
			var p = spots[i];
			_o.Add(new One { X = p.x, Y = f.H(p.x, p.z), Z = p.z, Yaw = p.yaw, Seed = f.Rnd() * 100 });
			herd.Place(i, p.x, f.H(p.x, p.z), p.z, 1, p.yaw);
			herd.Pose(i, 0, 0, 0, 0);
		}
	}

	public void Settle(Seen seen)
	{
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			if (!_f.Misplaced(seen, i, o.X, o.Y, o.Z)) continue;
			var p = _f.InView(seen, 2.6f) ?? (_f.Crowded(o.X, o.Z) ? _f.Anywhere(2.6f) : null);
			if (p is not { } q) continue;
			o.X = q.X;
			o.Z = q.Y;
			o.Y = _f.H(q.X, q.Y);
			_h.Place(i, o.X, o.Y, o.Z, 1, o.Yaw);
		}
	}

	public void Update(float t, float dt)
	{
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			var (td, tx, tz) = _f.Threat(o.X, o.Y, o.Z);
			o.Awake = Field.Ease(o.Awake, td < 2.8f ? 1 : 0, td < 2.8f ? 2.5f : 0.5f, dt);
			o.Look = Field.Ease(o.Look, td < 4 ? Math.Clamp(Field.AngleTo(o.Yaw, MathF.Atan2(tx - o.X, tz - o.Z)), -0.8f, 0.8f) : 0, 2, dt);
			if (o.Flick <= 0 && _f.Rnd() < dt * 0.15f) o.Flick = 1;
			o.Flick = MathF.Max(0, o.Flick - dt * 2.5f);
			var a = o.Awake;
			_h.Pose(i, -0.55f * a, o.Look * a, 0, 0, MathF.Sin(t * 0.5f + o.Seed) * 0.05f + a * MathF.Sin(t * 2.4f) * 0.08f, 0,
				-0.12f * a + MathF.Sin(o.Flick * MathF.PI * 3) * 0.3f * o.Flick, 0.03f * MathF.Sin(t * 1.4f + o.Seed) * (1 - a * 0.5f));
		}
	}
}

/** A cat on a roof ridge, a wall or a rock: tail swishing lazily, head following the nearest Driftling. */
public sealed class Watchers : ILife
{
	sealed class One
	{
		public float X, Y, Z, Yaw, Look, Nod, Goal, Glance, Flick, Seed;
	}

	readonly List<One> _o = [];
	readonly Herd _h;
	readonly Field _f;

	public Watchers(Herd herd, Field f, List<(float x, float y, float z, float yaw)> spots, Color[] colours)
	{
		_h = herd;
		_f = f;
		for (var i = 0; i < spots.Count; i++)
		{
			var p = spots[i];
			_o.Add(new One { X = p.x, Y = p.y, Z = p.z, Yaw = p.yaw, Seed = f.Rnd() * 100 });
			herd.Tint(i, colours[i % colours.Length]);
			herd.Place(i, p.x, p.y, p.z, 1, p.yaw);
			herd.Pose(i, 0, 0, 0, 0);
		}
	}

	public void Update(float t, float dt)
	{
		for (var i = 0; i < _o.Count; i++)
		{
			var o = _o[i];
			float near = float.PositiveInfinity, nx = 0, ny = 0, nz = 0;
			for (var pi = 0; pi < _f.Driftlings.Count; pi++)
			{
				var p = _f.Driftlings[pi];
				var d = (p.X - o.X) * (p.X - o.X) + (p.Z - o.Z) * (p.Z - o.Z);
				if (d < near)
				{
					near = d;
					nx = p.X;
					ny = p.Y;
					nz = p.Z;
				}
			}
			near = MathF.Sqrt(near);
			o.Glance -= dt;
			if (o.Glance <= 0)
			{
				o.Glance = 2 + _f.Rnd() * 4;
				o.Goal = (_f.Rnd() - 0.5f) * 1.6f;
				if (_f.Rnd() < 0.4f) o.Flick = 1;
			}
			var watching = near < 9;
			var yawGoal = watching ? Math.Clamp(Field.AngleTo(o.Yaw, MathF.Atan2(nx - o.X, nz - o.Z)), -1.1f, 1.1f) : o.Goal;
			var nodGoal = watching ? Math.Clamp(MathF.Atan2(o.Y + 0.25f - ny, near), -0.3f, 0.7f) : 0.05f;
			o.Look = Field.Ease(o.Look, yawGoal, 3, dt);
			o.Nod = Field.Ease(o.Nod, nodGoal, 3, dt);
			o.Flick = MathF.Max(0, o.Flick - dt * 3);
			_h.Pose(i, o.Nod, o.Look, 0, 0, MathF.Sin(t * 1.1f + o.Seed) * 0.45f + MathF.Sin(t * 2.7f + o.Seed) * 0.12f, 0, MathF.Sin(o.Flick * 9) * 0.25f * o.Flick,
				0.012f * MathF.Sin(t * 1.5f + o.Seed));
		}
	}
}
