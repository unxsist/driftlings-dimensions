// The Cloud Sea's wind (path/updrafts.ts and path/linkProps.ts windMat): pale dashes running along
// a ribbon (UV.x along it), fading in at its start and out at its end. An updraft's dashes are
// broken up by where they are in the world; a gust's five ribbons (UV2.x: which one) each run at
// their own speed. Added to the picture, on the world's life clock (still with reduced motion).
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back, shadows_disabled, fog_disabled;

global uniform float life_clock;
/** The wind's colour (linear, over 1 for the bloom). */
uniform vec3 colour = vec3(1.385, 1.567, 1.7);
/** Dashes along the ribbon, how fast they run (and how much faster each further ribbon runs). */
uniform float dashes = 26.0;
uniform float speed = 4.2;
uniform float speed_step = 0.0;
/** 1: an updraft's dashes, broken up across the world; 0: a gust's, offset per ribbon. */
uniform float worldly = 1.0;
/** Opacity: dash × `dash_k` + `floor_k`, times the ends' fade (sin^`ends`) and `scale`. */
uniform float dash_k = 0.7;
uniform float floor_k = 0.1;
uniform float ends = 0.7;
uniform float scale = 0.85;

varying vec3 world;
varying float ribbon;

void vertex() {
	world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	ribbon = UV2.x;
}

void fragment() {
	float u = UV.x;
	float offset = sin(world.x * 1.7 + world.z * 1.3) * 2.0 * worldly + ribbon * (1.0 - worldly);
	float dash = pow(sin(u * dashes - life_clock * (speed + ribbon * speed_step) + offset) * 0.5 + 0.5, 3.0);
	ALBEDO = colour;
	ALPHA = (dash * dash_k + floor_k) * pow(max(sin(u * PI), 0.0), ends) * scale;
}
