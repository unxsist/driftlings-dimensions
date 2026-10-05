// Aurora hues for magic: teal → violet → gold, drifting with `phase` (world/portals.ts).
vec3 aurora(float phase) {
	return mix(mix(vec3(0.059, 0.768, 0.658), vec3(0.376, 0.198, 1.0), sin(phase) * 0.5 + 0.5), vec3(1.0, 0.644, 0.195), (sin(phase * 0.63 + 2.0) * 0.5 + 0.5) * 0.5);
}
