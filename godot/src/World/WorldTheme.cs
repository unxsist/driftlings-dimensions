using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/** A sky's three tones: zenith, middle and horizon. */
public sealed record SkyTone(string Zen, string Mid, string Hor);

/**
 * A world's look (apps/game/src/v2/world/theme.ts): its palette, sky and light. The palette goes
 * into global shader uniforms, so changing a world never recompiles a shader.
 */
public sealed record WorldTheme(
	string Id,
	float Tod,
	SkyTone Dusk,
	SkyTone Day,
	string Below,
	string HemiSky,
	string HemiGround,
	float HemiK,
	string SunColor,
	float SunK,
	float Haze,
	float StoneMoss,
	float PathDirt,
	float CliffStone,
	float FlowerK,
	float FlowerSize,
	IReadOnlyDictionary<string, string> Colors)
{
	/** The Meadow at golden hour: warm olive-to-spring grass, honey soil, mauve-grey stone. */
	public static readonly WorldTheme Meadow = new(
		"meadow", 0.42f,
		new SkyTone("#2a2070", "#b05ab0", "#ff8a6a"),
		new SkyTone("#b09ae0", "#ffbc96", "#ffe2b0"),
		"#e0b4b4", "#ffe2c4", "#6e4a8a", 0.9f, "#ffb870", 1.2f, 0.8f, 0.85f, 1f, 1f, 2.2f, 1.7f,
		new Dictionary<string, string>
		{
			["grass_a"] = "#6a9c34", ["grass_b"] = "#a6bc48", ["grass_c"] = "#3f6a26", ["soil_a"] = "#7a5238", ["soil_b"] = "#a07450",
			["stone_a"] = "#4f4a4c", ["stone_b"] = "#7e746e", ["moss_a"] = "#5c8636", ["moss_b"] = "#9cb04c", ["sand_a"] = "#d2ac78", ["sand_b"] = "#e8cc9a",
			["blade_root_a"] = "#1f4218", ["blade_root_b"] = "#2c5a20", ["blade_tip_a"] = "#6aa83a", ["blade_tip_b"] = "#b4c850", ["blade_dry"] = "#e4cc70",
			["water_deep"] = "#2a7898", ["water_shallow"] = "#7ad8d0", ["cloud_lit"] = "#ffc4a0", ["cloud_bright"] = "#fff0d8", ["cloud_shade"] = "#c49ab8", ["fog"] = "#f8caa4",
		});

	/** A hex colour as the shaders want it: linear. */
	public static Color Lin(string hex) => new Color(hex).SrgbToLinear();

	/** Push the palette and the terrain's look into the global shader uniforms. */
	public void Apply()
	{
		foreach (var (k, v) in Colors)
		{
			var c = Lin(v);
			RenderingServer.GlobalShaderParameterSet(k, new Vector3(c.R, c.G, c.B));
		}
		RenderingServer.GlobalShaderParameterSet("stone_moss", StoneMoss);
		RenderingServer.GlobalShaderParameterSet("path_dirt", PathDirt);
		RenderingServer.GlobalShaderParameterSet("cliff_stone", CliffStone);
	}
}
