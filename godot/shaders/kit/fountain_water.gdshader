// Fountains and pools (world/kitLife.ts `fountain_water`): steep sheets pour down in ropy white
// streaks, flat water ripples and glints, a little self-lit so it always reads clear and bright.
shader_type spatial;

#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
global uniform vec3 water_deep;
global uniform vec3 water_shallow;

varying vec3 wpos;
varying vec3 wnorm;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnorm = normalize(mat3(MODEL_MATRIX) * NORMAL);
}

void fragment() {
	vec3 p = wpos;
	float t = life_clock;
	float falling = fade_between(0.75, 0.35, abs(wnorm.y));
	float streaks = smoothstep(0.25, 0.8, mx_noise(vec3(p.x * 7.0, p.y * 1.6 + t * 2.6, p.z * 7.0)));
	float ripple = mx_noise(vec3(p.x * 2.2 + t * 0.25, t * 0.35, p.z * 2.2));
	float fine = mx_noise(vec3(p.x * 7.0 - t * 0.4, t * 0.6, p.z * 7.0));
	vec3 foam = vec3(0.92, 0.98, 1.0);
	vec3 body = mix(water_deep, water_shallow, clamp(ripple * 0.35 + 0.45 + falling * 0.3, 0.0, 1.0));
	float white = clamp(falling * (streaks * 0.65 + 0.25), 0.0, 1.0);
	ALBEDO = mix(body, foam, white);
	ROUGHNESS = mix(0.05, 0.45, white);
	float sparkle = pow(max(fine, 0.0), 9.0) * 14.0 * (1.0 - falling);
	EMISSION = body * 0.3 + vec3(1.0, 0.9, 0.7) * sparkle + foam * white * 0.25;
}
