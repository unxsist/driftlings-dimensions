// The galaxy's cloud sea (apps/game/src/v2/galaxy/atmosphere.ts cloudSea): soft billows drifting
// over a spiral galaxy that glows up through the gaps between the clouds, round the middle of the
// worlds; far off, the sea melts into the horizon.
shader_type spatial;
render_mode unshaded, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
uniform vec3 sea0 : source_color;
uniform vec3 sea1 : source_color;
uniform vec3 sea2 : source_color;
uniform vec3 sky0 : source_color;
uniform vec3 sky3 : source_color;
uniform vec2 centre = vec2(-3.0, -16.0);
uniform float nebula_k = 0.9;
const vec3 NEB0 = vec3(0.4342, 0.1620, 1.0);
const vec3 NEB1 = vec3(1.0, 0.1441, 0.6867);
const vec3 NEB2 = vec3(0.1022, 0.7454, 1.0);
varying vec3 wpos;

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float clock = life_clock;
	vec2 w = wpos.xz;
	vec2 p = w * 0.012 + vec2(clock * 0.006, clock * 0.003);
	float n1 = mx_fractal(vec3(p.x, p.y, clock * 0.01), 4, 2.0, 0.5);
	float n2 = mx_fractal(vec3(p.x * 2.5, p.y * 2.5, 3.0), 3, 2.0, 0.5);
	float dist = length(w) / 700.0;
	vec3 base = mix(mix(sea0, sea1, smoothstep(-0.3, 0.4, n1)), sea2, smoothstep(0.1, 0.9, n2 + dist));
	float tops = smoothstep(0.05, 0.55, n1);
	vec3 clouds = base * (0.74 + tops * 0.3);
	float rot = clock * 0.01;
	vec2 g0 = (w - centre) / 78.0;
	vec2 g = vec2(g0.x * cos(rot) - g0.y * sin(rot), g0.x * sin(rot) + g0.y * cos(rot));
	float r = length(g), a = atan(g.y, g.x);
	float arms = pow(sin(a * 2.0 - log(r + 0.02) * 3.6) * 0.5 + 0.5, 3.5);
	float disc = fade_between(1.25, 0.0, r);
	float core = pow(fade_between(0.35, 0.0, r), 2.0);
	float dust = mx_fractal(vec3(g * 5.0, 2.7), 3, 2.0, 0.5) * 0.3 + 0.75;
	float specks = smoothstep(0.7, 0.88, mx_noise(vec3(w * 0.9, 0.5))) * (disc * arms * 1.4 + 0.12);
	vec3 glow_col = mix(NEB0, NEB1, smoothstep(0.35, 0.7, dust));
	vec3 galaxy = glow_col * arms * dust * disc * 1.5 + mix(NEB2, vec3(1.0), 0.4) * core * 1.3 + vec3(specks);
	float gap = max(fade_between(0.15, -0.45, n1), fade_between(0.95, 0.25, r) * fade_between(0.35, -0.2, n1 - 0.15));
	vec3 sea = mix(clouds, clouds * 0.35 + sky3 * 0.3, gap * min(1.0, nebula_k) * 0.75) + galaxy * (gap * 0.85 + 0.12) * nebula_k;
	ALBEDO = mix(sea, sky0, smoothstep(0.5, 1.6, dist));
}
