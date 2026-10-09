// The galaxy's sky (apps/game/src/v2/galaxy/atmosphere.ts skyDome): a gradient from the warm
// horizon up to the deep zenith, a tilted spiral galaxy behind the worlds (the logo's swirl), soft
// nebula clouds in the upper sky and star dust in the arms. The sky's colours drift with the slow
// day (Galaxy.cs); everything turns on the life clock.
shader_type sky;
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
uniform vec3 sky0 : source_color = vec3(1.0, 0.72, 0.54);
uniform vec3 sky1 : source_color = vec3(0.96, 0.55, 0.73);
uniform vec3 sky2 : source_color = vec3(0.6, 0.47, 0.94);
uniform vec3 sky3 : source_color = vec3(0.18, 0.13, 0.5);
uniform float nebula_k = 0.9;
/** The sky light (ambient): its two tones (sky over ground), lit by the sun's day. */
uniform vec3 hemi_sky = vec3(0.3);
uniform vec3 hemi_ground = vec3(0.1);

const vec3 NEB0 = vec3(0.4342, 0.1620, 1.0);
const vec3 NEB1 = vec3(1.0, 0.1441, 0.6867);
const vec3 NEB2 = vec3(0.1022, 0.7454, 1.0);

vec3 colour(vec3 d) {
	float h = d.y;
	vec3 sky = mix(sky0, sky1, smoothstep(-0.08, 0.14, h));
	sky = mix(sky, sky2, smoothstep(0.1, 0.4, h));
	sky = mix(sky, sky3, smoothstep(0.35, 0.9, h));
	// The spiral galaxy: gnomonic projection round its axis, seen at a slant.
	vec3 G = normalize(vec3(0.18, 0.3, -1.0));
	vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), G));
	vec3 B = normalize(cross(G, T));
	float facing = dot(d, G);
	vec2 q0 = vec2(dot(d, T), dot(d, B)) / max(facing, 0.05);
	float rot = life_clock * 0.012;
	vec2 q = vec2(q0.x * cos(rot) - q0.y * sin(rot), q0.x * sin(rot) + q0.y * cos(rot)) * vec2(1.0, 1.9);
	float r = length(q), a = atan(q.y, q.x);
	float arms = pow(sin(a * 2.0 - log(r + 0.02) * 4.2) * 0.5 + 0.5, 2.5);
	float disc = fade_between(0.75, 0.0, r) * smoothstep(0.0, 0.3, facing);
	float dust = mx_fractal(vec3(q * 6.0, 1.3), 4, 2.0, 0.5) * 0.5 + 0.5;
	float core = pow(fade_between(0.22, 0.0, r), 2.0);
	vec3 arm_col = mix(NEB0, NEB1, smoothstep(0.3, 0.7, dust));
	vec3 galaxy = arm_col * arms * dust * disc * 1.4 + mix(NEB2, vec3(1.0), 0.5) * core * 1.6 + NEB2 * disc * 0.25;
	// Star dust inside the arms.
	float specks = smoothstep(0.72, 0.9, mx_noise(d * 420.0)) * (disc * arms + 0.05) * 1.5;
	// Nebula clouds elsewhere in the upper sky, drifting very slowly.
	float nb = mx_fractal(d * 2.4 + vec3(life_clock * 0.002, 0.0, 0.0), 4, 2.0, 0.55);
	float nb2 = mx_fractal(d * 5.0 + 7.1, 3, 2.0, 0.5);
	float upper = smoothstep(0.02, 0.35, h);
	vec3 nebula = mix(NEB0, NEB2, smoothstep(-0.3, 0.4, nb2)) * smoothstep(0.05, 0.6, nb) * upper * 0.55;
	return sky + (galaxy + nebula + vec3(specks)) * nebula_k;
}

#include "res://shaders/galaxy/sea.gdshaderinc"

void sky() {
	vec3 d = normalize(EYEDIR);
	if (AT_CUBEMAP_PASS) COLOR = mix(hemi_ground, hemi_sky, d.y * 0.5 + 0.5);
	else if (d.y < -1e-4 && POSITION.y > sea_level) {
		float t = (sea_level - POSITION.y) / d.y;
		COLOR = sea_at(POSITION.xz + d.xz * t);
	} else COLOR = colour(d);
}
