// A waterfall pouring off an island's lip, fading into mist far below (galaxy/atmosphere.ts
// waterfall). It turns to face the camera round its own upright (Galaxy.cs).
shader_type spatial;
render_mode unshaded, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/noise.gdshaderinc"
global uniform float life_clock;
uniform vec3 tint : source_color;

void fragment() {
	vec2 u = vec2(UV.x, 1.0 - UV.y);
	float streak = mx_fractal(vec3(u.x * 7.0, u.y * 2.2 + life_clock * 0.9, 0.5), 3, 2.0, 0.5) * 0.5 + 0.5;
	float edge = smoothstep(0.0, 0.25, u.x) * fade_between(1.0, 0.75, u.x);
	float fall = smoothstep(0.0, 0.7, u.y);
	ALBEDO = mix(tint, vec3(1.0), streak * 0.6);
	ALPHA = clamp(edge * fall * (fade_between(0.0, 1.0, u.y) * 0.4 + 0.6) * (streak * 0.6 + 0.15) * 0.75, 0.0, 1.0);
}
