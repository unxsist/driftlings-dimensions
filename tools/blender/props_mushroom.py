"""Mushroom Forest at Night kit -> assets/mushroom.glb  (docs/art/ref/world-mushroom-forest.png)

Parts (one object each, pivot at the base centre on the ground, fronts face -Y):
  giant_mushroom_a   ~6 tall: gnarled stem with roots, wide magenta cap with pale spots, glowing gills,
                     a tiny round door and a lit window in the stem, little mushrooms at its foot
  giant_mushroom_b   ~4.5 tall: a slender leaning teal bell with a frilled ring, and a smaller sibling
  mushroom_house     ~3.5 tall: cottage in a mushroom: round door, round lit windows, chimney, red cap
  shelf_fungi        ~1.2 tall: glowing bracket fungi on a mossy stump
  bounce_mushroom    ~1.2 tall: squat, springy, wide soft teal-glowing cap
  lantern_string     ~6 long along X: two posts (~2.2), a sagging rope, five paper lanterns
  glow_plants        ~0.8 tall: bioluminescent ferns, fiddleheads and bulb plants
  moss_rock          ~1 tall: a dark mossy rock with tiny glowing mushrooms
  spirit_post        ~1.6 tall: a carved stone post with a rune and a lantern on an iron hook (hangs to -Y)
  (Gate E, props_mushroom_e.py: mushroom_house_a/b/c + *_window, lantern_string_frame + lantern_string_bulbs,
   lantern_string_a_hub / lantern_string_b_hub, glow_fence)
Materials are plain glTF PBR; glowing things carry an emissive colour (the game adds bloom).
COLOR_0: rgb = baked ambient occlusion (the game multiplies base colour by it), a = 1.
Units: 1 = one lemming height.
Run: Blender -b --factory-startup -P tools/blender/props_mushroom.py -- [--previews] [--only=part,part]
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa
import props_tree as T
import props_home as H

ARGS = args()
TAU = 2 * math.pi
ONLY = next((a.split("=", 1)[1].split(",") for a in ARGS if a.startswith("--only=")), None)


def srgb(h):
    return T.srgb(h)


def scaled(c, k):
    return tuple(x * k for x in c)


# ---------------------------------------------------------------- materials
def make_materials():
    M = {}
    MAG, TEAL, AMBER, SILVER = srgb('#d44fc6'), srgb('#34e0cf'), srgb('#ffae42'), srgb('#dfe5f2')
    M["stem"] = pbr("stem", srgb('#efe3cf'), rough=0.85)
    M["cap_magenta"] = pbr("cap_magenta", srgb('#d44fc6'), rough=0.6, emissive=scaled(MAG, 0.28))
    M["cap_teal"] = pbr("cap_teal", srgb('#2fc7bb'), rough=0.6, emissive=scaled(TEAL, 0.3))
    M["cap_red"] = pbr("cap_red", srgb('#c8394f'), rough=0.65, emissive=(0.07, 0.01, 0.02))
    M["cap_spots"] = pbr("cap_spots", SILVER, rough=0.7, emissive=scaled(SILVER, 0.18))
    M["gills_glow"] = pbr("gills_glow", srgb('#ffb0c8'), rough=0.7, emissive=(1.0, 0.42, 0.62))
    M["gills_teal"] = pbr("gills_teal", srgb('#9ff5ea'), rough=0.7, emissive=(0.25, 0.95, 0.85))
    M["glow"] = pbr("glow", AMBER, rough=0.5, emissive=(1.0, 0.5, 0.12))
    M["glow_rose"] = pbr("glow_rose", srgb('#ff9a7a'), rough=0.5, emissive=(1.0, 0.36, 0.26))
    M["wood"] = pbr("wood", srgb('#8a5a3a'), rough=0.85)
    M["wood_dark"] = pbr("wood_dark", srgb('#5b3b28'), rough=0.9)
    M["bark"] = pbr("bark", srgb('#5e4636'), rough=0.9)
    M["iron"] = pbr("iron", srgb('#34333d'), rough=0.55, metal=0.6)
    M["moss"] = pbr("moss", srgb('#3f8a55'), rough=0.95)
    M["stone"] = pbr("stone", srgb('#8e93a8'), rough=0.9)
    M["rock_dark"] = pbr("rock_dark", srgb('#454a66'), rough=0.9)
    M["rope"] = pbr("rope", srgb('#b58c5c'), rough=0.95)
    M["leaf_dark"] = pbr("leaf_dark", srgb('#1f5a57'), rough=0.85)
    M["rune_glow"] = pbr("rune_glow", srgb('#9ff5ea'), rough=0.4, emissive=(0.3, 1.0, 0.9))
    M["tassel_red"] = pbr("tassel_red", srgb('#c23a3a'), rough=0.9)
    M["fern_glow"] = pbr("fern_glow", srgb('#2f9c86'), rough=0.8, emissive=(0.04, 0.32, 0.27))
    M["bulb_teal"] = pbr("bulb_teal", srgb('#a8fff2'), rough=0.4, emissive=(0.3, 1.0, 0.88))
    M["bulb_magenta"] = pbr("bulb_magenta", srgb('#ffa6f0'), rough=0.4, emissive=(1.0, 0.3, 0.85))
    return M


# ---------------------------------------------------------------- geometry helpers
def catmull(ctrl, n=8):
    """Resample control points into a smooth Catmull-Rom polyline."""
    c = [Vector(p) for p in ctrl]
    P = [c[0] * 2 - c[1]] + c + [c[-1] * 2 - c[-2]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(c[-1])
    return out


def sweep(name, pts, radius, mat=None, sides=8, strands=0, depth=0.22, pitch=None, caps=True, cap_round=0.7):
    """A tube along a polyline (parallel-transport frames). radius: float or fn(t 0..1).
    strands > 0 twists grooves along it (rope)."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    rf = radius if callable(radius) else (lambda t, r=radius: r)
    s = [0.0]
    for i in range(1, n):
        s.append(s[-1] + (pts[i] - pts[i - 1]).length)
    L = max(s[-1], 1e-6)
    tans = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
    ref = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
    nv = tans[0].cross(ref).normalized()
    bm = bmesh.new()
    rings = []
    for i in range(n):
        if i > 0:
            nv = tans[i - 1].rotation_difference(tans[i]) @ nv
            nv = (nv - tans[i] * nv.dot(tans[i])).normalized()
        bv = tans[i].cross(nv)
        r = rf(s[i] / L)
        ring = []
        for j in range(sides):
            th = TAU * j / sides
            rr = r
            if strands:
                ph = strands * th - TAU * s[i] / (pitch or r * 6)
                rr = r * (1 - depth * (0.5 - 0.5 * math.cos(ph)))
            ring.append(bm.verts.new(pts[i] + (nv * math.cos(th) + bv * math.sin(th)) * rr))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(sides):
            bm.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
    if caps:
        for ring, i, sg in ((rings[0], 0, -1), (rings[-1], n - 1, 1)):
            c = bm.verts.new(pts[i] + tans[i] * sg * rf(s[i] / L) * cap_round)
            for j in range(sides):
                f = (ring[j], ring[(j + 1) % sides], c)
                bm.faces.new(f if sg > 0 else f[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def lathe_m(name, profile, seg, mats, band=None, radial_fn=None):
    """Revolve [(r, z)...] around Z. band[i] = material index of the band between profile points i and i+1.
    radial_fn(i, r, z, phi) -> (r, z) shapes each vertex (i = profile index)."""
    bm = bmesh.new()
    rings = []
    for i, (r, z) in enumerate(profile):
        if r < 1e-6:
            zz = radial_fn(i, r, z, 0.0)[1] if radial_fn else z
            rings.append([bm.verts.new((0, 0, zz))])
            continue
        ring = []
        for j in range(seg):
            phi = TAU * j / seg
            rr, zz = radial_fn(i, r, z, phi) if radial_fn else (r, z)
            ring.append(bm.verts.new((rr * math.cos(phi), rr * math.sin(phi), zz)))
        rings.append(ring)
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        mi = band[i] if band and not callable(band) else 0
        fs = []
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for j in range(seg):
                fs.append(bm.faces.new((a[0], b[(j + 1) % seg], b[j])))
        elif len(b) == 1:
            for j in range(seg):
                fs.append(bm.faces.new((a[j], a[(j + 1) % seg], b[0])))
        else:
            for j in range(seg):
                fs.append(bm.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j])))
        for j, f in enumerate(fs):
            f.material_index = band(i, j) if callable(band) else mi
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def blob(name, loc, size, mat=None, seg=(10, 6), rot=None, lumpy=0.0, seed=0):
    """A soft ellipsoid; lumpy > 0 wobbles its surface a little."""
    ob = uvsphere(name, 1.0, seg, (0, 0, 0), size, mat=mat)
    if lumpy:
        off = Vector((seed * 3.1, seed * 1.7, seed * 2.3))
        for v in ob.data.vertices:
            v.co += v.co.normalized() * noise.noise(v.co * 2.2 + off) * lumpy * max(size)
    M = Matrix.Translation(Vector(loc))
    if rot is not None:
        M = M @ rot.to_4x4()
    ob.data.transform(M)
    return ob


def place(ob, M):
    ob.data.transform(M)
    return ob


def orient(n, up=Vector((0, 0, 1))):
    """Rotation matrix taking +Z to n."""
    return up.rotation_difference(Vector(n).normalized()).to_matrix().to_4x4()


def bvh_of(*obs):
    bm = bmesh.new()
    for ob in obs:
        me = ob.data.copy()
        me.transform(ob.matrix_world)
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def small_mushroom(name, h, cr, capm, gillm, stemm, lean=(0.0, 0.0), seg=10, spots=None, seed=0, spot_seg=(6, 3)):
    """A little toadstool, base at the origin. lean tilts it (radians about X, Y)."""
    rnd = random.Random(seed)
    sr = cr * 0.28
    stem = lathe_m(name + "_s", [(0, 0), (sr * 1.35, 0), (sr * 1.15, h * 0.12), (sr, h * 0.5), (sr * 0.88, h * 0.9), (0, h * 0.95)],
                   max(seg - 2, 6), [stemm])
    rim = h
    prof = [(0, rim + cr * 0.62), (cr * 0.45, rim + cr * 0.56), (cr * 0.8, rim + cr * 0.34), (cr, rim + cr * 0.06),
            (cr * 0.96, rim - cr * 0.06), (cr * 0.78, rim - cr * 0.02), (cr * 0.4, rim + cr * 0.02), (0, rim + cr * 0.04)]
    wob = rnd.uniform(0, TAU)

    def rf(i, r, z, phi):
        k = 1 + 0.05 * math.sin(3 * phi + wob) * (r / cr)
        g = 0.012 * cr * math.cos(phi * seg / 2) if i in (5, 6) else 0.0
        return r * k, z + g
    capo = lathe_m(name + "_c", prof, seg, [capm, gillm], band=[0, 0, 0, 0, 1, 1, 1], radial_fn=rf)
    parts = [stem, capo]
    if spots:
        for k in range(spots[0]):
            a = rnd.uniform(0, TAU)
            th = rnd.uniform(0.25, 0.9)
            p = Vector((math.cos(a) * math.sin(th) * cr * 0.92, math.sin(a) * math.sin(th) * cr * 0.92,
                        rim + cr * 0.06 + math.cos(th) * cr * 0.55))
            nn = Vector((p.x, p.y, (p.z - rim) * 1.6)).normalized()
            rr = cr * rnd.uniform(0.1, 0.16)
            parts.append(place(uvsphere(name + "_d", 1.0, spot_seg, (0, 0, 0), (rr, rr, rr * 0.35), mat=spots[1]),
                               Matrix.Translation(p) @ orient(nn)))
    # bend: shear the stem, move the cap along
    lx, ly = lean
    R = Matrix.Rotation(lx, 4, 'X') @ Matrix.Rotation(ly, 4, 'Y')
    for o in parts:
        for v in o.data.vertices:
            t = clamp(v.co.z / h) ** 1.5
            v.co = v.co.lerp(R @ v.co, t)
    return join(parts, name)


def blur_values(me, vals, iters=2):
    nb = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        nb[a].append(b)
        nb[b].append(a)
    for _ in range(iters):
        vals = [(vals[i] * 2 + sum(vals[j] for j in nb[i])) / (2 + len(nb[i])) for i in range(len(vals))]
    return vals


def finish(ob, dist=0.5, strength=0.6, rays=22, ground=True, lift=1.0):
    """Bake AO into COLOR_0 (rgb = AO, a = 1), softened over neighbours."""
    others = []
    if ground:
        g = mesh_object("_gp", bpy.data.meshes.new("_gp"))
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=2, y_segments=2, size=30)
        bm.to_mesh(g.data)
        bm.free()
        others = [g]
    ao = blur_values(ob.data, bake_ao(ob, rays=rays, dist=dist, strength=strength, others=others), 2)
    for o in others:
        bpy.data.objects.remove(o)
    set_point_colors(ob, lambda i, co, n: (min(1.0, ao[i] * lift),) * 3 + (1.0,))
    return ob


def press(ob, centre, normal, radius, depth=0.12, soft=0.14):
    """Push the surface flat into a round recess (a doorway/window seat) facing `normal`."""
    n = Vector(normal).normalized()
    plane = Vector(centre) - n * depth
    for v in ob.data.vertices:
        d = v.co - plane
        h = d.dot(n)
        if h <= 0:
            continue
        lat = (d - n * h).length
        k = 1 - smoothstep(radius, radius + soft, lat)
        if k > 0:
            v.co -= n * h * k
    ob.data.update()


def surface_hit(ob, origin, direction):
    bvh = bvh_of(ob)
    hit = bvh.ray_cast(Vector(origin), Vector(direction).normalized())
    return hit[0], hit[1]


def prism(name, outline, y0, y1, mat=None):
    ob = H.prism(name, outline, y0, y1, mat)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def dbg(parts):
    if "--debug" in ARGS:
        for o in parts:
            print("  part", o.name, tri_count([o]))


def round_door(name, r, M, woodm, darkm, ironm, planks=3):
    """A round plank door facing -Y, centre at the origin, then moved by M."""
    parts = []
    for k in range(planks):
        x0 = -r + 2 * r * k / planks + 0.012
        x1 = x0 + 2 * r / planks - 0.024
        ol = []
        steps = 4
        for i in range(steps + 1):  # top arc, right to left
            x = x1 + (x0 - x1) * i / steps
            ol.append((x, math.sqrt(max(r * r - x * x, 0.0004))))
        for i in range(steps + 1):  # bottom arc, left to right
            x = x0 + (x1 - x0) * i / steps
            ol.append((x, -math.sqrt(max(r * r - x * x, 0.0004))))
        p = prism(f"{name}_pl{k}", ol, -0.05 - 0.012 * (k % 2), 0.02, woodm)
        parts.append(p)
    fr = H.torus(name + "_frame", r + 0.02, r * 0.14, (0, 0, 0), darkm, rot=(math.pi / 2, 0, 0), seg=(24, 5))
    parts.append(fr)
    for z in (-r * 0.45, r * 0.45):
        w = 2 * math.sqrt(max(r * r - z * z, 0)) * 0.9
        parts.append(H.box(name + "_strap", (w, 0.025, r * 0.12), (0, -0.075, z), ironm))
    parts.append(uvsphere(name + "_knob", r * 0.09, (8, 5), (r * 0.55, -0.1, 0), mat=ironm))
    ob = join(parts, name)
    ob.data.transform(M)
    return ob


def round_window(name, r, M, glassm, woodm, sill=True):
    """A round lit window facing -Y, centre at the origin, then moved by M."""
    parts = [H.cyl(name + "_g", r, 0.03, (0, 0, 0), glassm, seg=18, rot=(math.pi / 2, 0, 0)),
             H.torus(name + "_f", r + 0.01, r * 0.2, (0, -0.02, 0), woodm, rot=(math.pi / 2, 0, 0), seg=(18, 5)),
             H.box(name + "_m1", (2 * r, 0.035, r * 0.12), (0, -0.03, 0), woodm),
             H.box(name + "_m2", (r * 0.12, 0.035, 2 * r), (0, -0.03, 0), woodm)]
    if sill:
        parts.append(H.box(name + "_s", (r * 1.5, r * 0.5, r * 0.18), (0, -r * 0.2, -r * 1.12), woodm, bevel=0.012))
    ob = join(parts, name)
    ob.data.transform(M)
    return ob


def scatter_spots(target, name, n, size, mat, seed, zmin, centre, avoid=None, flat=0.35, seg=(10, 3)):
    """Raised pale spots on a cap, found by ray casting down onto `target` around `centre`."""
    rnd = random.Random(seed)
    bvh = bvh_of(target)
    placed, out = [], []
    tries = 0
    c = Vector(centre)
    while len(out) < n and tries < 400:
        tries += 1
        th = math.radians(rnd.uniform(4, 78))
        a = rnd.uniform(0, TAU)
        d = Vector((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
        hit = bvh.ray_cast(c + d * 20, -d)
        if hit[0] is None or hit[0].z < zmin:
            continue
        p, nn = hit[0], hit[1]
        rr = rnd.uniform(*size)
        if any((p - q).length < (rr + r2) * 1.25 for q, r2 in placed):
            continue
        placed.append((p, rr))
        sp = uvsphere(f"{name}{len(out)}", 1.0, seg, (0, 0, 0), (rr, rr * rnd.uniform(0.8, 1.0), rr * flat), mat=mat)
        for v in sp.data.vertices:
            v.co.x += noise.noise(v.co * 3 + Vector((seed, len(out), 0))) * rr * 0.12
        out.append(place(sp, Matrix.Translation(p - nn * rr * flat * 0.3) @ orient(nn) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z')))
    return out


def cbvh_hit(target, origin, direction=(0, 0, 1)):
    hit = bvh_of(target).ray_cast(Vector(origin), Vector(direction))
    return hit[0]


def paper_lantern(name, top, drop, h, M, r=None, seg=7, tassel=True, cord=True, paper="glow"):
    """A round paper lantern hanging `drop` below `top` on a cord: dark caps, ribbed glowing paper, a red tassel."""
    top = Vector(top)
    r = r or h * 0.42
    c = top - Vector((0, 0, drop))  # the lantern's top cap
    parts = []
    if cord and drop > 0.02:
        parts.append(sweep(name + "_cord", [top, c + Vector((0, 0, 0.01))], 0.012, M["rope"], sides=4, caps=False))
    body_h = h * 0.8
    prof = [(0, 0), (r * 0.55, -body_h * 0.02), (r * 0.9, -body_h * 0.2), (r, -body_h * 0.5), (r * 0.9, -body_h * 0.8),
            (r * 0.55, -body_h * 0.98), (0, -body_h)]

    def rib(i, rr, z, phi):
        return rr * (1 - 0.06 * (0.5 + 0.5 * math.cos(phi * seg))), z
    body = lathe_m(name + "_b", prof, seg * 2, [M[paper]], radial_fn=rib)
    body.data.transform(Matrix.Translation(c - Vector((0, 0, h * 0.1))))
    parts.append(body)
    parts.append(H.cyl(name + "_ct", r * 0.5, h * 0.1, tuple(c - Vector((0, 0, h * 0.05))), M["wood_dark"], seg=seg))
    parts.append(H.cyl(name + "_cb", r * 0.45, h * 0.1, tuple(c - Vector((0, 0, h * 0.1 + body_h + h * 0.03))), M["wood_dark"], seg=seg))
    if tassel:
        b = c - Vector((0, 0, h * 0.1 + body_h + h * 0.08))
        parts.append(H.cyl(name + "_t", h * 0.05, h * 0.3, tuple(b - Vector((0, 0, h * 0.15))), M["tassel_red"], seg=5, r2=h * 0.02))
    return join(parts, name)


# ---------------------------------------------------------------- parts
def giant_mushroom_a(M):
    rnd = random.Random(21)
    # -- the stem: a gnarled, slightly twisting trunk flaring into roots
    spine = [(0, 0, -0.3), (0.12, 0.06, 1.1), (-0.06, 0.14, 2.2), (0.1, 0.04, 3.3), (0.3, -0.02, 4.3), (0.42, 0.0, 4.95)]
    els = T.chain(spine, [1.05, 0.74, 0.6, 0.56, 0.6, 0.72])
    els.append(T.ell((0, 0, 0.25), 1.2, 1.15, 0.6))
    for (x, y, z, s) in ((0.55, 0.25, 1.7, 0.3), (-0.45, 0.3, 2.9, 0.26), (0.2, -0.5, 3.6, 0.24)):
        els.append(T.ell((x, y, z), s, s, s * 1.5))
    for i in range(8):
        a = TAU * i / 8 + rnd.uniform(-0.2, 0.2)
        if abs(math.atan2(math.sin(a + math.pi / 2), math.cos(a + math.pi / 2))) < 0.5:
            a += 0.6  # keep the doorway clear
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0)) * rnd.uniform(-0.3, 0.3)
        L = rnd.uniform(1.7, 2.4)
        p0 = d * 0.5 + Vector((0, 0, 1.2))
        p1 = d * (L * 0.55) + side + Vector((0, 0, 0.3))
        p2 = d * L + side * 1.6 + Vector((0, 0, -0.06))
        els += T.chain([p0, p1, p2], [0.4, 0.26, 0.12])
    stem = mesh_object("ga_stem", metaball_mesh("ga_stem", els, resolution=0.06))
    stem = soften(stem, voxel=0.05, smooth_iters=4, target_faces=1780)
    for v in stem.data.vertices:
        c = v.co
        tw = math.atan2(c.y, c.x) * 9 + c.z * 1.2 + noise.noise(c * 0.9) * 2.5
        g = (0.5 + 0.5 * math.sin(tw)) ** 1.5
        v.co -= v.normal * 0.075 * g * smoothstep(0.15, 0.9, c.z) * (1 - smoothstep(4.3, 4.8, c.z))
        v.co += v.normal * noise.noise(c * 1.6) * 0.05
        if v.co.z < 0:
            v.co.z = 0.0
    stem.data.materials.append(M["stem"])
    # doorway and window seats pressed into the stem
    dc, dn = surface_hit(stem, (0, -6, 0.62), (0, 1, 0))
    door_r = 0.44
    press(stem, dc + Vector((0, 0.0, 0)), (0, -1, 0), door_r + 0.06, depth=0.1)
    wa = 0.55
    wdir = Vector((math.sin(wa), -math.cos(wa), 0))
    wc, wn = surface_hit(stem, Vector((0, 0, 2.55)) + wdir * 6, -wdir)
    press(stem, wc, wdir, 0.28, depth=0.08)
    door = round_door("ga_door", door_r, Matrix.Translation(Vector((0, dc.y + 0.08, 0.62))), M["wood"], M["wood_dark"], M["iron"])
    step = H.box("ga_step", (0.8, 0.36, 0.12), (0, dc.y - 0.2, 0.05), M["stone"], bevel=0.04)
    win = round_window("ga_win", 0.22, Matrix.Translation(wc - wdir * 0.06) @ orient(-wdir, Vector((0, 1, 0))), M["glow"], M["wood_dark"])
    # -- the cap: a wide, wobbly dome with a rolled lip and pleated glowing gills
    cx = Vector((0.42, 0.0, 0.0))
    prof = [(0, 6.2), (0.55, 6.16), (1.1, 6.02), (1.6, 5.8), (2.05, 5.48), (2.42, 5.1), (2.68, 4.74), (2.84, 4.46),
            (2.86, 4.3), (2.76, 4.2), (2.56, 4.2), (2.15, 4.3), (1.5, 4.48), (0.7, 4.64), (0, 4.7)]
    band = [0] * 7 + [1] * 7  # the rolled lip glows too, so the cap reads with a lit rim from above
    capR = 2.86

    def rf(i, r, z, phi):
        k = 1 + (0.045 * math.sin(3 * phi + 0.7) + 0.03 * math.sin(5 * phi + 2.1) + 0.015 * math.sin(9 * phi)) * (r / capR) ** 2
        zz = z + (r / capR) ** 2.5 * (0.2 * math.sin(2 * phi + 1.0) + 0.1 * math.sin(3 * phi + 0.3) + 0.05 * math.sin(7 * phi))
        zz += noise.noise(Vector((math.cos(phi) * r, math.sin(phi) * r, z)) * 0.8) * 0.06 * (r / capR)
        if 10 <= i <= 12:
            zz += 0.06 * math.cos(phi * 28)
        return r * k, zz
    capo = lathe_m("ga_cap", prof, 56, [M["cap_magenta"], M["gills_glow"]], band=band, radial_fn=rf)
    tilt = Matrix.Translation(cx + Vector((0, 0, 4.6))) @ Matrix.Rotation(math.radians(-4), 4, 'Y') @ Matrix.Rotation(math.radians(3), 4, 'X') @ Matrix.Translation(Vector((0, 0, -4.6)))
    capo.data.transform(tilt)
    spots = scatter_spots(capo, "ga_spot", 13, (0.12, 0.34), M["cap_spots"], 3, 4.9, cx + Vector((0, 0, 4.4)), seg=(12, 3))
    # a paper lantern hanging off the lip by the door
    lp = cbvh_hit(capo, cx + Vector((-1.9, -1.75, 3.0)))
    lan = paper_lantern("ga_lantern", lp, 0.55, 0.5, M) if lp else None
    # glowing drips hanging from the lip
    drips = []
    cbvh = bvh_of(capo)
    for k in range(6):
        a = TAU * k / 6 + rnd.uniform(-0.2, 0.2)
        d = Vector((math.cos(a), math.sin(a), 0))
        hit = cbvh.ray_cast(cx + d * 2.62 + Vector((0, 0, 3.0)), Vector((0, 0, 1)))
        if hit[0] is None:
            continue
        L = rnd.uniform(0.12, 0.3)
        p = hit[0] + Vector((0, 0, -L * 0.6))
        drips.append(blob("ga_drip", p, (0.055, 0.055, L * 0.7), M["gills_glow"], seg=(6, 4)))
    # -- little mushrooms at its foot
    kids = []
    for k, (x, y, h, cr, mat, lean) in enumerate([
            (-1.25, -0.85, 0.75, 0.3, "cap_teal", (0.1, -0.2)), (-1.55, -0.35, 0.45, 0.2, "cap_magenta", (-0.1, -0.35)),
            (1.35, -0.75, 0.6, 0.26, "cap_magenta", (0.15, 0.25)), (1.1, -1.15, 0.36, 0.16, "cap_teal", (0.2, 0.1))]):
        gm = M["gills_teal"] if mat == "cap_teal" else M["gills_glow"]
        o = small_mushroom(f"ga_kid{k}", h, cr, M[mat], gm, M["stem"], lean=lean, seg=9, seed=k,
                           spots=(2, M["cap_spots"]))
        o.data.transform(Matrix.Translation((x, y, -0.02)))
        kids.append(o)
    extra = [lan] if lan else []
    dbg([stem, door, step, win, capo] + spots[:1] + drips[:1] + kids + extra)
    ob = join([stem, door, step, win, capo] + spots + drips + kids + extra, "giant_mushroom_a")
    return finish(ob, dist=1.2, strength=0.7)


def cap_on(ob, base, axis):
    """Stand a cap modelled around +Z (rim near z=0) on `base`, its axis along `axis`."""
    ob.data.transform(Matrix.Translation(Vector(base)) @ orient(axis))
    return ob


def giant_mushroom_b(M):
    rnd = random.Random(33)
    main = [(0, 0, -0.25), (0.06, 0.0, 0.9), (-0.14, 0.06, 1.9), (-0.08, 0.02, 2.8), (0.08, 0.0, 3.45)]
    sib = [(0.3, 0.1, 0.1), (0.72, 0.06, 0.8), (1.02, 0.02, 1.6), (1.16, 0.0, 2.05)]
    tiny = [(-0.2, -0.3, 0.05), (-0.5, -0.62, 0.5), (-0.62, -0.74, 0.95)]
    els = T.chain(main, [0.6, 0.36, 0.3, 0.27, 0.3])
    els += T.chain(sib, [0.32, 0.22, 0.18, 0.19])
    els += T.chain(tiny, [0.18, 0.12, 0.11])
    els.append(T.ell((0.1, 0.0, 0.15), 0.8, 0.72, 0.4))
    for i in range(6):
        a = TAU * i / 6 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        L = rnd.uniform(0.9, 1.4)
        els += T.chain([d * 0.3 + Vector((0, 0, 0.6)), d * L * 0.6 + Vector((0, 0, 0.15)), d * L + Vector((0, 0, -0.05))], [0.24, 0.15, 0.08])
    stem = mesh_object("gb_stem", metaball_mesh("gb_stem", els, resolution=0.045))
    stem = soften(stem, voxel=0.04, smooth_iters=4, target_faces=1900)
    for v in stem.data.vertices:
        c = v.co
        tw = math.atan2(c.y - 0.0, c.x - 0.0) * 7 + c.z * 1.6 + noise.noise(c * 1.2) * 2
        v.co -= v.normal * 0.035 * (0.5 + 0.5 * math.sin(tw)) * smoothstep(0.2, 0.8, c.z)
        if v.co.z < 0:
            v.co.z = 0.0
    stem.data.materials.append(M["stem"])
    parts = [stem]
    # -- the tall bell cap, with glowing stripes running down it
    seg = 40
    prof = [(0, 1.3), (0.16, 1.27), (0.28, 1.18), (0.52, 1.05), (0.78, 0.82), (1.0, 0.5), (1.16, 0.2), (1.3, 0.0),
            (1.33, -0.08), (1.25, -0.12), (1.0, -0.05), (0.7, 0.05), (0.38, 0.12), (0, 0.15)]

    def stripes(i, j):
        return 1 if i >= 7 else 0  # a lit lip, then the glowing gills

    def rf(i, r, z, phi):
        k = 1 + 0.04 * math.sin(3 * phi + 0.4) * (r / 1.3) + 0.025 * math.sin(7 * phi)
        zz = z + 0.07 * math.sin(2 * phi + 0.5) * (r / 1.3) ** 2
        if 9 <= i <= 12:
            zz += 0.03 * math.cos(phi * seg / 2)
        return r * k, zz
    cap = lathe_m("gb_cap", prof, seg, [M["cap_teal"], M["gills_teal"]], band=stripes, radial_fn=rf)
    cap_on(cap, (0.08, 0.0, 3.3), (0.08, 0.0, 1))
    parts.append(cap)
    parts += scatter_spots(cap, "gb_spot", 14, (0.05, 0.13), M["cap_spots"], 5, 3.5, (0.08, 0, 3.3), seg=(10, 3))
    # -- the frilled ring round the stem
    ring_prof = [(0.26, 0.02), (0.44, -0.08), (0.6, -0.24), (0.62, -0.3), (0.56, -0.28), (0.4, -0.14), (0.25, -0.06)]

    def frill(i, r, z, phi):
        return r * (1 + 0.05 * math.sin(phi * 5)), z - 0.06 * (0.5 + 0.5 * math.sin(phi * 11)) * smoothstep(0.3, 0.6, r)
    ring = lathe_m("gb_ring", ring_prof, 32, [M["stem"]], radial_fn=frill)
    ring.data.transform(Matrix.Translation((-0.1, 0.04, 2.55)))
    parts.append(ring)
    # -- the sibling: a flatter parasol leaning out
    sprof = [(0, 0.42), (0.3, 0.38), (0.6, 0.25), (0.8, 0.06), (0.84, -0.02), (0.76, -0.06), (0.5, -0.01), (0.2, 0.03), (0, 0.04)]

    def srf(i, r, z, phi):
        return r * (1 + 0.05 * math.sin(3 * phi + 2)), z + (0.02 * math.cos(phi * 14) if 5 <= i <= 6 else 0)
    sc = lathe_m("gb_sib", sprof, 28, [M["cap_teal"], M["gills_teal"]], band=[0, 0, 0, 0, 1, 1, 1, 1], radial_fn=srf)
    cap_on(sc, (1.16, 0.0, 2.05), (0.35, 0.0, 1))
    parts.append(sc)
    parts += scatter_spots(sc, "gb_sspot", 5, (0.05, 0.09), M["cap_spots"], 7, 2.0, (1.16, 0, 2.0), seg=(8, 3))
    tprof = [(0, 0.3), (0.2, 0.26), (0.34, 0.12), (0.38, 0.0), (0.33, -0.03), (0.15, 0.0), (0, 0.02)]
    tc = lathe_m("gb_tiny", tprof, 16, [M["cap_magenta"], M["gills_glow"]], band=[0, 0, 0, 1, 1, 1])
    cap_on(tc, (-0.62, -0.74, 0.95), (-0.3, -0.35, 1))
    parts.append(tc)
    # glowing droplets under the bell's lip
    cb = bvh_of(cap)
    for k in range(7):
        a = TAU * k / 7 + rnd.uniform(-0.25, 0.25)
        d = Vector((math.cos(a), math.sin(a), 0))
        hit = cb.ray_cast(Vector((0.08, 0, 2.0)) + d * 1.2, Vector((0, 0, 1)))
        if hit[0] is not None:
            L = rnd.uniform(0.1, 0.22)
            parts.append(blob("gb_drip", hit[0] - Vector((0, 0, L * 0.55)), (0.045, 0.045, L * 0.6), M["gills_teal"], seg=(6, 4)))
    dbg(parts)
    ob = join(parts, "giant_mushroom_b")
    return finish(ob, dist=0.9, strength=0.7)


def wall_dir(angle):
    """Outward horizontal direction at a compass angle (0 = front, -Y; positive = towards +X)."""
    return Vector((math.sin(angle), -math.cos(angle), 0))


def mushroom_house(M):
    rnd = random.Random(44)
    # -- walls: a fat, bulging mushroom stem, remeshed so openings can be pressed in cleanly
    wprof = [(0, 0), (1.1, 0), (1.14, 0.1), (1.12, 0.5), (1.08, 1.0), (1.03, 1.5), (0.97, 1.95), (0.92, 2.45), (0, 2.45)]

    def wob(i, r, z, phi):
        return r * (1 + 0.03 * math.sin(3 * phi + 0.5) + 0.02 * math.sin(5 * phi + z * 2)), z
    walls = lathe_m("mh_walls", wprof, 48, [M["stem"]], radial_fn=wob)
    walls = soften(walls, voxel=0.045, smooth_iters=3, target_faces=1300)
    for v in walls.data.vertices:
        c = v.co
        if 0.05 < c.z < 2.1:
            v.co += v.normal * (0.012 * math.cos(math.atan2(c.y, c.x) * 26 + noise.noise(c * 2) * 1.5) + noise.noise(c * 1.5) * 0.025)
        if v.co.z < 0:
            v.co.z = 0.0
    walls.data.materials.append(M["stem"])
    door_r, door_z = 0.52, 0.8
    dc, _ = surface_hit(walls, (0, -6, door_z), (0, 1, 0))
    press(walls, dc, (0, -1, 0), door_r + 0.05, depth=0.09, soft=0.1)
    parts = [walls]
    parts.append(round_door("mh_door", door_r, Matrix.Translation((0, dc.y + 0.07, door_z)), M["wood"], M["wood_dark"], M["iron"], planks=4))
    # a cobbled plinth round the foot of the walls (a gap under the door)
    nb = 13
    jit = [random.Random(k * 7 + 1).uniform(-0.035, 0.035) for k in range(nb)]

    def cob(i, r, z, phi):
        u = (phi / TAU * nb) % nb
        k = int(u)
        f = u - k
        groove = 1 - 0.08 * (1 - smoothstep(0.0, 0.3, min(f, 1 - f)))
        return r * groove + jit[k] * (1 if i in (1, 2, 3) else 0.3), z + (jit[k] * 0.6 if i == 3 else 0)
    plinth = lathe_m("mh_plinth", [(1.08, 0.0), (1.22, 0.0), (1.27, 0.12), (1.23, 0.24), (1.1, 0.3)], 39, [M["stone"]], radial_fn=cob)
    parts.append(plinth)
    for k, (x, y, sx, sy, sz, rz) in enumerate([(0.0, dc.y - 0.3, 0.95, 0.45, 0.14, 0.05), (0.12, dc.y - 0.74, 0.66, 0.38, 0.08, -0.2)]):
        parts.append(blob(f"mh_step{k}", (x, y, sz * 0.4), (sx / 2, sy / 2, sz), M["stone"], seg=(12, 5), lumpy=0.12, seed=k,
                          rot=Matrix.Rotation(rz, 3, 'Z')))
    for k, (ang, z, r) in enumerate([(-1.0, 1.2, 0.29), (1.3, 1.3, 0.26), (2.7, 1.2, 0.24)]):
        d = wall_dir(ang)
        wc, _ = surface_hit(walls, Vector((0, 0, z)) + d * 6, -d)
        press(walls, wc, d, r + 0.04, depth=0.07, soft=0.08)
        parts.append(round_window(f"mh_win{k}", r, Matrix.Translation(wc - d * 0.05) @ orient(-d, Vector((0, 1, 0))), M["glow"], M["wood"]))
    # -- the roof: a big red cap with pale spots, drooping a little to one side
    cprof = [(0, 3.56), (0.5, 3.52), (0.95, 3.39), (1.32, 3.15), (1.58, 2.86), (1.75, 2.54), (1.81, 2.33), (1.77, 2.2),
             (1.58, 2.17), (1.2, 2.26), (0.85, 2.36), (0, 2.42)]

    def crf(i, r, z, phi):
        k = 1 + (0.04 * math.sin(3 * phi + 1.2) + 0.025 * math.sin(5 * phi + 0.2)) * (r / 1.81)
        zz = z + (r / 1.81) ** 2 * (0.1 * math.sin(phi + 0.6) + 0.06 * math.sin(4 * phi))
        if 8 <= i <= 9:
            zz += 0.025 * math.cos(phi * 24)
        return r * k, zz
    cap = lathe_m("mh_cap", cprof, 48, [M["cap_red"], M["stem"]], band=[0] * 7 + [1] * 4, radial_fn=crf)
    cap.data.transform(Matrix.Translation((0, 0, 2.4)) @ Matrix.Rotation(math.radians(-3), 4, 'X') @ Matrix.Rotation(math.radians(-4), 4, 'Y') @ Matrix.Translation((0, 0, -2.4)))
    parts.append(cap)
    parts += scatter_spots(cap, "mh_spot", 11, (0.12, 0.25), M["cap_spots"], 9, 2.7, (0, 0, 2.4), seg=(12, 3))
    # -- a crooked little stone chimney poking through the cap at the back
    cb = bvh_of(cap)
    base = cb.ray_cast(Vector((0.75, 0.7, 6)), Vector((0, 0, -1)))[0]
    stones = []
    z = base.z - 0.2
    for k in range(4):
        s_ = 0.3 - k * 0.012
        stones.append(blob(f"mh_ch{k}", (base.x + 0.03 * math.sin(k * 1.7) + k * 0.015, base.y + 0.02 * math.cos(k * 2.1), z),
                           (s_ * rnd.uniform(0.95, 1.1) / 2 * 1.15, s_ / 2 * 1.1, 0.12), M["stone"], seg=(10, 5), lumpy=0.12, seed=k + 3,
                           rot=Matrix.Rotation(rnd.uniform(-0.3, 0.3), 3, 'Z')))
        z += 0.2
    top = Vector((base.x + 0.08, base.y, z - 0.02))
    stones.append(H.cyl("mh_pot", 0.12, 0.2, tuple(top), M["wood_dark"], seg=10, r2=0.1))
    stones.append(H.torus("mh_potrim", 0.12, 0.03, tuple(top + Vector((0, 0, 0.1))), M["wood_dark"], seg=(12, 4)))
    parts += stones
    # -- a lantern hanging from the eave by the door, two glowing mushrooms at the wall's foot
    lp = cb.ray_cast(Vector((0.78, -1.45, 1.0)), Vector((0, 0, 1)))[0]
    if lp:
        parts.append(paper_lantern("mh_lantern", lp, 0.45, 0.44, M))
    for k, (ang, h, cr, mat) in enumerate([(-0.62, 0.5, 0.2, "cap_teal"), (0.95, 0.32, 0.14, "cap_magenta")]):
        d = wall_dir(ang)
        gm = M["gills_teal"] if mat == "cap_teal" else M["gills_glow"]
        o = small_mushroom(f"mh_kid{k}", h, cr, M[mat], gm, M["stem"], lean=(-d.y * 0.25, d.x * 0.25), seg=9, seed=k + 5,
                           spots=(2, M["cap_spots"]))
        o.data.transform(Matrix.Translation(d * 1.36))
        parts.append(o)
    dbg(parts)
    ob = join(parts, "mushroom_house")
    return finish(ob, dist=0.7, strength=0.7)


def bracket(name, R, M, teal=True, seg=16, seed=0):
    """A shelf (bracket) fungus: a flat lobed disc with growth ridges, a bright rim and a glowing underside.
    Axis +Z, centre at the origin (the back half hides inside whatever it grows on)."""
    rnd = random.Random(seed)
    top, lit = (M["cap_teal"], M["gills_teal"]) if teal else (M["cap_magenta"], M["gills_glow"])
    prof = [(0, 0.36), (0.36, 0.33), (0.66, 0.24), (0.87, 0.13), (1.0, 0.02), (0.95, -0.08), (0, -0.06)]
    ph = rnd.uniform(0, TAU)

    def rf(i, r, z, phi):
        lobe = 1 + 0.08 * math.sin(3 * phi + ph) + 0.04 * math.sin(7 * phi + ph * 2)
        ridge = 0.03 * math.sin(r * 14 + ph) if 1 <= i <= 3 else 0.0
        return r * R * lobe, (z + ridge) * R
    return lathe_m(name, prof, seg, [top, lit], band=[0, 0, 0, 1, 1, 1], radial_fn=rf)


def shelf_fungi(M):
    rnd = random.Random(55)
    els = T.chain([(0, 0, -0.2), (0.03, 0.01, 0.5), (-0.02, 0.0, 1.02)], [0.4, 0.34, 0.32])
    for i in range(6):
        a = TAU * i / 6 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        L = rnd.uniform(0.55, 0.75)
        els += T.chain([d * 0.2 + Vector((0, 0, 0.4)), d * L * 0.6 + Vector((0, 0, 0.08)), d * L + Vector((0, 0, -0.04))], [0.15, 0.1, 0.055])
    stump = mesh_object("sf_stump", metaball_mesh("sf_stump", els, resolution=0.025))
    stump = soften(stump, voxel=0.022, smooth_iters=3, target_faces=950)
    for v in stump.data.vertices:
        c = v.co
        g = 0.5 + 0.5 * math.sin(math.atan2(c.y, c.x) * 13 + c.z * 2 + noise.noise(c * 3) * 2.5)
        v.co -= v.normal * 0.04 * g * smoothstep(0.1, 0.4, c.z) * (1 - smoothstep(1.0, 1.12, c.z))
        # a broken, jagged top
        if c.z > 1.0:
            a = math.atan2(c.y, c.x)
            c.z = min(c.z, 1.06 + 0.14 * max(0.0, math.sin(a * 3 + 0.5)) ** 2 + 0.04 * noise.noise(c * 6))
        if c.z < 0:
            c.z = 0.0
    stump.data.materials.append(M["bark"])
    parts = [stump]
    # moss cushions: on the top, spilling over one side, and round the foot
    parts.append(blob("sf_moss0", (-0.04, 0.02, 1.07), (0.3, 0.3, 0.09), M["moss"], seg=(14, 7), lumpy=0.3, seed=1))
    parts.append(blob("sf_moss1", (-0.27, 0.08, 0.92), (0.1, 0.18, 0.2), M["moss"], seg=(10, 6), lumpy=0.25, seed=2))
    parts.append(blob("sf_moss2", (0.25, 0.32, 0.05), (0.3, 0.22, 0.1), M["moss"], seg=(10, 5), lumpy=0.2, seed=3))
    parts.append(blob("sf_moss3", (-0.35, -0.3, 0.04), (0.25, 0.2, 0.08), M["moss"], seg=(10, 5), lumpy=0.2, seed=4))
    # the shelves, in little stacks round the stump
    for k, (ang, z, R, teal) in enumerate([(-0.5, 0.3, 0.3, True), (-0.3, 0.55, 0.24, True), (-0.55, 0.78, 0.17, True),
                                           (0.95, 0.24, 0.26, False), (1.15, 0.5, 0.2, False), (0.45, 0.92, 0.14, False),
                                           (2.5, 0.4, 0.28, True), (2.25, 0.7, 0.2, False), (-2.2, 0.58, 0.24, True)]):
        d = wall_dir(ang)
        hit, n = surface_hit(stump, Vector((0, 0, z)) + d * 3, -d)
        if hit is None:
            continue
        b = bracket(f"sf_b{k}", R, M, teal=teal, seg=18, seed=k)
        side = Vector((0, 0, 1)).cross(d).normalized()
        # squash along the outward direction so it reads as a half-disc bracket, tilt its lip up a touch
        S = Matrix.Identity(4)
        Mx = Matrix(((d.x, side.x, 0, 0), (d.y, side.y, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
        S = Mx @ Matrix.Diagonal((0.85, 1.0, 1.0, 1.0)) @ Mx.inverted()
        tilt = Matrix.Rotation(-0.12, 4, side)
        b.data.transform(Matrix.Translation(hit - d * R * 0.2) @ tilt @ S)
        parts.append(b)
    dbg(parts)
    ob = join(parts, "shelf_fungi")
    return finish(ob, dist=0.25, strength=0.7)


def bounce_mushroom(M):
    # -- a squat, bulging stem
    sprof = [(0, 0), (0.42, 0), (0.45, 0.06), (0.38, 0.18), (0.31, 0.38), (0.3, 0.56), (0.34, 0.7), (0, 0.74)]

    def swob(i, r, z, phi):
        return r * (1 + 0.04 * math.sin(3 * phi + z * 4) + 0.02 * math.cos(phi * 11)), z
    stem = lathe_m("bm_stem", sprof, 24, [M["stem"]], radial_fn=swob)
    # -- the cap: a plump cushion in six soft puffs, a dimple in the middle, a glowing piped rim
    cprof = [(0, 1.17), (0.12, 1.2), (0.3, 1.215), (0.5, 1.18), (0.66, 1.1), (0.78, 0.98), (0.84, 0.86), (0.84, 0.77),
             (0.78, 0.69), (0.6, 0.66), (0.36, 0.69), (0, 0.72)]
    band = [0] * 7 + [1] * 4

    def puff(i, r, z, phi):
        lobe = 0.5 + 0.5 * math.cos(6 * phi)
        rr = r * (1 + 0.07 * lobe * smoothstep(0.3, 0.8, r))
        zz = z + 0.05 * lobe * smoothstep(0.2, 0.7, r) * (1 if i < 7 else -0.4)
        if 8 <= i <= 10:
            zz += 0.012 * math.cos(phi * 24)
        return rr, zz
    cap = lathe_m("bm_cap", cprof, 60, [M["cap_teal"], M["gills_teal"]], band=band, radial_fn=puff)
    parts = [stem, cap]
    parts += scatter_spots(cap, "bm_spot", 9, (0.07, 0.13), M["cap_spots"], 12, 0.98, (0, 0, 0.75), seg=(12, 3))
    for k, (ang, h, cr, mat) in enumerate([(-0.9, 0.32, 0.13, "cap_teal"), (-0.55, 0.2, 0.09, "cap_magenta"), (2.4, 0.26, 0.11, "cap_magenta")]):
        d = wall_dir(ang)
        gm = M["gills_teal"] if mat == "cap_teal" else M["gills_glow"]
        o = small_mushroom(f"bm_kid{k}", h, cr, M[mat], gm, M["stem"], lean=(-d.y * 0.3, d.x * 0.3), seg=9, seed=k + 9,
                           spots=(2, M["cap_spots"]))
        o.data.transform(Matrix.Translation(d * 0.5))
        parts.append(o)
    parts.append(blob("bm_moss0", (0.3, 0.3, 0.03), (0.26, 0.2, 0.07), M["moss"], seg=(10, 5), lumpy=0.25, seed=5))
    parts.append(blob("bm_moss1", (-0.36, 0.1, 0.03), (0.2, 0.24, 0.06), M["moss"], seg=(10, 5), lumpy=0.25, seed=6))
    dbg(parts)
    ob = join(parts, "bounce_mushroom")
    return finish(ob, dist=0.3, strength=0.7)


def post(name, x, h, M, seed):
    """A slightly crooked wooden post with a rounded top, rope lashing, stones and moss at its foot."""
    rnd = random.Random(seed)
    pts = [Vector((x + rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), h * t)) + Vector((0.04 * math.sin(t * 3 + seed), 0.03 * math.cos(t * 2.5 + seed), 0))
           for t in (0.0, 0.3, 0.6, 0.85, 1.0)]
    parts = [sweep(name + "_p", catmull(pts, 3), lambda t: 0.1 * (1.12 - 0.2 * t), M["wood"], sides=8, cap_round=0.6)]
    top = pts[-1]
    parts.append(uvsphere(name + "_knob", 0.1, (8, 5), tuple(top + Vector((0, 0, 0.02))), (1, 1, 0.7), mat=M["wood_dark"]))
    for k, z in enumerate((h - 0.3, h - 0.22)):
        parts.append(H.torus(name + f"_lash{k}", 0.105, 0.022, (top.x, top.y, z), M["rope"], rot=(0.08 * (k - 0.5), 0.1, 0), seg=(10, 4)))
    for k in range(2):
        a = TAU * k / 2 + rnd.uniform(-0.4, 0.4) + 0.8
        parts.append(blob(name + f"_st{k}", (x + math.cos(a) * 0.17, math.sin(a) * 0.17, 0.03), (0.1, 0.08, 0.07), M["stone"],
                          seg=(8, 5), lumpy=0.25, seed=seed + k))
    parts.append(blob(name + "_moss", (x + 0.05, -0.08, 0.03), (0.17, 0.14, 0.06), M["moss"], seg=(9, 5), lumpy=0.3, seed=seed + 5))
    return parts, top


LS_ENDS = {}      # where the rope meets the posts (Blender space), for the Gate E hubs


def lantern_string(M):
    parts = []
    p0, t0 = post("ls_l", -3.0, 2.2, M, 1)
    p1, t1 = post("ls_r", 3.0, 2.15, M, 2)
    parts += p0 + p1
    a = Vector((t0.x + 0.06, t0.y, 2.2 - 0.26))
    b = Vector((t1.x - 0.06, t1.y, 2.15 - 0.26))
    LS_ENDS["a"], LS_ENDS["b"] = a.copy(), b.copy()
    sag = 0.62

    def rope_at(t):
        return a.lerp(b, t) + Vector((0, 0.03 * math.sin(t * math.pi), -sag * 4 * t * (1 - t)))
    pts = [rope_at(i / 30) for i in range(31)]
    parts.append(sweep("ls_rope", pts, 0.024, M["rope"], sides=6, caps=True))
    rnd = random.Random(8)
    for k in range(5):
        t = (k + 1) / 6
        p = rope_at(t)
        h = 0.42 if k % 2 == 0 else 0.34
        drop = 0.12 + 0.08 * ((k * 7) % 3) / 2
        # a little knot where each lantern hangs
        parts.append(uvsphere(f"ls_knot{k}", 0.035, (5, 3), tuple(p), mat=M["rope"]))
        parts.append(paper_lantern(f"ls_lan{k}", p, drop, h, M, paper="glow_rose" if k in (1, 3) else "glow"))
    dbg(parts)
    ob = join(parts, "lantern_string")
    return finish(ob, dist=0.3, strength=0.6)


def frond(name, base, ang, length, mat, seed, lobes=8, width=0.09, rise=0.6, samples=8):
    """A fern frond: a V-folded blade with scalloped leaflets along an arching spine (closed, two-sided)."""
    rnd = random.Random(seed)
    d = Vector((math.cos(ang), math.sin(ang), 0))
    b = Vector(base)
    L = length
    ctrl = [b, b + d * 0.08 * L + Vector((0, 0, 0.35 * L * rise / 0.6)), b + d * 0.42 * L + Vector((0, 0, 0.62 * L * rise / 0.6)),
            b + d * 0.78 * L + Vector((0, 0, 0.52 * L * rise / 0.6)), b + d * 1.0 * L + Vector((0, 0, 0.3 * L * rise / 0.6))]
    sp = catmull(ctrl, samples)
    n = len(sp)
    bm = bmesh.new()
    rows = []
    for i, p in enumerate(sp):
        t = i / (n - 1)
        tan = (sp[min(i + 1, n - 1)] - sp[max(i - 1, 0)]).normalized()
        side = tan.cross(Vector((0, 0, 1))).normalized()
        nor = side.cross(tan).normalized()
        if nor.z < 0:
            nor = -nor
        W = width * math.sin(math.pi * min(t * 1.25 + 0.04, 1.0)) ** 0.6 * (1 - 0.25 * t)
        if t < 0.12:
            W *= t / 0.12
        w = W * (0.22 + 0.78 * abs(math.sin(t * math.pi * lobes)) ** 0.7)
        th = 0.008 + 0.01 * (1 - t)
        l = bm.verts.new(p + side * w - nor * w * 0.25)
        r = bm.verts.new(p - side * w - nor * w * 0.25)
        c = bm.verts.new(p + nor * th)
        c2 = bm.verts.new(p - nor * th)
        rows.append((l, c, r, c2))
    for (l0, c0, r0, d0), (l1, c1, r1, d1) in zip(rows, rows[1:]):
        bm.faces.new((l0, l1, c1, c0))
        bm.faces.new((c0, c1, r1, r0))
        bm.faces.new((r0, r1, d1, d0))
        bm.faces.new((d0, d1, l1, l0))
    for row, flip in ((rows[0], False), (rows[-1], True)):
        f = list(row)
        bm.faces.new(f[::-1] if flip else f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def fiddlehead(name, base, ang, h, mat, turns=1.6):
    """A young fern tip: a stalk that curls over into a tight spiral."""
    d = Vector((math.cos(ang), math.sin(ang), 0))
    b = Vector(base)
    pts = [b, b + Vector((0, 0, h * 0.4)) + d * 0.02, b + Vector((0, 0, h * 0.75)) + d * 0.05]
    top = b + Vector((0, 0, h)) + d * 0.1
    r0 = h * 0.2
    c = top + d * r0 - Vector((0, 0, r0 * 0.1))
    for k in range(1, 22):
        th = k / 21 * turns * TAU
        rr = r0 * math.exp(-0.28 * th)
        # curl towards d and down: angle measured from 'up' round the axis perpendicular to d
        pts.append(c + (-d * math.cos(th) + Vector((0, 0, 1)) * math.sin(th)) * rr * 1.0 + Vector((0, 0, r0 * 0.1)))
    pts = pts[:3] + catmull(pts[2:], 1)[1:]
    return sweep(name, pts, lambda t: 0.02 * (1 - 0.6 * t), mat, sides=5, cap_round=0.8)


def glow_plants(M):
    rnd = random.Random(66)
    parts = [blob("gp_mound", (0, 0, 0.0), (0.26, 0.24, 0.1), M["moss"], seg=(12, 6), lumpy=0.3, seed=1)]
    for k in range(5):
        ang = TAU * k / 5 + rnd.uniform(-0.3, 0.3)
        parts.append(frond(f"gp_frond{k}", (math.cos(ang) * 0.04, math.sin(ang) * 0.04, 0.04), ang, rnd.uniform(0.55, 0.7),
                           M["fern_glow"], k, lobes=rnd.choice((8, 9, 10)), width=0.12, rise=rnd.uniform(0.5, 0.75)))
    for k, ang in enumerate((0.9, 3.6)):
        parts.append(fiddlehead(f"gp_fid{k}", (math.cos(ang) * 0.06, math.sin(ang) * 0.06, 0.04), ang + 0.5, 0.42 + 0.1 * k, M["fern_glow"]))
    # bulb plants: thin stalks with glowing bulbs, some nodding
    for k, (ang, dist, h, mat, nod) in enumerate([(-1.3, 0.16, 0.56, "bulb_teal", 0.12), (-0.8, 0.22, 0.4, "bulb_magenta", 0.3),
                                                    (-2.0, 0.14, 0.68, "bulb_magenta", 0.14), (2.3, 0.18, 0.5, "bulb_teal", 0.32),
                                                    (1.5, 0.16, 0.62, "glow", 0.22)]):
        d = Vector((math.cos(ang), math.sin(ang), 0))
        b = d * dist
        top = b + d * nod * h + Vector((0, 0, h))
        mid = b + d * nod * h * 0.2 + Vector((0, 0, h * 0.6))
        pts = catmull([b, mid, top + d * 0.02 - Vector((0, 0, nod * 0.1))], 4)
        parts.append(sweep(f"gp_stalk{k}", pts, lambda t: 0.011 * (1 - 0.4 * t), M["fern_glow"], sides=5))
        br = 0.038 + 0.016 * (k % 3) / 2
        parts.append(uvsphere(f"gp_bulb{k}", br, (8, 6), tuple(pts[-1] + Vector((0, 0, br * 0.5))), (1, 1, 1.25), mat=M[mat]))
        if k % 2 == 0:  # a second, smaller bud on a side sprig
            q = pts[len(pts) // 2]
            e = q + Vector((-d.y, d.x, 0)) * 0.08 + Vector((0, 0, 0.08))
            parts.append(sweep(f"gp_sprig{k}", [q, (q + e) / 2 + Vector((0, 0, 0.03)), e], 0.008, M["fern_glow"], sides=4))
            parts.append(uvsphere(f"gp_bud{k}", br * 0.55, (7, 5), tuple(e + Vector((0, 0, br * 0.3))), mat=M[mat]))
    dbg(parts)
    ob = join(parts, "glow_plants")
    return finish(ob, dist=0.15, strength=0.6)


def relax(ob, iters=1, factor=0.5):
    me = ob.data
    nb = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        nb[a].append(b)
        nb[b].append(a)
    for _ in range(iters):
        co = [v.co.copy() for v in me.vertices]
        for i, v in enumerate(me.vertices):
            if nb[i]:
                avg = sum((co[j] for j in nb[i]), Vector()) / len(nb[i])
                v.co = co[i].lerp(avg, factor)
    me.update()


def facet(ob, planes, seed, keep=0.86, zmin=0.08, el_range=(-0.2, 1.1)):
    """Chunky stone: shave the shape with a few planes (flattening what sticks out past them)."""
    rnd = random.Random(seed)
    me = ob.data
    for _ in range(planes):
        a = rnd.uniform(0, TAU)
        el = rnd.uniform(*el_range)
        n = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))).normalized()
        c = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
        dmax = max((v.co - c).dot(n) for v in me.vertices)
        off = dmax * rnd.uniform(keep, keep + 0.08)
        for v in me.vertices:
            d = (v.co - c).dot(n)
            if d > off and v.co.z > zmin:
                v.co -= n * (d - off)
    me.update()


def moss_blanket(name, rock, M, up=0.4, zmin=0.2, r=(0.09, 0.15), spacing=0.1, seed=0, target=700):
    """A lumpy moss cushion draped over the up-facing parts of `rock` (metaballs sunk into its surface)."""
    rnd = random.Random(seed)
    off = Vector((seed * 1.3, seed * 0.7, 0))
    pts = []
    vs = list(rock.data.vertices)
    rnd.shuffle(vs)
    for v in vs:
        k = v.normal.z + 0.35 * noise.noise(v.co * 1.8 + off)
        if k > up and v.co.z > zmin and all((v.co - q).length > spacing for q, _ in pts):
            pts.append((v.co.copy(), v.normal.copy()))
    els = []
    for q, n in pts:
        rr = rnd.uniform(*r)
        els.append({"co": tuple(q - n * rr * 0.5), "radius": rr * 1.7})
    ob = mesh_object(name, metaball_mesh(name, els, resolution=0.02))
    ob = soften(ob, voxel=0.022, smooth_iters=2, target_faces=target)
    ob.data.materials.append(M["moss"])
    return ob


def moss_rock(M):
    rnd = random.Random(77)
    els = [T.ell((0, 0, 0.3), 0.62, 0.5, 0.55), T.ell((0.35, 0.15, 0.2), 0.42, 0.38, 0.35), T.ell((-0.3, -0.12, 0.62), 0.34, 0.3, 0.32),
           T.ell((-0.45, 0.2, 0.15), 0.3, 0.3, 0.22)]
    rock = mesh_object("mr_rock", metaball_mesh("mr_rock", els, resolution=0.03))
    rock = soften(rock, voxel=0.03, smooth_iters=3, target_faces=1170)
    for v in rock.data.vertices:
        v.co += v.normal * (0.06 * noise.noise(v.co * 2.2) + 0.015 * noise.noise(v.co * 6.0))
    facet(rock, 12, 4, keep=0.82, el_range=(-0.25, 0.65))
    relax(rock, 1, 0.25)
    for v in rock.data.vertices:
        if v.co.z < 0:
            v.co.z = 0.0
    rock.data.materials.append(M["rock_dark"])
    moss = moss_blanket("mr_moss", rock, M, up=0.5, zmin=0.3, r=(0.06, 0.12), spacing=0.075, seed=3, target=700)
    parts = [rock, moss]
    bvh = bvh_of(rock, moss)
    for k, (x, y, h, cr, mat) in enumerate([(-0.28, -0.14, 0.24, 0.1, "cap_teal"), (-0.17, -0.22, 0.15, 0.065, "cap_teal"),
                                             (-0.38, -0.02, 0.12, 0.06, "cap_magenta"), (0.3, 0.1, 0.18, 0.08, "cap_teal"),
                                             (0.66, -0.36, 0.2, 0.09, "cap_magenta")]):
        hit = bvh.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)))
        base = hit[0] if hit[0] is not None and hit[0].z > 0.05 else Vector((x, y, 0))
        n = hit[1] if hit[0] is not None else Vector((0, 0, 1))
        gm = M["gills_teal"] if mat == "cap_teal" else M["gills_glow"]
        o = small_mushroom(f"mr_kid{k}", h, cr, M[mat], gm, M["stem"], lean=(-n.y * 0.5 + rnd.uniform(-0.15, 0.15), n.x * 0.5 + rnd.uniform(-0.15, 0.15)),
                           seg=8, seed=k + 20, spots=(2, M["cap_spots"]) if cr > 0.075 else None)
        o.data.transform(Matrix.Translation(base - Vector((0, 0, 0.02))))
        parts.append(o)
    # a couple of small pebbles and a moss tuft on the ground
    for k, (x, y, s_) in enumerate([(0.8, 0.25, 0.1), (-0.7, -0.4, 0.08), (0.5, -0.55, 0.06)]):
        parts.append(blob(f"mr_peb{k}", (x, y, s_ * 0.3), (s_, s_ * 0.85, s_ * 0.6), M["rock_dark"], seg=(8, 5), lumpy=0.3, seed=k + 30))
    parts.append(blob("mr_tuft", (0.55, 0.45, 0.02), (0.2, 0.15, 0.06), M["moss"], seg=(9, 5), lumpy=0.3, seed=9))
    dbg(parts)
    ob = join(parts, "moss_rock")
    return finish(ob, dist=0.3, strength=0.7)


def rounded_box(name, size, mat=None, n=6.0, cuts=(4, 4, 4)):
    """A soft-cornered box (a superellipsoid on a subdivided cube), centred at the origin."""
    bm = bmesh.new()
    a, b, c = (s_ / 2 for s_ in size)
    cx, cy, cz = cuts
    verts = {}

    def vid(i, j, k):
        key = (i, j, k)
        if key not in verts:
            p = Vector((i / cx * 2 - 1, j / cy * 2 - 1, k / cz * 2 - 1))
            d = p.normalized()
            t = (abs(d.x) ** n + abs(d.y) ** n + abs(d.z) ** n) ** (-1 / n)
            q = d * t
            verts[key] = bm.verts.new((q.x * a, q.y * b, q.z * c))
        return verts[key]
    for (u, nu, v, nv, w, fixed) in (("x", cx, "y", cy, "z", 0), ("x", cx, "y", cy, "z", cz), ("x", cx, "z", cz, "y", 0),
                                     ("x", cx, "z", cz, "y", cy), ("y", cy, "z", cz, "x", 0), ("y", cy, "z", cz, "x", cx)):
        for i in range(nu):
            for j in range(nv):
                q = []
                for (di, dj) in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    co = {u: i + di, v: j + dj, w: fixed}
                    q.append(vid(co["x"], co["y"], co["z"]))
                bm.faces.new(q)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def stone_block(name, size, loc, mat, n=6.0, taper=0.0, wobble=0.02, seed=0, cuts=(4, 4, 6)):
    """A soft-edged, weathered stone block. Base at loc.z."""
    ob = rounded_box(name, size, mat, n=n, cuts=cuts)
    ob.data.transform(Matrix.Translation((0, 0, size[2] / 2)))
    off = Vector((seed * 2.1, seed * 1.3, seed * 0.7))
    for v in ob.data.vertices:
        t = v.co.z / size[2]
        k = 1 - taper * t
        v.co.x *= k
        v.co.y *= k
        v.co += v.normal * (noise.noise(v.co * 3 + off) * wobble + noise.noise(v.co * 9 + off) * wobble * 0.3)
    ob.data.transform(Matrix.Translation(Vector(loc)))
    shade_smooth(ob)
    return ob


def cage_lantern(name, top, M, h=0.26, r=0.085, seg=8):
    """A small iron-framed lantern hanging from `top`: glowing glass body, a peaked iron roof, bars, a ring."""
    top = Vector(top)
    parts = [H.torus(name + "_ring", 0.03, 0.009, tuple(top - Vector((0, 0, 0.03))), M["iron"], rot=(math.pi / 2, 0, 0), seg=(8, 4))]
    zt = top.z - 0.06
    roof = lathe_m(name + "_roof", [(0, zt), (r * 0.35, zt - 0.015), (r * 1.25, zt - h * 0.25), (r * 1.2, zt - h * 0.3), (0, zt - h * 0.28)], seg, [M["iron"]])
    glass = lathe_m(name + "_glass", [(0, zt - h * 0.28), (r * 0.9, zt - h * 0.3), (r, zt - h * 0.55), (r * 0.9, zt - h * 0.85), (0, zt - h * 0.86)], seg, [M["glow"]])
    base = H.cyl(name + "_base", r * 0.95, h * 0.1, (top.x, top.y, zt - h * 0.9), M["iron"], seg=seg, r2=r * 0.7)
    for o in (roof, glass):
        o.data.transform(Matrix.Translation((top.x, top.y, 0)))
    parts += [roof, glass, base]
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        parts.append(H.box(name + f"_bar{k}", (0.014, 0.014, h * 0.6), (top.x + math.cos(a) * r * 1.0, top.y + math.sin(a) * r * 1.0, zt - h * 0.57),
                           M["iron"], rot=(0, 0, a)))
    return parts


def spiral_rune(name, centre, right, up, out, r0, r1, turns, mat, radius=0.016):
    pts = []
    n = int(turns * 14)
    for k in range(n + 1):
        t = k / n
        th = t * turns * TAU
        rr = r0 + (r1 - r0) * t
        pts.append(centre + right * math.cos(th) * rr + up * math.sin(th) * rr + out * 0.004)
    return sweep(name, pts, radius, mat, sides=5, cap_round=0.8)


def spirit_post(M):
    parts = []
    # a lumpy stone footing with a moss tuft
    parts.append(blob("sp_foot", (0, 0, 0.06), (0.36, 0.33, 0.14), M["stone"], seg=(14, 7), lumpy=0.2, seed=2))
    parts.append(blob("sp_moss", (-0.18, -0.12, 0.13), (0.16, 0.12, 0.06), M["moss"], seg=(9, 5), lumpy=0.3, seed=3))
    parts.append(blob("sp_moss2", (0.2, 0.16, 0.12), (0.13, 0.12, 0.05), M["moss"], seg=(9, 5), lumpy=0.3, seed=4))
    # the carved post, tapering, a little twisted
    post = stone_block("sp_post", (0.32, 0.3, 1.2), (0, 0, 0.12), M["stone"], n=5.0, taper=0.16, wobble=0.018, seed=5, cuts=(4, 4, 10))
    post.data.transform(Matrix.Rotation(0.06, 4, 'Z'))
    parts.append(post)
    capst = stone_block("sp_cap", (0.44, 0.42, 0.14), (0, 0, 1.3), M["stone"], n=4.5, wobble=0.012, seed=6, cuts=(7, 7, 2))
    capst.data.transform(Matrix.Rotation(-0.05, 4, 'Z'))
    parts.append(capst)
    parts.append(blob("sp_finial", (0, 0, 1.5), (0.1, 0.1, 0.09), M["stone"], seg=(14, 8)))
    parts.append(H.cyl("sp_neck", 0.07, 0.08, (0, 0, 1.46), M["stone"], seg=10))
    # glowing rune: a spiral and a few ticks on the front face
    fy = surface_hit(post, (0, -3, 0.8), (0, 1, 0))[0].y
    right, up, out = Vector((1, 0, 0)), Vector((0, 0, 1)), Vector((0, -1, 0))
    parts.append(spiral_rune("sp_rune", Vector((0, fy, 0.82)), right, up, out, 0.012, 0.09, 2.2, M["rune_glow"]))
    for k, (x0, z0, x1, z1) in enumerate([(-0.07, 1.04, 0.07, 1.04), (-0.05, 0.6, 0.05, 0.6), (-0.04, 1.1, 0.04, 1.1), (0.0, 0.46, 0.0, 0.52)]):
        y0 = surface_hit(post, (x0, -3, z0), (0, 1, 0))[0].y
        parts.append(sweep(f"sp_tick{k}", [Vector((x0, y0 - 0.004, z0)), Vector((x1, y0 - 0.004, z1))], 0.014, M["rune_glow"], sides=5, cap_round=0.9))
    # the iron hook arm reaching out to +X, a band round the post, and the lantern
    band = rounded_box("sp_band", (0.34, 0.32, 0.07), M["iron"], n=4.0, cuts=(4, 4, 1))
    band.data.transform(Matrix.Translation((0, 0, 1.2)) @ Matrix.Rotation(0.06, 4, 'Z'))
    parts.append(band)
    arm = [Vector((0.1, 0, 1.2)), Vector((0.3, 0, 1.25)), Vector((0.46, 0, 1.33)), Vector((0.58, 0, 1.33)), Vector((0.63, 0, 1.25)),
           Vector((0.6, 0, 1.17))]
    parts.append(sweep("sp_arm", catmull(arm, 4), 0.02, M["iron"], sides=6, cap_round=0.8))
    parts.append(sweep("sp_brace", catmull([Vector((0.15, 0, 0.94)), Vector((0.26, 0, 1.06)), Vector((0.33, 0, 1.24))], 3), 0.014, M["iron"], sides=5))
    parts += cage_lantern("sp_lantern", (0.6, 0, 1.16), M)
    for k, (x, y, s_) in enumerate([(0.34, -0.22, 0.07), (-0.36, 0.12, 0.05)]):
        parts.append(blob(f"sp_peb{k}", (x, y, s_ * 0.3), (s_, s_ * 0.85, s_ * 0.6), M["stone"], seg=(8, 5), lumpy=0.3, seed=k + 30))
    dbg(parts)
    ob = join(parts, "spirit_post")
    return finish(ob, dist=0.25, strength=0.6)


PARTS = [
    ("giant_mushroom_a", giant_mushroom_a),
    ("giant_mushroom_b", giant_mushroom_b),
    ("mushroom_house", mushroom_house),
    ("shelf_fungi", shelf_fungi),
    ("bounce_mushroom", bounce_mushroom),
    ("lantern_string", lantern_string),
    ("glow_plants", glow_plants),
    ("moss_rock", moss_rock),
    ("spirit_post", spirit_post),
]

# preview framing per part: (view direction, light scale)
VIEWS = {
    "giant_mushroom_a": ((0.55, -1.7, 0.3), 3.0),
    "giant_mushroom_b": ((0.55, -1.7, 0.3), 2.4),
    "mushroom_house": ((0.6, -1.7, 0.45), 2.0),
    "shelf_fungi": ((0.6, -1.7, 0.55), 0.7),
    "bounce_mushroom": ((0.6, -1.7, 0.5), 0.7),
    "lantern_string": ((0.25, -1.7, 0.35), 2.0),
    "glow_plants": ((0.6, -1.7, 0.6), 0.5),
    "moss_rock": ((0.6, -1.7, 0.55), 0.6),
    "spirit_post": ((0.45, -1.7, 0.4), 0.8),
}


# ---------------------------------------------------------------- previews
def night_rig(scale=1.0, target=(0, 0, 0.4)):
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o)

    def area(name, loc, energy, color, size):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy * scale * scale
        ld.color = color
        ld.size = size * scale
        lo = bpy.data.objects.new(name, ld)
        lo.location = [c * scale for c in loc]
        d = Vector([c * scale for c in target]) - lo.location
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        link(lo)
    area("moon", (-2.4, -2.4, 3.4), 260, (0.74, 0.8, 1.0), 2.2)
    area("fill", (3.0, -1.8, 1.2), 70, (0.5, 0.55, 1.0), 3.0)
    area("rim", (0.8, 3.2, 2.6), 320, (0.55, 0.85, 1.0), 1.6)


def add_bloom():
    sc = bpy.context.scene
    try:
        ng = bpy.data.node_groups.new("bloom", 'CompositorNodeTree')
        ng.interface.new_socket("Image", in_out='OUTPUT', socket_type='NodeSocketColor')
        rl = ng.nodes.new("CompositorNodeRLayers")
        gl = ng.nodes.new("CompositorNodeGlare")
        gl.inputs["Type"].default_value = 'Bloom'
        gl.inputs["Threshold"].default_value = 0.35
        gl.inputs["Strength"].default_value = 0.6
        gl.inputs["Size"].default_value = 0.6
        out = ng.nodes.new("NodeGroupOutput")
        ng.links.new(rl.outputs["Image"], gl.inputs["Image"])
        ng.links.new(gl.outputs["Image"], out.inputs[0])
        sc.compositing_node_group = ng
    except Exception as e:  # preview nicety only
        print("no bloom:", e)


def layout_rows(rows, path, gap=0.7, row_gap=1.0, direction=(0.3, -1.8, 0.7), res=1600, lens=45):
    """Lay parts out in rows (rows[0] in front), frame them all and render; then put them back."""
    objs = [o for r in rows for o in r]
    saved = [o.location.copy() for o in objs]
    y = 0.0
    for row in rows:
        ext = []
        for o in row:
            xs = [c[0] for c in o.bound_box]
            ys = [c[1] for c in o.bound_box]
            ext.append((min(xs), max(xs), min(ys), max(ys)))
        total = sum(b - a for a, b, _, _ in ext) + gap * (len(row) - 1)
        x = -total / 2
        front = min(e[2] for e in ext)
        for o, (a, b, c, d) in zip(row, ext):
            o.location = (x - a, y - front, 0)
            x += (b - a) + gap
        y += max(e[3] for e in ext) - front + row_gap
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = int(res * 0.62)
    cam = frame_camera(objs, direction=direction, lens=lens, margin=1.0)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(path, cam)
    bpy.data.objects.remove(cam)
    for o, l in zip(objs, saved):
        o.location = l


def setup_previews():
    mask_preview_materials()
    preview_scene(world=(0.03, 0.04, 0.11), floor_color=(0.06, 0.07, 0.11), res=900)
    bpy.data.objects["preview_floor"].scale = (6, 6, 1)
    bpy.context.scene.view_settings.exposure = -0.1
    try:
        bpy.context.scene.view_settings.look = 'AgX - Punchy'
    except Exception as e:
        print("look:", e)
    add_bloom()
    F.preview_glow()


def render_part(ob, direction, scale):
    others = [o for o in bpy.data.objects if o.type == 'MESH' and o is not ob and o.name != "preview_floor"]
    for o in others:
        o.hide_render = True
    night_rig(scale, target=(0, 0, ob.dimensions.z * 0.35 / scale))
    sc = bpy.context.scene
    sc.render.resolution_x = 900
    sc.render.resolution_y = 900
    cam = frame_camera([ob], direction=direction, lens=50, margin=1.05)
    render_to(os.path.join(PREVIEWS, f"mushroom_{ob.name}.png"), cam)
    bpy.data.objects.remove(cam)
    for o in others:
        o.hide_render = False


def main():
    ensure_dirs()
    reset()
    global MATS
    M = make_materials()
    E.materials(M)
    F.materials(M)
    MATS = M
    objs = []
    for name, fn in PARTS:
        if ONLY and name not in ONLY:
            continue
        out = fn(M)
        obs = list(out) if isinstance(out, tuple) else [out]
        assert obs[0].name == name, obs[0].name
        objs += obs
        for ob in obs:
            d = ob.dimensions
            print("TRIS", ob.name, tri_count([ob]), "size %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
                  "mats", ",".join(m.name for m in ob.data.materials))
    hubs = E.hub_objects()
    if not ONLY:
        export_glb(os.path.join(ASSETS, "mushroom.glb"), objs + hubs)
    if "--previews" in ARGS:
        setup_previews()
        for ob in objs:
            direction, scale = VIEWS.get(ob.name, ((0.6, -1.7, 0.6), 1.0))
            render_part(ob, direction, scale)
        if not ONLY:
            by = {o.name: o for o in objs}
            back = [by[n] for n in ("giant_mushroom_b", "giant_mushroom_a", "mushroom_house", "lantern_string")]
            front = [by[n] for n in ("spirit_post", "shelf_fungi", "bounce_mushroom", "glow_plants", "moss_rock")]
            night_rig(4.5, target=(0, 0.4, 0.2))
            layout_rows([front, back], os.path.join(PREVIEWS, "mushroom_parts.png"), gap=0.8, row_gap=1.2)
            E.village_preview(objs, os.path.join(PREVIEWS, "mushroom_village.png"))
            new = [os.path.join(PREVIEWS, f"mushroom_{n}.png") for n in ("mushroom_house_a", "mushroom_house_b", "mushroom_house_c",
                                                                         "lantern_string_frame", "glow_fence", "lantern_string")]
            contact_sheet(new, os.path.join(PREVIEWS, "mushroom_gateE_parts.png"), cols=3)
            docs = os.path.join(REPO, "docs", "gateE", "art")
            save_jpg(os.path.join(PREVIEWS, "mushroom_village.png"), os.path.join(docs, "mushroom_village.jpg"))
            save_jpg(os.path.join(PREVIEWS, "mushroom_gateE_parts.png"), os.path.join(docs, "mushroom_parts.jpg"))


import props_mushroom_e as E      # noqa: E402  (Gate E: mushroom village houses, lantern string hubs, glow fence)
E.register(sys.modules[__name__])
import props_mushroom_f as F      # noqa: E402  (the forest come alive: new giants, the forest floor, creatures)
F.register(sys.modules[__name__])
import props_mushroom_g as G      # noqa: E402  (the villages lived in: a hollow tree, a treehouse, a stall, tea, a well, a pond…)
G.register(sys.modules[__name__], F)
MATS = {}


if __name__ == "__main__":
    main()
