// The portal's runes: aurora light, breathing.
shader_type spatial;
render_mode unshaded;
#include "res://shaders/kit/aurora.gdshaderinc"
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	ALBEDO = aurora(TIME * 0.5 + wpos.x * 0.8) * (sin(TIME * 1.4 + wpos.y * 3.0) * 0.25 + 1.1);
}
