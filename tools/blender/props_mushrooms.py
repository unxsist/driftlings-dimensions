"""Cute toadstools -> assets/mushrooms.glb  (mush_a, mush_b, mush_c; origin at the base)

COLOR_0.rgb = tint, COLOR_0.a = emissive mask (1 on the gills, ~0.35 on the cap dots) so the game can
make them glow at dusk.
Run: Blender -b --factory-startup -P tools/blender/props_mushrooms.py -- [--previews]
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

ARGS = args()


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# (stem profile, cap profile (top then underside back to the axis), cap colour, dot colour, dots, bend, tilt)
SPECS = {
    "mush_a": dict(
        stem=[(0, 0), (0.05, 0), (0.057, 0.014), (0.05, 0.05), (0.043, 0.12), (0.04, 0.2), (0, 0.215)],
        cap=[(0, 0.345), (0.05, 0.34), (0.095, 0.318), (0.13, 0.284), (0.152, 0.244), (0.16, 0.212),
             (0.154, 0.196), (0.13, 0.196), (0.09, 0.204), (0.05, 0.214), (0, 0.22)],
        cap_mat="red", dots=8, dot_r=(0.018, 0.028), bend=0.0, tilt=5),
    "mush_b": dict(
        stem=[(0, 0), (0.034, 0), (0.038, 0.012), (0.03, 0.06), (0.026, 0.2), (0.025, 0.33), (0, 0.345)],
        cap=[(0, 0.445), (0.035, 0.44), (0.064, 0.418), (0.084, 0.385), (0.096, 0.35), (0.1, 0.33),
             (0.092, 0.322), (0.06, 0.328), (0.03, 0.334), (0, 0.338)],
        cap_mat="cream", dots=6, dot_r=(0.012, 0.018), bend=0.18, tilt=-8),
    "mush_c": dict(
        stem=[(0, 0), (0.074, 0), (0.08, 0.016), (0.072, 0.06), (0.066, 0.11), (0, 0.13)],
        cap=[(0, 0.25), (0.08, 0.245), (0.145, 0.222), (0.19, 0.19), (0.21, 0.16), (0.212, 0.142),
             (0.198, 0.134), (0.15, 0.136), (0.09, 0.142), (0, 0.15)],
        cap_mat="red", dots=10, dot_r=(0.022, 0.034), bend=0.0, tilt=3),
}


def gills_ridges(r, z, phi):
    return r, z


def build(name, sp, seed):
    rnd = random.Random(seed)
    stem = lathe(name + "_stem", sp["stem"], seg=16, mat=CREAM)
    cap_mat = RED if sp["cap_mat"] == "red" else CREAM
    dot_mat = CREAM if sp["cap_mat"] == "red" else RED
    rim_z = min(z for r, z in sp["cap"])
    top_r = max(r for r, z in sp["cap"])

    def ridges(r, z, phi):
        # gill ridges on the underside
        under = z < rim_z + 0.03 and r < top_r * 0.93 and r > 0.01
        return r, z + (0.004 * math.cos(phi * 24) if under else 0.0)
    cap = lathe(name + "_cap", sp["cap"], seg=24, mat=cap_mat, radial_fn=ridges)
    cap.data.materials.append(CREAM)
    for p in cap.data.polygons:
        if p.normal.z < -0.35:
            p.material_index = 1
    # dots on the cap top
    bm = bmesh.new()
    bm.from_mesh(cap.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    top_z = max(z for r, z in sp["cap"])
    centre = Vector((0, 0, rim_z))
    dots = []
    tries = 0
    placed = []
    while len(dots) < sp["dots"] and tries < 200:
        tries += 1
        th = math.radians(rnd.uniform(10, 72))
        a = rnd.uniform(0, 2 * math.pi)
        d = Vector((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
        hit = bvh.ray_cast(centre + d * 2, -d)
        if hit[0] is None:
            continue
        p, n = hit[0], hit[1]
        rr = rnd.uniform(*sp["dot_r"])
        if any((p - q).length < (rr + r2) * 1.3 for q, r2 in placed):
            continue
        placed.append((p, rr))
        dob = uvsphere(name + "_dot", rr, (10, 6), mat=dot_mat, scale=(1, 1, 0.35))
        rot = Vector((0, 0, 1)).rotation_difference(n).to_matrix().to_4x4()
        dob.matrix_world = Matrix.Translation(p - n * rr * 0.12) @ rot
        dots.append(dob)
    # tilt the cap (+dots) a little, bend the stem
    tilt = Matrix.Rotation(math.radians(sp["tilt"]), 4, 'Y')
    stem_top = max(z for r, z in sp["stem"])
    bend = sp["bend"]
    for v in stem.data.vertices:
        v.co.x += bend * (v.co.z / stem_top) ** 2 * stem_top * 0.5
    cap_off = Vector((bend * stem_top * 0.5, 0, 0))
    pivot = Vector((0, 0, rim_z))
    M = Matrix.Translation(pivot + cap_off) @ tilt @ Matrix.Translation(-pivot)
    for o in [cap] + dots:
        o.matrix_world = M @ o.matrix_world
    ob = join([stem, cap] + dots, name)
    me = ob.data
    # colours: glow mask on gills (+ faint on dots)
    mask = [0.0] * len(me.vertices)
    for p in me.polygons:
        mat = me.materials[p.material_index].name
        if mat == "mush_cream" and p.normal.z < -0.35 and p.center.z > rim_z - 0.03:
            for vi in p.vertices:
                mask[vi] = 1.0
    h = max(v.co.z for v in me.vertices)

    def col(i, co, n):
        k = 0.75 + 0.25 * smoothstep(0.0, 0.08, co.z)
        cap_top = smoothstep(rim_z, h, co.z)
        k *= 0.92 + 0.14 * cap_top
        return (k, k * 0.98, k * 0.95, mask[i])
    set_point_colors(ob, col)
    # dots: faint glow too
    attr = me.color_attributes["COLOR_0"]
    for p in me.polygons:
        if me.materials[p.material_index].name != sp["cap_mat"] and p.normal.z > 0 and p.center.z > rim_z + 0.01:
            for vi in p.vertices:
                c = list(attr.data[vi].color)
                c[3] = max(c[3], 0.35)
                attr.data[vi].color = c
    clean_attrs(ob)
    return ob


def main():
    ensure_dirs()
    objs = [build(n, sp, i + 1) for i, (n, sp) in enumerate(SPECS.items())]
    for o in objs:
        d = o.dimensions
        print("TRIS", o.name, tri_count([o]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z))
    export_glb(os.path.join(ASSETS, "mushrooms.glb"), objs)
    if "--previews" in ARGS:
        mask_preview_materials(mask_color=srgb('#ffd27a'), emit=True)
        preview_scene(scale=0.5, world=(0.25, 0.27, 0.35))
        preview_row(objs, os.path.join(PREVIEWS, "mushrooms.png"), gap=0.08, direction=(0.6, -1.7, 0.35))


reset()
RED = pbr("mush_red", srgb('#c42619'), rough=0.6)
CREAM = pbr("mush_cream", srgb('#f5e8cc'), rough=0.8)
main()
