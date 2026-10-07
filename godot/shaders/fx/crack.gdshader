// A dig spot (path/linkProps.ts crackMat): a cracked, earthy ring in the ground.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled;

void fragment() {
	vec2 p = UV - 0.5;
	float cracks = pow(1.0 - abs(sin(p.x * 40.0 + sin(p.y * 23.0) * 2.0) * sin(p.y * 37.0 + p.x * 9.0)), 8.0);
	// #5a4230 → #2e2118, linear.
	ALBEDO = mix(vec3(0.102, 0.054, 0.030), vec3(0.027, 0.015, 0.009), cracks);
	ALPHA = cracks * 0.8 + 0.25;
}
