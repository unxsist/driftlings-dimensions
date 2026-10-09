// A little turquoise lagoon set into a Coral Cove island's top (galaxy.ts lagoon): surf lapping
// round its shore and slow rings of light glinting across the water.
shader_type spatial;
#include "res://shaders/noise.gdshaderinc"
global uniform float life_clock;

void fragment() {
	vec2 q = UV - 0.5;
	float d = length(q) * 2.0;
	float ang = atan(q.y, q.x);
	float lap = sin(ang * 7.0 + life_clock * 0.9) * 0.025 + sin(ang * 12.0 - life_clock * 1.3) * 0.015;
	float foam = smoothstep(0.8, 0.9, d + lap) * (sin(life_clock * 1.4 + ang * 3.0) * 0.25 + 0.75);
	float glint = pow(sin(d * 22.0 - life_clock * 1.7) * 0.5 + 0.5, 6.0) * fade_between(0.8, 0.3, d) * 0.25;
	vec3 deep = vec3(0.0123, 0.3813, 0.5520), shallow = vec3(0.2122, 0.8714, 0.7758);
	ALBEDO = mix(deep, shallow, smoothstep(0.35, 0.95, d));
	EMISSION = mix(deep * 0.45, vec3(1.0, 0.955, 0.871) * 0.7, foam) + vec3(0.5209, 1.0, 0.9216) * glint;
	ROUGHNESS = 0.15;
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	ALPHA = d < 1.0 ? 1.0 : 0.0;
}
