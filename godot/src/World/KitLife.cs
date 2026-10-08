using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using Godot;

namespace Driftlings.World;

/**
 * The kits' living materials (apps/game/src/v2/world/kitLife.ts, cavernGlow.ts, kits.ts):
 *  - `vfelt`, `vsoft`, `vglow`: felt in the vertex colour, felt that glows softly, glow; they sway
 *    and breathe (shaders/kit/life.gdshader);
 *  - `silk` (banners, flags) flutters, `fountain_water` pours and ripples;
 *  - the Crystal Caverns' kits: each material's colour moved into the vertex colours, and a handful
 *    of shared materials by kind (felt, gems, soft glows, beads, flames, lamps, the fall of light);
 *  - the older Mushroom parts' painted caps and gills, whose glow and colour a night world turns down.
 * Made once per kit material; a world's look is global uniforms and these materials' values only,
 * so nothing recompiles.
 */
public static partial class KitLife
{
	static readonly Dictionary<string, Material> Living = [];

	static ShaderMaterial Shaded(string shader) => new() { Shader = GD.Load<Shader>($"res://shaders/kit/{shader}.gdshader") };

	/** The living stand-in for a kit material, or null if it isn't one. */
	public static Material? Liven(StandardMaterial3D m)
	{
		var name = m.ResourceName;
		if (name is not ("vfelt" or "vsoft" or "vglow" or "silk" or "fountain_water")) return null;
		var key = $"{name}:{m.AlbedoColor.ToHtml()}:{m.Roughness}:{m.Metallic}";
		if (Living.TryGetValue(key, out var had)) return had;
		ShaderMaterial live;
		if (name == "fountain_water") live = Shaded("fountain_water");
		else
		{
			live = Shaded(name == "silk" ? "silk" : "life");
			live.SetShaderParameter("base_color", m.AlbedoColor);
			live.SetShaderParameter("roughness", m.Roughness);
			if (name != "silk")
			{
				live.SetShaderParameter("metallic", m.Metallic);
				live.SetShaderParameter("kind", name == "vfelt" ? 0 : name == "vsoft" ? 1 : 2);
			}
		}
		live.ResourceName = name;
		Living[key] = live;
		return live;
	}

	enum Kind { Felt, Gem, Soft, Bead, Fire, Lamp, Flow }

	/** The caverns kits' materials by kind (anything not listed keeps its own material). */
	static readonly Dictionary<string, Kind> Kinds = Table(
		(Kind.Felt, "rock slate wood wood_honey wood_dark bark rope ash felt_violet felt_gold felt_leaf felt_rose felt_sky felt_cream felt_shade stem_cream mushroom_stem geode_rim bat_felt iron copper brass gold_ore"),
		(Kind.Gem, "amethyst aquamarine rose_quartz citrine crystal_pink crystal_teal crystal_violet"),
		(Kind.Soft, "geode_aqua geode_violet geode_inner bulb_aqua bulb_rose gills_gold mushroom_gills mushroom_cap cap_magenta moss moss_pink moss_green glow_pink fern_green plant vein_glow pool_glow"),
		(Kind.Bead, "thread_glow thread_silk"),
		(Kind.Fire, "fire_glow ember"),
		(Kind.Flow, "light_flow"),
		(Kind.Lamp, "window_glow lantern_glow"));

	static Dictionary<string, Kind> Table(params (Kind k, string names)[] rows)
	{
		var d = new Dictionary<string, Kind>();
		foreach (var (k, names) in rows)
			foreach (var n in names.Split(' ')) d[n] = k;
		return d;
	}

	static readonly Dictionary<Kind, Material> Shared = [];

	static Material KindMaterial(Kind k)
	{
		if (Shared.TryGetValue(k, out var m)) return m;
		if (k == Kind.Felt)
		{
			var felt = Shaded("life");
			felt.SetShaderParameter("kind", 0);
			m = felt;
		}
		else if (k == Kind.Flow) m = Shaded("cavern_flow");
		else
		{
			var c = Shaded("cavern");
			c.SetShaderParameter("kind", (int)k);
			// The parts that only glow cast no shadows (their MeshInstances say so where they're placed).
			m = c;
		}
		m.ResourceName = $"cavern_{k.ToString().ToLowerInvariant()}";
		Shared[k] = m;
		return m;
	}

	static float Lum(Color c) => MathF.Max(c.R, MathF.Max(c.G, c.B));

	/**
	 * A caverns kit mesh, made over once as the kit loads: each surface's material colour baked into
	 * its vertex colours (× the kit's baked shading), its alpha how strongly it glows, and the shared
	 * material of its kind put on. The game's own mechanics (prisms, doors, runes) keep theirs.
	 */
	public static void BakeCavern(ArrayMesh am)
	{
		var n = am.GetSurfaceCount();
		var surfaces = new List<(Mesh.PrimitiveType prim, Godot.Collections.Array arrays, Material? mat, string name)>();
		var any = false;
		for (var s = 0; s < n; s++)
		{
			var arrays = am.SurfaceGetArrays(s);
			var mat = am.SurfaceGetMaterial(s);
			if (mat is StandardMaterial3D src && Kinds.TryGetValue(src.ResourceName, out var kind))
			{
				var pos = arrays[(int)Mesh.ArrayType.Vertex].AsVector3Array();
				var col = arrays[(int)Mesh.ArrayType.Color].VariantType == Variant.Type.PackedColorArray ? arrays[(int)Mesh.ArrayType.Color].AsColorArray() : null;
				var b = src.AlbedoColor.SrgbToLinear();
				var e = src.EmissionEnabled ? src.Emission.SrgbToLinear() : b;
				// Flames, lamps and the fall of light are mostly light: they take its colour, at full strength.
				var light = kind is Kind.Fire or Kind.Lamp or Kind.Flow;
				var tone = light ? e : b;
				var k = light ? 1 / MathF.Max(1e-3f, Lum(e)) : 1;
				var ratio = MathF.Min(1.6f, Lum(e) / MathF.Max(1e-3f, Lum(b)));
				var outc = new Color[pos.Length];
				for (var i = 0; i < pos.Length; i++)
				{
					var v = col != null && i < col.Length ? col[i] : Colors.White;
					outc[i] = new Color(tone.R * k * v.R, tone.G * k * v.G, tone.B * k * v.B, kind == Kind.Gem ? v.R : kind == Kind.Felt || light ? 1 : ratio);
				}
				arrays[(int)Mesh.ArrayType.Color] = outc;
				mat = KindMaterial(kind);
				any = true;
			}
			surfaces.Add((am.SurfaceGetPrimitiveType(s), arrays, mat, am.SurfaceGetName(s)));
		}
		if (!any) return;
		am.ClearSurfaces();
		foreach (var (prim, arrays, mat, name) in surfaces)
		{
			am.AddSurfaceFromArrays(prim, arrays);
			var i = am.GetSurfaceCount() - 1;
			am.SurfaceSetMaterial(i, mat);
			am.SurfaceSetName(i, name);
		}
	}

	/** Whether a material only glows (it casts no shadow). */
	public static bool GlowsOnly(Material? m) => m != null && m.ResourceName is "cavern_fire" or "cavern_lamp" or "cavern_flow";

	[GeneratedRegex("^(cap_|gills_|bulb_|fern_glow)")]
	private static partial Regex CapName();

	/** The painted caps, gills, bulbs and glowing ferns of the older Mushroom parts, with their own glow and colour. */
	static readonly Dictionary<StandardMaterial3D, (float glow, Color color)> Caps = [];
	static float _capGlow = 1, _capMoon;
	static readonly Vector3 MoonTint = new(0.93f, 0.94f, 1.12f);

	public static void NoteCap(StandardMaterial3D m)
	{
		if (!CapName().IsMatch(m.ResourceName) || Caps.ContainsKey(m)) return;
		Caps[m] = (m.EmissionEnergyMultiplier, m.AlbedoColor);
		LookCap(m);
	}

	static void LookCap(StandardMaterial3D m)
	{
		var (glow, color) = Caps[m];
		m.EmissionEnergyMultiplier = glow * _capGlow;
		var lin = color.SrgbToLinear();
		var l = 0.2126f * lin.R + 0.7152f * lin.G + 0.0722f * lin.B;
		var grey = new Color(l * MoonTint.X, l * MoonTint.Y, l * MoonTint.Z).LinearToSrgb();
		m.AlbedoColor = color.Lerp(grey, _capMoon);
	}

	/** A world's look on the kits: the painted caps' glow and moonlight (the living felt's is global uniforms: WorldTheme.Apply). */
	public static void SetLook(WorldTheme t)
	{
		_capGlow = t.KitCaps;
		_capMoon = t.Moonlit;
		foreach (var m in Caps.Keys) LookCap(m);
	}

	public static void Release()
	{
		Living.Clear();
		Shared.Clear();
		Caps.Clear();
	}
}
