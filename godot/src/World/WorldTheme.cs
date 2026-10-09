using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/** A sky's three tones: zenith, middle and horizon. */
public sealed record SkyTone(string Zen, string Mid, string Hor);

/** What stands where a level's trees go. */
public enum TreeKind { Oak, Crystal, Ruin, Mushroom, Palm }

/**
 * A world's look (apps/game/src/v2/world/theme.ts): its palette, sky and light, which props stand
 * for its trees and what floats in its air. The palette goes into global shader uniforms, so
 * changing a world never recompiles a shader.
 */
public sealed record WorldTheme
{
	public required string Id { get; init; }
	/** Default time of day (0 dusk … 1 noon), unless the level sets one. */
	public required float Tod { get; init; }
	public required SkyTone Dusk { get; init; }
	public required SkyTone Day { get; init; }
	public required string Below { get; init; }
	public required string HemiSky { get; init; }
	public required string HemiGround { get; init; }
	public required float HemiK { get; init; }
	public required string SunColor { get; init; }
	public required float SunK { get; init; }
	/** Night worlds get stars and a moon, and are lit by the moon from `MoonEl` up. */
	public bool Night { get; init; }
	public float MoonEl { get; init; } = 0.8f;
	/** The world's own bloom: a share of the strength, and the threshold. */
	public float BloomK { get; init; } = 1;
	public float BloomThreshold { get; init; } = 0.85f;
	/** The living felt's glow (vglow), soft glow (vsoft), and the older parts' painted caps (a share). */
	public float KitGlow { get; init; } = 2.4f;
	public float KitSoft { get; init; } = 0.5f;
	public float KitCaps { get; init; } = 1;
	/** How far the kits' felt goes toward a moonlit lilac-grey (0 … 1). */
	public float Moonlit { get; init; }
	/** How many trees stand full height; the rest grow to `Understory` of theirs (0: all full). */
	public int Heroes { get; init; }
	public float Understory { get; init; } = 1;
	public required TreeKind Trees { get; init; }
	/** Multiplied into the rock kit, and the mushroom clusters' glow. */
	public string RockTint { get; init; } = "#ffffff";
	public float MushroomGlow { get; init; }
	public bool Butterflies { get; init; }
	/** Swifts circling high over the island (open-sky day worlds). */
	public int Swifts { get; init; }
	/** Fireflies: how many, and how bright; the motes' colour. */
	public required (int count, float bright) Fireflies { get; init; }
	public required Vector3 Motes { get; init; }
	public required float Haze { get; init; }
	/** Grass tips glowing on their own (0 … 1), and how thick the grass grows (× the setting). */
	public float GrassGlow { get; init; }
	public float GrassK { get; init; } = 1;
	public float StoneMoss { get; init; } = 0.85f;
	public float PathDirt { get; init; }
	public float CliffStone { get; init; }
	public float FlowerK { get; init; } = 1;
	public float FlowerSize { get; init; } = 1;
	/** Petal colours instead of the flower kit's own, by material name. */
	public IReadOnlyDictionary<string, string> FlowerTint { get; init; } = new Dictionary<string, string>();
	public required IReadOnlyDictionary<string, string> Colors { get; init; }

	/** Under an open sky the air goes to dusk with the light (not in a cave or at night). */
	public bool OpenSky => !Night && Id != "crystal";

	/** The Meadow at golden hour: warm olive-to-spring grass, honey soil, mauve-grey stone. */
	public static readonly WorldTheme Meadow = new()
	{
		Id = "meadow", Tod = 0.42f,
		Dusk = new("#2a2070", "#b05ab0", "#ff8a6a"), Day = new("#b09ae0", "#ffbc96", "#ffe2b0"), Below = "#e0b4b4",
		HemiSky = "#ffe2c4", HemiGround = "#6e4a8a", HemiK = 0.9f, SunColor = "#ffb870", SunK = 1.2f,
		Trees = TreeKind.Oak, Butterflies = true, Swifts = 3, Fireflies = (80, 1), Motes = new(1, 0.9f, 0.7f), Haze = 0.8f,
		StoneMoss = 0.85f, PathDirt = 1, CliffStone = 1, FlowerK = 2.2f, FlowerSize = 1.7f,
		FlowerTint = new Dictionary<string, string> { ["bell_blue"] = "#f08cb4" },
		Colors = Palette(
			"#6a9c34", "#a6bc48", "#3f6a26", "#7a5238", "#a07450", "#4f4a4c", "#7e746e", "#5c8636", "#9cb04c", "#d2ac78", "#e8cc9a",
			"#1f4218", "#2c5a20", "#6aa83a", "#b4c850", "#e4cc70", "#ffb45a", "#2a7898", "#7ad8d0", "#ffc4a0", "#fff0d8", "#c49ab8", "#f8caa4"),
	};

	/** The Crystal Caverns: a violet grotto, teal moss that glows a little, gems everywhere. */
	public static readonly WorldTheme Crystal = new()
	{
		Id = "crystal", Tod = 0.16f,
		Dusk = new("#141a4a", "#4a3a8e", "#c77aa8"), Day = new("#3a2a9a", "#a060e0", "#ff90c0"), Below = "#b08ae8",
		HemiSky = "#b4b4ff", HemiGround = "#24205a", HemiK = 0.8f, SunColor = "#e0c8ff", SunK = 0.7f,
		Trees = TreeKind.Crystal, RockTint = "#6f6fa8", MushroomGlow = 2.2f, Fireflies = (140, 2), Motes = new(0.55f, 0.95f, 1), Haze = 0.55f,
		GrassGlow = 0.38f, GrassK = 0.35f, StoneMoss = 0.45f,
		Colors = Palette(
			"#2f6f78", "#4aa3a0", "#1f4a58", "#3b3050", "#524468", "#3d3f6e", "#5a5c8e", "#2f7f7a", "#40e0d0", "#6d6190", "#8a7fb0",
			"#0f2e3a", "#173f4a", "#2f8f8a", "#6fd0c0", "#c08ae8", "#60f0ff", "#1b3f6e", "#40e8e0", "#ffa0a8", "#ffe2c8", "#9a78e0", "#3a2c7e"),
	};

	/** The Cloud Sea Ruins: bright afternoon, pale marble, blossom and spring grass. */
	public static readonly WorldTheme Cloud = new()
	{
		Id = "cloud", Tod = 0.62f,
		Dusk = new("#3458c0", "#e8a0bc", "#ffcfa8"), Day = new("#4668f0", "#b49af6", "#ffd4ac"), Below = "#c0a0f4",
		HemiSky = "#fff2e0", HemiGround = "#8a98d0", HemiK = 0.7f, SunColor = "#ffe8c8", SunK = 1.1f,
		Trees = TreeKind.Ruin, RockTint = "#f4ecdc", Butterflies = true, Swifts = 3, Fireflies = (30, 0.5f), Motes = new(1, 0.85f, 0.9f), Haze = 0.2f,
		GrassK = 0.85f, StoneMoss = 0.35f,
		Colors = Palette(
			"#7ac048", "#b0dc6a", "#5f8f45", "#a88a62", "#c4a97c", "#c9bda6", "#e6dcc8", "#8fb05a", "#b9d07a", "#e6d6b3", "#f5ead0",
			"#2f5a2a", "#3f6a32", "#86b858", "#c8dc88", "#f2d98a", "#fff0c8", "#4f9fd8", "#9fe0f0", "#ffcfe4", "#ffe0c4", "#9a80ee", "#d6b6ea"),
	};

	/** The Mushroom Forest: a cosy moonlit night, moss under a high silver moon, lanterns for light. */
	public static readonly WorldTheme Mushroom = new()
	{
		Id = "mushroom", Tod = 0.04f,
		Dusk = new("#161c5a", "#36378c", "#8a6cbc"), Day = new("#1c2468", "#4a3f98", "#a07ac4"), Below = "#232a66",
		HemiSky = "#b4b0f4", HemiGround = "#4c4280", HemiK = 2.8f, SunColor = "#d6d2ff", SunK = 4.6f, Night = true, MoonEl = 0.85f,
		BloomK = 0.85f, BloomThreshold = 1.0f, KitGlow = 1.2f, KitSoft = 0.18f, KitCaps = 0.3f, Moonlit = 0.4f, Heroes = 2, Understory = 0.68f,
		Trees = TreeKind.Mushroom, RockTint = "#7a80b4", MushroomGlow = 0.9f, Fireflies = (70, 1.1f), Motes = new(0.7f, 0.75f, 0.95f), Haze = 0.55f,
		GrassGlow = 0.04f, GrassK = 0.6f, StoneMoss = 0.7f, PathDirt = 0.85f, CliffStone = 0.5f,
		Colors = Palette(
			"#265840", "#367050", "#1e4636", "#3e3458", "#54487a", "#4a4c7e", "#6a6a9c", "#2f6e4c", "#4a9066", "#ac98bc", "#c8b6d2",
			"#123224", "#1a422c", "#2e7650", "#509a6c", "#b4a0e0", "#8ce8c8", "#24357e", "#4a9ae0", "#5c54b0", "#8c80d8", "#241e62", "#40388e"),
	};

	/** Coral Cove: sunset lagoon islands, honey sand, coral-rose rock, turquoise water. */
	public static readonly WorldTheme Cove = new()
	{
		Id = "cove", Tod = 0.3f,
		Dusk = new("#3c3496", "#e46a9c", "#ffb47a"), Day = new("#6a7ae6", "#ff9cb4", "#ffd9a6"), Below = "#f2a6b6",
		HemiSky = "#ffe2cc", HemiGround = "#5868a8", HemiK = 0.95f, SunColor = "#ffb27a", SunK = 1.25f,
		Trees = TreeKind.Palm, RockTint = "#f2c0a8", Fireflies = (45, 0.9f), Motes = new(1, 0.86f, 0.72f), Haze = 0.6f,
		GrassK = 0.035f, StoneMoss = 0.35f, PathDirt = 0.75f, CliffStone = 0.7f, FlowerK = 0.15f, FlowerSize = 1.3f,
		FlowerTint = new Dictionary<string, string> { ["bell_blue"] = "#ff7e9a", ["petal_white"] = "#fff2e2" },
		Colors = Palette(
			"#f8dca4", "#fff0cc", "#f0c88e", "#c4825a", "#dea474", "#a85e58", "#d48a74", "#5f9e48", "#9cc65c", "#f2dcaa", "#fbecc8",
			"#3f6a2a", "#557c30", "#8cbc52", "#cfd47a", "#ead27e", "#ffb45a", "#1596b4", "#6aeedd", "#ffb49c", "#fff0dc", "#c88cc6", "#ffc4ae"),
	};

	/** The world on show (the shell sets it). */
	public static WorldTheme Current { get; set; } = Meadow;

	/** A level's world by its name (the Meadow for anything unknown). */
	public static WorldTheme Of(string? id) => id switch
	{
		"crystal" => Crystal,
		"cloud" => Cloud,
		"mushroom" => Mushroom,
		"cove" => Cove,
		_ => Meadow,
	};

	/** The palette's colours, in theme.ts's order. */
	static Dictionary<string, string> Palette(params string[] c) => new()
	{
		["grass_a"] = c[0], ["grass_b"] = c[1], ["grass_c"] = c[2], ["soil_a"] = c[3], ["soil_b"] = c[4], ["stone_a"] = c[5], ["stone_b"] = c[6],
		["moss_a"] = c[7], ["moss_b"] = c[8], ["sand_a"] = c[9], ["sand_b"] = c[10],
		["blade_root_a"] = c[11], ["blade_root_b"] = c[12], ["blade_tip_a"] = c[13], ["blade_tip_b"] = c[14], ["blade_dry"] = c[15], ["blade_glow"] = c[16],
		["water_deep"] = c[17], ["water_shallow"] = c[18], ["cloud_lit"] = c[19], ["cloud_bright"] = c[20], ["cloud_shade"] = c[21], ["fog"] = c[22],
	};

	/** A hex colour as the shaders want it: linear. */
	public static Color Lin(string hex) => new Color(hex).SrgbToLinear();

	static readonly StringName GrassGlowName = "grass_glow", StoneMossName = "stone_moss", PathDirtName = "path_dirt", CliffStoneName = "cliff_stone";
	static readonly StringName GlowLevel = "glow_level", SoftLevel = "soft_level", MoonlitName = "moonlit";

	/** Push the palette, the terrain's and the kits' look into the global shader uniforms. */
	public void Apply()
	{
		Current = this;
		foreach (var (k, v) in Colors)
		{
			var c = Lin(v);
			RenderingServer.GlobalShaderParameterSet(k, new Vector3(c.R, c.G, c.B));
		}
		RenderingServer.GlobalShaderParameterSet(GrassGlowName, GrassGlow);
		RenderingServer.GlobalShaderParameterSet(StoneMossName, StoneMoss);
		RenderingServer.GlobalShaderParameterSet(PathDirtName, PathDirt);
		RenderingServer.GlobalShaderParameterSet(CliffStoneName, CliffStone);
		RenderingServer.GlobalShaderParameterSet(GlowLevel, KitGlow);
		RenderingServer.GlobalShaderParameterSet(SoftLevel, KitSoft);
		RenderingServer.GlobalShaderParameterSet(MoonlitName, Moonlit);
	}
}
