using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Godot;

namespace Driftlings.Create;

/**
 * The editor's pictures (create/icons.ts, create/kinds.ts): the tools sewn like the game's skill
 * badges (little felt pieces with a dark outline and a running stitch) and the line pictures of
 * the kinds of link, drawn from their SVG into textures once (cached by size).
 */
public static class Art
{
	const string Ink = "#4a2818";

	static string St(string d, string col = "rgba(255,248,230,0.9)", float w = 1.2f) =>
		$"<path d=\"{d}\" fill=\"none\" stroke=\"{col}\" stroke-width=\"{F(w)}\" stroke-dasharray=\"2.4 1.8\" stroke-linecap=\"round\"/>";

	static string Piece(string d, string fill, string extra = "") =>
		$"<path d=\"{d}\" fill=\"{fill}\" stroke=\"{Ink}\" stroke-width=\"1.8\" stroke-linejoin=\"round\" stroke-linecap=\"round\" {extra}/>";

	static string F(float v) => v.ToString(CultureInfo.InvariantCulture);

	static string Links()
	{
		var sb = new StringBuilder(Piece("M6 40c8-11 44-11 52 0l-3 4c-9-8-37-8-46 0z", "#d49a5c"));
		int[] xs = [11, 19, 27, 35, 43, 51];
		for (var i = 0; i < xs.Length; i++)
		{
			var y = 33 - Math.Sin((i + 0.5) / 6 * Math.PI) * 5;
			sb.Append(Piece($"M{xs[i] - 3} {y.ToString(CultureInfo.InvariantCulture)}h6v7h-6z", i % 2 == 1 ? "#e8c48a" : "#cf9f63"));
		}
		sb.Append(Piece("M8 44h5v12H8zM51 44h5v12h-5z", "#8a5a33"));
		return sb.ToString();
	}

	/** The tools' (and the big buttons') pictures, on a 64 × 64 grid. */
	static readonly Dictionary<string, string> Tools = new()
	{
		["paths"] = Piece("M10 52c6-14 18-6 22-16s12-14 22-22l4 5c-8 7-12 10-16 20s-18 6-26 17z", "#e8c48a") + St("M14 50c7-11 17-5 21-14s11-13 20-20")
			+ $"<circle cx=\"12\" cy=\"52\" r=\"5.5\" fill=\"#a57cf2\" stroke=\"{Ink}\" stroke-width=\"1.8\"/><circle cx=\"54\" cy=\"15\" r=\"5.5\" fill=\"#ffbf2a\" stroke=\"{Ink}\" stroke-width=\"1.8\"/>",
		["shape"] = Piece("M6 54h52v-8H44V34H28v-10H14v30z", "#8cc860") + Piece("M6 54h52v4H6z", "#a86e44") + St("M10 50h44M17 28h8M31 38h10") + Piece("M47 26V10M41 16l6-7 6 7", "none", "stroke-width=\"3.2\""),
		["links"] = Links(),
		["ways"] = Piece("M29 12h6v44h-6z", "#9c6b3f") + Piece("M12 16h28l7 6-7 6H12z", "#e8c48a") + St("M15 19h24l4 3-4 3H15")
			+ Piece("M52 32H24l-7 6 7 6h28z", "#d49a5c") + St("M49 35H25l-4 3 4 3h24") + Piece("M23 56h18l-2 3H25z", "#6e8a40"),
		["land"] = Piece("M4 42c6-14 20-20 30-16s22 2 26 14v6H4z", "#8cc860") + St("M9 41c7-10 18-14 26-11s17 3 21 11") + Piece("M4 48c6-4 12-4 18 0s12 4 18 0 12-4 20 0v8H4z", "#58b2f2")
			+ "<path d=\"M10 52c4-2 8-2 12 0M34 52c4-2 8-2 12 0\" stroke=\"#d8f0ff\" stroke-width=\"1.6\" fill=\"none\" stroke-linecap=\"round\"/>"
			+ $"<circle cx=\"20\" cy=\"30\" r=\"2.4\" fill=\"#ff8cc0\" stroke=\"{Ink}\" stroke-width=\"1\"/><circle cx=\"44\" cy=\"30\" r=\"2.4\" fill=\"#ffc93c\" stroke=\"{Ink}\" stroke-width=\"1\"/>",
		["light"] = "<path d=\"M34 28L58 12M34 28l24 8\" stroke=\"#ffd27a\" stroke-width=\"4\" stroke-linecap=\"round\" opacity=\"0.95\"/>" + Piece("M20 8l10 14-10 34-10-34z", "#c9b6ff") + Piece("M20 8l4 14-4 34z", "#efe6ff")
			+ "<path d=\"M4 28h8\" stroke=\"#ffd27a\" stroke-width=\"4\" stroke-linecap=\"round\"/>",
		["dress"] = Piece("M26 56V40", "none", "stroke-width=\"5\"") + Piece("M26 42c-13 0-17-12-9-19-2-10 10-15 15-9 8-5 18 3 13 11 8 6 2 17-8 17z", "#6fb84a") + St("M20 34c2-6 8-9 14-7")
			+ Piece("M42 56c0-8 3-11 8-11s8 3 8 11z", "#ff8cc0") + Piece("M47 45h6v-4c0-2-6-2-6 0z", "#f9e6c8") + "<circle cx=\"48\" cy=\"50\" r=\"1.6\" fill=\"#fff\"/><circle cx=\"54\" cy=\"52\" r=\"1.3\" fill=\"#fff\"/>",
		["sky"] = $"<circle cx=\"24\" cy=\"24\" r=\"12\" fill=\"#ffc93c\" stroke=\"{Ink}\" stroke-width=\"1.8\"/>" + St("M17 24a7 7 0 0 1 7-7")
			+ "<path d=\"M24 4v5M24 39v5M4 24h5M8 10l4 4M40 10l-4 4\" stroke=\"#e8902a\" stroke-width=\"2.4\" stroke-linecap=\"round\"/>"
			+ Piece("M22 50c-6 0-8-8-2-10 0-7 9-9 13-4 4-5 13-3 13 4 7 0 9 10 1 10z", "#fff6e6") + St("M25 47c-3-1-3-5 1-5"),
		["rules"] = Piece("M14 8h30l8 8v40H14z", "#f9e6c8") + Piece("M44 8v8h8", "#e8d2a8")
			+ "<path d=\"M20 22h20M20 30h24M20 38h18M20 46h12\" stroke=\"#a86e44\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-dasharray=\"3 2\"/>"
			+ Piece("M40 44l4 4 8-10", "none", "stroke=\"#4e9a2c\" stroke-width=\"3.4\""),
		["checklist"] = Piece("M14 10h36v46H14z", "#d49a5c") + Piece("M18 14h28v38H18z", "#fff6e6") + Piece("M24 6h16v8H24z", "#8a5a33")
			+ Piece("M22 24l3 3 5-6", "none", "stroke=\"#4e9a2c\" stroke-width=\"2.6\"") + Piece("M22 34l3 3 5-6", "none", "stroke=\"#4e9a2c\" stroke-width=\"2.6\"")
			+ $"<circle cx=\"25\" cy=\"45\" r=\"3\" fill=\"#f27c8c\" stroke=\"{Ink}\" stroke-width=\"1.2\"/>"
			+ "<path d=\"M34 25h8M34 35h8M34 45h8\" stroke=\"#a86e44\" stroke-width=\"2\" stroke-linecap=\"round\"/>",
		["publish"] = Piece("M6 30L56 8 44 54 32 40 22 50l2-14z", "#f9e6c8") + Piece("M24 36L56 8 32 40", "#e8d2a8") + St("M12 30l38-18"),
		["islands"] = Piece("M8 30c4-10 44-10 48 0-4 6-12 6-14 14-4 10-16 10-20 0-2-8-10-8-14-14z", "#a86e44") + Piece("M8 30c4-10 44-10 48 0-10 6-38 6-48 0z", "#8cc860")
			+ St("M14 29c8-5 28-5 36 0") + Piece("M30 26V12", "none", "stroke-width=\"3\"") + Piece("M30 12c6 0 10 3 10 7H30z", "#ff8cc0"),
		["undo"] = Piece("M26 12L10 26l16 14v-9c12 0 20 3 26 13 0-16-10-24-26-24z", "#f9e6c8"),
		["redo"] = Piece("M38 12l16 14-16 14v-9c-12 0-20 3-26 13 0-16 10-24 26-24z", "#f9e6c8"),
		["frame"] = Piece("M10 22V10h12M42 10h12v12M54 42v12H42M22 54H10V42", "none", "stroke-width=\"4\"") + Piece("M16 38c3-8 29-8 32 0-6 4-26 4-32 0z", "#8cc860")
			+ Piece("M20 40c2 6 6 9 12 9s10-3 12-9", "#a86e44"),
		["treasure"] = Piece("M32 24c11 0 16 8 16 16 0 9-7 16-16 16s-16-7-16-16c0-8 5-16 16-16z", "#e0a040") + Piece("M16 30c2-9 30-9 32 0-6 3-26 3-32 0z", "#8a5a33")
			+ Piece("M32 22v-8", "none", "stroke-width=\"3\"") + St("M22 42c2 5 6 7 10 7"),
		["lantern"] = $"<path d=\"M24 8c0-4 16-4 16 0\" stroke=\"{Ink}\" stroke-width=\"2\" fill=\"none\"/>" + Piece("M25 11h14v4H25z", "#6b4b2e")
			+ $"<ellipse cx=\"32\" cy=\"32\" rx=\"13\" ry=\"16\" fill=\"#ffd27a\" stroke=\"{Ink}\" stroke-width=\"1.8\"/><ellipse cx=\"32\" cy=\"32\" rx=\"7\" ry=\"11\" fill=\"#fff4cf\"/>"
			+ Piece("M26 47h12v4H26z", "#6b4b2e"),
	};

	/** A kind of link: its colour on the map, its little picture (24 × 24 lines) and whether it starts closed (drawn dashed). */
	public sealed record KindInfo(string Id, string Color, string Icon, bool Closed = false);

	public static readonly KindInfo[] Kinds =
	[
		new("walk", "#8cc860", "<path d=\"M4 19c4-8 8 2 16-12\"/>"),
		new("bridge", "#ffa56c", "<path d=\"M3 15c4-4 14-4 18 0\"/><path d=\"M6 12.5v5M10 11v7M14 11v7M18 12.5v5\"/>", true),
		new("tunnel", "#a57cf2", "<path d=\"M3 19c2-9 5-13 9-13s7 4 9 13\"/><path d=\"M9 19v-4a3 3 0 0 1 6 0v4\"/>", true),
		new("dig", "#58b2f2", "<path d=\"M4 8h16\"/><path d=\"M12 8v10M8.5 14.5 12 18l3.5-3.5\"/>", true),
		new("blast", "#ff6e58", "<path d=\"M8 4v16M16 4v16\"/><path d=\"M8 9l3 2-3 3M16 8l-3 3 3 2\"/>", true),
		new("drop", "#ff8cc0", "<path d=\"M4 6h8v14\"/><path d=\"M16 9v9M13 15l3 3 3-3\"/>"),
		new("climb", "#4e9a2c", "<path d=\"M7 21V3M17 21V3\"/><path d=\"M7 7h10M7 12h10M7 17h10\"/>"),
		new("lift", "#3ecfc6", "<path d=\"M12 20V5M8 9l4-4 4 4\"/><circle cx=\"12\" cy=\"20\" r=\"1.6\"/>"),
		new("spirit", "#8c9ed8", "<path d=\"M3 15c4-4 14-4 18 0\"/><path d=\"M12 5v3M8 6l1 2M16 6l-1 2\"/>", true),
		new("bounce", "#3ecfc6", "<path d=\"M4 13c0-5 16-5 16 0z\"/><path d=\"M12 13v6M9 4l3-2 3 2\"/>"),
		new("cart", "#dcc8b0", "<rect x=\"5\" y=\"9\" width=\"14\" height=\"7\" rx=\"1.5\"/><circle cx=\"8.5\" cy=\"18\" r=\"1.6\"/><circle cx=\"15.5\" cy=\"18\" r=\"1.6\"/>"),
		new("gust", "#c9d9ec", "<path d=\"M3 9h11a3 3 0 1 0-3-3\"/><path d=\"M3 14h15a3 3 0 1 1-3 3\"/>"),
		new("crumble", "#d08a5e", "<path d=\"M3 13h18\"/><path d=\"M6 13l-1 4M11 13l1 5M16 13l-1 3\"/>"),
		new("gate", "#ffc93c", "<path d=\"M5 20V6M19 20V6M5 9h14M5 15h14M9 9v6M13 9v6\"/>"),
		new("door", "#b48cf2", "<path d=\"M7 21V8l5-5 5 5v13z\"/><path d=\"M12 9v6\"/>"),
		new("rune", "#8c7cf0", "<circle cx=\"6\" cy=\"16\" r=\"3\"/><circle cx=\"18\" cy=\"8\" r=\"3\"/><path d=\"M9 14.5l6-5\"/>"),
		new("updraft", "#a9d8f0", "<path d=\"M8 20V8M12 20V4M16 20V8\"/><path d=\"M6 10l2-2 2 2M10 6l2-2 2 2M14 10l2-2 2 2\"/>"),
		new("tide", "#5fd8cc", "<path d=\"M3 15c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M3 19c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M6 11c2-2 10-2 12 0\"/>"),
		new("lagoon", "#2aa8c8", "<path d=\"M3 13c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M3 18c3-2 6 2 9 0s6-2 9 0\"/><path d=\"M8 9h8l-1.5 2.5h-5z\"/>"),
	];

	static readonly Dictionary<string, KindInfo> ById = [];

	public static KindInfo Kind(string id)
	{
		if (ById.Count == 0) foreach (var k in Kinds) ById[k.Id] = k;
		return ById.TryGetValue(id, out var info) ? info : Kinds[0];
	}

	/** A kind's name ("Bridge gap") and what it does in play, in the player's language. */
	public static string KindName(string k) => Ui.Words.T($"kind.{k}.name");
	public static string KindWhat(string k) => Ui.Words.T($"kind.{k}.what");

	static readonly Dictionary<string, Texture2D> Made = [];

	/** A tool's (or big button's) sewn picture, `size` px square. */
	public static Texture2D Tool(string name, int size)
	{
		var key = $"tool:{name}@{size}";
		if (Made.TryGetValue(key, out var t)) return t;
		var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\" width=\"64\" height=\"64\">{Tools.GetValueOrDefault(name, "")}</svg>";
		return Made[key] = Svg(svg, size / 64f);
	}

	/** A kind's line picture, `size` px square, in a colour. */
	public static Texture2D KindIcon(string kind, int size, string colour = "#4a2818")
	{
		var key = $"kind:{kind}@{size}{colour}";
		if (Made.TryGetValue(key, out var t)) return t;
		var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"24\" height=\"24\" fill=\"none\" stroke=\"{colour}\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">{Kind(kind).Icon}</svg>";
		return Made[key] = Svg(svg, size / 24f);
	}

	static Texture2D Svg(string svg, float scale)
	{
		var img = new Image();
		img.LoadSvgFromString(svg, scale);
		return ImageTexture.CreateFromImage(img);
	}

	/** Drop the pictures (at exit). */
	public static void Release() => Made.Clear();
}
