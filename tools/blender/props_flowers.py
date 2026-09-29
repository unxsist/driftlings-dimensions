"""Small instancing flowers -> assets/flowers.glb (flower_a daisy, flower_b buttercup, flower_c bells)
and a butterfly -> assets/butterfly.glb (node "butterfly" with children body, wing_l, wing_r).

flowers:   COLOR_0.rgb = tint, COLOR_0.a = wind weight (0 at the root -> 1 at the flower head).
butterfly: COLOR_0.rgb = wing pattern colour (wing material is white), COLOR_0.a = 0.
           wing_l / wing_r pivot at the wing root on the body; flap by rotating about the node's local Z
           (glTF +Z = forward along the body). The butterfly faces glTF +Z.
Run: Blender -b --factory-startup -P tools/blender/props_flowers.py -- [--previews]
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

ARGS = args()
TAU = 2 * math.pi


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def place(ob, loc=(0, 0, 0), rot=None):
    M = Matrix.Translation(Vector(loc))
    if rot is not None:
        M = M @ rot
    ob.matrix_world = M @ ob.matrix_world
    return ob


def petal(name, length, width, thick, mat, cup=0.0, seg=(6, 5)):
    """flattened, cupped petal/leaf lying along +Y from the origin."""
    ob = uvsphere(name, 1.0, seg, mat=mat)
    for v in ob.data.vertices:
        x, y, z = v.co
        t = (y + 1) / 2
        w = width * math.sin(math.pi * min(1.0, 0.15 + 0.85 * t)) ** 0.6
        v.co = Vector((x * w, t * length, z * thick + cup * (x * w / max(width, 1e-6)) ** 2 * length))
    return ob


def leaf_pair(mat, z=0.02, L=0.07):
    out = []
    for s in (1, -1):
        lf = petal("leaf", L, 0.016, 0.003, mat, cup=0.1)
        rot = Matrix.Rotation(math.radians(-90 * s), 4, 'Z') @ Matrix.Rotation(math.radians(35), 4, 'X')
        out.append(place(lf, (0.004 * s, 0, z), rot))
    return out


def finish(ob, height):
    def col(i, co, n):
        k = 0.8 + 0.2 * smoothstep(0, height * 0.6, co.z)
        return (k, k, k, smoothstep(0.0, height, co.z) ** 1.5)
    set_point_colors(ob, col)
    clean_attrs(ob)
    return ob


def daisy():
    stem_m = pbr("stem", srgb('#4f8f2e'), rough=0.8)
    white = pbr("petal_white", srgb('#fbf6ea'), rough=0.8)
    yellow = pbr("flower_yellow", srgb('#f5c02a'), rough=0.6)
    parts = [tube("stem", [(0, 0, 0), (0.008, 0.004, 0.1), (0.0, -0.01, 0.2)], 0.0055, stem_m, res=6)]
    parts += leaf_pair(stem_m)
    head = []
    for i in range(13):
        a = TAU * i / 13
        p = petal("p", 0.034, 0.009, 0.0025, white, cup=0.05)
        rot = Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(math.radians(12), 4, 'X')
        head.append(place(p, (0, 0, 0), rot))
    head.append(uvsphere("c", 0.012, (10, 6), (0, 0, 0.003), (1, 1, 0.6), yellow))
    tilt = Matrix.Translation((0, -0.01, 0.2)) @ Matrix.Rotation(math.radians(28), 4, 'X')
    for h in head:
        h.matrix_world = tilt @ h.matrix_world
    return finish(join(parts + head, "flower_a"), 0.21)


def buttercup():
    stem_m = pbr("stem", srgb('#4f8f2e'), rough=0.8)
    gold = pbr("buttercup", srgb('#ffd21f'), rough=0.3)
    parts = [tube("stem", [(0, 0, 0), (-0.006, 0.004, 0.09), (0.004, 0.0, 0.165)], 0.005, stem_m, res=6)]
    parts += leaf_pair(stem_m, 0.015, 0.05)
    head = []
    for i in range(5):
        a = TAU * i / 5
        p = petal("p", 0.036, 0.024, 0.004, gold, cup=0.25, seg=(8, 6))
        rot = Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(math.radians(55), 4, 'X')
        head.append(place(p, (0, 0, 0), rot))
    head.append(uvsphere("c", 0.008, (10, 6), (0, 0, 0.008), (1.4, 1.4, 1.0), pbr("flower_center", srgb('#9bb52c'))))
    tilt = Matrix.Translation((0.004, 0, 0.165)) @ Matrix.Rotation(math.radians(-15), 4, 'X')
    for h in head:
        h.matrix_world = tilt @ h.matrix_world
    return finish(join(parts + head, "flower_b"), 0.19)


def bells():
    stem_m = pbr("stem", srgb('#4f8f2e'), rough=0.8)
    lilac = pbr("bell_blue", srgb('#8a90ea'), rough=0.7)
    pts = [(0, 0, 0), (0.004, 0, 0.12), (0.03, 0, 0.225), (0.075, 0, 0.235), (0.1, 0, 0.205)]
    parts = [tube("stem", pts, 0.005, stem_m, res=8)]
    parts += leaf_pair(stem_m, 0.02, 0.08)
    prof = [(0.0, 0.0), (0.008, -0.002), (0.014, -0.01), (0.016, -0.022), (0.018, -0.032), (0.024, -0.038),
            (0.021, -0.041), (0.014, -0.036), (0.0, -0.034)]
    for (x, z, s) in ((0.035, 0.228, 0.8), (0.068, 0.236, 1.0), (0.1, 0.205, 1.1)):
        b = lathe("bell", [(r * s, zz * s) for r, zz in prof], seg=14, mat=lilac,
                  radial_fn=lambda r, zz, phi: (r * (1 + 0.12 * max(0, math.cos(phi * 5)) * (zz < -0.03)), zz))
        ped = tube("ped", [(0, 0, 0.012), (0, 0, 0.0)], 0.0022, stem_m, res=2)
        for o in (b, ped):
            place(o, (x, 0, z - 0.012))
        parts += [b, ped]
    return finish(join(parts, "flower_c"), 0.24)


# ---------------------------------------------------------------- butterfly
def wing(name, side):
    """flat fan mesh in the XY plane, root at the origin, extending along +X (mirrored for the right)."""
    NA, RINGS = 44, (0.3, 0.55, 0.75, 0.88, 0.95, 1.0)
    fore_c, fore_w, fore_r = math.radians(28), math.radians(42), 0.105
    hind_c, hind_w, hind_r = math.radians(-42), math.radians(36), 0.078

    def g(d, w):
        return max(0.0, math.cos(min(abs(d) / w, 1.0) * math.pi / 2)) ** 0.55

    def radius(th):
        return max(fore_r * g(th - fore_c, fore_w), hind_r * g(th - hind_c, hind_w), 0.01)
    bm = bmesh.new()
    ca = bm.verts.layers.float_color.new("COLOR_0")
    root = bm.verts.new((0, 0, 0))
    orange = (1.0, 0.36, 0.02)
    dark = (0.07, 0.04, 0.03)
    root[ca] = (*[c * 0.35 for c in orange], 0)
    rings = []
    ths = [math.radians(-95 + 190 * j / (NA - 1)) for j in range(NA)]
    for f in RINGS:
        ring = []
        for j, th in enumerate(ths):
            r = radius(th) * f
            # forward = -Y in Blender
            v = bm.verts.new((math.cos(th) * r, -math.sin(th) * r, 0.18 * r * r / 0.1))
            col = orange
            if f >= 0.88:
                col = dark
                # white spots along the dark border
                if f == 0.95 and j % 5 == 2:
                    col = (0.95, 0.93, 0.85)
            elif f <= 0.3:
                col = tuple(c * 0.6 for c in orange)
            # dark veins
            if 0.3 < f < 0.88 and j % 8 == 0:
                col = tuple(c * 0.45 for c in col)
            v[ca] = (*col, 0.0)
            ring.append(v)
        rings.append(ring)
    for j in range(NA - 1):
        bm.faces.new((root, rings[0][j], rings[0][j + 1]))
    for a, b in zip(rings, rings[1:]):
        for j in range(NA - 1):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if side < 0:
        for v in me.vertices:
            v.co.x = -v.co.x
        me.flip_normals()
    if sum(p.normal.z for p in me.polygons) < 0:
        me.flip_normals()
    wm = bpy.data.materials.get("wing") or pbr("wing", (1, 1, 1), rough=0.6)
    wm.use_backface_culling = False
    me.materials.append(wm)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    me.color_attributes.active_color = me.color_attributes["COLOR_0"]
    return ob


def butterfly():
    bodym = pbr("butterfly_body", srgb('#3a2a22'), rough=0.8)
    root = bpy.data.objects.new("butterfly", None)
    link(root)
    thorax = uvsphere("thorax", 0.011, (12, 8), (0, -0.012, 0), (1, 1.3, 1), bodym)
    abdomen = uvsphere("abdomen", 0.009, (12, 8), (0, 0.028, -0.002), (1, 3.2, 1), bodym)
    headb = uvsphere("headb", 0.008, (10, 6), (0, -0.03, 0.002), (1, 1, 1), bodym)
    ant = [tube("ant", [(0.002 * s, -0.035, 0.005), (0.012 * s, -0.055, 0.02), (0.02 * s, -0.065, 0.03)],
                0.0012, bodym, res=4, bevel_res=0) for s in (1, -1)]
    knobs = [uvsphere("knob", 0.0035, (8, 5), (0.02 * s, -0.065, 0.03), mat=bodym) for s in (1, -1)]
    body = join([thorax, abdomen, headb] + ant + knobs, "body")
    set_point_colors(body, lambda i, co, n: (1, 1, 1, 0))
    wl = wing("wing_l", 1)
    wr = wing("wing_r", -1)
    wl.location = (0.006, -0.008, 0.004)
    wr.location = (-0.006, -0.008, 0.004)
    for o in (body, wl, wr):
        o.parent = root
    return root, body, wl, wr


def main():
    ensure_dirs()
    reset()
    fl = [daisy(), buttercup(), bells()]
    for o in fl:
        d = o.dimensions
        print("TRIS", o.name, tri_count([o]), "dims %.3f x %.3f x %.3f" % (d.x, d.y, d.z))
    export_glb(os.path.join(ASSETS, "flowers.glb"), fl)
    root, body, wl, wr = butterfly()
    print("TRIS butterfly", tri_count([body, wl, wr]))
    export_glb(os.path.join(ASSETS, "butterfly.glb"), [root, body, wl, wr])
    if "--previews" in ARGS:
        mask_preview_materials(sheen=0.0)
        preview_scene(scale=0.2)
        root.location = (0.35, 0.1, 0.15)
        wl.rotation_euler = (0, math.radians(-25), 0)
        wr.rotation_euler = (0, math.radians(25), 0)
        preview_row(fl, os.path.join(PREVIEWS, "flowers.png"), gap=0.05, direction=(0.5, -1.7, 0.6))
        for o in fl:
            o.hide_render = True
        root.location = (0, 0, 0.05)
        cam = camera("bc", (0.12, -0.22, 0.28), (0, 0, 0.05), lens=60)
        bpy.context.scene.render.resolution_x = bpy.context.scene.render.resolution_y = 600
        render_to(os.path.join(PREVIEWS, "butterfly.png"), cam)


main()
