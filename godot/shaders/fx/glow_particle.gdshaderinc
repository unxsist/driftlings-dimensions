// Camera-facing soft glows (apps/game/src/v2/world/particles.ts GlowParticles): one MultiMesh of
// quads, each instance's origin its centre and its basis's scale its size, its colour (HDR, so
// the bloom picks it up) the instance colour.
uniform float intensity = 1.0;

void vertex() {
	float size = length(MODEL_MATRIX[0].xyz);
	vec4 centre = MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0);
	centre.xy += VERTEX.xy * size;
	POSITION = PROJECTION_MATRIX * centre;
}

void fragment() {
	float d = length(UV - 0.5) * 2.0;
	float core = pow(1.0 - smoothstep(0.0, 1.0, d), 2.2);
	ALBEDO = COLOR.rgb * intensity;
	ALPHA = COLOR.a * core;
}
