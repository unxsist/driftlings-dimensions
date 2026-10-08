// The kits' living felt (apps/game/src/v2/world/kitLife.ts): parts carry their colours in COLOR,
// so one material serves a whole kit of colours. `kind` 0 is felt, 1 felt that glows softly in its
// own colour (vsoft), 2 glow in the vertex colour (vglow). The glows breathe in a wave that rolls
// across the island. Both sway where COLOR.a is below 1 (lantern bottoms, moss strands, flower
// heads). A night world moonlights the felt (`moonlit`); the glow keeps its colour.
shader_type spatial;

global uniform float life_clock;
global uniform float glow_level;
global uniform float soft_level;
global uniform float moonlit;

uniform vec3 base_color : source_color = vec3(1.0);
uniform int kind = 0;
uniform float roughness = 0.9;
uniform float metallic = 0.0;

const vec3 MOON_TINT = vec3(0.93, 0.94, 1.12);
/** How far a vertex of full sway weight moves (world units). */
const float SWAY = 0.075;

varying vec3 wpos;

void vertex() {
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float t = life_clock;
	// Two slow sines per axis, out of step from place to place.
	float ph = w.x * 0.53 + w.z * 0.37;
	float sx = sin(t * 1.6 + ph) * 0.65 + sin(t * 0.71 + ph * 1.9) * 0.35;
	float sz = sin(t * 1.23 + ph * 1.3 + 1.7) * 0.6 + sin(t * 0.57 + ph * 0.7) * 0.4;
	float k = (1.0 - COLOR.a) * SWAY;
	VERTEX += (inverse(mat3(MODEL_MATRIX)) * vec3(sx * k, 0.0, sz * k));
	wpos = w;
}

void fragment() {
	vec3 vc = COLOR.rgb;
	vec3 felt = mix(vc, vec3(dot(vc, vec3(0.2126, 0.7152, 0.0722))) * MOON_TINT, moonlit);
	ALBEDO = felt * base_color;
	ROUGHNESS = roughness;
	METALLIC = metallic;
	if (kind > 0) {
		float breath = sin(life_clock * 0.85 + wpos.x * 0.31 + wpos.z * 0.23 + wpos.y * 0.4) * 0.2 + 1.0;
		EMISSION = (kind == 2 ? vc * glow_level : felt * soft_level) * breath;
	}
}
