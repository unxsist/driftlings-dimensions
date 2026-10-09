// Blossom petals drifting on the wind across a Cloud Sea island (apps/game/src/v2/world/petals.ts):
// one mesh moved entirely in its shader by the kits' life clock, so it costs nothing on the CPU and
// holds still with the clock. Each petal drifts down the wind through a box round the island,
// tumbling, and shrinks away at the box's ends before it wraps round. Per vertex: VERTEX the
// petal's own corner, (UV, UV2) its four random numbers, COLOR its colour (linear).
shader_type spatial;
render_mode cull_disabled;
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
/** The box's low corner, and its size. */
uniform vec3 box_from = vec3(0.0);
uniform vec3 box_size = vec3(1.0);
varying vec3 petal;

void vertex() {
	vec4 r = vec4(UV, UV2);
	float t = life_clock;
	vec3 local = VERTEX;
	// Tumble: turn the petal about two axes at its own pace.
	float a = t * (r.x * 1.6 + 0.6) + r.y * 6.28;
	float b = t * (r.z * 1.1 + 0.4) + r.w * 6.28;
	vec3 l1 = vec3(local.x, local.y * cos(a) - local.z * sin(a), local.y * sin(a) + local.z * cos(a));
	vec3 l2 = vec3(l1.x * cos(b) + l1.y * sin(b), l1.y * cos(b) - l1.x * sin(b), l1.z);
	// Drift: down the wind (+x, a little +z), sinking slowly, swaying; wrapped round the box.
	float u = fract(r.x + t * (r.y * 0.012 + 0.016));
	float v = fract(r.y + t * (r.w * 0.008 + 0.006));
	float w = fract(r.z + t * 0.004);
	float sway = sin(t * 0.9 + r.w * 9.0) * 0.6;
	vec3 p = vec3(box_from.x + u * box_size.x, box_from.y + box_size.y - v * box_size.y + sway * 0.5, box_from.z + w * box_size.z + sway);
	// Shrink in at the upwind end and the top, out at the downwind end and the bottom.
	float grow = smoothstep(0.0, 0.08, u) * fade_between(1.0, 0.92, u) * smoothstep(0.0, 0.1, v) * fade_between(1.0, 0.9, v);
	VERTEX = p + l2 * grow;
	NORMAL = vec3(0.0, 1.0, 0.0);
	petal = COLOR.rgb;
}

void fragment() {
	ALBEDO = petal;
	EMISSION = petal * 0.22;
	ROUGHNESS = 0.7;
}
