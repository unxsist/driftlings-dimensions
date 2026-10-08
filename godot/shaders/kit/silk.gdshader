// Thin cloth (banners, pennants, prayer flags, swags: world/kitLife.ts `silk`) in the vertex
// colour, both sides, fluttering along its normal in waves that run from where it's tied on
// (COLOR.a 1) out to its free edge (COLOR.a 0).
shader_type spatial;
render_mode cull_disabled;

global uniform float life_clock;
uniform vec3 base_color : source_color = vec3(1.0);
uniform float roughness = 0.8;
/** How far the free edge flutters (world units). */
const float FLUTTER = 0.11;

void vertex() {
	float free_k = 1.0 - COLOR.a;
	vec3 p = VERTEX;
	float t = life_clock;
	float ph = p.x * 1.3 + p.z * 1.1 + p.y * 0.6;
	float wave = sin(t * 4.6 + ph - free_k * 6.0) * 0.6 + sin(t * 7.3 + ph * 1.7 - free_k * 10.0) * 0.25 + sin(t * 0.9 + ph * 0.4) * 0.35;
	VERTEX += NORMAL * wave * pow(free_k, 1.2) * FLUTTER;
}

void fragment() {
	ALBEDO = COLOR.rgb * base_color;
	ROUGHNESS = roughness;
}
