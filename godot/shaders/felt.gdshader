// Felt (apps/game/src/v2/actors/felt.ts): very rough diffuse, fine fibre noise breaking up the
// colour, and a fuzzy rim that catches the light (what makes plush read as plush). Godot has no
// sheen lobe; its rim light stands in for three's sheen.
shader_type spatial;
#include "res://shaders/noise.gdshaderinc"
uniform vec3 tint : source_color = vec3(1.0);
uniform bool use_vertex_colour = false;
/** 0 … 1: how ghostly (a Driftling leaving through the home). */
uniform float fade = 1.0;
varying vec3 lpos;
void vertex() {
	lpos = VERTEX;
}
void fragment() {
	vec3 p = lpos * 90.0;
	float fibres = mx_noise(p) * 0.5 + mx_noise(p * 2.7) * 0.25;
	vec3 vc = use_vertex_colour ? COLOR.rgb : vec3(1.0);
	ALBEDO = tint * vc * (0.9 + fibres * 0.12);
	ROUGHNESS = 0.92;
	SPECULAR = 0.35;
	RIM = 0.6;
	RIM_TINT = 0.75;
	float ndv = abs(dot(normalize(NORMAL), normalize(VIEW)));
	float rim = pow(fade_between(1.0, 0.0, ndv), 2.5);
	// (Bright enough to lift a Driftling off busy grass and dark moss: it reads at any zoom.)
	EMISSION = mix(tint, vec3(1.0, 0.86, 0.69), 0.25) * rim * 0.2;
}
