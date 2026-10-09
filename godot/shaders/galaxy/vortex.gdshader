// The violet vortex behind the mystery castle (apps/game/src/v2/galaxy/galaxy.ts): spiral arms
// turning slowly, bright at the eye, fading out at the rim. It writes no depth and glows through the
// haze, drawn after the clouds.
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, fog_disabled;
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;

vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }

void fragment() {
	vec2 q = (UV - 0.5) * 2.0;
	float rr = length(q), ang = atan(q.y, q.x);
	float arms = sin(ang * 3.0 + rr * 9.0 - life_clock * 0.6) * 0.5 + 0.5;
	float fall = fade_between(1.0, 0.15, rr) * smoothstep(0.02, 0.25, rr);
	vec3 c = mix(mix(lin(vec3(0.141, 0.078, 0.275)), lin(vec3(0.69, 0.439, 1.0)), pow(arms, 2.0)), lin(vec3(0.353, 0.878, 1.0)), pow(arms, 6.0));
	ALBEDO = c * (1.0 + fade_between(0.3, 0.0, rr) * 1.5);
	ALPHA = clamp(fall * (arms * 0.45 + 0.4), 0.0, 1.0);
}
