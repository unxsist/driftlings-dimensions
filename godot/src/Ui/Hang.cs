using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The hanging rig (apps/game/src/v2/ui/hang.ts): every rope in the UI runs from a real anchor (the
 * log beam across the top) down to a real attach point (a brass eyelet on a sign or a perch), and
 * its length comes from the layout, so nothing ever dangles in mid-air, at any size. A hung thing
 * sways gently about where its ropes are tied (slower on longer ropes; still for reduced motion).
 * The ropes and wraps are drawn behind the hanger and its eyelets in front, each on a layer that
 * follows the hanger's place and sway; hanger and layers share a parent that isn't a container.
 */
public partial class Hang : Control
{
	Control _hanger = null!, _anchor = null!;
	Control _front = null!;
	/** Eyelet places along the top and down from it: a value, and whether it's a share of the size. */
	(float v, bool share)[] _eyes = [];
	(float v, bool share) _eyeY;
	float? _drop;
	float _sway, _tie, _period, _phase, _ropeW = 7;
	bool _eyelets, _endKnot, _knots;
	readonly List<(TextureRect rope, TextureRect? knot, TextureRect? eye, TextureRect? end)> _parts = [];
	static readonly Random Rng = new(1);

	/**
	 * Hang `hanger` from `anchor`: eyelets at `eyes` along its top (px from the left, negative px from
	 * the right, or %), `eyeY` below its top (px or %); `drop`: moved to hang this far below the
	 * anchor's tie line; `sway` in degrees; `endKnot`: a rope wrap at its end instead of an eyelet
	 * (a log hung from a log).
	 */
	public static Hang On(Control hanger, Control anchor, string eyes = "18%,82%", string eyeY = "10", float? drop = null, float sway = 0.5f, bool eyelets = true, bool endKnot = false, float tie = 0.5f, bool knots = true, float ropeWidth = 7)
	{
		var parent = hanger.GetParent();
		var h = new Hang
		{
			_hanger = hanger, _anchor = anchor, _eyes = Array.ConvertAll(eyes.Split(','), Spec), _eyeY = Spec(eyeY), _drop = drop, _sway = sway, _eyelets = eyelets && !endKnot,
			_endKnot = endKnot, _tie = tie, _knots = knots, _ropeW = ropeWidth, MouseFilter = MouseFilterEnum.Ignore, Name = $"{hanger.Name}Ropes",
		};
		h._front = new Control { MouseFilter = MouseFilterEnum.Ignore, Name = $"{hanger.Name}Eyes" };
		// Behind the hanger, the eyelets in front of it.
		parent.AddChild(h);
		parent.MoveChild(h, hanger.GetIndex());
		parent.AddChild(h._front);
		parent.MoveChild(h._front, hanger.GetIndex() + 1);
		h._phase = -(float)Rng.NextDouble() * 8;
		foreach (var _ in h._eyes)
		{
			var rope = new TextureRect { Texture = UiKit.Sprite("rope", ropeWidth / 31f), StretchMode = TextureRect.StretchModeEnum.Tile, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, MouseFilter = MouseFilterEnum.Ignore };
			h.AddChild(rope);
			TextureRect? knot = null, eye = null, end = null;
			if (knots)
			{
				knot = new TextureRect { Texture = UiKit.Sprite("knot", 0.25f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, MouseFilter = MouseFilterEnum.Ignore };
				h.AddChild(knot);
			}
			if (h._eyelets)
			{
				eye = new TextureRect { Texture = UiKit.Sprite("eyelet", 14f / 92f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, Size = new Vector2(14, 14), MouseFilter = MouseFilterEnum.Ignore };
				h._front.AddChild(eye);
			}
			if (endKnot)
			{
				end = new TextureRect { Texture = UiKit.Sprite("knot", 0.25f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, MouseFilter = MouseFilterEnum.Ignore };
				h._front.AddChild(end);
			}
			h._parts.Add((rope, knot, eye, end));
		}
		return h;
	}

	/** A glowing paper lantern on its own rope from the anchor, `left` (or, negative, from the right) px along it. */
	public static Control Lantern(Control parent, Control anchor, float left, float drop, float size = 46, float sway = 2.2f)
	{
		var lantern = new Control { MouseFilter = MouseFilterEnum.Ignore, Size = new Vector2(size, size * 390f / 236), Name = "Lantern" };
		var glow = new TextureRect { Texture = Glow(), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, Size = new Vector2(size * 3, size * 3), Position = new Vector2(-size, lantern.Size.Y * 0.55f - size * 1.5f), MouseFilter = MouseFilterEnum.Ignore };
		lantern.AddChild(glow);
		lantern.AddChild(new TextureRect { Texture = UiKit.Sprite("lantern", size / 236f), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, Size = lantern.Size, MouseFilter = MouseFilterEnum.Ignore });
		parent.AddChild(lantern);
		var h = On(lantern, anchor, "50%", "1", drop, sway, eyelets: false, ropeWidth: 5);
		h._lanternLeft = left;
		lantern.SetMeta(Rig, h);
		return lantern;
	}

	static readonly StringName Rig = "hang";

	/** Move a lantern along its anchor (`left` px; negative: from the right end). */
	public static void Slide(Control lantern, float left)
	{
		if (lantern.HasMeta(Rig) && lantern.GetMeta(Rig).AsGodotObject() is Hang h) h._lanternLeft = left;
	}

	float? _lanternLeft;
	/** A layer takes the hanger's place and sway. */
	void Follow(Control layer, float rot)
	{
		layer.Position = _hanger.Position;
		layer.Size = _hanger.Size;
		layer.PivotOffset = _hanger.PivotOffset;
		layer.Rotation = rot;
	}

	static GradientTexture2D? _glow;
	static GradientTexture2D Glow() => _glow ??= new GradientTexture2D
	{
		Gradient = new Gradient { Colors = [new Color(1, 0.77f, 0.43f, 0.5f), new Color(1, 0.67f, 0.31f, 0.16f), new Color(1, 0.67f, 0.31f, 0)], Offsets = [0, 0.45f, 0.7f] },
		Fill = GradientTexture2D.FillEnum.Radial, FillFrom = new Vector2(0.5f, 0.5f), FillTo = new Vector2(0.5f, 0), Width = 128, Height = 128,
	};

	/** "18%" (a share of the size), "24" (px from the start) or "-24" (px from the end). */
	static (float v, bool share) Spec(string spec)
	{
		var t = spec.Trim();
		if (t.EndsWith('%')) return (float.Parse(t[..^1], System.Globalization.CultureInfo.InvariantCulture) / 100, true);
		var v = float.Parse(t, System.Globalization.CultureInfo.InvariantCulture);
		return (v == 0 && t.StartsWith('-') ? -1e-6f : v, false);
	}

	static float At((float v, bool share) s, float of) => s.share ? s.v * of : s.v < 0 ? of + s.v : s.v;

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Hang");
		if (!IsInstanceValid(_hanger) || !_hanger.IsInsideTree())
		{
			QueueFree();
			_front.QueueFree();
			return;
		}
		Visible = _front.Visible = _hanger.Visible;
		var a = _anchor.GetGlobalRect();
		var tie = a.Position.Y + a.Size.Y * _tie;
		// A lantern stands along the anchor (from its right end when negative).
		if (_lanternLeft is { } lx)
		{
			var x = lx >= 0 ? a.Position.X + lx : a.End.X + lx - _hanger.Size.X;
			_hanger.GlobalPosition = new Vector2(x, _hanger.GlobalPosition.Y);
		}
		// Drops move the hanger (measured upright: its own position, not its sway).
		var parentAt = (_hanger.GetParent() as CanvasItem)?.GetGlobalTransform().Origin ?? Vector2.Zero;
		if (_drop is { } d) _hanger.Position = new Vector2(_hanger.Position.X, tie + d - parentAt.Y);
		var top = _hanger.Position + parentAt;
		var w = _hanger.Size.X;
		var eyeY = At(_eyeY, _hanger.Size.Y);
		float ox = 0, oy = 0, len = 0;
		var knotH = a.Size.Y * 1.12f;
		for (var i = 0; i < _parts.Count; i++)
		{
			var x = At(_eyes[i], w);
			// The rope rises straight up to the anchor; where the anchor is narrower, it angles in.
			var tx = Math.Clamp(top.X + x, a.Position.X + 6, a.End.X - 6) - top.X;
			var ty = tie - top.Y;
			var (rope, knot, eye, end) = _parts[i];
			float dx = tx - x, dy = ty - eyeY;
			var l = MathF.Sqrt(dx * dx + dy * dy);
			// (A rope's box hangs from its bottom end, the eyelet, turned toward its top end.)
			rope.Size = new Vector2(_ropeW, l);
			rope.PivotOffset = new Vector2(_ropeW / 2, l);
			rope.Position = new Vector2(x - _ropeW / 2, eyeY - l);
			rope.Rotation = MathF.Atan2(dx, -dy);
			if (knot != null)
			{
				knot.Size = new Vector2(knotH * 0.8f / 1.54f, knotH);
				knot.Position = new Vector2(tx - knot.Size.X / 2, ty - knot.Size.Y * 0.46f);
			}
			if (eye != null) eye.Position = new Vector2(x - 7, eyeY - 7);
			if (end != null)
			{
				var eh = _hanger.Size.Y * 1.12f;
				end.Size = new Vector2(eh * 0.8f / 1.54f, eh);
				end.Position = new Vector2(x - end.Size.X / 2, eyeY - eh * 0.46f);
			}
			ox += tx;
			oy += ty;
			len += l;
		}
		ox /= _parts.Count;
		oy /= _parts.Count;
		len /= _parts.Count;
		// Sway about the middle of the rope tops (the anchor), slower on longer ropes.
		if (_period == 0) _period = 3.2f + MathF.Sqrt(MathF.Max(10, len)) * 0.35f + (float)Rng.NextDouble() * 1.2f;
		var still = Settings.Current.Access.ReduceMotion || _sway <= 0;
		var t = Time.GetTicksMsec() / 1000f - _phase;
		var rot = still ? 0 : Mathf.DegToRad(_sway) * -MathF.Cos(t / _period * MathF.PI);
		_hanger.PivotOffset = new Vector2(ox, oy);
		_hanger.Rotation = rot;
		Follow(this, rot);
		Follow(_front, rot);
	}
}
