"""Critters: the worlds' ambient creatures and drifting things -> assets/critters.glb

Felt-toy animals, chunky and cute, in the logo's colours, each at its size in the game (a Driftling
stands about 0.6 tall). The game (apps/game/src/v2/world/critters/) bakes every creature into one
mesh and animates its joints in the vertex shader, so a creature here is a set of top-level parts:

  <kind>            the body (pivot at the origin: ground contact for walkers, the centre for fliers)
  <kind>__<joint>   a jointed part, its origin at the joint's pivot (all parts share the kind's frame)

Joints: head (nods and turns), ear_l / ear_r (flop outward; ride on the head), wing_l / wing_r (flap
about the body's long axis, and fold back along the body), leg_f / leg_b (swing fore and aft; for
two-legged walkers they are the left and right leg), tail (lifts and wags).

Materials: their colour is baked into vertex colours by the game. Names starting with "t_" take the
instance's tint (the colour here is the default one, for previews); emission marks glowing parts
(the emission's strength, 0..1, is how much they glow). COLOR_0 rgb is baked ambient occlusion.

Every kind keeps under 1.5k triangles. Units are game units: Blender Z up, creatures face -Y.

Kinds (in game units):
  rabbit (0.42 to the ear tips)   duck (0.2)   duckling (0.1)   fox (curled asleep, 0.5 across)
  bee (0.07 long)   songbird (0.15)   chicken (0.32)   cat (sitting, 0.34)   frog (0.1)
  lilypad (0.32 across; its blossom is on the head joint)   fish (koi, 0.27)   dragonfly (0.3 span)
  dove (0.17)   balloon (hot-air, 1.66)   kite (0.5 + its ribbon tail on the ear_l joint)
  whale (sky whale, 3.6 long)   moth (0.14 span)   beetle (crystal beetle, 0.13)   bat (0.29 span)
  glowworm (a 0.55 thread of glowing drops, hanging from its origin)
  hedgehog (0.2)   crab (0.19 across, its claws on the ear joints)   swift (flock bird, 0.4 span)
  petal (0.046)   cloudlet (1.3 wide)

Run: Blender -b --factory-startup -P tools/blender/props_critters.py -- [--previews] [--only=name,name]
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
TAU = 2 * math.pi
K = 1.0 / 0.575   # metaball radius for a given visible radius at threshold 0.6
ONLY = None
for _a in ARGS:
    if _a.startswith("--only="):
        ONLY = _a.split("=", 1)[1].split(",")


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ---------------------------------------------------------------- palette (the logo's Sunset Portal)
# name: (colour, glow 0..1)
PAL = {
    "ink": ('#3a2430', 0.0),        # warm near-black brown (eyes, noses), never black
    "glint": ('#fffaf0', 0.0),
    "cream": ('#fff2dc', 0.0),
    "pink": ('#ff9cc4', 0.0),
    "blush": ('#ff8cb4', 0.0),
    "butter": ('#ffc93c', 0.0),
    "orange": ('#ff9a3c', 0.0),
    "honey": ('#d89a52', 0.0),
    "wood_dark": ('#9a6438', 0.0),
    "rope": ('#c8a878', 0.0),
    "comb": ('#ff3c4c', 0.0),
    # rabbit
    "t_fur": ('#f8ecdc', 0.0),
    # duck
    "duck_side": ('#efe6dc', 0.0), "chestnut": ('#c4562c', 0.0), "emerald": ('#14b088', 0.0),
    "duck_wing": ('#b8a49a', 0.0), "speculum": ('#4c6cf0', 0.0), "duck_tail": ('#4a3a46', 0.0),
    "duckling": ('#ffe03c', 0.0),
    # fox
    "fox": ('#ff7428', 0.0), "fox_dark": ('#5a3428', 0.0),
    # bee
    "bee_band": ('#4a2818', 0.0), "bee_wing": ('#e4f6ff', 0.25),
    # songbird / dove / chicken
    "t_bird": ('#7c5a46', 0.0), "t_bird_wing": ('#5e4436', 0.0), "breast": ('#ff8a4c', 0.0), "beak": ('#f0a040', 0.0),
    "t_dove": ('#fbf6ee', 0.0), "t_dove_wing": ('#e2dcf0', 0.0), "dove_beak": ('#ff8a8a', 0.0),
    "t_hen": ('#fff6ea', 0.0), "t_hen_dark": ('#e0d4c4', 0.0), "hen_leg": ('#ffaa3c', 0.0),
    # cat
    "t_cat": ('#ff8a3c', 0.0), "cat_eye": ('#2c3a24', 0.0),
    # frog / lily
    "t_frog": ('#5ed43c', 0.0), "lily": ('#3f9a3a', 0.0), "lily_rim": ('#86cc5a', 0.0), "lily_bloom": ('#ff8cc8', 0.0),
    # fish
    "koi": ('#ff6e2c', 0.0), "koi_fin": ('#ffb070', 0.1),
    # dragonfly
    "t_dragon": ('#28c8c0', 0.15), "dragon_eye": ('#4c8cf0', 0.0), "dragon_wing": ('#dcf8ff', 0.35),
    # balloon / kite
    "t_balloon": ('#ff6e58', 0.0), "balloon_b": ('#fff4e2', 0.0), "gold": ('#ffbf2a', 0.0), "flame": ('#ffa040', 1.0),
    "t_kite": ('#ff6e8c', 0.0), "kite_b": ('#ffe4a0', 0.0), "ribbon_a": ('#3ecfc6', 0.0), "ribbon_b": ('#a57cf2', 0.0),
    # whale
    "t_whale": ('#7c8cf2', 0.0), "whale_belly": ('#fff0e0', 0.0), "whale_groove": ('#f6cce0', 0.0), "star": ('#ffe08a', 0.85),
    # moth / beetle / bat / glowworm
    "moth_body": ('#f2e6ff', 0.0), "t_mothwing": ('#5ff0ff', 1.0), "t_mothspot": ('#2c9cc8', 0.45),
    "t_gem": ('#34e0cf', 0.9), "beetle_under": ('#2a2c6a', 0.0),
    "bat": ('#5e3c80', 0.0), "bat_wing": ('#a47cf0', 0.0), "bat_inner": ('#ff9cd0', 0.0), "bat_eye": ('#ffc04a', 0.9),
    "silk": ('#e8f0ff', 0.3), "t_glow": ('#5ff0ff', 1.0),
    # hedgehog
    "hog_skin": ('#f2d2ac', 0.0), "t_spike": ('#9a6450', 0.0), "hog_foot": ('#6a4030', 0.0),
    # swift / petal / cloud
    "t_swift": ('#4e3266', 0.0), "swift_belly": ('#f4c8dc', 0.0),
    "t_petal": ('#ff8cc0', 0.0),
    "t_cloud": ('#fff0e6', 0.0),
    # crab
    "t_crab": ('#ff5a3c', 0.0), "crab_belly": ('#ffd2b4', 0.0),
}


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    hexc, glow = PAL[name]
    col = srgb(hexc)
    return pbr(name, col, rough=0.9, emissive=(glow, glow, glow) if glow > 0 else None)


# ---------------------------------------------------------------- shapes
def ell(co, rx, ry, rz, stiff=2.0):
    m = max(rx, ry, rz)
    return dict(type='ELLIPSOID', co=tuple(co), radius=m * K, size=(rx / m, ry / m, rz / m), stiffness=stiff)


def ball(co, r, stiff=2.0, neg=False):
    return dict(type='BALL', co=tuple(co), radius=r * K, stiffness=stiff, negative=neg)


def cap(a, b, r, stiff=2.0):
    a, b = Vector(a), Vector(b)
    d = b - a
    q = Vector((1, 0, 0)).rotation_difference(d.normalized())
    return dict(type='CAPSULE', co=tuple((a + b) / 2), radius=r * K, size=(d.length / 2, 1, 1), rot=q, stiffness=stiff)


def blob(name, els, m, tris, res, smooth=2):
    """A soft metaball shape, smoothed and decimated to about `tris` triangles."""
    me = metaball_mesh(name, els, resolution=res, threshold=0.6)
    ob = mesh_object(name, me)
    soften(ob, voxel=0, smooth_iters=smooth, smooth_factor=0.5, target_faces=tris)
    ob.data.materials.append(mat(m))
    return ob


def paint(ob, rules):
    """Recolour faces: rules = [(material, pred(centre, normal))], the first that matches wins."""
    me = ob.data
    names = [m.name for m in me.materials]
    for p in me.polygons:
        c, n = p.center.copy(), p.normal.copy()
        for mname, pred in rules:
            if pred(c, n):
                if mname not in names:
                    me.materials.append(mat(mname))
                    names.append(mname)
                p.material_index = names.index(mname)
                break
    return ob


def bead(c, r, m, seg=(8, 6)):
    return uvsphere("bead", r, seg, tuple(c), mat=mat(m))


def eye_pair(cs, r, outs, m="ink"):
    """Glossy-looking felt eyes: a dark bead with a tiny light glint up front."""
    parts = []
    for c, out in zip(cs, outs):
        c, out = Vector(c), Vector(out).normalized()
        parts.append(bead(c, r, m, (8, 6)))
        g = c + (out * 0.78 + Vector((0, 0, 0.42))).normalized() * r * 0.92
        parts.append(bead(g, r * 0.3, "glint", (5, 3)))
    return parts


def cone(name, base, tip, r0, m, seg=8, r1=0.0):
    base, tip = Vector(base), Vector(tip)
    d = tip - base
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    me.transform(Matrix.Translation((base + tip) / 2) @ q.to_matrix().to_4x4())
    me.materials.append(mat(m))
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def stick(name, pts, r, m, sides=5):
    """A thin tube through points (legs, threads, ropes), capped with a point at each end."""
    P = [Vector(p) for p in pts]
    rs = r if isinstance(r, (list, tuple)) else [r] * len(P)
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        a = Vector((1, 0, 0)) if abs(t.x) < 0.9 else Vector((0, 1, 0))
        u = t.cross(a).normalized()
        v = t.cross(u)
        rings.append([bm.verts.new(p + (u * math.cos(TAU * j / sides) + v * math.sin(TAU * j / sides)) * rs[i]) for j in range(sides)])
    for a_, b_ in zip(rings, rings[1:]):
        for j in range(sides):
            bm.faces.new((a_[j], a_[(j + 1) % sides], b_[(j + 1) % sides], b_[j]))
    t0 = bm.verts.new(P[0] - (P[1] - P[0]).normalized() * rs[0] * 0.5)
    t1 = bm.verts.new(P[-1] + (P[-1] - P[-2]).normalized() * rs[-1] * 0.5)
    for j in range(sides):
        bm.faces.new((t0, rings[0][(j + 1) % sides], rings[0][j]))
        bm.faces.new((t1, rings[-1][j], rings[-1][(j + 1) % sides]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def lens(name, outline, origin, U, V, m, thick=0.004, puff=0.6, below=0.35):
    """A thin puffy closed shape (wings, fins, petals, pads): the outline (u, v) in the U/V plane at
    origin, domed up along U x V by `thick` and a little below, so it reads from both sides."""
    O, U, V = Vector(origin), Vector(U), Vector(V)
    N = U.cross(V).normalized()
    cu = sum(p[0] for p in outline) / len(outline)
    cv = sum(p[1] for p in outline) / len(outline)
    C = O + U * cu + V * cv
    bm = bmesh.new()
    rim = [bm.verts.new(O + U * u + V * v) for u, v in outline]
    mid_t = [bm.verts.new(C + (O + U * u + V * v - C) * puff + N * thick * 0.75) for u, v in outline]
    mid_b = [bm.verts.new(C + (O + U * u + V * v - C) * puff - N * thick * below * 0.75) for u, v in outline]
    top = bm.verts.new(C + N * thick)
    bot = bm.verts.new(C - N * thick * below)
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((rim[i], rim[j], mid_t[j], mid_t[i]))
        bm.faces.new((mid_t[i], mid_t[j], top))
        bm.faces.new((rim[j], rim[i], mid_b[i], mid_b[j]))
        bm.faces.new((mid_b[j], mid_b[i], bot))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def ellipse(rx, ry, n=10, cx=0.0, cy=0.0):
    return [(cx + rx * math.cos(TAU * i / n), cy + ry * math.sin(TAU * i / n)) for i in range(n)]


def mirror_x(ob, name):
    """A mirrored copy across X (left part -> right part)."""
    me = ob.data.copy()
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    me.flip_normals()
    o2 = mesh_object(name, me)
    shade_smooth(o2)
    return o2


def xf(ob, M):
    ob.data.transform(M)
    return ob


def rot(axis, a, about=(0, 0, 0)):
    p = Vector(about)
    return Matrix.Translation(p) @ Matrix.Rotation(a, 4, axis) @ Matrix.Translation(-p)


# ---------------------------------------------------------------- assembling a kind
ROLES = ("body", "head", "ear_l", "ear_r", "wing_l", "wing_r", "leg_f", "leg_b", "tail")


def finish(kind, groups, pivots, ground=True, ao=0.3, rays=14):
    """groups: role -> [objects in the kind's frame]; pivots: role -> joint position.
    Joins each role's objects, bakes AO (with the other parts and a ground plane) into COLOR_0,
    and moves each part's origin to its pivot. Returns the part objects (body first)."""
    parts = {}
    for role in ROLES:
        objs = groups.get(role)
        if not objs:
            continue
        name = kind if role == "body" else f"{kind}__{role}"
        ob = join(objs, name) if len(objs) > 1 else objs[0]
        ob.name = name
        ob.data.name = name
        parts[role] = ob
    assert "body" in parts, kind
    others_ground = []
    if ground:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=50)
        me = bpy.data.meshes.new("tmp_ground")
        bm.to_mesh(me)
        bm.free()
        others_ground = [mesh_object("tmp_ground", me)]
    for role, ob in parts.items():
        others = [o for r, o in parts.items() if r != role] + others_ground
        occ = bake_ao(ob, rays=rays, dist=ao, strength=0.55, others=others)
        glow_v = set()
        for p in ob.data.polygons:
            m = ob.data.materials[p.material_index]
            if m and PAL.get(m.name, ("", 0))[1] > 0.5:
                glow_v.update(p.vertices)

        def col(i, co, n, occ=occ, glow_v=glow_v):
            k = 1.0 if i in glow_v else clamp(occ[i])
            return (k, k, k, 1.0)
        set_point_colors(ob, col)
    for o in others_ground:
        bpy.data.objects.remove(o)
    out = []
    for role, ob in parts.items():
        p = Vector(pivots.get(role, (0, 0, 0))) if role != "body" else Vector((0, 0, 0))
        ob.data.transform(Matrix.Translation(-p))
        ob.location = p
        out.append(ob)
    n = tri_count(out)
    print("TRIS", kind, n, "" if n <= 1500 else "OVER BUDGET 1500")
    return out


# ---------------------------------------------------------------- Meadow
def build_rabbit():
    body = blob("body", [ell((0, 0.02, 0.11), 0.095, 0.12, 0.1), ell((0.06, 0.05, 0.075), 0.055, 0.07, 0.06),
                         ell((-0.06, 0.05, 0.075), 0.055, 0.07, 0.06), ell((0, -0.05, 0.13), 0.065, 0.06, 0.07)],
                "t_fur", 360, 0.012)
    paint(body, [("cream", lambda c, n: n.y < -0.35 and c.z < 0.17 and c.z > 0.05 and abs(c.x) < 0.05)])
    head = blob("head", [ell((0, -0.085, 0.215), 0.064, 0.07, 0.06), ball((0.03, -0.122, 0.2), 0.034),
                         ball((-0.03, -0.122, 0.2), 0.034), ball((0, -0.138, 0.205), 0.028)], "t_fur", 240, 0.009)
    paint(head, [("cream", lambda c, n: c.y < -0.13 and c.z < 0.214)])
    hp = [head, bead((0, -0.168, 0.214), 0.0095, "pink")]
    hp += eye_pair([(0.044, -0.128, 0.236), (-0.044, -0.128, 0.236)], 0.0135, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    ears = {}
    for s, role in ((1, "ear_l"), (-1, "ear_r")):
        base = Vector((s * 0.028, -0.07, 0.262))
        outer = blob("ear", [ell((0, 0, 0.075), 0.022, 0.011, 0.075)], "t_fur", 90, 0.006)
        inner = blob("ear_in", [ell((0, -0.008, 0.078), 0.012, 0.005, 0.058)], "pink", 50, 0.005)
        M = Matrix.Translation(base) @ Matrix.Rotation(s * -0.22, 4, 'Y') @ Matrix.Rotation(0.2, 4, 'X')
        ears[role] = [xf(outer, M), xf(inner, M)]
    tail = blob("tail", [ball((0, 0.132, 0.072), 0.034), ball((0, 0.146, 0.088), 0.024)], "cream", 80, 0.008)
    hind = blob("hind", [ell((0.064, -0.01, 0.018), 0.026, 0.07, 0.019), ell((-0.064, -0.01, 0.018), 0.026, 0.07, 0.019)], "t_fur", 130, 0.007)
    paws = blob("paws", [ell((0.032, -0.088, 0.02), 0.018, 0.026, 0.02), ell((-0.032, -0.088, 0.02), 0.018, 0.026, 0.02)], "t_fur", 80, 0.006)
    return finish("rabbit", {"body": [body], "head": hp, "ear_l": ears["ear_l"], "ear_r": ears["ear_r"], "tail": [tail],
                             "leg_b": [hind], "leg_f": [paws]},
                  {"head": (0, -0.06, 0.17), "ear_l": (0.028, -0.07, 0.265), "ear_r": (-0.028, -0.07, 0.265),
                   "tail": (0, 0.12, 0.07), "leg_b": (0, 0.04, 0.05), "leg_f": (0, -0.07, 0.1)}, ao=0.12)


def spread_wing(name, shoulder, side, outline, m, droop=0.12, thick=0.006, rules=None):
    """A spread wing lying flat out to the side (u = outward, v = backward), drooping a touch. The
    right wing (side -1) is the left one mirrored."""
    sx, sy, sz = shoulder
    U = Vector((math.cos(droop), 0, -math.sin(droop)))
    w = lens(name, outline, (abs(sx), sy, sz), U, Vector((0, 1, 0)), m, thick=thick)
    if rules:
        paint(w, rules)
    if side < 0:
        r = mirror_x(w, name)
        bpy.data.objects.remove(w)
        return r
    return w


def build_duck():
    body = blob("body", [ell((0, 0.01, 0.035), 0.075, 0.125, 0.058), ell((0, -0.075, 0.055), 0.06, 0.05, 0.055),
                         ell((0, 0.095, 0.06), 0.04, 0.05, 0.035)], "duck_side", 380, 0.01)
    paint(body, [("chestnut", lambda c, n: c.y < -0.055 and c.z > 0.03), ("duck_tail", lambda c, n: c.y > 0.12)])
    head = blob("head", [ell((0, -0.112, 0.148), 0.04, 0.045, 0.04), cap((0, -0.095, 0.085), (0, -0.108, 0.14), 0.028)], "emerald", 220, 0.008)
    paint(head, [("cream", lambda c, n: 0.093 < c.z < 0.106)])
    beak = blob("beak", [ell((0, -0.162, 0.136), 0.019, 0.034, 0.01)], "butter", 70, 0.006)
    hp = [head, beak] + eye_pair([(0.03, -0.13, 0.16), (-0.03, -0.13, 0.16)], 0.0075, [(0.7, -0.6, 0), (-0.7, -0.6, 0)])
    tail = blob("tail", [ell((0, 0.135, 0.08), 0.028, 0.04, 0.02), ball((0, 0.152, 0.103), 0.011)], "duck_tail", 90, 0.006)
    wo = [(0, -0.03), (0.05, -0.035), (0.1, -0.02), (0.125, 0.0), (0.1, 0.035), (0.05, 0.05), (0.0, 0.04)]
    sp = lambda c, n: c.y > 0.0 and abs(c.x) > 0.06
    wl = spread_wing("wing_l", (0.045, -0.035, 0.088), 1, wo, "duck_wing", rules=[("speculum", sp)])
    wr = spread_wing("wing_r", (-0.045, -0.035, 0.088), -1, wo, "duck_wing", rules=[("speculum", sp)])
    return finish("duck", {"body": [body], "head": hp, "tail": [tail], "wing_l": [wl], "wing_r": [wr]},
                  {"head": (0, -0.095, 0.09), "tail": (0, 0.11, 0.065), "wing_l": (0.045, -0.035, 0.088), "wing_r": (-0.045, -0.035, 0.088)},
                  ground=False, ao=0.1)


def build_duckling():
    body = blob("body", [ell((0, 0.005, 0.03), 0.04, 0.052, 0.035)], "duckling", 200, 0.006)
    head = blob("head", [ball((0, -0.04, 0.074), 0.03)], "duckling", 150, 0.005)
    beak = blob("beak", [ell((0, -0.068, 0.07), 0.012, 0.018, 0.0065)], "orange", 50, 0.004)
    hp = [head, beak] + eye_pair([(0.018, -0.06, 0.082), (-0.018, -0.06, 0.082)], 0.0058, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    tail = blob("tail", [ball((0, 0.055, 0.045), 0.012)], "duckling", 40, 0.004)
    wl = blob("wl", [ell((0.035, 0.005, 0.037), 0.009, 0.024, 0.014)], "duckling", 50, 0.004)
    wr = blob("wr", [ell((-0.035, 0.005, 0.037), 0.009, 0.024, 0.014)], "duckling", 50, 0.004)
    return finish("duckling", {"body": [body], "head": hp, "tail": [tail], "wing_l": [wl], "wing_r": [wr]},
                  {"head": (0, -0.03, 0.055), "tail": (0, 0.045, 0.04), "wing_l": (0.03, -0.01, 0.042), "wing_r": (-0.03, -0.01, 0.042)},
                  ground=False, ao=0.05)


def build_fox():
    # A C of fur round the centre, opening at the front where the head and tail meet.
    els = []
    for i in range(9):
        a = math.radians(35 + i * 32)
        r = 0.115
        els.append(ell((math.sin(a) * r, -math.cos(a) * r, 0.075), 0.08, 0.08, 0.07))
    body = blob("body", els, "fox", 460, 0.014)
    paint(body, [("fox_dark", lambda c, n: c.z < 0.02)])
    head = blob("head", [ell((0.05, -0.135, 0.085), 0.06, 0.062, 0.05), ell((0.025, -0.19, 0.072), 0.03, 0.045, 0.027),
                         ball((0.09, -0.15, 0.075), 0.03), ball((0.01, -0.15, 0.075), 0.03)], "fox", 280, 0.009)
    paint(head, [("cream", lambda c, n: (c.y < -0.16 and c.z < 0.068) or (n.z < -0.2 and c.y < -0.12))])
    hp = [head, bead((0.012, -0.232, 0.075), 0.011, "ink")]
    for s in (1, -1):   # closed eyes: little dark crescents
        e = blob("lid", [ell((0.05 + s * 0.028, -0.172, 0.103), 0.012, 0.004, 0.004)], "ink", 30, 0.003)
        hp.append(e)
    ears = {}
    for s, role in ((1, "ear_l"), (-1, "ear_r")):
        b = Vector((0.05 + s * 0.032, -0.118, 0.122))
        e = cone("ear", b, b + Vector((s * 0.01, 0.022, 0.06)), 0.025, "fox", seg=7)
        paint(e, [("fox_dark", lambda c, n, b=b: c.z > b.z + 0.035)])
        ears[role] = [e]
    pts = [(-0.08, 0.1, 0.06), (-0.17, 0.02, 0.06), (-0.15, -0.1, 0.06), (-0.07, -0.19, 0.06), (0.03, -0.235, 0.05)]
    rads = [0.05, 0.065, 0.068, 0.06, 0.04]
    tels = [cap(pts[i], pts[i + 1], (rads[i] + rads[i + 1]) / 2) for i in range(len(pts) - 1)]
    tail = blob("tail", tels, "fox", 320, 0.012)
    paint(tail, [("cream", lambda c, n: c.x > -0.04 and c.y < -0.17)])
    paws = blob("paws", [ell((0.11, -0.13, 0.02), 0.022, 0.035, 0.018), ell((0.0, -0.12, 0.02), 0.022, 0.035, 0.018)], "fox_dark", 80, 0.006)
    return finish("fox", {"body": [body, paws], "head": hp, "ear_l": ears["ear_l"], "ear_r": ears["ear_r"], "tail": [tail]},
                  {"head": (0.06, -0.08, 0.08), "ear_l": (0.082, -0.118, 0.122), "ear_r": (0.018, -0.118, 0.122), "tail": (-0.08, 0.09, 0.06)},
                  ao=0.15)


def build_bee():
    body = blob("body", [ell((0, 0.006, 0), 0.016, 0.025, 0.016)], "butter", 130, 0.003)
    paint(body, [("bee_band", lambda c, n: int((c.y + 0.03) / 0.0085) % 2 == 1)])
    head = blob("head", [ball((0, -0.024, 0.002), 0.012)], "bee_band", 60, 0.003)
    sting = cone("sting", (0, 0.028, 0.0), (0, 0.037, -0.002), 0.004, "bee_band", seg=5)
    ant = [stick("ant", [(s * 0.004, -0.032, 0.01), (s * 0.008, -0.04, 0.02)], 0.0013, "bee_band", 4) for s in (1, -1)]
    eyes = eye_pair([(0.007, -0.033, 0.006), (-0.007, -0.033, 0.006)], 0.0045, [(0.5, -0.8, 0), (-0.5, -0.8, 0)])
    wl = lens("wl", ellipse(0.022, 0.012, 9, 0.02, 0.006), (0, 0, 0.014), (1, 0, 0.25), (0, 1, 0), "bee_wing", thick=0.0015)
    wr = mirror_x(wl, "wr")
    return finish("bee", {"body": [body, head, sting] + ant + eyes, "wing_l": [wl], "wing_r": [wr]},
                  {"wing_l": (0.006, 0.0, 0.013), "wing_r": (-0.006, 0.0, 0.013)}, ground=False, ao=0.03, rays=8)


def build_songbird():
    body = blob("body", [ell((0, 0.008, 0.07), 0.042, 0.058, 0.046), ell((0, -0.012, 0.058), 0.036, 0.04, 0.036)], "t_bird", 260, 0.006)
    paint(body, [("breast", lambda c, n: n.y < -0.2 and c.z < 0.09), ("cream", lambda c, n: n.z < -0.55)])
    head = blob("head", [ball((0, -0.038, 0.112), 0.032)], "t_bird", 160, 0.005)
    paint(head, [("breast", lambda c, n: n.y < -0.5 and c.z < 0.105)])
    beak = cone("beak", (0, -0.064, 0.11), (0, -0.088, 0.106), 0.0085, "beak", seg=6)
    hp = [head, beak] + eye_pair([(0.02, -0.06, 0.12), (-0.02, -0.06, 0.12)], 0.0072, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    wo = [(0, -0.02), (0.04, -0.025), (0.085, -0.012), (0.1, 0.005), (0.08, 0.022), (0.045, 0.03), (0.01, 0.03)]
    wl = spread_wing("wing_l", (0.032, -0.012, 0.09), 1, wo, "t_bird_wing")
    wr = spread_wing("wing_r", (-0.032, -0.012, 0.09), -1, wo, "t_bird_wing")
    tail = lens("tail", [(-0.016, 0), (0.016, 0), (0.024, 0.05), (0, 0.044), (-0.024, 0.05)], (0, 0.045, 0.072),
                (1, 0, 0), (0, math.cos(0.45), math.sin(0.45)), "t_bird_wing", thick=0.005)
    legs = {}
    for s, role in ((1, "leg_f"), (-1, "leg_b")):
        l = [stick("leg", [(s * 0.013, 0.0, 0.038), (s * 0.013, -0.003, 0.003)], 0.0028, "beak", 4)]
        for a in (-0.5, 0, 0.5):
            l.append(stick("toe", [(s * 0.013, -0.003, 0.003), (s * 0.013 + math.sin(a) * 0.014, -0.003 - math.cos(a) * 0.014, 0.002)], 0.0022, "beak", 4))
        legs[role] = l
    return finish("songbird", {"body": [body], "head": hp, "wing_l": [wl], "wing_r": [wr], "tail": [tail],
                               "leg_f": legs["leg_f"], "leg_b": legs["leg_b"]},
                  {"head": (0, -0.025, 0.092), "wing_l": (0.032, -0.012, 0.09), "wing_r": (-0.032, -0.012, 0.09),
                   "tail": (0, 0.045, 0.07), "leg_f": (0.013, 0, 0.04), "leg_b": (-0.013, 0, 0.04)}, ao=0.06)


def build_chicken():
    body = blob("body", [ell((0, 0.02, 0.15), 0.085, 0.11, 0.08), ell((0, -0.06, 0.155), 0.07, 0.06, 0.07),
                         ell((0, 0.09, 0.175), 0.06, 0.05, 0.065)], "t_hen", 420, 0.012)
    head = blob("head", [ball((0, -0.085, 0.255), 0.044), cap((0, -0.07, 0.19), (0, -0.08, 0.24), 0.035)], "t_hen", 200, 0.008)
    comb = blob("comb", [ball((0, -0.1, 0.298), 0.016), ball((0, -0.08, 0.305), 0.018), ball((0, -0.06, 0.296), 0.015),
                         ell((0, -0.122, 0.222), 0.011, 0.008, 0.018)], "comb", 110, 0.005)
    beak = cone("beak", (0, -0.122, 0.255), (0, -0.152, 0.249), 0.0125, "butter", seg=6)
    hp = [head, comb, beak] + eye_pair([(0.031, -0.108, 0.266), (-0.031, -0.108, 0.266)], 0.0082, [(0.7, -0.6, 0), (-0.7, -0.6, 0)])
    tail = [lens("tf", [(-0.02, 0), (0.02, 0), (0.03, 0.06), (0.0, 0.085), (-0.03, 0.06)], (0, 0.1, 0.19),
                 (math.cos(a), math.sin(a) * 0.3, 0), (0, 0.55, 0.85), "t_hen_dark", thick=0.008) for a in (-0.35, 0.0, 0.35)]
    wo = [(0, -0.035), (0.05, -0.04), (0.11, -0.02), (0.13, 0.01), (0.1, 0.045), (0.05, 0.06), (0.0, 0.05)]
    wl = spread_wing("wing_l", (0.06, -0.03, 0.185), 1, wo, "t_hen_dark", thick=0.01)
    wr = spread_wing("wing_r", (-0.06, -0.03, 0.185), -1, wo, "t_hen_dark", thick=0.01)
    legs = {}
    for s, role in ((1, "leg_f"), (-1, "leg_b")):
        l = [stick("leg", [(s * 0.03, 0.0, 0.1), (s * 0.03, 0.0, 0.006)], 0.0065, "hen_leg", 5)]
        for a in (-0.55, 0, 0.55):
            l.append(stick("toe", [(s * 0.03, 0.0, 0.006), (s * 0.03 + math.sin(a) * 0.03, -math.cos(a) * 0.03, 0.004)], 0.005, "hen_leg", 4))
        legs[role] = l
    return finish("chicken", {"body": [body], "head": hp, "tail": tail, "wing_l": [wl], "wing_r": [wr],
                              "leg_f": legs["leg_f"], "leg_b": legs["leg_b"]},
                  {"head": (0, -0.065, 0.2), "tail": (0, 0.09, 0.18), "wing_l": (0.06, -0.03, 0.185), "wing_r": (-0.06, -0.03, 0.185),
                   "leg_f": (0.03, 0, 0.1), "leg_b": (-0.03, 0, 0.1)}, ao=0.12)


def build_cat():
    els = [ell((0, 0.03, 0.09), 0.075, 0.085, 0.09), ell((0, -0.025, 0.15), 0.055, 0.05, 0.07),
           ell((0.045, 0.04, 0.05), 0.05, 0.065, 0.05), ell((-0.045, 0.04, 0.05), 0.05, 0.065, 0.05),
           cap((0.025, -0.045, 0.12), (0.027, -0.062, 0.016), 0.018), cap((-0.025, -0.045, 0.12), (-0.027, -0.062, 0.016), 0.018)]
    body = blob("body", els, "t_cat", 420, 0.01)
    paint(body, [("cream", lambda c, n: (n.y < -0.35 and c.z > 0.08 and abs(c.x) < 0.04) or (c.z < 0.03 and c.y < -0.04))])
    head = blob("head", [ell((0, -0.035, 0.245), 0.06, 0.05, 0.05), ball((0.035, -0.056, 0.232), 0.03),
                         ball((-0.035, -0.056, 0.232), 0.03), ball((0, -0.076, 0.229), 0.022)], "t_cat", 280, 0.008)
    paint(head, [("cream", lambda c, n: c.y < -0.07 and c.z < 0.238)])
    hp = [head, bead((0, -0.098, 0.238), 0.0068, "pink")]
    hp += eye_pair([(0.025, -0.078, 0.256), (-0.025, -0.078, 0.256)], 0.0108, [(0.5, -0.85, 0), (-0.5, -0.85, 0)], m="cat_eye")
    ears = {}
    for s, role in ((1, "ear_l"), (-1, "ear_r")):
        b = Vector((s * 0.033, -0.03, 0.278))
        e = cone("ear", b, b + Vector((s * 0.014, 0.004, 0.052)), 0.022, "t_cat", seg=6)
        ei = cone("ear_in", b + Vector((0, -0.007, 0.004)), b + Vector((s * 0.012, -0.004, 0.044)), 0.013, "pink", seg=5)
        ears[role] = [e, ei]
    pts = [(0, 0.1, 0.03), (-0.06, 0.11, 0.016), (-0.105, 0.04, 0.016), (-0.095, -0.04, 0.02), (-0.055, -0.08, 0.024)]
    tail = blob("tail", [cap(pts[i], pts[i + 1], 0.016) for i in range(len(pts) - 1)], "t_cat", 170, 0.006)
    return finish("cat", {"body": [body], "head": hp, "ear_l": ears["ear_l"], "ear_r": ears["ear_r"], "tail": [tail]},
                  {"head": (0, -0.02, 0.19), "ear_l": (0.033, -0.03, 0.28), "ear_r": (-0.033, -0.03, 0.28), "tail": (0, 0.09, 0.03)}, ao=0.12)


def build_frog():
    body = blob("body", [ell((0, 0.005, 0.04), 0.055, 0.065, 0.04), ell((0, -0.04, 0.055), 0.05, 0.04, 0.035),
                         ball((0.03, -0.045, 0.082), 0.02), ball((-0.03, -0.045, 0.082), 0.02)], "t_frog", 300, 0.006)
    paint(body, [("cream", lambda c, n: c.z < 0.035 and n.z < 0.1 and n.y < 0.3)])
    eyes = eye_pair([(0.034, -0.056, 0.092), (-0.034, -0.056, 0.092)], 0.0115, [(0.5, -0.8, 0.2), (-0.5, -0.8, 0.2)])
    cheeks = [bead((s * 0.04, -0.072, 0.054), 0.008, "blush", (6, 4)) for s in (1, -1)]
    hind = blob("hind", [ell((0.05, 0.03, 0.018), 0.025, 0.045, 0.02), ell((0.062, -0.005, 0.004), 0.02, 0.03, 0.006),
                         ell((-0.05, 0.03, 0.018), 0.025, 0.045, 0.02), ell((-0.062, -0.005, 0.004), 0.02, 0.03, 0.006)], "t_frog", 160, 0.005)
    front = blob("front", [cap((0.034, -0.05, 0.035), (0.04, -0.066, 0.004), 0.009), ell((0.042, -0.072, 0.003), 0.012, 0.01, 0.004),
                           cap((-0.034, -0.05, 0.035), (-0.04, -0.066, 0.004), 0.009), ell((-0.042, -0.072, 0.003), 0.012, 0.01, 0.004)],
                 "t_frog", 100, 0.004)
    return finish("frog", {"body": [body] + eyes + cheeks, "leg_b": [hind], "leg_f": [front]},
                  {"leg_b": (0, 0.04, 0.025), "leg_f": (0, -0.05, 0.035)}, ao=0.05)


def build_lilypad():
    n = 18
    out = [(0.16 * math.cos(math.radians(18 + i * (324 / (n - 1)))), 0.16 * math.sin(math.radians(18 + i * (324 / (n - 1))))) for i in range(n)]
    out.append((0.012, 0.0))
    pad = lens("pad", out, (0, 0, 0.0), (1, 0, 0), (0, 1, 0), "lily", thick=0.012, puff=0.75, below=0.2)
    paint(pad, [("lily_rim", lambda c, n: math.hypot(c.x, c.y) > 0.125)])
    bloom = []
    fc = Vector((-0.04, 0.03, 0.012))
    for i in range(6):
        a = i * TAU / 6
        d = Vector((math.cos(a), math.sin(a), 0))
        bloom.append(lens("petal", [(0, -0.01), (0.03, -0.012), (0.045, 0), (0.03, 0.012), (0, 0.01)], fc,
                          (d.x * 0.85, d.y * 0.85, 0.5), (-d.y, d.x, 0), "lily_bloom", thick=0.004))
    bloom.append(bead(fc + Vector((0, 0, 0.012)), 0.012, "butter", (6, 4)))
    return finish("lilypad", {"body": [pad], "head": bloom}, {"head": (0, 0, 0.0)}, ground=False, ao=0.04, rays=8)


def build_fish():
    body = blob("body", [ell((0, -0.005, 0), 0.032, 0.085, 0.04), ell((0, -0.07, 0.002), 0.028, 0.04, 0.032)], "koi", 240, 0.006)
    paint(body, [("cream", lambda c, n: n.z < -0.55 or noise.noise(c * 38 + Vector((3, 1, 2))) > 0.18)])
    eyes = eye_pair([(0.022, -0.094, 0.008), (-0.022, -0.094, 0.008)], 0.0068, [(0.8, -0.5, 0), (-0.8, -0.5, 0)])
    dorsal = lens("dorsal", [(0, -0.04), (0.025, -0.01), (0.012, 0.03), (0, 0.035)], (0, 0, 0.034), (0, 0, 1), (0, 1, 0), "koi_fin", thick=0.003)
    pec = [lens("pec", [(0, 0), (0.03, 0.01), (0.03, 0.03), (0, 0.02)], (s * 0.026, -0.045, -0.015), (s, 0.0, -0.4), (0, 1, 0), "koi_fin", thick=0.002)
           for s in (1, -1)]
    tail = lens("tail", [(0, 0.0), (0.055, 0.042), (0.07, 0.0), (0.055, -0.042)], (0, 0.068, 0), (0, 1, 0), (0, 0, 1), "koi_fin", thick=0.004)
    return finish("fish", {"body": [body, dorsal] + pec + eyes, "tail": [tail]}, {"tail": (0, 0.06, 0)}, ground=False, ao=0.04, rays=8)


def build_dragonfly():
    els = [ball((0, -0.02, 0), 0.016), ball((0, -0.045, 0.004), 0.013)]
    for i in range(6):
        y = 0.0 + i * 0.024
        els.append(cap((0, y, 0), (0, y + 0.024, 0.0), 0.009 - i * 0.0007))
    body = blob("body", els, "t_dragon", 240, 0.0045)
    paint(body, [("dragon_eye", lambda c, n: c.y < -0.04 and abs(c.x) > 0.006 and c.z > -0.004)])
    eyes = [bead((s * 0.011, -0.05, 0.007), 0.0105, "dragon_eye", (8, 6)) for s in (1, -1)]
    wl = [lens("fw", ellipse(0.07, 0.013, 10, 0.075, 0.0), (0, -0.022, 0.009), (math.cos(0.15), -math.sin(0.15), 0.06), (math.sin(0.15), math.cos(0.15), 0), "dragon_wing", thick=0.0015),
          lens("hw", ellipse(0.064, 0.016, 10, 0.07, 0.0), (0, -0.004, 0.008), (math.cos(0.12), math.sin(0.12), 0.05), (-math.sin(0.12), math.cos(0.12), 0), "dragon_wing", thick=0.0015)]
    wr = [mirror_x(w, "w") for w in wl]
    return finish("dragonfly", {"body": [body] + eyes, "wing_l": wl, "wing_r": wr},
                  {"wing_l": (0.007, -0.012, 0.008), "wing_r": (-0.007, -0.012, 0.008)}, ground=False, ao=0.03, rays=8)


# ---------------------------------------------------------------- Cloud
def build_dove():
    body = blob("body", [ell((0, 0.012, 0.075), 0.045, 0.075, 0.045), ell((0, -0.035, 0.08), 0.04, 0.04, 0.04)], "t_dove", 280, 0.007)
    head = blob("head", [ball((0, -0.066, 0.122), 0.03), cap((0, -0.05, 0.09), (0, -0.062, 0.115), 0.024)], "t_dove", 170, 0.006)
    beak = cone("beak", (0, -0.092, 0.12), (0, -0.112, 0.114), 0.0075, "dove_beak", seg=6)
    hp = [head, beak] + eye_pair([(0.019, -0.084, 0.13), (-0.019, -0.084, 0.13)], 0.0068, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    hp += [bead((s * 0.024, -0.08, 0.115), 0.006, "blush", (6, 4)) for s in (1, -1)]
    wo = [(0, -0.025), (0.06, -0.032), (0.12, -0.02), (0.15, 0.0), (0.13, 0.03), (0.07, 0.045), (0.0, 0.04)]
    wl = spread_wing("wing_l", (0.035, -0.02, 0.098), 1, wo, "t_dove_wing")
    wr = spread_wing("wing_r", (-0.035, -0.02, 0.098), -1, wo, "t_dove_wing")
    tail = lens("tail", [(-0.02, 0), (0.02, 0), (0.028, 0.06), (0, 0.065), (-0.028, 0.06)], (0, 0.07, 0.08),
                (1, 0, 0), (0, math.cos(0.25), math.sin(0.25)), "t_dove_wing", thick=0.006)
    legs = {}
    for s, role in ((1, "leg_f"), (-1, "leg_b")):
        l = [stick("leg", [(s * 0.014, 0.0, 0.04), (s * 0.014, -0.004, 0.003)], 0.003, "dove_beak", 4)]
        for a in (-0.5, 0, 0.5):
            l.append(stick("toe", [(s * 0.014, -0.004, 0.003), (s * 0.014 + math.sin(a) * 0.014, -0.004 - math.cos(a) * 0.014, 0.002)], 0.0024, "dove_beak", 4))
        legs[role] = l
    return finish("dove", {"body": [body], "head": hp, "wing_l": [wl], "wing_r": [wr], "tail": [tail], "leg_f": legs["leg_f"], "leg_b": legs["leg_b"]},
                  {"head": (0, -0.05, 0.095), "wing_l": (0.035, -0.02, 0.098), "wing_r": (-0.035, -0.02, 0.098), "tail": (0, 0.065, 0.078),
                   "leg_f": (0.014, 0, 0.042), "leg_b": (-0.014, 0, 0.042)}, ao=0.07)


def build_balloon():
    prof = [(0.0, 0.62), (0.1, 0.632), (0.26, 0.72), (0.39, 0.88), (0.46, 1.08), (0.46, 1.26), (0.4, 1.44), (0.28, 1.58), (0.12, 1.655), (0.0, 1.665)]
    env = lathe("env", prof, seg=16, mat=mat("t_balloon"))

    def gore(c, n):
        a = math.atan2(c.y, c.x) % TAU
        return int(a / (TAU / 16)) % 2 == 1
    paint(env, [("gold", lambda c, n: c.z < 0.7), ("balloon_b", gore)])
    basket = H_box("basket", (0.21, 0.21, 0.15), (0, 0, 0.075), "honey")
    rim = H_box("rim", (0.23, 0.23, 0.025), (0, 0, 0.15), "wood_dark")
    ropes = [stick("rope", [(sx * 0.095, sy * 0.095, 0.15), (sx * 0.075, sy * 0.075, 0.635)], 0.0055, "rope", 4) for sx in (1, -1) for sy in (1, -1)]
    flame = bead((0, 0, 0.36), 0.035, "flame", (8, 6))
    burner = stick("burner", [(0, 0, 0.3), (0, 0, 0.33)], 0.03, "wood_dark", 8)
    return finish("balloon", {"body": [env, basket, rim, burner, flame] + ropes}, {}, ground=False, ao=0.25, rays=10)


def H_box(name, size, loc, m):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(loc)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(size) * 0.15, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    return mesh_object(name, me)


def build_kite():
    top, left, right, bottom = Vector((0, 0, 0.5)), Vector((-0.22, 0, 0.32)), Vector((0.22, 0, 0.32)), Vector((0, 0, 0.0))
    ctr = Vector((0, -0.03, 0.32))
    quarters = [(top, right, "t_kite"), (right, bottom, "kite_b"), (bottom, left, "t_kite"), (left, top, "kite_b")]
    panes = []
    for a, b, m in quarters:
        # a puffy triangle between the centre and two corners
        U = (a - ctr)
        V = (b - ctr)
        o = [(0, 0), (1, 0), (0, 1)]
        bm = bmesh.new()
        P = [ctr + U * u + V * v for u, v in o]
        cen = (P[0] + P[1] + P[2]) / 3
        nrm = U.cross(V).normalized()
        vs = [bm.verts.new(p) for p in P]
        t = bm.verts.new(cen + nrm * 0.008)
        b2 = bm.verts.new(cen - nrm * 0.004)
        for i in range(3):
            bm.faces.new((vs[i], vs[(i + 1) % 3], t))
            bm.faces.new((vs[(i + 1) % 3], vs[i], b2))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new("pane")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat(m))
        panes.append(mesh_object("pane", me))
    sticks = [stick("spar", [top, bottom], 0.006, "honey", 4), stick("spar", [left, right], 0.006, "honey", 4)]
    # The ribbon tail: a wavy string with felt bows (on the ear_l joint: it swings sideways).
    pts = [Vector((0, 0, 0.0)), Vector((0.04, 0, -0.14)), Vector((-0.03, 0, -0.28)), Vector((0.035, 0, -0.42)), Vector((-0.01, 0, -0.56))]
    tail = [stick("string", pts, 0.003, "rope", 4)]
    for i, p in enumerate(pts[1:]):
        m = ("ribbon_a", "butter", "ribbon_b", "t_kite")[i % 4]
        for s in (1, -1):
            tail.append(lens("bow", [(0, 0), (0.035, 0.018), (0.04, -0.014)], p, (s, 0, 0.1), (0, 0, 1), m, thick=0.006))
    return finish("kite", {"body": panes + sticks, "ear_l": tail}, {"ear_l": (0, 0, 0)}, ground=False, ao=0.1, rays=8)


def build_whale():
    els = [ell((0, -1.08, 0.05), 0.6, 0.66, 0.54), ell((0, -0.32, 0.0), 0.7, 0.8, 0.6), ell((0, 0.55, 0.03), 0.47, 0.6, 0.42),
           ell((0, 1.2, 0.06), 0.22, 0.42, 0.2), ell((0, -1.55, -0.02), 0.42, 0.3, 0.36)]
    body = blob("body", els, "t_whale", 980, 0.05, smooth=3)

    def spots(c, n):
        return n.z > 0.3 and noise.noise(c * 5.5 + Vector((5, 2, 1))) > 0.42
    paint(body, [("whale_groove", lambda c, n: n.z < -0.25 and (abs(c.x) * 9) % 1 < 0.28 and c.y < 0.6),
                 ("whale_belly", lambda c, n: n.z < -0.25),
                 ("blush", lambda c, n: -1.45 < c.y < -1.05 and abs(c.x) > 0.4 and -0.22 < c.z < 0.06),
                 ("star", spots)])
    eyes = eye_pair([(0.5, -1.42, 0.14), (-0.5, -1.42, 0.14)], 0.065, [(0.8, -0.5, 0.1), (-0.8, -0.5, 0.1)])
    fo = [(0, -0.05), (0.3, 0.05), (0.62, 0.26), (0.58, 0.38), (0.28, 0.3), (0, 0.18)]
    wl = spread_wing("fin_l", (0.55, -0.72, -0.24), 1, fo, "t_whale", droop=0.45, thick=0.06)
    wr = spread_wing("fin_r", (-0.55, -0.72, -0.24), -1, fo, "t_whale", droop=0.45, thick=0.06)
    flo = [(0.02, 0), (0.3, 0.12), (0.56, 0.36), (0.42, 0.44), (0.18, 0.34), (0, 0.26), (-0.18, 0.34), (-0.42, 0.44), (-0.56, 0.36), (-0.3, 0.12), (-0.02, 0)]
    fluke = lens("fluke", flo, (0, 1.48, 0.06), (1, 0, 0), (0, 1, 0), "t_whale", thick=0.06, below=0.6)
    return finish("whale", {"body": [body] + eyes, "wing_l": [wl], "wing_r": [wr], "tail": [fluke]},
                  {"wing_l": (0.5, -0.66, -0.2), "wing_r": (-0.5, -0.66, -0.2), "tail": (0, 1.25, 0.06)}, ground=False, ao=0.6, rays=10)


# ---------------------------------------------------------------- Crystal and Mushroom
def build_moth():
    body = blob("body", [ell((0, 0.006, 0), 0.016, 0.03, 0.015), ball((0, -0.028, 0.004), 0.013)], "moth_body", 160, 0.0035)
    eyes = eye_pair([(0.008, -0.037, 0.008), (-0.008, -0.037, 0.008)], 0.005, [(0.5, -0.8, 0), (-0.5, -0.8, 0)])
    ant = [lens("ant", [(0, -0.003), (0.02, -0.006), (0.028, 0), (0.02, 0.006), (0, 0.003)], (s * 0.004, -0.036, 0.012),
                (s * 0.5, -0.7, 0.5), (0, 0.4, 0.6), "moth_body", thick=0.002) for s in (1, -1)]
    wo = [(0, -0.012), (0.03, -0.03), (0.06, -0.022), (0.068, 0.004), (0.05, 0.026), (0.022, 0.032), (0, 0.016)]
    spot = lambda c, n: (Vector((abs(c.x), c.y)) - Vector((0.042, -0.006))).length < 0.011
    wl = spread_wing("wl", (0.008, -0.004, 0.004), 1, wo, "t_mothwing", droop=0.0, thick=0.003, rules=[("t_mothspot", spot)])
    wr = spread_wing("wr", (-0.008, -0.004, 0.004), -1, wo, "t_mothwing", droop=0.0, thick=0.003, rules=[("t_mothspot", spot)])
    return finish("moth", {"body": [body] + eyes + ant, "wing_l": [wl], "wing_r": [wr]},
                  {"wing_l": (0.008, -0.004, 0.004), "wing_r": (-0.008, -0.004, 0.004)}, ground=False, ao=0.03, rays=8)


def build_beetle():
    body = blob("body", [ell((0, 0.006, 0.028), 0.04, 0.055, 0.026)], "t_gem", 220, 0.005)
    paint(body, [("beetle_under", lambda c, n: n.z < 0.25 or abs(c.x) < 0.0035)])
    head = blob("head", [ell((0, -0.05, 0.022), 0.022, 0.018, 0.016)], "beetle_under", 70, 0.004)
    horn = cone("horn", (0, -0.058, 0.03), (0, -0.075, 0.05), 0.006, "t_gem", seg=5)
    ant = [stick("ant", [(s * 0.008, -0.064, 0.026), (s * 0.02, -0.085, 0.04)], 0.0018, "beetle_under", 4) for s in (1, -1)]
    eyes = eye_pair([(0.014, -0.06, 0.026), (-0.014, -0.06, 0.026)], 0.0045, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    A, B = [], []
    for i, y in enumerate((-0.026, 0.0, 0.026)):
        for s in (1, -1):
            leg = stick("leg", [(s * 0.028, y, 0.02), (s * 0.05, y + 0.006 * (i - 1), 0.022), (s * 0.062, y + 0.012 * (i - 1), 0.0)], 0.0028, "beetle_under", 4)
            ((A if (i + (s > 0)) % 2 == 0 else B)).append(leg)
    return finish("beetle", {"body": [body, horn] + ant + eyes, "head": [head], "leg_f": A, "leg_b": B},
                  {"head": (0, -0.04, 0.025), "leg_f": (0, 0, 0.02), "leg_b": (0, 0, 0.02)}, ao=0.04, rays=8)


def build_bat():
    body = blob("body", [ell((0, 0.004, 0), 0.027, 0.032, 0.036), ball((0, -0.026, 0.03), 0.025)], "bat", 200, 0.004)
    paint(body, [("bat_inner", lambda c, n: c.y < -0.045 and c.z < 0.03 and c.z > 0.012)])
    ears = []
    for s in (1, -1):
        b = Vector((s * 0.015, -0.022, 0.046))
        ears.append(cone("ear", b, b + Vector((s * 0.012, 0.004, 0.034)), 0.012, "bat", seg=6))
        ears.append(cone("ear_in", b + Vector((0, -0.005, 0.003)), b + Vector((s * 0.01, -0.003, 0.028)), 0.007, "bat_inner", seg=5))
    eyes = [bead((s * 0.011, -0.048, 0.036), 0.0055, "bat_eye", (6, 4)) for s in (1, -1)]
    fangs = [cone("fang", (s * 0.005, -0.05, 0.02), (s * 0.005, -0.05, 0.012), 0.0025, "glint", seg=4) for s in (1, -1)]
    wo = [(0, -0.015), (0.05, -0.032), (0.1, -0.028), (0.135, -0.006), (0.115, 0.008), (0.095, 0.022), (0.072, 0.012), (0.05, 0.03), (0.024, 0.02), (0, 0.022)]
    wl = spread_wing("wl", (0.016, -0.004, 0.012), 1, wo, "bat_wing", droop=0.0, thick=0.004)
    wl = join([wl, stick("bone", [(0.016, -0.004, 0.014), (0.07, -0.026, 0.016), (0.135, -0.006, 0.014)], 0.0026, "bat", 4)], "wl")
    wr = mirror_x(wl, "wr")
    return finish("bat", {"body": [body] + ears + eyes + fangs, "wing_l": [wl], "wing_r": [wr]},
                  {"wing_l": (0.016, -0.004, 0.012), "wing_r": (-0.016, -0.004, 0.012)}, ground=False, ao=0.04, rays=8)


def build_glowworm():
    knot = bead((0, 0, 0), 0.012, "silk", (6, 4))
    thread = [stick("thread", [(0, 0, 0), (0.004, 0, -0.18), (-0.003, 0, -0.36), (0.002, 0, -0.54)], 0.0026, "silk", 4)]
    for z, r in ((-0.2, 0.011), (-0.37, 0.015), (-0.545, 0.021)):
        thread.append(bead((0, 0, z), r, "t_glow", (8, 6)))
    return finish("glowworm", {"body": [knot], "tail": thread}, {"tail": (0, 0, 0)}, ground=False, ao=0.02, rays=6)


def build_hedgehog():
    body = blob("body", [ell((0, 0.015, 0.06), 0.08, 0.1, 0.062)], "hog_skin", 200, 0.007)
    spikes = []
    rnd = random.Random(5)
    n = 0
    tries = 0
    while n < 78 and tries < 2000:
        tries += 1
        u, a = rnd.uniform(-0.2, 1.0), rnd.uniform(0, TAU)
        d = Vector((math.sqrt(1 - u * u) * math.cos(a), math.sqrt(1 - u * u) * math.sin(a), u))
        p = Vector((0, 0.015, 0.06)) + Vector((d.x * 0.078, d.y * 0.098, d.z * 0.06))
        if p.y < -0.045 or p.z < 0.03:
            continue
        nrm = Vector((d.x / 0.078, d.y / 0.098, d.z / 0.06)).normalized()
        dirn = (nrm + Vector((0, 0.7, 0.2))).normalized()
        spikes.append(cone("spike", p - nrm * 0.004, p + dirn * rnd.uniform(0.03, 0.042), 0.011, "t_spike", seg=4))
        n += 1
    face = blob("face", [ell((0, -0.06, 0.055), 0.05, 0.035, 0.045), ell((0, -0.092, 0.045), 0.032, 0.04, 0.03),
                         ball((0.034, -0.06, 0.088), 0.011), ball((-0.034, -0.06, 0.088), 0.011)], "hog_skin", 200, 0.005)
    hp = [face, bead((0, -0.134, 0.046), 0.0105, "ink")]
    hp += eye_pair([(0.024, -0.094, 0.066), (-0.024, -0.094, 0.066)], 0.0075, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    hp += [bead((s * 0.034, -0.09, 0.05), 0.007, "blush", (6, 4)) for s in (1, -1)]
    ff = blob("ff", [ell((0.04, -0.05, 0.012), 0.014, 0.02, 0.012), ell((-0.04, -0.05, 0.012), 0.014, 0.02, 0.012)], "hog_foot", 60, 0.004)
    fb = blob("fb", [ell((0.045, 0.06, 0.012), 0.015, 0.022, 0.012), ell((-0.045, 0.06, 0.012), 0.015, 0.022, 0.012)], "hog_foot", 60, 0.004)
    return finish("hedgehog", {"body": [body] + spikes, "head": hp, "leg_f": [ff], "leg_b": [fb]},
                  {"head": (0, -0.05, 0.05), "leg_f": (0, -0.05, 0.03), "leg_b": (0, 0.06, 0.03)}, ao=0.08, rays=10)


def build_crab():
    body = blob("body", [ell((0, 0.005, 0.034), 0.058, 0.044, 0.024), ell((0, -0.02, 0.03), 0.048, 0.03, 0.02)], "t_crab", 260, 0.005)
    paint(body, [("crab_belly", lambda c, n: n.z < -0.3)])
    eyes = []
    for s in (1, -1):
        base, tip = Vector((s * 0.016, -0.03, 0.05)), Vector((s * 0.022, -0.036, 0.075))
        eyes.append(stick("stalk", [base, tip], 0.003, "t_crab", 4))
        eyes += eye_pair([tip], 0.0075, [(s * 0.4, -0.9, 0.2)])
    claws = {}
    for s, role in ((1, "ear_l"), (-1, "ear_r")):
        sh = Vector((s * 0.05, -0.025, 0.032))
        el = Vector((s * 0.075, -0.05, 0.04))
        arm = stick("arm", [sh, el], 0.0065, "t_crab", 5)
        pincer = blob("pincer", [ell((s * 0.085, -0.075, 0.045), 0.02, 0.026, 0.016), ell((s * 0.078, -0.098, 0.05), 0.008, 0.016, 0.007),
                                 ell((s * 0.092, -0.096, 0.042), 0.007, 0.014, 0.006)], "t_crab", 110, 0.003)
        claws[role] = [arm, pincer]
    A, B = [], []
    for i, y in enumerate((-0.012, 0.008, 0.026)):
        for s in (1, -1):
            leg = stick("leg", [(s * 0.045, y, 0.028), (s * 0.075, y + 0.004, 0.034), (s * 0.095, y + 0.008, 0.0)], 0.0034, "t_crab", 4)
            ((A if (i + (s > 0)) % 2 == 0 else B)).append(leg)
    return finish("crab", {"body": [body] + eyes, "ear_l": claws["ear_l"], "ear_r": claws["ear_r"], "leg_f": A, "leg_b": B},
                  {"ear_l": (0.05, -0.025, 0.032), "ear_r": (-0.05, -0.025, 0.032), "leg_f": (0, 0.008, 0.028), "leg_b": (0, 0.008, 0.028)}, ao=0.05, rays=8)


# ---------------------------------------------------------------- Everywhere
def build_swift():
    body = blob("body", [ell((0, 0.0, 0), 0.03, 0.07, 0.025), ball((0, -0.058, 0.008), 0.024)], "t_swift", 120, 0.006)
    paint(body, [("swift_belly", lambda c, n: n.z < -0.35)])
    tail = [lens("tail", [(0, 0), (s * 0.03, 0.06), (s * 0.012, 0.035), (0, 0.03)][::s], (0, 0.06, 0.0), (1, 0, 0), (0, 1, 0), "t_swift", thick=0.004)
            for s in (1, -1)]
    eyes = eye_pair([(0.014, -0.075, 0.014), (-0.014, -0.075, 0.014)], 0.005, [(0.6, -0.8, 0), (-0.6, -0.8, 0)])
    beak = cone("beak", (0, -0.08, 0.006), (0, -0.094, 0.004), 0.006, "beak", seg=5)
    wo = [(0, -0.02), (0.08, -0.025), (0.17, -0.008), (0.2, 0.012), (0.12, 0.022), (0.04, 0.022), (0, 0.016)]
    wl = spread_wing("wl", (0.02, -0.012, 0.006), 1, wo, "t_swift", droop=-0.05, thick=0.005)
    wr = spread_wing("wr", (-0.02, -0.012, 0.006), -1, wo, "t_swift", droop=-0.05, thick=0.005)
    return finish("swift", {"body": [body, beak] + tail + eyes, "wing_l": [wl], "wing_r": [wr]},
                  {"wing_l": (0.02, -0.012, 0.006), "wing_r": (-0.02, -0.012, 0.006)}, ground=False, ao=0.04, rays=8)


def build_petal():
    o = [(0, -0.023), (0.012, -0.012), (0.016, 0.004), (0.01, 0.019), (0, 0.023), (-0.01, 0.019), (-0.016, 0.004), (-0.012, -0.012)]
    p = lens("petal", o, (0, 0, 0), (1, 0, 0.0), (0, 1, 0), "t_petal", thick=0.003, puff=0.6, below=0.6)
    return finish("petal", {"body": [p]}, {}, ground=False, ao=0.01, rays=4)


def build_cloudlet():
    els = [ball((0, 0, 0.25), 0.35), ball((0.35, 0.05, 0.18), 0.27), ball((-0.35, -0.02, 0.17), 0.26), ball((0.12, 0.16, 0.36), 0.25),
           ball((-0.15, -0.14, 0.33), 0.22), ball((0.56, 0.0, 0.1), 0.16), ball((-0.58, 0.05, 0.1), 0.15), ball((0.0, -0.2, 0.12), 0.22),
           ball((0, 0, -0.62), 0.66, neg=True)]
    c = blob("cloud", els, "t_cloud", 700, 0.035, smooth=3)
    return finish("cloudlet", {"body": [c]}, {}, ground=False, ao=0.35, rays=10)


BUILDERS = [
    ("rabbit", build_rabbit), ("duck", build_duck), ("duckling", build_duckling), ("fox", build_fox), ("bee", build_bee),
    ("songbird", build_songbird), ("chicken", build_chicken), ("cat", build_cat), ("frog", build_frog), ("lilypad", build_lilypad),
    ("fish", build_fish), ("dragonfly", build_dragonfly), ("dove", build_dove), ("balloon", build_balloon), ("kite", build_kite),
    ("whale", build_whale), ("moth", build_moth), ("beetle", build_beetle), ("bat", build_bat), ("glowworm", build_glowworm),
    ("hedgehog", build_hedgehog), ("crab", build_crab), ("swift", build_swift), ("petal", build_petal), ("cloudlet", build_cloudlet),
]


# ---------------------------------------------------------------- previews
def kind_objects(objs, kind):
    return [o for o in objs if o.name == kind or o.name.startswith(kind + "__")]


def preview(objs, kinds):
    """Each kind on its own (posed as modelled), then a sheet of them all."""
    mask_preview_materials(sheen=0.25)
    for m in bpy.data.materials:   # let the glowing bits glow in the previews
        if m.name in PAL and PAL[m.name][1] > 0 and m.use_nodes:
            b = m.node_tree.nodes.get("Principled BSDF")
            if b:
                b.inputs["Emission Color"].default_value = (*srgb(PAL[m.name][0]), 1)
                b.inputs["Emission Strength"].default_value = PAL[m.name][1] * 2.0
    preview_scene(scale=0.6, floor_color=(0.22, 0.3, 0.12))
    bpy.context.scene.view_settings.exposure = -0.6
    paths = []
    for k in kinds:
        show = kind_objects(objs, k)
        for o in objs:
            o.hide_render = o not in show
        bpy.context.view_layer.update()
        sc = bpy.context.scene
        sc.render.resolution_x = sc.render.resolution_y = 420
        cam = frame_camera(show, direction=(0.9, -1.7, 0.85), lens=50, margin=1.2)
        path = os.path.join(PREVIEWS, f"critter_{k}.png")
        render_to(path, cam)
        bpy.data.objects.remove(cam)
        paths.append(path)
    contact_sheet(paths, os.path.join(PREVIEWS, "critters_sheet.png"), cols=5)


def main():
    ensure_dirs()
    reset()
    objs = []
    kinds = []
    for name, fn in BUILDERS:
        if ONLY and name not in ONLY:
            continue
        objs += fn()
        kinds.append(name)
    for o in objs:
        o.select_set(False)
    if not ONLY:
        export_glb(os.path.join(ASSETS, "critters.glb"), objs)
    if "--previews" in ARGS:
        # Fliers and hanging things sit on the preview floor.
        for k in kinds:
            ks = kind_objects(objs, k)
            lo = min((o.matrix_world @ Vector(c)).z for o in ks for c in o.bound_box)
            if lo < 0:
                for o in ks:
                    o.location.z -= lo - 0.002
        bpy.context.view_layer.update()
        preview(objs, kinds)


if __name__ == "__main__":
    main()
