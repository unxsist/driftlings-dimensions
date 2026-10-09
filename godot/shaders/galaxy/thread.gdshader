// A golden thread from one shrine to the next (apps/game/src/v2/galaxy/galaxy.ts thread): light
// flowing along it toward the next level, with little glows travelling on it (brighter on a lit
// thread). UV.x runs along the tube.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/noise.gdshaderinc"
global uniform float life_clock;
uniform vec3 tint : source_color = vec3(1.0, 0.82, 0.48);
uniform float strength = 1.0;
uniform float len = 10.0;
uniform float beads = 1.0;

void fragment() {
	float u = UV.x;
	float flow = sin(u * len * 2.2 - life_clock * 3.0) * 0.5 + 0.5;
	// (About three units a second along it.)
	float f = fract(u * beads - life_clock * (3.0 * beads / (len * 1.15)) + len * 0.13);
	float bead = pow(fade_between(0.06, 0.0, abs(f - 0.5)), 1.5) * (strength > 1.0 ? 3.2 : 0.8);
	ALBEDO = tint * (flow * 0.9 + 0.5 + bead) * strength * 1.4 * 0.75 * strength;
}
