// The Crystal Caverns' kits, alive and cheap (apps/game/src/v2/world/cavernGlow.ts). Each part's
// material colour was moved into its vertex colours as the kit loaded (World/Kits.cs), so a handful
// of these serve the whole cave. COLOR.a is how strongly the vertex glows (a gem: its root-to-tip
// shading). `kind`: 1 gems glow from their tips, shimmer in slow waves, and now and then a whole
// facet catches the light; 2 soft glows breathe; 3 glow-worm beads twinkle; 4 flames flicker and
// lick; 5 lamps and windows waver.
shader_type spatial;

global uniform float cavern_clock;
uniform int kind = 1;
/** How bright the glows are (× the vertex colour × its glow strength). */
const float GLOW = 2.2;

varying vec3 wpos;
varying vec3 wnorm;

float wave(vec3 p, float k) { return dot(p, vec3(0.9, 0.6, 1.3) * k); }

void vertex() {
	float t = cavern_clock;
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	if (kind == 4) {
		// Each flame sways and stretches by its height over the fire's base (the part's origin).
		float h = max(w.y - MODEL_MATRIX[3].y, 0.0);
		vec3 lick = vec3(sin(t * 5.1 + h * 5.0) * 0.06, sin(t * 9.7) * 0.07 + cos(t * 4.3) * 0.05, cos(t * 4.4 + h * 4.0) * 0.05) * h;
		VERTEX += inverse(mat3(MODEL_MATRIX)) * lick;
		w += lick;
	}
	wpos = w;
	wnorm = normalize(mat3(MODEL_MATRIX) * NORMAL);
}

void fragment() {
	float t = cavern_clock;
	vec3 vc = COLOR.rgb;
	float a = COLOR.a;
	vec3 glow = vc * GLOW;
	ALBEDO = vc;
	ROUGHNESS = kind == 1 ? 0.25 : 0.6;
	if (kind == 1) {
		float tip = (a * 0.8 + 0.12) * 0.45;
		float shimmer = sin(t * 1.3 + wave(wpos, 1.0)) * 0.12 + 0.94;
		float spark = pow(max(sin(t * 1.9 + dot(wnorm, vec3(5.3, 3.1, 4.4))), 0.0), 40.0) * 0.5;
		EMISSION = glow * (tip * shimmer + spark);
	} else if (kind == 2) {
		EMISSION = glow * a * (sin(t * 0.9 + wave(wpos, 0.7)) * 0.18 + 0.9);
	} else if (kind == 3) {
		EMISSION = glow * a * (sin(t * 2.1 + wpos.y * 3.1 + wpos.x * 7.3 + wpos.z * 5.7) * 0.4 + 0.85);
	} else if (kind == 4) {
		EMISSION = glow * a * (sin(t * 13.0 + wpos.y * 6.0) * 0.14 + sin(t * 7.3 + wpos.x * 9.0) * 0.1 + 0.95);
	} else {
		EMISSION = glow * a * (sin(t * 7.1 + wave(wpos, 2.0)) * 0.06 + sin(t * 13.7) * 0.04 + 0.96);
	}
}
