// How the Crystal Caverns' kit parts glow (apps/game/src/v2/world/cavernGlow.ts), shared by the
// still parts (cavern.gdshader) and those that move or hide (cavern_moved.gdshader). COLOR.a is how
// strongly a vertex glows (a gem: its root-to-tip shading). `kind`: 1 gems glow from their tips,
// shimmer in slow waves, and now and then a whole facet catches the light; 2 soft glows breathe;
// 3 glow-worm beads twinkle; 4 flames flicker; 5 lamps and windows waver.

/** How bright the glows are (× the vertex colour × its glow strength). */
const float CAVERN_GLOW = 2.2;

float cavern_wave(vec3 p, float k) { return dot(p, vec3(0.9, 0.6, 1.3) * k); }

vec3 cavern_emission(int kind, vec3 vc, float a, vec3 wpos, vec3 wnorm, float t) {
	vec3 glow = vc * CAVERN_GLOW;
	if (kind == 1) {
		float tip = (a * 0.8 + 0.12) * 0.45;
		float shimmer = sin(t * 1.3 + cavern_wave(wpos, 1.0)) * 0.12 + 0.94;
		float spark = pow(max(sin(t * 1.9 + dot(wnorm, vec3(5.3, 3.1, 4.4))), 0.0), 40.0) * 0.5;
		return glow * (tip * shimmer + spark);
	} else if (kind == 2) {
		return glow * a * (sin(t * 0.9 + cavern_wave(wpos, 0.7)) * 0.18 + 0.9);
	} else if (kind == 3) {
		return glow * a * (sin(t * 2.1 + wpos.y * 3.1 + wpos.x * 7.3 + wpos.z * 5.7) * 0.4 + 0.85);
	} else if (kind == 4) {
		return glow * a * (sin(t * 13.0 + wpos.y * 6.0) * 0.14 + sin(t * 7.3 + wpos.x * 9.0) * 0.1 + 0.95);
	}
	return glow * a * (sin(t * 7.1 + cavern_wave(wpos, 2.0)) * 0.06 + sin(t * 13.7) * 0.04 + 0.96);
}
