// A fuse's spark (a bomber's bomb): a hot little ball, bright enough for the bloom to flare it.
shader_type spatial;
render_mode unshaded, shadows_disabled, fog_disabled;

void fragment() {
	ALBEDO = vec3(1.0, 0.62, 0.2) * 4.0;
}
