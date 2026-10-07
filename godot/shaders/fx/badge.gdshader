// The link markers' felt badges (path/linkMarkers.ts): one atlas of every badge, each instance's
// cell in INSTANCE_CUSTOM.xy, with a little glow of its own so a badge still reads at dusk.
shader_type spatial;
render_mode cull_disabled;

uniform sampler2D atlas : source_color, filter_linear_mipmap_anisotropic;
uniform vec2 cell = vec2(0.125, 1.0);

varying vec2 offset;

void vertex() {
	offset = INSTANCE_CUSTOM.xy;
}

void fragment() {
	vec3 felt = texture(atlas, UV * cell + offset).rgb;
	ALBEDO = felt;
	ROUGHNESS = 0.95;
	EMISSION = felt * 0.22;
}
