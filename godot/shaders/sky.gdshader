// Painterly golden-hour sky (apps/game/src/v2/world/sky.ts): a warm horizon glow under a soft
// zenith, a bright sun halo (the only part hot enough to bloom), slow drifting cloud wisps.
// The radiance pass (what lights the island) is the web build's two sources of ambient light
// in one: the hemisphere light (sky colour over ground colour) and the sky itself as an
// environment map at 0.55.
shader_type sky;
render_mode use_quarter_res_pass;

#include "res://shaders/noise.gdshaderinc"

uniform vec3 zenith = vec3(0.4, 0.3, 0.7);
uniform vec3 mid = vec3(1.0, 0.5, 0.3);
uniform vec3 horizon = vec3(1.0, 0.75, 0.43);
uniform vec3 below = vec3(0.75, 0.45, 0.45);
uniform vec3 sun_dir = vec3(0.0, 0.4, 1.0);
uniform float sun_glow = 1.0;
/** The hemisphere light: sky and ground colours (linear) times its intensity, ÷ π (Godot's units). */
uniform vec3 hemi_sky = vec3(0.2);
uniform vec3 hemi_ground = vec3(0.1);
uniform float env_k = 0.55;

vec3 sky_colour(vec3 d, bool clouds_on) {
	float y = d.y;
	vec3 up = mix(mix(horizon, mid, smoothstep(0.0, 0.18, y)), zenith, smoothstep(0.12, 0.75, y));
	vec3 down = mix(horizon, below, fade_between(0.0, -0.4, y));
	vec3 base = mix(down, up, smoothstep(-0.02, 0.02, y));
	float s = max(dot(d, normalize(sun_dir)), 0.0);
	float halo = pow(s, 8.0) * 0.35 + pow(s, 64.0) * 0.9 + pow(s, 900.0) * 4.0;
	vec3 sun_col = vec3(1.0, 0.8, 0.55);
	float clouds = 0.0;
	if (clouds_on && y > 0.0 && y < 0.5) {
		float cl = mx_fractal(vec3(d.x * 3.0, d.y * 9.0, d.z * 3.0) + vec3(TIME * 0.004, 0.0, 0.0), 4, 2.0, 0.5);
		float band = smoothstep(0.02, 0.1, y) * fade_between(0.5, 0.2, y);
		clouds = smoothstep(0.05, 0.4, cl) * band * 0.55;
	}
	vec3 cloud_col = mix(vec3(1.0, 0.86, 0.75), vec3(1.0, 0.95, 0.9), s);
	return mix(base, cloud_col, clouds) + sun_col * halo * sun_glow;
}

void sky() {
	vec3 d = normalize(EYEDIR);
	if (AT_CUBEMAP_PASS) {
		vec3 hemi = mix(hemi_ground, hemi_sky, d.y * 0.5 + 0.5);
		COLOR = sky_colour(d, false) * env_k + hemi;
	} else {
		COLOR = sky_colour(d, true);
	}
}
