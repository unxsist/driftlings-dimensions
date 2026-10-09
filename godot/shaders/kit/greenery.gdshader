// The greenery (world/homestead.ts greeneryMaterial): the kit's leaf colours (vertex colours)
// drifting a little per plant, from sunny yellow-green to cool blue-green, a touch lighter or
// darker; `recolour` of it turned into the world's `tint` (by brightness: the caverns' teal ferns).
// Per instance: INSTANCE_CUSTOM = (hue, lit).
shader_type spatial;
uniform vec3 tint : source_color = vec3(1.0);
uniform float recolour = 0.0;
varying vec2 drift;
void vertex() {
	drift = INSTANCE_CUSTOM.xy;
}
void fragment() {
	vec3 drifted = COLOR.rgb * mix(vec3(1.18, 1.12, 0.76), vec3(0.86, 1.03, 1.02), drift.x) * drift.y;
	// Recoloured: the leaf's brightness (doubled, as greens are dim) in the world's colour.
	ALBEDO = recolour > 0.0 ? mix(drifted, tint * dot(drifted, vec3(0.3, 0.59, 0.11)) * 2.2, recolour) : drifted;
	ROUGHNESS = 0.95;
}
