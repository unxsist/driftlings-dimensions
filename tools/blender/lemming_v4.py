"""V4 "Crafted plush": V1's proportions, but fluffier, more detailed and more expressive.

  Blender -b --factory-startup -P tools/blender/lemming_v4.py -- [--previews] [--sheet] [--strip=walk]
          [--model-preview] [--no-export] [--no-anim] [--only=walk,idle] [--v4a] [--out=file.glb]
  (tools/blender/lemming.py -- --variant v4 delegates here.)
Writes apps/game/public/assets/lemming_v4.glb. Same armature (23 bones incl. `prop`), same clip names, in place.
The default is the "readable" V4 (bigger eyes, bolder brows/mouth, stronger expression shapes and posture so
emotion reads at ~100 px). --v4a rebuilds the first V4 look exactly, to tools/blender/build/lemming_v4a.glb.

What V4 adds on top of V1 (lemming_variants.V1 is the base design):
  * fluff: finer felt locks (two layers + fringe wisps), a curled cowlick, lumpy stuffed felt (low-frequency
    displacement before decimation), pillowed panels pinched at the seams, plumper mitten hands and feet.
  * craft: rolled cuffs at wrists and ankles, a rounded two-lobe collar, stitch grooves (centre front/back,
    sides, shoulders, collar edge, cuffs) plus real running-stitch dashes (tone-on-tone, part of the body
    mesh), soft felt blush patches, embroidered brows and satin-stitch eye highlights.
  * emotion: one rigid `face` mesh (child of the `head` bone) holding the button eyes, highlights, brows and
    mouth, with 10 shape keys (glTF morph targets):
      eye_blink eye_happy eye_wide  brow_worried brow_determined brow_raised
      mouth_smile mouth_oh mouth_line mouth_frown
    Every clip keys them; they export as a `weights` channel on the `face` node inside the same glTF
    animation as the bones (a KEY slot of the clip's action, pushed to an NLA track on the shape keys).
  * acting: gentler walk (4 identical stride cycles per clip so a blink can happen once in a while; one
    cycle is still 1 s, so the game's stride-matched timeScale is unchanged), head tilts and glances.
The eye_L / eye_R / mouth bones stay (same rig) but nothing is attached to them any more.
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
from common import (args, ensure_dirs, reset, ASSETS, PREVIEWS, metaball_mesh, mesh_object, apply_modifiers,
                    shade_smooth, join, pbr, set_point_colors, smoothstep, lerp, clamp, seg_dist, tri_count,
                    export_glb, clean_attrs, felt_preview_materials, preview_scene, camera, render_to,
                    contact_sheet, link)
import lemming as L                       # rig, pose baking and preview helpers (library import, no main())
import lemming_anims as LA
import lemming_variants as LV
import lemming_variant_model as VM
from lemming_variants import srgb, hairline

ARGS = args()
MORPHS = ["eye_blink", "eye_happy", "eye_wide", "brow_worried", "brow_determined", "brow_raised",
          "mouth_smile", "mouth_oh", "mouth_line", "mouth_frown"]
PART = dict(VM.PART_IDS, blush=12, stitch=13)
INV = {v: k for k, v in PART.items()}


def V(t):
    return Vector(t)


# ============================================================================================ design
def _v4_locks():
    """needle-felted hair: rows of short rounded tufts laid like shingles from the crown down, each tuft
    lifting off at its tip, so the silhouette is a soft layered mass of clumps rather than one cap.
    The front row (the fringe) sweeps to the lemming's right and has irregular lengths."""
    rnd = random.Random(41)
    hl = hairline(60, 86, 112)
    locks = []
    # (count, start fraction of the hairline angle, end fraction, extra deg at the end, width, thickness, lift)
    rows = [(7, 0.0, 0.36, 4, 0.04, 0.026, 0.028),
            (11, 0.22, 0.62, 2, 0.042, 0.025, 0.024),
            (15, 0.46, 0.85, 0, 0.04, 0.024, 0.02),
            (17, 0.68, 1.0, 2, 0.042, 0.023, 0.022)]
    for ri, (n, f0, f1, extra, w, th, lift) in enumerate(rows):
        off = (ri % 2) * 0.5 + 0.13 * ri
        hem = ri == len(rows) - 1
        for i in range(n):
            az = -180 + (i + off) * 360.0 / n + rnd.uniform(-4, 4)
            a = math.radians(az)
            h = hl(a)
            front = abs(az) < 66 and hem
            sw = -12 if front else rnd.uniform(-8, 8)
            p0 = max(6.0, h * f0 + (4 if ri == 0 else 0))
            p1 = h * f1 + extra + rnd.uniform(-2.5, 2.5) + (rnd.uniform(-3.0, 3.0) if front else 0)
            lt = lift * (0.55 if front else 1.0) * rnd.uniform(0.85, 1.2)
            path = [(az - sw * 0.2, p0, 0.002), (az + sw * 0.35, (p0 + p1) / 2, lift * 0.5), (az + sw, p1, lt)]
            if hem and not front:      # the hem tufts flick out
                path.append((az + sw * 1.1, p1 + 4, lt * 1.5))
            locks.append(dict(path=path, w=w * rnd.uniform(0.9, 1.1), th=th, soft=True))
    return locks


V4 = dict(LV.V1)
V4.update(
    key="v4",
    title="V4 Crafted plush",
    palette=dict(LV.V1["palette"], thread="#5b2b20", blush=(1.0, 0.66, 0.62)),
    eye_rough=0.3,                                        # satin button, not a glossy toy eye
    hand=[("ell", (0.241, -0.02, 0.262), (0.044, 0.051, 0.058), 2.0, "hand"),       # plump mitten
          ("ball", (0.214, -0.062, 0.282), 0.021, 2.0, "hand")],                     # thumb
    foot=[("ell", (0.07, -0.03, 0.045), (0.058, 0.084, 0.046), 2.0, "foot"),
          ("ell", (0.071, -0.07, 0.04), (0.054, 0.048, 0.04), 2.0, "foot")],
    face=dict(eye_x=0.084, eye_z=0.748, eye_rx=0.027, eye_rz=0.0295, eye_h=0.0125,
              hl=dict(c=(-0.36, 0.36), ang=128, n=3, gap=0.105, len=0.34, w=0.075),
              brow=dict(x=0.088, z=0.797, len=0.0165),
              mouth=dict(z=0.694, hw=0.018, curve=0.006, thick=0.0026),
              cheek=dict(x=0.121, z=0.704, r=0.03, amount=0.3), nose=None),
    hair=dict(LV.V1["hair"], locks=_v4_locks(), voxel=0.004, smooth=3, faces=1900,
              # cowlick: one lock rising from the whorl and curling forward over the crown, plus sprigs
              tuft=[dict(path=[(180, 11, 0.0), (176, 4, 0.04), (20, 4, 0.074), (6, 12, 0.086), (-10, 14, 0.07),
                               (-16, 9, 0.058)], w=0.028, th=0.017),
                    dict(path=[(180, 12, 0.0), (-145, 10, 0.03), (-112, 17, 0.044)], w=0.022, th=0.014),
                    dict(path=[(180, 12, 0.0), (145, 10, 0.028), (112, 17, 0.04)], w=0.022, th=0.014),
                    dict(path=[(180, 12, 0.0), (180, 18, 0.034), (170, 26, 0.046)], w=0.02, th=0.013)]),
    tris=dict(body=1650, head=600, hand=140, foot=140, tuft=260),
    lumps=dict(body=(0.003, 11.0, 0.0009, 34.0), head=(0.0012, 9.0, 0.0004, 30.0), limb=(0.0016, 16.0, 0.0005, 40.0)),
    seam_depth=0.0036,
    squash=0.5,
    walk=dict(LV.V1["walk"], duty=0.6, bob=0.0042, bob_lag=0.07, lift=0.03, heel=10, toe=14, lean=4, roll=1.7,
              sway=0.0045, yaw=4, chest_yaw=5, arm=12, arm_fwd=3, arm_lag=0.1, elbow=(14, 10), raise_=5, nod=1.1,
              head_lag=0.12),
    walk_cycles=4,
    readable=False,
)
# V4 as first shipped ("V4a", commit d9021c6): reproducible with --v4a. Every face number below is the original.
V4["face"].update(
    # eye morph shapes in eye radii: blink (lid-line band, down-curve), happy (arch lift, drop, band), wide
    eye_morph=dict(blink=(1.08, 0.2, 0.2, 0.13, 0.22), happy=(1.06, 0.18, 0.4, 0.15, 0.26), wide=(1.14, 0.04, 1.06)),
    brow_th=(0.0007, 0.0026),                     # stroke half-thickness: ends + middle
    brow_morph=dict(raised=(0.0095, 0.0022), worried=(0.0125, 0.0026, 0.0018),
                    determined=(0.0062, 0.0026, 0.0015, 0.0022, 1.15)),
    mouth_morph=dict(smile=(0.023, 0.0155, 0.0031), oh=(0.0105, 0.0125, 0.003), line=(0.0155, 0.0021),
                     frown=(0.0165, 0.0085, 0.0027, 0.0032)),
    blush_head=0.28,
)
V4A = V4
V4 = dict(V4A)
V4.update(
    key="v4",
    title="V4 Crafted plush (readable)",
    # darker embroidery thread: the brows and mouth have to read as strokes from 10 m away
    palette=dict(V4A["palette"], thread="#3b1a12", blush=(1.0, 0.6, 0.57)),
    face=dict(V4A["face"],
              # button eyes ~20% larger, a touch lower and wider apart (still satin, same highlight strands)
              eye_x=0.0915, eye_z=0.7405, eye_rx=0.0325, eye_rz=0.0355, eye_h=0.0142,
              eye_morph=dict(blink=(1.1, 0.2, 0.22, 0.2, 0.24),       # thicker closed-lid stroke
                             happy=(1.12, 0.32, 0.8, 0.25, 0.3),      # a proper ^ crescent
                             wide=(1.25, 0.1, 1.1)),
              # thicker, longer felt-stroke brows
              brow=dict(x=0.0935, z=0.791, len=0.0215), brow_th=(0.0018, 0.0048),
              brow_morph=dict(raised=(0.0135, 0.003), worried=(0.0175, 0.004, 0.0025),
                              determined=(0.012, 0.0065, 0.002, 0.0035, 1.2)),
              mouth=dict(z=0.6895, hw=0.0205, curve=0.0075, thick=0.0038),
              mouth_morph=dict(smile=(0.027, 0.0195, 0.0046), oh=(0.016, 0.02, 0.005),
                               line=(0.0205, 0.0036), frown=(0.0195, 0.0135, 0.0042, 0.0052)),
              cheek=dict(x=0.1265, z=0.6995, r=0.033, amount=0.3), blush_head=0.38),
    eye_rough=0.42,         # larger eyes, so a little more satin (less of a glossy toy-eye hotspot)
    readable=True,          # stronger per-clip expression weights and body acting (see face_for / body_extra)
)


# ============================================================================================ shells
def felt_remesh(ob, voxel, smooth, factor=0.6, disp=None):
    """voxel remesh -> optional displacement along the normals (lumps, seam grooves) -> smooth. Displacing
    before the smooth lets the smooth untangle any fold the displacement makes inside narrow creases."""
    m = ob.modifiers.new("remesh", 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    m.adaptivity = 0.0
    apply_modifiers(ob)
    if disp:
        displace(ob, disp)
    if smooth:
        s = ob.modifiers.new("smooth", 'SMOOTH')
        s.factor = factor
        s.iterations = smooth
        apply_modifiers(ob)
    return ob


def displace(ob, fn):
    """move every vertex along its normal by fn(co, n)."""
    me = ob.data
    data = [(v.co.copy(), v.normal.copy()) for v in me.vertices]
    for v, (co, n) in zip(me.vertices, data):
        v.co = co + n * fn(co, n)
    me.update()


def decimate(ob, faces, protect=None, strength=0.03):
    """collapse-decimate to ~faces triangles, then collapse any face that folded over against the full-res
    surface (a folded face in a crease between felt tufts renders as a see-through hole).
    protect(co) -> 0..1 keeps more triangles where it is 1 (the face region of the head). The decimate
    vertex-group weights act almost as locks, so they are scaled by `strength` (0.03 ~ 2.5x the density)."""
    n = tri_count([ob])
    if not faces or n <= faces:
        shade_smooth(ob)
        return ob
    hi = bvh_of(ob)
    m = ob.modifiers.new("dec", 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = faces / n
    m.use_collapse_triangulate = True
    if protect:
        vg = ob.vertex_groups.new(name="_keep")
        for v in ob.data.vertices:
            vg.add([v.index], clamp(protect(v.co)) * strength, 'REPLACE')
        m.vertex_group = vg.name
        m.invert_vertex_group = True
        m.vertex_group_factor = 1.0
    apply_modifiers(ob)
    for vg in list(ob.vertex_groups):
        ob.vertex_groups.remove(vg)
    for _ in range(6):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.normal_update()
        bad = [f for f in bm.faces if hi.find_nearest(f.calc_center_median())[1].dot(f.normal) < 0.0]
        if not bad:
            bm.free()
            break
        edges = {min(f.edges, key=lambda e: e.calc_length()) for f in bad}
        bmesh.ops.collapse(bm, edges=list(edges), uvs=False)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.update()
    shade_smooth(ob)
    return ob


def lumps(spec, seed):
    """soft stuffing lumps: two octaves of Perlin noise (amplitude, frequency)."""
    a0, f0, a1, f1 = spec
    o = Vector((seed * 1.37, seed * 2.71, seed * 0.53))

    def f(co, n=None):
        return a0 * noise.noise(co * f0 + o) + a1 * noise.noise(co * f1 + o * 1.9)
    return f


def mb(name, els, res):
    return mesh_object(name, metaball_mesh(name, [VM.to_mb(e) for e in els], resolution=res))


def bvh_of(ob):
    return VM.bvh_of(ob)


def ring_shell(name, samples):
    """closed shell from a grid samples[i][j] = (top, bottom) points, i periodic (around), j open."""
    bm = bmesh.new()
    NI, NJ = len(samples), len(samples[0])
    top = [[bm.verts.new(samples[i][j][0]) for j in range(NJ)] for i in range(NI)]
    bot = [[bm.verts.new(samples[i][j][1]) for j in range(NJ)] for i in range(NI)]
    for i in range(NI):
        i2 = (i + 1) % NI
        for j in range(NJ - 1):
            bm.faces.new((top[i][j], top[i][j + 1], top[i2][j + 1], top[i2][j]))
            bm.faces.new((bot[i][j], bot[i2][j], bot[i2][j + 1], bot[i][j + 1]))
        bm.faces.new((top[i][0], top[i2][0], bot[i2][0], bot[i][0]))
        bm.faces.new((top[i][-1], bot[i][-1], bot[i2][-1], top[i2][-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return mesh_object(name, me)


def collar_width(phi):
    """peter-pan collar: two rounded lobes over the chest meeting in a notch at the centre front."""
    a = abs(math.degrees(math.atan2(math.sin(phi), math.cos(phi))))
    lobe = math.sin(math.pi * clamp(a / 64.0)) ** 0.7 if a < 64 else 0.0
    notch = 1.0 - smoothstep(0.0, 14.0, a)
    return 0.022 + 0.03 * lobe - 0.016 * notch


def build_collar(bbvh, G):
    """a felt collar lying on the shoulders (unioned into the body, so it reads as a raised panel)."""
    NI, NJ = 72, 7
    c = Vector((0.0, 0.004, 0.0))
    samples, edge, stitch = [], [], []
    for i in range(NI):
        phi = 2 * math.pi * i / NI
        d = Vector((math.sin(phi), -math.cos(phi), 0.0))
        W = collar_width(phi)
        row = []
        for j in range(NJ):
            s = j / (NJ - 1)
            r = 0.05 + s * W
            hit = bbvh.ray_cast(c + d * r + Vector((0, 0, 0.8)), Vector((0, 0, -1)))
            p, n = hit[0], hit[1]
            e = clamp((s - 0.78) / 0.22)
            t = 0.0095 * math.sqrt(max(0.0, 1.0 - e * e)) + 0.001
            row.append((p + n * t, p - n * 0.006))
            if j == NJ - 1:
                edge.append(p.copy())
        samples.append(row)
    G["collar_edge"] = edge
    ob = ring_shell("collar", samples)
    return ob


def torus(name, centre, axis, R, r, nu=24, nv=10):
    axis = Vector(axis).normalized()
    u = axis.orthogonal().normalized()
    w = axis.cross(u)
    bm = bmesh.new()
    rings = []
    for i in range(nu):
        a = 2 * math.pi * i / nu
        radial = u * math.cos(a) + w * math.sin(a)
        rings.append([bm.verts.new(V(centre) + radial * (R + r * math.cos(2 * math.pi * j / nv)) +
                                   axis * (r * math.sin(2 * math.pi * j / nv))) for j in range(nv)])
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((rings[i][j], rings[(i + 1) % nu][j], rings[(i + 1) % nu][(j + 1) % nv], rings[i][(j + 1) % nv]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return mesh_object(name, me)


def cuff_specs(C):
    """rolled cuffs: (centre, axis toward the hand/foot, major R, minor r) per side."""
    out = []
    for sd in ("L", "R"):
        el, wr = VM.joint(C, "elbow", sd), VM.joint(C, "wrist", sd)
        ax = (wr - el).normalized()
        out.append(("wrist", sd, el + (wr - el) * 0.84, ax, 0.04, 0.0105))
        hp, an = VM.joint(C, "hip", sd), VM.joint(C, "ankle", sd)
        ax = (an - hp).normalized()
        out.append(("ankle", sd, hp + (an - hp) * 0.855, ax, 0.052, 0.0105))
    return out


def body_seam(C, G, co, groove=False):
    """0..1 stitch-seam strength on the suit at co (drives the groove and COLOR_0.a). groove=True: the wider,
    softer pinch used to displace the surface, so the panels between the seams pillow out."""
    if groove:
        return math.sqrt(_seam(C, G, co, 1.9))
    return _seam(C, G, co, 1.0)


def _seam(C, G, co, wf):
    chain = C["joints"]["chain"]
    s = 0.0
    # side seams (the y = 0 plane) down the torso and legs
    if chain[0] - 0.2 < co.z < chain[3]:
        s = max(s, (1.0 - smoothstep(0.002, 0.012 * wf, abs(co.y - 0.004))) *
                (1.0 - smoothstep(0.1, 0.2, abs(co.x) - 0.08)))
    # centre front / back
    if 0.25 < co.z < 0.575:
        s = max(s, (1.0 - smoothstep(0.002, 0.011 * wf, abs(co.x))) * smoothstep(0.25, 0.3, co.z))
    # shoulder rings
    for (c, ax) in G["shoulders"]:
        if (co - c).length < 0.08:
            s = max(s, 1.0 - smoothstep(0.002, 0.012 * wf, abs((co - c).dot(ax))))
    # collar edge
    if co.z > 0.46:
        d = min((co - p).length for p in G["collar_edge"])
        s = max(s, 1.0 - smoothstep(0.002, 0.011 * wf, d))
    # cuff joins (the sleeve side of each rolled cuff)
    for (kind, sd, c, ax, R, r) in G["cuffs"]:
        q = co - (c - ax * r * 0.9)
        h = q.dot(ax)
        rad = (q - ax * h).length
        if rad < R + 0.03:
            s = max(s, (1.0 - smoothstep(0.002, 0.01 * wf, abs(h))) * (1.0 - smoothstep(R, R + 0.03, rad)))
    return s


def build_shells(C, G):
    sh = {}
    arms, legs = VM.sides(C["arm"]), VM.sides(C["leg"])
    T, LU = C["tris"], C["lumps"]
    body = mb("body", C["torso"] + arms["L"] + arms["R"] + legs["L"] + legs["R"], 0.006)
    bbvh = bvh_of(body)
    collar = build_collar(bbvh, G)
    G["cuffs"] = cuff_specs(C)
    extras = [collar] + [torus("cuff", c, ax, R, r) for (_k, _s, c, ax, R, r) in G["cuffs"]]
    G["shoulders"] = []
    for sd in ("L", "R"):
        a, b = VM.joint(C, "shoulder", sd), VM.joint(C, "elbow", sd)
        G["shoulders"].append((a + (b - a) * 0.14, (b - a).normalized()))
    body = join([body] + extras, "body")
    lb = lumps(LU["body"], 1)
    felt_remesh(body, 0.005, 3, disp=lambda co, n: lb(co) - C["seam_depth"] * body_seam(C, G, co, groove=True))
    G["body_hi"] = bvh_of(body)
    sh["body"] = decimate(body, T["body"])
    hands, feet = VM.sides(C["hand"]), VM.sides(C["foot"])
    for sd in ("L", "R"):
        for kind, els, res, vox in (("hand", hands[sd], 0.004, 0.0035), ("foot", feet[sd], 0.005, 0.004)):
            ll = lumps(LU["limb"], 3 if kind == "hand" else 5)
            ob = felt_remesh(mb(kind + "_" + sd, els, res), vox, 3, disp=lambda co, n: ll(co))
            if kind == "foot":        # keep the soles flat on the ground
                for v in ob.data.vertices:
                    v.co.z = max(v.co.z, 0.0)
            sh[kind + "_" + sd] = decimate(ob, T[kind])
    lh = lumps(LU["head"], 7)
    hc = V(C["head_c"])

    def head_lump(co, n):
        face = smoothstep(-0.05, -0.12, co.y - hc.y) * (1.0 - smoothstep(0.84, 0.88, co.z))
        return lh(co) * (1.0 - 0.7 * face)
    head = felt_remesh(mb("head", C["head"], 0.007), 0.0045, 4, disp=head_lump)
    sh["head"] = head                     # decimated after the hair is built (see cull_head)
    return sh


def cull_head(head, C):
    """drop head faces buried under the hair cap (the hair is a closed shell on the same bone), then decimate."""
    hc = V(C["head_c"])
    cap = C["hair"]["cap"]
    bm = bmesh.new()
    bm.from_mesh(head.data)
    buried = set()
    for v in bm.verts:
        d = v.co - hc
        pol = math.degrees(math.acos(clamp(d.z / max(d.length, 1e-6), -1, 1)))
        az = math.atan2(d.x, -d.y)
        if pol < cap(az) - 11.0:
            buried.add(v)
    faces = [f for f in bm.faces if all(v in buried for v in f.verts)]
    bmesh.ops.delete(bm, geom=faces, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(head.data)
    bm.free()
    def face_region(co):          # keep the face dense: features and blush sit on it
        d = co - hc
        return smoothstep(0.02, 0.1, -d.y) * (1.0 - smoothstep(0.07, 0.12, d.z))
    return decimate(head, C["tris"]["head"], protect=face_region, strength=0.03)


# ============================================================================================ hair
def build_hair(C, hbvh):
    H = C["hair"]
    hc = V(C["head_c"])
    objs = [VM.hair_cap(hbvh, hc, H["cap"], H["cap_thick"], H.get("cap_lumps"))]
    for i, spec in enumerate(H["locks"]):
        objs.append(VM.lock_mesh(hbvh, hc, spec, "lock%d" % i, seg=20, ring=10))
    hair = join(objs, "hair")
    lh = lumps((0.0012, 26.0, 0.0005, 60.0), 11)
    # morphological closing (grow, re-voxelise, shrink back): fills the narrow dark pockets under the
    # lifted tuft tips, which otherwise read as holes, while keeping the tufts' outer shape
    cl = H.get("closing", 0.0045)
    felt_remesh(hair, H["voxel"], 0, disp=lambda co, n: cl)
    felt_remesh(hair, H["voxel"], H["smooth"], 0.5, disp=lambda co, n: lh(co) - cl)
    hair = decimate(hair, H["faces"])
    tl = [VM.lock_mesh(hbvh, hc, spec, "tlock%d" % i, seg=18, ring=10) for i, spec in enumerate(H["tuft"])]
    tuft = felt_remesh(join(tl, "tuft"), 0.0032, 2, 0.5)
    tuft = decimate(tuft, C["tris"]["tuft"])
    return hair, tuft


# ============================================================================================ face
class FaceProj:
    """projects face-plane coordinates (x, z) onto the smooth (pre-decimation) head along +Y."""

    def __init__(self, bvh):
        self.bvh = bvh
        self.cache = {}

    def __call__(self, x, z, h=0.0):
        k = (round(x, 6), round(z, 6))
        if k not in self.cache:
            hit = self.bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)))
            n = hit[1]
            # a slightly smoothed normal (neighbour rays) so small lumps don't wobble the features
            acc = Vector(n)
            for dx, dz in ((0.004, 0), (-0.004, 0), (0, 0.004), (0, -0.004)):
                h2 = self.bvh.ray_cast(Vector((x + dx, -1.0, z + dz)), Vector((0, 1, 0)))
                if h2[0] is not None:
                    acc += h2[1]
            self.cache[k] = (hit[0], acc.normalized())
        p, n = self.cache[k]
        return p + n * h


class FaceMesh:
    """vertices are functions of the shape key -> one basis + one target per morph."""

    def __init__(self):
        self.pos = []      # list of {key: Vector}
        self.faces = []    # (idx tuple, material index)

    def vert(self, fn):
        self.pos.append({k: fn(k) for k in ["basis"] + MORPHS})
        return len(self.pos) - 1

    def grid(self, rows, mat, wrap=False):
        R, Cn = len(rows), len(rows[0])
        for i in range(R - 1):
            for j in range(Cn - (0 if wrap else 1)):
                j2 = (j + 1) % Cn
                self.faces.append(((rows[i][j], rows[i + 1][j], rows[i + 1][j2], rows[i][j2]), mat))


EYE_BLACK, EYE_SHINE, THREAD = 0, 1, 2


def eye_map(key, a, b, EM):
    """disc coords (a, b) (unit disc, a = +X) -> (x scale, z scale, height scale) in eye radii.
    EM = face["eye_morph"]: blink/happy (x scale, drop, arch, band, height), wide (scale, lift, height)."""
    if key == "eye_blink":      # closed, gently down-curved stitched lid line
        sx, z0, cv, band, hs = EM["blink"]
        return a * sx, (-z0 - cv * (1 - a * a)) + b * band, hs
    if key == "eye_happy":      # ^ ^ happy squint
        sx, z0, cv, band, hs = EM["happy"]
        return a * sx, (-z0 + cv * (1 - a * a)) + b * band, hs
    if key == "eye_wide":
        sc, up, hs = EM["wide"]
        return a * sc, b * sc + up, hs
    return a, b, 1.0


def build_eye(fm, proj, F, side):
    s = 1 if side == "L" else -1
    ex, ez, rx, rz, H = F["eye_x"] * s, F["eye_z"], F["eye_rx"], F["eye_rz"], F["eye_h"]

    def dome(key, a, b, rim=False, extra=0.0, hide=False):
        X, Z, hs = eye_map(key, a, b, F["eye_morph"])
        rho2 = min(1.0, a * a + b * b)
        h = -0.0012 if rim else H * hs * (1.0 - rho2) ** 0.55
        if hide:
            h = max(-0.001, h - 0.0016)
        return proj(ex + X * rx, ez + Z * rz, h + extra)
    rings = [0.0, 0.32, 0.58, 0.78, 0.92, 1.0]
    NS = 16
    centre = fm.vert(lambda k: dome(k, 0.0, 0.0))
    rows = []
    for rr in rings[1:]:
        row = []
        for j in range(NS):
            t = 2 * math.pi * j / NS
            a, b = rr * math.cos(t), rr * math.sin(t)
            row.append(fm.vert(lambda k, a=a, b=b, rim=(rr == 1.0): dome(k, a, b, rim)))
        rows.append(row)
    for j in range(NS):
        fm.faces.append(((centre, rows[0][j], rows[0][(j + 1) % NS]), EYE_BLACK))
    fm.grid(rows, EYE_BLACK, wrap=True)
    # embroidered highlight: a few short parallel satin strands, upper left (same on both eyes)
    Hh = F["hl"]
    ang = math.radians(Hh["ang"])
    du, dv = Vector((math.cos(ang), math.sin(ang))), Vector((-math.sin(ang), math.cos(ang)))
    c0 = Vector(Hh["c"])
    for k in range(Hh["n"]):
        off = (k - (Hh["n"] - 1) / 2) * Hh["gap"]
        ln = Hh["len"] * (1.0 - 0.25 * abs(off) / max(Hh["gap"], 1e-6))
        grid = []
        for t in (-1.0, 0.0, 1.0):
            row = []
            for u in (-1.0, -0.5, 0.0, 0.5, 1.0):
                p2 = c0 + du * (u * ln / 2) + dv * (off + t * Hh["w"] / 2)
                bulge = 0.0009 * (1 - t * t) * (1 - u ** 4) + 0.0003

                def fn(key, p2=p2, bulge=bulge):
                    hide = key in ("eye_blink", "eye_happy")
                    return dome(key, p2.x, p2.y, extra=0.0 if hide else bulge, hide=hide)
                row.append(fm.vert(fn))
            grid.append(row)
        fm.grid(grid, EYE_SHINE)
    return proj(ex, ez, -0.004)


def build_brow(fm, proj, F, side):
    s = 1 if side == "L" else -1
    B = F["brow"]
    NU, NV = 9, 3

    def fn(key, u, v):                 # u: -1 inner .. +1 outer, v: -1 bottom .. +1 top
        x = s * (B["x"] + u * B["len"])
        z = B["z"] + 0.003 * (1 - u * u) - 0.0012 * u
        th = F["brow_th"][0] + F["brow_th"][1] * (1 - u * u) ** 0.6
        inner, outer = (1 - u) / 2, (1 + u) / 2
        BM = F["brow_morph"]
        if key == "brow_raised":
            up, arch = BM["raised"]
            z += up + arch * (1 - u * u)
        elif key == "brow_worried":
            up, down, pinch = BM["worried"]
            z += up * inner - down * outer
            x -= s * pinch * inner
        elif key == "brow_determined":
            down, up, sag, pinch, thk = BM["determined"]
            z += -down * inner + up * outer - sag * (1 - u * u)
            x -= s * pinch * inner
            th *= thk
        h = 0.0003 + 0.0011 * (1 - v * v) ** 0.5
        return proj(x, z + v * th, h)
    rows = [[fm.vert(lambda k, u=-1 + 2 * i / (NU - 1), v=v: fn(k, u, v)) for i in range(NU)]
            for v in (-1.0, 0.0, 1.0)]
    if s < 0:
        rows = rows[::-1]
    fm.grid(rows, THREAD)


def mouth_params(key, M, MM):
    """(half width, curve, half thickness, z offset, relief scale) of the mouth stroke for a shape key."""
    W, c, Hh, dz, hp = M["hw"], M["curve"], M["thick"], 0.0, 1.0
    if key == "mouth_smile":
        W, c, Hh = MM["smile"]
    elif key == "mouth_oh":
        W, Hh, drop = MM["oh"]
        c, dz, hp = 0.0, -drop, 0.6
    elif key == "mouth_line":
        W, Hh = MM["line"]
        c = 0.0
    elif key == "mouth_frown":
        W, c, Hh, dz = MM["frown"]
        c = -c
    return W, c, Hh, dz, hp


def build_mouth(fm, proj, F):
    M = F["mouth"]
    NU, NV = 13, 5

    def fn(key, u, v):
        W, c, Hh, dz, hp = mouth_params(key, M, F["mouth_morph"])
        x = u * W
        z = M["z"] + dz + c * u * u + v * Hh * math.sqrt(max(0.0, 1.0 - (0.97 * u) ** 2))
        h = 0.00035 + 0.0011 * hp * (1 - v * v) ** 0.5
        return proj(x, z, h)
    us = [-math.cos(math.pi * i / (NU - 1)) for i in range(NU)]     # denser at the corners
    rows = [[fm.vert(lambda k, u=u, v=v: fn(k, u, v)) for u in us] for v in (-1.0, -0.5, 0.0, 0.5, 1.0)]
    fm.grid(rows, THREAD)
    return proj(0.0, M["z"] + M["curve"] * 0.4, 0.0)


def build_face(hbvh, C):
    """one rigid mesh with the eyes, highlights, brows and mouth + all expression shape keys."""
    F = C["face"]
    P = C["palette"]
    proj = FaceProj(hbvh)
    fm = FaceMesh()
    anchors = {}
    for sd in ("L", "R"):
        anchors["eye_" + sd] = build_eye(fm, proj, F, sd)
        build_brow(fm, proj, F, sd)
    anchors["mouth"] = build_mouth(fm, proj, F)
    me = bpy.data.meshes.new("face")
    me.from_pydata([p["basis"] for p in fm.pos], [], [f for f, _ in fm.faces])
    for m in (bpy.data.materials.get("eye_black") or pbr("eye_black", srgb(P["eye"]), rough=C["eye_rough"]),
              bpy.data.materials.get("eye_shine") or pbr("eye_shine", srgb("#fbf6ea"), rough=0.55,
                                                         emissive=(0.35, 0.34, 0.32)),
              bpy.data.materials.get("thread") or pbr("thread", srgb(P["thread"]), rough=0.85)):
        me.materials.append(m)
    for poly, (_f, mi) in zip(me.polygons, fm.faces):
        poly.material_index = mi
    me.update()
    ob = mesh_object("face", me)
    # face normals: every face must point toward -Y (out of the head)
    bm = bmesh.new()
    bm.from_mesh(me)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    bm.to_mesh(me)
    bm.free()
    shade_smooth(ob)
    ob.shape_key_add(name="Basis", from_mix=False)
    for k in MORPHS:
        kb = ob.shape_key_add(name=k, from_mix=False)
        kb.value = 0.0                    # Blender 5 creates keys at 1.0
        kb.slider_min, kb.slider_max = 0.0, 1.0
        for i, p in enumerate(fm.pos):
            kb.data[i].co = p[k]
    ob.data.shape_keys.use_relative = True
    return ob, anchors


# ============================================================================================ extra details
def blush_patch(proj, F, side):
    ch = F["cheek"]
    s = 1 if side == "L" else -1
    bm = bmesh.new()
    NS = 12
    rings = [0.0, 0.45, 1.0]
    vs = []
    for rr in rings:
        if rr == 0:
            vs.append([bm.verts.new(proj(ch["x"] * s, ch["z"], 0.0007))])
            continue
        vs.append([bm.verts.new(proj(ch["x"] * s + rr * ch["r"] * 1.15 * math.cos(2 * math.pi * j / NS),
                                     ch["z"] + rr * ch["r"] * 0.85 * math.sin(2 * math.pi * j / NS),
                                     0.0007 - 0.0017 * rr ** 4)) for j in range(NS)])
    for j in range(NS):
        bm.faces.new((vs[0][0], vs[1][j], vs[1][(j + 1) % NS]))
    for r in range(1, len(rings) - 1):
        for j in range(NS):
            j2 = (j + 1) % NS
            bm.faces.new((vs[r][j], vs[r + 1][j], vs[r + 1][j2], vs[r][j2]))
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    me = bpy.data.meshes.new("blush_" + side)
    bm.to_mesh(me)
    bm.free()
    return mesh_object("blush_" + side, me)


def stitches(body_ob, C, G):
    """tone-on-tone running stitches: small raised dashes (5 verts / 4 tris each) along the seams."""
    bvh = bvh_of(body_ob)
    pts = []           # (point, tangent)
    # collar topstitch, front half
    edge = G["collar_edge"]
    n = len(edge)
    for i in range(n):
        phi = 2 * math.pi * i / n
        a = math.degrees(math.atan2(math.sin(phi), math.cos(phi)))
        if abs(a) > 70 or abs(a) < 8:
            continue
        pts.append(("collar", i))
    out = []
    ring_c = Vector((0.0, 0.004, 0.0))
    step = 0
    last = None
    for _k, i in pts:
        p = edge[i]
        inward = (Vector((ring_c.x, ring_c.y, p.z)) - p)
        inward.z = 0
        q = p + inward.normalized() * 0.008 + Vector((0, 0, 0.004))
        if last is not None and (q - last).length < 0.012:
            continue
        t = (edge[(i + 1) % n] - edge[i - 1]).normalized()
        out.append((q, t))
        last = q
    # centre front seam
    z = 0.545
    while z > 0.29:
        out.append((Vector((0.0, -0.5, z)), Vector((0, 0, 1))))
        z -= 0.0125
    # wrist cuffs (sleeve side)
    for (kind, sd, c, ax, R, r) in G["cuffs"]:
        if kind != "wrist":
            continue
        u = ax.orthogonal().normalized()
        w = ax.cross(u)
        cc = c - ax * (r * 1.7)
        for j in range(18):
            a = 2 * math.pi * j / 18
            rad = u * math.cos(a) + w * math.sin(a)
            out.append((cc + rad * 0.05, (u * -math.sin(a) + w * math.cos(a))))
    bm = bmesh.new()
    cnt = 0
    for (q, t) in out:
        # snap onto the final suit surface
        if q.y < -0.4:       # centre front: cast along +Y
            hit = bvh.ray_cast(Vector((0.0, -1.0, q.z)), Vector((0, 1, 0)))
            if hit[0] is None:
                continue
            p, nrm = hit[0], hit[1]
        else:
            loc = bvh.find_nearest(q, 0.08)
            if loc[0] is None:
                continue
            p, nrm = loc[0], loc[1]
        t = (t - nrm * t.dot(nrm)).normalized()
        b = nrm.cross(t)
        Lh, Wh, Hh = 0.0034, 0.0012, 0.0012
        A = bm.verts.new(p + t * Lh - nrm * 0.0004)
        B = bm.verts.new(p - t * Lh - nrm * 0.0004)
        S1 = bm.verts.new(p + b * Wh + nrm * 0.0002)
        S2 = bm.verts.new(p - b * Wh + nrm * 0.0002)
        Cc = bm.verts.new(p + nrm * Hh)
        for f in ((A, S1, Cc), (S1, B, Cc), (B, S2, Cc), (S2, A, Cc)):
            face = bm.faces.new(f)
            if face.normal.dot(nrm) < 0:
                face.normal_flip()
        cnt += 1
    me = bpy.data.meshes.new("stitches")
    bm.to_mesh(me)
    bm.free()
    print("STITCHES", cnt)
    return mesh_object("stitches", me)


# ============================================================================================ model
def build_model(C):
    P = C["palette"]
    G = {}
    mb_, mg, mp = pbr("felt_blue", srgb(P["blue"])), pbr("felt_green", srgb(P["green"])), pbr("felt_peach", srgb(P["peach"]))
    sh = build_shells(C, G)
    hbvh = bvh_of(sh["head"])                 # smooth, full-res head: hair and face features are built on it
    sh["hair"], sh["tuft"] = build_hair(C, hbvh)
    face, anchors = build_face(hbvh, C)
    proj = FaceProj(hbvh)
    sh["blush"] = join([blush_patch(proj, C["face"], "L"), blush_patch(proj, C["face"], "R")], "blush")
    sh["head"] = cull_head(sh["head"], C)
    sh["stitch"] = stitches(sh["body"], C, G)
    mats = {"body": mb_, "foot_L": mb_, "foot_R": mb_, "hand_L": mp, "hand_R": mp, "head": mp, "hair": mg,
            "tuft": mg, "blush": mp, "stitch": mb_}
    for k, ob in sh.items():
        ob.data.materials.clear()
        ob.data.materials.append(mats[k])
        a = ob.data.attributes.new("part", 'INT', 'POINT')
        for i in range(len(ob.data.vertices)):
            a.data[i].value = PART[k]
    bvhs = {k: bvh_of(ob) for k, ob in sh.items() if k not in ("blush", "stitch")}
    order = ["body", "foot_L", "foot_R", "hand_L", "hand_R", "head", "blush", "hair", "tuft", "stitch"]
    for k in order:
        print("PART", k, tri_count([sh[k]]))
    body = join([sh[k] for k in order], "lemming")
    bake_colors(body, bvhs, C, G)
    return body, face, anchors


def bake_colors(ob, bvhs, C, G):
    me = ob.data
    part = me.attributes["part"]
    P, F, H, col = C["palette"], C["face"], C["hair"], C["colors"]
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
    blush = P["blush"]
    ch = F["cheek"]
    top = max(v.co.z for v in me.vertices if part.data[v.index].value == PART["hair"])
    tb = V(H["tuft_bone"][0])
    collar_pts = G["collar_edge"]

    def in_collar(co):
        if co.z < 0.47:
            return 0.0
        r = math.hypot(co.x, co.y - 0.004)
        phi = math.atan2(co.x, -(co.y - 0.004))
        W = collar_width(phi)
        return 1.0 - smoothstep(0.05 + W - 0.004, 0.05 + W + 0.002, r)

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
        seam = 0.0
        if name.startswith("foot"):
            r, g, b = col["foot"]
        if name == "body":
            fr = VM.group_fractions(C, co)
            lg = fr.get("leg_L", 0) + fr.get("leg_R", 0)
            r, g, b = lerp(1, col["leg"][0], lg), lerp(1, col["leg"][1], lg), lerp(1, col["leg"][2], lg)
            k = in_collar(co)
            for (_kind, _sd, c, ax, R, rr) in G["cuffs"]:
                q = co - c
                hh = q.dot(ax)
                k = max(k, (1 - smoothstep(rr * 0.8, rr * 1.6, abs(hh))) *
                        (1 - smoothstep(R + rr * 0.2, R + rr * 2.5, (q - ax * hh).length) * 0) *
                        smoothstep(R - rr * 1.5, R - rr * 0.2, (q - ax * hh).length))
            r, g, b = lerp(r, 0.82, k), lerp(g, 0.86, k), lerp(b, 0.95, k)
            seam = body_seam(C, G, co)
        if name == "stitch":
            r, g, b = 0.62, 0.66, 0.8
            seam = 1.0
            ao = max(ao, 0.8)
        if name == "head":
            for s in (1, -1):
                c = Vector((ch["x"] * s, 0, ch["z"]))
                d = math.hypot(co.x - c.x, co.z - c.z)
                w = (1.0 - smoothstep(ch["r"] * 0.6, ch["r"] * 2.2, d)) * F["blush_head"] * (co.y < 0)
                r, g, b = lerp(r, blush[0], w), lerp(g, blush[1], w), lerp(b, blush[2], w)
        if name == "blush":
            best = 1e9
            for s in (1, -1):
                best = min(best, math.hypot((co.x - ch["x"] * s) / 1.15, (co.z - ch["z"]) / 0.85) / ch["r"])
            w = (1.0 - smoothstep(0.1, 1.0, best)) * 0.85 + 0.28 * (1 - smoothstep(0.9, 1.0, best))
            r, g, b = lerp(1, blush[0], w), lerp(1, blush[1], w), lerp(1, blush[2], w)
            ao = max(ao, 0.9)
        if name == "hair":
            t = smoothstep(top - 0.12, top - 0.01, co.z)
            lo, hi = H["tint"]
            r = g = lerp(lo, hi, t)
            b = lerp(lo, hi * 0.96, t)
        if name == "tuft":
            t = smoothstep(0.01, 0.08, (co - tb).length)
            lo, hi = H["tint"]
            r, g, b = lerp(lo, hi * 1.05, t), lerp(lo, hi * 1.04, t), lerp(lo * 0.95, hi, t)
        if name not in ("stitch", "blush"):
            for k, bv in bvhs.items():
                if k == name or name == "tuft" or k == "tuft" or {name, k} <= {"hair", "tuft"}:
                    continue
                loc = bv.find_nearest(co, 0.04)
                if loc[0] is not None:
                    seam = max(seam, 1.0 - smoothstep(0.004, 0.022, loc[3]))
        if name == "hair":
            loc = bvhs["head"].find_nearest(co, 0.05)
            if loc[0] is not None and loc[3] < 0.01:
                seam = max(seam, 0.8)
        # seams read in the rgb too (the in-game felt shader ignores COLOR_0.a): a soft darker pinch
        dk = 1.0 - 0.14 * seam if name == "body" else 1.0
        return (r * ao * dk, g * ao * dk, b * ao * dk, seam)

    set_point_colors(ob, colf, "COLOR_0")


def skin(body, arm, C):
    """VM.skin with the V4 parts mapped onto the V1 ones (blush -> head, stitches -> body)."""
    part = body.data.attributes["part"]
    for d in part.data:
        if d.value == PART["blush"]:
            d.value = PART["head"]
        elif d.value == PART["stitch"]:
            d.value = PART["body"]
    VM.skin(body, arm, C)


def rig_table(C, anchors):
    """VM.rig_joints with explicit eye / mouth anchor positions (same bones, names and hierarchy)."""
    class _E:
        def __init__(self, name, p):
            self.name = name
            self.matrix_world = Matrix.Translation(p)

    class _M:
        def __init__(self, p):
            self.data = type("D", (), {"vertices": [type("Vt", (), {"co": p})()]})()
    eyes = [_E("eye_L", anchors["eye_L"]), _E("eye_R", anchors["eye_R"])]
    return VM.rig_joints(C, eyes, _M(anchors["mouth"]))


# ============================================================================================ animation
FACE_BONES = ("eye_L", "eye_R", "mouth")


def Z():
    return dict.fromkeys(MORPHS, 0.0)


def bump(ph, c, w):
    return LA.bump(ph, c, w)


def blinks(ph, cs, w=0.035):
    return max([bump(ph, c, w) for c in cs] + [0.0])


def tr(ph, keys):
    return LA.track(ph, keys)


def face_for(name, ph):
    """expression weights per clip (ph 0..1 over the clip)."""
    f = Z()
    if name == "walk":                               # calm and content, the odd blink, a little glance
        f["mouth_smile"] = 0.32
        f["eye_happy"] = 0.05
        f["eye_blink"] = blinks(ph, [0.61], 0.03)
        f["brow_raised"] = 0.25 * bump(ph, 0.32, 0.1)
    elif name == "idle":
        f["mouth_smile"] = 0.25 + 0.05 * LA.sn(ph)
        f["eye_blink"] = blinks(ph, [0.68], 0.04)
        f["brow_raised"] = 0.12 + 0.1 * bump(ph, 0.3, 0.2)
    elif name == "idle_look":                        # curious glances
        look = tr(ph, [(0, 0), (0.12, 0), (0.22, 1), (0.42, 1), (0.5, 0.3), (0.56, 1), (0.76, 1), (0.9, 0), (1, 0)])
        f["brow_raised"] = 0.45 * look
        f["mouth_smile"] = 0.2 + 0.1 * look
        f["mouth_oh"] = 0.12 * bump(ph, 0.24, 0.06)
        f["eye_blink"] = blinks(ph, [0.16, 0.5, 0.93], 0.03)
    elif name == "idle_yawn":
        e = tr(ph, [(0, 0), (0.12, 0), (0.35, 1), (0.6, 1), (0.8, 0), (1, 0)])
        f["eye_blink"] = tr(ph, [(0, 0), (0.2, 0), (0.3, 1), (0.66, 1), (0.74, 0), (1, 0)])
        f["mouth_oh"] = 1.0 * e
        f["brow_worried"] = 0.4 * e
        f["mouth_smile"] = 0.25 * tr(ph, [(0, 1), (0.15, 0), (0.85, 0), (1, 1)])
    elif name == "fall":                             # wide eyes, "oh!"
        f["eye_wide"] = 1.0
        f["mouth_oh"] = 0.9 + 0.1 * LA.sn(2 * ph)
        f["brow_raised"] = 0.8
        f["brow_worried"] = 0.35
    elif name == "float":                            # relieved smile
        f["mouth_smile"] = 0.85
        f["eye_happy"] = 0.3 + 0.1 * LA.sn(ph + 0.2)
        f["brow_raised"] = 0.2
        f["eye_blink"] = blinks(ph, [0.4], 0.03) * 0.7
    elif name == "land":                             # squeezed at the impact, then surprised
        f["eye_blink"] = tr(ph, [(0, 0.8), (0.14, 0.9), (0.32, 0), (1, 0)])
        f["eye_wide"] = tr(ph, [(0, 0), (0.25, 0), (0.42, 0.9), (0.75, 0.6), (1, 0.25)])
        f["brow_raised"] = tr(ph, [(0, 0.2), (0.3, 0.3), (0.45, 1.0), (0.8, 0.7), (1, 0.3)])
        f["mouth_oh"] = tr(ph, [(0, 0.2), (0.3, 0.3), (0.45, 0.7), (0.8, 0.4), (1, 0.1)])
    elif name in ("dig", "bash", "build"):           # determined brows, focused mouth
        f["brow_determined"] = 0.9
        f["mouth_line"] = 1.0
        f["eye_blink"] = 0.18
        if name == "dig":
            f["eye_blink"] = 0.2 + 0.1 * (0.5 + 0.5 * LA.cs(ph))
        if name == "bash":
            hit = max(bump(ph, 0.2, 0.12), bump(ph, 0.7, 0.12))
            f["eye_blink"] = 0.18 + 0.3 * hit
            f["mouth_line"] = 1.0 - 0.6 * hit
            f["mouth_frown"] = 0.35 * hit
            f["mouth_oh"] = 0.25 * hit
        if name == "build":
            pat = bump(ph, 0.72, 0.12)
            f["brow_determined"] = 0.85 - 0.5 * pat
            f["mouth_line"] = 1.0 - pat
            f["mouth_smile"] = 0.55 * pat              # a pleased little pat-pat
            f["eye_blink"] = max(0.15, blinks(ph, [0.9], 0.03))
    elif name == "block":                            # stern
        f["brow_determined"] = 1.0
        f["mouth_line"] = 0.8
        f["mouth_frown"] = 0.3
        f["eye_blink"] = max(0.22, blinks(ph, [0.55], 0.025))
    elif name == "climb":                            # effort, in time with the pulls
        pull = 0.5 + 0.5 * LA.sn(2 * ph - 0.1)
        f["brow_determined"] = 0.55 + 0.2 * pull
        f["brow_worried"] = 0.25
        f["eye_blink"] = 0.25 + 0.3 * pull
        f["mouth_line"] = 0.7
        f["mouth_frown"] = 0.25 + 0.25 * pull
    elif name == "cheer":                            # big happy squint and smile
        up = tr(ph, [(0, 0), (0.12, 0), (0.26, 1), (0.8, 1), (0.92, 0.5), (1, 0.4)])
        f["eye_happy"] = up
        f["mouth_smile"] = 0.5 + 0.5 * up
        f["mouth_oh"] = 0.6 * up
        f["brow_raised"] = 0.5 * up
        f["eye_blink"] = 0.4 * bump(ph, 0.12, 0.06)
    elif name == "wave":                             # friendly smile
        e = tr(ph, [(0, 0), (0.2, 1), (0.8, 1), (1, 0.3)])
        f["mouth_smile"] = 0.35 + 0.55 * e
        f["eye_happy"] = 0.55 * e
        f["brow_raised"] = 0.35 * e
        f["mouth_oh"] = 0.15 * e
    elif name == "shrug":                            # raised brows, a small frown
        e = tr(ph, [(0, 0), (0.28, 1), (0.64, 1), (1, 0)])
        f["brow_raised"] = 0.8 * e
        f["brow_worried"] = 0.35 * e
        f["mouth_frown"] = 0.55 * e
        f["eye_blink"] = blinks(ph, [0.45], 0.05) * 0.9
    elif name == "poof":                             # scared
        f["eye_wide"] = tr(ph, [(0, 0.3), (0.25, 1), (1, 1)])
        f["brow_worried"] = tr(ph, [(0, 0.3), (0.2, 1), (1, 1)])
        f["brow_raised"] = tr(ph, [(0, 0.0), (0.2, 0.35), (1, 0.35)])
        f["mouth_oh"] = tr(ph, [(0, 0.2), (0.25, 0.75), (1, 0.85)])
        f["mouth_frown"] = tr(ph, [(0, 0.0), (0.25, 0.4), (1, 0.4)])
        f["eye_blink"] = 0.6 * bump(ph, 0.3, 0.1)
    if READABLE:
        readable_face(name, ph, f)
    return {k: clamp(v) for k, v in f.items()}


def readable_face(name, ph, f):
    """V4 readable: push each clip's expression to its extreme, so that at ~100 px the features form a
    distinct silhouette (eye shape + mouth blob + brow angle) rather than a subtle blend."""
    if name == "walk":
        f["mouth_smile"] = 0.42
    elif name in ("fall", "poof"):                   # scared: huge eyes, worried (inner-up) brows, big "oh"
        f["brow_worried"] = min(1.0, f["brow_worried"] * 2.0 + (0.1 if name == "fall" else 0.0))
        f["brow_raised"] *= 0.7
        f["mouth_oh"] = min(1.0, f["mouth_oh"] * 1.15)
        f["mouth_frown"] = max(f["mouth_frown"], 0.3 * f["mouth_oh"])
    elif name in ("dig", "bash", "build", "block", "climb"):   # determined: steep brows, narrowed eyes
        f["brow_determined"] = min(1.0, f["brow_determined"] * 1.15)
        f["eye_blink"] = min(0.6, f["eye_blink"] + 0.14 * f["brow_determined"])
        f["mouth_frown"] = max(f["mouth_frown"], 0.25 * f["mouth_line"])
    elif name == "cheer":
        up = tr(ph, [(0, 0), (0.12, 0), (0.26, 1), (0.8, 1), (0.92, 0.5), (1, 0.4)])
        f["mouth_oh"] = 0.75 * up
        f["brow_raised"] = 0.65 * up
    elif name == "wave":
        f["eye_happy"] *= 1.3
    elif name == "float":
        f["eye_happy"] += 0.15
    elif name == "shrug":                            # "dunno": brows up and apart, a clear downturned mouth
        e = tr(ph, [(0, 0), (0.28, 1), (0.64, 1), (1, 0)])
        f["brow_raised"] = 1.0 * e
        f["brow_worried"] = 0.55 * e
        f["mouth_frown"] = 0.95 * e


def body_extra(name, ph, p):
    """extra acting on top of the V1 clips (added to the pose)."""
    if name == "walk":
        # glance and an easy head tilt during the second cycle, a contented head sway throughout
        g = bump(ph, 0.32, 0.1)
        LA.head(p, turn=9 * g, tilt=3 * g, nod=-1.5 * g)
        c = C_WALK_CYCLES
        LA.head(p, tilt=1.6 * LA.sn(c * ph - 0.12))
    elif name == "idle":
        LA.head(p, tilt=3 * bump(ph, 0.3, 0.2))
    elif name == "float":
        LA.head(p, tilt=4, nod=-3)                     # look up at the umbrella, relieved
    elif name == "fall":
        LA.head(p, nod=-6)
    elif name == "shrug":
        e = LA.track(ph, [(0, 0), (0.28, 1), (0.64, 1), (1, 0)])
        LA.head(p, turn=-6 * e)
    elif name == "climb":
        LA.head(p, nod=4 * LA.sn(2 * ph))
    elif name == "block":
        LA.head(p, nod=3)
    elif name == "cheer":
        pass
    elif name == "wave":
        e = LA.track(ph, [(0, 0), (0.2, 1), (0.8, 1), (1, 0)])
        LA.head(p, tilt=-4 * e * LA.sn(2 * ph))
    elif name in ("dig", "build"):
        LA.head(p, tilt=2)
    if READABLE:
        readable_body(name, ph, p)


def readable_body(name, ph, p):
    """V4 readable: stronger posture where it carries the emotion at play distance (walk untouched)."""
    if name == "shrug":                              # bigger head tilt, palms further up and out
        e = LA.track(ph, [(0, 0), (0.28, 1), (0.64, 1), (1, 0)])
        LA.head(p, tilt=8 * e, nod=-3 * e)
        LA.add(p, "chest", "r", (-3 * e, 2 * e, 0))
        for sd in ("L", "R"):
            LA.arm(p, sd, raise_=14 * e, swing=-6 * e, bend=6 * e, twist=48 * e)   # forearms out, palms up
    elif name == "cheer":                            # arms wider and higher, face tipped up to the camera
        up = max(0.0, LA.track(ph, [(0, 0), (0.12, -0.15), (0.26, 1), (0.66, 1), (0.9, 0), (1, 0)]))
        LA.head(p, nod=-7 * up)
        LA.add(p, "chest", "r", (-5 * up, 0, 0))
        for sd in ("L", "R"):
            LA.arm(p, sd, raise_=10 * up, swing=8 * up)
    elif name in ("dig", "bash", "build"):
        # hunched, determined lean (chest over the work), but the chin comes up so the face stays level and
        # keeps looking ahead: from the game's high camera a face tipped down is just the top of the hair
        LA.add(p, "spine", "r", (4, 0, 0))
        LA.add(p, "chest", "r", (8, 0, 0))
        if name == "dig":           # dig(): body lean 15 - 5c, head nod -4 - 3c
            c = LA.cs(ph)
            LA.head(p, nod=-19 + 8 * c)
        elif name == "bash":        # bash(): body lean 14 + 6e, head nod +4
            e = LA.bump(ph, 0.2, 0.2) + LA.bump(ph, 0.7, 0.2)
            LA.head(p, nod=-21 - 5 * e)
        else:                       # build(): head nod -lean / 4
            lean = LA.track(ph, [(0, 3), (0.25, 7), (0.5, 19), (0.62, 20), (0.82, 17), (1, 3)])
            LA.head(p, nod=-12 - 0.5 * lean)
        for sd in ("L", "R"):                        # elbows in, shoulders forward
            LA.arm(p, sd, swing=4, raise_=-4)
    elif name == "fall":        # flailing: bigger, out-of-phase arm circles, kept out to the sides (off the face)
        for sd, o in (("L", 0.0), ("R", 0.5)):
            LA.arm(p, sd, raise_=-6 + 10 * LA.sn(2 * ph + o), swing=-16 + 12 * LA.sn(2 * ph + o + 0.25),
                   bend=4 + 10 * LA.sn(2 * ph + o + 0.4))
        LA.head(p, tilt=4 * LA.sn(2 * ph + 0.2), nod=-8)     # face tipped up: the "oh!" shows from above
    elif name == "block":                            # planted, chest out
        LA.add(p, "chest", "r", (-3, 0, 0))


C_WALK_CYCLES = 4
READABLE = True


def clip_table(C):
    global C_WALK_CYCLES, READABLE
    C_WALK_CYCLES = C.get("walk_cycles", 1)
    READABLE = C.get("readable", False)
    base = LA.anim_table()
    out = {}
    for name, (fn, n, loop) in base.items():
        if name == "walk":
            k = C_WALK_CYCLES

            def f(ph, fn=fn, k=k):
                return fn((ph * k) % 1.0)
            fn2, n2 = f, n * k
        else:
            fn2, n2 = fn, n

        def pose(ph, fn2=fn2, name=name):
            p = fn2(ph)
            for b in FACE_BONES:
                p.pop(b, None)
            body_extra(name, ph, p)
            return p
        out[name] = (pose, n2, loop)
    return out


def bake(arm, face, C, only=None):
    """lemming.bake_animations + face morph keys in the same action (KEY slot, one NLA track per clip)."""
    RQ = L.rest_quats(arm)
    arm.animation_data_create()
    key = face.data.shape_keys
    key.animation_data_create()
    actions = {}
    LA.IK_STATS["stretch"] = 0.0
    for name, (fn, n, loop) in clip_table(C).items():
        if only and name not in only:
            continue
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data.action = act
        chans = {}
        poses = [fn(f / n) for f in range(n + 1)]
        for p in poses:
            for b, d in p.items():
                for k in d:
                    chans.setdefault(b, set()).add({"ls": "s"}.get(k, k))
        for f, p in enumerate(poses):
            L.apply_pose(arm, p, RQ)
            L.key_all(arm, f, chans)
        if len(act.slots):
            arm.animation_data.action_slot = act.slots[0]
        L.tuft_pass(arm, n, loop, LA.TUFT_WIND.get(name, (0, 0, 0)))
        L.prop_pass(arm, name, n)
        # face morphs -> KEY slot of the same action
        key.animation_data.action = act
        for f in range(n + 1):
            w = face_for(name, (f % n) / n if loop else f / n)
            for k in MORPHS:
                kb = key.key_blocks[k]
                kb.value = w[k]
                kb.keyframe_insert("value", frame=f)
        kslot = key.animation_data.action_slot
        key.animation_data.action = None
        trk = key.animation_data.nla_tracks.new()
        trk.name = name
        st = trk.strips.new(name, 0, act)
        st.action_slot = kslot
        act.use_frame_range = True
        act.frame_start, act.frame_end = 0, n
        act.use_cyclic = loop
        actions[name] = act
        print("ANIM", name, n + 1, "frames", "loop" if loop else "once",
              ("ik-stretch %.3f" % LA.IK_STATS["stretch"]) if name == "walk" else "")
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    for kb in key.key_blocks:
        kb.value = 0.0
    return actions


def use_clip(arm, face, act, frame=None):
    """preview helper: drive the armature and the face morphs from one clip (NLA off)."""
    arm.animation_data.action = act
    arm.animation_data.action_slot = [s for s in act.slots if s.target_id_type == 'OBJECT'][0]
    ad = face.data.shape_keys.animation_data
    ad.use_nla = False
    ad.action = act
    ad.action_slot = [s for s in act.slots if s.target_id_type == 'KEY'][0]
    if frame is not None:
        bpy.context.scene.frame_set(frame)


def release_clip(arm, face):
    arm.animation_data.action = None
    ad = face.data.shape_keys.animation_data
    ad.action = None
    ad.use_nla = True


# ============================================================================================ previews
def preview_poses(arm, face, actions, sheet, tag, res=420, cam_loc=(1.35, -2.75, 1.25), lens=55):
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = res
    cam = camera("pose_cam", cam_loc, (0, 0, 0.5), lens=lens)
    out = []
    for i, (name, f) in enumerate(sheet):
        use_clip(arm, face, actions[name], f)
        lb = L.label(cam, "%s  f%d" % (name, f))
        p = os.path.join(PREVIEWS, "pose_%02d_%s.png" % (i, name))
        render_to(p, cam)
        bpy.data.objects.remove(lb)
        out.append(p)
    release_clip(arm, face)
    contact_sheet(out, os.path.join(PREVIEWS, "lemming_v4_%s_sheet.png" % tag), 5 if len(out) > 12 else 4)
    for p in out:
        os.remove(p)


def preview_faces(arm, face, actions, C):
    """face close-ups of the expressions straight from the clips."""
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = 360
    shots = [("walk", 3), ("idle", 41), ("cheer", 20), ("dig", 10), ("block", 15), ("climb", 8), ("fall", 5),
             ("float", 20), ("land", 8), ("shrug", 16), ("wave", 25), ("poof", 5), ("idle_yawn", 35),
             ("bash", 5), ("idle_look", 30)]
    out = []
    for i, (name, f) in enumerate(shots):
        if name not in actions:
            continue
        use_clip(arm, face, actions[name], f)
        hm = arm.matrix_world @ arm.pose.bones["head"].matrix
        tgt = hm @ (arm.data.bones["head"].matrix_local.inverted() @ Vector((0, -0.05, C["face"]["eye_z"] - 0.02)))
        fwd = (hm.to_3x3() @ arm.data.bones["head"].matrix_local.to_3x3().inverted() @ Vector((0.22, -1.0, 0.1))).normalized()
        cam = camera("fcam", tgt + fwd * 0.95, tgt, lens=85)
        lb = L.label(cam, "%s f%d" % (name, f), 0.05)
        lb.location = (0, -0.25, -1.2)
        p = os.path.join(PREVIEWS, "face_%02d.png" % i)
        render_to(p, cam)
        bpy.data.objects.remove(lb)
        bpy.data.objects.remove(cam)
        out.append(p)
    release_clip(arm, face)
    contact_sheet(out, os.path.join(PREVIEWS, "lemming_v4_faces_sheet.png"), 5)
    for p in out:
        os.remove(p)


# ============================================================================================ main
V4A_GLB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "build", "lemming_v4a.glb")


def main():
    ensure_dirs()
    reset()
    C = V4A if "--v4a" in ARGS else V4
    out = os.path.join(ASSETS, "lemming_v4.glb") if C is V4 else V4A_GLB
    for a in ARGS:
        if a.startswith("--out="):
            out = os.path.abspath(a.split("=", 1)[1])
    os.makedirs(os.path.dirname(out), exist_ok=True)
    print("BUILD", C["title"], "->", out)
    L.VARIANT = "v4"
    L.FACE_Z = C["head_c"][2] - 0.02
    body, face, anchors = build_model(C)
    print("TRIS body", tri_count([body]), "face", tri_count([face]))
    if "--model-preview" in ARGS or any(a.startswith("--look=") for a in ARGS):
        felt_preview_materials(skip=("eye_black", "eye_shine"))
        preview_scene()
        looks = [a.split("=", 1)[1] for a in ARGS if a.startswith("--look=")]
        if not looks:
            L.preview_static("model")
        for i, lk in enumerate(looks):          # debug views: --look=cx,cy,cz,tx,ty,tz,lens
            v = [float(x) for x in lk.split(",")]
            render_to(os.path.join(PREVIEWS, "_dbg_%d.png" % i), camera("dbg", v[:3], v[3:6], lens=v[6]))
        return
    arm = L.build_rig([], None, rig_table(C, anchors))
    skin(body, arm, C)
    L.bone_parent(face, arm, "head")
    clean_attrs(face, keep_colors=())
    clean_attrs(body)
    body.data.attributes.remove(body.data.attributes["part"])
    LA.configure(squash=C["squash"], walk=C["walk"], rig=VM.ik_rig(C))
    only = None
    for a in ARGS:
        if a.startswith("--only="):
            only = a.split("=", 1)[1].split(",")
    actions = {} if "--no-anim" in ARGS else bake(arm, face, C, only)
    total = tri_count([body, face])
    print("TRIS lemming total", total)
    print("MORPHS", ",".join(MORPHS))
    if "--no-export" not in ARGS:
        # rest weights = 0: mute the per-clip NLA tracks for the rest-state read (the exporter still collects
        # every track's strip and samples each clip on its own)
        ad = face.data.shape_keys.animation_data
        if ad:
            for t in ad.nla_tracks:
                t.mute = True
            for kb in face.data.shape_keys.key_blocks:
                kb.value = 0.0
        kw = dict(L.EXPORT_KW, export_morph=True, export_morph_normal=True, export_morph_tangent=False,
                  export_morph_animation=True, export_meshopt_compression_enable="--meshopt" in ARGS)
        export_glb(out, [arm, body, face], animations=bool(actions), extra=kw)
    if "--previews" in ARGS or "--sheet" in ARGS or "--faces" in ARGS or any(a.startswith("--strip=") for a in ARGS):
        felt_preview_materials(skip=("eye_black", "eye_shine"))
        preview_scene()
        if "--previews" in ARGS:
            L.preview_static("rest")
        if actions:
            if "--sheet" in ARGS:
                preview_poses(arm, face, actions, L.POSE_SHEET, "poses")
            if "--faces" in ARGS or "--sheet" in ARGS:
                preview_faces(arm, face, actions, C)
            for a in ARGS:
                if a.startswith("--strip="):
                    for nm in a.split("=", 1)[1].split(","):
                        act = actions[nm]
                        use_clip(arm, face, act)
                        end = act.frame_end
                        if nm == "walk":             # one stride cycle, not the whole 4-cycle clip
                            act.frame_end = end / C.get("walk_cycles", 1)
                        L.preview_strip(arm, actions, nm, n=8)
                        act.frame_end = end
                        release_clip(arm, face)


if __name__ == "__main__":
    main()
