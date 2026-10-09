using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Create;

/**
 * The editor's drawing pieces (create/draw.ts): felt ribbons (paths, links, brooks, meadow rims,
 * light lanes, the line being drawn) and instanced handles (points, knobs, bends, footprints…).
 * Each is drawn twice: solid where it can be seen, and faintly through the island ("x-ray"), so
 * nothing you can edit is ever lost behind a hill. A handful of materials, made once: switching
 * tools or editing never compiles a shader.
 */
public static class Draw
{
	const string Ribbon = @"
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, blend_mix{MODE};
// UV.x: distance along (world units), UV.y: 0 … 1 across; UV2.x: dashed, UV2.y: plain (no stitch or rim).
void fragment() {
	float across = abs(UV.y * 2.0 - 1.0);
	vec3 ink = vec3(0.07, 0.022, 0.009);
	vec3 col = mix(COLOR.rgb, ink, smoothstep(0.7, 0.92, across) * 0.6 * (1.0 - UV2.y));
	float stitch = (1.0 - smoothstep(0.08, 0.16, across)) * step(0.5, fract(UV.x * 1.6)) * (1.0 - UV2.y);
	col = mix(col, vec3(1.0, 0.93, 0.8), stitch * 0.8);
	float a = COLOR.a;
	if (UV2.x > 0.5) a *= step(0.42, fract(UV.x * 0.9));
	ALBEDO = col;
	ALPHA = a * {ALPHA};
}";

	const string Solid = @"
shader_type spatial;
render_mode {MODE};
void fragment() {
	vec3 c = COLOR.rgb;
	// Felt: a soft sheen at the rim, a little light of its own so handles read in any weather.
	float rim = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.0);
	ALBEDO = c;
	EMISSION = c * 0.35 + vec3(1.0, 0.95, 0.85) * rim * 0.25;
	ROUGHNESS = 0.9;
	{ALPHA}
}";

	static readonly Dictionary<string, ShaderMaterial> Mats = [];

	static ShaderMaterial Mat(string key, string code, int priority)
	{
		if (Mats.TryGetValue(key, out var m) && IsInstanceValid(m)) return m;
		return Mats[key] = new ShaderMaterial { Shader = new Shader { Code = code }, RenderPriority = priority };
	}

	static bool IsInstanceValid(GodotObject o) => GodotObject.IsInstanceValid(o);

	/** A ribbon's material, solid or through the island. */
	public static ShaderMaterial RibbonMat(bool xray) => Mat($"ribbon{xray}", Ribbon.Replace("{MODE}", xray ? ", depth_test_disabled" : "").Replace("{ALPHA}", xray ? "0.32" : "1.0"), xray ? 10 : 12);

	/** A handle's material: lit felt, maybe faint, or its ghost through the island. */
	public static ShaderMaterial HandleMat(bool xray, float opacity)
	{
		var a = xray ? 0.3f * opacity : opacity;
		var alpha = a.ToString("0.0###", System.Globalization.CultureInfo.InvariantCulture);
		// (Solid handles write no alpha: they stay in the opaque pass.)
		var mode = xray ? "unshaded, depth_test_disabled, blend_mix, depth_draw_never" : a < 1 ? "blend_mix, depth_draw_never" : "blend_mix";
		return Mat($"handle{xray}{alpha}", Solid.Replace("{MODE}", mode).Replace("{ALPHA}", a < 1 ? $"ALPHA = COLOR.a * {alpha};" : ""), xray ? 11 : 13);
	}

	public static void Release() => Mats.Clear();

	/** A colour from its hex, in linear light (the scene's), with an alpha. */
	public static Color Lin(string hex, float a = 1)
	{
		var c = new Color(hex).SrgbToLinear();
		c.A = a;
		return c;
	}
}

/** One strip of ribbon: a line of points, its width, its colour (per point, or one for all). */
public struct Strip
{
	public Vector3[] Pts;
	public float Width;
	public Color Color;
	public Color[]? Colors;
	public bool Dashed, Plain;
	public float Lift;
}

/** Felt ribbons, solid and x-ray, rebuilt as a whole from a list of strips. */
public sealed class Ribbons
{
	readonly MeshInstance3D _solid, _xray;
	readonly ArrayMesh _mesh = new();

	public Ribbons(Node3D parent)
	{
		_solid = new MeshInstance3D { Mesh = _mesh, MaterialOverride = Draw.RibbonMat(false), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, ExtraCullMargin = 1000 };
		_xray = new MeshInstance3D { Mesh = _mesh, MaterialOverride = Draw.RibbonMat(true), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, ExtraCullMargin = 1000 };
		parent.AddChild(_xray);
		parent.AddChild(_solid);
	}

	public void Set(List<Strip> strips)
	{
		_mesh.ClearSurfaces();
		var verts = new List<Vector3>();
		var cols = new List<Color>();
		var uvs = new List<Vector2>();
		var uv2 = new List<Vector2>();
		var idx = new List<int>();
		foreach (var s in strips)
		{
			var pts = s.Pts;
			if (pts.Length < 2) continue;
			var len = 0f;
			var b = verts.Count;
			for (var i = 0; i < pts.Length; i++)
			{
				var a = pts[Math.Max(0, i - 1)];
				var c = pts[Math.Min(pts.Length - 1, i + 1)];
				var d = new Vector3(c.X - a.X, 0, c.Z - a.Z);
				if (d.LengthSquared() < 1e-8f) d = new Vector3(1, 0, 0);
				d = d.Normalized();
				var side = new Vector3(-d.Z, 0, d.X) * (s.Width / 2);
				if (i > 0) len += pts[i].DistanceTo(pts[i - 1]);
				var p = pts[i] + new Vector3(0, 0.06f + s.Lift, 0);
				var col = s.Colors != null ? s.Colors[i] : s.Color;
				verts.Add(p - side);
				verts.Add(p + side);
				cols.Add(col);
				cols.Add(col);
				uvs.Add(new Vector2(len, 0));
				uvs.Add(new Vector2(len, 1));
				var flags = new Vector2(s.Dashed ? 1 : 0, s.Plain ? 1 : 0);
				uv2.Add(flags);
				uv2.Add(flags);
				if (i == 0) continue;
				var q = b + i * 2;
				idx.AddRange([q - 2, q - 1, q, q - 1, q + 1, q]);
			}
		}
		if (idx.Count == 0)
		{
			_solid.Visible = _xray.Visible = false;
			return;
		}
		_solid.Visible = _xray.Visible = true;
		var arr = new Godot.Collections.Array();
		arr.Resize((int)Mesh.ArrayType.Max);
		arr[(int)Mesh.ArrayType.Vertex] = verts.ToArray();
		arr[(int)Mesh.ArrayType.Color] = cols.ToArray();
		arr[(int)Mesh.ArrayType.TexUV] = uvs.ToArray();
		arr[(int)Mesh.ArrayType.TexUV2] = uv2.ToArray();
		arr[(int)Mesh.ArrayType.Index] = idx.ToArray();
		_mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arr);
	}
}

/** One kind of handle, instanced: added each rebuild between Begin and End. */
public sealed class Handles
{
	readonly MultiMesh _mm;
	readonly MultiMeshInstance3D _solid, _xray;
	readonly Vector3 _offset;
	int _n;
	/** Size factor (handles keep their size on screen). */
	public float K = 1;

	public Handles(Node3D parent, Mesh mesh, int capacity, Vector3 offset = default, float opacity = 1, bool xray = true)
	{
		_offset = offset;
		_mm = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseColors = true, Mesh = mesh, InstanceCount = capacity, VisibleInstanceCount = 0 };
		_solid = new MultiMeshInstance3D { Multimesh = _mm, MaterialOverride = Draw.HandleMat(false, opacity), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, ExtraCullMargin = 1000 };
		_xray = new MultiMeshInstance3D { Multimesh = _mm, MaterialOverride = Draw.HandleMat(true, opacity), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off, ExtraCullMargin = 1000, Visible = xray };
		parent.AddChild(_xray);
		parent.AddChild(_solid);
	}

	public int Count => _n;

	public void Begin() => _n = 0;

	public void Add(Vector3 at, float scale, Color col, Basis? turn = null) => Add(at, new Vector3(scale, scale, scale), col, turn);

	public void Add(Vector3 at, Vector3 scale, Color col, Basis? turn = null)
	{
		if (_n >= _mm.InstanceCount) return;
		var b = (turn ?? Basis.Identity) * Basis.FromScale(scale * K);
		_mm.SetInstanceTransform(_n, new Transform3D(b, at + b * _offset));
		_mm.SetInstanceColor(_n, col);
		_n++;
	}

	public void End() => _mm.VisibleInstanceCount = _n;

	/** Draw at least one (the warm-up: every handle's shader compiles behind the loading card). */
	public void Prime()
	{
		if (_n > 0) return;
		_mm.SetInstanceTransform(0, new Transform3D(Basis.Identity, new Vector3(0, -500, 0)));
		_mm.SetInstanceColor(0, Colors.White);
		_mm.VisibleInstanceCount = 1;
	}
}
