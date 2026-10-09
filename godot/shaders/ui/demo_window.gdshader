// A live demo window in a card (Teach/DemoWindow.cs, the web's .demo-slot): the teacher's little
// world's picture in a rounded window, framed by a cream ring and a wood-brown one, fading to the
// window's dusk between plays (and while the picture isn't drawn yet).
shader_type canvas_item;

/** The window's size (points), and its picture's corner radius. */
uniform vec2 size = vec2(420.0, 236.0);
uniform float radius = 16.0;
/** How much of the picture shows (0: the dusk alone). */
uniform float fade = 1.0;
uniform vec4 dusk : source_color = vec4(0.176, 0.133, 0.220, 1.0);
uniform vec4 inner_ring : source_color = vec4(0.914, 0.812, 0.624, 1.0);
uniform vec4 outer_ring : source_color = vec4(0.659, 0.478, 0.290, 1.0);

const float RING_IN = 4.0;
const float RING_OUT = 3.0;

/** Signed distance to a rounded box (centre `c`, half size `h`, radius `r`). */
float box(vec2 p, vec2 c, vec2 h, float r) {
	vec2 q = abs(p - c) - (h - vec2(r));
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void fragment() {
	vec2 p = UV * size;
	float edge = RING_IN + RING_OUT;
	vec2 c = size * 0.5;
	float outer = box(p, c, c, radius + edge);
	float inner = box(p, c, c - vec2(edge), radius);
	float mid = box(p, c, c - vec2(RING_OUT), radius + RING_IN);
	vec2 uv = (p - vec2(edge)) / max(size - vec2(2.0 * edge), vec2(1.0));
	vec3 pic = mix(dusk.rgb, texture(TEXTURE, uv).rgb, fade);
	vec3 col = mix(outer_ring.rgb, inner_ring.rgb, 1.0 - smoothstep(-0.6, 0.6, mid));
	col = mix(col, pic, 1.0 - smoothstep(-0.6, 0.6, inner));
	COLOR = vec4(col, 1.0 - smoothstep(-0.6, 0.6, outer));
}
