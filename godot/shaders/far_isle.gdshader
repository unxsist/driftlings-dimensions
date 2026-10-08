// The far islands (apps/game/src/v2/world/farIsleLook.ts): the kit's colours (the Meadow's own),
// lit, then receding into the air with distance and sinking into the mist below their rims.
// Per instance: INSTANCE_CUSTOM = (phase, rim y, scale, 0); the instance's origin is its rim's middle.
// The haze and mist are applied through FOG, which Godot blends in after the lighting, as the web
// build's outputNode does.
shader_type spatial;
render_mode cull_back;
#include "res://shaders/noise.gdshaderinc"
global uniform vec3 fog;
global uniform vec3 cloud_bright;
global uniform vec3 cloud_lit;
global uniform vec3 cloud_shade;
global uniform float life_clock;
uniform float haze_max = 0.72;
/** The scene's haze (the shell's amount), 0.68 typical. */
uniform float scene_haze = 0.68;
/** How lit the air is, for a far island's flattened colour. */
uniform float far_flat = 0.9;
uniform bool window = false;
/** The world's recolours, per surface (rgb, w = how far toward it): world/farIsleLook.ts FAR_LOOK. */
uniform vec4 tint_rock = vec4(0.0);
uniform vec4 tint_grass = vec4(0.0);
uniform vec4 tint_leaf = vec4(0.0);
uniform vec4 tint_wall = vec4(0.0);
uniform vec4 tint_roof = vec4(0.0);
uniform vec4 tint_accent = vec4(0.0);
uniform float window_glow = 0.0;
varying vec3 wpos;
varying vec3 isle;
varying vec4 vcol;

void vertex() {
	float ph = INSTANCE_CUSTOM.x;
	float t = life_clock * 0.21 + ph * 6.283;
	VERTEX += vec3(sin(t * 0.7) * 0.35, sin(t) * 1.1, sin(t * 0.53 + 1.7) * 0.3) / max(INSTANCE_CUSTOM.z, 0.1);
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	isle = vec3(MODEL_MATRIX[3].x, INSTANCE_CUSTOM.y, INSTANCE_CUSTOM.z);
	vcol = COLOR;
}

void fragment() {
	vec3 cam = (INV_VIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	float d = length(wpos - cam);
	float scene = clamp(scene_haze / 0.68, 0.0, 1.3) * 0.5 + 0.5;
	float rec = clamp((pow(smoothstep(60.0, 540.0, d), 0.8) * 0.85 + 0.15) * scene, 0.0, 1.0);
	float s = isle.z;
	vec3 col;
	if (window) {
		col = mix(vec3(0.16, 0.09, 0.1), vec3(1.0, 0.62, 0.24) * 3.2, window_glow);
		ALBEDO = vec3(0.0);
		EMISSION = col;
	} else {
		float a = vcol.a;
		float mottle = mx_noise(wpos * 0.16) * 0.22;
		float below = clamp((isle.y - wpos.y) / (s * 4.0), 0.0, 1.0);
		float rockish = 1.0 - smoothstep(0.08, 0.12, a);
		float lip = rockish * (fade_between(0.25, 0.0, below) * 0.14 - below * 0.16);
		// The tint for what this surface is: rock 0, grass .2, foliage .4, walls .6, roofs .8, accents 1.
		vec4 t = tint_rock;
		t = mix(t, tint_grass, smoothstep(0.08, 0.12, a));
		t = mix(t, tint_leaf, smoothstep(0.28, 0.32, a));
		t = mix(t, tint_wall, smoothstep(0.48, 0.52, a));
		t = mix(t, tint_roof, smoothstep(0.68, 0.72, a));
		t = mix(t, tint_accent, smoothstep(0.88, 0.92, a));
		float lum = dot(vcol.rgb, vec3(0.2126, 0.7152, 0.0722));
		float tl = max(dot(t.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.02);
		// The kit's light and shade kept under the new colour; far off only the big shapes remain.
		float shade = mix(clamp(lum / (tl * 0.85 + 0.1), 0.35, 1.15), 0.9, rec * 0.8);
		vec3 albedo = mix(vcol.rgb, t.rgb * shade, t.w) * (1.0 + (mottle + lip) * (1.0 - rec));
		float grey = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
		col = mix(albedo, vec3(grey), rec * 0.45);
		// Far off, the light flattens: the island becomes a tinted shape, lit as the air is.
		float flat_k = pow(rec, 1.4) * 0.75;
		ALBEDO = col * (1.0 - flat_k);
		EMISSION = col * far_flat * flat_k;
		ROUGHNESS = 0.92;
	}
	// Toward the air with distance, and the underside into the mist.
	vec3 air = mix(fog, cloud_bright, 0.3);
	vec3 mist = mix(cloud_lit, cloud_shade, 0.35);
	float far = smoothstep(70.0, 720.0, d);
	float amount = min(max(far * ((1.0 - far) * 0.6 + 1.0) * haze_max, rec * haze_max * 0.75) * (window ? 1.0 - window_glow * 0.55 : 1.0), 0.94);
	float wisp = (sin(wpos.x * 0.21 + wpos.z * 0.13 + life_clock * 0.15) + sin(wpos.z * 0.27 - wpos.x * 0.07)) * s * 0.7;
	float under = fade_between(isle.y - s * 0.8, isle.y - s * 6.5, wpos.y + wisp);
	float low = fade_between(-24.0, -44.0, wpos.y);
	float a2 = max(under * 0.82, low * 0.7);
	float total = 1.0 - (1.0 - amount) * (1.0 - a2);
	vec3 fc = total > 1e-4 ? (air * amount * (1.0 - a2) + mist * a2) / total : air;
	FOG = vec4(fc, total);
}
