// Felt for every critter (apps/game/src/v2/world/critters/kit.ts): every kind baked into one mesh,
// its colours per vertex, each vertex told which joint moves it and round which pivot, so a whole
// herd of a kind is one MultiMesh and every kind is this one shader; nothing is skinned.
// Per vertex: CUSTOM0 = colour (rgb) and glow, CUSTOM1 = its joint's pivot and role (+32 when the
// instance's tint applies), CUSTOM2 = the joint it hangs on (ears on the head).
// Per instance (World/Critters/Herd.cs packs it): the origin is where it stands; the basis columns
// hold (scale, q.x, q.y), (q.z, q.w, head pitch), (head yaw, wing, legs); INSTANCE_CUSTOM = (tail
// wag, tail lift, aux, squash); COLOR = its tint (rgb) and glow.
shader_type spatial;
render_mode skip_vertex_transform;
#include "res://shaders/noise.gdshaderinc"

varying vec3 base;
varying float glow_k;
varying vec3 local;

vec3 rot_z(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }
vec3 rot_x(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
vec3 rot_y(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
float is_role(float role, float k) { return 1.0 - min(abs(role - k), 1.0); }

/**
 * A joint's angles (about x, y, z): the head nods (x) and turns (y); wings flap (z) and fold back
 * (y, by aux); legs swing (x, fore and aft opposite); the tail lifts (x) and wags (y); ears flop
 * outward (z, by aux).
 */
vec3 angles(float role, vec4 a, vec4 b) {
	float head = is_role(role, 1.0), wing = is_role(role, 2.0) - is_role(role, 3.0), legs = is_role(role, 5.0) - is_role(role, 4.0);
	float tail = is_role(role, 6.0), ears = is_role(role, 8.0) - is_role(role, 7.0);
	return vec3(a.x * head + a.w * legs + b.y * tail, a.y * head + b.z * wing + b.x * tail, a.z * wing + b.z * ears);
}

vec3 bend(vec3 p, vec3 a) { return rot_y(rot_x(rot_z(p, a.z), a.x), a.y); }

vec3 qrot(vec4 q, vec3 p) {
	vec3 t = cross(q.xyz, p) * 2.0;
	return p + t * q.w + cross(q.xyz, t);
}

void vertex() {
	local = VERTEX;
	mat4 m = MODEL_MATRIX;
	vec3 at = m[3].xyz;
	float scale = m[0].x;
	vec4 q = vec4(m[0].y, m[0].z, m[1].x, m[1].y);
	vec4 a = vec4(m[1].z, m[2].x, m[2].y, m[2].z);
	vec4 b = INSTANCE_CUSTOM;
	vec4 j1 = CUSTOM1, j2 = CUSTOM2;
	float tinted = step(31.5, j1.w);
	vec3 own = angles(j1.w - tinted * 32.0, a, b);
	vec3 up = angles(j2.w, a, b);
	vec3 p = bend(VERTEX - j1.xyz, own) + j1.xyz;
	p = bend(p - j2.xyz, up) + j2.xyz;
	vec3 n = bend(bend(NORMAL, own), up);
	// Squash and stretch about the feet (hops, breaths, croaks).
	float s = b.w;
	p *= vec3(1.0 - s * 0.45, 1.0 + s, 1.0 - s * 0.45);
	vec3 world = qrot(q, p * scale) + at;
	VERTEX = (VIEW_MATRIX * vec4(world, 1.0)).xyz;
	NORMAL = normalize((VIEW_MATRIX * vec4(qrot(q, n), 0.0)).xyz);
	base = CUSTOM0.rgb * mix(vec3(1.0), COLOR.rgb, tinted);
	glow_k = CUSTOM0.a * COLOR.a;
}

void fragment() {
	float fibres = mx_noise(local * 240.0) * 0.08 + 0.97;
	ALBEDO = base * fibres;
	ROUGHNESS = 0.88;
	// The fuzzy rim (felt catching the light), and the glowing bits, which bloom.
	float ndv = abs(dot(normalize(NORMAL), normalize(-VERTEX)));
	float rim = pow(fade_between(1.0, 0.0, ndv), 2.5) * 0.14;
	EMISSION = base * (glow_k * 2.6 + rim);
}
