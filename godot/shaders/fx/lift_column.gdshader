// A lift's column of light (path/linkProps.ts column): violet at its foot to teal at its top,
// bands of light running up it. Faint for a wisp's lift, strong for a float-stone's (or one whose
// light point is lit). Added to the picture.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

global uniform float life_clock;
/** How strong it is (0.08 a wisp's, 0.22 a float-stone's). */
uniform float strength = 0.08;
uniform float height = 4.0;

varying float v;

void vertex() {
	v = clamp(VERTEX.y / height + 0.5, 0.0, 1.0);
}

void fragment() {
	float flow = sin(v * 18.0 - life_clock * 2.2) * 0.5 + 0.5;
	// #a88cff → #7fe6d8, linear.
	ALBEDO = mix(vec3(0.392, 0.262, 1.0), vec3(0.212, 0.791, 0.686), v);
	ALPHA = strength * ((1.0 - v) * 0.6 + 0.4) * (flow * 0.6 + 0.4);
}
