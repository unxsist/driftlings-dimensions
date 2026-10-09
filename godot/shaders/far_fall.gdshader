// The far isles' waterfalls (apps/game/src/v2/world/farIsleLook.ts farFalls): white water
// streaming down off the lip, thinning into mist, dimmer at night, hazed with distance as the isles
// are and sinking into the mist below them. Per instance: INSTANCE_CUSTOM = (phase, the isle's rim
// y, its scale, 0). UV.y is 1 at the lip, 0 at the bottom.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled, world_vertex_coords;
#include "res://shaders/noise.gdshaderinc"
global uniform vec3 fog;
global uniform vec3 cloud_bright;
global uniform vec3 cloud_lit;
global uniform vec3 cloud_shade;
global uniform float life_clock;
uniform float haze_max = 0.72;
uniform float scene_haze = 0.68;
/** How much day it is (0 … 1): the waterfalls dim at night. */
uniform float far_day = 1.0;
varying vec3 wpos;
varying vec3 isle;

void vertex() {
	float ph = INSTANCE_CUSTOM.x;
	float t = life_clock * 0.21 + ph * 6.283;
	VERTEX += vec3(sin(t * 0.7) * 0.35, sin(t) * 1.1, sin(t * 0.53 + 1.7) * 0.3);
	wpos = VERTEX;
	isle = vec3(0.0, INSTANCE_CUSTOM.y, INSTANCE_CUSTOM.z);
}

void fragment() {
	vec2 u = UV;
	float streak = mx_fractal(vec3(u.x * 5.0, u.y * 1.6 + life_clock * 0.5, 0.5), 2, 2.0, 0.5) * 0.5 + 0.5;
	float edge = smoothstep(0.0, 0.3, u.x) * fade_between(1.0, 0.7, u.x);
	float body = smoothstep(0.0, 0.75, u.y);
	vec3 water = mix(mix(vec3(0.55, 0.8, 0.92), cloud_lit, 0.25), vec3(0.95, 0.95, 0.92), streak * 0.6);
	vec3 rgb = water * (far_day * 0.65 + 0.35);
	// Hazed as the isles are (k 0.8): toward the air with distance, the underside into the mist.
	vec3 cam = (INV_VIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	float d = length(wpos - cam);
	float scene = clamp(scene_haze / 0.68, 0.0, 1.3) * 0.5 + 0.5;
	float rec = clamp((pow(smoothstep(60.0, 540.0, d), 0.8) * 0.85 + 0.15) * scene, 0.0, 1.0);
	float far = smoothstep(70.0, 720.0, d);
	float amount = max(far * ((1.0 - far) * 0.6 + 1.0) * haze_max, rec * haze_max * 0.75);
	vec3 c = mix(rgb, mix(fog, cloud_bright, 0.3), min(amount * 0.8, 0.94));
	float s = isle.z;
	float wisp = (sin(wpos.x * 0.21 + wpos.z * 0.13 + life_clock * 0.15) + sin(wpos.z * 0.27 - wpos.x * 0.07)) * s * 0.7;
	float under = smoothstep(isle.y - s * 0.8, isle.y - s * 6.5, wpos.y + wisp);
	float low = fade_between(-24.0, -44.0, wpos.y);
	ALBEDO = mix(c, mix(cloud_lit, cloud_shade, 0.35), max(under * 0.82, low * 0.7));
	ALPHA = edge * body * (streak * 0.7 + 0.15) * 0.6;
}
