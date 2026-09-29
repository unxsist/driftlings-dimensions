"""Curved wooden footbridge -> assets/bridge.glb  (meshes: bridge, plank)

bridge: ~4 long (glTF X), ~1.2 wide (glTF Z), arched deck. Deck top height (glTF Y) at x:
        y = 0.32 * (1 - (x / 2)^2)   for |x| <= 2   (ends flush with the ground at x = +-2).
        Irregular planks, two stringers, posts and sagging rope rails.
plank:  one slightly bowed plank ~0.5 (x) x 0.12 (y) x 0.35 (z) for the Builder; origin at bottom centre.
COLOR_0.rgb = per-plank tint variation / baked occlusion, COLOR_0.a = edge mask (1 at plank edges & ends)
Run: Blender -b --factory-startup -P tools/blender/props_bridge.py -- [--previews]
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

ARGS = args()
L, H, WID = 4.0, 0.32, 1.2


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def deck_z(x):
    return H * (1 - (x / (L / 2)) ** 2)


def deck_slope(x):
    return -2 * H * x / (L / 2) ** 2


def rounded_box(name, sx, sy, sz, bevel=0.018, seg=2, mat=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=bevel, segments=seg, affect='EDGES',
                    profile=0.5)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def plank_obj(name, length, width, thick, rnd, mat, bow=0.0):
    """plank along Y (length) x width along X; subdivided along the length for bow/warp."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * width, v.co.y * length, v.co.z * thick))
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).y) > 0.1],
                              cuts=2, use_grid_fill=True)
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_boundary is False and
                              abs(e.calc_face_angle(0)) > 1.2], offset=min(0.016, thick * 0.3), segments=1,
                    affect='EDGES', profile=0.5)
    warp = rnd.uniform(-0.012, 0.012)
    off = Vector((rnd.uniform(0, 30), rnd.uniform(0, 30), 0))
    for v in bm.verts:
        t = v.co.y / (length / 2)
        v.co.z += bow * (1 - t * t) + warp * t
        v.co.x *= 1 + 0.06 * noise.noise(Vector((0, v.co.y * 3, 0)) + off)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def plank_colors(ob, tint, edge_w=0.02):
    me = ob.data
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    off = Vector((tint * 40, 0, 0))

    def col(i, co, n):
        e = min(co.x - x0, x1 - co.x, co.y - y0, y1 - co.y)
        edge = 1 - smoothstep(0.0, edge_w, e)
        grain = 0.92 + 0.1 * noise.noise(Vector((co.x * 25, co.y * 2.5, 0)) + off)
        k = tint * grain * (1 - 0.18 * edge)
        return (k, k * 0.97, k * 0.92, edge)
    set_point_colors(ob, col)


def build_bridge():
    rnd = random.Random(8)
    wood = pbr("wood", srgb('#9c7048'), rough=0.8)
    dark = pbr("wood_dark", srgb('#6f4a2c'), rough=0.85)
    rope = pbr("rope", srgb('#cfae74'), rough=0.9)
    parts = []
    # planks
    x = -L / 2 + 0.02
    while x < L / 2 - 0.1:
        w = rnd.uniform(0.2, 0.27)
        if x + w > L / 2 - 0.02:
            w = L / 2 - 0.02 - x
        cx = x + w / 2
        th = 0.07
        pl = plank_obj("pl", WID + rnd.uniform(-0.05, 0.08), w - 0.025, th, rnd, wood)
        plank_colors(pl, rnd.uniform(0.82, 1.08))
        ang = math.atan(deck_slope(cx))
        M = (Matrix.Translation((cx, rnd.uniform(-0.04, 0.04), deck_z(cx) - th / 2 + rnd.uniform(-0.006, 0.004)))
             @ Matrix.Rotation(-ang, 4, 'Y') @ Matrix.Rotation(math.radians(rnd.uniform(-2.5, 2.5)), 4, 'Z')
             @ Matrix.Rotation(math.radians(rnd.uniform(-1.2, 1.2)), 4, 'X'))
        pl.matrix_world = M
        parts.append(pl)
        x += w
    # stringers under the deck
    for y in (-0.42, 0.42):
        pts = [(xx, y, deck_z(xx) - 0.11) for xx in [-L / 2 - 0.05 + i * (L + 0.1) / 8 for i in range(9)]]
        s = tube("stringer", pts, 0.055, dark, res=6, bevel_res=1)
        for v in s.data.vertices:
            v.co.z = max(v.co.z, -0.04)
        set_point_colors(s, lambda i, co, n: (0.85, 0.85, 0.85, 0.0))
        parts.append(s)
    # posts + rope rails
    post_x = [-1.85, -0.95, 0.0, 0.95, 1.85]
    for y in (-0.6, 0.6):
        tops = []
        for px in post_x:
            z0 = deck_z(px) - 0.12
            ht = 0.55 + rnd.uniform(-0.03, 0.03)
            lean = rnd.uniform(-0.02, 0.02)
            p = tube("post", [(px, y, z0), (px + lean, y + 0.01 * (1 if y > 0 else -1), z0 + ht)], 0.055, dark,
                     res=2, bevel_res=2)
            knob = uvsphere("knob", 0.062, (10, 5), (px + lean, y + 0.01 * (1 if y > 0 else -1), z0 + ht),
                            (1, 1, 0.7), dark)
            for o in (p, knob):
                set_point_colors(o, lambda i, co, n: (0.9, 0.9, 0.9, 0.0))
            parts += [p, knob]
            tops.append(Vector((px + lean, y, z0 + ht - 0.07)))
            # rope wrap around the post
            wrap = tube("wrap", [(px + lean + 0.05 * math.cos(a), y + 0.05 * math.sin(a), z0 + ht - 0.07 +
                                  0.01 * math.sin(a * 2)) for a in [i * math.pi / 3 for i in range(7)]],
                        0.017, rope, res=2, bevel_res=1)
            parts.append(wrap)
        for a, b in zip(tops, tops[1:]):
            pts = []
            for i in range(7):
                t = i / 6
                p = a.lerp(b, t)
                p.z -= 0.07 * 4 * t * (1 - t)  # sag
                pts.append(tuple(p))
            r = tube("rope", pts, 0.017, rope, res=3, bevel_res=1)
            parts.append(r)
    for o in parts:
        if "COLOR_0" not in o.data.color_attributes:
            set_point_colors(o, lambda i, co, n: (0.95 + 0.1 * math.sin(co.x * 90 + co.z * 40), ) * 3 + (0.0,))
    br = join(parts, "bridge")
    clean_attrs(br)
    return br


def build_plank():
    rnd = random.Random(3)
    wood = pbr("wood", srgb('#9c7048'), rough=0.8)
    # 0.5 long (X) x 0.35 deep (Y) x 0.06 thick, bowed up by 0.05 => ~0.12 tall
    pl = plank_obj("plank", 0.5, 0.35, 0.06, rnd, wood, bow=0.05)
    for v in pl.data.vertices:  # length onto X
        v.co = Vector((v.co.y, -v.co.x, v.co.z))
    pl.data.update()
    lo = min(v.co.z for v in pl.data.vertices)
    for v in pl.data.vertices:
        v.co.z -= lo
    plank_colors(pl, 1.0, 0.025)
    return pl


def main():
    ensure_dirs()
    reset()
    br = build_bridge()
    pl = build_plank()
    for o in (br, pl):
        d = o.dimensions
        print("TRIS", o.name, tri_count([o]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z))
    export_glb(os.path.join(ASSETS, "bridge.glb"), [br, pl])
    if "--previews" in ARGS:
        mask_preview_materials(mask_color=srgb('#4a3020'))
        preview_scene(scale=2.0, floor_color=(0.3, 0.42, 0.2))
        pl.location = (0, -1.3, 0)
        cam = frame_camera([br, pl], direction=(0.7, -1.6, 0.9), lens=45, margin=1.0)
        render_to(os.path.join(PREVIEWS, "bridge.png"), cam)
        cam2 = camera("c2", (0.55, -1.9, 0.55), (0, -1.3, 0.05), lens=60)
        render_to(os.path.join(PREVIEWS, "plank.png"), cam2)


main()
