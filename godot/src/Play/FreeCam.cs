using System;
using System.Collections.Generic;
using Driftlings.Gfx;
using Godot;

namespace Driftlings.Play;

/**
 * The camera in play, in one of three control schemes (apps/game/src/v2/gfx/freeCam.ts; orbit is
 * the default, Settings › Controls):
 *
 *   orbit      drag rotates/tilts round the focus · right-, middle-, Shift- or Space-drag pans
 *   strategy   right- or middle-drag rotates/tilts · Space-drag pans · screen edges pan
 *   glade      left-drag grabs the world · right-drag rotates
 *
 * The wheel and a trackpad: scrolling up/down zooms, pinching zooms, scrolling sideways turns.
 * Keys everywhere: WASD / arrows pan · Q / E rotate.
 * Touch: one finger orbits (a tap clicks), two fingers pinch to zoom, drag to pan and twist to
 * turn (gfx/twoFinger.ts). A flick keeps the ground gliding a moment.
 */
public sealed class FreeCam
{
	sealed class Drag
	{
		public Vector2 At;
		public float Moved, Slop;
		public MouseButton Button;
		public ulong T;
		public bool Touch;
	}

	readonly CameraRig _rig;
	readonly Func<float, float, float> _heightAt;
	readonly Rect2 _bounds;
	Drag? _drag;
	/** Pan velocity in screen px/s, for momentum after a drag. */
	Vector2 _vel;
	/** The player has moved the focus: from then on it rides the terrain height. */
	bool _panned;
	/** A smooth re-centre in progress (a double-click or double-tap on the ground). */
	Vector3? _recentre;
	/** When set, the camera follows this point (a Driftling) until the player pans. */
	public Func<Vector3?>? Follow;
	// Two fingers down: their positions, and the last spread, middle and angle between them.
	readonly Dictionary<int, Vector2> _fingers = [];
	(Vector2 mid, float d, float a)? _two;
	/** From the moment a second finger lands until every finger has lifted. */
	public bool TwoFingers { get; private set; }
	/** A second finger landed: whoever handles single pointers drops what it was doing. */
	public event Action? Gesture;

	public FreeCam(CameraRig rig, Func<float, float, float> heightAt, Rect2 bounds)
	{
		_rig = rig;
		_heightAt = heightAt;
		_bounds = bounds;
	}

	static Ui.Settings.CameraSet Prefs => Ui.Settings.Current.Controls.Camera;

	/** World units per screen point at the focus. */
	float PerPixel()
	{
		var c = _rig.Camera;
		var d = c.GlobalPosition.DistanceTo(_rig.Target);
		return 2 * d * MathF.Tan(Mathf.DegToRad(c.Fov) / 2) / c.GetViewport().GetVisibleRect().Size.Y;
	}

	float Pitch()
	{
		Vector3 c = _rig.Camera.GlobalPosition, t = _rig.Target;
		return MathF.Atan2(c.Y - t.Y, new Vector2(c.X - t.X, c.Z - t.Z).Length());
	}

	/** Drag the ground by a screen-space delta (points): it follows your finger or pointer. */
	public void PanScreen(float dx, float dy)
	{
		var k = PerPixel() * Prefs.Pan;
		var yaw = _rig.Yaw;
		float rx = MathF.Cos(yaw), rz = -MathF.Sin(yaw), fx = -MathF.Sin(yaw), fz = -MathF.Cos(yaw);
		// Looking down steeply, vertical drags cover more ground than horizontal ones.
		var pitchK = 1 / MathF.Max(0.35f, MathF.Abs(MathF.Sin(Pitch())));
		MoveGoal(-dx * k * rx + dy * k * pitchK * fx, -dx * k * rz + dy * k * pitchK * fz);
	}

	void MoveGoal(float dx, float dz)
	{
		Follow = null;
		_recentre = null;
		_panned = true;
		var g = _rig.Goal;
		g.X = Math.Clamp(g.X + dx, _bounds.Position.X, _bounds.End.X);
		g.Z = Math.Clamp(g.Z + dz, _bounds.Position.Y, _bounds.End.Y);
		_rig.Goal = g;
		// Direct: the view follows the goal at once (no trailing).
		_rig.Target = new Vector3(g.X, _rig.Target.Y, g.Z);
	}

	void Orbit(float dx, float dy)
	{
		var r = Prefs.Rotate;
		_rig.Yaw -= dx * 0.006f * r;
		_rig.PitchBias = Math.Clamp(_rig.PitchBias + dy * 0.004f * r * (Prefs.InvertY ? -1 : 1), -0.3f, 0.75f);
	}

	/** Smoothly bring a point to the middle of the view. */
	public void CentreOn(Vector3 p)
	{
		Follow = null;
		_panned = true;
		_recentre = p;
	}

	public void PointerDown(Vector2 at, MouseButton button, bool touch)
	{
		// A fingertip wobbles more than a mouse: it takes a longer move to turn a tap into a drag.
		_drag = new Drag { At = at, Button = button, T = Time.GetTicksMsec(), Slop = touch ? 12 : 5, Touch = touch };
		_vel = Vector2.Zero;
	}

	/** Returns true while this pointer gesture is a camera drag (not a click). */
	public bool PointerMove(Vector2 at, bool shift, bool alt)
	{
		var d = _drag;
		if (d == null || TwoFingers) return false;
		var delta = at - d.At;
		var now = Time.GetTicksMsec();
		var dtm = MathF.Max(1, now - d.T) / 1000f;
		d.Moved += MathF.Abs(delta.X) + MathF.Abs(delta.Y);
		d.At = at;
		d.T = now;
		if (d.Moved <= d.Slop) return false;
		var space = Input.IsKeyPressed(Key.Space);
		bool rotate, pan;
		// (A finger turns the island whatever the mouse's scheme: two fingers pan, pinch and tilt.)
		switch (d.Touch ? "orbit" : Prefs.Scheme)
		{
			case "strategy":
				rotate = d.Button == MouseButton.Right || (d.Button == MouseButton.Middle && !shift) || (d.Button == MouseButton.Left && alt);
				pan = (d.Button == MouseButton.Left && space) || (d.Button == MouseButton.Middle && shift);
				break;
			case "glade":
				rotate = d.Button == MouseButton.Right || (d.Button == MouseButton.Left && alt);
				pan = d.Button == MouseButton.Left && !alt;
				break;
			default:
				rotate = d.Button == MouseButton.Left && !space && !shift;
				pan = (d.Button == MouseButton.Left && (space || shift)) || d.Button is MouseButton.Right or MouseButton.Middle;
				break;
		}
		if (rotate) Orbit(delta.X, delta.Y);
		else if (pan)
		{
			PanScreen(delta.X, delta.Y);
			_vel = _vel * 0.6f + delta / dtm * 0.4f;
		}
		return true;
	}

	/** Ends the gesture; returns its button if it was a click (little movement), else null. */
	public MouseButton? PointerUp()
	{
		var d = _drag;
		_drag = null;
		if (d != null && Time.GetTicksMsec() - d.T > 80) _vel = Vector2.Zero;
		return d != null && d.Moved <= d.Slop && !TwoFingers ? d.Button : null;
	}

	/** Drops the drag in progress without a click (a second finger landed). */
	public void CancelDrag()
	{
		_drag = null;
		_vel = Vector2.Zero;
	}

	public bool Dragging => _drag != null && _drag.Moved > _drag.Slop;

	/** Two-finger pinch: fingers spreading by k zoom in. */
	public void Pinch(float k) => ZoomBy(MathF.Log(k) * 0.6f, null);

	/** Two-finger twist: the world turns with the fingers. */
	public void Twist(float da) => _rig.Yaw += da * Prefs.Rotate;

	void ZoomBy(float amount, Vector3? toward)
	{
		var before = _rig.ZoomGoal;
		_rig.ZoomGoal = Math.Clamp(before + amount * Prefs.Zoom, 0, 1);
		var dz = _rig.ZoomGoal - before;
		// Zooming in draws the view toward the cursor (orbit keeps its focus).
		if (dz > 0 && toward is { } t && Prefs.Scheme != "orbit")
		{
			var g = _rig.Goal;
			var k = MathF.Min(0.35f, dz * 2.2f);
			MoveGoal((t.X - g.X) * k, (t.Z - g.Z) * k);
		}
	}

	/** A wheel notch (or a trackpad's scroll): up/down zooms, sideways turns round the focus. */
	public void Wheel(float dx, float dy, Vector3? toward)
	{
		if (dy != 0) ZoomBy(-dy * 0.0009f, toward);
		if (dx != 0) _rig.Yaw += dx * 0.004f * Prefs.Rotate;
	}

	/** A trackpad pinch (macOS): `factor` > 1 spreading. */
	public void Magnify(float factor, Vector3? toward) => ZoomBy(MathF.Log(factor) * 1.2f, toward);

	/**
	 * Touches, for the two-finger gestures (one finger stays with the session's pointer handling,
	 * which Godot hands over as an emulated mouse). Returns true while two fingers are down.
	 */
	public bool Touch(InputEvent e)
	{
		switch (e)
		{
			case InputEventScreenTouch t:
				if (t.Pressed) _fingers[t.Index] = t.Position;
				else _fingers.Remove(t.Index);
				if (_fingers.Count == 2 && !TwoFingers)
				{
					TwoFingers = true;
					CancelDrag();
					Gesture?.Invoke();
				}
				_two = _fingers.Count == 2 ? Measure() : null;
				if (_fingers.Count == 0) TwoFingers = false;
				break;
			case InputEventScreenDrag d when _fingers.ContainsKey(d.Index):
				_fingers[d.Index] = d.Position;
				if (_fingers.Count != 2 || _two is not { } last) break;
				var m = Measure();
				var da = m.a - last.a;
				if (da > MathF.PI) da -= MathF.Tau;
				if (da < -MathF.PI) da += MathF.Tau;
				Pinch(m.d / last.d);
				PanScreen(m.mid.X - last.mid.X, m.mid.Y - last.mid.Y);
				Twist(da);
				_two = m;
				break;
		}
		return TwoFingers;
	}

	(Vector2 mid, float d, float a) Measure()
	{
		var e = _fingers.Values.GetEnumerator();
		e.MoveNext();
		var p = e.Current;
		e.MoveNext();
		var q = e.Current;
		return ((p + q) / 2, MathF.Max(1, p.DistanceTo(q)), MathF.Atan2(q.Y - p.Y, q.X - p.X));
	}

	static readonly Dictionary<string, Key> Keys = [];

	static bool Held(string action)
	{
		var name = Ui.Settings.Current.Controls.Keys.GetValueOrDefault(action, "");
		if (name == "") return false;
		if (!Keys.TryGetValue(name, out var key)) Keys[name] = key = OS.FindKeycodeFromString(name.Length == 1 ? name.ToUpperInvariant() : name);
		return key != Key.None && Input.IsKeyPressed(key);
	}

	public void Update(float dt, Vector2? pointer)
	{
		// Keyboard pan: about 40% of the view per second.
		var size = _rig.Camera.GetViewport().GetVisibleRect().Size;
		float px = 0, py = 0;
		if (Held("panLeft") || Input.IsKeyPressed(Key.Left)) px += 1;
		if (Held("panRight") || Input.IsKeyPressed(Key.Right)) px -= 1;
		if (Held("panUp") || Input.IsKeyPressed(Key.Up)) py += 1;
		if (Held("panDown") || Input.IsKeyPressed(Key.Down)) py -= 1;
		// Strategy: the screen's edges pan too.
		if (Prefs.Scheme == "strategy" && Prefs.EdgePan && pointer is { } p && _drag == null)
		{
			const float m = 14;
			if (p.X >= 0 && p.X < m) px += 1;
			if (p.X > size.X - m) px -= 1;
			if (p.Y >= 0 && p.Y < m) py += 1;
			if (p.Y > size.Y - m) py -= 1;
		}
		if (px != 0 || py != 0) PanScreen(px * size.X * 0.4f * dt, py * size.Y * 0.4f * dt);
		if (Held("turnLeft")) _rig.Yaw += 1.6f * dt * Prefs.Rotate;
		if (Held("turnRight")) _rig.Yaw -= 1.6f * dt * Prefs.Rotate;
		// Momentum after a flick.
		if (_drag == null && (MathF.Abs(_vel.X) > 4 || MathF.Abs(_vel.Y) > 4))
		{
			PanScreen(_vel.X * dt, _vel.Y * dt);
			_vel *= MathF.Exp(-dt * 5);
		}
		if (_recentre is { } rc)
		{
			var g = _rig.Goal;
			var k = 1 - MathF.Exp(-dt * 6);
			g.X += (rc.X - g.X) * k;
			g.Z += (rc.Z - g.Z) * k;
			_rig.Goal = g;
			if (new Vector2(rc.X - g.X, rc.Z - g.Z).Length() < 0.05f) _recentre = null;
		}
		var f = Follow?.Invoke();
		if (f is { } at) _rig.Goal = at;
		else if (Follow != null) Follow = null;
		// Ride the terrain: ease the focus height toward the ground under it.
		if (f == null && _panned)
		{
			var g = _rig.Goal;
			g.Y += (_heightAt(g.X, g.Z) + 0.4f - g.Y) * MathF.Min(1, dt * 8);
			_rig.Goal = g;
		}
	}
}
