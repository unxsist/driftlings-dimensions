"""The portal (the entrance) -> assets/portal.glb

Built part by part:
  ring      nine carved stones (voussoirs) standing in a circle, a bigger keystone on top
  runes     glyphs cut into each stone's face (they glow in the game)
  base      a mossy rock outcrop the ring stands in, two footing stones
  ivy       vines climbing the ring, with small leaves
The glowing, turning core inside the ring is a shader in the game.
Units: 1 = one lemming height. The ring faces -Y; its centre is at CORE (the game reads it).
Run: Blender -b --factory-startup -P tools/blender/props_portal.py -- [--previews]
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa
import props_tree as T
import props_home as H

ARGS = args()
R = random.Random(5)
TAU = 2 * math.pi
RING_R = 1.55
CORE = Vector((0, 0, 2.35))


def stone_block(name, a0, a1, r_in, r_out, depth, mat):
    """A wedge of the ring between angles a0..a1 (in the XZ plane), chunky and weathered."""
    bm = bmesh.new()
    n = 6
    ring_pts = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        ring_pts.append(a)
    verts = {}
    for j, y in enumerate((-depth / 2, depth / 2)):
        for i, a in enumerate(ring_pts):
            for k, r in enumerate((r_in, r_out)):
                verts[(j, i, k)] = bm.verts.new((math.cos(a) * r, y, math.sin(a) * r))
    N = len(ring_pts)
    for i in range(N - 1):
        for j in (0, 1):
            f = [verts[(j, i, 0)], verts[(j, i + 1, 0)], verts[(j, i + 1, 1)], verts[(j, i, 1)]]
            bm.faces.new(f if j else f[::-1])
        for k in (0, 1):
            f = [verts[(0, i, k)], verts[(1, i, k)], verts[(1, i + 1, k)], verts[(0, i + 1, k)]]
            bm.faces.new(f if k else f[::-1])
    for i in (0, N - 1):
        f = [verts[(0, i, 0)], verts[(0, i, 1)], verts[(1, i, 1)], verts[(1, i, 0)]]
        bm.faces.new(f if i else f[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.035, segments=2, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = mesh_object(name, me)
    # Subdivide a little and weather the surface.
    mod = ob.modifiers.new("sub", 'SUBSURF')
    mod.levels = 1
    dg = bpy.context.evaluated_depsgraph_get()
    m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.remove(mod)
    ob.data = m2
    for v in ob.data.vertices:
        v.co += v.normal * (noise.noise(v.co * 1.8) * 0.05 + noise.noise(v.co * 6) * 0.018)
    ob.data.materials.append(mat)
    shade_smooth(ob)
    return ob


def build_ring(stone):
    parts = []
    k = 9
    gap = 0.012
    for i in range(k):
        a0 = TAU * i / k + gap + math.pi / 2 - TAU / (2 * k)
        a1 = TAU * (i + 1) / k - gap + math.pi / 2 - TAU / (2 * k)
        key = i == 0
        r_out = RING_R + (0.62 if key else 0.5) + R.uniform(-0.03, 0.03)
        blk = stone_block(f"v{i}", a0, a1, RING_R, r_out, 0.62 if key else 0.52, stone)
        blk.data.transform(Matrix.Translation(CORE))
        parts.append(blk)
    ob = join(parts, "ring")
    ao = bake_ao(ob, rays=12, dist=0.5, strength=0.6)

    def col(i, co, n):
        # Moss on the up-facing tops of the stones (alpha = moss for the game's material).
        moss = smoothstep(0.35, 0.8, n.z) * smoothstep(-0.2, 0.4, noise.noise(co * 2.2))
        g = 0.8 + 0.2 * noise.noise(co * 4)
        return (g * ao[i], g * ao[i], g * ao[i] * 0.97, moss)
    set_point_colors(ob, col)
    return ob


def build_runes(rune):
    """Simple carved glyphs (strokes) on the front face of each stone."""
    parts = []
    k = 9
    for i in range(k):
        a = TAU * i / k + math.pi / 2
        c = CORE + Vector((math.cos(a) * (RING_R + 0.25), -0.265, math.sin(a) * (RING_R + 0.25)))
        # Local frame on the stone face: 'up' along the ring's radius, 'side' along it.
        up = Vector((math.cos(a), 0, math.sin(a)))
        side = Vector((-math.sin(a), 0, math.cos(a)))
        rr = random.Random(100 + i)
        for s in range(rr.randint(2, 3)):
            p0 = c + side * rr.uniform(-0.12, 0.12) + up * rr.uniform(-0.12, 0.12)
            d = (side * rr.uniform(-1, 1) + up * rr.uniform(-1, 1)).normalized() * rr.uniform(0.09, 0.16)
            parts.append(stroke(f"r{i}{s}", p0 - d, p0 + d, rune))
        dot = uvsphere(f"d{i}", 0.028, (8, 6), tuple(c + up * 0.16), mat=rune)
        parts.append(dot)
    return join(parts, "runes")


def stroke(name, a, b, mat):
    d = b - a
    ob = H.box(name, (d.length, 0.012, 0.03), (0, 0, 0), mat, bevel=0.004)
    ang = math.atan2(d.z, d.x)
    ob.data.transform(Matrix.Translation((a + b) / 2) @ Matrix.Rotation(-ang, 4, 'Y'))
    return ob


def build_base(stone):
    """The outcrop: a heap of mossy rocks the ring's foot is set into, plus two footing stones."""
    rr = random.Random(9)
    parts = []
    parts.append(H.box("foot", (1.1, 0.8, 0.5), (0, 0, 0.55), stone, bevel=0.12))
    for k in range(9):
        a = rr.uniform(0, TAU)
        r = rr.uniform(0.5, 1.6)
        s = rr.uniform(0.45, 0.85)
        parts.append(uvsphere(f"rock{k}", 1.0, (14, 10), (math.cos(a) * r, math.sin(a) * r * 0.8, s * 0.3), scale=(s, s * 0.9, s * 0.7)))
    for x in (-1.6, 1.6):
        parts.append(H.box("footing", (0.6, 0.7, 0.45), (x, 0, 0.35), stone, bevel=0.1))
    ob = join(parts, "base")
    ob = soften(ob, voxel=0.05, smooth_iters=3, target_faces=2400)
    for v in ob.data.vertices:
        v.co += v.normal * noise.noise(v.co * 2.5) * 0.06
    ao = bake_ao(ob, rays=12, dist=0.6, strength=0.7)

    def col(i, co, n):
        moss = smoothstep(0.2, 0.7, n.z) * smoothstep(-0.3, 0.3, noise.noise(co * 1.7))
        g = 0.78 + 0.22 * noise.noise(co * 3)
        return (g * ao[i], g * ao[i], g * ao[i], moss)
    set_point_colors(ob, col)
    if not ob.data.materials:
        ob.data.materials.append(stone)
    return ob


def build_ivy(vine, leafmat):
    rr = random.Random(3)
    parts = []
    for side in (-1, 1):
        pts = []
        for k in range(12):
            t = k / 11
            a = -math.pi / 2 + side * (0.25 + t * 2.1)
            r = RING_R + 0.5 + 0.06 * math.sin(k * 1.7)
            pts.append(CORE + Vector((math.cos(a) * r, -0.3 - 0.02 * math.sin(k), math.sin(a) * r)))
        pts.insert(0, Vector((side * 0.9, -0.45, 0.4)))
        v = tube(f"vine{side}", pts, 0.03, res=6)
        v.data.materials.append(vine)
        parts.append(v)
        for p in pts[1:]:
            for j in range(2):
                q = p + Vector((rr.uniform(-0.12, 0.12), -0.06, rr.uniform(-0.12, 0.12)))
                leaf = uvsphere("leaf", 1.0, (8, 6), tuple(q), scale=(0.1, 0.03, 0.07), mat=leafmat)
                parts.append(leaf)
    return join(parts, "ivy")


def main():
    ensure_dirs()
    reset()
    stone = pbr("stone", T.srgb('#a39d92'), rough=0.9)
    rune = pbr("rune", T.srgb('#b9a6ff'), rough=0.4, emissive=(0.72, 0.62, 1.0))
    vine = pbr("vine", T.srgb('#4b6b2e'), rough=0.9)
    leafmat = pbr("ivyleaf", T.srgb('#5f9a3a'), rough=0.8)
    ring = build_ring(stone)
    runes = build_runes(rune)
    base = build_base(stone)
    ivy = build_ivy(vine, leafmat)
    core = bpy.data.objects.new("core", None)
    core.location = CORE
    link(core)
    objs = [ring, runes, base, ivy]
    for o in objs:
        print("TRIS", o.name, tri_count([o]))
    export_glb(os.path.join(ASSETS, "portal.glb"), objs + [core])
    if "--previews" in ARGS:
        mask_preview_materials(skip=("rune", "vine", "ivyleaf"))
        preview_scene(scale=2.0, floor_color=(0.55, 0.62, 0.4))
        preview_row([ring, runes, base, ivy], os.path.join(PREVIEWS, "portal_parts.png"), gap=0.5, direction=(0.3, -1.8, 0.5))
        cam = frame_camera(objs, direction=(0.55, -1.8, 0.45), lens=45, margin=1.1)
        render_to(os.path.join(PREVIEWS, "portal.png"), cam)


if __name__ == "__main__":
    main()
