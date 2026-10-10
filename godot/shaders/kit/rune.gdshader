// The portal's runes: aurora light, breathing.
shader_type spatial;
// (The world's clock: it stands still with reduced motion.)
global uniform float life_clock;
render_mode unshaded;
#include "res://shaders/kit/aurora.gdshaderinc"
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	ALBEDO = aurora(life_clock * 0.5 + wpos.x * 0.8) * (sin(life_clock * 1.4 + wpos.y * 3.0) * 0.25 + 1.1);
}
