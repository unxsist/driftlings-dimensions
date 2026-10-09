// Mist wisps streaming past the camera while it flies (apps/game/src/v2/galaxy/clouds.ts FlightWisps):
// they hang still in the galaxy, filling a box of space round the camera and wrapping round in it, so
// the faster the camera goes the more of them rush by. At rest they're gone. Per instance
// (Galaxy.cs): the origin is its place in the box; basis x.x its tile in the cumulus atlas.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled, skip_vertex_transform;
#include "res://shaders/noise.gdshaderinc"

uniform sampler2D shapes : filter_linear_mipmap, repeat_disable;
/** How much the camera is flying (0 at rest … 1 sweeping across the galaxy). */
uniform float flight = 0.0;
uniform vec3 top : source_color = vec3(1.0, 0.95, 0.86);
uniform vec3 mid : source_color = vec3(0.94, 0.53, 0.74);
const float BOX = 46.0;

varying float dist;
varying flat float tile;

void vertex() {
	vec3 cam = INV_VIEW_MATRIX[3].xyz;
	vec3 box = vec3(BOX, BOX * 0.5, BOX);
	// Wrapped into the box centred on the camera.
	vec3 rel = (fract((MODEL_MATRIX[3].xyz - cam) / box + 0.5) - 0.5) * box;
	vec3 view = (VIEW_MATRIX * vec4(cam + rel, 1.0)).xyz;
	float size = 5.5;
	VERTEX = view + vec3(VERTEX.xy * vec2(size * 2.6, size), 0.0);
	dist = length(rel);
	tile = MODEL_MATRIX[0].x;
}

void fragment() {
	vec2 q = UV * 2.0 - 1.0;
	float id = mod(tile, 16.0);
	vec2 cell = vec2(mod(id, 4.0), floor(id / 4.0));
	vec4 tex = texture(shapes, (cell + vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5)) / 4.0);
	// Faint near the lens and at the box's edge (where they wrap round), strongest between.
	float shown = smoothstep(3.5, 9.0, dist) * fade_between(BOX * 0.42, BOX * 0.22, dist);
	ALBEDO = mix(mid, top, 0.7);
	ALPHA = clamp(smoothstep(0.05, 0.6, tex.r) * shown * flight * 0.42, 0.0, 1.0);
}
