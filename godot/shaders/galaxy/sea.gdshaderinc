// The galaxy's cloud sea (apps/game/src/v2/galaxy/atmosphere.ts cloudSea): soft billows drifting
// over a spiral galaxy that glows up through the gaps between the clouds, round the middle of the
// worlds; far off, the sea melts into the horizon. Drawn by the sky (sky.gdshader) where a look down
// meets its level: a backdrop everything else stands in front of, as the web's (which writes no
// depth) is, so the mystery below it and the roots and waterfalls sinking into it all show.
// (It uses the sky's nebula colours, NEB0 … NEB2, and its uniforms sky0, sky3, nebula_k.)
uniform vec3 sea0 : source_color;
uniform vec3 sea1 : source_color;
uniform vec3 sea2 : source_color;
/** The sea's level, and the middle the galaxy under it turns round. */
uniform float sea_level = -14.0;
uniform vec2 centre = vec2(-3.0, -16.0);

/** The sea's colour at a place on it (x, z). */
vec3 sea_at(vec2 w) {
	float clock = life_clock;
	vec2 p = w * 0.012 + vec2(clock * 0.006, clock * 0.003);
	float n1 = mx_fractal(vec3(p.x, p.y, clock * 0.01), 4, 2.0, 0.5);
	float n2 = mx_fractal(vec3(p.x * 2.5, p.y * 2.5, 3.0), 3, 2.0, 0.5);
	float dist = length(w) / 700.0;
	vec3 base = mix(mix(sea0, sea1, smoothstep(-0.3, 0.4, n1)), sea2, smoothstep(0.1, 0.9, n2 + dist));
	float tops = smoothstep(0.05, 0.55, n1);
	vec3 clouds = base * (0.74 + tops * 0.3);
	float rot = clock * 0.01;
	vec2 g0 = (w - centre) / 78.0;
	vec2 g = vec2(g0.x * cos(rot) - g0.y * sin(rot), g0.x * sin(rot) + g0.y * cos(rot));
	float r = length(g), a = atan(g.y, g.x);
	float arms = pow(sin(a * 2.0 - log(r + 0.02) * 3.6) * 0.5 + 0.5, 3.5);
	float disc = fade_between(1.25, 0.0, r);
	float core = pow(fade_between(0.35, 0.0, r), 2.0);
	float dust = mx_fractal(vec3(g * 5.0, 2.7), 3, 2.0, 0.5) * 0.3 + 0.75;
	float specks = smoothstep(0.7, 0.88, mx_noise(vec3(w * 0.9, 0.5))) * (disc * arms * 1.4 + 0.12);
	vec3 glow_col = mix(NEB0, NEB1, smoothstep(0.35, 0.7, dust));
	vec3 galaxy = glow_col * arms * dust * disc * 1.5 + mix(NEB2, vec3(1.0), 0.4) * core * 1.3 + vec3(specks);
	float gap = max(fade_between(0.15, -0.45, n1), fade_between(0.95, 0.25, r) * fade_between(0.35, -0.2, n1 - 0.15));
	vec3 sea = mix(clouds, clouds * 0.35 + sky3 * 0.3, gap * min(1.0, nebula_k) * 0.75) + galaxy * (gap * 0.85 + 0.12) * nebula_k;
	return mix(sea, sky0, smoothstep(0.5, 1.6, dist));
}
