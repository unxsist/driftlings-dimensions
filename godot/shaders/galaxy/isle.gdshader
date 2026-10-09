// A galaxy island's rock and turf (apps/game/src/v2/galaxy/galaxy.ts isleMaterial): the world's
// rock colour in soft strata, its top colour where the kit's vertex alpha says turf, under the
// kit's baked shading. The world's islands bob together on its swell (their node moves).
shader_type spatial;
uniform vec3 rock : source_color;
uniform vec3 top : source_color;
varying float strata;

void vertex() {
	strata = sin(VERTEX.y * 5.0) * 0.06 + 1.0;
}

void fragment() {
	ALBEDO = mix(rock * strata, top, COLOR.a) * (COLOR.rgb * 0.6 + 0.4);
	ROUGHNESS = 0.95;
}
