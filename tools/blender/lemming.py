"""Driftlings v2 - felt plush lemming.

Builds the model (metaball shells -> voxel remesh -> smooth -> decimate), the rig,
procedural part-aware skin weights, all animations, and exports
apps/game/public/assets/lemming.glb (+ umbrella.glb, tools.glb).

Run:  Blender -b --factory-startup -P tools/blender/lemming.py -- [--variant v1|v2|v3] [--previews] [--no-anim] [--sheet]
  --variant v0 (default) = the original lemming.glb (+ umbrella.glb, tools.glb);
  --variant vN builds lemming_vN.glb from lemming_variants.py (same bones, clips and materials);
  --variant v4 delegates to lemming_v4.py.
Blender coords: Z up, lemming faces -Y (becomes +Z in glTF). Origin at the feet. Height ~1.0.
"""
import bpy
import bmesh
import math
import os
import sys
import random
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

ARGS = args()


def _variant():
    for i, a in enumerate(ARGS):
        if a.startswith("--variant="):
            return a.split("=", 1)[1]
        if a == "--variant" and i + 1 < len(ARGS):
            return ARGS[i + 1]
    return "v0"


VARIANT = _variant()
FACE_Z = 0.66  # face preview camera target (variants: their head centre)
K = 1.0 / 0.575  # metaball radius factor (stiffness 2, threshold 0.6)

# ---------------------------------------------------------------- palette (linear)
def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

BLUE = srgb('#2a5bd0')
GREEN = srgb('#4cb832')
PEACH = srgb('#ffbf9e')
EYE = srgb('#16110f')
SHINE = srgb('#ffffff')
THREAD = srgb('#4a2418')


# ---------------------------------------------------------------- metaball helpers
def ell(co, rx, ry, rz, rot=None, stiff=2.0):
    m = max(rx, ry, rz)
    d = dict(type='ELLIPSOID', co=co, radius=m * K, size=(rx / m, ry / m, rz / m), stiffness=stiff)
    if rot is not None:
        d["rot"] = rot
    return d


def ball(co, r, stiff=2.0):
    return dict(type='BALL', co=co, radius=r * K, stiffness=stiff)


def cap(a, b, r, stiff=2.0):
    a, b = Vector(a), Vector(b)
    mid = (a + b) / 2
    d = b - a
    q = Vector((1, 0, 0)).rotation_difference(d.normalized())
    return dict(type='CAPSULE', co=mid, radius=r * K, size=(d.length / 2, 1, 1), rot=q, stiffness=stiff)


# ---------------------------------------------------------------- design constants
HEAD_C = Vector((0, 0, 0.665))
EYE_X, EYE_Z = 0.1, 0.614
EYE_R = 0.053
MOUTH_Z = 0.562
CHEEK = (0.158, 0.572)
SHOULDER = Vector((0.125, 0.0, 0.425))
ELBOW = Vector((0.182, -0.01, 0.352))
WRIST = Vector((0.222, -0.018, 0.292))
HAND_C = Vector((0.242, -0.024, 0.252))
HIP = Vector((0.078, 0.0, 0.16))
KNEE = Vector((0.08, 0.0, 0.10))
ANKLE = Vector((0.084, -0.01, 0.055))
TOE = Vector((0.086, -0.12, 0.035))


def mirror(v):
    return Vector((-v.x, v.y, v.z))


# ---------------------------------------------------------------- model
def build_shells():
    shells = {}
    body = metaball_mesh("body", [
        ell((0, 0.005, 0.205), 0.19, 0.17, 0.155),
        ell((0, 0.0, 0.35), 0.132, 0.122, 0.14),
        cap((0.078, 0, 0.06), (0.078, 0, 0.16), 0.056),
        cap((-0.078, 0, 0.06), (-0.078, 0, 0.16), 0.056),
    ], resolution=0.008)
    shells["body"] = soften(mesh_object("body", body), voxel=0.006, smooth_iters=4, target_faces=1200)

    for side, s in (("L", 1), ("R", -1)):
        foot = metaball_mesh("foot_" + side, [
            ell((0.085 * s, -0.035, 0.046), 0.068, 0.092, 0.047),
            ell((0.086 * s, -0.075, 0.04), 0.06, 0.05, 0.04),
        ], resolution=0.006)
        shells["foot_" + side] = soften(mesh_object("foot_" + side, foot), voxel=0.005, smooth_iters=3, target_faces=260)

        sh = SHOULDER if s > 0 else mirror(SHOULDER)
        el = ELBOW if s > 0 else mirror(ELBOW)
        wr = WRIST if s > 0 else mirror(WRIST)
        sleeve = metaball_mesh("sleeve_" + side, [
            cap(sh, el, 0.058),
            cap(el, wr + (wr - el) * 0.1, 0.054),
        ], resolution=0.006)
        shells["sleeve_" + side] = soften(mesh_object("sleeve_" + side, sleeve), voxel=0.005, smooth_iters=3, target_faces=300)

        hc = HAND_C if s > 0 else mirror(HAND_C)
        hand = metaball_mesh("hand_" + side, [
            ell(hc, 0.056, 0.05, 0.062),
            ball(hc + Vector((-0.03 * s, -0.033, 0.014)), 0.026),
        ], resolution=0.005)
        shells["hand_" + side] = soften(mesh_object("hand_" + side, hand), voxel=0.004, smooth_iters=3, target_faces=260)

    head = metaball_mesh("head", [
        ell(HEAD_C, 0.255, 0.228, 0.212),
        ell(HEAD_C + Vector((0, -0.022, -0.05)), 0.238, 0.2, 0.16),
    ], resolution=0.008)
    shells["head"] = soften(mesh_object("head", head), voxel=0.006, smooth_iters=4, target_faces=1400)
    return shells


def head_bvh(head_ob):
    me = head_ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    return bvh


def surface_point(bvh, direction, center=HEAD_C, offset=0.0):
    d = Vector(direction).normalized()
    origin = center + d * 1.0
    hit = bvh.ray_cast(origin, -d)
    if hit[0] is None:
        return center + d * 0.2, d
    p, n = hit[0], hit[1]
    return p + n * offset, n


def hair_boundary(a):
    """polar angle (deg, from top) of the hair-cap rim at azimuth a (rad, 0 = front, +a = lemming's left)."""
    aa = abs(math.atan2(math.sin(a), math.cos(a)))
    back = smoothstep(math.radians(50), math.radians(135), aa)
    base = lerp(60.0, 112.0, back)
    # big rounded fringe lobes over the forehead (swept slightly to the lemming's right)
    front_w = 1.0 - smoothstep(math.radians(55), math.radians(95), aa)
    lobes = 0.5 + 0.5 * math.cos((a - 0.18) * 4.6)
    lobes = lobes ** 1.5
    # side flicks just in front of the ears
    flick = math.exp(-((aa - math.radians(78)) / math.radians(8)) ** 2)
    return base + front_w * (lobes * 17.0 - 2.0) + flick * 13.0


def build_hair_cap(bvh):
    NA, NR = 56, 9
    RIM = 0.018
    bm = bmesh.new()

    def off(f, a):
        # puffy crown, thinner at the rim, soft lumps
        lump = 0.004 * math.sin(a * 5 + 1.3) * math.sin(f * math.pi)
        return RIM + 0.03 * (1 - f * f) + lump

    top, _ = surface_point(bvh, (0, 0.0, 1), offset=off(0, 0))
    vtop = bm.verts.new(top)
    rings = []
    ring_defs = [(i / NR, None) for i in range(1, NR + 1)]
    ring_defs += [(1.0 + 0.010, RIM * 0.55), (1.0 + 0.012, -0.004)]
    for ri, (f, fixed) in enumerate(ring_defs):
        ring = []
        for j in range(NA):
            a = 2 * math.pi * j / NA
            thb = math.radians(hair_boundary(a))
            th = thb * f if ri < NR else thb + (f - 1.0)
            d = (math.sin(th) * math.sin(a), -math.sin(th) * math.cos(a), math.cos(th))
            o = off(min(f, 1.0), a) if fixed is None else fixed
            p, n = surface_point(bvh, d, offset=o)
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for j in range(NA):
        bm.faces.new((vtop, rings[0][j], rings[0][(j + 1) % NA]))
    for r in range(len(rings) - 1):
        for j in range(NA):
            j2 = (j + 1) % NA
            bm.faces.new((rings[r][j], rings[r + 1][j], rings[r + 1][j2], rings[r][j2]))
    for _ in range(2):
        bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if v not in rings[-1]], factor=0.4,
                              use_axis_x=True, use_axis_y=True, use_axis_z=True)
    me = bpy.data.meshes.new("hair")
    bm.to_mesh(me)
    bm.free()
    ob = mesh_object("hair", me)
    me.update()
    flips = sum(1 for p in me.polygons if p.normal.dot(p.center - HEAD_C) < 0)
    if flips > len(me.polygons) / 2:
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
    shade_smooth(ob)
    return ob


def petal_mesh(name, length, width, thick, bend, seg=(14, 10), taper_tip=0.45):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg[0], v_segments=seg[1], radius=1.0)
    for v in bm.verts:
        x, y, z = v.co
        t = (z + 1) / 2  # 0 base .. 1 tip
        taper = (1 - taper_tip * smoothstep(0.35, 1.0, t)) * (0.8 + 0.2 * smoothstep(0.0, 0.3, t))
        px = x * width * taper
        py = y * thick * (1 - 0.35 * t)
        pz = t * length
        ang = bend * (pz / length) ** 1.5
        v.co = Matrix.Rotation(ang, 3, 'X') @ Vector((px, py, pz))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


TUFT_BASE = Vector((0.0, 0.025, 0.935))


def build_tuft():
    # (yaw deg, tilt deg, length, width, bend)  yaw 0 = front, tilt from vertical (toward yaw dir)
    spec = [
        (8, 24, 0.22, 0.078, -1.6),     # big quiff curling forward
        (180, 20, 0.17, 0.07, 1.1),     # back
        (70, 42, 0.15, 0.066, 1.0),     # left
        (-62, 38, 0.16, 0.068, 1.1),    # right
        (-130, 32, 0.13, 0.06, 1.2),    # back-right
    ]
    parts = []
    for i, (yaw, tilt, L, W, bend) in enumerate(spec):
        ob = petal_mesh("petal%d" % i, L, W, 0.042, bend, taper_tip=0.35)
        rot = Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(-tilt), 4, 'X')
        ob.matrix_world = Matrix.Translation(TUFT_BASE - Vector((0, 0, 0.03))) @ rot
        parts.append(ob)
    return parts


def build_eye(bvh, side):
    s = 1 if side == "L" else -1
    d = Vector((EYE_X * s, -0.3, EYE_Z - HEAD_C.z)).normalized()
    p, n = surface_point(bvh, Vector((EYE_X * s, -1, EYE_Z - HEAD_C.z)).normalized() * 0 + d)
    # cast from straight in front for placement
    hit = bvh.ray_cast(Vector((EYE_X * s, -1.0, EYE_Z)), Vector((0, 1, 0)))
    p, n = hit[0], hit[1]
    n = (n + Vector((0, -1, 0))).normalized()
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=EYE_R)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.25 * EYE_R], context='VERTS')
    for v in bm.verts:
        v.co.z *= 0.5
    black = bpy.data.materials.get("eye_black") or pbr("eye_black", EYE, rough=0.12)
    shine = bpy.data.materials.get("eye_shine") or pbr("eye_shine", SHINE, rough=0.3, emissive=(1, 1, 1))
    # catch-lights: two little domes on the eye front
    hl = []
    for (hx, hy, r, sq) in ((-0.42, 0.45, 0.33, 0.5), (0.35, -0.42, 0.14, 0.5)):
        g = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=EYE_R * r)
        vs = g["verts"]
        # position on dome surface (local z up = outward)
        x, y = hx * EYE_R, hy * EYE_R
        zz = 0.5 * EYE_R * math.sqrt(max(0.0, 1 - (hx * hx + hy * hy)))
        for v in vs:
            v.co.z *= sq
            v.co += Vector((x, y, zz + 0.001))
        hl.extend({f for v in vs for f in v.link_faces})
    me = bpy.data.meshes.new("eye_" + side)
    bm.to_mesh(me)
    hl_idx = {f.index for f in hl}
    bm.free()
    me.materials.append(black)
    me.materials.append(shine)
    for poly in me.polygons:
        poly.material_index = 1 if poly.index in hl_idx else 0
    ob = mesh_object("eye_" + side, me)
    # local z -> normal, local y -> up
    up = Vector((0, 0, 1))
    zax = n
    xax = up.cross(zax).normalized()
    yax = zax.cross(xax).normalized()
    rot = Matrix((xax, yax, zax)).transposed().to_4x4()
    ob.matrix_world = Matrix.Translation(p - n * 0.006) @ rot
    shade_smooth(ob)
    return ob


def build_mouth(bvh):
    pts = []
    N = 14
    for i in range(N + 1):
        u = -1 + 2 * i / N
        x = u * 0.03
        z = MOUTH_Z + 0.014 * (u * u) - 0.002
        hit = bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)))
        pts.append(hit[0] + hit[1] * 0.0015)
    cu = bpy.data.curves.new("mouth_c", 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 0.0048
    cu.bevel_resolution = 2
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (p.x, p.y, p.z, 1)
    co = bpy.data.objects.new("mouth_c", cu)
    link(co)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(co.evaluated_get(dg))
    bpy.data.objects.remove(co)
    me.name = "mouth"
    me.materials.append(pbr("thread", THREAD, rough=0.8))
    ob = mesh_object("mouth", me)
    shade_smooth(ob)
    return ob


PART_IDS = {"body": 0, "foot_L": 1, "foot_R": 2, "sleeve_L": 3, "sleeve_R": 4, "hand_L": 5, "hand_R": 6,
            "head": 7, "hair": 8, "tuft": 9}


def build_model():
    mat_blue = pbr("felt_blue", BLUE)
    mat_green = pbr("felt_green", GREEN)
    mat_peach = pbr("felt_peach", PEACH)
    shells = build_shells()
    bvh = head_bvh(shells["head"])
    shells["hair"] = build_hair_cap(bvh)
    petals = build_tuft()
    tuft = join(petals, "tuft")
    shells["tuft"] = tuft
    mats = {"body": mat_blue, "foot_L": mat_blue, "foot_R": mat_blue, "sleeve_L": mat_blue, "sleeve_R": mat_blue,
            "hand_L": mat_peach, "hand_R": mat_peach, "head": mat_peach, "hair": mat_green, "tuft": mat_green}
    for k, ob in shells.items():
        ob.data.materials.clear()
        ob.data.materials.append(mats[k])
        a = ob.data.attributes.new("part", 'INT', 'POINT')
        for i in range(len(ob.data.vertices)):
            a.data[i].value = PART_IDS[k]
    # per-shell BVHs for seam detection (before join)
    bvhs = {}
    for k, ob in shells.items():
        bm = bmesh.new(); bm.from_mesh(ob.data)
        bm.transform(ob.matrix_world)
        bvhs[k] = BVHTree.FromBMesh(bm)
        bm.free()
    eyes = [build_eye(bvh, "L"), build_eye(bvh, "R")]
    mouth = build_mouth(bvh)
    order = ["body", "foot_L", "foot_R", "sleeve_L", "sleeve_R", "hand_L", "hand_R", "head", "hair", "tuft"]
    for k in order:
        print("PART", k, tri_count([shells[k]]))
    body = join([shells[k] for k in order], "lemming")
    bake_colors(body, bvhs)
    return body, eyes, mouth


def bake_colors(ob, bvhs):
    me = ob.data
    part = me.attributes["part"]
    inv = {v: k for k, v in PART_IDS.items()}
    # AO bvh of the whole thing
    bm = bmesh.new(); bm.from_mesh(me)
    full = BVHTree.FromBMesh(bm)
    bm.free()
    rnd = random.Random(3)
    dirs = []
    while len(dirs) < 24:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < v.length <= 1:
            dirs.append(v.normalized())
    cheeks = []
    hb = bvhs["head"]
    for s in (1, -1):
        h = hb.ray_cast(Vector((CHEEK[0] * s, -1.0, CHEEK[1])), Vector((0, 1, 0)))
        cheeks.append(h[0])

    def col(i, co, n):
        pid = part.data[i].value
        name = inv[pid]
        r = g = b = 1.0
        # baked soft occlusion (crevices between sewn parts)
        occ = 0
        cnt = 0
        for d in dirs:
            if d.dot(n) <= 0.05:
                continue
            cnt += 1
            hit = full.ray_cast(co + n * 0.003, d, 0.09)
            if hit[0] is not None:
                occ += 1.0 - hit[3] / 0.09
        ao = 1.0 - 0.55 * (occ / max(cnt, 1))
        if name.startswith("foot"):
            r, g, b = 0.62, 0.66, 0.8
        if name == "head":
            for c in cheeks:
                d = (co - c).length
                w = 1.0 - smoothstep(0.012, 0.05, d)
                r, g, b = lerp(r, 1.0, w), lerp(g, 0.66, w), lerp(b, 0.66, w)
        if name == "hair":
            # slightly lighter crown
            t = smoothstep(0.75, 0.9, co.z)
            r, g, b = lerp(0.9, 1.05, t), lerp(0.9, 1.05, t), lerp(0.9, 1.0, t)
        if name == "tuft":
            t = smoothstep(0.86, 1.0, co.z)
            r, g, b = lerp(0.85, 1.12, t), lerp(0.85, 1.1, t), lerp(0.8, 1.0, t)
        # seam mask: distance to other shells (sewn joins)
        seam = 0.0
        for k, bv in bvhs.items():
            if k == name:
                continue
            if name == "tuft" or k == "tuft":
                continue
            loc = bv.find_nearest(co, 0.04)
            if loc[0] is not None:
                seam = max(seam, 1.0 - smoothstep(0.004, 0.024, loc[3]))
        if name == "body" and co.z > 0.1:
            seam = max(seam, 1.0 - smoothstep(0.004, 0.024, abs(co.y - 0.005)))
        return (r * ao, g * ao, b * ao, seam)

    set_point_colors(ob, col, "COLOR_0")
    # hair rim seam: vertices of hair near head surface
    attr = me.color_attributes["COLOR_0"]
    for v in me.vertices:
        if part.data[v.index].value == PART_IDS["hair"]:
            loc = bvhs["head"].find_nearest(v.co, 0.05)
            if loc[0] is not None and loc[3] < 0.012:
                c = list(attr.data[v.index].color)
                c[3] = 1.0
                attr.data[v.index].color = c


# ---------------------------------------------------------------- previews
def preview_static(tag):
    if VARIANT != "v0":
        tag = VARIANT + "_" + tag
    cams = [
        ("front34", camera("c1", (1.25, -2.5, 1.05), (0, 0, 0.48), lens=62)),
        ("side", camera("c2", (2.9, -0.05, 0.62), (0, 0, 0.48), lens=62)),
        ("face", camera("c3", (0.45, -1.35, FACE_Z + 0.12), (0, 0, FACE_Z), lens=75)),
        ("back34", camera("c4", (-1.6, 2.2, 1.35), (0, 0, 0.5), lens=62)),
    ]
    out = []
    for name, c in cams:
        p = os.path.join(PREVIEWS, "lemming_%s_%s.png" % (tag, name))
        render_to(p, c)
        out.append(p)
    contact_sheet(out, os.path.join(PREVIEWS, "lemming_%s_sheet.png" % tag), 2)


# ---------------------------------------------------------------- rig
def bone_specs(eyes, mouth):
    """(name, head, tail, parent, deform, roll_up)"""
    V = Vector
    B = [
        ("root", V((0, 0, 0)), V((0, 0, 0.08)), None, False, False),
        ("hips", V((0, 0, 0.13)), V((0, 0, 0.24)), "root", True, False),
        ("spine", V((0, 0, 0.24)), V((0, 0, 0.34)), "hips", True, False),
        ("chest", V((0, 0, 0.34)), V((0, 0, 0.455)), "spine", True, False),
        ("head", V((0, 0, 0.455)), V((0, 0, 0.78)), "chest", True, False),
        ("tuft", V((0, 0.025, 0.91)), V((0, 0.035, 1.06)), "head", True, False),
        ("hat", V((0, 0, 0.925)), V((0, 0, 1.0)), "head", False, False),
    ]
    for e in eyes:
        side = e.name[-1]
        p = e.matrix_world.translation.copy()
        B.append(("eye_" + side, p, p + V((0, -0.04, 0)), "head", False, True))
    mp = sum((v.co for v in mouth.data.vertices), Vector()) / len(mouth.data.vertices)
    B.append(("mouth", mp, mp + V((0, -0.03, 0)), "head", False, True))
    for side, s in (("L", 1), ("R", -1)):
        m = (lambda v: v) if s > 0 else mirror
        B += [
            ("upperarm_" + side, m(SHOULDER), m(ELBOW), "chest", True, False),
            ("forearm_" + side, m(ELBOW), m(WRIST), "upperarm_" + side, True, False),
            ("hand_" + side, m(WRIST), m(WRIST + (HAND_C - WRIST) * 2.2), "forearm_" + side, True, False),
            ("thigh_" + side, m(HIP), m(KNEE), "hips", True, False),
            ("shin_" + side, m(KNEE), m(ANKLE), "thigh_" + side, True, False),
            ("foot_" + side, m(ANKLE), m(TOE), "shin_" + side, True, False),
        ]
    hc = mirror(HAND_C)
    B.append(("prop", hc, hc + V((0, 0, 0.1)), "hand_R", False, False))
    return B


def build_rig(eyes, mouth, specs=None):
    ad = bpy.data.armatures.new("lemming_rig")
    arm = bpy.data.objects.new("lemming_rig", ad)
    link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, h, t, parent, deform, roll_up in (specs or bone_specs(eyes, mouth)):
        eb = ad.edit_bones.new(name)
        eb.head, eb.tail = h, t
        if parent:
            eb.parent = ad.edit_bones[parent]
        eb.use_deform = deform
        if roll_up:
            eb.align_roll(Vector((0, 0, 1)))
        else:
            eb.roll = 0.0
    bpy.ops.object.mode_set(mode='OBJECT')
    ad.display_type = 'STICK'
    return arm


def skin(body, arm):
    me = body.data
    part = me.attributes["part"]
    inv = {v: k for k, v in PART_IDS.items()}
    segs = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm.data.bones}

    def invdist(co, names, pw=4.0):
        w = {}
        for n in names:
            d, _ = seg_dist(co, *segs[n])
            w[n] = 1.0 / max(d, 0.004) ** pw
        t = sum(w.values())
        return {k: v / t for k, v in w.items()}

    W = []
    for v in me.vertices:
        co = v.co
        name = inv[part.data[v.index].value]
        w = {}
        if name == "body":
            z = co.z
            wh = 1 - smoothstep(0.17, 0.29, z)
            wc = smoothstep(0.3, 0.42, z)
            ws = max(0.0, 1 - wh - wc)
            torso = {"hips": wh, "spine": ws, "chest": wc}
            legness = (1 - smoothstep(0.1, 0.19, z)) * smoothstep(0.0, 0.05, abs(co.x))
            side = "L" if co.x > 0 else "R"
            lw = invdist(co, ["thigh_" + side, "shin_" + side], 3.0)
            w = {k: v * (1 - legness) for k, v in torso.items()}
            for k, vv in lw.items():
                w[k] = w.get(k, 0) + vv * legness
        elif name.startswith("foot"):
            sd = name[-1]
            ts = smoothstep(0.065, 0.1, co.z) * 0.5
            w = {"foot_" + sd: 1 - ts, "shin_" + sd: ts}
        elif name.startswith("sleeve"):
            sd = name[-1]
            sh = SHOULDER if sd == "L" else mirror(SHOULDER)
            wr = WRIST if sd == "L" else mirror(WRIST)
            _, t = seg_dist(co, sh, wr)
            aw = invdist(co, ["upperarm_" + sd, "forearm_" + sd], 3.0)
            c = 1 - smoothstep(-0.05, 0.22, t)
            dist_in = (co - sh).length
            c = max(c * 0.9, 0.0)
            w = {k: v * (1 - c) for k, v in aw.items()}
            w["chest"] = c
        elif name.startswith("hand"):
            w = {"hand_" + name[-1]: 1.0}
        elif name in ("head", "hair"):
            w = {"head": 1.0}
        elif name == "tuft":
            t = smoothstep(0.9, 0.975, co.z)
            w = {"head": 1 - t, "tuft": t}
        W.append(w)
    # smooth weights along edges within each part
    nbrs = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        if part.data[a].value == part.data[b].value:
            nbrs[a].append(b)
            nbrs[b].append(a)
    for it in range(3):
        NW = []
        for i, w in enumerate(W):
            if not nbrs[i] or inv[part.data[i].value] in ("hand_L", "hand_R", "head", "hair"):
                NW.append(w)
                continue
            acc = dict((k, v * 0.5) for k, v in w.items())
            f = 0.5 / len(nbrs[i])
            for j in nbrs[i]:
                for k, v in W[j].items():
                    acc[k] = acc.get(k, 0) + v * f
            NW.append(acc)
        W = NW
    groups = {}
    for i, w in enumerate(W):
        items = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(v for _, v in items) or 1.0
        for k, v in items:
            if v / tot < 0.01:
                continue
            if k not in groups:
                groups[k] = body.vertex_groups.new(name=k)
            groups[k].add([i], v / tot, 'REPLACE')
    body.parent = arm
    mod = body.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm


def bone_parent(ob, arm, bone):
    mw = ob.matrix_world.copy()
    ob.parent = arm
    ob.parent_type = 'BONE'
    ob.parent_bone = bone
    bpy.context.view_layer.update()
    ob.matrix_world = mw


# ---------------------------------------------------------------- animation baking
import lemming_anims as LA  # noqa: E402


def rest_quats(arm):
    return {b.name: b.matrix_local.to_quaternion() for b in arm.data.bones}


def apply_pose(arm, pose, RQ):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    for name, d in pose.items():
        pb = arm.pose.bones[name]
        R = RQ[name]
        Ri = R.inverted()
        if "r" in d:
            q = Euler([math.radians(a) for a in d["r"]], 'XYZ').to_quaternion()
            pb.rotation_quaternion = Ri @ q @ R
        if "t" in d:
            pb.location = Ri @ Vector(d["t"])
        if "s" in d:
            M = R.to_matrix()
            sv = d["s"]
            pb.scale = [sum((M.col[i][j] ** 2) * sv[j] for j in range(3)) for i in range(3)]
        if "ls" in d:
            pb.scale = d["ls"]


def key_all(arm, f, chans):
    """key only the channels an animation drives (chans: {bone: set('r','t','s')})"""
    for pb in arm.pose.bones:
        c = chans.get(pb.name, ())
        if "r" in c:
            pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
        if "t" in c:
            pb.keyframe_insert("location", frame=f, group=pb.name)
        if "s" in c:
            pb.keyframe_insert("scale", frame=f, group=pb.name)


def tuft_pass(arm, n, loop, wind):
    sc = bpy.context.scene
    pbh, pbt = arm.pose.bones["head"], arm.pose.bones["tuft"]
    bh, bt = arm.data.bones["head"], arm.data.bones["tuft"]
    Tr = bh.matrix_local.inverted() @ bt.matrix_local
    L = bt.length
    frames = []
    for f in range(n + 1):
        sc.frame_set(f)
        B = pbh.matrix.copy() @ Tr
        base = B.translation.copy()
        tip = B @ Vector((0, L, 0))
        frames.append((B, base, tip))
    wind = Vector(wind)
    dt = 1.0 / 30
    SUB = 8
    k, damp = 900.0, 0.12
    x = frames[0][2].copy()
    xp = x.copy()
    out = [None] * (n + 1)
    cycles = 4 if loop else 1
    rng = range(n) if loop else range(n + 1)
    for cyc in range(cycles):
        for f in rng:
            B, base, tip = frames[f]
            B2, base2, tip2 = frames[min(f + 1, n)]
            for s_ in range(SUB):
                u = s_ / SUB
                tgt = tip.lerp(tip2, u)
                bs = base.lerp(base2, u)
                h = dt / SUB
                acc = (tgt - x) * k + wind
                xn = x + (x - xp) * (1 - damp) + acc * h * h
                ln = (tgt - bs).length
                d = xn - bs
                if d.length > 1e-6:
                    xn = bs + d.normalized() * ln
                xp, x = x, xn
            if cyc == cycles - 1:
                out[f] = x.copy()
    if loop:
        out[n] = out[0]
    for f in range(n + 1):
        B, base, tip = frames[f]
        yv = (tip - base).normalized()
        dd = (out[f] - base).normalized()
        q = yv.rotation_difference(dd)
        R0 = B.to_quaternion()
        pbt.rotation_quaternion = R0.inverted() @ q @ R0
        pbt.keyframe_insert("rotation_quaternion", frame=f, group="tuft")


def prop_pass(arm, name, n):
    sc = bpy.context.scene
    ph_h = arm.pose.bones["hand_R"]
    pp = arm.pose.bones["prop"]
    bhd, bp = arm.data.bones["hand_R"], arm.data.bones["prop"]
    Tp = bhd.matrix_local.inverted() @ bp.matrix_local
    Rrest = bp.matrix_local.to_quaternion()
    if LA.prop_dir(name, 0.0) is None:
        return
    for f in range(n + 1):
        d = Vector(LA.prop_dir(name, f / n)).normalized()
        sc.frame_set(f)
        B = ph_h.matrix.copy() @ Tp
        R0 = B.to_quaternion()
        qd = Vector((0, 0, 1)).rotation_difference(d) @ Rrest
        pp.rotation_quaternion = R0.inverted() @ qd
        pp.keyframe_insert("rotation_quaternion", frame=f, group="prop")


def bake_animations(arm, only=None):
    RQ = rest_quats(arm)
    arm.animation_data_create()
    actions = {}
    LA.IK_STATS["stretch"] = 0.0
    for name, (fn, n, loop) in LA.anim_table().items():
        if only and name not in only:
            continue
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data.action = act
        chans = {}
        for f in range(n + 1):
            for b, d in fn(f / n).items():
                for k in d:
                    chans.setdefault(b, set()).add({"ls": "s"}.get(k, k))
        for f in range(n + 1):
            apply_pose(arm, fn(f / n), RQ)
            key_all(arm, f, chans)
        if len(act.slots):
            arm.animation_data.action_slot = act.slots[0]
        tuft_pass(arm, n, loop, LA.TUFT_WIND.get(name, (0, 0, 0)))
        prop_pass(arm, name, n)
        act.use_frame_range = True
        act.frame_start, act.frame_end = 0, n
        act.use_cyclic = loop
        actions[name] = act
        print("ANIM", name, n + 1, "frames", "loop" if loop else "once",
              ("ik-stretch %.3f" % LA.IK_STATS["stretch"]) if (name == "walk" and LA.WALK) else "")
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    return actions


# ---------------------------------------------------------------- umbrella + tools
RED = srgb('#d8473c')
CREAM = srgb('#f4e7c9')
WOOD = srgb('#9a6a42')
WOOD_L = srgb('#c79a64')


def white_colors(ob, mask_fn=None):
    set_point_colors(ob, lambda i, co, n: (1, 1, 1, mask_fn(co) if mask_fn else 0.0))


def build_umbrella():
    """Felt umbrella; grip at origin, shaft along +Z (glTF +Y)."""
    red, cream = pbr("umbrella_red", RED), pbr("umbrella_cream", CREAM)
    wood = pbr("wood", WOOD, rough=0.7)
    R, TOP = 0.38, 0.64
    P, SUB, RINGS = 8, 5, 8
    bm = bmesh.new()
    top = bm.verts.new((0, 0, TOP))
    rings = []
    for i in range(1, RINGS + 1):
        r = i / RINGS
        ring = []
        for j in range(P * SUB):
            phi = TAU_ * j / (P * SUB)
            u = (j % SUB) / SUB
            sag = math.sin(math.pi * u)
            rr = R * r * (1 - 0.08 * sag * r ** 2) + 0.014 * sag * math.sin(math.pi * r)
            z = TOP - 0.15 * r ** 1.7 - 0.045 * sag * r ** 2
            ring.append(bm.verts.new((rr * math.cos(phi), rr * math.sin(phi), z)))
        rings.append(ring)
    N = P * SUB
    for j in range(N):
        f = bm.faces.new((top, rings[0][j], rings[0][(j + 1) % N]))
        f.material_index = (j // SUB) % 2
    for i in range(RINGS - 1):
        for j in range(N):
            f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % N], rings[i][(j + 1) % N]))
            f.material_index = (j // SUB) % 2
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("umbrella_canopy")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(red)
    me.materials.append(cream)
    can = mesh_object("umbrella_canopy", me)
    if sum(p.normal.z for p in me.polygons) < 0:
        me.flip_normals()
    m = can.modifiers.new("sol", 'SOLIDIFY')
    m.thickness = 0.012
    m.offset = -1
    m.use_rim = True
    apply_modifiers(can)
    shade_smooth(can)

    def rib_seam(co):
        phi = math.atan2(co.y, co.x) % (TAU_ / P)
        d = min(phi, TAU_ / P - phi) * math.hypot(co.x, co.y)
        return 1.0 - smoothstep(0.002, 0.01, d)
    white_colors(can, rib_seam)
    shaft = tube("umbrella_shaft", [(0, 0, -0.02), (0, 0, TOP * 0.5), (0, 0, TOP + 0.01)], 0.009, wood)
    hook = tube("umbrella_hook", [(0, 0, 0.0), (0, 0, -0.07), (0.03, 0, -0.115), (0.062, 0, -0.085)], 0.014,
                wood)
    knob = bpy.data.meshes.new("knob")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.026)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, TOP + 0.015))
    bm.to_mesh(knob)
    bm.free()
    knob.materials.append(cream)
    kob = mesh_object("umbrella_knob", knob)
    shade_smooth(kob)
    for o in (shaft, hook, kob):
        white_colors(o)
    umb = join([can, shaft, hook, kob], "umbrella")
    clean_attrs(umb)
    return umb


TAU_ = 2 * math.pi


def build_tools():
    wood, woodl = pbr("wood", WOOD, rough=0.7), pbr("wood_light", WOOD_L, rough=0.75)
    # shovel: grip at origin, blade at +Z end
    handle = tube("shovel_handle", [(0, 0, -0.07), (0, 0, 0.1), (0, 0, 0.22)], 0.011, wood)
    grip = tube("shovel_grip", [(-0.03, 0, -0.075), (0, 0, -0.08), (0.03, 0, -0.075)], 0.012, wood)
    blade_me = metaball_mesh("shovel_blade", [
        ell((0, 0, 0.29), 0.05, 0.012, 0.07),
        ell((0, 0.004, 0.24), 0.03, 0.014, 0.03),
    ], resolution=0.004)
    blade = soften(mesh_object("shovel_blade", blade_me), voxel=0.003, smooth_iters=2, target_faces=300)
    # cup the blade slightly
    for v in blade.data.vertices:
        v.co.y += 3.0 * (v.co.x ** 2)
    blade.data.materials.append(woodl)
    for o in (handle, grip, blade):
        white_colors(o)
    shovel = join([handle, grip, blade], "shovel")
    clean_attrs(shovel)
    # mallet: grip at origin, head at +Z end, head axis along Y (strikes forward, -Y)
    mh = tube("mallet_handle", [(0, 0, -0.06), (0, 0, 0.1), (0, 0, 0.2)], 0.012, wood)
    head_me = metaball_mesh("mallet_head", [cap((0, 0.06, 0.225), (0, -0.06, 0.225), 0.048)], resolution=0.005)
    head_ob = soften(mesh_object("mallet_head", head_me), voxel=0.004, smooth_iters=2, target_faces=360)
    head_ob.data.materials.append(woodl)
    white_colors(mh)

    def bands(co):
        return 1.0 - smoothstep(0.003, 0.008, abs(abs(co.y) - 0.035))
    set_point_colors(head_ob, lambda i, co, n: (1 - 0.3 * bands(co), 1 - 0.3 * bands(co), 1 - 0.3 * bands(co),
                                               bands(co)))
    mallet = join([mh, head_ob], "mallet")
    clean_attrs(mallet)
    return shovel, mallet


# ---------------------------------------------------------------- previews with poses
def attach_tool_preview(arm, tool, name, frame):
    """place a tool on the prop bone for preview renders (mirrors what the game does: the tool node
    becomes a child of the prop joint with an identity local transform)."""
    pb = arm.pose.bones["prop"]
    rest = arm.data.bones["prop"].matrix_local
    posed = arm.matrix_world @ pb.matrix
    rot = (posed @ rest.inverted()).to_3x3().to_4x4()
    tool.matrix_world = Matrix.Translation(posed.translation) @ rot


def label(cam, text, size=0.07):
    cu = bpy.data.curves.new("lbl", 'FONT')
    cu.body = text
    cu.size = size
    cu.align_x = 'CENTER'
    ob = bpy.data.objects.new("lbl", cu)
    link(ob)
    mat = bpy.data.materials.get("label_mat") or pbr("label_mat", (0.08, 0.06, 0.05), rough=1)
    cu.materials.append(mat)
    ob.parent = cam
    ob.location = (0, -0.34, -1.2)
    return ob


POSE_SHEET = [("walk", 7), ("walk", 22), ("idle", 20), ("idle_look", 30), ("idle_yawn", 35), ("fall", 5),
              ("float", 15), ("land", 2), ("dig", 15), ("bash", 5), ("build", 22), ("block", 15),
              ("climb", 8), ("cheer", 16), ("wave", 22), ("shrug", 14), ("poof", 10)]


def preview_poses(arm, actions, props, sheet=POSE_SHEET, tag="poses", res=420,
                  cam_loc=(1.35, -2.75, 1.25), lens=55):
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = res
    cam = camera("pose_cam", cam_loc, (0, 0, 0.5), lens=lens)
    out = []
    for i, (name, f) in enumerate(sheet):
        act = actions[name]
        arm.animation_data.action = act
        arm.animation_data.action_slot = act.slots[0]
        sc.frame_set(f)
        for pname, pob in props.items():
            want = (name == "float" and pname == "umbrella") or (name == "dig" and pname == "shovel") or \
                   (name == "bash" and pname == "mallet")
            pob.hide_render = not want
            if want:
                attach_tool_preview(arm, pob, pname, f)
        lb = label(cam, "%s  f%d" % (name, f))
        p = os.path.join(PREVIEWS, "pose_%02d_%s.png" % (i, name))
        render_to(p, cam)
        bpy.data.objects.remove(lb)
        out.append(p)
    if VARIANT != "v0":
        tag = VARIANT + "_" + tag
    contact_sheet(out, os.path.join(PREVIEWS, "lemming_%s_sheet.png" % tag), 5 if len(out) > 12 else 4)
    for p in out:
        os.remove(p)


def preview_strip(arm, actions, name, n=8, tag=None, res=320):
    """frames of one animation side by side (checks motion arcs)."""
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = res
    cam = camera("strip_cam", (2.2, -2.2, 0.9), (0, 0, 0.5), lens=50)
    act = actions[name]
    arm.animation_data.action = act
    arm.animation_data.action_slot = act.slots[0]
    total = int(act.frame_end)
    out = []
    for i in range(n):
        f = round(i * total / n)
        sc.frame_set(f)
        lb = label(cam, "%s f%d" % (name, f), 0.06)
        p = os.path.join(PREVIEWS, "strip_%s_%02d.png" % (name, i))
        render_to(p, cam)
        bpy.data.objects.remove(lb)
        out.append(p)
    tag = tag or name
    if VARIANT != "v0":
        tag = VARIANT + "_" + tag
    contact_sheet(out, os.path.join(PREVIEWS, "lemming_strip_%s.png" % tag), 4)
    for p in out:
        os.remove(p)


# ---------------------------------------------------------------- main
EXPORT_KW = dict(export_animation_mode='ACTIONS', export_frame_step=1,
                 export_optimize_animation_size=True, export_def_bones=False,
                 export_influence_nb=4, export_morph=False,
                 export_optimize_animation_keep_anim_armature=False)


def only_clips():
    for a in ARGS:
        if a.startswith("--only="):
            return a.split("=", 1)[1].split(",")
    return None


def main_variant():
    """lemming_vN.glb: same contract as lemming.glb (bones, clip names, materials, COLOR_0)."""
    import lemming_variants as LV
    import lemming_variant_model as VM
    C = LV.VARIANTS[VARIANT]
    global FACE_Z
    FACE_Z = C["head_c"][2] - 0.02
    body, eyes, mouth = VM.build_model(C)
    print("TRIS body", tri_count([body]), "eyes", tri_count(eyes), "mouth", tri_count([mouth]))
    if "--model-preview" in ARGS:
        felt_preview_materials(skip=("eye_black", "eye_shine"))
        preview_scene()
        preview_static("model")
        return
    arm = build_rig(eyes, mouth, VM.rig_joints(C, eyes, mouth))
    VM.skin(body, arm, C)
    for e in eyes:
        bone_parent(e, arm, "eye_" + e.name[-1])
    bone_parent(mouth, arm, "mouth")
    clean_attrs(mouth, keep_colors=())
    clean_attrs(body)
    body.data.attributes.remove(body.data.attributes["part"])
    LA.configure(squash=C["squash"], walk=C["walk"], rig=VM.ik_rig(C))
    actions = {} if "--no-anim" in ARGS else bake_animations(arm, only_clips())
    total = tri_count([body] + eyes + [mouth])
    print("TRIS lemming total", total)
    if "--no-export" not in ARGS:
        export_glb(os.path.join(ASSETS, "lemming_%s.glb" % VARIANT), [arm, body] + eyes + [mouth],
                   animations=bool(actions),
                   extra=dict(EXPORT_KW, export_meshopt_compression_enable="--meshopt" in ARGS))
    if "--previews" in ARGS or "--sheet" in ARGS or any(a.startswith("--strip=") for a in ARGS):
        felt_preview_materials(skip=("eye_black", "eye_shine"))
        preview_scene()
        if "--previews" in ARGS:
            preview_static("rest")
        if actions:
            if "--sheet" in ARGS:
                preview_poses(arm, actions, {})
            for a in ARGS:
                if a.startswith("--strip="):
                    for nm in a.split("=", 1)[1].split(","):
                        preview_strip(arm, actions, nm)


def main():
    if VARIANT == "v4":
        import lemming_v4  # V4 "crafted plush" has its own builder (face morphs, stitches, collar)
        return lemming_v4.main()
    ensure_dirs()
    reset()
    if VARIANT != "v0":
        return main_variant()
    body, eyes, mouth = build_model()
    print("TRIS body", tri_count([body]), "eyes", tri_count(eyes), "mouth", tri_count([mouth]))
    if "--seam-debug" in ARGS:
        for m in body.data.materials:
            nt = m.node_tree
            ca = nt.nodes.new("ShaderNodeVertexColor")
            ca.layer_name = "COLOR_0"
            em = nt.nodes.new("ShaderNodeEmission")
            nt.links.new(ca.outputs["Alpha"], em.inputs["Color"])
            nt.links.new(em.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
        preview_scene()
        preview_static("seams")
        return
    if "--model-preview" in ARGS:
        felt_preview_materials()
        preview_scene()
        preview_static("model")
        return
    arm = build_rig(eyes, mouth)
    skin(body, arm)
    for e in eyes:
        bone_parent(e, arm, "eye_" + e.name[-1])
    bone_parent(mouth, arm, "mouth")
    clean_attrs(mouth, keep_colors=())
    clean_attrs(body)
    # the part attribute is an authoring aid only
    body.data.attributes.remove(body.data.attributes["part"])
    only = None
    for a in ARGS:
        if a.startswith("--only="):
            only = a.split("=", 1)[1].split(",")
    actions = {} if "--no-anim" in ARGS else bake_animations(arm, only)
    umbrella = build_umbrella()
    shovel, mallet = build_tools()
    print("TRIS umbrella", tri_count([umbrella]), "shovel", tri_count([shovel]), "mallet", tri_count([mallet]))
    lem_objs = [arm, body] + eyes + [mouth]
    total = tri_count([body] + eyes + [mouth])
    print("TRIS lemming total", total)
    if "--no-export" not in ARGS:
        export_glb(os.path.join(ASSETS, "lemming.glb"), lem_objs, animations=bool(actions),
                   extra=dict(export_animation_mode='ACTIONS', export_frame_step=1,
                              export_optimize_animation_size=True, export_def_bones=False,
                              export_influence_nb=4, export_morph=False,
                              export_optimize_animation_keep_anim_armature=False,
                              export_meshopt_compression_enable="--meshopt" in ARGS))
        export_glb(os.path.join(ASSETS, "umbrella.glb"), [umbrella])
        export_glb(os.path.join(ASSETS, "tools.glb"), [shovel, mallet])
    if "--previews" in ARGS or "--sheet" in ARGS:
        felt_preview_materials()
        preview_scene()
        if "--previews" in ARGS:
            umbrella.hide_render = shovel.hide_render = mallet.hide_render = True
            preview_static("rest")
        if actions:
            preview_poses(arm, actions, {"umbrella": umbrella, "shovel": shovel, "mallet": mallet})
            if "--closeups" in ARGS:
                preview_poses(arm, actions, {"umbrella": umbrella, "shovel": shovel, "mallet": mallet},
                              sheet=[("walk", 7), ("bash", 5), ("cheer", 16), ("block", 15), ("climb", 8),
                                     ("float", 15), ("dig", 0), ("idle_yawn", 35)],
                              tag="closeups", res=500, cam_loc=(2.3, -1.2, 0.75), lens=60)
            for a in ARGS:
                if a.startswith("--strip="):
                    for nm in a.split("=", 1)[1].split(","):
                        preview_strip(arm, actions, nm)


if __name__ == "__main__":  # lemming_v4.py imports this file as a library
    main()
