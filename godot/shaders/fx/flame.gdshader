// A campfire's flame (apps/game/src/v2/world/campfire.ts): an open cone, glowing brighter toward
// its foot and fading to nothing at its tip, its edge licking up and down.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;

global uniform float life_clock;
uniform vec3 tint : source_color = vec3(1.0, 0.6, 0.24);
uniform float height = 0.75;
uniform float speed = 7.0;
varying float up;
varying float x;

void vertex() {
	up = VERTEX.y / height + 0.5;
	x = VERTEX.x;
}

void fragment() {
	ALBEDO = tint * (1.6 - up);
	ALPHA = clamp((1.0 - up) * 0.9 * (sin(life_clock * speed + x * 9.0) * 0.15 + 0.85), 0.0, 1.0);
}
