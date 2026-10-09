// The galaxy's glowing motes, animated on the GPU (apps/game/src/v2/galaxy/atmosphere.ts motes):
// fireflies wandering, sparks rising and falling, sparkles, slow cloud puffs drifting, the comet
// ring orbiting, shooting stars. Per instance (src/Galaxy/Motes.cs): the origin is its place
// (or, for the orbit, angle/radius/height), basis column 0 its (size, phase, speed), column 1 its
// (random, order along a trail, 0); COLOR its colour and alpha.
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
/** 0 wander, 1 rise, 2 fall, 3 sparkle, 4 drift, 5 orbit, 6 meteor, 7 smoke. */
uniform int motion = 0;
uniform float speed = 1.0;
uniform float amp = 1.0;
uniform bool flare = false;
uniform float meteor_seed = 0.0;
/** The orbit's middle and its tilt about z (its node stays at the origin: the numbers are angles). */
uniform vec3 orbit_centre = vec3(0.0);
uniform float orbit_tilt = 0.0;
varying vec2 q;
varying float life;
varying vec4 col;

void vertex() {
	mat4 m = MODEL_MATRIX;
	vec3 p = m[3].xyz;
	float size = m[0].x, ph = m[0].y, rate = m[0].z, order = m[1].y;
	float clock = life_clock;
	float t = clock * rate * speed + ph;
	vec3 pos = p;
	life = 1.0;
	if (motion == 0) {
		pos = p + vec3(sin(t * 0.7) * amp, sin(t * 0.9 + 1.3) * amp * 0.5, cos(t * 0.55) * amp);
		life = sin(t * 2.3) * 0.35 + 0.65;
	} else if (motion == 1 || motion == 2) {
		float k = fract(t * 0.05);
		pos = p + vec3(sin(t * 0.8) * 0.4, k * (motion == 1 ? amp : -amp), cos(t * 0.6) * 0.4);
		life = sin(k * PI);
	} else if (motion == 3) {
		pos = p + vec3(sin(t * 0.3) * amp * 0.3, sin(t * 0.4) * amp * 0.3, 0.0);
		life = pow(sin(t * 1.6) * 0.5 + 0.5, 4.0) * 0.85 + 0.15;
		size *= life * 0.6 + 0.6;
	} else if (motion == 4) {
		pos = p + vec3(sin(t * 0.12) * amp, sin(t * 0.2) * amp * 0.15, cos(t * 0.09) * amp * 0.4);
		life = sin(t * 0.5) * 0.25 + 0.75;
	} else if (motion == 5) {
		// p = (angle, radius, height): round a tilted ellipse; a bright comet head sweeps round.
		float ang = p.x + clock * speed * 0.03;
		pos = vec3(cos(ang) * p.y, p.z + sin(ang) * p.y * 0.14, sin(ang) * p.y * 0.62);
		float ct = cos(orbit_tilt), st = sin(orbit_tilt);
		pos = orbit_centre + vec3(pos.x * ct - pos.y * st, pos.x * st + pos.y * ct, pos.z);
		float head = clock * speed * 0.11;
		float rel = fract((p.x - head) / (PI * 2.0));
		life = (pow(1.0 - rel, 10.0) * 1.6 + 0.12) * (sin(t * 3.0) * 0.25 + 0.75);
		size *= pow(1.0 - rel, 6.0) * 1.6 + 0.6;
	} else if (motion == 6) {
		float P0 = clock / 7.0 + meteor_seed;
		float cyc = floor(P0), k = fract(P0);
		vec3 start = vec3(fract(sin(cyc * 13.9898 + 7.1) * 43758.5453) * 700.0 - 350.0, fract(sin(cyc * 14.9898 + 14.2) * 43758.5453) * 160.0 + 260.0, fract(sin(cyc * 15.9898 + 21.3) * 43758.5453) * -300.0 - 500.0);
		vec3 dir = normalize(vec3(fract(sin(cyc * 16.9898 + 28.4) * 43758.5453) * 2.0 - 1.0, -0.45, 0.25));
		vec3 head = start + dir * k * 3200.0;
		pos = head - dir * order * 70.0;
		float on = fade_between(0.16, 0.12, k) * smoothstep(0.0, 0.02, k);
		life = pow(1.0 - order, 2.0) * on;
		size *= 1.0 - order * 0.7;
	} else {
		// Puffs in turn up from one spot (a chimney): rising, swelling, leaning, thinning away.
		float k = fract(clock * speed * 0.085 + order);
		pos = p + vec3(k * amp * 0.45 + sin(k * 5.0 + ph) * k * 0.25, k * amp, k * amp * 0.12 + cos(k * 4.0 + ph) * k * 0.2);
		size *= k * 2.4 + 0.5;
		life = sin(pow(min(k, 0.999), 0.6) * PI) * (1.0 - k * 0.3);
	}
	// (Nodes only ever move, never turn: the instances' numbers are places, plus the node's offset.)
	vec3 view = (VIEW_MATRIX * vec4(pos, 1.0)).xyz;
	VERTEX = view + vec3(VERTEX.xy * size, 0.0);
	q = UV * 2.0 - 1.0;
	col = COLOR;
}

void fragment() {
	float d = length(q);
	float shape = pow(fade_between(1.0, 0.0, d), 2.4);
	if (flare) {
		float cross_k = fade_between(0.09, 0.0, abs(q.x)) * fade_between(1.0, 0.0, abs(q.y)) + fade_between(0.09, 0.0, abs(q.y)) * fade_between(1.0, 0.0, abs(q.x));
		shape += cross_k * 0.7 * life;
	}
	float a = clamp(col.a * shape * life, 0.0, 1.0);
	// Glows are pushed bright (they bloom) and add up; soft puffs keep their colour.
#ifdef ADDITIVE
	ALBEDO = col.rgb * 1.6 * a;
#else
	ALBEDO = col.rgb;
	ALPHA = a;
#endif
}
