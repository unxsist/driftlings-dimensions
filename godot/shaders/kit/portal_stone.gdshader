// The portal's weathered stone, with moss on its tops (the model's vertex alpha marks the moss).
shader_type spatial;
#include "res://shaders/noise.gdshaderinc"
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	float n = mx_noise(wpos * 2.2) * 0.5 + 0.5;
	vec3 stone = mix(vec3(0.332, 0.305, 0.258), vec3(0.485, 0.445, 0.376), n);
	vec3 moss = mix(vec3(0.078, 0.195, 0.034), vec3(0.195, 0.381, 0.068), mx_noise(wpos * 4.0) * 0.5 + 0.5);
	ALBEDO = mix(stone * COLOR.rgb, moss, COLOR.a * 0.9);
	ROUGHNESS = 0.92;
}
