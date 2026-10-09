// Shafts of sun slanting down through the gaps in the galaxy's clouds (apps/game/src/v2/galaxy/light.ts),
// each slowly brightening and fading on its own. Per instance (Galaxy.cs): the origin is its top, high
// over the worlds; basis x.x its width. The node stands at the origin.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled, skip_vertex_transform;
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
/** Which way the light falls, and its colour (the clouds' silver lining, drifting with the day). */
uniform vec3 down = vec3(0.5, -0.75, -0.4);
uniform vec3 rim : source_color = vec3(1.0, 0.82, 0.54);
const float LEN = 74.0;

varying float along;
varying float dist;
varying float id;

void vertex() {
	vec3 top = MODEL_MATRIX[3].xyz;
	float width = MODEL_MATRIX[0].x;
	// 0 at the top, 1 at the foot.
	along = 0.5 - VERTEX.y;
	vec3 p = top + down * along * LEN;
	vec3 cam = INV_VIEW_MATRIX[3].xyz;
	vec3 side = normalize(cross(normalize(cam - p), down));
	vec3 pos = p + side * VERTEX.x * width * (along * 0.7 + 1.0);
	dist = length(cam - p);
	id = top.x * 0.37 + top.z * 0.21;
	VERTEX = (VIEW_MATRIX * vec4(pos, 1.0)).xyz;
}

void fragment() {
	float clock = life_clock;
	float u = UV.x;
	// Only from afar: close up, a shaft would stand in the way like a stage light.
	float seen = smoothstep(30.0, 75.0, dist);
	float across = pow(fade_between(1.0, 0.0, abs(u * 2.0 - 1.0)), 1.6);
	// Streaks of light and shade inside the shaft, sliding slowly.
	float streaks = sin(u * 19.0 + id * 7.0 + clock * 0.05) * sin(u * 7.3 - clock * 0.031 + id) * 0.35 + 0.65;
	// Lit from where it comes down past the worlds to where it meets the cloud sea.
	float ends = smoothstep(0.3, 0.6, along) * fade_between(1.0, 0.82, along);
	// Each brightens and fades on its own beat (about half of them showing at once).
	float breathe = smoothstep(-0.2, 0.9, sin(clock * 0.042 + id * 6.283));
	ALBEDO = rim * across * streaks * ends * breathe * seen * 0.2;
}
