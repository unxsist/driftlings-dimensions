// MaterialX noise, as three.js's TSL uses it (mx_noise_float, mx_fractal_noise_float,
// mx_worley_noise_vec2): the same hash (Bob Jenkins' lookup3), gradients and fade, so the
// patterns match the web build's.

uint mx_rotl32(uint x, int k) {
	return (x << uint(k)) | (x >> uint(32 - k));
}

uint mx_bjfinal(uint a, uint b, uint c) {
	c ^= b; c -= mx_rotl32(b, 14);
	a ^= c; a -= mx_rotl32(c, 11);
	b ^= a; b -= mx_rotl32(a, 25);
	c ^= b; c -= mx_rotl32(b, 16);
	a ^= c; a -= mx_rotl32(c, 4);
	b ^= a; b -= mx_rotl32(a, 14);
	c ^= b; c -= mx_rotl32(b, 24);
	return c;
}

uint mx_hash_int3(int x, int y, int z) {
	uint s = 0xdeadbeefu + (3u << 2u) + 13u;
	return mx_bjfinal(s + uint(x), s + uint(y), s + uint(z));
}

uint mx_hash_int4(int x, int y, int z, int xx) {
	uint s = 0xdeadbeefu + (4u << 2u) + 13u;
	uint a = s + uint(x);
	uint b = s + uint(y);
	uint c = s + uint(z);
	// bjmix
	a -= c; a ^= mx_rotl32(c, 4); c += b;
	b -= a; b ^= mx_rotl32(a, 6); a += c;
	c -= b; c ^= mx_rotl32(b, 8); b += a;
	a -= c; a ^= mx_rotl32(c, 16); c += b;
	b -= a; b ^= mx_rotl32(a, 19); a += c;
	c -= b; c ^= mx_rotl32(b, 4); b += a;
	a += uint(xx);
	return mx_bjfinal(a, b, c);
}

float mx_gradient(uint hash, float x, float y, float z) {
	uint h = hash & 15u;
	float u = h < 8u ? x : y;
	float v = h < 4u ? y : ((h == 12u || h == 14u) ? x : z);
	return ((h & 1u) != 0u ? -u : u) + ((h & 2u) != 0u ? -v : v);
}

float mx_fade(float t) {
	return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

/** Perlin noise, about -1 … 1. */
float mx_noise(vec3 p) {
	vec3 fl = floor(p);
	int X = int(fl.x), Y = int(fl.y), Z = int(fl.z);
	vec3 f = p - fl;
	float u = mx_fade(f.x), v = mx_fade(f.y), w = mx_fade(f.z);
	float a0 = mx_gradient(mx_hash_int3(X, Y, Z), f.x, f.y, f.z);
	float a1 = mx_gradient(mx_hash_int3(X + 1, Y, Z), f.x - 1.0, f.y, f.z);
	float a2 = mx_gradient(mx_hash_int3(X, Y + 1, Z), f.x, f.y - 1.0, f.z);
	float a3 = mx_gradient(mx_hash_int3(X + 1, Y + 1, Z), f.x - 1.0, f.y - 1.0, f.z);
	float a4 = mx_gradient(mx_hash_int3(X, Y, Z + 1), f.x, f.y, f.z - 1.0);
	float a5 = mx_gradient(mx_hash_int3(X + 1, Y, Z + 1), f.x - 1.0, f.y, f.z - 1.0);
	float a6 = mx_gradient(mx_hash_int3(X, Y + 1, Z + 1), f.x, f.y - 1.0, f.z - 1.0);
	float a7 = mx_gradient(mx_hash_int3(X + 1, Y + 1, Z + 1), f.x - 1.0, f.y - 1.0, f.z - 1.0);
	float r = mix(mix(mix(a0, a1, u), mix(a2, a3, u), v), mix(mix(a4, a5, u), mix(a6, a7, u), v), w);
	return 0.982 * r;
}

/** Octaves of Perlin noise (MaterialX's fractal noise). */
float mx_fractal(vec3 p, int octaves, float lacunarity, float diminish) {
	float r = 0.0, a = 1.0;
	for (int i = 0; i < octaves; i++) {
		r += a * mx_noise(p);
		a *= diminish;
		p *= lacunarity;
	}
	return r;
}

vec3 mx_cell_vec3(ivec3 c) {
	return vec3(
		float(mx_hash_int4(c.x, c.y, c.z, 0) & 0xffffu),
		float(mx_hash_int4(c.x, c.y, c.z, 1) & 0xffffu),
		float(mx_hash_int4(c.x, c.y, c.z, 2) & 0xffffu)) / 65535.0;
}

/** Worley noise: the distances to the nearest and second-nearest cell points (jitter 1). */
vec2 mx_worley2(vec3 p) {
	vec3 fl = floor(p);
	ivec3 c = ivec3(fl);
	vec3 f = p - fl;
	float d1 = 1e6, d2 = 1e6;
	for (int x = -1; x <= 1; x++)
		for (int y = -1; y <= 1; y++)
			for (int z = -1; z <= 1; z++) {
				ivec3 o = ivec3(x, y, z);
				vec3 q = vec3(o) + mx_cell_vec3(c + o) - f;
				float d = length(q);
				if (d < d1) {
					d2 = d1;
					d1 = d;
				} else if (d < d2) {
					d2 = d;
				}
			}
	return vec2(d1, d2);
}

/** A falloff from `a` to `b` that's safe with reversed edges (gfx/tslUtil.ts's fade). */
float fade_between(float a, float b, float x) {
	float t = clamp((x - a) / (b - a), 0.0, 1.0);
	return t * t * (3.0 - 2.0 * t);
}
