// The soft glow round a wisp in its jar: brightest where it faces you, fading to nothing at its rim.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back, shadows_disabled, fog_disabled;

uniform vec3 colour = vec3(0.55, 0.95, 1.0);
uniform float strength = 0.35;

void fragment() {
	float facing = clamp(dot(normalize(NORMAL), normalize(VIEW)), 0.0, 1.0);
	ALBEDO = colour * strength * facing * facing * facing;
}
