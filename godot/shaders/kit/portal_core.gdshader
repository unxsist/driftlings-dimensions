// The portal's turning core (world/home3d.ts): spiral bands that visibly rotate, brighter toward
// the middle; `inner` is the bright heart, else the fresnel shell round it.
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled;
#include "res://shaders/kit/aurora.gdshaderinc"
uniform float swirl = 0.0;
uniform float pulse = 0.0;
uniform bool inner = true;
varying vec3 lpos;
void vertex() {
	lpos = VERTEX;
}
void fragment() {
	vec3 p = normalize(lpos);
	float lon = atan(p.x, p.z), lat = p.y;
	float band = sin(lon * 3.0 + lat * 6.0 - swirl * (inner ? 2.2 : 1.4)) * 0.5 + 0.5;
	float fine = sin(lon * 7.0 - lat * 9.0 + swirl * (inner ? 3.1 : 2.0)) * 0.5 + 0.5;
	float rim = 1.0 - abs(NORMAL.z);
	vec3 hue = aurora(lon + swirl * 0.7);
	vec3 col;
	float a;
	if (inner) {
		col = (hue * (band * 0.9 + 0.25) + vec3(1.0, 0.93, 0.8) * fine * 0.25) * (0.75 + pulse * 0.7);
		a = 0.55 + band * 0.4;
	} else {
		if (FRONT_FACING) discard;
		col = hue * (band * 0.7 + fine * 0.3 + 0.2);
		a = (pow(rim, 1.5) * 0.55 + band * 0.22) * (0.8 + pulse * 0.6);
	}
	ALBEDO = col * a;
}
