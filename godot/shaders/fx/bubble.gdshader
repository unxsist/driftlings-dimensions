// The soap bubble a Driftling drifts down from the portal in (world/portals.ts bubbleMaterial):
// a fake thin film, hue bands drifting over it, strongest at the rim. Added to the picture.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back, shadows_disabled;

global uniform float life_clock;

varying vec3 local_n;

void vertex() {
	local_n = normalize(VERTEX);
}

void fragment() {
	float film = sin(local_n.y * 9.0 + local_n.x * 5.0 + life_clock * 1.4);
	float rim = pow(1.0 - abs(NORMAL.z), 1.5);
	ALBEDO = mix(vec3(0.6, 0.85, 1.0), vec3(1.0, 0.7, 0.95), film * 0.5 + 0.5) + vec3(0.3);
	ALPHA = rim * 0.55 + 0.06;
}
