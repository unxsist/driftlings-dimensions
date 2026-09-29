"""The lantern-tree home (the exit) -> assets/home.glb

Built part by part, each previewed on its own before they're put together:
  trunk     a wide old trunk with a root flare, a doorway and two window recesses carved in
  door      plank door with iron straps and a brass knob, under a bent-log arch
  windows   round windows: warm glass, wooden frames, cross muntins
  chimney   stacked stones up the trunk's side
  porch     a little deck, two stone steps, corner posts with rails, a hanging lantern
  bits      welcome mat, flower pot, mailbox
  canopy    a big cumulus crown (plus leaf cards)
  lanterns  paper lanterns on strings hanging all round the crown's underside
Units: 1 = one lemming height (Blender metres). Front (the door) faces -Y.
Run: Blender -b --factory-startup -P tools/blender/props_home.py -- [--previews]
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
import props_tree as T  # leaf texture, leaf cards

ARGS = args()
R = random.Random(7)
TAU = 2 * math.pi
K = 1.0 / 0.575
CANOPY_C = Vector((0.0, 0.1, 6.7))
DOOR_W, DOOR_H = 1.0, 1.65


def srgb(h):
    return T.srgb(h)


def cap(a, b, r, stiff=2.0):
    return T.cap(a, b, r, stiff)


def chain(pts, radii, stiff=2.0):
    return T.chain(pts, radii, stiff)


def ell(co, rx, ry, rz, stiff=2.0):
    return T.ell(co, rx, ry, rz, stiff)


def box(name, size, loc, mat=None, bevel=0.0, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    ob.rotation_euler = rot
    ob.location = loc
    apply_transform(ob)
    return ob


def cyl(name, r, h, loc, mat=None, seg=16, rot=(0, 0, 0), r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    ob.rotation_euler = rot
    ob.location = loc
    apply_transform(ob)
    shade_smooth(ob)
    return ob


def torus(name, R_, r, loc, mat=None, rot=(0, 0, 0), seg=(32, 8)):
    bm = bmesh.new()
    for i in range(seg[0]):
        a = TAU * i / seg[0]
        for j in range(seg[1]):
            b = TAU * j / seg[1]
            bm.verts.new(((R_ + r * math.cos(b)) * math.cos(a), (R_ + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
    bm.verts.ensure_lookup_table()
    for i in range(seg[0]):
        for j in range(seg[1]):
            a0 = i * seg[1] + j
            a1 = i * seg[1] + (j + 1) % seg[1]
            b0 = ((i + 1) % seg[0]) * seg[1] + j
            b1 = ((i + 1) % seg[0]) * seg[1] + (j + 1) % seg[1]
            bm.faces.new((bm.verts[a0], bm.verts[b0], bm.verts[b1], bm.verts[a1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    ob.rotation_euler = rot
    ob.location = loc
    apply_transform(ob)
    shade_smooth(ob)
    return ob


def apply_transform(ob):
    me = ob.data
    me.transform(ob.matrix_basis)
    ob.matrix_basis = Matrix.Identity(4)


def _unused_boolean_cut(target, cutter):
    mod = target.modifiers.new("cut", 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.solver = 'EXACT'
    mod.object = cutter
    bpy.context.view_layer.objects.active = target
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(target.evaluated_get(dg))
    target.modifiers.remove(mod)
    old = target.data
    target.data = me
    bpy.data.meshes.remove(old)
    bpy.data.objects.remove(cutter)


def door_outline(w, h, n=14):
    """A round-topped doorway, as XZ points (bottom centre at 0)."""
    r = w / 2
    pts = [(-r, 0.0), (r, 0.0), (r, h - r)]
    for i in range(1, n):
        a = math.pi * i / n
        pts.append((r * math.cos(a), h - r + r * math.sin(a)))
    pts.append((-r, h - r))
    return pts


def prism(name, outline, y0, y1, mat=None, grow=0.0):
    """Extrude an XZ outline between y0 and y1 (outline optionally grown outward)."""
    bm = bmesh.new()
    cx = sum(p[0] for p in outline) / len(outline)
    cz = sum(p[1] for p in outline) / len(outline)
    ring = []
    for x, z in outline:
        d = Vector((x - cx, z - cz))
        g = d.normalized() * grow if d.length > 0 else Vector((0, 0))
        ring.append((x + g.x, z + g.y))
    a = [bm.verts.new((x, y0, z)) for x, z in ring]
    b = [bm.verts.new((x, y1, z)) for x, z in ring]
    bm.faces.new(a[::-1])
    bm.faces.new(b)
    n = len(ring)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    return mesh_object(name, me)


def surface_y(ob, x, z):
    """Where the trunk's front surface is (y) at (x, z), casting from the front."""
    hit, loc, n, i = ob.ray_cast(Vector((x, -6, z)), Vector((0, 1, 0)))
    return loc.y if hit else -1.0


def surface_at(ob, angle, z, r0=6.0):
    """Surface point on the trunk at a compass angle (0 = front, -Y) and height."""
    d = Vector((math.sin(angle), -math.cos(angle), 0))
    hit, loc, n, i = ob.ray_cast(d * r0 + Vector((0, 0, z)), -d)
    return (loc, n) if hit else (d * 1.0 + Vector((0, 0, z)), d)


# ---------------------------------------------------------------- parts
def build_trunk():
    els = []
    pts = [(0, 0, -0.3), (0.05, 0.05, 1.0), (0.1, 0.12, 2.2), (-0.05, 0.1, 3.4), (0.0, 0.05, 4.5), (0.05, 0.1, 5.4)]
    els += chain(pts, [1.75, 1.45, 1.25, 1.05, 0.8, 0.55])
    els.append(ell((0, 0, 0.15), 2.05, 1.95, 0.6))
    for i in range(9):
        a = TAU * i / 9 + R.uniform(-0.2, 0.2)
        if abs(((a + math.pi / 2) % TAU) - math.pi) < 0.35:  # keep the doorstep clear
            a += 0.5
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0)) * R.uniform(-0.3, 0.3)
        L = R.uniform(2.3, 3.0)
        p0 = d * 0.9 + Vector((0, 0, 0.8))
        p1 = d * (L * 0.55) + side + Vector((0, 0, 0.2))
        p2 = d * L + side * 1.5 + Vector((0, 0, -0.08))
        els += chain([p0, p1, p2], [0.42, 0.26, 0.13])
    for i, (az, el, L) in enumerate([(30, 38, 2.3), (120, 44, 2.1), (210, 36, 2.5), (300, 46, 2.0), (80, 62, 1.6), (250, 58, 1.7)]):
        a, e = math.radians(az), math.radians(el)
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        p0 = Vector((0.05, 0.05, 4.4 + 0.12 * i))
        p1 = p0 + d * L * 0.55 + Vector((0, 0, 0.12))
        p2 = p0 + d * L + Vector((0, 0, 0.3))
        els += chain([p0, p1, p2], [0.34, 0.24, 0.14])
    me = metaball_mesh("trunk", els, resolution=0.07)
    ob = soften(mesh_object("trunk", me), voxel=0.05, smooth_iters=4, target_faces=6000)
    # Bark: twisting vertical grooves.
    for v in ob.data.vertices:
        c = v.co
        g = math.sin(math.atan2(c.y, c.x) * 13 + c.z * 0.6 + noise.noise(c * 1.2) * 3) * 0.5 + 0.5
        v.co -= v.normal * 0.05 * g * smoothstep(-0.1, 0.8, c.z) * (1 - smoothstep(4.6, 5.4, c.z))
    # Press the doorway and the window recesses into the trunk: every vertex in front of the
    # opening is pushed back onto a flat plane (a soft edge round it), so door and glass sit in.
    y_door = surface_y(ob, 0, 1.0) + 0.3
    hw = (DOOR_W + 0.32) / 2
    for v in ob.data.vertices:
        c = v.co
        if c.y > y_door or c.z < 0.0 or c.z > DOOR_H + 0.35:
            continue
        # Inside the round-topped outline (with a margin fading out).
        top = DOOR_H - hw + 0.12
        dx = abs(c.x)
        inside = dx - hw if c.z < top else math.hypot(c.x, c.z - top) - hw
        k = 1 - smoothstep(0.0, 0.18, inside)
        if k > 0:
            c.y = c.y + (y_door - c.y) * k
    for ang, z in WINDOWS:
        loc, n = surface_at(ob, ang, z)
        plane = loc - n * 0.14
        for v in ob.data.vertices:
            d = v.co - plane
            depth = d.dot(n)
            lateral = (d - n * depth).length
            if depth <= 0:
                continue
            k = 1 - smoothstep(0.36, 0.5, lateral)
            if k > 0:
                v.co -= n * depth * k
    ao = bake_ao(ob, rays=12, dist=0.8, strength=0.7)

    def col(i, co, n):
        g = 0.85 + 0.25 * noise.noise(Vector((co.x * 2.5, co.y * 2.5, co.z * 0.5)))
        root = 1 - smoothstep(0.0, 0.8, co.z) * 0.2
        k = g * ao[i] * (0.8 + 0.2 * root)
        return (k * 1.03, k, k * 0.94, smoothstep(4.0, 6.0, co.z) * 0.4)
    set_point_colors(ob, col)
    ob.data.materials.append(pbr("bark", srgb('#6b4a31'), rough=0.9))
    return ob, y_door


WINDOWS = [(-0.62, 2.7), (0.55, 3.55)]


def build_door(y_door):
    wood = pbr("wood", srgb('#a0673c'), rough=0.8)
    iron = pbr("iron", srgb('#3b3531'), rough=0.6, metal=0.6)
    brass = pbr("brass", srgb('#d6a24a'), rough=0.35, metal=0.9)
    arch = pbr("bark_light", srgb('#8c6446'), rough=0.9)
    parts = []
    outline = door_outline(DOOR_W, DOOR_H)
    y = y_door - 0.04
    # Three planks with gaps, cut to the doorway's round top.
    for k in range(3):
        x0 = -DOOR_W / 2 + k * DOOR_W / 3 + 0.012
        x1 = x0 + DOOR_W / 3 - 0.024
        pl = [(max(x0, min(x1, px)), pz) for px, pz in outline]
        p = prism(f"plank{k}", pl, y - 0.09, y, wood)
        p.location.z = 0.12
        apply_transform(p)
        parts.append(p)
    for z in (0.5, 1.2):
        parts.append(box("strap", (DOOR_W * 0.92, 0.03, 0.08), (0, y - 0.1, 0.12 + z), iron, bevel=0.01))
    parts.append(uvsphere("knob", 0.06, (12, 8), (DOOR_W * 0.3, y - 0.14, 0.95), mat=brass))
    # A bent-log arch round the doorway.
    ring = door_outline(DOOR_W + 0.18, DOOR_H + 0.09)
    pts = [Vector((x, y - 0.12, z + 0.1)) for x, z in ring[2:]] + [Vector((-(DOOR_W + 0.18) / 2, y - 0.12, 0.1))]
    pts = [Vector(((DOOR_W + 0.18) / 2, y - 0.12, 0.1))] + pts
    a = tube("arch", pts, 0.085, res=6)
    a.data.materials.append(arch)
    parts.append(a)
    return join(parts, "door")


def build_windows(trunk):
    glass = pbr("window", srgb('#ffcf7a'), rough=0.3, emissive=(1.0, 0.72, 0.35))
    wood = pbr("wood", srgb('#a0673c'), rough=0.8)
    parts = []
    for ang, z in WINDOWS:
        loc, n = surface_at(trunk, ang, z)
        q = n.to_track_quat('Z', 'Y')
        # Sitting in the pressed-in recess (proud of it, not behind).
        base = loc + n * 0.02
        g = cyl("glass", 0.33, 0.02, (0, 0, 0), glass, seg=24)
        f = torus("frame", 0.35, 0.05, (0, 0, 0), wood)
        m1 = box("mull", (0.66, 0.035, 0.035), (0, 0, 0.02), wood)
        m2 = box("mull", (0.035, 0.66, 0.035), (0, 0, 0.02), wood)
        sill = box("sill", (0.5, 0.14, 0.05), (0, -0.36, 0.06), wood, bevel=0.01)
        for o in (g, f, m1, m2, sill):
            o.data.transform(Matrix.Translation(base) @ q.to_matrix().to_4x4())
            parts.append(o)
    return join(parts, "windows")


def build_chimney(trunk):
    stone = pbr("stone", srgb('#9b958b'), rough=0.9)
    parts = []
    loc, n = surface_at(trunk, 2.5, 3.4)
    base = loc + n * 0.1
    for k in range(9):
        z = 3.2 + k * 0.28
        s = 0.34 - k * 0.006
        st = box("st", (s * R.uniform(1.0, 1.15), s * R.uniform(0.95, 1.1), 0.25), (base.x + R.uniform(-0.02, 0.02), base.y + R.uniform(-0.02, 0.02), z), stone, bevel=0.05, rot=(0, 0, R.uniform(-0.2, 0.2)))
        parts.append(st)
    parts.append(box("cap", (0.5, 0.5, 0.07), (base.x, base.y, 3.2 + 9 * 0.28 + 0.02), stone, bevel=0.02))
    ob = join(parts, "chimney")
    for v in ob.data.vertices:
        v.co += Vector((noise.noise(v.co * 3), noise.noise(v.co * 3 + Vector((5, 1, 2))), 0)) * 0.03
    return ob, Vector((base.x, base.y, 3.2 + 9 * 0.28 + 0.1))


def build_porch(y_door):
    wood = pbr("wood", srgb('#a0673c'), rough=0.8)
    stone = pbr("stone", srgb('#9b958b'), rough=0.9)
    parts = []
    y0 = y_door - 0.1
    depth = 1.15
    for k in range(6):
        w = 2.1 + R.uniform(-0.06, 0.06)
        parts.append(box("board", (w, 0.17, 0.07), (R.uniform(-0.03, 0.03), y0 - 0.1 - k * 0.19, 0.16), wood, bevel=0.012, rot=(0, 0, R.uniform(-0.02, 0.02))))
    for x in (-0.85, 0.85):
        parts.append(box("beam", (0.12, depth, 0.1), (x, y0 - depth / 2, 0.07), wood, bevel=0.015))
    for k, (dy, z) in enumerate([(depth + 0.28, 0.1), (depth + 0.62, 0.04)]):
        parts.append(box("step", (1.0 - k * 0.1, 0.34, 0.12), (0, y0 - dy, z), stone, bevel=0.04))
    for x in (-1.0, 1.0):
        parts.append(cyl("post", 0.055, 1.05, (x, y0 - depth + 0.06, 0.62), wood, seg=8))
        parts.append(cyl("rail", 0.035, depth, (x, y0 - depth / 2, 1.05), wood, seg=6, rot=(math.pi / 2, 0, 0)))
    # A little lantern hanging off the left post.
    hook = tube("hook", [Vector((-1.0, y0 - depth + 0.06, 1.1)), Vector((-1.0, y0 - depth - 0.15, 1.18)), Vector((-1.0, y0 - depth - 0.28, 1.1))], 0.018, res=6)
    hook.data.materials.append(pbr("iron", srgb('#3b3531'), rough=0.6, metal=0.6))
    parts.append(hook)
    return join(parts, "porch"), Vector((-1.0, y0 - depth - 0.28, 0.92))


def build_bits(y_door):
    parts = []
    mat = pbr("mat", srgb('#c9614f'), rough=1.0)
    parts.append(box("mat", (0.75, 0.45, 0.025), (0, y_door - 0.45, 0.21), mat, bevel=0.02))
    pot = pbr("pot", srgb('#b8663f'), rough=0.8)
    parts.append(cyl("pot", 0.16, 0.26, (0.7, y_door - 0.55, 0.33), pot, seg=12, r2=0.2))
    petal = pbr("petals", srgb('#f4a3c0'), rough=0.7)
    leaf = pbr("potleaf", srgb('#4f8a36'), rough=0.8)
    parts.append(uvsphere("bush", 0.19, (10, 8), (0.7, y_door - 0.55, 0.53), mat=leaf))
    for k in range(6):
        a = TAU * k / 6
        parts.append(uvsphere("fl", 0.05, (8, 6), (0.7 + math.cos(a) * 0.13, y_door - 0.55 + math.sin(a) * 0.13, 0.62 + 0.03 * math.sin(a * 3)), mat=petal))
    wood = pbr("wood", srgb('#a0673c'), rough=0.8)
    parts.append(cyl("mpost", 0.04, 1.0, (1.75, y_door - 1.6, 0.5), wood, seg=8))
    parts.append(box("mbox", (0.3, 0.2, 0.2), (1.75, y_door - 1.6, 1.05), pbr("mailbox", srgb('#5f8fbf'), rough=0.6), bevel=0.04))
    return join(parts, "bits")


def canopy_blobs():
    c = CANOPY_C
    blobs = [(c, (2.7, 2.6, 1.6))]
    rr = random.Random(31)
    for i in range(40):
        u = rr.uniform(-0.5, 1.0)
        a = rr.uniform(0, TAU)
        d = Vector((math.sqrt(1 - u * u) * math.cos(a), math.sqrt(1 - u * u) * math.sin(a), u))
        p = c + Vector((d.x * 3.0, d.y * 2.9, d.z * 1.8))
        s = rr.uniform(0.7, 1.1)
        blobs.append((p, (s, s, s * 0.9)))
    for i in range(10):
        a = TAU * i / 10 + rr.uniform(-0.15, 0.15)
        r = rr.uniform(2.2, 2.6)
        blobs.append((c + Vector((math.cos(a) * r, math.sin(a) * r, rr.uniform(-0.6, 0.2))), (1.2, 1.15, 0.95)))
    return blobs


def build_canopy():
    parts = [uvsphere("blob", 1.0, (20, 14), tuple(p), r) for p, r in canopy_blobs()]
    ob = join(parts, "canopy")
    ob = soften(ob, voxel=0.08, smooth_iters=4, smooth_factor=0.5, target_faces=5200)
    ao = bake_ao(ob, rays=16, dist=1.6, strength=0.75)
    maxr = 4.2

    def col(i, co, n):
        d = co - CANOPY_C
        t = smoothstep(0.5, 1.0, d.length / maxr)
        up = 0.5 + 0.5 * n.z
        light = clamp(0.45 * t + 0.35 * up + 0.2 * ao[i]) * ao[i] ** 0.7
        hue = noise.noise(co * 0.6) * 0.08
        c = Vector((0.42, 0.55, 0.5)).lerp(Vector((1.18, 1.12, 0.78)), light)
        wind = clamp(0.35 + 0.65 * smoothstep(0.4, 1.0, d.length / maxr))
        return (c.x * (1 + hue), c.y, c.z * (1 - hue), wind)
    set_point_colors(ob, col)
    ob.data.materials.append(pbr("canopy", srgb('#4a8a2c'), rough=0.85))
    return ob


def build_lanterns(canopy):
    """Paper lanterns on strings under the crown; returns (lanterns, strings)."""
    paper = pbr("paper", srgb('#ffd08a'), rough=0.6, emissive=(1.0, 0.7, 0.35))
    string = pbr("string", srgb('#3b2d22'), rough=1.0)
    me = canopy.data
    rnd = random.Random(12)
    anchors = []
    for v in me.vertices:
        d = v.co - CANOPY_C
        r = math.hypot(d.x, d.y)
        if v.normal.z < -0.45 and 1.6 < r < 3.7:
            anchors.append(v.co.copy())
    rnd.shuffle(anchors)
    chosen = []
    for a in anchors:
        if all((a - b).length > 1.0 for b in chosen):
            chosen.append(a)
        if len(chosen) >= 18:
            break
    tints = [(1.0, 0.82, 0.55), (1.0, 0.7, 0.62), (1.0, 0.88, 0.7), (0.98, 0.76, 0.45)]
    lan, strs = [], []
    for k, a in enumerate(chosen):
        L = rnd.uniform(0.35, 1.1)
        top = a - Vector((0, 0, L))
        s = tube(f"str{k}", [a + Vector((0, 0, 0.1)), a.lerp(top, 0.5) + Vector((rnd.uniform(-0.03, 0.03), 0, 0)), top], 0.008, res=4)
        s.data.materials.append(string)
        strs.append(s)
        body = uvsphere(f"lan{k}", 1.0, (14, 10), (0, 0, 0), mat=paper)
        sc = rnd.uniform(0.85, 1.2)
        for v in body.data.vertices:
            th = math.atan2(v.co.y, v.co.x)
            rib = 1 - 0.07 * max(0.0, math.cos(th * 8)) ** 4
            v.co = Vector((v.co.x * 0.19 * rib, v.co.y * 0.19 * rib, v.co.z * 0.24)) * sc
        body.data.transform(Matrix.Translation(top - Vector((0, 0, 0.26 * sc))))
        c = tints[k % len(tints)]
        set_point_colors(body, lambda i, co, n, c=c: (c[0], c[1], c[2], 1.0))
        capt = cyl(f"cap{k}", 0.07 * sc, 0.05, top - Vector((0, 0, 0.02)), string, seg=8)
        capb = cyl(f"capb{k}", 0.06 * sc, 0.04, top - Vector((0, 0, 0.5 * sc)), string, seg=8)
        lan.append(join([body], f"lan{k}"))
        strs += [capt, capb]
    return join(lan, "lanterns"), join(strs, "strings")


# ---------------------------------------------------------------- main
def main():
    ensure_dirs()
    reset()
    trunk, y_door = build_trunk()
    door = build_door(y_door)
    windows = build_windows(trunk)
    chimney, smoke = build_chimney(trunk)
    porch, lamp = build_porch(y_door)
    bits = build_bits(y_door)
    canopy = build_canopy()
    img = T.make_leaf_texture(os.path.join(TEX, "leaf.png"))
    leaves = T.build_leaves(canopy, T.leaf_material(img))
    lanterns, strings = build_lanterns(canopy)
    # Markers the game reads: where lemmings go in, where smoke rises, the porch lantern.
    marks = []
    for name, p in (("hub", Vector((0, y_door - 0.2, 0.9))), ("smoke", smoke), ("porchLamp", lamp)):
        e = bpy.data.objects.new(name, None)
        e.location = p
        link(e)
        marks.append(e)
    objs = [trunk, door, windows, chimney, porch, bits, canopy, leaves, lanterns, strings]
    for o in objs:
        print("TRIS", o.name, tri_count([o]))
    export_glb(os.path.join(ASSETS, "home.glb"), objs + marks)
    if "--previews" in ARGS:
        mask_preview_materials(textured=("leaves",), skip=("wood", "iron", "brass", "bark_light", "stone", "window", "mat", "pot", "petals", "potleaf", "mailbox", "string"))
        preview_scene(scale=4.0, floor_color=(0.55, 0.62, 0.4))
        # Each part on its own first…
        preview_row([door, windows, chimney, porch, bits], os.path.join(PREVIEWS, "home_parts.png"), gap=0.6, direction=(0.6, -1.8, 0.7))
        preview_row([trunk, lanterns], os.path.join(PREVIEWS, "home_trunk_lanterns.png"), gap=1.0, direction=(0.6, -1.8, 0.4))
        # …then together.
        cam = frame_camera(objs, direction=(0.75, -1.8, 0.55), lens=42, margin=1.05)
        render_to(os.path.join(PREVIEWS, "home.png"), cam)
        cam2 = camera("c2", (1.6, -7.5, 1.6), (0, 0, 1.4), lens=35)
        render_to(os.path.join(PREVIEWS, "home_door.png"), cam2)


if __name__ == "__main__":
    main()
