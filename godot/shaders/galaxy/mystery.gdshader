// The mystery castle's stone (apps/game/src/v2/galaxy/galaxy.ts mysteryStone), so it reads as a
// place far off at dusk (never a dark blot): lavender walls paling as they rise, magenta roofs, a
// plum crag, rimmed in the vortex's violet and cyan, and a scatter of warm windows lit in rows up the
// towers (the kit part is one mesh, so all of it is told apart here: roofs face up, the crag is
// below the walls' foot).
shader_type spatial;
#include "res://shaders/noise.gdshaderinc"

varying vec3 p;
varying float up;

vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }

void vertex() {
	p = VERTEX;
	up = NORMAL.y;
}

void fragment() {
	float y = p.y;
	vec3 walls = mix(lin(vec3(0.329, 0.188, 0.769)), lin(vec3(0.702, 0.608, 1.0)), smoothstep(0.0, 5.5, y));
	vec3 crag = mix(lin(vec3(0.165, 0.071, 0.314)), lin(vec3(0.416, 0.184, 0.612)), smoothstep(-4.2, 0.6, y));
	float roofs = smoothstep(0.22, 0.4, up) * smoothstep(0.9, 1.4, y);
	vec3 roof = mix(lin(vec3(0.769, 0.208, 0.62)), lin(vec3(1.0, 0.478, 0.824)), smoothstep(2.0, 6.0, y));
	ALBEDO = mix(mix(walls, crag, fade_between(0.7, 0.0, y)), roof, roofs);
	ROUGHNESS = 0.85;
	// Windows: slits in rows up the walls (not the roofs or the crag), about one in two lit.
	float wall = fade_between(0.3, 0.12, abs(up)) * smoothstep(0.9, 1.1, y);
	vec3 cell = vec3((p.x + p.z) * 2.2, y * 1.5, (p.z - p.x) * 0.5);
	vec3 f = fract(cell);
	float slit = smoothstep(0.26, 0.34, f.x) * fade_between(0.74, 0.66, f.x) * smoothstep(0.24, 0.32, f.y) * fade_between(0.78, 0.7, f.y);
	float lit = smoothstep(0.0, 0.15, mx_noise(floor(cell) * 0.71));
	float rim = pow(1.0 - abs(NORMAL.z), 2.2);
	EMISSION = lin(vec3(1.0, 0.769, 0.416)) * slit * lit * wall * 5.0
		+ mix(lin(vec3(0.69, 0.439, 1.0)), lin(vec3(0.353, 0.878, 1.0)), smoothstep(-1.0, 4.0, y)) * rim * 0.4
		+ lin(vec3(0.416, 0.275, 0.847)) * 0.12;
}
