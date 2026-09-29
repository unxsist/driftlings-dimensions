"""Geometry, skin weights and vertex colours for the lemming variants (v1 / v2 / v3).

Driven by the data in lemming_variants.py; lemming.py -- --variant vN calls build_model() and skin().
Differences from the legacy (v0) builder:
  * torso + arms + legs are ONE metaball surface (stiff arm/leg fields, so shoulders and hips blend like
    sewn joins instead of stacked shells); only hands, feet, head and hair are separate felt pieces.
  * hair = a thin scalp cap unioned (voxel remesh) with swept felt "locks", so it reads as clumps.
  * skin weights come from the per-group metaball field ratio (torso / arm / leg), so the blend zones
    follow the shape.
"""
import bpy
import bmesh
import math
import random
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

from common import (metaball_mesh, mesh_object, soften, shade_smooth, join, pbr, set_point_colors,
                    smoothstep, lerp, clamp, seg_dist, lathe, link)
from lemming_variants import srgb

PART_IDS = {"body": 0, "foot_L": 1, "foot_R": 2, "hand_L": 5, "hand_R": 6, "head": 7, "hair": 8,
            "tuft": 9, "leg_L": 10, "leg_R": 11}
INV = {v: k for k, v in PART_IDS.items()}


def V(t):
    return Vector(t)


def mirror(v):
    return Vector((-v[0], v[1], v[2]))


# ------------------------------------------------------------------------------------ metaball data
def kfac(stiff):
    """metaball influence radius / visible radius for threshold 0.6 (Blender field s*(1-(d/R)^2)^3)."""
    return 1.0 / math.sqrt(1.0 - (0.6 / stiff) ** (1.0 / 3.0))


def mirror_el(el):
    k = el[0]
    if k == "cap":
        return ("cap", tuple(mirror(el[1])), tuple(mirror(el[2])), el[3], el[4], el[5])
    return (k, tuple(mirror(el[1])),) + tuple(el[2:])


def to_mb(el):
    k = el[0]
    if k == "ell":
        _, co, (rx, ry, rz), s, _g = el
        m = max(rx, ry, rz)
        return dict(type='ELLIPSOID', co=co, radius=m * kfac(s), size=(rx / m, ry / m, rz / m), stiffness=s)
    if k == "ball":
        _, co, r, s, _g = el
        return dict(type='BALL', co=co, radius=r * kfac(s), stiffness=s)
    if k == "cap":
        _, a, b, r, s, _g = el
        a, b = V(a), V(b)
        d = b - a
        q = Vector((1, 0, 0)).rotation_difference(d.normalized())
        return dict(type='CAPSULE', co=(a + b) / 2, radius=r * kfac(s), size=(d.length / 2, 1, 1), rot=q,
                    stiffness=s)
    raise ValueError(k)


def field(el, p):
    k = el[0]
    if k == "ell":
        _, co, (rx, ry, rz), s, _g = el
        d = p - V(co)
        q2 = (d.x / rx) ** 2 + (d.y / ry) ** 2 + (d.z / rz) ** 2
        q2 /= kfac(s) ** 2
    elif k == "ball":
        _, co, r, s, _g = el
        q2 = (p - V(co)).length_squared / (r * kfac(s)) ** 2
    else:
        _, a, b, r, s, _g = el
        d, _ = seg_dist(p, V(a), V(b))
        q2 = d * d / (r * kfac(s)) ** 2
    if q2 >= 1.0:
        return 0.0
    return s * (1.0 - q2) ** 3


def sides(els):
    """left-side element list -> {"L": els, "R": mirrored els}"""
    return {"L": list(els), "R": [mirror_el(e) for e in els]}


# ------------------------------------------------------------------------------------ shells
def mb_object(name, els, res=0.007, voxel=0.006, smooth=4, faces=1000):
    me = metaball_mesh(name, [to_mb(e) for e in els], resolution=res)
    return soften(mesh_object(name, me), voxel=voxel, smooth_iters=smooth, target_faces=faces)


def robe_object(C, arm_els):
    R = C["robe"]
    rob = lathe("robe", R["profile"], seg=48)
    for v in rob.data.vertices:
        v.co.y *= R["depth"]
    arms = mesh_object("robe_arms", metaball_mesh("robe_arms", [to_mb(e) for e in arm_els], resolution=0.005))
    body = join([rob, arms], "body")
    return soften(body, voxel=0.0055, smooth_iters=3, target_faces=C["tris"]["body"])


def build_shells(C):
    sh = {}
    arms, legs = sides(C["arm"]), sides(C["leg"])
    T = C["tris"]
    if "robe" in C:
        sh["body"] = robe_object(C, arms["L"] + arms["R"])
        for sd in ("L", "R"):
            sh["leg_" + sd] = mb_object("leg_" + sd, legs[sd], res=0.005, voxel=0.004, smooth=3, faces=T["leg"])
    else:
        els = C["torso"] + arms["L"] + arms["R"] + legs["L"] + legs["R"]
        sh["body"] = mb_object("body", els, res=0.006, voxel=0.0055, smooth=4, faces=T["body"])
    hands, feet = sides(C["hand"]), sides(C["foot"])
    for sd in ("L", "R"):
        sh["hand_" + sd] = mb_object("hand_" + sd, hands[sd], res=0.004, voxel=0.0035, smooth=3, faces=T["hand"])
        sh["foot_" + sd] = mb_object("foot_" + sd, feet[sd], res=0.005, voxel=0.004, smooth=3, faces=T["foot"])
    sh["head"] = mb_object("head", C["head"], res=0.007, voxel=0.005, smooth=4, faces=T["head"])
    return sh


def bvh_of(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.transform(ob.matrix_world)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def head_dir(az, pol):
    a, t = math.radians(az), math.radians(pol)
    return Vector((math.sin(t) * math.sin(a), -math.sin(t) * math.cos(a), math.cos(t)))


def surface(bvh, d, hc):
    d = Vector(d).normalized()
    hit = bvh.ray_cast(hc + d * 1.0, -d)
    if hit[0] is None:
        return hc + d * 0.15, d
    return hit[0], hit[1]


# ------------------------------------------------------------------------------------ hair
def hair_cap(bvh, hc, boundary, thick, lumps=None):
    """a felt scalp cap following the head, rim at boundary(azimuth). lumps: (amplitude, count) soft
    thickness waves around the head."""
    rim, crown = thick
    NA, NR = 64, 10
    bm = bmesh.new()

    def off(f, a=0.0):
        o = rim + (crown - rim) * (1 - f * f)
        if lumps:
            o += lumps[0] * math.sin(a * lumps[1] + 0.7) * math.sin(f * math.pi * 0.9)
        return o

    top, _ = surface(bvh, (0, 0, 1), hc)
    vtop = bm.verts.new(top + Vector((0, 0, off(0))))
    rings = []
    defs = [(i / NR, None) for i in range(1, NR + 1)] + [(1.0 + 0.012, rim * 0.5), (1.0 + 0.014, -0.004)]
    for ri, (f, fixed) in enumerate(defs):
        ring = []
        for j in range(NA):
            a = 2 * math.pi * j / NA
            thb = math.radians(boundary(a))
            th = thb * f if ri < NR else thb + (f - 1.0)
            d = Vector((math.sin(th) * math.sin(a), -math.sin(th) * math.cos(a), math.cos(th)))
            p, n = surface(bvh, d, hc)
            ring.append(bm.verts.new(p + n * (off(min(f, 1.0), a) if fixed is None else fixed)))
        rings.append(ring)
    for j in range(NA):
        bm.faces.new((vtop, rings[0][j], rings[0][(j + 1) % NA]))
    for r in range(len(rings) - 1):
        for j in range(NA):
            j2 = (j + 1) % NA
            bm.faces.new((rings[r][j], rings[r + 1][j], rings[r + 1][j2], rings[r][j2]))
    # close it (a flat-ish inner lid) so the voxel remesher sees a solid
    inner = [bm.verts.new(hc + (v.co - hc) * 0.7) for v in rings[-1]]
    for j in range(NA):
        j2 = (j + 1) % NA
        bm.faces.new((rings[-1][j], inner[j], inner[j2], rings[-1][j2]))
    c = bm.verts.new(hc + Vector((0, 0, 0.02)))
    for j in range(NA):
        bm.faces.new((inner[j], c, inner[(j + 1) % NA]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("hair_cap")
    bm.to_mesh(me)
    bm.free()
    return mesh_object("hair_cap", me)


def _cr(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


def path_dir(pt):
    """(az, polar, lift) on the head sphere, or ("s", u, s, lift): a sagittal band -- u = sideways
    offset (deg), s = angle from straight ahead (0) over the top (90) to straight back (180). Bands with
    the same u run parallel over the crown instead of converging at the pole."""
    if pt[0] == "s":
        _, u, sg, lift = pt
        u, sg = math.radians(u), math.radians(sg)
        return Vector((math.sin(u), -math.cos(u) * math.cos(sg), math.cos(u) * math.sin(sg))), lift
    return head_dir(pt[0], pt[1]), pt[2]


def lock_mesh(bvh, hc, spec, name, seg=24, ring=12, base_off=0.003):
    """a felt lock swept over the head: a soft ribbon with a rounded (fingertip) end that can lift
    off the surface by `lift`."""
    pts = spec["path"]
    dl = [path_dir(p) for p in pts]
    dirs = [d for d, _ in dl]
    lifts = [l for _, l in dl]
    n = len(pts) - 1
    w0, th0 = spec["w"], spec["th"]
    blunt = spec.get("tip", "blunt") == "blunt"
    raw = []
    for i in range(seg + 1):
        t = i / seg
        u = t * n
        k = min(int(u), n - 1)
        f = u - k
        P = lambda j: dirs[max(0, min(n, j))]  # noqa
        Lf = lambda j: lifts[max(0, min(n, j))]  # noqa
        d = _cr(P(k - 1), P(k), P(k + 1), P(k + 2), f).normalized()
        lift = _cr(Lf(k - 1), Lf(k), Lf(k + 1), Lf(k + 2), f)
        p, nn = surface(bvh, d, hc)
        raw.append((p, (nn * 0.6 + d * 0.4).normalized(), lift))
    length = sum((raw[i + 1][0] - raw[i][0]).length for i in range(seg))
    t0 = max(0.35, 1.0 - 1.1 * w0 / max(length, 1e-4))
    samples = []
    for i, (p, nn, lift) in enumerate(raw):
        t = i / seg
        if blunt:
            # full width, then a round fingertip end over the last ~one width of length
            e = max(0.0, (t - t0) / (1 - t0))
            if spec.get("round_start"):
                ts = 1.0 - t0
                e = max(e, (ts - t) / ts)
            base = 1.0 if spec.get("round_start") else 0.66 + 0.34 * smoothstep(0.0, 0.2, t)
            w = w0 * base * math.sqrt(max(0.02, 1 - e * e))
            th = th0 * (1 - 0.2 * t) * math.sqrt(max(0.08, 1 - e ** 2.5))
            if spec.get("soft"):
                # v4: a flatter, petal-like felt tip instead of a round bulb
                th *= 1.0 - 0.55 * smoothstep(0.45, 1.0, t)
        else:
            w = w0 * (0.6 + 0.4 * smoothstep(0.0, 0.22, t)) * max(0.04, (1 - t ** 2.2)) ** 0.75
            th = th0 * (1 - 0.55 * t)
        samples.append((p + nn * (base_off + th * 0.55 + lift), nn, w, th))
    bm = bmesh.new()
    rings = []
    for i, (c, nn, w, th) in enumerate(samples):
        a0 = samples[max(0, i - 1)][0]
        a1 = samples[min(seg, i + 1)][0]
        T = (a1 - a0).normalized()
        B = T.cross(nn).normalized()
        N2 = B.cross(T).normalized()
        rings.append([bm.verts.new(c + B * (w * math.cos(2 * math.pi * j / ring)) +
                                   N2 * (th * math.sin(2 * math.pi * j / ring))) for j in range(ring)])
    for r in range(seg):
        for j in range(ring):
            j2 = (j + 1) % ring
            bm.faces.new((rings[r][j], rings[r][j2], rings[r + 1][j2], rings[r + 1][j]))
    c0 = bm.verts.new(samples[0][0] - (samples[1][0] - samples[0][0]).normalized() * samples[0][3] * 0.5)
    c1 = bm.verts.new(samples[-1][0] + (samples[-1][0] - samples[-2][0]).normalized() * 0.002)
    for j in range(ring):
        j2 = (j + 1) % ring
        bm.faces.new((rings[0][j2], rings[0][j], c0))
        bm.faces.new((rings[-1][j], rings[-1][j2], c1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return mesh_object(name, me)


def build_hair(C, bvh):
    H = C["hair"]
    hc = V(C["head_c"])
    objs = [hair_cap(bvh, hc, H["cap"], H["cap_thick"], H.get("cap_lumps"))]
    for i, spec in enumerate(H["locks"]):
        objs.append(lock_mesh(bvh, hc, spec, "lock%d" % i))
    hair = join(objs, "hair")
    hair = soften(hair, voxel=H["voxel"], smooth_iters=H["smooth"], smooth_factor=0.5, target_faces=H["faces"])
    tl = [lock_mesh(bvh, hc, spec, "tlock%d" % i) for i, spec in enumerate(H["tuft"])]
    tuft = soften(join(tl, "tuft"), voxel=0.0035, smooth_iters=2, smooth_factor=0.5, target_faces=500)
    return hair, tuft


# ------------------------------------------------------------------------------------ face
def build_eye(bvh, side, C):
    F = C["face"]
    P = C["palette"]
    s = 1 if side == "L" else -1
    hit = bvh.ray_cast(Vector((F["eye_x"] * s, -1.0, F["eye_z"])), Vector((0, 1, 0)))
    p, n = hit[0], hit[1]
    n = (n + Vector((0, -1, 0))).normalized()
    r = F["eye_r"]
    sx, sy, flat = F["eye_shape"]
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=r)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.25 * r], context='VERTS')
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= flat
    black = bpy.data.materials.get("eye_black") or pbr("eye_black", srgb(P["eye"]), rough=C["eye_rough"])
    shine = bpy.data.materials.get("eye_shine") or pbr("eye_shine", srgb(P["shine"]), rough=0.3, emissive=(1, 1, 1))
    hl = []
    for (hx, hy, rr) in F["catch"]:
        g = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=r * rr)
        x, y = hx * r * sx, hy * r * sy
        zz = flat * r * math.sqrt(max(0.0, 1 - (hx * hx + hy * hy)))
        for v in g["verts"]:
            v.co.z *= 0.45
            v.co += Vector((x, y, zz + 0.0006))
        hl.extend({f for v in g["verts"] for f in v.link_faces})
    if F["hidden_shine"]:
        # keeps the eye_shine material in the file (same material set as every variant) but buried in the head
        g = bmesh.ops.create_uvsphere(bm, u_segments=6, v_segments=4, radius=r * 0.25)
        for v in g["verts"]:
            v.co += Vector((0, 0, -0.9 * r))
        hl.extend({f for v in g["verts"] for f in v.link_faces})
    me = bpy.data.meshes.new("eye_" + side)
    bm.to_mesh(me)
    hl_idx = {f.index for f in hl}
    bm.free()
    me.materials.append(black)
    me.materials.append(shine)
    for poly in me.polygons:
        poly.material_index = 1 if poly.index in hl_idx else 0
    ob = mesh_object("eye_" + side, me)
    up = Vector((0, 0, 1))
    xax = up.cross(n).normalized()
    yax = n.cross(xax).normalized()
    ob.matrix_world = Matrix.Translation(p - n * 0.004) @ Matrix((xax, yax, n)).transposed().to_4x4()
    shade_smooth(ob)
    return ob


def build_mouth(bvh, C):
    M = C["face"]["mouth"]
    pts = []
    N = 12
    for i in range(N + 1):
        u = -1 + 2 * i / N
        hit = bvh.ray_cast(Vector((u * M["hw"], -1.0, M["z"] + M["curve"] * u * u)), Vector((0, 1, 0)))
        pts.append(hit[0] + hit[1] * 0.001)
    cu = bpy.data.curves.new("mouth_c", 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = M["thick"]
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
    me.materials.append(pbr("thread", srgb(C["palette"]["thread"]), rough=0.8))
    ob = mesh_object("mouth", me)
    shade_smooth(ob)
    return ob


# ------------------------------------------------------------------------------------ model
def build_model(C):
    P = C["palette"]
    mb, mg, mp = pbr("felt_blue", srgb(P["blue"])), pbr("felt_green", srgb(P["green"])), pbr("felt_peach", srgb(P["peach"]))
    sh = build_shells(C)
    hbvh = bvh_of(sh["head"])
    sh["hair"], sh["tuft"] = build_hair(C, hbvh)
    mats = {"body": mb, "foot_L": mb, "foot_R": mb, "leg_L": mb, "leg_R": mb, "hand_L": mp, "hand_R": mp,
            "head": mp, "hair": mg, "tuft": mg}
    for k, ob in sh.items():
        ob.data.materials.clear()
        ob.data.materials.append(mats[k])
        a = ob.data.attributes.new("part", 'INT', 'POINT')
        for i in range(len(ob.data.vertices)):
            a.data[i].value = PART_IDS[k]
    bvhs = {k: bvh_of(ob) for k, ob in sh.items()}
    eyes = [build_eye(hbvh, "L", C), build_eye(hbvh, "R", C)]
    mouth = build_mouth(hbvh, C)
    order = [k for k in ("body", "leg_L", "leg_R", "foot_L", "foot_R", "hand_L", "hand_R", "head", "hair", "tuft")
             if k in sh]
    for k in order:
        print("PART", k, sum(len(p.vertices) - 2 for p in sh[k].data.polygons))
    body = join([sh[k] for k in order], "lemming")
    bake_colors(body, bvhs, hbvh, C)
    return body, eyes, mouth


def group_fractions(C, co):
    """metaball field share of each group at co: torso / arm_L / arm_R / leg_L / leg_R."""
    arms, legs = sides(C["arm"]), sides(C["leg"])
    g = {"torso": sum(field(e, co) for e in C["torso"])}
    for sd in ("L", "R"):
        g["arm_" + sd] = sum(field(e, co) for e in arms[sd])
        if "robe" not in C:
            g["leg_" + sd] = sum(field(e, co) for e in legs[sd])
    g = {k: v ** C.get("skin_sharp", 3.0) for k, v in g.items()}
    t = sum(g.values())
    if t < 1e-9:
        return {"torso": 1.0}
    return {k: v / t for k, v in g.items()}


def joint(C, name, side="L"):
    v = V(C["joints"][name])
    return v if side == "L" else mirror(v)


def bake_colors(ob, bvhs, hbvh, C):
    me = ob.data
    part = me.attributes["part"]
    P = C["palette"]
    F = C["face"]
    H = C["hair"]
    col = C["colors"]
    bm = bmesh.new()
    bm.from_mesh(me)
    full = BVHTree.FromBMesh(bm)
    bm.free()
    rnd = random.Random(3)
    dirs = []
    while len(dirs) < 24:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < v.length <= 1:
            dirs.append(v.normalized())
    ch = F["cheek"]
    cheeks = []
    for s in (1, -1):
        h = hbvh.ray_cast(Vector((ch["x"] * s, -1.0, ch["z"])), Vector((0, 1, 0)))
        cheeks.append(h[0])
    blush = P["blush"]
    chain = C["joints"]["chain"]
    hc = V(C["head_c"])
    top = max(v.co.z for v in me.vertices if part.data[v.index].value == PART_IDS["hair"])
    tb = V(H["tuft_bone"][0])
    sh_seams = []
    for sd in ("L", "R"):
        a, b = joint(C, "shoulder", sd), joint(C, "elbow", sd)
        sh_seams.append((a + (b - a) * 0.14, (b - a).normalized(), a, b))
    robe = C.get("robe")

    def colf(i, co, n):
        name = INV[part.data[i].value]
        r = g = b = 1.0
        occ = cnt = 0
        for d in dirs:
            if d.dot(n) <= 0.05:
                continue
            cnt += 1
            hit = full.ray_cast(co + n * 0.003, d, 0.08)
            if hit[0] is not None:
                occ += 1.0 - hit[3] / 0.08
        ao = 1.0 - 0.5 * (occ / max(cnt, 1))
        if name.startswith("foot"):
            r, g, b = col["foot"]
        if name.startswith("leg"):
            r, g, b = col["leg"]
        if name == "body" and "robe" not in C:
            fr = group_fractions(C, co)
            lg = fr.get("leg_L", 0) + fr.get("leg_R", 0)
            r, g, b = lerp(1, col["leg"][0], lg), lerp(1, col["leg"][1], lg), lerp(1, col["leg"][2], lg)
        if name == "head":
            for c in cheeks:
                w = (1.0 - smoothstep(ch["r"] * 0.2, ch["r"], (co - c).length)) * ch["amount"]
                r, g, b = lerp(r, blush[0], w), lerp(g, blush[1], w), lerp(b, blush[2], w)
        if name == "hair":
            t = smoothstep(top - 0.12, top - 0.01, co.z)
            lo, hi = H["tint"]
            r = g = lerp(lo, hi, t)
            b = lerp(lo, hi * 0.96, t)
        if name == "tuft":
            t = smoothstep(0.01, 0.08, (co - tb).length)
            lo, hi = H["tint"]
            r, g, b = lerp(lo, hi * 1.05, t), lerp(lo, hi * 1.04, t), lerp(lo * 0.95, hi, t)
        seam = 0.0
        for k, bv in bvhs.items():
            if k == name or name == "tuft" or k == "tuft":
                continue
            if {name, k} <= {"hair", "tuft"}:
                continue
            loc = bv.find_nearest(co, 0.04)
            if loc[0] is not None:
                seam = max(seam, 1.0 - smoothstep(0.004, 0.022, loc[3]))
        if name == "body":
            if chain[0] - 0.02 < co.z < chain[3]:
                seam = max(seam, (1.0 - smoothstep(0.003, 0.02, abs(co.y - 0.004))) *
                           (1.0 - smoothstep(0.1, 0.2, abs(co.x) - (0.06 if robe else 0.08))) * 0.9)
            for (c, ax, a, b_) in sh_seams:
                d, t = seg_dist(co, a, b_)
                if d < 0.07:
                    seam = max(seam, 1.0 - smoothstep(0.003, 0.018, abs((co - c).dot(ax))))
            if robe:
                seam = max(seam, 1.0 - smoothstep(0.004, 0.02, abs(co.z - robe["hem_z"] - 0.012)))
        if name == "hair":
            loc = bvhs["head"].find_nearest(co, 0.05)
            if loc[0] is not None and loc[3] < 0.01:
                seam = max(seam, 0.8)
        return (r * ao, g * ao, b * ao, seam)

    set_point_colors(ob, colf, "COLOR_0")


# ------------------------------------------------------------------------------------ skin
def skin(body, arm_ob, C):
    me = body.data
    part = me.attributes["part"]
    segs = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_ob.data.bones}
    chain = C["joints"]["chain"]
    robe = C.get("robe")
    tb, tt = V(C["hair"]["tuft_bone"][0]), V(C["hair"]["tuft_bone"][1])

    def invdist(co, names, pw=3.0):
        w = {}
        for n in names:
            d, _ = seg_dist(co, *segs[n])
            w[n] = 1.0 / max(d, 0.004) ** pw
        t = sum(w.values())
        return {k: v / t for k, v in w.items()}

    def torso_w(z):
        wh = 1 - smoothstep(chain[1] - 0.05, chain[1] + 0.05, z)
        wc = smoothstep(chain[2] - 0.05, chain[2] + 0.06, z)
        return {"hips": wh, "spine": max(0.0, 1 - wh - wc), "chest": wc}

    def acc(w, d, f):
        for k, v in d.items():
            w[k] = w.get(k, 0.0) + v * f

    W = []
    for v in me.vertices:
        co = v.co
        name = INV[part.data[v.index].value]
        w = {}
        if name == "body":
            fr = group_fractions(C, co)
            acc(w, torso_w(co.z), fr.get("torso", 0))
            for sd in ("L", "R"):
                fa = fr.get("arm_" + sd, 0.0)
                if fa > 1e-4:
                    sh, el = joint(C, "shoulder", sd), joint(C, "elbow", sd)
                    _, t = seg_dist(co, sh, el)
                    c = (1 - smoothstep(0.0, 0.3, t)) * 0.45
                    aw = invdist(co, ["upperarm_" + sd, "forearm_" + sd])
                    acc(w, aw, fa * (1 - c))
                    acc(w, {"chest": 1.0}, fa * c)
                fl = fr.get("leg_" + sd, 0.0)
                if fl > 1e-4:
                    hp, kn = joint(C, "hip", sd), joint(C, "knee", sd)
                    _, t = seg_dist(co, hp, kn)
                    c = (1 - smoothstep(0.0, 0.35, t)) * 0.5
                    lw = invdist(co, ["thigh_" + sd, "shin_" + sd])
                    acc(w, lw, fl * (1 - c))
                    acc(w, {"hips": 1.0}, fl * c)
            if robe and co.z < chain[1]:
                amt = 0.5 * (1 - smoothstep(robe["hem_z"] + 0.02, chain[1], co.z))
                sx = clamp(co.x / 0.09, -1, 1)
                for k in list(w):
                    w[k] *= 1 - amt
                acc(w, {"thigh_L": 0.5 + 0.5 * sx, "thigh_R": 0.5 - 0.5 * sx}, amt)
        elif name.startswith("leg"):
            sd = name[-1]
            lw = invdist(co, ["thigh_" + sd, "shin_" + sd])
            hz = joint(C, "hip", sd).z
            c = smoothstep(hz - 0.06, hz + 0.02, co.z) * 0.6
            acc(w, lw, 1 - c)
            acc(w, {"hips": 1.0}, c)
        elif name.startswith("foot"):
            sd = name[-1]
            az = joint(C, "ankle", sd).z
            ts = smoothstep(az, az + 0.035, co.z) * 0.5
            w = {"foot_" + sd: 1 - ts, "shin_" + sd: ts}
        elif name.startswith("hand"):
            w = {"hand_" + name[-1]: 1.0}
        elif name in ("head", "hair"):
            w = {"head": 1.0}
        elif name == "tuft":
            t = smoothstep(0.012, 0.06, (co - tb).length)
            w = {"head": 1 - t, "tuft": t}
        W.append(w)
    nbrs = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        if part.data[a].value == part.data[b].value:
            nbrs[a].append(b)
            nbrs[b].append(a)
    rigid = {"hand_L", "hand_R", "head", "hair"}
    for _ in range(3):
        NW = []
        for i, w in enumerate(W):
            if not nbrs[i] or INV[part.data[i].value] in rigid:
                NW.append(w)
                continue
            a = {k: v * 0.5 for k, v in w.items()}
            f = 0.5 / len(nbrs[i])
            for j in nbrs[i]:
                for k, v in W[j].items():
                    a[k] = a.get(k, 0) + v * f
            NW.append(a)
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
    body.parent = arm_ob
    mod = body.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm_ob


def rig_joints(C, eyes, mouth):
    """bone table (name, head, tail, parent, deform, roll_up) for a variant; same names/hierarchy as v0."""
    J = C["joints"]
    ch = J["chain"]
    tb, tt = V(C["hair"]["tuft_bone"][0]), V(C["hair"]["tuft_bone"][1])
    B = [
        ("root", V((0, 0, 0)), V((0, 0, 0.08)), None, False, False),
        ("hips", V((0, 0, ch[0])), V((0, 0, ch[1])), "root", True, False),
        ("spine", V((0, 0, ch[1])), V((0, 0, ch[2])), "hips", True, False),
        ("chest", V((0, 0, ch[2])), V((0, 0, ch[3])), "spine", True, False),
        ("head", V((0, 0, ch[3])), V((0, 0, ch[4])), "chest", True, False),
        ("tuft", tb, tt, "head", True, False),
        ("hat", V((0, 0, J["hat_z"])), V((0, 0, J["hat_z"] + 0.075)), "head", False, False),
    ]
    for e in eyes:
        p = e.matrix_world.translation.copy()
        B.append(("eye_" + e.name[-1], p, p + V((0, -0.04, 0)), "head", False, True))
    mp = sum((v.co for v in mouth.data.vertices), Vector()) / len(mouth.data.vertices)
    B.append(("mouth", mp, mp + V((0, -0.03, 0)), "head", False, True))
    for sd in ("L", "R"):
        j = lambda n: joint(C, n, sd)  # noqa
        hc, wr = j("hand_c"), j("wrist")
        B += [
            ("upperarm_" + sd, j("shoulder"), j("elbow"), "chest", True, False),
            ("forearm_" + sd, j("elbow"), wr, "upperarm_" + sd, True, False),
            ("hand_" + sd, wr, wr + (hc - wr) * 2.2, "forearm_" + sd, True, False),
            ("thigh_" + sd, j("hip"), j("knee"), "hips", True, False),
            ("shin_" + sd, j("knee"), j("ankle"), "thigh_" + sd, True, False),
            ("foot_" + sd, j("ankle"), j("toe"), "shin_" + sd, True, False),
        ]
    hc = joint(C, "hand_c", "R")
    B.append(("prop", hc, hc + V((0, 0, 0.1)), "hand_R", False, False))
    return B


def ik_rig(C):
    """rest geometry the IK walk needs (armature space)."""
    J = C["joints"]
    return dict(hips_head=(0, 0, J["chain"][0]), hip=J["hip"], knee=J["knee"], ankle=J["ankle"],
                heel_y=J["heel_y"], ball_y=J["ball_y"])
