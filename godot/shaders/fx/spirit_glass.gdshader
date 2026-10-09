// Spirit glass (path/linkProps.ts spiritMat): a ribbon over the gap (UV.x along it, one every four
// units; UV.y across), soft light flowing inside it, bright rims and a few drifting sparkles; faint
// until a lantern wakes it (`lit`), then firm and glowing. Added to the picture, on the world's
// life clock.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

global uniform float life_clock;
uniform float lit = 0.0;

void fragment() {
	vec2 v = UV;
	float t = life_clock;
	float flow_a = sin(v.x * 6.0 - t * 0.8 + sin(v.y * 5.0 + t * 0.6) * 1.5) * 0.5 + 0.5;
	float sparkle = pow(sin(v.x * 53.0 + t * 2.0) * sin(v.y * 37.0 - t * 1.3) * 0.5 + 0.5, 24.0);
	float edge = pow(abs(v.y - 0.5) * 2.0, 4.0);
	// #6fcfff → #effaff, linear.
	ALBEDO = mix(vec3(0.159, 0.624, 1.0), vec3(0.863, 0.956, 1.0), flow_a * 0.4 + edge * 0.8 + sparkle);
	ALPHA = mix(0.06 + edge * 0.12 + sparkle * 0.3, 0.34 + flow_a * 0.16 + edge * 0.35 + sparkle, lit);
}
