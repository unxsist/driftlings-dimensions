// The greenery (world/homestead.ts greeneryMaterial): the kit's leaf colours (vertex colours)
// drifting a little per plant, from sunny yellow-green to cool blue-green, a touch lighter or
// darker. Per instance: INSTANCE_CUSTOM = (hue, lit).
shader_type spatial;
varying vec2 drift;
void vertex() {
	drift = INSTANCE_CUSTOM.xy;
}
void fragment() {
	ALBEDO = COLOR.rgb * mix(vec3(1.18, 1.12, 0.76), vec3(0.86, 1.03, 1.02), drift.x) * drift.y;
	ROUGHNESS = 0.95;
}
