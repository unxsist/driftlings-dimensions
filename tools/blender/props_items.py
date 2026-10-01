"""Skill items kit -> assets/items.glb  (docs/art/ref/props-attributes.png)

Small things a lemming holds (its hand is ~0.35 above the ground). Each part is one object; the pivot is
the grip point and the handle runs along +Z (glTF +Y), like tools.glb:
  pickaxe       wooden handle, curved iron pick (points to -Y / +Y), red ribbon tied round the handle
  shovel        D-grip below the hand, shaft up, a cupped iron spade at the +Z end, twine binding
  umbrella      open patched canopy (blue / cream panels), crook handle below the hand
  bomb          dark round bomb, red bow, bunny face on its front, fuse with a glowing spark (pivot = centre)
  rope_coil     a coil of twisted rope gripped at its top (the coil hangs below the hand) with an iron hook
  wisp_jar      corked glass jar (alpha-blended) with a little glowing wisp inside, twine and a tag
  hand_lantern  a paper lantern hanging from a crooked stick (the lantern hangs in front, -Y)
  kite          (Cloud skill) a felt diamond kite flying ~1.2 above a little wooden string winder held at the
                grip: string to the bridle, coral / cream panels with a lilac patch, wooden spars behind, a
                tail of felt bows. Same grip convention (winder handle along +Z at the origin). The kite
                faces forward and up (it reads from the game camera).
  kite_back     the kite resting diagonally on the back, held by a felt sash round the torso, its tail
                hanging. NOT a hand item: like the outfits (outfits.py), its origin is the head of the V5
                `slot_back` bone in the Driftling's rest space (glTF: +Y up, +Z forward); parent it to
                slot_back with quaternion (0.7071068, 0, 0, 0.7071068), or to `chest` at (0, -0.005, -0.10).
Materials are plain glTF PBR; glowing things carry an emissive colour. COLOR_0: rgb = baked AO, a = 1.
Run: Blender -b --factory-startup -P tools/blender/props_items.py -- [--previews] [--only=part,part]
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
import props_home as H
import props_mushroom as PM
from props_mushroom import sweep, lathe_m, rounded_box, blob, catmull, orient, place, finish, paper_lantern, bvh_of

ARGS = args()
TAU = 2 * math.pi
ONLY = next((a.split("=", 1)[1].split(",") for a in ARGS if a.startswith("--only=")), None)
srgb = PM.srgb


def make_materials():
    M = {}
    M["wood"] = pbr("wood", srgb('#9a6a42'), rough=0.8)
    M["wood_dark"] = pbr("wood_dark", srgb('#5b3b28'), rough=0.85)
    M["iron"] = pbr("iron", srgb('#6a6c72'), rough=0.5, metal=0.55)
    M["iron_dark"] = pbr("iron_dark", srgb('#2f323b'), rough=0.5, metal=0.5)
    M["ribbon_red"] = pbr("ribbon_red", srgb('#c9302c'), rough=0.75)
    M["rope"] = pbr("rope", srgb('#b58c5c'), rough=0.95)
    M["twine"] = pbr("twine", srgb('#cfae7c'), rough=0.95)
    M["canvas_blue"] = pbr("canvas_blue", srgb('#3d5f9f'), rough=0.9)
    M["canvas_cream"] = pbr("canvas_cream", srgb('#e8d9b8'), rough=0.9)
    M["patch_red"] = pbr("patch_red", srgb('#c4563d'), rough=0.9)
    M["bomb"] = pbr("bomb", srgb('#2d303b'), rough=0.45, metal=0.3)
    M["paint_cream"] = pbr("paint_cream", srgb('#eadfc8'), rough=0.8)
    M["fuse"] = pbr("fuse", srgb('#8a6d4a'), rough=0.95)
    M["spark"] = pbr("spark", srgb('#ffd98a'), rough=0.5, emissive=(1.0, 0.72, 0.25))
    M["glass"] = pbr("glass", srgb('#d8f0f2'), rough=0.08)
    g = M["glass"].node_tree.nodes.get("Principled BSDF")
    g.inputs["Alpha"].default_value = 0.28
    try:
        M["glass"].surface_render_method = 'BLENDED'
    except Exception:
        M["glass"].blend_method = 'BLEND'
    M["glass"].use_backface_culling = False
    M["cork"] = pbr("cork", srgb('#b98a57'), rough=0.95)
    M["paper"] = pbr("paper", srgb('#efe2c4'), rough=0.9)
    M["wisp_glow"] = pbr("wisp_glow", srgb('#dffcff'), rough=0.5, emissive=(0.55, 0.95, 1.0))
    M["eyes_dark"] = pbr("eyes_dark", srgb('#1b1d2a'), rough=0.3)
    M["glow"] = pbr("glow", srgb('#ffae42'), rough=0.5, emissive=(1.0, 0.5, 0.12))
    M["tassel_red"] = pbr("tassel_red", srgb('#c23a3a'), rough=0.9)
    M["leaf"] = pbr("leaf", srgb('#6f9a46'), rough=0.85)
    M["kite_coral"] = pbr("kite_coral", srgb('#ff6e58'), rough=0.9)
    M["kite_lilac"] = pbr("kite_lilac", srgb('#a57cf2'), rough=0.9)
    return M


def dbg(parts):
    if "--debug" in ARGS:
        for o in parts:
            print("  part", o.name, tri_count([o]))


def ribbon(name, pts, width, mat, thick=0.006, up=Vector((0, 0, 1)), twist=0.0):
    """A flat strip (closed, thin) following pts; `up` sets which way its flat face points."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    bm = bmesh.new()
    rows = []
    for i, p in enumerate(pts):
        t = i / (n - 1)
        tan = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        side = tan.cross(up)
        if side.length < 1e-4:
            side = tan.cross(Vector((1, 0, 0)))
        side.normalize()
        side = Matrix.Rotation(twist * t, 3, tan) @ side
        nor = side.cross(tan).normalized()
        w = width(t) if callable(width) else width
        rows.append([bm.verts.new(p + side * w * sx + nor * thick * sy) for sx, sy in ((-0.5, 1), (0.5, 1), (0.5, -1), (-0.5, -1))])
    for a, b in zip(rows, rows[1:]):
        for j in range(4):
            bm.faces.new((a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def wrap(name, z0, z1, r, turns, mat, radius=0.007):
    """Cord wound round a shaft of radius r from z0 to z1 (a helix)."""
    n = int(turns * 12)
    pts = [Vector((math.cos(TAU * turns * k / n) * r, math.sin(TAU * turns * k / n) * r, z0 + (z1 - z0) * k / n)) for k in range(n + 1)]
    return sweep(name, pts, radius, mat, sides=5, cap_round=0.8)


def bow(name, centre, M, size=0.05, facing=Vector((0, -1, 0)), up=Vector((0, 0, 1)), tails=True):
    """A ribbon bow: knot, two loops, two tails. Built facing -Y then turned to `facing`."""
    parts = [blob(name + "_knot", (0, -0.005, 0), (size * 0.32, size * 0.28, size * 0.3), M["ribbon_red"], seg=(10, 6))]
    for sx in (-1, 1):
        # a loop: a flattened ring leaning out sideways
        pts = []
        for k in range(13):
            a = TAU * k / 12
            pts.append(Vector((sx * (size * 0.55 + math.cos(a + math.pi) * size * 0.55), 0.004 * math.sin(a), math.sin(a) * size * 0.36)))
        lp = ribbon(name + f"_loop{sx}", pts, lambda t: size * (0.42 + 0.18 * math.sin(math.pi * t)), M["ribbon_red"], thick=0.0045,
                    up=Vector((0, 1, 0)))
        lp.data.transform(Matrix.Rotation(sx * 0.15, 4, 'Y'))
        parts.append(lp)
        if tails:
            tp = [Vector((0, 0, 0)), Vector((sx * size * 0.35, -0.005, -size * 0.7)), Vector((sx * size * 0.55, -0.01, -size * 1.3))]
            parts.append(ribbon(name + f"_tail{sx}", catmull(tp, 3), lambda t: size * (0.36 - 0.08 * t), M["ribbon_red"], thick=0.004,
                                up=Vector((0, 1, 0)), twist=sx * 0.5))
    ob = join(parts, name)
    R = Vector((0, -1, 0)).rotation_difference(Vector(facing).normalized()).to_matrix().to_4x4()
    ob.data.transform(Matrix.Translation(Vector(centre)) @ R)
    return ob


# ---------------------------------------------------------------- parts
def pickaxe(M):
    parts = []
    # handle: grip at the origin, running up to the head, a flared butt below the hand
    hp = catmull([(0, 0, -0.13), (0.004, 0, 0.1), (0.0, 0.0, 0.3), (-0.004, 0, 0.5)], 4)
    parts.append(sweep("pk_handle", hp, lambda t: 0.024 * (1.08 - 0.12 * t), M["wood"], sides=9, cap_round=0.5))
    parts.append(blob("pk_butt", (0, 0, -0.13), (0.03, 0.03, 0.022), M["wood_dark"], seg=(10, 6)))
    # leather-ish rope grip round the hand
    parts.append(wrap("pk_grip", -0.07, 0.05, 0.026, 5, M["rope"], radius=0.007))
    # the head: a curved iron pick, pointed at the front (-Y), a chisel at the back (+Y)
    head = []
    for k in range(17):
        t = k / 16
        y = -0.24 + 0.48 * t
        head.append(Vector((0, y, 0.5 - 0.12 * (2 * t - 1) ** 2 + 0.02)))

    def hr(t):
        return 0.032 * (0.25 + 0.75 * math.sin(math.pi * t) ** 0.6) if t < 0.5 else 0.032 * (0.45 + 0.55 * math.sin(math.pi * t) ** 0.6)
    pick = sweep("pk_pick", head, hr, M["iron"], sides=8, cap_round=0.3)
    for v in pick.data.vertices:  # flatten it sideways: a blade, not a tube
        v.co.x *= 0.6
        v.co.z = 0.5 + (v.co.z - 0.5) * 1.15 if abs(v.co.y) < 0.2 else v.co.z
    parts.append(pick)
    eye = rounded_box("pk_eye", (0.07, 0.075, 0.1), M["iron_dark"], n=4.0, cuts=(3, 3, 3))
    eye.data.transform(Matrix.Translation((0, 0, 0.5)))
    parts.append(eye)
    parts.append(blob("pk_wedge", (0, 0, 0.56), (0.026, 0.03, 0.018), M["wood_dark"], seg=(8, 5)))
    # red ribbon: a band tied round the handle, a knot and two fluttering tails
    parts.append(H.torus("pk_band", 0.027, 0.009, (0, 0, 0.17), M["ribbon_red"], seg=(14, 4)))
    parts[-1].data.transform(Matrix.Translation((0, 0, 0.17)) @ Matrix.Diagonal((1, 1, 2.0, 1)) @ Matrix.Translation((0, 0, -0.17)))
    parts.append(bow("pk_bow", (0.0, -0.03, 0.17), M, size=0.055, facing=Vector((0.3, -1, 0))))
    dbg(parts)
    ob = join(parts, "pickaxe")
    return finish(ob, dist=0.08, strength=0.6, ground=False)


def shovel(M):
    parts = []
    # D-grip below the hand
    parts.append(sweep("sh_shaft", catmull([(0, 0, -0.08), (0.003, 0, 0.15), (0, 0, 0.36)], 4), 0.022, M["wood"], sides=9, cap_round=0.4))
    dpts = [Vector((-0.012, 0, -0.07)), Vector((-0.05, 0, -0.1)), Vector((-0.055, 0, -0.15)), Vector((0, 0, -0.165)),
            Vector((0.055, 0, -0.15)), Vector((0.05, 0, -0.1)), Vector((0.012, 0, -0.07))]
    parts.append(sweep("sh_d", catmull(dpts, 4), 0.014, M["wood"], sides=7))
    parts.append(H.cyl("sh_dbar", 0.016, 0.1, (0, 0, -0.152), M["wood_dark"], seg=8, rot=(0, math.pi / 2, 0)))
    # iron socket and the spade
    parts.append(H.cyl("sh_socket", 0.028, 0.1, (0, 0, 0.38), M["iron_dark"], seg=10, r2=0.034))
    ol = []
    W, L0, L1 = 0.11, 0.42, 0.65

    def bw(t):  # a rounded spade, coming to a soft point
        return W * (1 - t ** 2.4) ** 0.75 * (1 - 0.08 * t) + 0.006
    for k in range(11):  # right edge from shoulder to tip, then back up the left
        t = k / 10
        ol.append((bw(t), L0 + (L1 - L0) * t))
    for k in range(9, 0, -1):
        t = k / 10
        ol.append((-bw(t), L0 + (L1 - L0) * t))
    ol.append((-bw(0), L0))
    blade = PM.prism("sh_blade", [(x, z) for x, z in ol], -0.006, 0.006, M["iron"])
    bm = bmesh.new()
    bm.from_mesh(blade.data)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.004, segments=1, affect='EDGES')
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > 0.03], cuts=2, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(blade.data)
    bm.free()
    for v in blade.data.vertices:  # cup it, and a spine down the middle
        v.co.y += 2.6 * v.co.x ** 2 - 0.012 * (1 - smoothstep(0.0, 0.03, abs(v.co.x)))
    shade_smooth(blade)
    parts.append(blade)
    parts.append(rounded_box("sh_shoulder", (0.232, 0.03, 0.03), M["iron"], n=3.0, cuts=(6, 2, 2)))
    parts[-1].data.transform(Matrix.Translation((0, 0.004, L0 + 0.005)))
    # twine binding under the socket
    parts.append(wrap("sh_twine", 0.26, 0.32, 0.024, 4, M["twine"], radius=0.006))
    dbg(parts)
    ob = join(parts, "shovel")
    return finish(ob, dist=0.08, strength=0.6, ground=False)


def umbrella(M):
    R, TOP, P, SUB, RINGS = 0.4, 0.62, 8, 5, 8
    bm = bmesh.new()
    top = bm.verts.new((0, 0, TOP))
    rings = []
    for i in range(1, RINGS + 1):
        r = i / RINGS
        ring = []
        for j in range(P * SUB):
            phi = TAU * j / (P * SUB)
            u = (j % SUB) / SUB
            sag = math.sin(math.pi * u)
            rr = R * r * (1 - 0.07 * sag * r ** 2) + 0.012 * sag * math.sin(math.pi * r)
            z = TOP - 0.2 * r ** 1.6 - 0.05 * sag * r ** 2 + 0.008 * noise.noise(Vector((math.cos(phi) * r, math.sin(phi) * r, 0)) * 6)
            ring.append(bm.verts.new((rr * math.cos(phi), rr * math.sin(phi), z)))
        rings.append(ring)
    N = P * SUB
    # panels alternate blue / cream (one blue panel is fully patched cream-on-blue later)
    pm = [0, 1, 0, 1, 0, 1, 1, 0]
    for j in range(N):
        f = bm.faces.new((top, rings[0][j], rings[0][(j + 1) % N]))
        f.material_index = pm[j // SUB]
    for i in range(RINGS - 1):
        for j in range(N):
            f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % N], rings[i][(j + 1) % N]))
            f.material_index = pm[j // SUB]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("um_canopy")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["canvas_blue"])
    me.materials.append(M["canvas_cream"])
    can = mesh_object("um_canopy", me)
    if sum(p.normal.z for p in me.polygons) < 0:
        me.flip_normals()
    m = can.modifiers.new("sol", 'SOLIDIFY')
    m.thickness = 0.01
    m.offset = -1
    m.use_rim = True
    apply_modifiers(can)
    shade_smooth(can)
    parts = [can]
    cb = bvh_of(can)
    # patches: little squares sewn onto panels (a hole mended with the other colour, and a red one)
    for k, (phi, r, s_, mat, rot) in enumerate([(TAU * 0.5 / 8, 0.55, 0.11, "patch_red", 0.3), (TAU * 1.45 / 8, 0.68, 0.09, "canvas_blue", -0.4),
                                                (TAU * 4.5 / 8, 0.45, 0.1, "canvas_cream", 0.2), (TAU * 6.6 / 8, 0.62, 0.085, "patch_red", -0.2),
                                                (TAU * 5.5 / 8, 0.72, 0.08, "canvas_blue", 0.5), (TAU * 2.55 / 8, 0.35, 0.07, "canvas_cream", 0.1)]):
        p = Vector((math.cos(phi) * r * R, math.sin(phi) * r * R, 2.0))
        hit = cb.ray_cast(p, Vector((0, 0, -1)))
        if hit[0] is None:
            continue
        pt = rounded_box(f"um_patch{k}", (s_, s_ * 0.9, 0.008), M[mat], n=6.0, cuts=(4, 4, 1))
        # bend the patch to follow the canopy
        for v in pt.data.vertices:
            v.co.z -= 1.4 * (v.co.x ** 2 + v.co.y ** 2)
        pt.data.transform(Matrix.Translation(hit[0] + hit[1] * 0.005) @ orient(hit[1]) @ Matrix.Rotation(rot, 4, 'Z'))
        parts.append(pt)
    # ribs' tips, the top finial, the shaft, the crook
    for j in range(P):
        phi = TAU * j / P
        v = Vector((math.cos(phi) * R * 1.0, math.sin(phi) * R * 1.0, TOP - 0.2 - 0.005))
        parts.append(uvsphere(f"um_tip{j}", 0.012, (6, 3), tuple(v), mat=M["wood_dark"]))
    parts.append(uvsphere("um_knob", 0.026, (10, 6), (0, 0, TOP + 0.015), (1, 1, 1.2), mat=M["wood_dark"]))
    parts.append(sweep("um_shaft", [(0, 0, -0.02), (0, 0, TOP * 0.5), (0, 0, TOP + 0.01)], 0.011, M["wood"], sides=7, caps=False))
    parts.append(H.cyl("um_runner", 0.02, 0.05, (0, 0, TOP - 0.2), M["wood_dark"], seg=8))
    hook = catmull([(0, 0, 0.02), (0, 0, -0.05), (0.0, 0, -0.1), (0.035, 0, -0.145), (0.075, 0, -0.12), (0.08, 0, -0.085)], 4)
    parts.append(sweep("um_hook", hook, 0.016, M["wood"], sides=8, cap_round=0.8))
    parts.append(wrap("um_bind", -0.035, 0.0, 0.017, 3, M["twine"], radius=0.005))
    dbg(parts)
    ob = join(parts, "umbrella")
    return finish(ob, dist=0.1, strength=0.55, ground=False)


def bomb(M):
    parts = []
    body = uvsphere("bo_body", 0.17, (24, 16), (0, 0, 0), (1, 1, 0.96), mat=M["bomb"])
    for v in body.data.vertices:
        v.co += v.co.normalized() * noise.noise(v.co * 14) * 0.003
    parts.append(body)
    # the fuse collar, tipped back a little
    tilt = Matrix.Rotation(0.3, 4, 'X')
    neck = H.cyl("bo_neck", 0.05, 0.07, (0, 0, 0.17), M["bomb"], seg=14)
    rim = H.torus("bo_rim", 0.05, 0.014, (0, 0, 0.205), M["bomb"], seg=(16, 6))
    for o in (neck, rim):
        o.data.transform(tilt)
    parts += [neck, rim]
    top = tilt @ Vector((0, 0, 0.21))
    fuse = catmull([top - Vector((0, 0, 0.02)), top + Vector((0.0, 0.02, 0.05)), top + Vector((0.04, 0.03, 0.09)), top + Vector((0.075, 0.0, 0.1))], 4)
    parts.append(sweep("bo_fuse", fuse, 0.011, M["fuse"], sides=6, strands=2, depth=0.25, pitch=0.03))
    tip = fuse[-1]
    parts.append(blob("bo_spark", tip + Vector((0.012, 0, 0.006)), (0.024, 0.024, 0.024), M["spark"], seg=(8, 6)))
    for k in range(5):  # a little star burst
        a = TAU * k / 5 + 0.3
        d = Vector((math.cos(a), 0.3 * math.sin(a * 2), math.sin(a))).normalized()
        parts.append(blob(f"bo_ray{k}", tip + Vector((0.012, 0, 0.006)) + d * 0.03, (0.009, 0.009, 0.026), M["spark"], seg=(6, 4),
                          rot=Vector((0, 0, 1)).rotation_difference(d).to_matrix()))
    # a red bow tied at the collar, front-left
    parts.append(bow("bo_bow", tilt @ Vector((-0.045, -0.035, 0.175)), M, size=0.07, facing=Vector((-0.4, -1, 0.35))))
    band = H.torus("bo_band", 0.053, 0.012, (0, 0, 0.175), M["ribbon_red"], seg=(16, 4))
    band.data.transform(tilt)
    parts.append(band)
    # the bunny face painted on the front (-Y): head, ears, eyes
    bvh = bvh_of(body)

    def decal(name, x, z, sx, sz, mat, lift=0.0015, rot=0.0):
        hit = bvh.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))
        o = uvsphere(name, 1.0, (14, 6), (0, 0, 0), (sx, sz, 0.006), mat=mat)
        o.data.transform(Matrix.Translation(hit[0] + hit[1] * lift) @ orient(hit[1]) @ Matrix.Rotation(rot, 4, 'Z'))
        return o
    parts.append(decal("bo_head", 0.0, -0.02, 0.058, 0.05, M["paint_cream"]))
    parts.append(decal("bo_earL", -0.028, 0.055, 0.017, 0.045, M["paint_cream"], rot=0.25))
    parts.append(decal("bo_earR", 0.028, 0.055, 0.017, 0.045, M["paint_cream"], rot=-0.25))
    parts.append(decal("bo_eyeL", -0.02, -0.012, 0.008, 0.009, M["bomb"], lift=0.007))
    parts.append(decal("bo_eyeR", 0.02, -0.012, 0.008, 0.009, M["bomb"], lift=0.007))
    parts.append(decal("bo_nose", 0.0, -0.032, 0.007, 0.005, M["ribbon_red"], lift=0.007))
    dbg(parts)
    ob = join(parts, "bomb")
    return finish(ob, dist=0.08, strength=0.55, ground=False)


def rope_coil(M):
    parts = []
    rnd = random.Random(4)
    # the coil: 3 loops in the XZ plane (hanging below the hand), each a little different
    C = Vector((0, 0, -0.125))
    pts = []
    loops = 3
    n = 30 * loops
    for k in range(n + 1):
        t = k / n
        a = TAU * loops * t + math.pi / 2
        r = 0.12 + 0.018 * math.sin(a * 0.5 + 1) + 0.006 * math.sin(a * 3)
        y = -0.045 + 0.09 * t + 0.01 * math.sin(a * 2)
        sh = Vector((0.012 * math.sin(a * 0.33 + 2), 0, 0.01 * math.cos(a * 0.33)))
        pts.append(C + sh + Vector((math.cos(a) * r, y, math.sin(a) * r * 1.05)))
    # the loose end runs down to the hook
    end = pts[-1]
    tail = catmull([end, end + Vector((0.06, 0.03, -0.03)), Vector((0.19, 0.03, -0.07)), Vector((0.22, 0.0, -0.1))], 5)
    rope_pts = pts + tail[1:]
    parts.append(sweep("rc_rope", rope_pts, 0.02, M["rope"], sides=9, strands=3, depth=0.28, pitch=0.1))
    # lashing where the hand grips the bundle at the top
    for k in range(3):
        a0 = Vector((-0.03 + 0.022 * k, 0, -0.01))
        ring = [a0 + Vector((0, math.cos(TAU * j / 10) * 0.052, math.sin(TAU * j / 10) * 0.032)) for j in range(11)]
        parts.append(sweep(f"rc_lash{k}", ring, 0.012, M["rope"], sides=6, caps=False))
    # the iron hook: an eye, a shank and a J with a point, a red wrap where the rope ties on
    hook_top = Vector((0.22, 0.0, -0.11))
    parts.append(H.torus("rc_eye", 0.022, 0.008, tuple(hook_top), M["iron"], rot=(math.pi / 2, 0, 0), seg=(12, 5)))
    j = catmull([hook_top - Vector((0, 0, 0.02)), hook_top - Vector((0, 0, 0.09)), hook_top + Vector((0.005, 0, -0.15)),
                 hook_top + Vector((0.045, 0, -0.175)), hook_top + Vector((0.08, 0, -0.15)), hook_top + Vector((0.085, 0, -0.11))], 4)
    parts.append(sweep("rc_hook", j, lambda t: 0.013 * (1 - 0.7 * smoothstep(0.75, 1.0, t)), M["iron"], sides=8, cap_round=0.9))
    parts.append(H.cyl("rc_collar", 0.017, 0.03, tuple(hook_top - Vector((0, 0, 0.035))), M["ribbon_red"], seg=8))
    dbg(parts)
    ob = join(parts, "rope_coil")
    return finish(ob, dist=0.08, strength=0.6, ground=False)


def wisp_jar(M):
    parts = []
    z0 = -0.13
    # the jar: glass, a thick base, shoulders, a neck with a lip
    prof = [(0, z0), (0.1, z0), (0.125, z0 + 0.015), (0.13, z0 + 0.06), (0.128, z0 + 0.22), (0.11, z0 + 0.27), (0.085, z0 + 0.29),
            (0.084, z0 + 0.315), (0.095, z0 + 0.325), (0.094, z0 + 0.335), (0.0, z0 + 0.335)]
    jar = lathe_m("wj_jar", prof, 24, [M["glass"]])
    parts.append(jar)
    parts.append(H.cyl("wj_cork", 0.08, 0.07, (0, 0, z0 + 0.35), M["cork"], seg=16, r2=0.088))
    parts.append(uvsphere("wj_corktop", 0.088, (16, 5), (0, 0, z0 + 0.385), (1, 1, 0.18), mat=M["cork"]))
    # twine round the neck, a tag on a loop
    for k, z in enumerate((z0 + 0.296, z0 + 0.306)):
        parts.append(H.torus(f"wj_tw{k}", 0.088, 0.006, (0, 0, z), M["twine"], seg=(18, 4)))
    tag_top = Vector((0.095, -0.03, z0 + 0.3))
    parts.append(sweep("wj_string", catmull([tag_top, tag_top + Vector((0.03, -0.02, -0.04)), tag_top + Vector((0.05, -0.03, -0.08))], 3),
                       0.004, M["twine"], sides=4))
    tag = rounded_box("wj_tag", (0.05, 0.008, 0.07), M["paper"], n=5.0, cuts=(3, 1, 3))
    tp = tag_top + Vector((0.055, -0.035, -0.12))
    tag.data.transform(Matrix.Translation(tp) @ Matrix.Rotation(-0.5, 4, 'Z') @ Matrix.Rotation(0.2, 4, 'Y'))
    parts.append(tag)
    leaf = uvsphere("wj_leaf", 1.0, (8, 4), (0, 0, 0), (0.01, 0.003, 0.02), mat=M["leaf"])
    leaf.data.transform(Matrix.Translation(tp + Vector((-0.004, -0.006, 0.0))) @ Matrix.Rotation(-0.5, 4, 'Z') @ Matrix.Rotation(0.4, 4, 'Y'))
    parts.append(leaf)
    # the wisp: a soft teardrop ghost with a curling tail and two little eyes, floating inside
    wc = Vector((0, 0, z0 + 0.14))
    els = [{"co": tuple(wc), "radius": 0.075 * 1.74},
           {"co": tuple(wc + Vector((0, 0.005, -0.04))), "radius": 0.06 * 1.74, "type": "ELLIPSOID", "size": (1.0, 0.9, 0.8)}]
    tail = [wc + Vector((0.0, 0.01, -0.06)), wc + Vector((0.03, 0.015, -0.095)), wc + Vector((0.06, 0.01, -0.09)), wc + Vector((0.07, 0.0, -0.06))]
    for k, (p, rr) in enumerate(zip(tail, (0.045, 0.03, 0.02, 0.012))):
        els.append({"co": tuple(p), "radius": rr * 1.74})
    for sx in (-1, 1):  # little arm nubs
        els.append({"co": tuple(wc + Vector((sx * 0.07, 0, -0.025))), "radius": 0.02 * 1.74})
    wisp = mesh_object("wj_wisp", metaball_mesh("wj_wisp", els, resolution=0.006))
    wisp = soften(wisp, voxel=0.006, smooth_iters=3, target_faces=500)
    wisp.data.materials.append(M["wisp_glow"])
    parts.append(wisp)
    hit = bvh_of(wisp).ray_cast(wc + Vector((0, -1, 0.012)), Vector((0, 1, 0)))
    fy = hit[0].y if hit[0] is not None else wc.y - 0.07
    for sx in (-1, 1):
        parts.append(uvsphere(f"wj_eye{sx}", 1.0, (8, 5), (sx * 0.024, fy + 0.002, wc.z + 0.012), (0.011, 0.006, 0.015), mat=M["eyes_dark"]))
    dbg(parts)
    ob = join(parts, "wisp_jar")
    return finish(ob, dist=0.06, strength=0.5, ground=False)


def hand_lantern(M):
    parts = []
    stick = catmull([(0, 0, -0.1), (0.004, 0, 0.15), (0.0, -0.01, 0.4), (0.0, -0.06, 0.52), (0.0, -0.14, 0.56), (0.0, -0.2, 0.54)], 5)
    parts.append(sweep("hl_stick", stick, lambda t: 0.018 * (1.1 - 0.4 * t), M["wood"], sides=8, cap_round=0.6))
    parts.append(blob("hl_knot", (0.0, 0.0, 0.26), (0.022, 0.022, 0.014), M["wood_dark"], seg=(8, 5)))
    parts.append(wrap("hl_grip", -0.05, 0.05, 0.02, 4, M["twine"], radius=0.006))
    tipp = Vector((0.0, -0.19, 0.535))
    M2 = dict(M)
    lan = paper_lantern("hl_lan", tipp, 0.08, 0.2, M2, seg=8)
    parts.append(lan)
    dbg(parts)
    ob = join(parts, "hand_lantern")
    return finish(ob, dist=0.06, strength=0.5, ground=False)


def kite_shape(name, M, mats, size=1.0):
    """A felt diamond kite in the XZ plane, its face toward -Y, centre (spar crossing) at the origin.
    mats: dict with panel_a, panel_b, patch, hem, spar, tail_a, tail_b, string (material objects).
    Returns (object, bottom tip, bridle point on the front)."""
    T, B, Wd, C = 0.22 * size, 0.3 * size, 0.19 * size, 0.05 * size
    top, bot, left, right = Vector((0, 0, T)), Vector((0, 0, -B)), Vector((-Wd, 0, 0)), Vector((Wd, 0, 0))
    cen = Vector((0, 0, 0))

    def bow_y(p):   # the sail bellies back between the spars, the edges pulled flat
        u = 1 - min(1.0, abs(p.x) / Wd)
        v = 1 - min(1.0, abs(p.z) / (T if p.z > 0 else B))
        return 0.025 * size * u * v
    parts = []
    tris = [(top, left, mats["panel_a"]), (top, right, mats["panel_b"]), (bot, left, mats["panel_b"]), (bot, right, mats["panel_a"])]
    for k, (a, b, mat) in enumerate(tris):
        bm = bmesh.new()
        n = 4
        rows = []
        for i in range(n + 1):
            row = []
            for j in range(n + 1 - i):
                # barycentric grid on (cen, a, b)
                wa, wb = i / n, j / n
                p = cen * (1 - wa - wb) + a * wa + b * wb
                p = Vector((p.x, bow_y(p), p.z))
                row.append(bm.verts.new(p))
            rows.append(row)
        for i in range(n):
            for j in range(n - i):
                bm.faces.new((rows[i][j], rows[i + 1][j], rows[i][j + 1]))
                if j < n - i - 1:
                    bm.faces.new((rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
        me = bpy.data.meshes.new(f"{name}_p{k}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mat)
        ob = mesh_object(f"{name}_p{k}", me)
        if sum(p.normal.y for p in me.polygons) > 0:
            me.flip_normals()
        m = ob.modifiers.new("sol", 'SOLIDIFY')
        m.thickness = 0.008 * size
        m.offset = 0.0
        m.use_rim = True
        apply_modifiers(ob)
        shade_smooth(ob)
        parts.append(ob)
    # a hemmed edge, the round patch on the front, the spars behind
    rim = [top, left, bot, right, top]
    edge = []
    for a, b in zip(rim, rim[1:]):
        for t in range(4):
            q = a.lerp(b, t / 4)
            edge.append(Vector((q.x, bow_y(q), q.z)))
    edge.append(edge[0])
    parts.append(sweep(f"{name}_hem", edge, 0.007 * size, mats["hem"], sides=5, caps=False))
    patch = H.cyl(f"{name}_patch", 0.055 * size, 0.008 * size, (0, -0.006 * size, C * 0.3), mats["patch"], seg=12, rot=(math.pi / 2, 0, 0))
    parts.append(patch)
    parts.append(H.cyl(f"{name}_dot", 0.022 * size, 0.008 * size, (0, -0.01 * size, C * 0.3), mats["hem"], seg=8, rot=(math.pi / 2, 0, 0)))
    parts.append(sweep(f"{name}_spine", [top + Vector((0, 0.012 * size, -0.01 * size)), bot + Vector((0, 0.012 * size, 0.01 * size))],
                       0.0065 * size, mats["spar"], sides=5))
    parts.append(sweep(f"{name}_cross", [left + Vector((0.01 * size, 0.012 * size, 0)), Vector((0, 0.03 * size, 0)),
                                         right + Vector((-0.01 * size, 0.012 * size, 0))], 0.0065 * size, mats["spar"], sides=5))
    ob = join(parts, name)
    return ob, bot, Vector((0, -0.012 * size, 0))


def kite_tail(name, start, mats, size=1.0, sway=(0.06, 0.04), length=0.42, bows=4):
    """a string hanging from `start` (gravity -Z) in a lazy S, with little felt bows along it."""
    L = length * size
    pts = [start + Vector((math.sin(t * 2.6) * sway[0] * size * t, math.sin(t * 1.7 + 0.5) * sway[1] * size * t, -L * t))
           for t in [k / 12 for k in range(13)]]
    parts = [sweep(name + "_s", pts, 0.0035 * size, mats["string"], sides=4, caps=False)]
    for b in range(bows):
        p = pts[int((b + 1) * 12 / (bows + 0.6))]
        mat = mats["tail_a"] if b % 2 == 0 else mats["tail_b"]
        for sx in (-1, 1):
            w = uvsphere(f"{name}_b{b}{sx}", 1.0, (6, 3), (0, 0, 0), (0.024 * size, 0.006 * size, 0.014 * size), mat=mat)
            w.data.transform(Matrix.Translation(p + Vector((sx * 0.02 * size, 0, 0))) @ Matrix.Rotation(sx * 0.25 + b * 0.4, 4, 'Y'))
            parts.append(w)
        parts.append(uvsphere(f"{name}_k{b}", 0.008 * size, (5, 3), tuple(p), mat=mat))
    return join(parts, name)


def kite_mats(M):
    return dict(panel_a=M["kite_coral"], panel_b=M["canvas_cream"], patch=M["kite_lilac"], hem=M["canvas_cream"],
                spar=M["wood_dark"], tail_a=M["kite_lilac"], tail_b=M["kite_coral"], string=M["twine"])


def kite(M):
    mats = kite_mats(M)
    parts = []
    # the winder: a dowel handle with a spool of twine, held at the origin
    parts.append(H.cyl("ki_handle", 0.016, 0.16, (0, 0, -0.01), M["wood"], seg=8))
    parts.append(H.cyl("ki_spool", 0.034, 0.05, (0, 0, 0.035), M["twine"], seg=12))
    for z in (0.008, 0.062):
        parts.append(H.cyl(f"ki_flange{z}", 0.046, 0.008, (0, 0, z), M["wood_dark"], seg=12))
    parts.append(uvsphere("ki_knob", 0.02, (8, 5), (0, 0, -0.095), mat=M["wood_dark"]))
    # the kite, flying above and a little ahead, its face turned forward and up
    k, bot, bridle = kite_shape("ki_kite", M, mats, 1.0)
    R = Matrix.Translation((0.06, -0.14, 1.18)) @ Matrix.Rotation(math.radians(-38), 4, 'X') @ Matrix.Rotation(math.radians(-8), 4, 'Y')
    k.data.transform(R)
    parts.append(k)
    bw = R @ bridle
    a = Vector((0.0, 0.0, 0.066))
    mid = a.lerp(bw, 0.5) + Vector((0.03, 0.03, -0.05))
    parts.append(sweep("ki_string", catmull([a, mid, bw], 6), 0.0035, M["twine"], sides=4, caps=False))
    parts.append(kite_tail("ki_tail", R @ bot, mats, 1.0))
    dbg(parts)
    ob = join(parts, "kite")
    return finish(ob, dist=0.06, strength=0.5, ground=False)


def kite_back(M):
    import outfits as OF
    V = OF.v5_model()
    mats = kite_mats(M)
    parts = []
    k, bot, bridle = kite_shape("kb_kite", M, mats, 0.85)
    # face away from her back, top tip up toward her left shoulder
    R = Matrix.Translation((0.05, 0.225, 0.44)) @ Matrix.Rotation(math.radians(38), 4, 'Y') @ Matrix.Rotation(math.pi, 4, 'Z') @ \
        Matrix.Rotation(math.radians(-8), 4, 'X')
    k.data.transform(R)
    parts.append(k)
    parts.append(kite_tail("kb_tail", R @ bot, mats, 0.85, sway=(0.04, 0.03), length=0.3, bows=3))
    # the sash: over her right shoulder, across the kite, to her left hip
    pts, nrm = OF.sash_points(V, (-0.085, 0.0, 0.6), (0.2, 0.0, 0.3), off=0.008, n=20)
    for p in pts:   # pass over the kite where it lies on her back
        if p.y > 0.1:
            p.y = max(p.y, 0.255 + 0.04 * (1 - abs(p.x) / 0.3))
    ob, vc = OF.band("kb_sash", pts, [nrm] * len(pts), 0.024, 0.007, [(1, 1, 1)], M["twine"], cs=4, closed=True)
    parts.append(ob)
    for o in (V["body"], V["face"]):
        bpy.data.objects.remove(o)
    dbg(parts)
    ob = join(parts, "kite_back")
    finish(ob, dist=0.06, strength=0.5, ground=False)
    ob.data.transform(Matrix.Translation(-Vector((0, 0.1, 0.45))))   # origin = slot_back head
    return ob


PARTS = [
    ("pickaxe", pickaxe),
    ("shovel", shovel),
    ("umbrella", umbrella),
    ("bomb", bomb),
    ("rope_coil", rope_coil),
    ("wisp_jar", wisp_jar),
    ("hand_lantern", hand_lantern),
    ("kite", kite),
    ("kite_back", kite_back),
]


# ---------------------------------------------------------------- previews
VIEWS = {"pickaxe": (1.7, -0.7, 0.5), "shovel": (1.0, -1.6, 0.6)}


def setup_previews():
    mask_preview_materials(skip=("glass",))
    preview_scene(world=(0.5, 0.47, 0.43), floor_color=(0.62, 0.56, 0.47), res=900, scale=0.5)
    bpy.context.scene.view_settings.exposure = -0.6


def lift_to_floor(ob):
    zs = [(ob.matrix_world @ Vector(c)).z for c in ob.bound_box]
    ob.location.z -= min(zs) - 0.002


def render_item(ob):
    others = [o for o in bpy.data.objects if o.type == 'MESH' and o is not ob and o.name != "preview_floor"]
    for o in others:
        o.hide_render = True
    sc = bpy.context.scene
    sc.render.resolution_x = 700
    sc.render.resolution_y = 700
    cam = frame_camera([ob], direction=VIEWS.get(ob.name, (0.75, -1.7, 0.6)), lens=50, margin=1.05)
    render_to(os.path.join(PREVIEWS, f"items_{ob.name}.png"), cam)
    bpy.data.objects.remove(cam)
    for o in others:
        o.hide_render = False


def preview_kite_on_v5(kite_ob, back_ob, objs):
    """V5 holding the kite (at the prop bone) and V5 with it on her back (at slot_back): 3 views each."""
    import outfits as OF
    V = OF.v5_model()
    body, face = V["body"], V["face"]
    felt_preview_materials(skip=("eye_black", "eye_shine", "glass"))
    for o in objs:
        o.hide_render = True
        o.rotation_euler = (0, 0, 0)
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = 620
    shots = []
    for ob, loc in ((kite_ob, (-0.24, -0.018, 0.266)), (back_ob, (0.0, 0.1, 0.45))):
        ob.hide_render = False
        zs = [(ob.matrix_world @ Vector(c)).z for c in ob.bound_box]
        ob.location = loc
        for name, d, tgt, dist in (("front", (0.2, -1.0, 0.25), (0, 0, 0.75), 3.6), ("three_quarter", (0.8, -0.7, 0.45), (0, 0, 0.75), 3.6),
                                   ("back", (-0.5, 0.9, 0.4), (0, 0, 0.7), 3.4)):
            cam = camera("kc", Vector(tgt) + Vector(d).normalized() * dist, tgt, lens=50)
            p = os.path.join(PREVIEWS, f"items_kite_v5_{ob.name}_{name}.png")
            render_to(p, cam)
            bpy.data.objects.remove(cam)
            shots.append(p)
        ob.hide_render = True
    contact_sheet(shots, os.path.join(PREVIEWS, "items_kite_v5.png"), cols=3)
    for o in (body, face):
        bpy.data.objects.remove(o)


def main():
    ensure_dirs()
    reset()
    M = make_materials()
    objs = []
    for name, fn in PARTS:
        if ONLY and name not in ONLY:
            continue
        ob = fn(M)
        assert ob.name == name, ob.name
        objs.append(ob)
        d = ob.dimensions
        lo = [min((ob.matrix_world @ Vector(c))[i] for c in ob.bound_box) for i in range(3)]
        hi = [max((ob.matrix_world @ Vector(c))[i] for c in ob.bound_box) for i in range(3)]
        print("TRIS", name, tri_count([ob]), "size %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "z %.2f..%.2f" % (lo[2], hi[2]),
              "mats", ",".join(m.name for m in ob.data.materials))
    if not ONLY:
        export_glb(os.path.join(ASSETS, "items.glb"), objs)
    if "--previews" in ARGS:
        setup_previews()
        for ob in objs:
            lift_to_floor(ob)
        for ob in objs:
            render_item(ob)
        if not ONLY:
            for lo in [o for o in bpy.data.objects if o.type == 'LIGHT']:
                lo.location *= 2.4
                lo.data.energy *= 2.4 ** 2
                lo.data.size *= 2.4
            preview_row(objs, os.path.join(PREVIEWS, "items_parts.png"), gap=0.12, direction=(0.35, -1.8, 0.55), res=1600)
        by = {o.name: o for o in objs}
        if "kite" in by and "kite_back" in by:
            preview_kite_on_v5(by["kite"], by["kite_back"], objs)


if __name__ == "__main__":
    main()
