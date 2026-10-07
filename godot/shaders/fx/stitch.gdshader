// The path hints' felt thread (path/pathHints.ts Stitches): flat marks on the ground, a slow swell
// running along the way home (each mark brightening as it passes). INSTANCE_CUSTOM.x is how far
// along the way a mark is; .y its glow (0 a plain stitch … 1 the way pointed at; below 0, a way
// that ends in a fall, in warning coral).
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled;

global uniform float life_clock;
uniform vec3 tint : source_color = vec3(1.0, 0.94, 0.78);
uniform vec3 warm : source_color = vec3(1.0, 0.79, 0.36);
uniform float opacity = 0.0;
uniform float flow_speed = 0.3;

varying float phase;
varying float glow;

float fade(float from, float to, float x) {
	return from < to ? smoothstep(from, to, x) : 1.0 - smoothstep(to, from, x);
}

void vertex() {
	phase = INSTANCE_CUSTOM.x;
	glow = INSTANCE_CUSTOM.y;
}

void fragment() {
	float wave = fract(phase * 0.16 - life_clock * flow_speed);
	float swell = fade(0.0, 0.18, wave) * fade(0.55, 0.18, wave);
	float danger = fade(0.0, -1.0, glow);
	// (#ff7a5c, linear.)
	ALBEDO = mix(mix(tint, warm, swell * 0.8 + max(glow, 0.0) * 0.5), vec3(1.0, 0.195, 0.107), danger);
	ALPHA = opacity * (0.55 + swell * 0.45 + abs(glow) * 0.35);
}
