using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The lantern-lit felt UI kit (apps/game/src/v2/ui/lantern.css, sprites.css): the colour tokens,
 * the fonts, and the rendered felt and wood sprites as 9-slices. CSS draws a sprite's slice at a
 * smaller size (border-image-width); Godot draws a slice at its pixel size, so each sprite is
 * scaled once to the size its slices are drawn at.
 */
public static class UiKit
{
	public static readonly Color Ink = new("#4a2818");
	public static readonly Color InkSoft = new("#7a5f48");
	public static readonly Color InkStrong = new("#52291a");
	public static readonly Color Ink2 = new("#8f5236");
	public static readonly Color Cream = new("#f9e6c8");
	public static readonly Color WoodHi = new("#f6dcb0");
	public static readonly Color Glow = new("#ffc04a");
	public static readonly Color Ok = new("#3f8a22");

	static readonly Dictionary<string, Texture2D> Textures = [];
	static readonly Dictionary<string, FontVariation> Fonts = [];

	/** Drop the cached sprites and fonts (at exit, so nothing outlives the engine). */
	public static void Release()
	{
		Textures.Clear();
		Fonts.Clear();
	}

	/** A sprite from ui/kit, scaled by `k` (1: as rendered). */
	public static Texture2D Sprite(string name, float k = 1)
	{
		var key = $"{name}@{k:0.###}";
		if (Textures.TryGetValue(key, out var t)) return t;
		var src = GD.Load<Texture2D>($"res://ui/kit/{name}.webp");
		if (Math.Abs(k - 1) < 1e-3) return Textures[key] = src;
		var img = src.GetImage();
		img.Resize(Math.Max(1, (int)MathF.Round(img.GetWidth() * k)), Math.Max(1, (int)MathF.Round(img.GetHeight() * k)), Image.Interpolation.Lanczos);
		return Textures[key] = ImageTexture.CreateFromImage(img);
	}

	/**
	 * A 9-slice of a sprite: `slice` its slices in the sprite's pixels (top/bottom, left/right),
	 * `draw` how big they're drawn (CSS border-image-width), `pad` the content's padding.
	 */
	public static StyleBoxTexture Nine(string name, Vector2 slice, Vector2 draw, Vector2 pad)
	{
		var k = draw.X / slice.X;
		var tex = Sprite(name, k);
		var sTB = MathF.Round(slice.X * k);
		var sLR = MathF.Round(slice.Y * k);
		return new StyleBoxTexture
		{
			Texture = tex,
			TextureMarginTop = sTB, TextureMarginBottom = sTB, TextureMarginLeft = sLR, TextureMarginRight = sLR,
			ContentMarginTop = pad.Y, ContentMarginBottom = pad.Y, ContentMarginLeft = pad.X, ContentMarginRight = pad.X,
			AxisStretchHorizontal = StyleBoxTexture.AxisStretchMode.Stretch,
			AxisStretchVertical = StyleBoxTexture.AxisStretchMode.Stretch,
		};
	}

	/** The wooden sign (sp-sign): slices 66/70, drawn 24/26. */
	public static StyleBoxTexture Sign(float padX = 18, float padY = 12) => Nine("sign", new(66, 70), new(24, 26), new(padX, padY));
	/** The shelf plank (sp-shelf): slices 70/80, drawn 26/30. */
	public static StyleBoxTexture Shelf(float padX = 22, float padY = 14) => Nine("shelf", new(70, 80), new(26, 30), new(padX, padY));
	/** A felt pill (sp-pill): slices 81/82, drawn half its height / 26. */
	public static StyleBoxTexture Pill(string colour, float height, float padX = 20, float padY = 10) => Nine($"pill_{colour}", new(81, 82), new(height / 2, height / 2 * 82 / 81), new(padX, padY));
	/** A small tag (sp-tag): slices 50/54, drawn 13/15. */
	public static StyleBoxTexture Tag() => Nine("tag", new(50, 54), new(13, 15), new(8, 3));

	/** A font: "title" (Fredoka), "body" (Nunito), at a weight (slanted for `italic`). */
	public static FontVariation Font(string family, int weight, bool italic = false)
	{
		var key = $"{family}{weight}{(italic ? "i" : "")}";
		if (Fonts.TryGetValue(key, out var f)) return f;
		var file = GD.Load<FontFile>(family == "title" ? "res://ui/fonts/Fredoka.ttf" : "res://ui/fonts/Nunito.ttf");
		var v = new FontVariation { BaseFont = file };
		if (italic) v.VariationTransform = new Transform2D(new Vector2(1, 0), new Vector2(0.2f, 1), Vector2.Zero);
		var axes = new Godot.Collections.Dictionary { [TextServerManager.GetPrimaryInterface().NameToTag("weight")] = weight };
		v.VariationOpentype = axes;
		return Fonts[key] = v;
	}

	public static Label Text(string text, int size, Color colour, string family = "title", int weight = 600)
	{
		var l = new Label { Text = text, MouseFilter = Control.MouseFilterEnum.Ignore };
		l.AddThemeFontOverride("font", Font(family, weight));
		l.AddThemeFontSizeOverride("font_size", size);
		l.AddThemeColorOverride("font_color", colour);
		return l;
	}

	/** A round felt button: a disc in a colour with an icon on it. */
	public static TextureButton Disc(string colour, string icon, float size)
	{
		var b = new TextureButton
		{
			TextureNormal = Sprite($"disc_{colour}", size / 256f),
			IgnoreTextureSize = true,
			StretchMode = TextureButton.StretchModeEnum.KeepAspectCentered,
			CustomMinimumSize = new Vector2(size, size),
			MouseDefaultCursorShape = Control.CursorShape.PointingHand,
			FocusMode = Control.FocusModeEnum.None,
		};
		var ic = new TextureRect
		{
			Texture = Sprite($"icon_{icon}", size * 0.62f / 256f),
			ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
			StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
			MouseFilter = Control.MouseFilterEnum.Ignore,
			Name = "Icon",
		};
		ic.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		ic.OffsetLeft = ic.OffsetTop = size * 0.19f;
		ic.OffsetRight = ic.OffsetBottom = -size * 0.19f;
		b.AddChild(ic);
		// A press sinks it a little (and clicks).
		b.ButtonDown += () => b.Scale = Vector2.One * 0.94f;
		b.Pressed += () => Audio.Sound.Me?.Sfx("uiClick");
		b.MouseEntered += () => Audio.Sound.Me?.Sfx("uiHover");
		b.ButtonUp += () => b.Scale = Vector2.One;
		b.Resized += () => b.PivotOffset = b.Size / 2;
		return b;
	}

	/** A disc's icon, at the size that disc draws it (built ahead, so a swap mid-play costs nothing). */
	public static Texture2D IconFor(TextureButton disc, string icon) => Sprite($"icon_{icon}", disc.CustomMinimumSize.X * 0.62f / 256f);

	/** Swap a disc's icon. */
	public static void SetIcon(TextureButton disc, Texture2D icon)
	{
		if (disc.GetNodeOrNull<TextureRect>("Icon") is { } ic) ic.Texture = icon;
	}

	public static TextureRect Picture(string sprite, float size)
	{
		return new TextureRect
		{
			Texture = Sprite(sprite, size / 256f),
			ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
			StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
			CustomMinimumSize = new Vector2(size, size),
			MouseFilter = Control.MouseFilterEnum.Ignore,
		};
	}

	/** Words with a little BBCode markup ([b] bold in Fredoka, [i] slanted), wrapping to their width. */
	public static RichTextLabel Rich(string bb, int size, Color colour, bool italic = false)
	{
		var r = new RichTextLabel
		{
			BbcodeEnabled = true,
			Text = bb,
			FitContent = true,
			ScrollActive = false,
			AutowrapMode = TextServer.AutowrapMode.WordSmart,
			SizeFlagsHorizontal = Control.SizeFlags.ExpandFill,
			MouseFilter = Control.MouseFilterEnum.Ignore,
		};
		r.AddThemeFontOverride("normal_font", Font("body", 700, italic));
		r.AddThemeFontOverride("bold_font", Font("title", 600, italic));
		r.AddThemeFontOverride("italics_font", Font("body", 700, true));
		foreach (var k in new[] { "normal_font_size", "bold_font_size", "italics_font_size" }) r.AddThemeFontSizeOverride(k, size);
		r.AddThemeColorOverride("default_color", colour);
		return r;
	}

	/** Felt colours whose words are dark ink (the rest take cream words with a dark edge). */
	static readonly HashSet<string> LightFelt = ["cream", "gold", "butter", "peach", "stone"];

	/**
	 * A felt pill button (sp-pill in a card's actions): words in Fredoka on the felt, an icon before
	 * them; it glows under the pointer and sinks when pressed. `glow`: it glows anyway
	 * (the card's main button).
	 */
	public static Button PillButton(string text, string colour, string? icon, float height = 54, bool glow = false, int fontSize = 19)
	{
		var b = new Button
		{
			Text = text,
			FocusMode = Control.FocusModeEnum.None,
			CustomMinimumSize = new Vector2(0, height),
			MouseDefaultCursorShape = Control.CursorShape.PointingHand,
			IconAlignment = HorizontalAlignment.Left,
		};
		var box = Pill(colour, height, 18, 6);
		foreach (var k in new[] { "normal", "hover", "pressed", "focus", "disabled" }) b.AddThemeStyleboxOverride(k, box);
		b.AddThemeFontOverride("font", Font("title", 600));
		b.AddThemeFontSizeOverride("font_size", fontSize);
		var light = LightFelt.Contains(colour);
		var ink = light ? InkStrong : new Color("#fffaf0");
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_hover_pressed_color" }) b.AddThemeColorOverride(k, ink);
		if (!light)
		{
			b.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.6f));
			b.AddThemeConstantOverride("outline_size", 4);
		}
		if (icon != null)
		{
			b.Icon = Sprite($"icon_{icon}", 30f / 256f);
			b.AddThemeConstantOverride("h_separation", 8);
		}
		var lit = new Color(1.12f, 1.08f, 1.0f);
		if (glow) b.SelfModulate = lit;
		b.MouseEntered += () =>
		{
			b.SelfModulate = lit;
			Audio.Sound.Me?.Sfx("uiHover");
		};
		b.Pressed += () => Audio.Sound.Me?.Sfx("uiClick");
		b.MouseExited += () => b.SelfModulate = glow ? lit : Colors.White;
		b.ButtonDown += () => b.Scale = Vector2.One * 0.96f;
		b.ButtonUp += () => b.Scale = Vector2.One;
		b.Resized += () => b.PivotOffset = b.Size / 2;
		return b;
	}

	/** Drop shadow under a sprite-drawn panel (CSS filter: drop-shadow), as a soft dark copy below. */
	public static PanelContainer Panel(StyleBox box)
	{
		var p = new PanelContainer { MouseFilter = Control.MouseFilterEnum.Stop };
		p.AddThemeStyleboxOverride("panel", box);
		return p;
	}
}
