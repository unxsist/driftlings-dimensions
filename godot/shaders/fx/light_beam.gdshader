// Light beams (path/lightBeams.ts): a soft tube along every lit lane, one MultiMesh. A bright warm
// core fading to a lilac fringe, bands of brighter light running away from the source, a fine
// glitter, and only the stretch the light has reached so far, with a bright head while it runs.
// Per instance (INSTANCE_CUSTOM): glow 0…1, how far its light has run 0…1, direction ±1, halo 0|1;
// its length is the instance's y scale. Added to the picture.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back, shadows_disabled, fog_disabled;

/** The mechanics' clock (Glimmer.Flow). */
uniform float flow = 0.0;

varying float along;
varying vec4 beam;
varying float len;

void vertex() {
	along = VERTEX.y;
	beam = INSTANCE_CUSTOM;
	len = length(MODEL_MATRIX[1].xyz);
}

void fragment() {
	float glow = beam.x, run = beam.y, dir = beam.z, halo = beam.w;
	// How far along from the source end (0 at the source, 1 at the far point).
	float t = dir < 0.0 ? 1.0 - along : along;
	// The edge-on fade of a tube: bright where we look through its middle, nothing at its rim.
	float facing = abs(dot(normalize(NORMAL), normalize(VIEW)));
	float core = mix(pow(facing, 2.2), pow(facing, 2.4) * 0.22, halo);
	float reached = 1.0 - smoothstep(run, run + 0.05, t);
	float head = max(0.0, 1.0 - abs(t - run) * len * 1.8) * clamp((1.0 - run) * 12.0, 0.0, 1.0) * (1.0 - halo);
	float ph = t * len;
	float bands = sin(ph * 2.1 - flow * 3.2) * 0.18 + 0.82;
	float glitter = pow(sin(ph * 9.0 - flow * 6.0 + sin(ph * 2.3) * 2.0) * 0.5 + 0.5, 14.0) * 0.5;
	// #b98cff → #ffb85c, and #ffe2b0 in the very middle (linear).
	vec3 warm = mix(vec3(0.485, 0.262, 1.0), vec3(1.0, 0.479, 0.107), pow(facing, 0.8));
	float a = max(0.0, (core * (bands + glitter) * reached + head) * glow);
	// (Over 1 where the head runs: carried in the colour, as an unclamped blend would.)
	ALBEDO = mix(warm, vec3(1.0, 0.761, 0.431), pow(facing, 6.0) * (1.0 - halo)) * 2.6 * max(a, 1.0);
	ALPHA = min(a, 1.0);
}
