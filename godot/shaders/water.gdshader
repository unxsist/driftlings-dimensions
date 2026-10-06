// The brook (apps/game/src/v2/world/water.ts): a ribbon down the stream channel that tips over
// the island's edge as a waterfall. UV.x runs across it (0..1), UV.y along the flow in world units,
// so ripples and foam scroll downstream; on the fall the water turns white and ropy.
shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled;

#include "res://shaders/noise.gdshaderinc"

global uniform vec3 water_deep;
global uniform vec3 water_shallow;
global uniform float life_clock;

/** Where the fall starts (a share of the length), and the whole length. */
uniform float edge_t = 0.8;
uniform float total_len = 10.0;

float fade(float from, float to, float x) {
	return from < to ? smoothstep(from, to, x) : 1.0 - smoothstep(to, from, x);
}

void fragment() {
	float across = UV.x;
	float flow = UV.y;
	float f = flow / total_len;
	float edge = abs(across - 0.5) * 2.0;
	float fall = smoothstep(edge_t - 0.02, edge_t + 0.04, f);
	float speed = mix(0.9, 5.5, fall);
	float scroll = flow - life_clock * speed;
	float n1 = mx_noise(vec3(across * 3.0, scroll * 1.4, 0.0));
	float n2 = mx_noise(vec3(across * 9.0, scroll * 4.0, 3.0));
	float streaks = smoothstep(0.35, 0.8, mx_noise(vec3(across * 14.0, scroll * 0.6, 7.0)));
	// #f4fbf7, linear.
	vec3 foam_col = vec3(0.905, 0.965, 0.930);
	vec3 body = mix(water_deep, water_shallow, pow(edge, 1.6) + n1 * 0.15);
	float lip = smoothstep(edge_t - 0.015, edge_t + 0.01, f) * fade(edge_t + 0.06, edge_t + 0.01, f);
	// The fall itself is mostly white water: streaks, a foamy lip, mist fading at the bottom.
	float foam = clamp(smoothstep(0.78, 1.0, edge + n2 * 0.2) + fall * (streaks * 0.5 + 0.6) + lip * 0.9 + smoothstep(0.55, 0.9, n2) * 0.25, 0.0, 1.0);
	ALBEDO = mix(body, foam_col, foam);
	ALPHA = mix(0.82, 0.95, foam) * fade(1.0, 0.8, f);
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(vec3(n1 * 0.18, 1.0, n2 * 0.18)), 0.0)).xyz);
	ROUGHNESS = mix(0.06, 0.5, foam);
	METALLIC = 0.0;
	// Sun sparkles on ripple crests, pushed above 1 for the bloom; a self-lit body so the brook
	// always reads as bright, clear water.
	float sparkle = pow(max(n2, 0.0), 10.0) * 18.0 * (1.0 - fall);
	EMISSION = body * 0.35 + vec3(1.0, 0.85, 0.6) * sparkle + foam_col * (fall * (streaks * 0.35 + 0.3));
}
