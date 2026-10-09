// Trickles of water falling from the island's belly (see hanging.gdshaderinc).
shader_type spatial;
render_mode cull_disabled, depth_draw_never, shadows_disabled;
const int KIND = 6;
#include "res://shaders/hanging/hanging.gdshaderinc"

void fragment() {
	vec3 albedo, emission;
	float alpha;
	hanging_colour(albedo, emission, alpha);
	ALBEDO = albedo;
	EMISSION = emission;
	ALPHA = alpha;
	ROUGHNESS = 0.25;
}
