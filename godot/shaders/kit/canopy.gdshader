// A rich, dappled canopy (world/props.ts, home3d.ts): vertex colour (dark inside, light tips)
// broken up by noise, and warm light scattering through on the sun side.
shader_type spatial;
#include "res://shaders/noise.gdshaderinc"
uniform vec3 tint : source_color = vec3(0.5, 0.7, 0.3);
uniform float noise_scale = 1.3;
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	float n = mx_noise(wpos * noise_scale);
	ALBEDO = tint * (COLOR.rgb * 0.55 + 0.55) * mix(vec3(0.8, 0.9, 0.8), vec3(1.05, 1.08, 0.95), n * 0.5 + 0.5);
	ROUGHNESS = 0.85;
	EMISSION = vec3(1.0, 0.624, 0.195) * 0.05;
}
