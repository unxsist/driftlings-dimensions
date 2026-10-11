// The cutaway window (apps/game/src/v2/gfx/cutaway.ts): keep the view clear without ever moving
// the camera. Anything between the camera and the point it looks at dissolves in a soft dithered
// window; ground below the focus is left alone, so the Driftlings never lose the floor under their
// feet. Set once a frame for every material at once (Gfx/Cutaway.cs). Only the play camera's own
// view opens it: not its shadows, nor a demo's little window (their cameras are elsewhere).
// Needs fade_between (noise.gdshaderinc).

global uniform vec3 cut_focus;
global uniform vec3 cut_camera;
global uniform float cut_radius;
global uniform float cut_on;

/** 0..1: how strongly a point `p` should give way to the view from `cam`. */
float cutaway_mask(vec3 p, vec3 cam) {
	if (cut_on < 0.5 || distance(cam, cut_camera) > 0.5) return 0.0;
	vec3 seg = cut_focus - cam;
	float t = clamp(dot(p - cam, seg) / dot(seg, seg), 0.0, 1.0);
	float d = length(p - (cam + seg * t));
	float in_tube = fade_between(cut_radius, cut_radius * 0.45, d);
	// Only in front of the focus (not the spot it's standing on) and not below its level.
	float before = fade_between(0.93, 0.8, t);
	float above = fade_between(0.15, 0.7, p.y - cut_focus.y);
	return in_tube * before * above;
}

/** An ordered 4×4 threshold in screen space (a painterly stipple rather than a hard hole). */
float cutaway_dither(vec2 frag) {
	vec2 c = floor(mod(frag, 4.0));
	float i = c.x + c.y * 4.0;
	return fract(i * 0.6180339 + 0.5 * fract(dot(c, vec2(0.5, 0.25))));
}

/** Whether this fragment is in the open window. */
bool cutaway_open(vec3 p, vec3 cam, vec2 frag) {
	return cutaway_mask(p, cam) > cutaway_dither(frag);
}
