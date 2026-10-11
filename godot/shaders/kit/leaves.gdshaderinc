// Leaf cards (world/props.ts, home3d.ts): the card's own cut-out, greens varied with noise and
// the baked vertex colours. With CUTAWAY defined (the home tree's crown: leaves_cut.gdshader) they
// give way to the view too (shaders/cutaway.gdshaderinc).
render_mode cull_disabled;
#include "res://shaders/noise.gdshaderinc"
#ifdef CUTAWAY
#include "res://shaders/cutaway.gdshaderinc"
#endif
uniform sampler2D leaf_map : source_color, filter_linear_mipmap;
uniform vec3 emission_tint = vec3(0.0);
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec4 tx = texture(leaf_map, UV);
	float n = mx_noise(wpos * 2.1);
	vec3 base = mix(vec3(0.047, 0.195, 0.027), vec3(0.242, 0.479, 0.068), n * 0.5 + 0.5);
	ALBEDO = base * (COLOR.rgb * 0.5 + 0.6);
	ROUGHNESS = 0.8;
	EMISSION = emission_tint;
	ALPHA = tx.a;
#ifdef CUTAWAY
	if (cutaway_open(wpos, CAMERA_POSITION_WORLD, FRAGCOORD.xy)) ALPHA = 0.0;
#endif
	ALPHA_SCISSOR_THRESHOLD = 0.45;
}
