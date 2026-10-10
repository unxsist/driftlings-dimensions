// Self-lit warm things (home3d.ts): window glass flickering softly, paper lanterns tinted by their
// vertex colours. `glow` brightens with every arrival.
shader_type spatial;
// (The world's clock: it stands still with reduced motion.)
global uniform float life_clock;
render_mode unshaded;
uniform float glow = 1.0;
uniform bool paper = false;
uniform bool tinted = true;
varying vec3 wpos;
void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	if (paper) {
		vec3 vc = tinted ? COLOR.rgb : vec3(1.0, 0.85, 0.6);
		ALBEDO = vec3(1.0, 0.584, 0.184) * mix(vec3(1.0), vc, 0.6) * (glow * 1.3 + sin(life_clock * 1.7 + wpos.x) * 0.06);
	} else {
		ALBEDO = mix(vec3(1.0, 0.456, 0.107), vec3(1.0, 0.761, 0.392), (sin(life_clock * 2.2) * 0.5 + 0.5) * 0.3) * glow * 1.4;
	}
}
