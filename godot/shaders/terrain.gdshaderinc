// Painterly terrain (apps/game/src/v2/terrain/terrainMaterial.ts): lush grass on gentle tops, warm
// soil on banks, cool stone below with moss creeping over its upper faces, wet sand in the
// stream bed, sandy dirt worn along the paths, and the island's layered root. All procedural,
// broken up with multi-scale noise so nothing reads as tiles. CUSTOM0 holds the mesher's
// material weights (soil, stone, wood, sand). Drawn solid (terrain.gdshader), and with the
// cutaway window (terrain_cut.gdshader, CUTAWAY defined) where it can reach.
#include "res://shaders/noise.gdshaderinc"
#ifdef CUTAWAY
#include "res://shaders/cutaway.gdshaderinc"
#endif

global uniform vec3 grass_a;
global uniform vec3 grass_b;
global uniform vec3 grass_c;
global uniform vec3 soil_a;
global uniform vec3 soil_b;
global uniform vec3 stone_a;
global uniform vec3 stone_b;
global uniform vec3 moss_a;
global uniform vec3 moss_b;
global uniform vec3 sand_a;
global uniform vec3 sand_b;
global uniform float stone_moss;
global uniform float path_dirt;
global uniform float cliff_stone;

/** Distance to the nearest path ÷ 3, in red; world x, z → its uv. */
uniform sampler2D path_map : filter_linear, repeat_disable;
uniform vec2 path_scale = vec2(0.0);
/** The rock an island hangs from: its top (world y), how deep it hangs, its strata's height. */
uniform float root_top = -999.0;
uniform float root_depth = 20.0;
uniform float root_band = 3.0;

varying vec3 wpos;
varying vec3 wnor;
varying vec4 matw;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnor = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	matw = CUSTOM0;
}

void fragment() {
	vec3 p = wpos;
#ifdef CUTAWAY
	// Whatever stands between the camera and what it looks at gives way (the window's twin, Gfx/Cutaway.cs).
	if (cutaway_open(p, CAMERA_POSITION_WORLD, FRAGCOORD.xy)) discard;
#endif
	vec3 n = normalize(wnor);
	float up = n.y;
	vec4 w = matw;
	float n1 = mx_fractal(p * 0.35, 3, 2.0, 0.5);
	float n2 = mx_noise(p * 2.2);
	float n3 = mx_noise(p * 7.5);

	vec3 grass = mix(mix(grass_a, grass_b, smoothstep(-0.2, 0.5, n1)), grass_c, smoothstep(0.2, 0.7, n2) * 0.35);
	vec3 soil = mix(soil_a, soil_b, smoothstep(-0.3, 0.4, n1 + n3 * 0.3));
	vec3 stone_base = mix(stone_a, stone_b, smoothstep(-0.4, 0.5, n1 + n3 * 0.4));
	vec3 moss = mix(moss_a, moss_b, smoothstep(-0.3, 0.6, n2));
	vec3 sand = mix(sand_a, sand_b, smoothstep(-0.3, 0.4, n3));
	vec3 wood = vec3(0.351, 0.162, 0.049);

	float grassy = smoothstep(0.55, 0.78, up + n2 * 0.08);
	float path_d = texture(path_map, p.xz * path_scale).r * 3.0;
	float worn = (1.0 - smoothstep(0.42, 1.05, path_d + n2 * 0.22 + n3 * 0.08)) * path_dirt * grassy;
	vec3 dirt = mix(mix(sand_a, soil_b, smoothstep(0.1, 0.6, n3 * 0.5 + 0.5) * 0.35), sand_b, smoothstep(-0.2, 0.6, n1) * 0.6)
		* (0.92 + smoothstep(0.3, 0.8, n3) * 0.1);
	float mossy = smoothstep(0.35, 0.75, up + n1 * 0.3);
	float patches = smoothstep(0.15, 0.55, n1 + n2 * 0.35) * 0.6 * cliff_stone;
	vec3 stone = mix(stone_base, moss, max(mossy, patches) * stone_moss);
	float depth = root_top - p.y;
	float rooty = smoothstep(0.2, 2.2, depth) * w.y;
	float steep = fade_between(0.7, 0.35, up + n1 * 0.15) * cliff_stone;
	vec3 soil_layer = mix(mix(mix(soil, stone, steep), grass, grassy), dirt, worn);
	vec3 base = soil_layer * w.x + stone * w.y + wood * w.z + sand * w.w;
	float crumble = smoothstep(0.22, 0.4, min(w.y, w.w));
	float cavity = 0.88 + n3 * 0.12;
	vec3 bounce = mix(vec3(1.0), vec3(1.08, 0.95, 0.85), fade_between(0.0, -0.8, up));

	vec3 col;
	if (FRONT_FACING) {
		col = base;
		if (crumble > 0.0) {
			vec2 cells = mx_worley2(p * vec3(2.2, 3.2, 2.2));
			float crack = 1.0 - smoothstep(0.02, 0.09, cells.y - cells.x);
			float strata = abs(sin(p.y * 7.0 + n1 * 2.5)) * 0.12;
			vec3 sandstone = mix(vec3(0.761, 0.571, 0.323), vec3(0.591, 0.371, 0.178), smoothstep(-0.3, 0.5, n2) + strata) * (1.0 - crack * 0.55);
			col = mix(col, sandstone, crumble);
		}
		if (rooty > 0.001) {
			float under = clamp(depth / root_depth, 0.0, 1.0);
			float ph = (depth + n1 * 0.9) / root_band;
			float layer = fract(sin(floor(ph) * 12.9898) * 43758.5453);
			float seam = fade_between(0.0, 0.07, fract(ph)) * fade_between(1.0, 0.9, fract(ph));
			vec3 warm_stone = mix(stone_b, soil_b, 0.45);
			vec3 cream_stone = mix(stone_b, sand_b, 0.6);
			vec3 greys = mix(stone_b, mix(stone_a, stone_b, 0.45), smoothstep(0.3, 0.4, layer));
			vec3 strata_col = mix(mix(greys, warm_stone, smoothstep(0.58, 0.64, layer)), cream_stone, smoothstep(0.8, 0.86, layer)) * (0.94 + n3 * 0.1);
			float streak = smoothstep(0.25, 0.65, mx_noise(vec3(p.x * 1.1, p.y * 0.06, p.z * 1.1)));
			float rock_shade = (1.0 - streak * 0.22) * (0.62 + seam * 0.38) * (1.0 - under * 0.3);
			vec3 rock_tint = mix(vec3(1.1, 1.0, 0.9), vec3(0.86, 0.88, 1.06), smoothstep(0.05, 0.7, under));
			float ledge_moss = mossy * (1.0 - under * 0.6);
			float hang_moss = smoothstep(0.12, 0.5, n1 + n2 * 0.4) * fade_between(0.5, 0.12, under) * 0.8;
			float moss_amt = max(max(ledge_moss, patches), hang_moss) * stone_moss;
			vec3 root_stone = mix(strata_col * rock_shade * rock_tint, moss, moss_amt);
			col += (root_stone - stone) * rooty;
			float blocky = rooty * (1.0 - moss_amt);
			if (blocky > 0.03) {
				bool on_x = abs(n.x) > abs(n.z);
				vec2 face = on_x ? vec2(p.z, p.y) : vec2(p.x, p.y);
				vec2 cells = mx_worley2(vec3(face * vec2(0.7, 1.15) + vec2(n1 * 0.4, n2 * 0.08), 0.0));
				float joint = fade_between(0.03, 0.14, cells.y - cells.x);
				float dome = 1.05 - cells.x * 0.28;
				col *= mix(1.0, (joint * 0.32 + 0.68) * dome, blocky);
			}
			col *= 1.0 - fade_between(-0.15, -0.85, up) * rooty * 0.28;
		}
		col = col * cavity * bounce;
	} else {
		col = mix(vec3(0.069, 0.034, 0.019), vec3(0.147, 0.069, 0.037), mx_noise(p * 3.0) * 0.5 + 0.5);
	}
	ALBEDO = col;
	ROUGHNESS = mix(0.95, 0.55, w.w * 0.6);
	METALLIC = 0.0;
	SPECULAR = 0.5;
}
