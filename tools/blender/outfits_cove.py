"""Coral Cove outfit for the V5 Driftling -> assets/outfits_cove.glb  (same conventions as outfits.py)

  Blender -b --factory-startup -P tools/blender/outfits_cove.py -- [--previews] [--no-export]

The V5 Driftling is rebuilt in this session (outfits.v5_model()), so each piece is fitted to its real head and
body surfaces. Parts (one object each, top-level nodes):

  cove_hat   hat        a woven straw sun hat: a rounded crown and a wide brim in honey straw coils (lighter and
                        darker rows, the colour in COLOR_0), the brim turned up a little at the front so the face
                        stays readable from the game camera, a coral ribbon band and a pink hibiscus with a
                        butter stamen on her left side
  cove_lei   slot_neck  a felt flower lei resting on the shoulders and dipping down the chest: coral, peach,
                        butter and pink blossoms with butter hearts, green leaves tucked between

Attach convention: exactly as outfits.py. Each part's origin is the HEAD of its bone, its geometry is in the
Driftling's rest space (glTF: +Y up, +Z forward, +X = the Driftling's left). Bone heads (glTF): hat (0, 1.0309, 0),
slot_neck (0, 0.56, 0.02). `hat` has an identity rest rotation; slot_neck needs part.quaternion
(0, 0.7071068, 0.7071068, 0) (x, y, z, w), or parent it to `chest` at (0, 0.105, 0.02). The glTF extras carry
{slot, world: "cove", attach_quaternion}.
Materials: outfit_felt only (white; the colour lives in COLOR_0.rgb = colour x baked AO). COLOR_0.a = seam mask
(1 on the brim's edge, 0 elsewhere). Budgets: <= 600 tris per part.
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa
import outfits as OF
from outfits import Kit, band, hit_towards, lin, BONE, to_bone
import props_meadow as MD

ARGS = args()
TAU = 2 * math.pi

COL = dict(
    straw=lin('#ecbd62'), straw_dark=lin('#c98a42'), straw_light=lin('#f6d58a'),
    coral=lin('#ff6e58'), peach=lin('#ffa56c'), butter=lin('#ffc93c'), pink=lin('#ff8cb4'),
    hibiscus=lin('#ff7e9a'), hibiscus_heart=lin('#d8405e'), leaf=lin('#5fa83a'), leaf_dark=lin('#3f8a2c'),
)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def round_flower(name, c, up, R, mat_, petals=5, seg=20, cup=0.3):
    """A felt blossom with round petals (a closed, gently cupped disc facing `up`). Vertex `seg` is the top
    centre (the heart), so a per-vertex colour can tint it."""
    up = Vector(up).normalized()
    a0 = Vector((1, 0, 0)) if abs(up.x) < 0.9 else Vector((0, 1, 0))
    u = (a0 - up * a0.dot(up)).normalized()
    v = up.cross(u)
    c = Vector(c)
    bm = bmesh.new()
    ring = []
    for i in range(seg):
        a = TAU * i / seg
        r = R * (0.48 + 0.52 * abs(math.cos(petals * a / 2)) ** 0.5)
        ring.append(bm.verts.new(c + (u * math.cos(a) + v * math.sin(a)) * r + up * cup * R * (r / R) ** 2))
    top = bm.verts.new(c + up * R * 0.1)
    bot = bm.verts.new(c - up * R * 0.12)
    for i in range(seg):
        bm.faces.new((top, ring[i], ring[(i + 1) % seg]))
        bm.faces.new((bot, ring[(i + 1) % seg], ring[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


# ================================================================ the straw sun hat
def cove_hat(M, V):
    kit = Kit("cove_hat")
    head = V["head"]
    cy = 0.0
    SEG = 18
    z_rim = 0.93
    rim_r = []
    for j in range(SEG):
        a = TAU * j / SEG
        d = Vector((math.cos(a), math.sin(a), 0))
        r = 0.0
        for z in (z_rim, z_rim + 0.03):
            h, _ = hit_towards(head, Vector((0, cy, z)) + d * 0.8, Vector((0, cy, z)))
            r = max(r, Vector((h.x, h.y - cy, 0)).length if h else 0.24)
        rim_r.append(r + 0.012)
    # smooth the rim (the hair clumps make it lumpy)
    rim_r = [0.5 * rim_r[j] + 0.25 * (rim_r[j - 1] + rim_r[(j + 1) % SEG]) for j in range(SEG)]

    def front(a):
        return max(0.0, -math.sin(a)) ** 2
    # the crown: coiled straw rows (alternating tone per ring), rounded up over the sprout
    prof = [(1.0, z_rim), (0.97, z_rim + 0.06), (0.9, z_rim + 0.12), (0.74, z_rim + 0.18), (0.44, z_rim + 0.215), (0.0, z_rim + 0.225)]
    bm = bmesh.new()
    rings, cols = [], []
    for ri, (k, z) in enumerate(prof):
        if k == 0:
            rings.append([bm.verts.new((0, cy, z))])
            cols.append((COL["straw_light"], 0.0))
            continue
        ring = []
        for j in range(SEG):
            a = TAU * j / SEG
            r = rim_r[j] * k
            ring.append(bm.verts.new((math.cos(a) * r, cy + math.sin(a) * r, z)))
            cols.append((COL["straw"] if ri % 2 else COL["straw_dark"], 0.0))
        rings.append(ring)
    for a_, b_ in zip(rings, rings[1:]):
        for j in range(SEG):
            if len(b_) == 1:
                bm.faces.new((a_[j], a_[(j + 1) % SEG], b_[0]))
            else:
                bm.faces.new((a_[j], a_[(j + 1) % SEG], b_[(j + 1) % SEG], b_[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("hat_crown")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["felt"])
    crown = mesh_object("hat_crown", me)
    shade_smooth(crown)
    if sum(p.normal.z for p in me.polygons) < 0:
        me.flip_normals()
    kit.add(crown, cols)
    crown_bvh = BVHTree.FromObject(crown, bpy.context.evaluated_depsgraph_get())
    # the brim: wide, drooping a little at the sides and back, turned up at the front, a wavy edge
    W = 0.16
    ts = (0.0, 0.5, 1.0)
    bm = bmesh.new()
    top, bot, cols = {}, {}, []

    def brim_z(a, t):
        lift = (0.085 * front(a) - 0.04 * (1 - front(a))) * t ** 1.4
        return z_rim - 0.004 + lift + (0.01 * math.sin(a * 5 + 0.5) * t ** 2)
    for ti, t in enumerate(ts):
        for j in range(SEG):
            a = TAU * j / SEG
            r = rim_r[j] - 0.004 + W * t * (1 - 0.12 * front(a))
            p = Vector((math.cos(a) * r, cy + math.sin(a) * r, brim_z(a, t)))
            top[ti, j] = bm.verts.new(p)
            cols.append((COL["straw_dark"] if ti == 1 else COL["straw"], 1.0 if ti == 2 else 0.0))
    for ti in (0, 2):
        for j in range(SEG):
            p = top[ti, j].co - Vector((0, 0, 0.014))
            bot[ti, j] = bm.verts.new(p)
            cols.append((COL["straw_dark"], 1.0 if ti == 2 else 0.0))
    for j in range(SEG):
        j1 = (j + 1) % SEG
        for ti in (0, 1):
            bm.faces.new((top[ti, j], top[ti, j1], top[ti + 1, j1], top[ti + 1, j]))
        bm.faces.new((bot[2, j], bot[2, j1], bot[0, j1], bot[0, j]))
        bm.faces.new((top[2, j], top[2, j1], bot[2, j1], bot[2, j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("hat_brim")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["felt"])
    brim = mesh_object("hat_brim", me)
    shade_smooth(brim)
    if me.polygons[0].normal.z < 0:   # the first face is on the brim's top: it must face up
        me.flip_normals()
    kit.add(brim, cols)

    def on_crown(a, z, off):
        d = Vector((math.cos(a), math.sin(a), 0))
        h = crown_bvh.ray_cast(Vector((0, cy, z)) + d * 0.8, -d, 1.0)
        if h[0] is None:
            return Vector((0, cy, z)) + d * 0.3, d
        return h[0] + h[1] * off, h[1]
    # the coral ribbon band round the crown
    pts, wds = [], []
    for j in range(SEG):
        a = TAU * j / SEG
        p, n = on_crown(a, z_rim + 0.04, 0.006)
        pts.append(p)
        wds.append(Vector((0, 0, 1)))
    ob, vc = band("hat_band", pts, wds, 0.03, 0.007, [COL["coral"]], M["felt"], cs=4, closed=True)
    kit.add(ob, vc)
    # a pink hibiscus on her left side (+X), a little toward the front, with a stamen and two leaves
    a = -0.62
    p, n = on_crown(a, z_rim + 0.045, 0.012)
    up = (n + Vector((0, -0.3, 0.45))).normalized()
    R = 0.085
    fl = round_flower("hibiscus", p + up * 0.01, up, R, M["felt"], petals=5, seg=20, cup=0.35)
    kit.add(fl, lambda i, co: ((COL["hibiscus_heart"] if i == 20 else COL["hibiscus"]), 0.0))
    st0 = p + up * 0.02
    st1 = st0 + (up * 0.9 + Vector((0, -0.4, 0.2))).normalized() * 0.055
    kit.add(OF.tube_bm("stamen", [st0, st1], 0.006, M["felt"], sides=4), (COL["hibiscus_heart"], 0.0))
    kit.add(OF.ellipsoid("pollen", st1, (0.011, 0.011, 0.011), M["felt"], seg=(6, 3)), (COL["butter"], 0.0))
    for s in (-1, 1):
        d = (n.cross(Vector((0, 0, 1))).normalized() * s * 0.8 + Vector((0, 0, -0.3)) + n * 0.2).normalized()
        lf = MD.leaf("hleaf", p - up * 0.005 + d * 0.02, d, n, 0.075, 0.04, M["felt"], cup=0.2)
        kit.add(lf, (COL["leaf"], 0.0))
    return kit.finish(occluders=[V["body"]], dist=0.06)


# ================================================================ the flower lei
def cove_lei(M, V):
    kit = Kit("cove_lei")
    full = V["full"]
    N = 12
    petal_cols = [COL["coral"], COL["butter"], COL["pink"], COL["peach"]]
    hearts = [COL["butter"], COL["coral"], COL["butter"], COL["butter"]]
    ring = []
    for k in range(N):
        a = -math.pi / 2 + TAU * k / N
        d = Vector((math.cos(a), math.sin(a), 0))
        fr = max(0.0, -math.sin(a))                       # 1 at the front (-Y)
        z = 0.535 - 0.075 * fr ** 1.6 + 0.01 * (1 - fr)
        best = None
        for zz in (z, z + 0.03):
            h, nn = hit_towards(full, Vector((0, 0, zz)) + d * 0.7, Vector((0, 0, zz)))
            if h is not None and (best is None or Vector((h.x, h.y, 0)).length > Vector((best[0].x, best[0].y, 0)).length):
                best = (Vector((h.x, h.y, z)), nn)
        if best is None:
            best = (d * 0.16 + Vector((0, 0, z)), d)
        p, nn = best
        ring.append((p, nn, d, a))
    for k, (p, nn, d, a) in enumerate(ring):
        up = (d * 0.75 + Vector((0, 0, 0.7))).normalized()
        c = p + d * 0.03 + Vector((0, 0, 0.012))
        R = 0.06
        fl = round_flower("lei_f", c, up, R, M["felt"], petals=5, seg=20, cup=0.3)
        pc, hc = petal_cols[k % 4], hearts[k % 4]
        kit.add(fl, lambda i, co, pc=pc, hc=hc: ((hc if i == 20 else pc), 0.0))


        if k % 2 == 0:
            q = (p + ring[(k + 1) % N][0]) / 2
            dd = ((d + ring[(k + 1) % N][2]) / 2).normalized()
            ld = (dd * 0.8 + Vector((0, 0, -0.45))).normalized()
            lf = MD.leaf("lei_leaf", q + dd * 0.035, ld, (dd + Vector((0, 0, 0.8))).normalized(), 0.07, 0.036, M["felt"], cup=0.2)
            kit.add(lf, (COL["leaf"] if k % 4 == 0 else COL["leaf_dark"], 0.0))
    return kit.finish(occluders=[V["body"]], dist=0.06)


def build_all(M, V):
    return [("cove", "hat", cove_hat(M, V), None), ("cove", "slot_neck", cove_lei(M, V), None)]


# ---------------------------------------------------------------- previews
def previews(parts, V):
    os.makedirs(OF.SCRATCH, exist_ok=True)
    body, face = V["body"], V["face"]
    for world, slot, ob, light in parts:
        ob.location = BONE[slot]
    felt_preview_materials(skip=("eye_black", "eye_shine", "outfit_brass", "outfit_glass", "outfit_lamp_glow", "outfit_lantern_glow"))
    preview_scene(world=(0.62, 0.5, 0.62), floor_color=(0.5, 0.36, 0.2), res=620)
    bpy.data.objects["preview_floor"].scale = (5, 5, 1)
    bpy.context.scene.view_settings.exposure = -0.5
    OF.preview_lights()
    views = {"front": ((0.0, -1.0, 0.18), (0, 0, 0.62), 3.1, 50),
             "three_quarter": ((0.75, -0.85, 0.42), (0, 0, 0.62), 3.1, 50),
             "side": ((1.0, 0.12, 0.12), (0, 0, 0.62), 3.1, 50),
             "back": ((-0.55, 0.85, 0.5), (0, 0, 0.62), 3.1, 50),
             "game": ((0.3, -0.82, 0.62), (0, 0, 0.55), 5.5, 50)}
    shots = OF.render_views([body, face], "cove", views)
    close = {"cu_front": ((0.25, -1.0, 0.3), (0, 0, 0.78), 1.6, 50), "cu_side": ((1.0, -0.25, 0.35), (0, 0, 0.78), 1.6, 50),
             "cu_back": ((-0.6, 0.8, 0.45), (0, 0, 0.75), 1.6, 50), "cu_top": ((0.2, -0.6, 1.0), (0, 0, 0.8), 1.7, 50),
             "cu_left": ((-1.0, -0.4, 0.3), (0, 0, 0.78), 1.6, 50)}
    shots += OF.render_views([body, face], "close_cove", close)
    contact_sheet(shots, os.path.join(PREVIEWS, "outfits_cove.png"), cols=5)
    for world, slot, ob, light in parts:
        ob.location = (0, 0, 0)


def main():
    ensure_dirs()
    reset()
    V = OF.v5_model()
    M = OF.make_materials()
    parts = build_all(M, V)
    OF.report(parts)
    for world, slot, ob, light in parts:
        to_bone(ob, slot, world, light)
    if "--no-export" not in ARGS:
        export_glb(os.path.join(ASSETS, "outfits_cove.glb"), [p[2] for p in parts], extra=dict(export_extras=True))
    if "--previews" in ARGS:
        previews(parts, V)


if __name__ == "__main__":
    main()
