// Instanced grass (apps/game/src/v2/world/grass.ts): each blade is placed, turned and bent in the
// vertex shader. Wind is layered travelling noise; Driftlings part the grass as they walk; tips
// pick up a warm backlit glow when the sun is behind them, which feeds the bloom.
// Per blade: the instance's origin is its root, INSTANCE_CUSTOM its shape (height, width, lean,
// hue seed). The blade mesh is a tapered strip 0 … 1 tall, centred on x = 0.
shader_type spatial;
render_mode cull_disabled, world_vertex_coords;

#include "res://shaders/noise.gdshaderinc"
#include "res://shaders/cutaway.gdshaderinc"

global uniform vec3 blade_root_a;
global uniform vec3 blade_root_b;
global uniform vec3 blade_tip_a;
global uniform vec3 blade_tip_b;
global uniform vec3 blade_dry;
global uniform float wind;
global uniform float life_clock;

const int MAX_TRAMPLERS = 32;
/** Driftlings' feet (xyz, w = 1 when in use), and craters (xyz + radius). */
uniform vec4 tramplers[32];
uniform int trampler_count = 0;
uniform vec4 holes[32];
uniform int hole_count = 0;
uniform vec3 sun_dir = vec3(0.0, 1.0, 0.0);
global uniform vec3 blade_glow;
/** Tips glowing on their own (the cave moss, the night forest). */
global uniform float grass_glow;

varying float along;
varying float hue;

void vertex() {
	vec3 root = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	vec3 local = VERTEX - root;
	float t = local.y;
	vec4 shape = INSTANCE_CUSTOM;
	float h = shape.x;
	float tm = life_clock;
	vec3 wp = root * 0.35 + vec3(tm * 0.55, 0.0, tm * 0.3);
	float gust = mx_noise(wp) * 0.8 + mx_noise(root * 1.7 + vec3(tm * 1.4, 0.0, 0.0)) * 0.25;
	vec3 push = vec3(0.0);
	float alive = 1.0;
	for (int i = 0; i < trampler_count; i++) {
		vec4 p = tramplers[i];
		vec3 dxz = vec3(root.x - p.x, 0.0, root.z - p.z);
		float d = length(dxz);
		float f = fade_between(0.55, 0.0, d) * fade_between(1.2, 0.2, abs(root.y - p.y));
		push += normalize(dxz + vec3(0.0001, 0.0, 0.0)) * f;
	}
	for (int i = 0; i < hole_count; i++) {
		vec4 c = holes[i];
		alive *= fade_between(0.0, 0.3, length(root - c.xyz) - c.w);
	}
	// The cutaway window, per blade: blades in it drop out at random in proportion to how open the
	// window is there (the terrain's stipple, blade by blade). No discard, so the grass keeps early
	// depth rejection.
	float open = cutaway_mask(root + vec3(0.0, 0.15, 0.0), CAMERA_POSITION_WORLD);
	if (open > 0.0 && fract(sin(dot(root.xz, vec2(41.37, 289.13))) * 23421.631) < open) alive = 0.0;
	float bend_amt = shape.z + gust * 0.5 * wind;
	vec3 wind_dir = vec3(0.8, 0.0, 0.6);
	float yaw = fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
	float x = local.x * shape.y * alive;
	vec3 rotated = vec3(x * cos(yaw), 0.0, x * sin(yaw));
	float curve = pow(t, 1.8);
	vec3 bend = (wind_dir * bend_amt + push * 1.3) * curve * h;
	float flatten = 1.0 - clamp(length(push), 0.0, 1.0) * 0.55;
	VERTEX = root + rotated + vec3(0.0, t * h * flatten * alive, 0.0) + bend * alive;
	// A soft upward normal, so blades light like a field rather than paper strips.
	NORMAL = vec3(0.0, 1.0, 0.0);
	along = t;
	hue = shape.w;
}

void fragment() {
	vec3 root_col = mix(blade_root_a, blade_root_b, hue);
	vec3 tip_col = mix(blade_tip_a, blade_tip_b, hue * hue);
	vec3 dry = mix(tip_col, blade_dry, smoothstep(0.9, 1.0, hue) * 0.6);
	ALBEDO = mix(root_col, dry, smoothstep(0.0, 0.9, along));
	ROUGHNESS = 0.75;
	SPECULAR = 0.5;
	float back = max(dot(normalize(vec3(-sun_dir.x, 0.2, -sun_dir.z)), vec3(0.5, 0.2, 0.5)), 0.0);
	EMISSION = blade_glow * pow(along, 3.0) * (back * 0.35 + 0.05 + grass_glow) * (hue * 0.6 + 0.4);
}
