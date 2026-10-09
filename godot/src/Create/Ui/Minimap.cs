using System;
using Driftlings.Js;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * The overview (create/ui/minimap.ts): the island from above (its heights shaded like a felt map),
 * the paths and points over it, and a cone for where the camera looks. Tap or drag on it to fly
 * there. It draws again only when the level, the island or the camera has changed.
 */
public partial class Minimap : Control
{
	readonly Editor _ed;
	ImageTexture? _heights;
	float _s = 1, _ox, _oz;
	Vector4 _lastCam;
	bool _dirty = true, _down;

	public Minimap(Editor ed)
	{
		_ed = ed;
		MouseFilter = MouseFilterEnum.Stop;
		ClipContents = true;
		TooltipText = Ui.Words.T("create.mapLabel");
	}

	/** The island grew: shade its heights again. */
	public void Regrow()
	{
		_heights = _ed.Island.Current?.World is { } w ? Shade(w) : null;
		_dirty = true;
	}

	/** The level changed: draw again. */
	public void Touch() => _dirty = true;

	public override void _Process(double delta)
	{
		var rig = _ed.Rig;
		var cam = new Vector4(rig.Yaw, rig.Target.X, rig.Target.Z, rig.Zoom);
		if (!_dirty && cam.IsEqualApprox(_lastCam)) return;
		_lastCam = cam;
		_dirty = false;
		QueueRedraw();
	}

	Vector2 ToS(float x, float z) => new((x - _ox) * _s, (z - _oz) * _s);

	public override void _Draw()
	{
		var size = Size;
		if (size.X < 2) return;
		var w = _ed.Island.Current?.World;
		float W = w?.Size.X ?? 50, D = w?.Size.Z ?? 40;
		_s = MathF.Min(size.X / W, size.Y / D) * 0.96f;
		_ox = W / 2 - size.X / 2 / _s;
		_oz = D / 2 - size.Y / 2 / _s;
		if (_heights != null && w != null) DrawTextureRect(_heights, new Rect2(ToS(0, 0), new Vector2(w.Nx * 0.25f * _s, w.Nz * 0.25f * _s)), false);
		var s = _ed.Spec;
		foreach (var v in SP.Edges(s))
		{
			if (v is not JsObject e) continue;
			var pts = Geometry.EdgePoints(s, e);
			if (pts.Length < 2) continue;
			var line = new Vector2[pts.Length];
			for (var i = 0; i < pts.Length; i++) line[i] = ToS(pts[i].X, pts[i].Z);
			DrawPolyline(line, new Color(1, 0.96f, 0.88f, 0.95f), 4, true);
			DrawPolyline(line, SP.Kind(e) == "walk" ? new Color("#8a5428") : new Color(Art.Kind(SP.Kind(e)).Color), 2, true);
		}
		var ink = new Color("#4a2818");
		foreach (var (_, v) in SP.Nodes(s).Entries)
		{
			if (v is not JsObject n) continue;
			var (x, z) = SP.At(n);
			var p = ToS((float)x, (float)z);
			var big = SP.Flag(n, "entrance") || SP.Flag(n, "exit");
			var col = SP.Flag(n, "entrance") ? new Color("#a57cf2") : SP.Flag(n, "exit") ? new Color("#ffbf2a") : SP.Flag(n, "void") ? new Color("#ff8cc0") : new Color("#fff6e3");
			DrawCircle(p, big ? 4.5f : 2.6f, col);
			DrawArc(p, big ? 4.5f : 2.6f, 0, MathF.Tau, 16, ink, 1.2f, true);
		}
		// The camera: where it looks, and which way.
		var rig = _ed.Rig;
		var c = ToS(rig.Target.X, rig.Target.Z);
		float dx = -MathF.Sin(rig.Yaw), dz = -MathF.Cos(rig.Yaw);
		var reach = (12 + (1 - rig.Zoom) * 40) * _s;
		var from = c - new Vector2(dx, dz) * reach * 0.35f;
		var a = MathF.Atan2(dz, dx);
		var cone = new Vector2[14];
		cone[0] = from;
		for (var i = 0; i <= 12; i++)
		{
			var t = a - 0.42f + 0.84f * i / 12;
			cone[i + 1] = from + new Vector2(MathF.Cos(t), MathF.Sin(t)) * reach;
		}
		DrawColoredPolygon(cone, new Color(1, 0.82f, 0.48f, 0.28f));
		var outline = new Vector2[15];
		Array.Copy(cone, outline, 14);
		outline[14] = from;
		DrawPolyline(outline, new Color(1, 0.75f, 0.31f, 0.9f), 1.5f, true);
		DrawCircle(c, 3.5f, new Color("#ffbf2a"));
	}

	void Fly(Vector2 at)
	{
		float x = at.X / _s + _ox, z = at.Y / _s + _oz;
		_ed.FlyTo(new Vector3(x, _ed.GroundAt(x, z), z));
	}

	public override void _GuiInput(InputEvent e)
	{
		switch (e)
		{
			case InputEventMouseButton { ButtonIndex: MouseButton.Left } b:
				_down = b.Pressed;
				if (b.Pressed) Fly(b.Position);
				AcceptEvent();
				break;
			case InputEventMouseMotion m when _down:
				Fly(m.Position);
				AcceptEvent();
				break;
		}
	}

	static byte B(float v) => (byte)Math.Clamp(MathF.Round(v), 0, 255);

	/** The island's heights as a little picture: tiers in deepening greens, cliffs in earth. */
	static ImageTexture Shade(World.LevelWorld w)
	{
		int nx = w.Nx, nz = w.Nz;
		var data = new byte[nx * nz * 4];
		var h = w.H;
		for (var z = 0; z < nz; z++)
			for (var x = 0; x < nx; x++)
			{
				var k = z * nx + x;
				var o = k * 4;
				var v = h[k];
				if (float.IsNaN(v)) continue;
				var tier = (v - SP.BaseY) / 10;
				var hx = k + 1 < h.Length ? h[k + 1] : v;
				var hz = k + nx < h.Length ? h[k + nx] : v;
				var sh = float.IsNaN(hx) || float.IsNaN(hz) ? 0 : Math.Clamp((v - hx + v - hz) * 1.2f, -1, 1);
				var cliff = MathF.Abs(v - (float.IsNaN(hx) ? v : hx)) > 0.9f || MathF.Abs(v - (float.IsNaN(hz) ? v : hz)) > 0.9f;
				float r = cliff ? 168 : 118 - tier * 50, g = cliff ? 110 : 184 + tier * 26, b = cliff ? 68 : 86 - tier * 18;
				data[o] = B(r + sh * 30);
				data[o + 1] = B(g + sh * 30);
				data[o + 2] = B(b + sh * 25);
				data[o + 3] = 255;
			}
		return ImageTexture.CreateFromImage(Image.CreateFromData(nx, nz, false, Image.Format.Rgba8, data));
	}
}
