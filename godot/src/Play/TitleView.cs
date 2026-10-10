using System;
using System.Collections.Generic;
using Driftlings.Gfx;
using Godot;

namespace Driftlings.Play;

/**
 * The main menu's camera (apps/game/src/v2/menuView.ts and menu.ts's loop). It looks at the title
 * island's subjects (the lantern-tree home, the portal, the friends round the campfire) and frames
 * them whole in the room the menu leaves free: as big as that room allows, in its middle, all
 * through a slow sway to and fro (the pointer nudges it a little more). It turns round the
 * subjects' middle, so the sway never carries them out of their room. On a screen too narrow for
 * the first angle it looks from the second.
 */
public partial class TitleView : Node
{
	/** Round the island, best first; how far it sways each way (the nudge included); how high it looks down from. */
	static readonly float[] Yaws = [-0.6f, -1.25f];
	const float Sway = 0.13f, Pitch = 0.42f, Nudge = 0.03f;
	const float Zoom0 = 0.01f, Zoom1 = 0.75f;

	readonly CameraRig _rig;
	readonly List<Vector3> _points = [];
	Vector3 _heart;
	float _yaw, _across, _up, _drift;
	Gfx.PostChain? _post;
	/** How fast the sway goes (`--sway <k>`, for footage). */
	static readonly float SwayK = float.TryParse(Main.Args.GetValueOrDefault("sway"), System.Globalization.CultureInfo.InvariantCulture, out var k) ? k : 1;

	public TitleView(CameraRig rig, IEnumerable<Node3D> subjects, IEnumerable<Aabb> boxes, Gfx.PostChain? post)
	{
		Name = "TitleView";
		_rig = rig;
		_post = post;
		foreach (var s in subjects) Surface(s, Transform3D.Identity * s.GlobalTransform, _points);
		foreach (var b in boxes)
			for (var i = 0; i < 8; i++) _points.Add(new Vector3((i & 1) != 0 ? b.End.X : b.Position.X, (i & 2) != 0 ? b.End.Y : b.Position.Y, (i & 4) != 0 ? b.End.Z : b.Position.Z));
		var lo = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
		var hi = -lo;
		foreach (var p in _points)
		{
			lo = lo.Min(p);
			hi = hi.Max(p);
		}
		_heart = (lo + hi) / 2;
		_yaw = Yaws[0];
	}

	/** Points on an object's solid surfaces (a few hundred at most): its meshes, not its glows. */
	static void Surface(Node n, Transform3D at, List<Vector3> into)
	{
		var all = new List<(MeshInstance3D mi, Transform3D t)>();
		void Walk(Node x)
		{
			if (x is MeshInstance3D mi && mi.Mesh != null && mi.Visible && mi.Transparency == 0) all.Add((mi, mi.GlobalTransform));
			foreach (var c in x.GetChildren()) Walk(c);
		}
		Walk(n);
		var total = 0;
		var faces = new List<Vector3[]>();
		foreach (var (mi, _) in all)
		{
			var f = mi.Mesh.GetFaces();
			faces.Add(f);
			total += f.Length;
		}
		var step = Math.Max(1, total / 400);
		var k = 0;
		for (var m = 0; m < all.Count; m++)
			foreach (var v in faces[m])
				if (k++ % step == 0) into.Add(all[m].t * v);
	}

	static float DistAt(float z) => Mathf.Lerp(78f, 4.2f, MathF.Pow(z, 0.7f));
	static float FovAt(float z) => Mathf.DegToRad(Mathf.Lerp(30f, 42f, z));
	static float BasePitchAt(float z) => Mathf.Lerp(0.62f, 0.16f, z);
	/** Half the view's height at the focus (world units) at a zoom. */
	static float HalfHeightAt(float z) => DistAt(z) * MathF.Tan(FovAt(z) / 2);

	/** The zoom that shows `half` world units above and below the focus. */
	static float ZoomFor(float half)
	{
		float lo = Zoom0, hi = Zoom1;
		for (var i = 0; i < 24; i++)
		{
			var z = (lo + hi) / 2;
			if (HalfHeightAt(z) > half) lo = z;
			else hi = z;
		}
		return lo;
	}

	/** Where the camera aims at a yaw: off the subjects' middle, so that middle holds its place on screen. */
	Vector3 Focus(float yaw) => new(_heart.X + MathF.Cos(yaw) * _across, _heart.Y + _up, _heart.Z - MathF.Sin(yaw) * _across);

	float PitchBias(float zoom) => Pitch - BasePitchAt(zoom);

	/** Set the rig to look from a yaw at a zoom, at once. */
	void Place(float yaw, float zoom)
	{
		var r = _rig;
		r.Yaw = yaw;
		r.Zoom = r.ZoomGoal = zoom;
		r.PitchBias = PitchBias(zoom);
		r.Goal = r.Target = Focus(yaw);
		r.Step(10);
	}

	/** The subjects' extent on the screen now, grown into `box`. */
	Rect2 Extent(Rect2? box)
	{
		var cam = _rig.Camera;
		float l = box?.Position.X ?? float.MaxValue, t = box?.Position.Y ?? float.MaxValue, r = box?.End.X ?? float.MinValue, b = box?.End.Y ?? float.MinValue;
		foreach (var p in _points)
		{
			if (cam.IsPositionBehind(p)) continue;
			var s = cam.UnprojectPosition(p);
			l = MathF.Min(l, s.X);
			r = MathF.Max(r, s.X);
			t = MathF.Min(t, s.Y);
			b = MathF.Max(b, s.Y);
		}
		return new Rect2(l, t, r - l, b - t);
	}

	/** Frame the subjects in one room from one yaw: as big as it allows, then into its middle. */
	(float zoom, float across, float up, bool whole) Shoot(Rect2 room, float yaw)
	{
		var H = _rig.Camera.GetViewport().GetVisibleRect().Size.Y;
		float zoom = 0.3f, k = 1;
		_across = _up = 0;
		for (var i = 0; i < 14; i++)
		{
			Rect2? box = null;
			foreach (var y in new[] { yaw - Sway, yaw, yaw + Sway })
			{
				Place(y, zoom);
				box = Extent(box);
			}
			var bx = box!.Value;
			// Points per world unit at the focus, and how much bigger the subjects could be.
			var ppu = H / 2 / HalfHeightAt(zoom);
			k = MathF.Min(room.Size.X / bx.Size.X, room.Size.Y / bx.Size.Y);
			_across -= (room.GetCenter().X - bx.GetCenter().X) / ppu;
			_up += (room.GetCenter().Y - bx.GetCenter().Y) / ppu / MathF.Cos(Pitch);
			zoom = Math.Clamp(ZoomFor(HalfHeightAt(zoom) / k), Zoom0, Zoom1);
		}
		return (zoom, _across, _up, k > 0.97f);
	}

	/** Frame the subjects in the roomiest of `rooms`, from the first yaw that shows them whole (else the biggest). */
	public void Fit(params Rect2[] rooms)
	{
		(float yaw, float zoom, float across, float up, bool whole)? best = null;
		foreach (var yaw in Yaws)
		{
			foreach (var room in rooms)
			{
				if (room.Size.X < 40 || room.Size.Y < 40) continue;
				var (zoom, across, up, whole) = Shoot(room, yaw);
				if (best is not { } b || (whole && !b.whole) || (whole == b.whole && zoom > b.zoom)) best = (yaw, zoom, across, up, whole);
			}
			if (best is { whole: true }) break;
		}
		var shot = best ?? (Yaws[0], 0.2f, 0, 0, false);
		(_yaw, _across, _up) = (shot.yaw, shot.across, shot.up);
		Place(_yaw, shot.zoom);
	}

	public override void _Process(double delta)
	{
		var dt = MathF.Min((float)delta, 0.1f);
		// A slow sway to and fro (the pointer nudges it a little more), the home staying on the left.
		if (!Ui.Settings.Current.Access.ReduceMotion) _drift += dt * SwayK;
		var size = _rig.Camera.GetViewport().GetVisibleRect().Size;
		var m = _rig.Camera.GetViewport().GetMousePosition();
		float mx = m.X / size.X - 0.5f, my = m.Y / size.Y - 0.5f;
		if (float.IsNaN(mx) || MathF.Abs(mx) > 0.5f || MathF.Abs(my) > 0.5f) mx = my = 0;
		var yaw = MathF.Sin(_drift * 0.07f) * (Sway - Nudge) + _yaw + mx * Nudge * 2;
		_rig.Yaw = yaw;
		_rig.Goal = Focus(yaw);
		_rig.PitchBias = PitchBias(_rig.ZoomGoal) - my * 0.03f;
		// The tilt-shift's sharp band: over the home, the portal and the fire.
		if (_post != null)
		{
			var sharp = Extent(null);
			_post.FocusY = 1 - sharp.GetCenter().Y / size.Y;
			_post.TiltBand = MathF.Max(0.13f, sharp.Size.Y / 2 / size.Y + 0.02f);
		}
	}
}
