using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * A stitched felt patch (the hub's cards and boards, hub.css): a soft rounded patch of cream with a
 * dashed seam sewn just inside its edge, and a gentle shadow under it.
 */
public partial class Patch : PanelContainer
{
	/** The seam's colour (transparent: none), how far in it runs, and how thick. */
	public Color Seam = new(160 / 255f, 120 / 255f, 80 / 255f, 0.4f);
	public float SeamIn = 5, SeamWidth = 1.6f;
	float _radius;

	/** A patch in `fill`, `radius` round, with `pad` inside it. */
	public static T Make<T>(Color fill, float radius = 22, float pad = 10, float shadow = 8) where T : Patch, new()
	{
		var p = new T { _radius = radius };
		p.AddThemeStyleboxOverride("panel", Box(fill, radius, pad, shadow));
		return p;
	}

	public static Patch Make(Color fill, float radius = 22, float pad = 10, float shadow = 8) => Make<Patch>(fill, radius, pad, shadow);

	/** The patch's own box: rounded, filled, softly shadowed. */
	public static StyleBoxFlat Box(Color fill, float radius, float pad, float shadow = 8) => new()
	{
		BgColor = fill,
		CornerRadiusTopLeft = (int)radius, CornerRadiusTopRight = (int)radius, CornerRadiusBottomLeft = (int)radius, CornerRadiusBottomRight = (int)radius,
		CornerDetail = 10,
		ShadowColor = new Color(90 / 255f, 60 / 255f, 30 / 255f, shadow > 0 ? 0.16f : 0),
		ShadowSize = (int)shadow,
		ShadowOffset = new Vector2(0, shadow / 3),
		ContentMarginLeft = pad, ContentMarginRight = pad, ContentMarginTop = pad, ContentMarginBottom = pad,
		AntiAliasing = true,
	};

	/** Change its fill (a row lit gold as the player's own). */
	public void Fill(Color fill)
	{
		if (GetThemeStylebox("panel") is StyleBoxFlat b)
		{
			var c = (StyleBoxFlat)b.Duplicate();
			c.BgColor = fill;
			AddThemeStyleboxOverride("panel", c);
		}
	}

	public override void _Draw()
	{
		if (Seam.A <= 0) return;
		DrawSeam(this, new Rect2(Vector2.Zero, Size).Grow(-SeamIn), MathF.Max(2, _radius - SeamIn), Seam, SeamWidth);
	}

	/** A dashed seam round a rounded rectangle. */
	public static void DrawSeam(CanvasItem on, Rect2 r, float radius, Color colour, float width, float dash = 6, float gap = 4)
	{
		if (r.Size.X <= 2 || r.Size.Y <= 2) return;
		radius = MathF.Min(radius, MathF.Min(r.Size.X, r.Size.Y) / 2);
		var pts = new List<Vector2>();
		void Corner(Vector2 c, float from)
		{
			for (var i = 0; i <= 6; i++)
			{
				var a = from + i / 6f * MathF.PI / 2;
				pts.Add(c + new Vector2(MathF.Cos(a), MathF.Sin(a)) * radius);
			}
		}
		Corner(new Vector2(r.End.X - radius, r.Position.Y + radius), -MathF.PI / 2);
		Corner(new Vector2(r.End.X - radius, r.End.Y - radius), 0);
		Corner(new Vector2(r.Position.X + radius, r.End.Y - radius), MathF.PI / 2);
		Corner(new Vector2(r.Position.X + radius, r.Position.Y + radius), MathF.PI);
		pts.Add(pts[0]);
		// Walk the outline, pen down for `dash`, up for `gap`.
		var on_ = true;
		var left = dash;
		for (var i = 0; i + 1 < pts.Count; i++)
		{
			var a = pts[i];
			var b = pts[i + 1];
			var len = a.DistanceTo(b);
			var t = 0f;
			while (len - t > 1e-3f)
			{
				var step = MathF.Min(left, len - t);
				var p0 = a.Lerp(b, t / len);
				var p1 = a.Lerp(b, (t + step) / len);
				if (on_) on.DrawLine(p0, p1, colour, width, true);
				t += step;
				left -= step;
				if (left <= 1e-3f)
				{
					on_ = !on_;
					left = on_ ? dash : gap;
				}
			}
		}
	}
}
