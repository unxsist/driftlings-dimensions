// The island's surface (terrain.gdshaderinc) where the cutaway window can reach: it opens a dithered
// window between the camera and what it looks at (gfx/cutaway.ts). Only the batches near that window
// draw with it (Terrain/TerrainView.cs CutAround): a shader that can discard skips early depth.
shader_type spatial;
render_mode cull_disabled;

#define CUTAWAY
#include "res://shaders/terrain.gdshaderinc"
