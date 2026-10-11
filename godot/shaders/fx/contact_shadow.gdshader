// A soft pool of shade under a Driftling (actors/contactShadows.ts): warm brown, never black,
// fading out from the middle; COLOR.a is how strong it is (fainter the higher it hangs over it).
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;

#include "res://shaders/noise.gdshaderinc"

varying float strength;

void vertex() {
	strength = COLOR.a;
}

void fragment() {
	float r = length(UV - 0.5) * 2.0;
	// #2c1a0e, in linear.
	ALBEDO = vec3(0.0253, 0.0103, 0.0044);
	ALPHA = fade_between(1.0, 0.15, r) * 0.5 * strength;
}
