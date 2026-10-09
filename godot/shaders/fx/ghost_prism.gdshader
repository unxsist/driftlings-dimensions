// The ghost of the prism that goes on a prism spot (path/lightProps.ts): a faint lilac shape,
// breathing on the mechanics' clock. Added to the picture.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back, shadows_disabled, fog_disabled;

/** The mechanics' clock (Glimmer.Flow). */
uniform float flow = 0.0;

void fragment() {
	// #b796ff, linear.
	ALBEDO = vec3(0.474, 0.305, 1.0);
	ALPHA = sin(flow * 2.2) * 0.07 + 0.17;
}
