// Cumulus billows (apps/game/src/v2/world/billows.ts): camera-facing quads cut from the baked
// atlas of cumulus shapes, lit from the sun here, so sunlit tops shade down to undersides in the
// shade colour and thin edges glow against the light. They drift and boil on the life clock.
// Each stands a little in front of the root it hugs, thins away wherever it would come between the
// camera and the playable island, and never stands as a wall right in front of the lens.
// Per instance, packed into its transform (World/Billows.cs): the basis columns hold
// (radius, aspect, alpha), (tile, mist, phase), (reach, swell, seed); the origin is where it is.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/noise.gdshaderinc"

global uniform float life_clock;
global uniform vec3 cloud_bright;
global uniform vec3 cloud_lit;
global uniform vec3 cloud_shade;
global uniform vec3 fog;
uniform sampler2D shapes : filter_linear_mipmap, repeat_disable;
/** Which way the sun is, in the camera's view. */
uniform vec3 sun_view = vec3(0.0, 1.0, 0.0);
/** The sphere to keep clear (in the camera's view: its middle, and its radius); w 0: none. */
uniform vec4 clear_view = vec4(0.0);
/** How soft the edges are (0 crisp cumulus … 1 drifting mist). */
uniform float feather = 1.0;
/** How far toward the camera each stands, as a share of its size. */
uniform float lift = 0.5;
/** From how far to how far they pale into the haze, and how much at most. */
uniform vec3 far_k = vec3(140.0, 560.0, 0.7);
/** Nearer than x none shows, by y all of it (mist: further on). */
uniform vec2 near_k = vec2(14.0, 40.0);
/** A look of its own (the galaxy's), not the world's globals: top, lit, mid, shade, the silver lining, the haze. */
uniform bool own_look = false;
uniform vec3 look_top = vec3(1.0);
uniform vec3 look_lit = vec3(1.0);
uniform vec3 look_mid = vec3(0.5);
uniform vec3 look_shade = vec3(0.2);
uniform vec3 look_rim = vec3(1.0);
uniform vec3 look_haze = vec3(0.7);
/** Fade softly against the scene's depth (where a billow meets an island). */
uniform bool soft = false;
uniform sampler2D depth : hint_depth_texture, filter_nearest;

const vec3 DRIFT = vec3(0.05, 0.07, 0.04);

varying vec2 q;
varying float view_z;
varying float open;
varying flat float tile;
varying flat float alpha_k;
varying flat float mist;
varying flat float r_size;

void vertex() {
	vec3 at = MODEL_MATRIX[3].xyz;
	float r = MODEL_MATRIX[0].x, aspect = MODEL_MATRIX[0].y;
	alpha_k = MODEL_MATRIX[0].z;
	tile = MODEL_MATRIX[1].x;
	mist = MODEL_MATRIX[1].y;
	r_size = MODEL_MATRIX[0].x;
	float ph = MODEL_MATRIX[1].z;
	float amp = MODEL_MATRIX[2].x, swell = MODEL_MATRIX[2].y, seed = MODEL_MATRIX[2].z;
	float t = life_clock;
	vec3 drift = vec3(sin(t * DRIFT.x + ph) * amp, sin(t * DRIFT.y + ph * 1.3) * swell, cos(t * DRIFT.z + ph * 0.7) * amp * 0.5);
	// Each billow slowly boils: swelling and settling a little on its own beat.
	float boil = sin(t * 0.2 + seed * 6.283) * 0.06 + 1.0;
	vec3 view = (VIEW_MATRIX * vec4(at + drift, 1.0)).xyz;
	float id = mod(tile, 16.0);
	// The quad covers only the part of its tile the shape can reach (heaps are tall, banks low).
	bool heap = mod(id, 2.0) < 0.5;
	vec2 qv = mix(heap ? vec2(-0.97, -0.82) : vec2(-0.97, -0.72), heap ? vec2(0.97, 0.78) : vec2(0.97, 0.48), VERTEX.xy + 0.5);
	vec2 corner = qv * vec2(r * aspect, r) * boil;
	vec3 vpos = view + vec3(corner, r * aspect * lift);
	POSITION = PROJECTION_MATRIX * vec4(vpos, 1.0);
	q = qv;
	view_z = vpos.z;
	// Never between the camera and what must stay clear (worked out at the corners, spread across).
	open = 1.0;
	if (clear_view.w > 0.0) {
		float dist = length(vpos);
		vec3 dir = vpos / dist;
		float along = dot(clear_view.xyz, dir);
		float miss = length(clear_view.xyz - dir * along);
		open = max(smoothstep(clear_view.w * 0.9, clear_view.w * 1.3, miss), smoothstep(along - clear_view.w * 0.3, along + clear_view.w * 0.2, dist));
	}
}

void fragment() {
	float id = mod(tile, 16.0);
	float flip = tile > 15.5 ? -1.0 : 1.0;
	vec2 cell = vec2(mod(id, 4.0), floor(id / 4.0));
	vec2 uv = (cell + vec2(q.x * flip * 0.5 + 0.5, 0.5 - q.y * 0.5)) / 4.0;
	// Feathered: the shape from a coarser level of the atlas (a blurred silhouette), the mistier the more.
	float soften = (mist * 0.5 + 0.5) * feather;
	vec4 tex = feather > 0.0 ? texture(shapes, uv, soften * 3.2) : texture(shapes, uv);
	// Each lump's facing, eased toward the whole billow's (one soft volume, not popcorn).
	vec2 n2 = mix((tex.gb * 2.0 - 1.0) * vec2(flip, 1.0), q * vec2(0.75, 0.6) + vec2(0.0, 0.12), 0.45);
	vec3 nrm = vec3(n2, sqrt(max(1.0 - dot(n2, n2), 0.0)));
	vec3 L = sun_view;
	float lump = dot(nrm, L) * 0.5 + 0.5;
	float sunward = smoothstep(-0.95, 0.75, dot(q, normalize(L.xy + vec2(0.0, 0.001))));
	float under = smoothstep(-0.8, 0.5, q.y);
	float light = mix(lump * (sunward * 0.42 + under * 0.42 + 0.16), 0.6, mist * 0.75);
	vec3 top = own_look ? look_top : cloud_bright, lit = own_look ? look_lit : cloud_lit, shade = own_look ? look_shade : cloud_shade;
	vec3 haze = own_look ? look_haze : fog;
	vec3 mid = own_look ? look_mid : mix(cloud_lit, fog, 0.45);
	vec3 c = mix(shade, mid, smoothstep(0.1, 0.38, light));
	c = mix(c, lit, smoothstep(0.32, 0.62, light));
	c = mix(c, top, smoothstep(0.58, 0.9, light));
	// Mist pales toward the sky's haze.
	c = mix(c, mix(mid, top, 0.5), mist * 0.5);
	// Thin edges toward the sun glow (the silver lining), warmer still when the sun is behind.
	float thin = pow(1.0 - tex.a, 2.2);
	float toward = smoothstep(-0.1, 0.7, dot(n2, L.xy)) * (-L.z * 0.6 + 0.7);
	c += (own_look ? look_rim : cloud_bright * 0.5) * thin * toward * 0.55 * (1.0 - mist);
	// Far off, they pale into the haze.
	float far = smoothstep(far_k.x, far_k.y, -view_z);
	c = mix(c, own_look ? haze : mix(fog, cloud_bright, 0.3), far * far_k.z);
	// Soft against the scene: fade over the last stretch before whatever is behind it.
	float softly = 1.0;
	if (soft) {
		float d = texture(depth, SCREEN_UV).r;
		vec4 behind = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2.0 - 1.0, d, 1.0);
		softly = clamp((view_z - behind.z / behind.w) / (r_size * 0.55 + 0.4), 0.0, 1.0);
	}
	// Never a wall right in front of the lens.
	float near = smoothstep(mist * 14.0 + near_k.x, mist * 26.0 + near_k.y, -view_z);
	float edge = fade_between(0.97, 0.82, max(abs(q.x), abs(q.y)));
	float body = feather > 0.0
		? smoothstep(0.0, soften * 0.45 + 0.75, tex.r) * edge * mix(1.0, fade_between(1.05, 0.25, length(q * vec2(1.0, 1.15))), soften * 0.85)
		: smoothstep(0.0, 0.75, tex.r) * edge;
	ALBEDO = c;
	ALPHA = clamp(body * alpha_k * near * open * softly, 0.0, 1.0);
}
