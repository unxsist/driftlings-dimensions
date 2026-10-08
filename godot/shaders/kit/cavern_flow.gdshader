// The caverns' fall of light (world/cavernGlow.ts `flow`): bright bands slide down the sheet, a
// little ragged across it, added to what's behind.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled;

global uniform float cavern_clock;
varying vec3 wpos;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float band = fract(wpos.y * 1.1 + cavern_clock * 1.4 + sin(wpos.x * 6.3 + wpos.z * 4.1) * 0.18);
	float streak = smoothstep(0.25, 1.0, band) * 0.75 + 0.35;
	ALBEDO = COLOR.rgb * COLOR.a * 1.6 * streak;
}
