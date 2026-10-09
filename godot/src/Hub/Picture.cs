using System;
using System.Collections.Generic;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * An island's picture (hub/cards.ts thumb, placeholder): its thumbnail, fading in once it's come,
 * over its world's felt (a glow, the felt's colours, the world's icon and a dashed seam), in a
 * cream-rimmed frame; the world's felt disc in its corner, a star if it's featured, a "New" ribbon
 * in its first days, and its state if it isn't live.
 */
public static class Picture
{
	const long NewForMs = 3 * 86_400_000L;
	static readonly Dictionary<string, (Texture2D felt, Texture2D glow)> Felts = [];

	/** Let the world felts go (at exit). */
	public static void Release() => Felts.Clear();

	static (Texture2D felt, Texture2D glow) FeltOf(string world)
	{
		if (Felts.TryGetValue(world, out var f)) return f;
		var (glow, a, b) = Look.Felt.GetValueOrDefault(world, Look.Felt["meadow"]);
		var felt = new GradientTexture2D { Gradient = new Gradient { Colors = [a, b], Offsets = [0, 1] }, FillFrom = new Vector2(0.2f, 0), FillTo = new Vector2(0.8f, 1), Width = 64, Height = 64 };
		var at = world == "cloud" ? new Vector2(0.7f, 0.8f) : new Vector2(0.3f, 0.2f);
		var shine = new GradientTexture2D
		{
			Gradient = new Gradient { Colors = [glow, new Color(glow, 0)], Offsets = [0, 1] },
			Fill = GradientTexture2D.FillEnum.Radial, FillFrom = at, FillTo = at + new Vector2(0.6f, 0), Width = 64, Height = 64,
		};
		return Felts[world] = (felt, shine);
	}

	/** The picture for an island's card (`big`: the sheet's). */
	public static Control Make(LevelCard card, bool big = false)
	{
		var box = new AspectRatioContainer { Ratio = 16f / 9f, StretchMode = AspectRatioContainer.StretchModeEnum.WidthControlsHeight, MouseFilter = Control.MouseFilterEnum.Ignore, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
		var holder = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
		box.AddChild(holder);
		// (A container asks its children for their height: the picture's comes from its width.)
		box.Resized += () =>
		{
			var h = MathF.Round(box.Size.X * 9 / 16);
			if (MathF.Abs(box.CustomMinimumSize.Y - h) > 0.5f) box.CustomMinimumSize = new Vector2(0, h);
		};
		var radius = big ? 18 : 15;
		// The frame: a cream rim and a thin brown line round it, the felt clipped inside.
		var frame = new Panel { MouseFilter = Control.MouseFilterEnum.Ignore, ClipChildren = CanvasItem.ClipChildrenMode.AndDraw };
		frame.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		frame.AddThemeStyleboxOverride("panel", new StyleBoxFlat
		{
			BgColor = new Color("#e7d6b6"), CornerRadiusTopLeft = radius, CornerRadiusTopRight = radius, CornerRadiusBottomLeft = radius, CornerRadiusBottomRight = radius, CornerDetail = 10,
			AntiAliasing = true,
		});
		holder.AddChild(frame);
		var (felt, glow) = FeltOf(card.World);
		frame.AddChild(Fill(felt));
		frame.AddChild(Fill(glow, 0.9f));
		var w = Look.World.GetValueOrDefault(card.World, Look.World["meadow"]);
		var icon = Look.Icon(w.icon, big ? 120 : 84, "#fffaf0", 1.6f);
		icon.Modulate = new Color(1, 1, 1, 0.88f);
		icon.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		icon.StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered;
		icon.ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize;
		icon.AnchorLeft = icon.AnchorRight = 0.5f;
		icon.AnchorTop = icon.AnchorBottom = 0.5f;
		var s = big ? 60 : 42;
		(icon.OffsetLeft, icon.OffsetRight, icon.OffsetTop, icon.OffsetBottom) = (-s, s, -s, s);
		frame.AddChild(icon);
		var seam = new FeltSeam { MouseFilter = Control.MouseFilterEnum.Ignore };
		seam.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		frame.AddChild(seam);
		// The thumbnail, over the felt once it's come.
		var thumb = new TextureRect { ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered, MouseFilter = Control.MouseFilterEnum.Ignore, Modulate = new Color(1, 1, 1, 0) };
		thumb.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		frame.AddChild(thumb);
		Load(thumb, card.Thumb);
		// The rim.
		var rim = new Panel { MouseFilter = Control.MouseFilterEnum.Ignore };
		rim.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		var rb = new StyleBoxFlat
		{
			DrawCenter = false, BorderColor = new Color(1, 0.98f, 0.93f, 0.9f), CornerRadiusTopLeft = radius, CornerRadiusTopRight = radius, CornerRadiusBottomLeft = radius, CornerRadiusBottomRight = radius,
			CornerDetail = 10, AntiAliasing = true, ShadowColor = new Color(150 / 255f, 105 / 255f, 60 / 255f, 0.4f), ShadowSize = 3,
		};
		rb.SetBorderWidthAll(2);
		rim.AddThemeStyleboxOverride("panel", rb);
		holder.AddChild(rim);

		// What sits on it: the world's disc, a featured star, the "New" ribbon, its state.
		var disc = UiKit.Picture($"disc_{w.felt}", big ? 52 : 40);
		disc.Position = big ? new Vector2(10, 10) : new Vector2(7, 7);
		var dIcon = Look.Icon(w.icon, big ? 26 : 20, "#ffffff", 2.2f);
		dIcon.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		disc.AddChild(dIcon);
		disc.TooltipText = Look.Chip(card.World);
		holder.AddChild(disc);
		if (card.Featured)
		{
			var star = BoardList.Star(big ? 48 : 38);
			star.SetAnchorsPreset(Control.LayoutPreset.TopRight);
			(star.OffsetLeft, star.OffsetRight, star.OffsetTop, star.OffsetBottom) = big ? (-57, -9, 8, 56) : (-44, -6, 5, 43);
			star.TooltipText = Words.T("hub.featured");
			holder.AddChild(star);
		}
		if (!big && Telemetry.Now - card.PublishedAt < NewForMs)
		{
			var ribbon = Look.Tag(Words.T("hub.new"), "butter", 13, 30);
			ribbon.SetAnchorsPreset(Control.LayoutPreset.BottomLeft);
			ribbon.GrowVertical = Control.GrowDirection.Begin;
			(ribbon.OffsetLeft, ribbon.OffsetBottom) = (7, -7);
			ribbon.RotationDegrees = -4;
			holder.AddChild(ribbon);
		}
		if (card.Status is "hidden" or "removed")
		{
			var st = Look.Tag(card.Status == "hidden" ? Words.T("hub.hidden") : Words.T("hub.takenDown"), "stone", 13, 30);
			st.SetAnchorsPreset(Control.LayoutPreset.BottomRight);
			st.GrowHorizontal = Control.GrowDirection.Begin;
			st.GrowVertical = Control.GrowDirection.Begin;
			(st.OffsetRight, st.OffsetBottom) = (-7, -7);
			holder.AddChild(st);
		}
		return box;
	}

	static TextureRect Fill(Texture2D t, float alpha = 1)
	{
		var r = new TextureRect { Texture = t, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = Control.MouseFilterEnum.Ignore, Modulate = new Color(1, 1, 1, alpha) };
		r.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		return r;
	}

	static async void Load(TextureRect into, string? thumb)
	{
		if (thumb == null) return;
		var tex = await Thumbs.Get(thumb);
		if (tex == null || !GodotObject.IsInstanceValid(into)) return;
		into.Texture = tex;
		if (Settings.Current.Access.ReduceMotion || !into.IsInsideTree()) into.Modulate = Colors.White;
		else into.CreateTween().TweenProperty(into, "modulate:a", 1f, 0.35f);
	}
}

/** The felt's dashed seam, just inside a picture's edge. */
public partial class FeltSeam : Control
{
	public override void _Draw() => Patch.DrawSeam(this, new Rect2(Vector2.Zero, Size).Grow(-7), 10, new Color(1, 0.98f, 0.92f, 0.6f), 2);
}
