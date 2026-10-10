// The one outfit material (actors/outfits.ts outfitMaterial): the felt look (fibre noise, a fuzzy
// rim) where the vertex says felt, polished brass and glass elsewhere, and glowing glass in the
// lamps, which breathe a little, each Driftling on its own beat. Per vertex: COLOR the part's
// colour (linear), UV (metalness, roughness), UV2 (glow, felt).
shader_type spatial;
// (The world's clock: it stands still with reduced motion.)
global uniform float life_clock;
#include "res://shaders/noise.gdshaderinc"

/** How strongly the lamps flicker (0 with reduced motion). */
uniform float flicker = 1.0;

varying vec3 lpos;
varying vec3 wpos;

void vertex() {
	lpos = VERTEX;
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 col = COLOR.rgb;
	float glow = UV2.x, felt = UV2.y;
	vec3 p = lpos * 90.0;
	float fibres = mx_noise(p) * 0.5 + mx_noise(p * 2.7) * 0.25;
	ALBEDO = col * mix(1.0, 0.9 + fibres * 0.12, felt);
	METALLIC = UV.x;
	ROUGHNESS = UV.y;
	// (Godot has no sheen lobe: its rim light stands in for it on the felt, as in felt.gdshader.)
	RIM = 0.6 * felt;
	RIM_TINT = 0.75;
	float ndv = abs(dot(normalize(NORMAL), normalize(VIEW)));
	float rim = pow(fade_between(1.0, 0.0, ndv), 2.5);
	float pulse = 1.0 + sin(life_clock * 2.6 + wpos.x * 1.7 + wpos.z * 1.3) * 0.06 * flicker;
	EMISSION = col * glow * pulse + mix(col, vec3(1.0, 0.93, 0.85), 0.35) * rim * 0.12 * felt;
}
