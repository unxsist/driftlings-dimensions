// (The additive twin of motes.gdshader: glows add up; see there.)
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled, skip_vertex_transform;
#define ADDITIVE
#include "res://shaders/galaxy/motes.gdshaderinc"
