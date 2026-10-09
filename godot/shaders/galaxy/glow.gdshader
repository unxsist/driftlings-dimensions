// The warm glow round a lit shrine's lantern (apps/game/src/v2/galaxy/galaxy.ts): breathing with
// it, and now and then a soft ring of light swelling out from it. A camera-facing quad.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, depth_test_disabled, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/noise.gdshaderinc"
global uniform float life_clock;
uniform vec3 tint : source_color;
uniform float beat = 0.0;

void vertex() {
	// Face the camera.
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
}

void fragment() {
	float d = length(UV - 0.5) * 2.0;
	float breath = sin(life_clock * 1.15 + beat * 1.7);
	float rr = fract(life_clock * 0.19 + beat * 0.37);
	float ripple = fade_between(0.07, 0.0, abs(d - (rr * 0.8 + 0.18))) * pow(1.0 - rr, 1.5) * 0.4;
	ALBEDO = (pow(fade_between(0.8, 0.0, d), 2.2) * (breath * 0.15 + 1.05) + ripple) * tint;
}
