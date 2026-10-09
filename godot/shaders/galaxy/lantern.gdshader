// A shrine's lantern: lit, it breathes in its world's glow; unlit, a dull stone grey.
shader_type spatial;
render_mode unshaded;
global uniform float life_clock;
uniform vec3 tint : source_color;
uniform bool lit = false;
uniform float beat = 0.0;

void fragment() {
	ALBEDO = lit ? tint * (sin(life_clock * 1.15 + beat * 1.7) * 0.25 + 1.6) : tint;
}
