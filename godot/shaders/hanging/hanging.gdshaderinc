// Life hanging under the island (apps/game/src/v2/world/roots.ts): strands built in the vertex
// shader. Per vertex: VERTEX the ring round the spine, NORMAL its normal, UV.x how far along the
// strand (0 at its spot, 1 at its end), (UV2, UV.y) a leaf card's corner. Per instance: the
// transform puts it at its spot, turned; INSTANCE_CUSTOM = (length, radius, bend, phase).
// `KIND`: 0 root, 1 ivy, 2 crystal, 3 shelf, 4 coral, 5 shell, 6 water.
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
global uniform vec3 soil_a;
global uniform vec3 soil_b;
global uniform vec3 moss_a;
global uniform vec3 moss_b;
global uniform vec3 blade_root_a;
global uniform vec3 blade_glow;
global uniform vec3 water_shallow;
/** Pale blossoms on the ivy (the Meadow's). */
uniform float blossom = 0.0;

varying float t_along;
varying float phase;
varying float ring_x;
varying float is_leaf;
varying float len_k;

void vertex() {
	float t = UV.x;
	vec3 ring = VERTEX;
	vec3 leaf = vec3(UV2, UV.y);
	float len = INSTANCE_CUSTOM.x, rad = INSTANCE_CUSTOM.y, bend = INSTANCE_CUSTOM.z;
	phase = INSTANCE_CUSTOM.w;
	float wiggle = KIND <= 1 ? sin(t * len * 1.7 + phase) * t * (KIND == 0 ? 0.28 : 0.12) : 0.0;
	vec3 local = vec3(wiggle, -t * len, bend * t * t * len * 0.35) + ring * rad + leaf;
	// The breeze swinging the free end most (crystals and fungi hold still).
	float swing = KIND == 0 ? 0.05 : KIND == 1 ? 0.09 : KIND == 6 ? 0.02 : 0.0;
	float clk = life_clock;
	vec3 breeze = vec3(sin(clk * 0.9 + phase + t * 1.8), 0.0, cos(clk * 0.7 + phase * 1.3 + t * 1.4) * 0.6) * (t * t * len * swing);
	VERTEX = local + breeze;
	t_along = t;
	ring_x = ring.x;
	is_leaf = length(leaf) > 0.001 ? 1.0 : 0.0;
	len_k = len;
}

void hanging_colour(out vec3 albedo, out vec3 emission, out float alpha) {
	float t = t_along;
	float n = mx_noise(vec3(phase * 3.1, t * len_k * 1.3, 0.5)) * 0.5 + 0.5;
	emission = vec3(0.0);
	alpha = 1.0;
	if (KIND == 0) {
		// Woody, darker at the tip; moss on the upper end.
		vec3 bark = mix(soil_a, soil_b, n * 0.5) * 0.85;
		albedo = mix(mix(bark, moss_a, fade_between(0.25, 0.0, t) * 0.6), bark * 0.7, smoothstep(0.6, 1.0, t));
	} else if (KIND == 1) {
		// Leaves in the world's moss greens, the odd pale blossom, the stem darker.
		vec3 greens = mix(moss_a, moss_b, n);
		float bloom = smoothstep(0.86, 0.9, n) * is_leaf * blossom;
		albedo = mix(mix(mix(moss_a, blade_root_a, 0.55), greens, is_leaf), vec3(0.9301, 0.7758, 0.5395), bloom);
		emission = blade_glow * is_leaf * 0.04;
	} else if (KIND == 2) {
		// Violet, cyan and rose crystal, glowing from within.
		float hue = fract(phase * 0.37);
		vec3 col = mix(mix(vec3(0.2747, 0.1470, 1.0), vec3(0.0595, 0.7454, 0.8714), smoothstep(0.2, 0.45, hue)), vec3(1.0, 0.1946, 0.5776), smoothstep(0.7, 0.85, hue));
		albedo = col * 0.6;
		emission = col * (t * 1.6 + 0.5);
	} else if (KIND == 4) {
		// Coral-pink, rose and peach fingers, paler at their tips.
		float hue = fract(phase * 0.31);
		vec3 col = mix(mix(vec3(1.0, 0.2086, 0.1441), vec3(1.0, 0.2623, 0.4564), smoothstep(0.3, 0.45, hue)), vec3(1.0, 0.4564, 0.1441), smoothstep(0.7, 0.85, hue));
		albedo = mix(col, vec3(1.0, 0.7913, 0.6445), smoothstep(0.7, 1.0, t) * 0.6);
		emission = col * 0.12;
	} else if (KIND == 5) {
		// Cream and peach scallops, ridged from the hinge out.
		float ridges = sin(ring_x * 22.0) * 0.5 + 0.5;
		albedo = mix(vec3(1.0, 0.8879, 0.7605), vec3(1.0, 0.5271, 0.3515), fract(phase * 0.43)) * (0.82 + ridges * 0.18);
	} else if (KIND == 3) {
		// Shelf fungi: a soft teal or magenta glow under their caps.
		float hue = fract(phase * 0.29);
		vec3 col = mix(blade_glow, vec3(0.6584, 0.0782, 0.5647), smoothstep(0.45, 0.55, hue));
		albedo = mix(vec3(0.8070, 0.7157, 0.5776), col, 0.3);
		emission = col * 0.35;
	} else {
		// Thin falling water: streaks running down, fading in under the rock and out below.
		float flow = t * len_k - life_clock * 4.5 + phase;
		float streak = smoothstep(0.3, 0.75, mx_noise(vec3(ring_x * 4.0, flow * 0.7, phase)));
		albedo = mix(water_shallow, vec3(0.9047, 0.9647, 0.9301), streak * 0.7 + 0.2);
		emission = water_shallow * 0.25 + streak * 0.25;
		alpha = (streak * 0.45 + 0.25) * fade_between(0.0, 0.08, t) * fade_between(1.0, 0.55, t);
	}
}
