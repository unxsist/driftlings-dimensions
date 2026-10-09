// Coral Cove's lagoon water (path/tides.ts waterMat): clear and pale over the sand, deepening to
// teal; foam lapping at the shore (a band where the water is shallowest, broken up and breathing in
// and out), caustics dancing in the shallows, and sun glints bright enough for the bloom. The mesh
// rides at the water's height; UV2 holds the ground under each corner (x) and how far it is in
// from the island's rim (y, 0..1: the water thins out towards it). The ripples run on the world's
// life clock (still with reduced motion); the tide itself is the mesh's height.
shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled, shadows_disabled;

#include "res://shaders/noise.gdshaderinc"

global uniform vec3 water_deep;
global uniform vec3 water_shallow;
global uniform float life_clock;

varying vec3 world;
varying float floor_y;
varying float rim;

void vertex() {
	world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	floor_y = UV2.x;
	rim = UV2.y;
}

void fragment() {
	float t = life_clock;
	float depth = world.y - floor_y;
	float x = world.x, z = world.z;
	float n1 = mx_noise(vec3(x * 0.45 + t * 0.07, z * 0.45, t * 0.05));
	float n2 = mx_noise(vec3(x * 1.7 - t * 0.21, z * 1.7 + t * 0.13, 4.0));
	float n3 = mx_noise(vec3(x * 3.1, z * 3.1, t * 0.4));
	float deep_k = smoothstep(0.02, 0.95, depth + n1 * 0.08);
	vec3 body = mix(water_shallow, water_deep, pow(deep_k, 0.8));
	// Foam at the shore: a ragged band that swells and slackens like small waves lapping in.
	float lap = sin(t * 1.6 + x * 0.5 + z * 0.35) * 0.035;
	float band = 1.0 - smoothstep(0.0, max(0.03, n2 * 0.05 + 0.1 + lap), depth);
	float froth = smoothstep(-0.25, 0.45, n3 + n2 * 0.5);
	float foam = clamp(band * (froth * 0.7 + 0.3), 0.0, 1.0);
	// Caustics: a shifting net of light on the sand, only where it's shallow.
	float net = abs(sin(x * 6.3 + sin(z * 3.1 + t * 0.9) * 1.6 + t * 0.7) * sin(z * 5.9 + sin(x * 3.7 - t * 0.8) * 1.4 - t * 0.6));
	float caustic = pow(1.0 - net, 16.0) * (1.0 - deep_k) * smoothstep(-0.3, 0.6, n1) * 0.22;
	// #fffaf0, linear.
	vec3 foam_col = vec3(1.0, 0.956, 0.871);
	ALBEDO = mix(body, foam_col, foam);
	// Fades in at the waterline (no hard seam on the sand), clearer when shallow, and thins out
	// towards the island's rim, where nothing could hold it.
	float rim_k = smoothstep(0.0, 0.7, rim);
	ALPHA = clamp(smoothstep(-0.005, 0.035, depth) * (mix(0.42, 0.9, deep_k) + foam * 0.5), 0.0, 0.96) * rim_k;
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(vec3(n2 * 0.16 + n1 * 0.1, 1.0, n3 * 0.12)), 0.0)).xyz);
	ROUGHNESS = mix(0.06, 0.6, foam);
	METALLIC = 0.0;
	// Sun glints on the ripple crests (over 1 for the bloom), and a soft self-light so the lagoon
	// reads bright turquoise even in shadow.
	float glint = pow(max(n3 * 0.6 + n2 * 0.5, 0.0), 7.0) * 9.0 * (1.0 - foam);
	EMISSION = body * 0.3 + vec3(1.0, 0.9, 0.7) * glint + vec3(1.0, 0.98, 0.9) * caustic + foam_col * foam * 0.25;
}
