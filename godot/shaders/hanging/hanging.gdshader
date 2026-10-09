// The solid kinds of hanging life (roots, ivy, crystal drips, shelf fungi, coral, shells).
shader_type spatial;
render_mode cull_disabled;
uniform int KIND = 0;
#include "res://shaders/hanging/hanging.gdshaderinc"

void fragment() {
	vec3 albedo, emission;
	float alpha;
	hanging_colour(albedo, emission, alpha);
	ALBEDO = albedo;
	EMISSION = emission;
	ROUGHNESS = KIND == 2 ? 0.25 : 0.85;
}
