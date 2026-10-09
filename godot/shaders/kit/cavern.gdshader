// The Crystal Caverns' kits, alive and cheap (apps/game/src/v2/world/cavernGlow.ts). Each part's
// material colour was moved into its vertex colours as the kit loaded (World/Kits.cs), so a handful
// of these serve the whole cave. COLOR.a is how strongly the vertex glows (a gem: its root-to-tip
// shading). `kind`: 1 gems glow from their tips, shimmer in slow waves, and now and then a whole
// facet catches the light; 2 soft glows breathe; 3 glow-worm beads twinkle; 4 flames flicker and
// lick; 5 lamps and windows waver (cavern_glow.gdshaderinc).
shader_type spatial;

#include "res://shaders/kit/cavern_glow.gdshaderinc"

global uniform float cavern_clock;
uniform int kind = 1;

varying vec3 wpos;
varying vec3 wnorm;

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
	ALBEDO = COLOR.rgb;
	ROUGHNESS = kind == 1 ? 0.25 : 0.6;
	EMISSION = cavern_emission(kind, COLOR.rgb, COLOR.a, wpos, wnorm, cavern_clock);
}
