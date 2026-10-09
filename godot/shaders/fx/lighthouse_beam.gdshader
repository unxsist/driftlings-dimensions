// The lighthouse's beams (apps/game/src/v2/world/lighthouse.ts): warm light, brightest at the
// lamp, fading along its length, added to what's behind. UV.y runs from the cone's far end (0) to
// the lamp (1).
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
#include "res://shaders/noise.gdshaderinc"

void fragment() {
	float along = 1.0 - UV.y;
	ALBEDO = vec3(1.0, 0.6867, 0.2789) * 1.4 * pow(along, 1.6) * fade_between(0.0, 0.25, along) * 0.32;
}
