// A golden sea of clouds far below the island (apps/game/src/v2/world/cloudSea.ts), so the
// floating world has somewhere magical to float above.
shader_type spatial;
// (The world's clock: it stands still with reduced motion.)
global uniform float life_clock;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, fog_disabled;
#include "res://shaders/noise.gdshaderinc"
global uniform vec3 cloud_lit;
global uniform vec3 cloud_bright;
global uniform vec3 cloud_shade;
uniform vec2 centre = vec2(0.0);
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec3 drift = vec3(life_clock * 0.35, 0.0, life_clock * 0.12);
	float big = mx_fractal(wpos * 0.012 + drift * 0.012, 4, 2.1, 0.55);
	float small = mx_fractal(wpos * 0.05 + drift * 0.05, 3, 2.0, 0.5);
	float dens = smoothstep(-0.1, 0.45, big + small * 0.35);
	vec3 lit = mix(cloud_lit, cloud_bright, smoothstep(0.2, 0.9, small * 0.5 + big));
	ALBEDO = mix(cloud_shade, lit, dens);
	float r = length(wpos.xz - centre);
	ALPHA = clamp(dens * 0.97 + 0.25, 0.0, 1.0) * fade_between(900.0, 250.0, r);
}
