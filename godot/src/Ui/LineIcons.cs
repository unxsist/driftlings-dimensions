using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The UI's line icons (apps/game/src/v2/ui/kit.ts ICONS): stroked SVG paths on a 24 × 24 grid,
 * drawn into textures in any colour and size (cached).
 */
public static class LineIcons
{
	public static readonly Dictionary<string, string> Paths = new()
	{
		["pause"] = "<path d=\"M9 6.5v11M15 6.5v11\"/>",
		["play"] = "<path d=\"M8 5.5l11 6.5-11 6.5z\"/>",
		["ff"] = "<path d=\"M3.5 6.5l7.5 5.5-7.5 5.5zM12 6.5l7.5 5.5L12 17.5z\"/>",
		["nuke"] = "<circle cx=\"12\" cy=\"14\" r=\"6\"/><path d=\"M12 8V4\"/><path d=\"M9 14h6M12 11v6\"/>",
		["restart"] = "<path d=\"M6 12a6 6 0 1 0 2-4.5\"/><path d=\"M5 4v4h4\"/>",
		["rewind"] = "<path d=\"M12 7l-6 5 6 5z\"/><path d=\"M19 7l-6 5 6 5z\"/>",
		["gear"] = "<circle cx=\"12\" cy=\"12\" r=\"3.2\"/><path d=\"M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8\"/>",
		["map"] = "<path d=\"M3 6.5l6-2.5 6 2.5 6-2.5v13l-6 2.5-6-2.5-6 2.5z\"/><path d=\"M9 4v13M15 6.5v13\"/>",
		["home"] = "<path d=\"M4 11.5L12 4.5l8 7\"/><path d=\"M6.5 10v9.5h11V10\"/><path d=\"M10.5 19.5v-5h3v5\"/>",
		["sound"] = "<path d=\"M4 10h4l5-4v12l-5-4H4z\"/><path d=\"M16 9c1.5 1.5 1.5 4.5 0 6\"/>",
		["mute"] = "<path d=\"M4 10h4l5-4v12l-5-4H4z\"/><path d=\"M16.5 9.5l5 5M21.5 9.5l-5 5\"/>",
		["minus"] = "<path d=\"M6 12h12\"/>",
		["plus"] = "<path d=\"M6 12h12M12 6v12\"/>",
		["back"] = "<path d=\"M10 6l-6 6 6 6\"/><path d=\"M4 12h16\"/>",
		["check"] = "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>",
		["leaf"] = "<path d=\"M5 19c0-8 5-13 14-14-1 9-6 14-14 14z\"/><path d=\"M5 19l8-8\"/>",
		["star"] = "<path d=\"M12 3.5l2.6 5.5 6 .8-4.4 4.1 1.1 6-5.3-2.9-5.3 2.9 1.1-6-4.4-4.1 6-.8z\"/>",
		["book"] = "<path d=\"M4 5.5c3-1.3 5.5-1.3 8 .5 2.5-1.8 5-1.8 8-.5v13c-3-1.3-5.5-1.3-8 .5-2.5-1.8-5-1.8-8-.5z\"/><path d=\"M12 6v13\"/>",
		["planet"] = "<circle cx=\"12\" cy=\"12\" r=\"5.5\"/><path d=\"M3 15c3 2.5 15-1.5 18-6.5-1.2-1.5-3.5-1.2-5-.5\"/>",
		["driftling"] = "<circle cx=\"12\" cy=\"11\" r=\"6\"/><circle cx=\"10\" cy=\"11\" r=\"0.8\" fill=\"currentColor\"/><circle cx=\"14\" cy=\"11\" r=\"0.8\" fill=\"currentColor\"/><path d=\"M9 4l1.5 2.5M12 3.5v3M15 4l-1.5 2.5\"/>",
		["spark"] = "<path d=\"M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6\"/>",
		["eye"] = "<path d=\"M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z\"/><circle cx=\"12\" cy=\"12\" r=\"2.8\"/>",
		["keys"] = "<rect x=\"3\" y=\"7\" width=\"18\" height=\"11\" rx=\"2\"/><path d=\"M7 11h.01M11 11h.01M15 11h.01M8 14.5h8\"/>",
		["controller"] = "<path d=\"M6 9h12a3 3 0 0 1 3 3l-1 4a2.5 2.5 0 0 1-4.3 1L14 15h-4l-1.7 2a2.5 2.5 0 0 1-4.3-1l-1-4a3 3 0 0 1 3-3z\"/><path d=\"M8 11v3M6.5 12.5h3\"/>",
		["person"] = "<circle cx=\"12\" cy=\"6.5\" r=\"2.5\"/><path d=\"M5 10.5h14M12 10.5v4l-3.5 6M12 14.5l3.5 6\"/>",
		["music"] = "<path d=\"M9 17V5l10-2v12\"/><circle cx=\"6.5\" cy=\"17\" r=\"2.5\"/><circle cx=\"16.5\" cy=\"15\" r=\"2.5\"/>",
		["wind"] = "<path d=\"M3 9h11a3 3 0 1 0-3-3\"/><path d=\"M3 14h15a3 3 0 1 1-3 3\"/>",
		["headphones"] = "<path d=\"M4 15v-3a8 8 0 0 1 16 0v3\"/><rect x=\"3\" y=\"14\" width=\"4.5\" height=\"6.5\" rx=\"1.8\"/><rect x=\"16.5\" y=\"14\" width=\"4.5\" height=\"6.5\" rx=\"1.8\"/>",
		["bell"] = "<path d=\"M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z\"/><path d=\"M10 20.5a2 2 0 0 0 4 0\"/>",
		["voice"] = "<path d=\"M5 17l-1.5 3.5 4-1.5c1.3.6 2.8 1 4.5 1 5 0 9-3.4 9-7.5S17 5 12 5 3 8.4 3 12.5c0 1.7.7 3.2 2 4.5z\"/>",
		["lock"] = "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9.5\" rx=\"2\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>",
		["sun"] = "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4\"/>",
	};

	static readonly Dictionary<string, Texture2D> Made = [];

	/** An icon as a texture: `size` pixels square, stroked in `colour` (`width` on the 24 grid). */
	public static Texture2D Get(string name, int size, string colour = "#4a3526", float width = 2.2f)
	{
		var key = $"{name}@{size}{colour}{width}";
		if (Made.TryGetValue(key, out var t)) return t;
		var paths = Paths.GetValueOrDefault(name, "").Replace("currentColor", colour);
		var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"24\" height=\"24\" fill=\"none\" stroke=\"{colour}\" stroke-width=\"{width.ToString(System.Globalization.CultureInfo.InvariantCulture)}\" stroke-linecap=\"round\" stroke-linejoin=\"round\">{paths}</svg>";
		var img = new Image();
		img.LoadSvgFromString(svg, size / 24f);
		return Made[key] = ImageTexture.CreateFromImage(img);
	}

	public static void Release() => Made.Clear();
}
