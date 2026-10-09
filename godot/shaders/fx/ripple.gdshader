// Rings on the water round a Driftling in it (actors/ripples.ts): two rings spreading and fading
// from each, slowly; with reduced motion (`flow` 0) one ring holds still. One MultiMesh of flat
// quads, each instance's phase in INSTANCE_CUSTOM.x.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

global uniform float life_clock;
/** 1: the rings spread; 0: still. */
uniform float flow = 1.0;

varying float phase;

void vertex() {
	phase = INSTANCE_CUSTOM.x;
}

float ring(float r, float k) {
	// Where this ring is now (still: halfway out), and a soft band there fading as it spreads.
	float at = fract(life_clock * 0.55 + phase + k) * flow + 0.55 * (1.0 - flow);
	return (1.0 - smoothstep(0.0, 0.07, abs(r - (at * 0.8 + 0.2)))) * (1.0 - at);
}

void fragment() {
	float r = length(UV - 0.5) * 2.0;
	// #f4fbff, linear.
	ALBEDO = vec3(0.905, 0.965, 1.0);
	ALPHA = (ring(r, 0.0) + ring(r, 0.5) * flow) * 0.55;
}
