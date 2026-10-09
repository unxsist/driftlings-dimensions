// The circle of runes on the ground at each end of a rune path (path/runes.ts circleMat): a slowly
// turning spiral of cyan light, a ring of rune ticks and a bright rim; faint while its pair sleeps.
// Added to the picture.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

/** The mechanics' clock (Glimmer.Flow). */
uniform float flow = 0.0;
/** 0 asleep (unpowered) … 1 awake. */
uniform float awake = 1.0;

void fragment() {
	// (The ring's v runs along +z; three's along -z: flipped, so the spiral turns the same way.)
	vec2 p = (UV - 0.5) * 2.0;
	p.y = -p.y;
	float r = length(p), a = atan(p.y, p.x);
	float spin = flow * 0.9;
	float spiral = pow(sin(a * 3.0 + r * 9.0 - spin * 2.0) * 0.5 + 0.5, 4.0);
	float ticks = pow(sin(a * 22.0 + spin) * 0.5 + 0.5, 10.0) * clamp(1.0 - abs(r - 0.86) * 12.0, 0.0, 1.0);
	float rim = clamp(1.0 - abs(r - 0.95) * 18.0, 0.0, 1.0);
	// #a18cff → #8ff0ff, linear.
	ALBEDO = mix(vec3(0.356, 0.262, 1.0), vec3(0.275, 0.871, 1.0), spiral) * 2.2;
	float alpha = (spiral * 0.55 + ticks * 0.8 + rim * 0.6) * (awake * 0.94 + 0.06);
	// (Over 1: carried in the colour, as an unclamped blend would.)
	ALBEDO *= max(alpha, 1.0);
	ALPHA = min(alpha, 1.0);
}
