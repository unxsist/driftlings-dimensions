// The cumulus shapes atlas (apps/game/src/v2/world/billows.ts bakeBillows), baked once into a
// texture: 4 × 4 tiles, each a dozen overlapping spheres seen face on, in rows over a flat soft
// base, with frayed edges and a cauliflower texture. Per texel: r = density, g/b = the surface's
// facing (x, y, packed), a = how thick the cloud is there. Rows run from the texture's top; within
// a tile, q.y is up.
shader_type canvas_item;
render_mode blend_disabled;
#include "res://shaders/noise.gdshaderinc"

const int LUMPS = 12;
/** Each tile's lumps: x, y (in the tile, -1 … 1), radius. */
uniform vec4 lumps[192];

void fragment() {
	vec2 cell = UV * 4.0;
	vec2 tile = floor(cell);
	vec2 f = fract(cell);
	vec2 q = vec2(f.x * 2.0 - 1.0, 1.0 - f.y * 2.0);
	int id = int(tile.x + tile.y * 4.0);
	float seed = float(id) * 1.37;
	// Frayed, fluffy edges: the lookup point wobbles a little.
	vec2 warp = vec2(mx_fractal(vec3(q * 3.2, seed), 3, 2.0, 0.5), mx_fractal(vec3(q * 3.2 + 5.2, seed), 3, 2.0, 0.5)) * 0.075;
	vec2 p = q + warp;
	float hb = 0.0;
	vec2 nb = vec2(0.0, 1.0);
	for (int k = 0; k < LUMPS; k++) {
		vec4 c = lumps[id * LUMPS + k];
		vec2 d = p - c.xy;
		float h = sqrt(max(c.z * c.z - dot(d, d), 0.0)) / c.z;
		if (h > hb) {
			hb = h;
			nb = d / c.z;
		}
	}
	// A cauliflower texture on the lumps, and the flat base, softly frayed.
	float bumps = mx_fractal(vec3(p * 13.0, seed + 3.0), 2, 2.0, 0.5) * 0.16;
	float base = smoothstep(-0.78, -0.42, p.y + warp.y * 2.0);
	float dens = smoothstep(0.0, 0.6, hb + bumps * hb) * base;
	COLOR = vec4(dens, clamp(nb.x + bumps, -1.0, 1.0) * 0.5 + 0.5, clamp(nb.y + bumps, -1.0, 1.0) * 0.5 + 0.5, hb);
}
