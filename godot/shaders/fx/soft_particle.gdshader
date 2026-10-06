// Glow particles laid over the picture (mist, clumps of soil, puffs).
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
#include "res://shaders/fx/glow_particle.gdshaderinc"
