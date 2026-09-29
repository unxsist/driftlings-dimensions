"""Smooth pebble-like boulders -> assets/rocks.glb  (rock_a .. rock_d, origin at bottom centre)

COLOR_0.rgb = tint (soft mottling + darker contact shadow at the base), COLOR_0.a = moss mask (tops).
Run: Blender -b --factory-startup -P tools/blender/props_rocks.py -- [--previews]
"""
import bpy
import math
import os
import random
import sys
from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

ARGS = args()
K = 1.0 / 0.575


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def ell(co, rx, ry, rz):
    m = max(rx, ry, rz)
    return dict(type='ELLIPSOID', co=co, radius=m * K, size=(rx / m, ry / m, rz / m), stiffness=2.0)


# name: (seed, list of (offset, radii), target tris)
ROCKS = {
    "rock_a": (1, [((0, 0, 0.42), (0.62, 0.52, 0.5)), ((0.28, 0.1, 0.62), (0.34, 0.32, 0.3)),
                   ((-0.3, -0.12, 0.3), (0.36, 0.34, 0.28))], 700),     # big rounded boulder ~1.3 wide
    "rock_b": (2, [((0, 0, 0.3), (0.42, 0.36, 0.36)), ((0.14, -0.1, 0.46), (0.22, 0.22, 0.2))], 520),
    "rock_c": (3, [((0, 0, 0.18), (0.27, 0.23, 0.2))], 360),          # small pebble
    "rock_d": (4, [((0, 0, 0.16), (0.78, 0.5, 0.22)), ((0.35, 0.12, 0.2), (0.34, 0.3, 0.2)),
                   ((-0.38, -0.05, 0.17), (0.3, 0.28, 0.16))], 640),  # flat slab
}


def build_rock(name, seed, blobs, target):
    rnd = random.Random(seed)
    els = [ell(o, *r) for o, r in blobs]
    me = metaball_mesh(name, els, resolution=0.025)
    ob = mesh_object(name, me)
    # pebble irregularity: low-frequency bumps, then flatten the underside
    off = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
    for v in ob.data.vertices:
        c = v.co
        d = noise.noise(c * 1.6 + off) * 0.06 + noise.noise(c * 4 + off) * 0.015
        v.co = c + v.normal * d
    lo = min(v.co.z for v in ob.data.vertices)
    for v in ob.data.vertices:
        v.co.z = max(v.co.z - lo, 0.04)  # flat-ish contact patch, healed by the remesh below
    soften(ob, voxel=0.02, smooth_iters=8, smooth_factor=0.7)
    lo = min(v.co.z for v in ob.data.vertices)
    for v in ob.data.vertices:
        v.co.z -= lo
    soften(ob, voxel=0, smooth_iters=0, target_faces=target)
    ob.data.update()
    h = max(v.co.z for v in ob.data.vertices)

    def col(i, co, n):
        mott = 0.9 + 0.18 * noise.noise(co * 3 + off) + 0.06 * noise.noise(co * 11 + off)
        base = 0.72 + 0.28 * smoothstep(0.0, 0.12, co.z)
        k = mott * base
        warm = 0.03 * noise.noise(co * 1.3 + off * 2)
        m = n.z * 0.8 + 0.5 * noise.noise(co * 3.0 + off) + 0.2 * noise.noise(co * 9.0 + off)
        moss = smoothstep(0.42, 0.62, m) * smoothstep(0.3 * h, 0.75 * h, co.z)
        return (k * (1 + warm), k, k * (1 - warm), moss)
    set_point_colors(ob, col)
    ob.data.materials.append(pbr("rock", srgb('#a39d8e'), rough=0.85))
    return ob


def main():
    ensure_dirs()
    reset()
    rocks = [build_rock(n, *v) for n, v in ROCKS.items()]
    for r in rocks:
        d = r.dimensions
        print("TRIS", r.name, tri_count([r]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z))
    export_glb(os.path.join(ASSETS, "rocks.glb"), rocks)
    if "--previews" in ARGS:
        mask_preview_materials(mask_color=srgb('#4d6b22'))
        preview_scene(scale=1.5)
        preview_row(rocks, os.path.join(PREVIEWS, "rocks.png"), gap=0.3)


main()
