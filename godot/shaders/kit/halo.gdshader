// A soft additive halo card, turned to the camera.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled;
#include "res://shaders/noise.gdshaderinc"
uniform float pulse = 0.0;
uniform vec3 inner_col : source_color = vec3(0.788, 0.722, 1.0);
uniform vec3 outer_col : source_color = vec3(1.0, 0.878, 0.659);
uniform float strength = 0.35;
void vertex() {
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
}
void fragment() {
	float d = length(UV - 0.5) * 2.0;
	vec3 c = mix(inner_col, outer_col, fade_between(0.2, 0.9, d));
	ALBEDO = c * fade_between(1.0, 0.3, d) * strength * (1.0 + pulse * 1.2);
}
