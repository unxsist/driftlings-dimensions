// A soft coloured glow under a world in the galaxy (apps/game/src/v2/galaxy/atmosphere.ts aura): its
// light spilling onto the clouds round it, breathing slowly. A camera-facing quad, added on top.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/noise.gdshaderinc"
global uniform float life_clock;
uniform vec3 tint : source_color;
uniform float strength = 0.2;

void vertex() {
	// Face the camera.
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
}

void fragment() {
	float d = length(UV - 0.5) * 2.0;
	ALBEDO = tint * pow(fade_between(1.0, 0.0, d), 2.5) * strength * (sin(life_clock * 0.6) * 0.12 + 1.0);
}
