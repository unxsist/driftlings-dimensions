// The Crystal Caverns' kit parts that move or hide (world/grotto.ts, world/crystalDecor.ts), in
// their kind's look (`kind` 0: felt, as life.gdshader's; 1–5: the glows of cavern_glow.gdshaderinc).
// `motion`, from each copy's INSTANCE_CUSTOM:
//  1 the grotto's stalactites: those on the camera's side draw up into the roof (custom: the root);
//  2 the gem clusters on its walls: those on the camera's side shrink into the wall (the root);
//  3 floating shards drift slowly (custom.x: phase);
//  4 bats circle, wings beating (the copy's origin: the circle's centre; custom: radius, speed,
//    phase, direction);
//  5 cut gems hover, turning and bobbing (origin: where; custom: phase, size).
shader_type spatial;
render_mode world_vertex_coords;

#include "res://shaders/noise.gdshaderinc"
#include "res://shaders/kit/cavern_glow.gdshaderinc"

global uniform float cavern_clock;
global uniform float moonlit;
uniform int kind = 0;
uniform int motion = 0;
/** The island's middle (x, z): which side of it the camera is on. */
uniform vec2 centre = vec2(0.0);

const vec3 MOON_TINT = vec3(0.93, 0.94, 1.12);

varying vec3 wpos;
varying vec3 wnorm;

/** Turn a vector about Y (sin, cos given). */
vec3 yawed(vec3 v, float s, float c) { return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }

void vertex() {
	float t = cavern_clock;
	vec3 o = MODEL_MATRIX[3].xyz;
	vec4 k = INSTANCE_CUSTOM;
	if (motion == 1 || motion == 2) {
		vec2 to_root = normalize(k.xz - centre);
		vec2 to_cam = normalize(CAMERA_POSITION_WORLD.xz - centre);
		float near = fade_between(-0.15, 0.35, dot(to_root, to_cam));
		VERTEX = mix(VERTEX, motion == 1 ? vec3(VERTEX.x, k.y, VERTEX.z) : k.xyz, near);
	} else if (motion == 3) {
		float s = t * 0.45 + k.x;
		VERTEX += vec3(sin(s * 0.7) * 0.35, sin(s) * 0.6, 0.0);
	} else if (motion == 4) {
		float a = t * k.y + k.z;
		vec3 p = VERTEX - o;
		// The wings beat about the body's long axis, more the further out.
		float wing = smoothstep(0.07, 0.24, abs(p.x));
		float flap = sin(t * 11.0 + k.z * 5.0) * 0.75 * wing * sign(p.x);
		vec3 lp = vec3(p.x * cos(flap) - p.y * sin(flap), p.x * sin(flap) + p.y * cos(flap), p.z);
		// Heading along the circle.
		float sy = -sin(a), cy = cos(a) * k.w;
		NORMAL = yawed(NORMAL, sy, cy);
		VERTEX = o + vec3(cos(a) * k.x, sin(a * 2.3 + k.z) * 0.45, sin(a) * k.x * k.w) + yawed(lp, sy, cy);
	} else if (motion == 5) {
		float a = t * 0.7 + k.x;
		float sy = sin(a), cy = cos(a);
		NORMAL = yawed(NORMAL, sy, cy);
		VERTEX = o + vec3(0.0, sin(t * 1.25 + k.x) * 0.16, 0.0) + yawed((VERTEX - o) * k.y, sy, cy);
	}
	wpos = VERTEX;
	wnorm = normalize(NORMAL);
}

void fragment() {
	vec3 vc = COLOR.rgb;
	if (kind == 0) {
		ALBEDO = mix(vc, vec3(dot(vc, vec3(0.2126, 0.7152, 0.0722))) * MOON_TINT, moonlit);
		ROUGHNESS = 0.9;
	} else {
		ALBEDO = vc;
		ROUGHNESS = kind == 1 ? 0.25 : 0.6;
		EMISSION = cavern_emission(kind, vc, COLOR.a, wpos, wnorm, cavern_clock);
	}
}
