// Bark (home3d.ts): two browns in noise, darkened by the baked vertex colours.
shader_type spatial;
#include "res://shaders/noise.gdshaderinc"
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	float n = mx_noise(wpos * 1.6) * 0.5 + 0.5;
	ALBEDO = mix(vec3(0.111, 0.050, 0.021), vec3(0.216, 0.100, 0.042), n) * (COLOR.rgb * 0.6 + 0.5);
	ROUGHNESS = 0.92;
}
