"""World outfits for the V5 Driftling -> assets/outfits.glb  (Gate E; ART_DIRECTION.md sections 4 and 6)

  Blender -b --factory-startup -P tools/blender/outfits.py -- [--previews] [--no-export]

The V5 Driftling is rebuilt in this session (driftling_v5.py, ~2 s, no rig or clips), so every piece is
modelled against its real head, hair and body surfaces. Parts (one object each, top-level nodes):

  cloud_scarf              slot_neck  a chunky knitted felt scarf, coral with cream stripes: a snug ring round
                                      the neck, a knot at the front-left, one tail down the chest (fringed) and a
                                      short one streaming out behind the left shoulder
  cloud_goggles            hat        aviator goggles pushed up on the hair: brass rims, sky glass lenses, warm
                                      leather cups and a strap round the back of the head
  crystal_helmet           hat        a butter-yellow felt miner's helmet with a front peak, a honey band, a teal
                                      crystal patch and a brass lamp housing on the front
  crystal_helmet_lens      hat        the lamp's lens alone (emissive), so the game can glow or dim it
  mushroom_hood            hat        a soft violet felt hood framing the face (cream rolled rim), topped by a
                                      magenta mushroom cap with cream spots and pale gills
  mushroom_lantern         slot_back  a crooked stick strapped across the back by a felt sash, rising behind the
                                      right shoulder, with a tiny paper lantern hanging from its hook (caps,
                                      cord, tassel)
  mushroom_lantern_glass   slot_back  the lantern's glowing paper body alone (emissive)

Attach convention (read this before wiring them up):
  * Each part's origin is the HEAD of the bone it hangs on, and its geometry is in the Driftling's own rest
    space (glTF: +Y up, +Z forward, +X = the Driftling's left), i.e. axis-aligned like the character.
    Bone heads (glTF): hat (0, 1.0309, 0), slot_neck (0, 0.56, 0.02), slot_back (0, 0.45, -0.10).
  * `hat` has an identity rest rotation: `hatBone.add(part)` with an identity transform is correct.
  * `slot_neck` and `slot_back` point their bone axis forward / backward, so their rest rotation is not
    identity. Give the part the inverse of the bone's rest rotation when you parent it:
        slot_neck: part.quaternion.set(0, 0.7071068, 0.7071068, 0)      (x, y, z, w)
        slot_back: part.quaternion.set(0.7071068, 0, 0, 0.7071068)
    (or parent them to `chest`, whose rest rotation is identity, at position slot head - chest head:
    neck (0, 0.105, 0.02), back (0, -0.005, -0.10)).
  * The same numbers are in each node's glTF extras: {slot, world, attach_quaternion, light?}. `light` is
    the centre of a glowing part in the part's own space (where to put a LocalLight).
  * Emissive parts share the transform of the part they belong to (same bone, same origin).

Materials (plain glTF PBR, as few as possible so a merged outfit is 1-3 draw calls):
  outfit_felt          white base (roughness 0.95); the colour lives in COLOR_0.rgb (colour x baked AO)
  outfit_brass         goggle rims, lamp housing, hook (metallic)
  outfit_glass         goggle lenses (glossy sky blue, opaque)
  outfit_lamp_glow     crystal_helmet_lens: warm gold, emissive
  outfit_lantern_glow  mushroom_lantern_glass: lantern amber, emissive
COLOR_0: rgb = felt colour x baked AO (the V5 body is an occluder, so collars darken where they touch);
a = seam mask (1 along the edges of felt pieces, like the Driftling's own COLOR_0.a), 0 elsewhere.
Units: 1 = one Driftling height (V5 is 1.10 to the tip of its sprout). Budgets: <= 600 tris per part.
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa
import props_home as H
from props_mushroom import catmull, lathe_m, orient

ARGS = args()
TAU = 2 * math.pi
SCRATCH = os.path.join(PREVIEWS, "outfits")
DOCS = os.path.join(REPO, "docs", "gateE", "art")


def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# Felt colours (Sunset Portal: rich, never dusty; ink is warm brown, never black)
COL = dict(
    coral=lin('#ff6e58'), cream=lin('#f7e4c2'), peach=lin('#ffa56c'),
    leather=lin('#9a5a34'), leather_dark=lin('#6e3b22'),
    butter=lin('#ffb61a'), honey=lin('#c08448'), teal=lin('#3ecfc6'), teal_light=lin('#9ff5ea'),
    violet=lin('#8a52cc'), magenta=lin('#d44fc6'), gill=lin('#f6c9dc'), wood=lin('#a2683e'), wood_dark=lin('#6b4526'),
    tassel=lin('#e0453c'), sash=lin('#c08448'),
)

# ---------------------------------------------------------------- the V5 Driftling, rebuilt here
BONE = {}       # bone heads, Blender space (Z up, front -Y)
GLTF_Q = {"hat": (0.0, 0.0, 0.0, 1.0), "slot_neck": (0.0, 0.7071068, 0.7071068, 0.0), "slot_back": (0.7071068, 0.0, 0.0, 0.7071068)}


def v5_model():
    """Build the V5 body + face meshes (rest pose) and BVHs: whole body, head+hair, torso."""
    import driftling_v5 as D5
    import lemming_v4 as V4M
    import lemming as L
    C = D5.V5
    L.VARIANT = "v5"
    L.FACE_Z = C["head_c"][2] - 0.02
    body, face, anchors = V4M.build_model(C)
    body.name, face.name = "v5_body", "v5_face"
    BONE["hat"] = Vector((0, 0, C["joints"]["hat_z"]))
    for name, h, t in D5.SLOTS:
        BONE[name] = Vector(h)
    part = body.data.attributes["part"]
    P = V4M.PART

    def sub_bvh(keys):
        ids = {P[k] for k in keys}
        bm = bmesh.new()
        bm.from_mesh(body.data)
        lay = bm.verts.layers.int.get("part")
        bad = [v for v in bm.verts if v[lay] not in ids]
        bmesh.ops.delete(bm, geom=bad, context='VERTS')
        t = BVHTree.FromBMesh(bm)
        bm.free()
        return t
    bm = bmesh.new()
    bm.from_mesh(body.data)
    full = BVHTree.FromBMesh(bm)
    bm.free()
    return dict(body=body, face=face, full=full, head=sub_bvh(["head", "hair"]), torso=sub_bvh(["body", "stitch"]),
                head_c=Vector(C["head_c"]))


def hit_towards(bvh, origin, target, off=0.0):
    """first surface hit on the ray origin -> target, pushed `off` back toward the origin."""
    o, t = Vector(origin), Vector(target)
    d = (t - o).normalized()
    h = bvh.ray_cast(o, d, (t - o).length * 1.5)
    if h[0] is None:
        return None, None
    return h[0] - d * off, h[1]


# ---------------------------------------------------------------- building blocks
class Kit:
    """Pieces of one part, each with a per-vertex colour (and seam) list, joined in order."""

    def __init__(self, name):
        self.name = name
        self.objs = []
        self.cols = []

    def add(self, ob, col, seam=0.0):
        n = len(ob.data.vertices)
        if callable(col):
            self.cols += [col(i, v.co) for i, v in enumerate(ob.data.vertices)]
        elif isinstance(col, list):
            assert len(col) == n, (ob.name, len(col), n)
            self.cols += col
        elif len(col) == 2 and isinstance(col[0], tuple):
            self.cols += [col] * n          # (colour, seam)
        else:
            self.cols += [(col, seam)] * n
        self.objs.append(ob)
        return ob

    def finish(self, occluders=(), dist=0.06, strength=0.55):
        ob = join(self.objs, self.name)
        cols = self.cols
        ao = bake_ao(ob, rays=20, dist=dist, strength=strength, others=occluders)

        def f(i, co, n):
            (c, s) = cols[i]
            a = ao[i]
            return (c[0] * a, c[1] * a, c[2] * a, s)
        set_point_colors(ob, f)
        return ob


def band(name, pts, wdirs, hw, ht, cols, mat, cs=6, closed=False, stripes=None, ridge=0.0, caps=True, seam=1.0):
    """A felt band along pts: a rounded-rectangle section (half width hw along wdirs, half thickness ht).
    stripes: sorted arc-length fractions where the colour changes (crisp: the ring is doubled there).
    cols: list of colours cycled per stripe. ridge: alternate ring thickness (knitted rows).
    Returns (object, per-vertex [(colour, seam)])."""
    pts = [Vector(p) for p in pts]
    wd = [Vector(w) for w in wdirs]
    seq = pts + ([pts[0]] if closed else [])
    wseq = wd + ([wd[0]] if closed else [])
    s = [0.0]
    for a, b in zip(seq, seq[1:]):
        s.append(s[-1] + (a - b).length)
    L = s[-1]
    stripes = list(stripes or [])
    # resample: insert a doubled ring at each stripe boundary
    rows = []   # (point, wdir, u, stripe, connect_to_next)
    k = 0
    for i in range(len(seq)):
        u = s[i] / L
        while k < len(stripes) and stripes[k] <= u + 1e-9 and i > 0:
            ub = stripes[k]
            t = (ub * L - s[i - 1]) / max(s[i] - s[i - 1], 1e-9)
            p = seq[i - 1].lerp(seq[i], t)
            w = wseq[i - 1].lerp(wseq[i], t)
            rows.append((p, w, ub, k, False))
            rows.append((p, w, ub, k + 1, True))
            k += 1
        rows.append((seq[i], wseq[i], u, k, True))
    if closed:
        rows.pop()   # the duplicate of the first point
    bm = bmesh.new()
    rings, rcols = [], []
    n = len(rows)
    parity = 0
    for i, (p, w, u, si, joined) in enumerate(rows):
        if joined:
            parity += 1
        a = rows[(i - 1) % n][0] if (closed or i > 0) else p
        b = rows[(i + 1) % n][0] if (closed or i < n - 1) else p
        if (b - a).length < 1e-7:
            a = rows[(i - 2) % n][0] if (closed or i > 1) else a
            b = rows[(i + 2) % n][0] if (closed or i < n - 2) else b
        tan = (b - a).normalized()
        ww = (w - tan * w.dot(tan)).normalized()
        nn = tan.cross(ww).normalized()
        hwi = hw(u) if callable(hw) else hw
        hti = ht(u) if callable(ht) else ht
        hti *= 1 + ridge * (1 if parity % 2 else -1)
        ring = []
        for j in range(cs):
            a_ = TAU * (j + 0.5) / cs
            cx, cy = math.cos(a_), math.sin(a_)
            cx = math.copysign(abs(cx) ** 0.55, cx)
            cy = math.copysign(abs(cy) ** 0.7, cy)
            ring.append(bm.verts.new(p + ww * cx * hwi + nn * cy * hti))
        rings.append(ring)
        c = cols[si % len(cols)]
        rcols.append(c)
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        if not rows[i][4]:
            continue      # a stripe seam: the next ring is a copy of this one in the next colour, not joined
        a, b = rings[i], rings[j]
        for q in range(cs):
            bm.faces.new((a[q], a[(q + 1) % cs], b[(q + 1) % cs], b[q]))
    if not closed and caps:
        for ring, sg in ((rings[0], -1), (rings[-1], 1)):
            f = bm.faces.new(ring if sg > 0 else ring[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    vcols = []
    for i, ring in enumerate(rings):
        for j in range(cs):
            a_ = TAU * (j + 0.5) / cs
            edge = 1.0 if abs(math.cos(a_)) > 0.8 else 0.0
            vcols.append((rcols[i], 0.0))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob, vcols


def tube_bm(name, pts, radius, mat, sides=6, caps=True):
    """A plain tube (no strands) along pts; radius float or fn(t)."""
    from props_mushroom import sweep
    return sweep(name, pts, radius, mat, sides=sides, caps=caps, cap_round=0.6)


def ellipsoid(name, c, r, mat, seg=(8, 5), rot=None):
    ob = uvsphere(name, 1.0, seg, (0, 0, 0), r, mat=mat)
    M4 = Matrix.Translation(Vector(c))
    if rot is not None:
        M4 = M4 @ rot
    ob.data.transform(M4)
    return ob


# ---------------------------------------------------------------- materials
def make_materials():
    M = {}
    M["felt"] = pbr("outfit_felt", (0.92, 0.92, 0.92), rough=0.95)
    M["brass"] = pbr("outfit_brass", lin('#d6a54e'), rough=0.35, metal=0.6)
    M["glass"] = pbr("outfit_glass", lin('#a8dcf2'), rough=0.08)
    M["lamp"] = pbr("outfit_lamp_glow", lin('#ffd98a'), rough=0.3, emissive=(1.0, 0.78, 0.38))
    M["lantern"] = pbr("outfit_lantern_glow", lin('#ffc04a'), rough=0.6, emissive=(1.0, 0.55, 0.16))
    return M


# ================================================================ Cloud: scarf and goggles
def cloud_scarf(M, V):
    kit = Kit("cloud_scarf")
    torso_head = V["full"]
    zc = 0.556
    # the ring: hugs the neck between the chest and the chin; radius from the surface at three heights
    N = 16
    pts, wds = [], []
    for k in range(N):
        a = -math.pi / 2 + TAU * k / N             # start at the front (-Y), go round toward +X (her left)
        d = Vector((math.cos(a), math.sin(a), 0))
        r = 0.0
        for z in (0.525, 0.555, 0.585):
            h, _ = hit_towards(torso_head, Vector((0, 0, z)) + d * 0.6, Vector((0, 0, z)))
            r = max(r, (Vector((h.x, h.y, 0))).length if h else 0.12)
        r += 0.034
        # the ring sits a little lower at the back and rides up under the chin at the front
        z = zc - 0.012 * math.sin(a + math.pi / 2) * -1
        pts.append(Vector((d.x * r, d.y * r, z)))
        wds.append(Vector((0, 0, 1)) + d * 0.18)
    stripes = [0.1, 0.18, 0.43, 0.51, 0.76, 0.84]
    ob, vc = band("sc_ring", pts, wds, 0.056, 0.036, [COL["coral"], COL["cream"]], M["felt"], cs=6, closed=True,
                  stripes=stripes, ridge=0.12)
    kit.add(ob, vc)
    # the knot, front-left, and the two tails coming out of it
    ka = -math.pi / 2 + 0.62
    kd = Vector((math.cos(ka), math.sin(ka), 0))
    kp = pts[0].lerp(pts[2], 0.6)
    kp = Vector((kd.x, kd.y, 0)) * (Vector((kp.x, kp.y, 0)).length + 0.035) + Vector((0, 0, zc - 0.012))
    kit.add(ellipsoid("sc_knot", kp, (0.05, 0.04, 0.046), M["felt"], seg=(7, 4),
                      rot=Matrix.Rotation(ka + math.pi / 2, 4, 'Z')), (COL["coral"], 0.0))
    # tail A: hangs down the chest, following the body surface, flaring a touch
    ctrl = []
    for t, (x, z) in enumerate([(kp.x - 0.005, kp.z - 0.02), (kp.x + 0.01, 0.47), (kp.x + 0.025, 0.39), (kp.x + 0.035, 0.31),
                                (kp.x + 0.04, 0.245)]):
        h, _ = hit_towards(V["full"], (x, -0.8, z), (x, 0.2, z))
        y = (h.y if h else -0.13) - 0.03 - 0.008 * t
        ctrl.append(Vector((x, y, z)))
    path = catmull(ctrl, 2)
    wd = [Vector((1, -0.15, 0)) for _ in path]
    ob, vc = band("sc_tailA", path, wd, lambda u: 0.036 + 0.006 * u, 0.012, [COL["coral"], COL["cream"]], M["felt"], cs=6,
                  stripes=[0.52, 0.64, 0.8, 0.9], ridge=0.15)
    kit.add(ob, vc)
    end = path[-1]
    for j, dx in enumerate((-0.026, 0.0, 0.026)):
        top = end + Vector((dx, 0, 0.004))
        kit.add(tube_bm(f"sc_fringe{j}", [top, top + Vector((dx * 0.25, -0.004, -0.045))], lambda t: 0.009 * (1 - 0.6 * t),
                        M["felt"], sides=3), (COL["cream"], 0.0))
    # tail B: a shorter second tail hanging from the knot, angled out over the first
    ctrl = []
    for t, (x, z) in enumerate([(kp.x + 0.02, kp.z - 0.025), (kp.x + 0.055, 0.47), (kp.x + 0.085, 0.4), (kp.x + 0.1, 0.345)]):
        h, _ = hit_towards(V["full"], (x, -0.8, z), (x, 0.2, z))
        y = (h.y if h else -0.13) - 0.052 - 0.006 * t
        ctrl.append(Vector((x, y, z)))
    path = catmull(ctrl, 2)
    wd = [Vector((1, 0.25, 0)) for _ in path]
    ob, vc = band("sc_tailB", path, wd, lambda u: 0.034 + 0.005 * u, 0.012, [COL["coral"], COL["cream"]], M["felt"], cs=6,
                  stripes=[0.6, 0.76], ridge=0.15)
    kit.add(ob, vc)
    return kit.finish(occluders=[V["body"]], dist=0.07)


def goggles(M, V):
    kit = Kit("cloud_goggles")
    head = V["head"]
    P0 = Vector((0, 0, 0.86))
    s = 0.45
    fwd = Vector((0, -1, s)).normalized()
    side = Vector((1, 0, 0))

    def on_hair(theta, off):
        d = (fwd * math.cos(theta) + side * math.sin(theta)).normalized()
        h, n = hit_towards(head, P0 + d * 0.8, P0, off=off)
        return h, n, d
    # the two lens cups, either side of the front, sitting on the hair
    lens_th = 0.36
    cups = []
    for sg in (-1, 1):
        h, n, d = on_hair(sg * lens_th, 0.0)
        nrm = (n * 0.4 + d * 0.6).normalized()
        base = h + nrm * 0.004
        R = orient(nrm) @ Matrix.Rotation(sg * 0.2, 4, 'Z')
        cup = lathe_m(f"gg_cup{sg}", [(0.05, -0.01), (0.062, 0.0), (0.066, 0.022), (0.06, 0.036)], 12, [M["felt"]])
        cup.data.transform(Matrix.Translation(base) @ R)
        kit.add(cup, (COL["leather"], 0.0))
        rim = H.torus(f"gg_rim{sg}", 0.057, 0.012, (0, 0, 0.038), M["brass"], seg=(12, 3))
        rim.data.transform(Matrix.Translation(base) @ R)
        kit.add(rim, (COL["cream"], 0.0))
        gl = lathe_m(f"gg_glass{sg}", [(0.0, 0.05), (0.03, 0.046), (0.05, 0.04)], 12, [M["glass"]])
        gl.data.transform(Matrix.Translation(base) @ R)
        kit.add(gl, (COL["cream"], 0.0))
        # a little brass rivet on the outer side of each cup, where the strap is fixed
        cups.append((base, nrm, R, d))
    # the bridge between the cups
    (b0, n0, R0, d0), (b1, n1, R1, d1) = cups
    p0 = b0 + (b1 - b0).normalized() * 0.062 + n0 * 0.022
    p1 = b1 - (b1 - b0).normalized() * 0.062 + n1 * 0.022
    mid = (p0 + p1) / 2 + ((n0 + n1) / 2) * 0.012
    kit.add(tube_bm("gg_bridge", [p0, mid, p1], 0.011, M["brass"], sides=5), (COL["cream"], 0.0))
    # the strap: from the outer side of one cup, round the back of the head, to the other
    th0 = lens_th + 0.32
    pts, wds = [], []
    n_pts = 18
    for k in range(n_pts + 1):
        th = th0 + (TAU - 2 * th0) * k / n_pts
        h, n, d = on_hair(th, 0.012)
        pts.append(h)
        wds.append(fwd.cross(side).normalized() * -1)
    # tuck the strap ends under the cup sides
    pts = [cups[1][0] + cups[1][1] * 0.015 + (pts[0] - cups[1][0]).normalized() * 0.05] + pts + \
          [cups[0][0] + cups[0][1] * 0.015 + (pts[-1] - cups[0][0]).normalized() * 0.05]
    wds = [wds[0]] + wds + [wds[-1]]
    plane_n = Vector((0, s, 1)).normalized()
    ob, vc = band("gg_strap", pts, [plane_n] * len(pts), 0.026, 0.007, [COL["leather_dark"]], M["felt"], cs=4, seam=0.0)
    kit.add(ob, vc)
    # buckle at the back
    hb, nb, db = on_hair(math.pi, 0.016)
    bk = H.box("gg_buckle", (0.05, 0.04, 0.01), (0, 0, 0), M["brass"])
    bk.data.transform(Matrix.Translation(hb) @ orient(nb))
    kit.add(bk, (COL["cream"], 0.0))
    return kit.finish(occluders=[V["body"]], dist=0.05)


# ================================================================ Crystal: miner's helmet + lamp lens
def crystal_helmet(M, V):
    kit = Kit("crystal_helmet")
    head = V["head"]
    cy = -0.01
    SEG = 16
    z_rim = 0.862
    rim_r = []
    for j in range(SEG):
        a = TAU * j / SEG
        d = Vector((math.cos(a), math.sin(a), 0))
        h, _ = hit_towards(head, Vector((0, cy, z_rim + 0.02)) + d * 0.8, Vector((0, cy, z_rim + 0.02)))
        rim_r.append((Vector((h.x, h.y - cy, 0)).length if h else 0.26) + 0.02)

    def front(a):
        return max(0.0, -math.sin(a)) ** 2

    # (k: fraction of the rim radius, z, brim: adds the front peak)
    prof = [(0.96, z_rim + 0.008, 0), (1.0, z_rim - 0.004, 1), (1.0, z_rim + 0.01, 1), (1.0, z_rim + 0.02, 0),
            (0.995, 0.935, 0), (0.955, 1.0, 0), (0.86, 1.068, 0), (0.65, 1.124, 0), (0.33, 1.157, 0), (0.0, 1.166, 0)]
    bm = bmesh.new()
    rings = []
    for (k, z, br) in prof:
        if k == 0:
            rings.append([bm.verts.new((0, cy, z))])
            continue
        ring = []
        for j in range(SEG):
            a = TAU * j / SEG
            r = rim_r[j] * k + br * (0.018 + 0.075 * front(a))
            zz = z - br * 0.02 * front(a)   # the peak droops a little
            ring.append(bm.verts.new((math.cos(a) * r, cy + math.sin(a) * r, zz)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(SEG):
            if len(b) == 1:
                bm.faces.new((a[j], a[(j + 1) % SEG], b[0]))
            else:
                bm.faces.new((a[j], a[(j + 1) % SEG], b[(j + 1) % SEG], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("hm_dome")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["felt"])
    dome = mesh_object("hm_dome", me)
    shade_smooth(dome)
    if sum(p.normal.z for p in me.polygons) < 0:
        me.flip_normals()
    vc = []
    for v in dome.data.vertices:
        seam = 0.0
        vc.append((COL["butter"], seam))
    kit.add(dome, vc)
    dome_bvh = BVHTree.FromObject(dome, bpy.context.evaluated_depsgraph_get())

    def on_dome(a, z, off):
        d = Vector((math.cos(a), math.sin(a), 0))
        h, n = hit_towards(dome_bvh, Vector((0, cy, z)) + d * 0.8, Vector((0, cy, z)), off=off)
        return h, n
    # the honey band round the crown
    pts, wds = [], []
    for j in range(SEG):
        a = TAU * j / SEG
        h, n = on_dome(a, 0.945, 0.007)
        pts.append(h)
        wds.append(Vector((0, 0, 1)))
    ob, vc = band("hm_band", pts, wds, 0.026, 0.009, [COL["honey"]], M["felt"], cs=4, closed=True)
    kit.add(ob, vc)
    # a teal felt crystal patch on her left side
    hp, n = on_dome(0.15, 1.02, 0.003)
    R = orient(n) @ Matrix.Rotation(0.2, 4, 'Z')
    for k, (sc, c, lift) in enumerate(((1.0, COL["teal"], 0.0), (0.55, COL["teal_light"], 0.004))):
        pat = H.cyl(f"hm_patch{k}", 0.03 * sc, 0.006, (0, 0, 0), M["felt"], seg=4)
        pat.data.transform(Matrix.Translation(hp + n * lift) @ R @ Matrix.Diagonal((0.62, 1.15, 1, 1)))
        kit.add(pat, (c, 0.0))
    # the lamp: a brass mount plate on the band, a housing pointing forward and a little down
    a_f = -math.pi / 2
    hl, n = on_dome(a_f, 0.99, 0.0)
    axis = Vector((0, -1, -0.12)).normalized()
    plate = H.cyl("hm_plate", 0.05, 0.012, (0, 0, 0), M["brass"], seg=8)
    plate.data.transform(Matrix.Translation(hl + n * 0.004) @ orient(n))
    kit.add(plate, (COL["cream"], 0.0))
    base = hl + n * 0.01
    hous = lathe_m("hm_housing", [(0.032, 0.0), (0.05, 0.02), (0.058, 0.055), (0.062, 0.07), (0.05, 0.072)], 10, [M["brass"]])
    R = orient(axis)
    hous.data.transform(Matrix.Translation(base) @ R)
    kit.add(hous, (COL["cream"], 0.0))
    bez = H.torus("hm_bezel", 0.056, 0.01, (0, 0, 0.07), M["brass"], seg=(10, 3))
    bez.data.transform(Matrix.Translation(base) @ R)
    kit.add(bez, (COL["cream"], 0.0))
    helmet = kit.finish(occluders=[V["body"]], dist=0.06)
    # the lens (its own part): a shallow dome closing the housing
    lens = lathe_m("crystal_helmet_lens", [(0.0, 0.082), (0.026, 0.079), (0.046, 0.072), (0.05, 0.066), (0.0, 0.066)], 10,
                   [M["lamp"]])
    lens.data.transform(Matrix.Translation(base) @ R)
    set_point_colors(lens, lambda i, co, n: (1.0, 1.0, 1.0, 0.0))
    light = base + axis * 0.075
    return helmet, lens, light


# ================================================================ Mushroom: lantern hood + back lantern
def mushroom_hood(M, V):
    kit = Kit("mushroom_hood")
    head = V["head"]
    C = Vector((0, 0.005, 0.8))
    NL = 16
    LAT_MAX = math.radians(70)
    rows = 5

    def from_front(lon):
        return abs(((lon + math.pi / 2 + math.pi) % TAU) - math.pi)   # angle from the front, 0..pi

    def lat_min(lon):
        f = smoothstep(math.radians(118), math.radians(38), from_front(lon))
        return math.radians(-50 + 72 * f)
    grid = []
    for i in range(NL):
        lon = -math.pi / 2 + TAU * i / NL
        col = []
        l0 = lat_min(lon)
        for r in range(rows):
            lat = l0 + (LAT_MAX - l0) * r / (rows - 1)
            d = Vector((math.cos(lat) * math.cos(lon), math.cos(lat) * math.sin(lon), math.sin(lat)))
            h, _ = hit_towards(head, C + d * 0.9, C)
            col.append((d, (h - C).length if h else 0.28))
        grid.append(col)
    # smooth the radii (the hood drapes over the hair clumps, it doesn't follow them)
    rad = [[c[1] for c in col] for col in grid]
    for _ in range(4):
        new = []
        for i in range(NL):
            nc = []
            for r in range(rows):
                ns = [rad[(i + di) % NL][min(max(r + dr, 0), rows - 1)] for di in (-1, 0, 1) for dr in (-1, 0, 1)]
                nc.append(0.8 * max(ns) + 0.2 * sum(ns) / len(ns))
            new.append(nc)
        rad = new
    bm = bmesh.new()
    vs = []
    for i in range(NL):
        colv = []
        for r in range(rows):
            d = grid[i][r][0]
            back = 0.5 + 0.5 * max(0.0, d.y)
            off = 0.03 + 0.024 * back * (1 - 0.6 * r / (rows - 1))
            colv.append(bm.verts.new(C + d * (rad[i][r] + off)))
        vs.append(colv)
    for i in range(NL):
        j = (i + 1) % NL
        for r in range(rows - 1):
            bm.faces.new((vs[i][r], vs[j][r], vs[j][r + 1], vs[i][r + 1]))
    top = bm.verts.new(C + Vector((0, 0, 1)) * (sum(rad[i][-1] for i in range(NL)) / NL + 0.03))
    for i in range(NL):
        bm.faces.new((vs[i][-1], vs[(i + 1) % NL][-1], top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("hd_shell")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["felt"])
    shell = mesh_object("hd_shell", me)
    shade_smooth(shell)
    if sum((p.center - C).dot(p.normal) for p in me.polygons) < 0:
        me.flip_normals()
    vc = []
    for v in shell.data.vertices:
        hem = 0.0
        vc.append((COL["violet"], hem))
    kit.add(shell, vc)
    # the rolled cream rim round the face opening (the front part of the first row)
    rim = []
    for i in range(NL):
        lon = -math.pi / 2 + TAU * i / NL
        if from_front(lon) < math.radians(98):
            rim.append((lon if lon <= math.pi / 2 else lon - TAU, i))
    rim.sort()
    rpts = [shell.data.vertices[i * rows].co.copy() for _, i in rim]
    rp = catmull(rpts, 2)
    rads = [(p - C).normalized() for p in rp]
    ob, vcr = band("hd_rim", rp, rads, 0.017, 0.017, [COL["cream"]], M["felt"], cs=5, seam=0.0)
    kit.add(ob, vcr)
    # the mushroom cap: the crown of the hood, its scalloped brim just overhanging the felt
    prof = [(0.0, 0.215), (0.12, 0.205), (0.22, 0.165), (0.29, 0.1), (0.322, 0.045), (0.31, 0.022), (0.24, 0.035),
            (0.16, 0.07)]

    def rf(i, r, z, phi):
        k = 1 + 0.04 * math.sin(5 * phi + 0.4) * (r / 0.32)
        zz = z + (0.012 * math.cos(phi * 8) if i in (4, 5) else 0.0)
        return r * k, zz
    cap = lathe_m("hd_cap", prof, 16, [M["felt"]], radial_fn=rf)
    capz = 0.915
    T = Matrix.Translation((0, 0.0, capz)) @ Matrix.Rotation(math.radians(5), 4, 'X')
    cap.data.transform(T)
    vc = []
    Ti = T.inverted()
    for v in cap.data.vertices:
        lc = Ti @ v.co
        rr = Vector((lc.x, lc.y, 0)).length
        under = lc.z < 0.05 and rr < 0.3
        vc.append((COL["gill"] if under else COL["magenta"], 0.0))
    kit.add(cap, vc)
    cb = BVHTree.FromObject(cap, bpy.context.evaluated_depsgraph_get())
    rnd = random.Random(12)
    for k, (a, rr, sz) in enumerate([(-1.75, 0.19, 0.048), (-0.6, 0.25, 0.038), (0.5, 0.15, 0.044), (1.6, 0.23, 0.04),
                                      (2.7, 0.19, 0.046), (-2.6, 0.25, 0.034)]):
        p = T @ Vector((math.cos(a) * rr, math.sin(a) * rr, 0.6))
        h = cb.ray_cast(p, Vector((0, 0, -1)), 2)
        if h[0] is None:
            continue
        sp = H.cyl(f"hd_spot{k}", sz, 0.012, (0, 0, 0), M["felt"], seg=5, r2=sz * 0.8)
        sp.data.transform(Matrix.Translation(h[0] + h[1] * 0.002) @ orient(h[1]) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z') @
                          Matrix.Diagonal((1.0, rnd.uniform(0.8, 1.0), 1.0, 1.0)))
        kit.add(sp, (COL["cream"], 0.0))
    return kit.finish(occluders=[V["body"]], dist=0.07)


def sash_points(V, A, B, off=0.012, n=22):
    """A closed loop round the torso through A and B (Blender space), on the torso surface + off."""
    A, B = Vector(A), Vector(B)
    P0 = (A + B) / 2
    u = (A - B).normalized()
    w = Vector((0, 1, 0))
    w = (w - u * w.dot(u)).normalized()
    pts = []
    for k in range(n):
        th = TAU * k / n
        d = (u * math.cos(th) + w * math.sin(th)).normalized()
        h, _ = hit_towards(V["torso"], P0 + d * 0.8, P0, off=off)
        pts.append(h if h else P0 + d * 0.15)
    return pts, u.cross(w).normalized()


def mushroom_lantern(M, V):
    kit = Kit("mushroom_lantern")
    # the sash: from the left shoulder (by the neck) across to the right hip
    pts, nrm = sash_points(V, (0.085, 0.0, 0.6), (-0.2, 0.0, 0.3), off=0.008, n=20)
    ob, vc = band("bl_sash", pts, [nrm] * len(pts), 0.024, 0.007, [COL["sash"]], M["felt"], cs=4, closed=True)
    kit.add(ob, vc)
    # the crook: tucked under the sash low on her back, rising behind her right shoulder, hooking out
    ctrl = [Vector((0.1, 0.15, 0.32)), Vector((-0.02, 0.17, 0.45)), Vector((-0.14, 0.195, 0.53)), Vector((-0.24, 0.215, 0.6)),
            Vector((-0.32, 0.22, 0.635)), Vector((-0.39, 0.215, 0.625)), Vector((-0.42, 0.205, 0.595))]
    st = catmull(ctrl, 2)
    for p in st:   # rest it on her back, never in it
        if p.z < 0.62:
            h, _ = hit_towards(V["torso"], Vector((p.x, 0.8, p.z)), Vector((p.x, 0.0, p.z)))
            if h is not None:
                p.y = max(p.y, h.y + 0.018)
    kit.add(tube_bm("bl_stick", st, lambda t: 0.015 * (1.1 - 0.35 * t), M["felt"], sides=6), (COL["wood"], 0.0))
    kit.add(ellipsoid("bl_knot", st[len(st) // 3] + Vector((0, 0.006, 0)), (0.018, 0.016, 0.013), M["felt"], seg=(6, 4)),
            (COL["wood_dark"], 0.0))
    # the hook ring and cord
    tip = st[-1]
    hook = tip + Vector((0, 0, -0.016))
    kit.add(H.torus("bl_ring", 0.013, 0.0045, tuple(hook), M["brass"], seg=(8, 3), rot=(math.pi / 2, 0, 0)), (COL["cream"], 0.0))
    lt = hook - Vector((0, 0, 0.055))          # top of the lantern's lid
    kit.add(tube_bm("bl_cord", [hook - Vector((0, 0, 0.012)), lt], 0.0045, M["felt"], sides=4), (COL["wood_dark"], 0.0))
    # the lantern: dark wooden lid and base, a red tassel; the paper body is its own part
    h_body, r_body = 0.13, 0.06
    kit.add(H.cyl("bl_lid", 0.032, 0.018, tuple(lt - Vector((0, 0, 0.009))), M["felt"], seg=8, r2=0.024), (COL["wood_dark"], 0.0))
    zb = lt.z - 0.018 - h_body
    kit.add(H.cyl("bl_base", 0.03, 0.014, (lt.x, lt.y, zb - 0.002), M["felt"], seg=8), (COL["wood_dark"], 0.0))
    kit.add(H.cyl("bl_tassel", 0.01, 0.055, (lt.x, lt.y, zb - 0.036), M["felt"], seg=5, r2=0.003), (COL["tassel"], 0.0))
    frame = kit.finish(occluders=[V["body"]], dist=0.06)
    prof = [(0.0, 0.0), (0.028, -0.004), (0.049, -0.025), (r_body, -h_body * 0.5), (0.049, -h_body + 0.025), (0.028, -h_body + 0.004),
            (0.0, -h_body)]

    def rib(i, rr, z, phi):
        return rr * (1 - 0.07 * (0.5 + 0.5 * math.cos(phi * 6))), z
    glass = lathe_m("mushroom_lantern_glass", prof, 12, [M["lantern"]], radial_fn=rib)
    glass.data.transform(Matrix.Translation(lt - Vector((0, 0, 0.018))))
    set_point_colors(glass, lambda i, co, n: (1.0, 1.0, 1.0, 0.0))
    light = lt - Vector((0, 0, 0.018 + h_body / 2))
    return frame, glass, light


# ---------------------------------------------------------------- export
def to_bone(ob, slot, world, light=None):
    """Move the part so its origin is the bone head; tag it with its slot (glTF extras)."""
    b = BONE[slot]
    ob.data.transform(Matrix.Translation(-b))
    ob["slot"] = slot
    ob["world"] = world
    ob["attach_quaternion"] = list(GLTF_Q[slot])
    if light is not None:
        l_ = light - b
        ob["light"] = [round(l_.x, 4), round(l_.z, 4), round(-l_.y, 4)]   # glTF axes
    return ob


def build_all(M, V):
    scarf = cloud_scarf(M, V)
    gg = goggles(M, V)
    helmet, lens, lamp_at = crystal_helmet(M, V)
    hood = mushroom_hood(M, V)
    lantern, glass, lantern_at = mushroom_lantern(M, V)
    parts = [("cloud", "slot_neck", scarf, None), ("cloud", "hat", gg, None),
             ("crystal", "hat", helmet, None), ("crystal", "hat", lens, lamp_at),
             ("mushroom", "hat", hood, None), ("mushroom", "slot_back", lantern, None), ("mushroom", "slot_back", glass, lantern_at)]
    return parts


def report(parts):
    for world, slot, ob, light in parts:
        d = ob.dimensions
        print("TRIS", ob.name, tri_count([ob]), "size %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "slot", slot,
              "mats", ",".join(m.name for m in ob.data.materials))


# ---------------------------------------------------------------- previews
def preview_lights():
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o)

    def area(name, loc, energy, color, size, target=(0, 0, 0.6)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        link(lo)
    area("key", (-1.6, -2.2, 2.6), 300, (1.0, 0.88, 0.72), 1.6)
    area("fill", (2.4, -1.4, 1.2), 110, (0.72, 0.8, 1.0), 2.4)
    area("rim", (0.6, 2.6, 2.2), 260, (1.0, 0.86, 0.95), 1.2)


def render_views(objs, tag, views, res=620):
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    out = []
    for vn, (dirv, target, dist, lens) in views.items():
        d = Vector(dirv).normalized()
        cam = camera("pcam", Vector(target) + d * dist, target, lens=lens)
        p = os.path.join(SCRATCH, f"{tag}_{vn}.png")
        render_to(p, cam)
        bpy.data.objects.remove(cam)
        out.append(p)
    return out


def previews(parts, V):
    os.makedirs(SCRATCH, exist_ok=True)
    os.makedirs(DOCS, exist_ok=True)
    body, face = V["body"], V["face"]
    # put every part back on the body for the renders
    for world, slot, ob, light in parts:
        ob.location = BONE[slot]
    outfit_mats = ("outfit_felt",)
    felt_preview_materials(skip=("eye_black", "eye_shine", "outfit_brass", "outfit_glass", "outfit_lamp_glow",
                                 "outfit_lantern_glow"))
    preview_scene(world=(0.62, 0.5, 0.62), floor_color=(0.42, 0.56, 0.3), res=620)
    bpy.data.objects["preview_floor"].scale = (5, 5, 1)
    sc = bpy.context.scene
    sc.view_settings.exposure = -0.5
    for mn, s in (("outfit_lamp_glow", 3.0), ("outfit_lantern_glow", 3.0)):
        m = bpy.data.materials[mn]
        m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = s
    preview_lights()
    views = {"front": ((0.0, -1.0, 0.18), (0, 0, 0.62), 3.1, 50),
             "three_quarter": ((0.75, -0.85, 0.42), (0, 0, 0.62), 3.1, 50),
             "side": ((1.0, 0.12, 0.12), (0, 0, 0.62), 3.1, 50),
             "back": ((-0.55, 0.85, 0.5), (0, 0, 0.62), 3.1, 50),
             "game": ((0.3, -0.82, 0.62), (0, 0, 0.55), 5.5, 50)}
    shots = []
    worlds = ["none", "cloud", "crystal", "mushroom"]
    for w in worlds:
        for world, slot, ob, light in parts:
            ob.hide_render = world != w
        shots += render_views([body, face], w, views)
    contact_sheet(shots, os.path.join(PREVIEWS, "outfits_v5.png"), cols=len(views))
    jpg(os.path.join(PREVIEWS, "outfits_v5.png"), os.path.join(DOCS, "outfits_v5.jpg"))
    # close-ups of each outfit (the head and shoulders)
    close = {"cu_front": ((0.25, -1.0, 0.3), (0, 0, 0.78), 1.6, 50), "cu_side": ((1.0, -0.25, 0.35), (0, 0, 0.78), 1.6, 50),
             "cu_back": ((-0.6, 0.8, 0.45), (0, 0, 0.75), 1.6, 50)}
    shots = []
    for w in worlds[1:]:
        for world, slot, ob, light in parts:
            ob.hide_render = world != w
        shots += render_views([body, face], "close_" + w, close)
    contact_sheet(shots, os.path.join(PREVIEWS, "outfits_v5_close.png"), cols=len(close))
    jpg(os.path.join(PREVIEWS, "outfits_v5_close.png"), os.path.join(DOCS, "outfits_v5_close.jpg"))
    for world, slot, ob, light in parts:
        ob.location = (0, 0, 0)
        ob.hide_render = False


def jpg(src, dst):
    save_jpg(src, dst)


def main():
    ensure_dirs()
    reset()
    V = v5_model()
    M = make_materials()
    parts = build_all(M, V)
    report(parts)
    for world, slot, ob, light in parts:
        to_bone(ob, slot, world, light)
    if "--no-export" not in ARGS:
        export_glb(os.path.join(ASSETS, "outfits.glb"), [p[2] for p in parts], extra=dict(export_extras=True))
    if "--previews" in ARGS:
        previews(parts, V)


if __name__ == "__main__":
    main()
