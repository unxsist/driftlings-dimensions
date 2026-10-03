"""Coral Cove prop kit -> assets/cove.glb  (sunset lagoon islands; ART_DIRECTION.md: felt, honey wood, rope, lanterns)

Parts (one object each; pivot at the base centre on the ground, z = 0, fronts facing -Y, unless noted):
  palm_a           ~5.6 tall: a gently curving ringed felt trunk leaning +X, a crown of 8 drooping feathery
                   fronds, a cluster of coconuts; a sand mound, grass and a fallen coconut at its foot
  palm_b           ~7 tall: leans further (+X), a different S-curve, 9 longer fronds
  palm_short       ~2.8 tall: a young bushy palm (short stout trunk, 11 fronds, a sucker at its foot), for scatter
  lighthouse       ~7 tall: a stone plinth on mossy warm rocks, a tapered tower in coral-red / cream bands, an arched
                   door facing -Y with steps, a lifebuoy, a wooden gallery with a railing, the lantern room and a
                   dark honey-wood conical roof with a brass finial and a little fish weathervane
  lighthouse_window  the lighthouse's glowing glass only (lamp room glass + windows; material window_glow), its own
                   part with the same pivot: place both at the same transform
  lighthouse_hub   empty at the lamp's centre (LIGHTHOUSE_HUB, Blender coords), e.g. for the beam / a LocalLight
  beach_hut        ~2.8 tall: a sky-blue plank hut with cream trim on short stilts, a shaggy palm-thatch roof, a
                   porch with two steps, a round window and a door facing -Y, a string of shells by the door
  beach_hut_window its glowing windows (same pivot)
  beach_hut_b      ~2.9 tall: peach planks with teal trim, a hipped palm-thatch roof, a striped felt awning over the
                   front window, a door facing -Y
  beach_hut_b_window  its glowing windows (same pivot)
  boardwalk        a straight segment 2.0 long along X: honey planks with gaps, deck top at z = 0, round posts at
                   x = -1 and x = +1 (pitch 2.0: tiled segments share their end posts) reaching 1.5 below the deck,
                   rope lashings; 1.2 wide (posts at y = +-0.62)
  pier             a short jetty ~4 long running +X from the origin (deck top at z = 0, posts 1.5 down), a mooring
                   post at the far end carrying a small glowing lantern, a rope coil on the deck
  coral_a          ~1.0 tall branching coral, coral pink
  coral_b          ~1.1 tall fan corals, peach and lilac
  coral_c          ~0.6 tall brain coral cushion (teal) with butter tube sprigs
  shells           a sand patch (~0.75 across) with a scallop, a conch, spiral shells and a sand dollar
  starfish         one felt starfish (~0.35 across), lying flat, coral-orange with stitched dots
  crab             a felt crab (~0.36 wide), coral red, claws up, eyes on stalks, facing -Y
  hammock          a striped felt hammock (peach / cream / teal) slung between two short leaning palms 2.4 apart
                   along X (trunks at x = -1.2 and +1.2)
  tiki_lantern     ~2.2 tall bamboo pole, rope bindings, a glowing paper lantern (emissive glow) in a bamboo cradle
                   under a little thatch cap
  rowboat          ~2.1 long (along X, bow +X) honey-wood rowboat with a coral stripe and two oars, pulled up on the
                   sand, tilted a little
  tidepool_rocks   a ring of warm rocks (~1.7 across) round a tiny turquoise pool (glossy water), with a starfish,
                   a sea urchin and a coral sprig
  tide_post        ~1.9 tall tide gauge: a post painted in cream / coral bands with notch marks facing -Y, a pennant
                   on top, rope wrapped round it, barnacles and seaweed at its foot
  driftwood        a bleached log (~1.5 long, along X) with a curl of seaweed and a shell
  dune_grass       a clump of tall dune grass (~0.85 tall) with two sea-pink (thrift) flowers
  parasol          a striped peach / cream beach umbrella (~2.1 tall) planted in a little sand mound, tilted
  buoy             a floating striped coral / cream buoy (~0.6 above the water) with a little brass bell; pivot at
                   its WATERLINE (its rounded bottom reaches ~0.22 below z = 0)
  sandcastle       ~0.62 tall: bucket towers, a keep with a shell on top and a tiny flag, on a sand mound
  (The Raft skill's gear, raft / raft_back / paddle, is its own small file: props_raft.py -> raft.glb.)
Units: 1 = one Driftling height. Blender Z-up, parts face -Y (the exporter converts to glTF Y-up / +Z forward).
COLOR_0: rgb = baked ambient occlusion (times a little hand-made variation), a = 1; glowing faces are 1.
Glowing bits use emissive materials ("glow", "window_glow").
Run: Blender -b --factory-startup -P tools/blender/props_cove.py -- [--previews] [--only=name,name] [--debug]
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
import props_meadow as MD
from props_meadow import (sweep, rbox, prism, leaf, blossom, tint, tint_n, xform, catmull, squircle_r, lash_loop,
                          rope_wrap, panel, pebble, tuft, rock, moss_cushions, stone_tint, assign_material,
                          soft_prism_x, carve_grooves)

ARGS = args()
TAU = 2 * math.pi
ONLY = None
for _a in ARGS:
    if _a.startswith("--only="):
        ONLY = _a.split("=", 1)[1].split(",")


# ---------------------------------------------------------------- materials (Coral Cove palette)
# name: (sRGB colour, roughness, metallic, emissive colour). Rich and warm: sand honey, turquoise, coral,
# palm green, honey wood, lantern gold; ink is warm brown, never black.
PAL = {
    "sand": ('#e8bf7c', 0.95),
    "sand_light": ('#f2d39a', 0.95),
    "sand_dark": ('#d9a866', 0.95),
    "water": ('#3ecfc6', 0.1),
    "water_deep": ('#1f8fa8', 0.3),
    "coral_pink": ('#ff7e7a', 0.9),
    "coral": ('#ff6e58', 0.9),
    "shell_pink": ('#f79ab0', 0.8),
    "palm": ('#4e9a2c', 0.9),
    "palm_light": ('#6fbf3c', 0.9),
    "palm_dark": ('#2f7a3a', 0.9),
    "palm_rib": ('#a8c84a', 0.85),
    "trunk": ('#c08a52', 0.95),
    "coconut": ('#8b5a34', 0.85),
    "coconut_green": ('#9aae3c', 0.85),
    "wood": ('#d4a062', 0.85),         # honey wood
    "wood_light": ('#e4b87c', 0.85),
    "wood_dark": ('#a86e3c', 0.9),
    "roof_wood": ('#8f5a32', 0.9),     # dark honey wood (the lighthouse roof)
    "driftwood": ('#cdb89c', 0.95),
    "bamboo": ('#dcb45e', 0.75),
    "rope": ('#cfae74', 0.95),
    "stripe_red": ('#e8564a', 0.9),
    "cream": ('#f7e4c2', 0.9),
    "sky": ('#58b2f2', 0.9),
    "peach": ('#ffa56c', 0.9),
    "teal": ('#3ecfc6', 0.9),
    "butter": ('#ffc93c', 0.85),
    "lilac": ('#a57cf2', 0.9),
    "fan_peach": ('#ffa56c', 0.9),      # sea-fan sheets (double-sided)
    "fan_lilac": ('#a57cf2', 0.9),
    "lilac_light": ('#c9a8ff', 0.9),
    "cloth_peach": ('#ffa56c', 0.95),   # the hammock's striped felt (double-sided)
    "cloth_cream": ('#f7e4c2', 0.95),
    "cloth_teal": ('#3ecfc6', 0.95),



    "thatch": ('#d9a650', 0.95),
    "rock": ('#c99f78', 0.9),
    "stone": ('#e6cfa8', 0.9),
    "moss": ('#6e9a3a', 0.95),
    "seaweed": ('#3f9a5a', 0.85),
    "brass": ('#d6a54e', 0.35, 0.6),
    "iron": ('#5a4636', 0.55, 0.4),
    "glow": ('#ffc04a', 0.4, 0.0, '#ffc04a'),
    "window_glow": ('#ffc04a', 0.4, 0.0, '#ffcf7c'),
    "ink": ('#4a2818', 0.6),
    "eye_white": ('#fff6e6', 0.5),
    "urchin": ('#6a3f8e', 0.8),
    "starfish": ('#ff7a45', 0.9),
    "crab": ('#f0553f', 0.85),
    "grass": ('#9cc04a', 0.9),         # dune grass (meadow's tuft() uses "grass")
    "grass_gold": ('#d2bd5e', 0.9),
    "leaf": ('#5fa83a', 0.85),
    "vine": ('#4e8a30', 0.9),
    "petal_pink": ('#f79ab0', 0.8),
    "petal_yellow": ('#ffc93c', 0.7),
    "petal_white": ('#fff3e0', 0.8),
}
GLOW = ("glow", "window_glow")
MD.PAL.update(PAL)       # the meadow helpers (tuft, pebble, rock, lash_loop...) pick their materials by name
MD.GLOW = GLOW
mat = MD.mat


def assemble(name, parts, **kw):
    return MD.assemble(name, parts, **kw)


def srgb(h):
    return MD.srgb(h)


# ---------------------------------------------------------------- shared shapes
def tints_of(o):
    t = o.get("tint", 1.0)
    n = len(o.data.vertices)
    return [float(t)] * n if isinstance(t, (int, float)) else list(t)


def join_t(objs, name):
    """join() that keeps each piece's per-vertex tint (for assemble())."""
    ts = []
    for o in objs:
        ts += tints_of(o)
    ob = join(objs, name)
    ob["tint"] = ts
    return ob


def sand_mound(R, h, seed, Ry=None, m="sand", seg=22):
    """A low, soft heap of sand with a wobbly outline (base at z = 0)."""
    off = Vector((seed * 3.3, seed * 1.1, 0))
    Ry = Ry or R

    def rf(rr, zz, phi):
        c, s_ = math.cos(phi), math.sin(phi)
        k = 1 + 0.12 * noise.noise(Vector((c * 1.3, s_ * 1.3, 0)) + off) + 0.04 * noise.noise(Vector((c * 4, s_ * 4, 0)) + off)
        return rr * k, zz + 0.25 * h * noise.noise(Vector((c * rr * 3, s_ * rr * 3, 0.5)) + off) * (zz > 0.01)
    prof = [(0.0, h), (0.35 * R, h * 0.93), (0.62 * R, h * 0.7), (0.84 * R, h * 0.35), (R, 0.02), (R * 0.98, -0.04), (0.0, -0.04)]
    ob = lathe("sand", prof, seg=seg, mat=mat(m), radial_fn=rf)
    for v in ob.data.vertices:
        v.co.y *= Ry / R
    tint(ob, lambda co: (0.92 + 0.08 * noise.noise(co * 6 + off)) * (0.88 + 0.12 * smoothstep(0.0, h, co.z)))
    return ob


def dune_tuft(base, rnd, n=7, h=0.4, spread=0.05, w=0.024):
    """Tall dune-grass blades, greener at the root and golden at the tips."""
    base = Vector(base)
    parts = []
    for i in range(n):
        a = TAU * i / n + rnd.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        hh = h * rnd.uniform(0.65, 1.15)
        o = base + d * rnd.uniform(0, spread)
        lean = rnd.uniform(0.25, 0.6) * hh
        pts = [o + Vector((0, 0, -0.03)), o + d * lean * 0.2 + Vector((0, 0, hh * 0.5)),
               o + d * lean * 0.6 + Vector((0, 0, hh * 0.86)), o + d * lean + Vector((0, 0, hh * 0.95))]
        m = "grass_gold" if rnd.random() < 0.35 else "grass"
        b = sweep("blade", pts, [w, w * 0.85, w * 0.5, 0.0], mat(m), sides=3, seg=1, flat=0.35, caps=(None, None),
                  up=(-d.y, d.x, 0))
        tint(b, lambda co, z0=base.z, hh=hh: 0.74 + 0.36 * smoothstep(z0, z0 + hh, co.z))
        parts.append(b)
    return parts


def thrift(base, h, rnd, R=0.05, m="petal_pink"):
    """A sea-pink: a thin stem with a round pompom head."""
    base = Vector(base)
    a = rnd.uniform(0, TAU)
    top = base + Vector((math.cos(a) * 0.15 * h, math.sin(a) * 0.15 * h, h))
    stem = sweep("tstem", [base + Vector((0, 0, -0.02)), base.lerp(top, 0.5) + Vector((0.01, 0, 0)), top], [0.008, 0.007, 0.006],
                 mat("vine"), sides=4, seg=1, caps=(None, None))
    head = uvsphere("pom", R, (8, 5), tuple(top + Vector((0, 0, R * 0.6))), mat=mat(m))
    off = Vector((rnd.uniform(0, 20), 0, 0))
    for v in head.data.vertices:
        v.co += (v.co - (top + Vector((0, 0, R * 0.6)))).normalized() * R * 0.18 * noise.noise(v.co * 60 + off)
    tint(head, lambda co: 0.9 + 0.12 * noise.noise(co * 50))
    return [stem, head]


def scallop(name, R, m, M=Matrix.Identity(4), ribs=7, open_=1.25):
    """A scallop shell lying on its back: a ribbed fan (hinge at the origin, opening toward +Y), closed."""
    bm = bmesh.new()
    nr, nt = 3, 2 * ribs + 1
    H_ = R * 0.4
    top, bot = {}, {}

    for i in range(1, nr + 1):
        r = R * i / nr
        for j in range(nt):
            th = -open_ + 2 * open_ * j / (nt - 1)
            rib = abs(math.cos(math.pi * ribs * (j / (nt - 1)))) ** 0.6
            edge = 1 + 0.06 * rib * (i == nr)
            x, y = math.sin(th) * r * edge, math.cos(th) * r * edge
            dome = H_ * (1 - (i / nr) ** 2.2) ** 0.6 * (0.8 + 0.2 * math.cos(th * 0.9))
            z = dome + R * 0.09 * rib * (i / nr) ** 0.7
            top[i, j] = bm.verts.new((x, y, z))
            bot[i, j] = bm.verts.new((x * 0.97, y * 0.97, min(z, R * 0.04) * 0.3))
    hinge_t = bm.verts.new((0, 0, H_ * 0.8))
    hinge_b = bm.verts.new((0, 0, 0.0))
    for j in range(nt - 1):
        bm.faces.new((hinge_t, top[1, j], top[1, j + 1]))
        bm.faces.new((hinge_b, bot[1, j + 1], bot[1, j]))
        for i in range(1, nr):
            bm.faces.new((top[i, j], top[i + 1, j], top[i + 1, j + 1], top[i, j + 1]))
            bm.faces.new((bot[i, j + 1], bot[i + 1, j + 1], bot[i + 1, j], bot[i, j]))
    for i in range(1, nr):
        for j in (0, nt - 1):
            q = (top[i, j], top[i + 1, j], bot[i + 1, j], bot[i, j])
            bm.faces.new(q if j else q[::-1])
    for j in range(nt - 1):
        bm.faces.new((top[nr, j], bot[nr, j], bot[nr, j + 1], top[nr, j + 1]))
    bm.faces.new((hinge_t, hinge_b, bot[1, 0], top[1, 0]))
    bm.faces.new((hinge_t, top[1, nt - 1], bot[1, nt - 1], hinge_b))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    ob = mesh_object(name, me)
    shade_smooth(ob)
    tint(ob, lambda co: 0.84 + 0.2 * abs(math.cos(math.atan2(co.x, co.y + 1e-6) / open_ * math.pi * ribs / 2)) ** 3
         * (0.6 + 0.4 * clamp(co.length / R)))
    # little "ears" at the hinge
    ears = rbox(name + "_ears", (R * 0.62, R * 0.18, R * 0.08), (0, R * 0.05, R * 0.04), mat(m), R * 0.03 if R > 0.08 else 0.0, seg=1)
    tint(ears, 0.9)
    out = join_t([ob, ears], name)
    xform(out, M)
    return out


def spiral_shell(name, L, R, m, M=Matrix.Identity(4), turns=3.2, knobs=0, m2=None, per=9, sides=8):
    """A spiral shell (whelk / conch): a tapering tube wound into a cone, its aperture at the origin,
    lying along +X. knobs > 0 puts bumps on the shoulder (a conch)."""
    pts, radii = [], []
    n = int(turns * per)
    for k in range(n + 1):
        t = k / n
        a = t * turns * TAU
        r_coil = R * (1 - t) ** 1.1
        x = L * t ** 0.9
        pts.append(Vector((x, math.cos(a) * r_coil, math.sin(a) * r_coil)))
        rr = R * 0.95 * (1 - t) ** 1.15 + 0.004
        if knobs:
            rr *= 1 + 0.22 * max(0.0, math.sin(a * knobs / 2)) ** 4 * (1 - t)
        radii.append(rr)
    radii[-1] = 0.0
    sh = sweep(name, pts, radii, mat(m), sides=sides, seg=1, caps=('flat', None))
    tint(sh, lambda co: 0.8 + 0.25 * (0.5 + 0.5 * math.sin(co.x / L * turns * TAU * 1.0)))
    parts = [sh]
    if m2:   # a flared, glossy-pink lip round the aperture
        lip = H.torus(name + "_lip", R * 0.85, R * 0.2, (0, 0, 0), mat(m2), rot=(0, math.pi / 2, 0), seg=(12, 4))
        for v in lip.data.vertices:
            if v.co.z > 0:
                v.co.x -= R * 0.15 * v.co.z / R
        parts.append(lip)
    ob = join_t(parts, name)
    xform(ob, M)
    return ob


# ---------------------------------------------------------------- palms
def ringed_trunk(name, ctrl, r_base, r_top, ring=0.3, sides=10, flare=0.35, seed=0, m="trunk"):
    """A palm trunk: a tube along ctrl, wider at the foot, stacked in soft felt rings (each swelling out at
    its lower edge), with a root flare. Returns (object, top point, top tangent)."""
    C, _ = catmull(ctrl, 12)
    s = [0.0]
    for a, b in zip(C, C[1:]):
        s.append(s[-1] + (b - a).length)
    L = s[-1]
    nr = max(3, round(L / ring))
    phases = [(0.0, 0.9), (0.24, 1.06), (0.62, 1.01)]

    def at(u):  # point + tangent at arc length u
        for i in range(1, len(s)):
            if s[i] >= u:
                f = (u - s[i - 1]) / max(s[i] - s[i - 1], 1e-9)
                p = C[i - 1].lerp(C[i], f)
                t = (C[i] - C[i - 1]).normalized()
                return p, t
        return C[-1].copy(), (C[-1] - C[-2]).normalized()
    samples = []
    for k in range(nr):
        for ph, rk in phases:
            samples.append(((k + ph) * L / nr, rk, ph, k))
    samples.append((L, 0.95, 0.0, nr))
    off = Vector((seed * 4.1, seed * 2.7, 0))
    rnd = random.Random(seed)
    ring_tw = [rnd.uniform(-0.05, 0.05) for _ in range(nr + 1)]
    bm = bmesh.new()
    rings, tints = [], []
    p0, t0 = at(0.0)
    upv = Vector((1, 0, 0))
    N = (upv - t0 * upv.dot(t0)).normalized()
    prev_t = t0
    for (u, rk, ph, k) in samples:
        p, t = at(u)
        N = (N - t * N.dot(t)).normalized()
        B = t.cross(N)
        f = u / L
        r = lerp(r_base, r_top, f ** 0.8) * (1 + flare * smoothstep(0.55, 0.0, u)) * rk
        ring_ = []
        for j in range(sides):
            a = TAU * j / sides + ring_tw[k]
            q = p + (N * math.cos(a) + B * math.sin(a)) * r
            q += (q - p).normalized() * r * 0.06 * noise.noise(q * 2.5 + off)
            ring_.append(bm.verts.new(q))
            tints.append((0.66 + 0.4 * smoothstep(0.0, 0.25, ph) * (1 - 0.25 * smoothstep(0.55, 0.95, ph))) *
                         (0.92 + 0.1 * noise.noise(q * 9 + off)) * (0.85 + 0.15 * smoothstep(0.0, 0.6, u)))
        rings.append(ring_)
    for a, b in zip(rings, rings[1:]):
        for j in range(sides):
            bm.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
    ptop, ttop = at(L)
    cap = bm.verts.new(ptop + ttop * r_top * 0.5)
    tints.append(0.8)
    for j in range(sides):
        bm.faces.new((rings[-1][j], rings[-1][(j + 1) % sides], cap))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    ob = mesh_object(name, me)
    shade_smooth(ob)
    ob["tint"] = tints
    return ob, ptop, ttop


def frond_mat(name):
    """The fronds are a single felt sheet: double-sided (glTF doubleSided), so no back faces are needed."""
    m = mat(name)
    m.use_backface_culling = False
    return m


def frond(base, yaw, elev, L, W, n_leaf, droop, rnd, leaf_m="palm", rib_m="palm_rib", k=1.0, fold=0.3, fwd=0.55, grav=0.32):
    """A feathery felt palm frond: a rib arching out from `base` (heading `yaw`, rising at `elev`) and drooping under
    its own weight; down both sides a fringe of leaflets cut from one felt sheet (joined near the rib, deep notches
    between them), each folded along its midrib, swept toward the tip and hanging down at the ends."""
    base = Vector(base)
    d = Vector((math.cos(yaw), math.sin(yaw), 0.0))
    up = Vector((0, 0, 1))
    ce, se = math.cos(elev), math.sin(elev)

    def P(t):
        return base + d * (L * ce * t) + up * (L * (se * t - droop * t * t))

    def T(t):
        return (d * (L * ce) + up * (L * (se - 2 * droop * t))).normalized()
    ts = [i / 6 for i in range(7)]
    rib = sweep("rib", [P(t) for t in ts], [0.045, 0.038, 0.031, 0.024, 0.017, 0.011, 0.004], mat(rib_m), sides=3, seg=1,
                caps=(None, 'round'))
    tint(rib, 0.95 * k)
    parts = [rib]
    S = d.cross(up).normalized()
    n = n_leaf
    tl = [0.07 + 0.9 * i / (n - 1) for i in range(n)]
    bm = bmesh.new()
    tints = []

    def V(q, tt):
        tints.append(tt)
        return bm.verts.new(q)
    side_faces = {}
    for sg in (-1, 1):
        fl = side_faces.setdefault(sg, [])
        R, Tip, Nt, C, F, B, Ls, Ds = [], [], [], [], [], [], [], []
        for i, t in enumerate(tl):
            p, tg = P(t), T(t)
            N = S.cross(tg).normalized()
            if N.z < 0:
                N = -N
            ln = W * (0.38 + 0.62 * math.sin(math.pi * min(1.0, t * 1.06)) ** 0.55) * (1 - 0.45 * t ** 4) * rnd.uniform(0.93, 1.06)
            dl = (S * sg + tg * (fwd + rnd.uniform(-0.06, 0.06)) - N * fold - up * grav * t).normalized()
            side = dl.cross(N).normalized() * sg   # in the sheet, across the leaflet, pointing toward the frond tip
            if side.dot(tg) < 0:
                side = -side
            tip = p + dl * ln - up * 0.12 * ln * (0.4 + t)
            R.append((p + S * sg * 0.02, N, tg))
            Tip.append(tip)
            Ls.append(ln)
            Ds.append((dl, side, N))
        sp = (L * 0.9) / (n - 1)
        for i in range(n):
            p, N, tg = R[i]
            dl, side, Nn = Ds[i]
            ln = Ls[i]
            w = sp * 0.62
            C.append(p + dl * ln * 0.45 + Nn * (0.05 * ln))       # the raised midrib (the fold)
            F.append(p + dl * ln * 0.6 + side * w * 0.55 - up * 0.04 * ln)
            B.append(p + dl * ln * 0.6 - side * w * 0.55 - up * 0.04 * ln)
            if i < n - 1:
                q = (R[i][0] + R[i + 1][0]) / 2
                dd = (Ds[i][0] + Ds[i + 1][0]).normalized()
                Nt.append(q + dd * min(Ls[i], Ls[i + 1]) * 0.3)
        Nt_first = R[0][0] + Ds[0][0] * Ls[0] * 0.15 - Ds[0][1] * sp * 0.3
        Nt_last = R[-1][0] + Ds[-1][0] * Ls[-1] * 0.2 + Ds[-1][1] * sp * 0.3
        Ntl = [Nt_first] + Nt + [Nt_last]
        vR = [V(r[0], 0.7 * k) for r in R]
        vN = [V(q, 0.78 * k) for q in Ntl]
        for i in range(n):
            ln = Ls[i]
            vc = V(C[i], 0.92 * k)
            vf = V(F[i], 0.9 * k)
            vb = V(B[i], 0.86 * k)
            vt = V(Tip[i], 1.08 * k)
            a, b = vN[i], vN[i + 1]
            for f in ((vc, a, b), (vc, b, vf), (vc, vf, vt), (vc, vt, vb), (vc, vb, a)):
                fl.append(bm.faces.new(f))
            fl.append(bm.faces.new((vR[i], b, a)))
            if i < n - 1:
                fl.append(bm.faces.new((vR[i], vR[i + 1], b)))
    # one consistent winding per side, facing up (it's double-sided; this keeps the normals sensible for the AO bake)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for sg, fl in side_faces.items():
        if sum(f.normal.z * f.calc_area() for f in fl) < 0:
            bmesh.ops.reverse_faces(bm, faces=fl)
    me = bpy.data.meshes.new("fronds")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(frond_mat(leaf_m))
    sheet = mesh_object("fronds", me)
    shade_smooth(sheet)
    sheet["tint"] = tints
    parts.append(sheet)
    return parts


def crown(top, fronds, rnd, coconuts=3, cr=0.13, boot=0.2):
    """Fronds round a crown at `top`: list of (yaw, elev, L, W, n_leaf, droop, leaf_m)."""
    top = Vector(top)
    parts = []
    bootm = uvsphere("boot", 1.0, (10, 6), tuple(top + Vector((0, 0, boot * 0.2))), scale=(boot, boot, boot * 0.85), mat=mat("palm_dark"))
    for v in bootm.data.vertices:
        v.co += (v.co - top).normalized() * boot * 0.12 * noise.noise(v.co * 18)
    parts.append(tint(bootm, 0.85))
    # short leaf-base stubs round the boot
    for i in range(6):
        a = TAU * i / 6 + 0.3
        dd = Vector((math.cos(a), math.sin(a), 0.6)).normalized()
        st = sweep("stub", [top + dd * boot * 0.3, top + dd * boot * 1.2 + Vector((0, 0, -0.05))], [boot * 0.32, boot * 0.12],
                   mat("trunk"), sides=5, seg=1, caps=(None, 'round'))
        parts.append(tint(st, 0.78))
    for (yaw, elev, L, W, n, droop, lm, *rest) in fronds:
        k = rest[0] if rest else 1.0
        o = top + Vector((math.cos(yaw), math.sin(yaw), 0)) * boot * 0.4 + Vector((0, 0, boot * 0.45))
        parts += frond(o, yaw, elev, L, W, n, droop, rnd, leaf_m=lm, k=k)
    for i in range(coconuts):
        a = rnd.uniform(0, TAU) if i == 0 else a + TAU / coconuts + rnd.uniform(-0.4, 0.4)
        c = top + Vector((math.cos(a) * boot * 1.05, math.sin(a) * boot * 1.05, -boot * 0.75 - rnd.uniform(0, 0.08)))
        cm = "coconut_green" if i == coconuts - 1 else "coconut"
        co = uvsphere("coconut", 1.0, (9, 6), (0, 0, 0), scale=(cr, cr, cr * 1.12), mat=mat(cm))
        xform(co, Matrix.Translation(c) @ Matrix.Rotation(rnd.uniform(-0.4, 0.4), 4, 'X') @ Matrix.Rotation(rnd.uniform(-0.4, 0.4), 4, 'Y'))
        tint(co, lambda q, c=c: 0.85 + 0.2 * smoothstep(c.z - cr, c.z + cr, q.z))
        parts.append(co)
        parts.append(sweep("cstem", [c + Vector((0, 0, cr * 0.8)), top + (c - top) * 0.3 + Vector((0, 0, 0.02))], 0.022, mat("trunk"),
                           sides=4, seg=1, caps=(None, None)))
    return parts


def frond_set(n, rnd, L, W, n_leaf, yaw0=0.0, tiers=((0.6, 0.4), (0.25, 0.68), (0.02, 0.86)), up=1, mats=("palm", "palm_light")):
    """n fronds spread by the golden angle over a few tiers (upright young ones in the middle, old drooping ones low)."""
    out = []
    ga = math.radians(137.5)
    for i in range(n):
        tier = tiers[i % len(tiers)]
        elev = tier[0] + rnd.uniform(-0.1, 0.1)
        droop = tier[1] * rnd.uniform(0.85, 1.15)
        Li = L * rnd.uniform(0.86, 1.08) * (0.85 if i % len(tiers) == 0 else 1.0)
        out.append((yaw0 + i * ga + rnd.uniform(-0.15, 0.15), elev, Li, W, n_leaf, droop, mats[i % 2], rnd.uniform(0.94, 1.06)))
    for j in range(up):   # spear-like new leaves in the middle
        out.append((yaw0 + 1.3 + j * 2.4, 1.15, L * 0.42, W * 0.7, max(4, n_leaf // 2), 0.25, "palm_light", 1.05))
    return out


def palm_foot(rnd, rt, coconut=True, r=0.95, shell=True, roots=5):
    """A sand mound, roots, tufts of dune grass and a fallen coconut round a palm's foot."""
    parts = [sand_mound(r, 0.12, rnd.randint(0, 99), seg=18)]
    for k in range(roots):
        a = TAU * k / roots + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        root = sweep("root", [d * rt * 0.4 + Vector((0, 0, 0.3)), d * (rt + 0.08) + Vector((0, 0, 0.13)), d * (rt + 0.24) + Vector((0, 0, 0.04))],
                     [rt * 0.38, rt * 0.24, 0.02], mat("trunk"), sides=5, seg=2, caps=(None, None))
        parts.append(tint(root, 0.7))
    for k in range(3):
        a = TAU * k / 3 + rnd.uniform(-0.6, 0.6)
        rr = rt + rnd.uniform(0.3, 0.55)
        parts += dune_tuft((math.cos(a) * rr, math.sin(a) * rr, 0.06), rnd, n=rnd.randint(5, 7), h=rnd.uniform(0.3, 0.45))
    if coconut:
        a = rnd.uniform(-2.4, -0.8)
        rr = rt + 0.45
        co = uvsphere("coconut", 1.0, (10, 7), (math.cos(a) * rr, math.sin(a) * rr, 0.16), scale=(0.13, 0.13, 0.14), mat=mat("coconut"))
        parts.append(tint(co, 0.92))
    a = rnd.uniform(0, TAU)
    if shell:
        parts.append(scallop("shell", 0.07, "shell_pink", Matrix.Translation((math.cos(a) * (rt + 0.6), math.sin(a) * (rt + 0.6), 0.04)) @
                             Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z')))
    return parts


def palm(name, ctrl, r_base, r_top, fronds_n, L, W, n_leaf, seed, coconuts=3, tiers=None, foot=True, up=1):
    rnd = random.Random(seed)
    trunk, top, tt = ringed_trunk(name + "_trunk", ctrl, r_base, r_top, ring=0.32, sides=9, seed=seed)
    parts = [trunk]
    kw = {"tiers": tiers} if tiers else {}
    parts += crown(top, frond_set(fronds_n, rnd, L, W, n_leaf, yaw0=rnd.uniform(0, TAU), up=up, **kw), rnd,
                   coconuts=coconuts, cr=0.15 * r_top / 0.15, boot=r_top * 1.5)
    if foot:
        parts += palm_foot(rnd, r_base)
    return assemble(name, parts, rays=14, dist=0.6, strength=0.6)


def build_palm_a():
    ctrl = [(0, 0, -0.12), (0.04, 0.0, 1.4), (0.28, 0.03, 2.9), (0.62, 0.06, 4.1), (0.98, 0.1, 4.95)]
    return palm("palm_a", ctrl, 0.3, 0.17, 9, 2.95, 0.85, 13, 301, coconuts=3)


def build_palm_b():
    ctrl = [(0, 0, -0.12), (0.2, 0.0, 1.8), (0.7, -0.05, 3.5), (1.4, -0.08, 5.0), (2.0, -0.1, 6.15)]
    return palm("palm_b", ctrl, 0.31, 0.18, 10, 3.1, 0.85, 13, 302, coconuts=4,
                tiers=((0.58, 0.42), (0.22, 0.7), (0.0, 0.9)))


def build_palm_short():
    rnd = random.Random(303)
    ctrl = [(0, 0, -0.1), (0.06, 0.02, 0.8), (0.18, 0.05, 1.65), (0.3, 0.06, 2.1)]
    trunk, top, tt = ringed_trunk("ps_trunk", ctrl, 0.27, 0.18, ring=0.26, sides=9, flare=0.3, seed=303)
    parts = [trunk]
    parts += crown(top, frond_set(9, rnd, 1.7, 0.6, 8, yaw0=0.4, tiers=((0.9, 0.5), (0.55, 0.72), (0.28, 0.86)), up=1), rnd,
                   coconuts=0, boot=0.26)
    # a young sucker at its foot
    s0 = Vector((-0.3, -0.18, 0.05))
    for (yaw, elev, Lf) in ((-2.4, 0.9, 0.7), (-1.5, 1.05, 0.6)):
        parts += frond(s0, yaw, elev, Lf, 0.3, 7, 0.5, rnd, leaf_m="palm_light")
    parts += palm_foot(rnd, 0.24, coconut=False, r=0.75, shell=False, roots=4)
    return assemble("palm_short", parts, rays=14, dist=0.45, strength=0.6)



# ---------------------------------------------------------------- lighthouse
LH_BASE = 0.42                    # top of the stone plinth (the tower's foot)
LH_GAL = 4.85                     # the gallery deck's top
LH_R0, LH_R1 = 0.84, 0.6          # tower radius at its foot and under the gallery
LH_BANDS = 8
LH_PLINTH = 1.14                  # plinth radius
LH_G0, LH_G1 = LH_GAL + 0.26, LH_GAL + 0.92   # the lantern room's glass, bottom and top
LIGHTHOUSE_HUB = Vector((0.0, 0.0, (LH_G0 + LH_G1) / 2))


def lh_r(z):
    t = clamp((z - LH_BASE) / (LH_GAL - LH_BASE))
    return LH_R0 + (LH_R1 - LH_R0) * t + 0.05 * (1 - smoothstep(0.0, 0.35, z - LH_BASE))


def press_arch(ob, angle, z0, w, h, depth, soft=0.05):
    """Flatten a lathe wall into an arched recess facing `angle` (radians, 0 = +X), from z0 up to z0 + h."""
    wdir = Vector((math.cos(angle), math.sin(angle), 0))
    wside = Vector((-wdir.y, wdir.x, 0))
    top = z0 + h - w / 2
    for v in ob.data.vertices:
        c = v.co
        dd = c.dot(wdir)
        if dd <= depth:
            continue
        lx = c.dot(wside)
        inside = abs(lx) - w / 2 if c.z < top else math.hypot(lx, c.z - top) - w / 2
        inside = max(inside, z0 - c.z)
        k = 1 - smoothstep(-0.02, soft, inside)
        if k > 0:
            v.co -= wdir * (dd - depth) * k
    return wdir, wside


def arch_outline(w, h, n=8):
    return [(-w / 2, 0.0), (w / 2, 0.0)] + [(w / 2 * math.cos(math.pi * i / n), h - w / 2 + w / 2 * math.sin(math.pi * i / n))
                                             for i in range(n + 1)]


def arch_frame(w, h, r, y, n=10, m="wood_dark", base=0.0):
    pts = [Vector((w / 2 + r * 0.6, y, base))]
    for i in range(n + 1):
        a = math.pi * i / n
        pts.append(Vector((math.cos(a) * (w / 2 + r * 0.6), y, h - w / 2 + math.sin(a) * (w / 2 + r * 0.6))))
    pts.append(Vector((-w / 2 - r * 0.6, y, base)))
    return sweep("frame", pts, r, mat(m), sides=4, p=3.0, seg=1, caps=('flat', 'flat'), wob=0.06, wob_f=5, seed=3)


def lh_window(ob, angle, zc, w, h, glows, parts):
    """An arched window pressed into the tower: glowing glass (to `glows`), a honey frame and a sill."""
    z0 = zc - h / 2
    depth = lh_r(zc) - 0.07
    wdir, wside = press_arch(ob, angle, z0, w, h, depth)
    M = Matrix.Translation(wdir * (depth + 0.012)) @ Matrix((wside, -wdir, (0, 0, 1))).transposed().to_4x4()
    gl = prism("glass", [(x, z + z0) for x, z in arch_outline(w, h)], 0.03, mat("window_glow"))
    xform(gl, M)
    glows.append(gl)
    mul = rbox("mull", (0.026, 0.03, h * 0.9), (0, -0.02, zc - 0.02), mat("wood_dark"), 0.0)
    mul2 = rbox("mull", (w, 0.03, 0.026), (0, -0.02, zc - 0.03), mat("wood_dark"), 0.0)
    fr = arch_frame(w, h, 0.034, -0.03, base=0.0, n=7)
    xform(fr, Matrix.Translation((0, 0, z0)))
    sill = rbox("sill", (w + 0.16, 0.13, 0.05), (0, -0.07, z0 - 0.02), mat("wood"), 0.018, seg=1)
    for o in (mul, mul2, fr, sill):
        xform(o, M)
        parts.append(o)


def ring_pts(r, z, n, sag=0.0, posts=None):
    pts = []
    for i in range(n):
        a = TAU * i / n
        zz = z
        if sag and posts:
            f = (a / (TAU / posts)) % 1.0
            zz = z - sag * math.sin(math.pi * f)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, zz)))
    return pts


def lifebuoy(c, R, r, M, n=4):
    """A felt lifebuoy ring in coral and cream quarters (in the XZ plane at c, then M)."""
    ob = H.torus("buoyring", R, r, (0, 0, 0), mat("coral"), rot=(math.pi / 2, 0, 0), seg=(16, 6))
    assign_material(ob, mat("cream"), lambda cc, nn: int(((math.atan2(cc.z, cc.x) + TAU) % TAU) / (TAU / (2 * n)) + 0.5) % 2 == 1)
    tint(ob, lambda co: 0.9 + 0.1 * smoothstep(-R, R, co.z))
    xform(ob, Matrix.Translation(c) @ M)
    rope = sweep("buoyrope", [Vector((math.cos(a) * (R + r * 0.2), 0, math.sin(a) * (R + r * 0.2))) for a in [TAU * i / 12 for i in range(12)]],
                 r * 0.22, mat("rope"), sides=3, seg=1, closed=True)
    for v in rope.data.vertices:
        v.co.y -= r * 0.9
    xform(rope, Matrix.Translation(c) @ M)
    return [ob, rope]


def rope_coil(c, R, turns=3.0, r=0.028, z0=0.0, per=11):
    """A flat coil of rope lying on the ground (or a deck at z0), its loose end trailing off."""
    pts = []
    n = int(turns * per)
    for k in range(n + 1):
        t = k / n
        a = t * turns * TAU
        rr = R * (0.45 + 0.55 * t)
        pts.append(Vector(c) + Vector((math.cos(a) * rr, math.sin(a) * rr, z0 + r + r * 0.9 * (t > 0.85))))
    end = pts[-1]
    pts.append(end + Vector((R * 0.4, -R * 0.3, -r * 0.6)))
    return sweep("coil", pts, r, mat("rope"), sides=4, seg=1)


def build_lighthouse():
    rnd = random.Random(401)
    parts, glows = [], []
    # the plinth: one course of pillowy cut stones, a flat top the tower stands on
    nblock = 11

    def plinth_r(z):
        return LH_PLINTH - 0.05 * z

    prof = [(0.0, -0.05), (plinth_r(0) + 0.02, -0.05)]
    for i in range(5):
        z = LH_BASE * i / 4
        prof.append((plinth_r(z), z))
    prof += [(plinth_r(LH_BASE) - 0.05, LH_BASE + 0.02), (0.0, LH_BASE + 0.02)]

    def ashlar(rr, zz, phi):
        if zz < -0.01 or zz > LH_BASE or rr < 0.5:
            return (rr, zz)
        u = (phi / TAU) * nblock
        f = u - math.floor(u)
        v = zz / LH_BASE
        pil = (math.sin(math.pi * f) ** 0.35) * (math.sin(math.pi * min(v, 1.0)) ** 0.35)
        return (rr * (1 + 0.05 * (pil - 0.7)) + 0.025 * (MD.hash01(int(u), 3) - 0.5) * pil, zz)
    plinth = lathe("plinth", prof, seg=nblock * 3, mat=mat("stone"), radial_fn=ashlar)

    def plinth_tint(co):
        phi = math.atan2(co.y, co.x) % TAU
        u = (phi / TAU) * nblock
        f = u - math.floor(u)
        joint = 1 - math.sin(math.pi * f) ** 0.3 * (1.0 if co.z > LH_BASE - 0.02 else math.sin(math.pi * clamp(co.z / LH_BASE)) ** 0.3)
        return (0.84 + 0.14 * MD.hash01(int(u), 7)) * (1 - 0.32 * joint) * (0.86 + 0.14 * smoothstep(0, 0.3, co.z))
    tint(plinth, plinth_tint)
    parts.append(plinth)
    # the tower: soft felt bands, coral-red and cream
    bh = (LH_GAL - LH_BASE) / LH_BANDS
    prof = [(0.0, LH_BASE - 0.02), (lh_r(LH_BASE) - 0.02, LH_BASE - 0.02)]
    for k in range(LH_BANDS):
        z = LH_BASE + k * bh
        for f in (0.0, 0.2, 0.8):
            prof.append((lh_r(z + f * bh), z + f * bh))
    prof += [(lh_r(LH_GAL), LH_GAL), (0.0, LH_GAL)]

    def bands(rr, zz, phi):
        if zz < LH_BASE - 0.01 or zz > LH_GAL - 1e-3 or rr < 0.3:
            return (rr, zz)
        f = ((zz - LH_BASE) / bh) % 1.0
        return (rr * (0.988 if (f < 0.05 or f > 0.95) else 1.012), zz)
    tower = lathe("tower", prof, seg=24, mat=mat("cream"), radial_fn=bands)
    assign_material(tower, mat("stripe_red"), lambda c, n: LH_BASE < c.z < LH_GAL and int((c.z - LH_BASE) / bh) % 2 == 0)
    off = Vector((2.0, 5.0, 0))
    tint(tower, lambda co: (0.93 + 0.07 * noise.noise(co * 4 + off)) * (0.86 + 0.14 * smoothstep(LH_BASE, LH_BASE + 0.8, co.z)) *
         (0.9 if ((co.z - LH_BASE) / bh) % 1.0 < 0.04 or ((co.z - LH_BASE) / bh) % 1.0 > 0.96 else 1.0))
    # the door (front, -Y): pressed into the wall, a planked arch with straps, a frame
    DW, DH = 0.54, 0.95
    ydoor = -(lh_r(LH_BASE + 0.4) - 0.06)
    press_arch(tower, -math.pi / 2, LH_BASE - 0.05, DW + 0.04, DH + 0.06, -ydoor)
    ol = arch_outline(DW, DH, 10)
    for k in range(3):
        x0 = -DW / 2 + k * DW / 3 + 0.006
        x1 = x0 + DW / 3 - 0.012
        pl = prism("plank", [(max(x0, min(x1, px)), pz + LH_BASE) for px, pz in ol], 0.05, mat("wood"), y=ydoor - 0.01)
        tint(pl, lambda co, k=k: (0.86 + 0.07 * k) * (0.92 + 0.08 * noise.noise(Vector((co.x * 20, 0, co.z * 2)))))
        parts.append(pl)
    for z in (0.25, 0.68):
        parts.append(rbox("strap", (DW * 0.86, 0.02, 0.045), (0, ydoor - 0.04, LH_BASE + z), mat("iron"), 0.01, seg=1))
    parts.append(H.torus("pull", 0.04, 0.009, (0.15, ydoor - 0.055, LH_BASE + 0.47), mat("brass"), seg=(8, 3)))
    fr = arch_frame(DW, DH, 0.055, ydoor - 0.025, base=-0.02)
    xform(fr, Matrix.Translation((0, 0, LH_BASE)))
    parts.append(tint(fr, 0.95))
    # steps up to the plinth's ledge
    for k, (top, y) in enumerate(((LH_BASE - 0.14, -LH_PLINTH - 0.12), (LH_BASE - 0.28, -LH_PLINTH - 0.36))):
        st = rbox("step", (DW + 0.42 - 0.08 * k, 0.3, top + 0.04), (0, y, (top - 0.04) / 2), mat("stone"), 0.04, seg=1,
                  jitter=0.012, seed=5 + k)
        st["tint"] = [0.95 * stone_tint(v.co, Vector((2 + k, 2, 0))) for v in st.data.vertices]
        parts.append(st)
    # windows: one above the door, one up the side, one round the back
    lh_window(tower, -math.pi / 2, 2.75, 0.28, 0.42, glows, parts)
    lh_window(tower, -math.pi / 2 + 1.0, 3.95, 0.24, 0.36, glows, parts)

    parts.append(tower)
    # a lifebuoy hung by the door
    a = -math.pi / 2 + 0.62
    zc = 1.45
    rr = lh_r(zc) + 0.07
    M = Matrix.Rotation(a + math.pi / 2, 4, 'Z')
    parts += lifebuoy(Vector((math.cos(a) * rr, math.sin(a) * rr, zc)), 0.17, 0.055, M)
    parts.append(sweep("peg", [Vector((math.cos(a) * (rr - 0.1), math.sin(a) * (rr - 0.1), zc + 0.2)),
                               Vector((math.cos(a) * (rr + 0.03), math.sin(a) * (rr + 0.03), zc + 0.21))], 0.022, mat("wood_dark"), sides=5, seg=1))
    # the gallery: a planked deck on brackets, a railing of posts with a rail and a rope
    zg = LH_GAL
    deck = lathe("deck", [(0.0, zg - 0.11), (0.98, zg - 0.11), (1.01, zg - 0.07), (0.99, zg), (0.0, zg)], seg=28, mat=mat("wood"))
    tint(deck, lambda co: (0.86 + 0.14 * MD.hash01(int((math.atan2(co.y, co.x) % TAU) / TAU * 28), 2)) *
         (0.85 if co.z < zg - 0.02 else 1.0))
    parts.append(deck)
    for i in range(7):
        a = TAU * (i + 0.5) / 7
        d = Vector((math.cos(a), math.sin(a), 0))
        z0 = zg - 0.55

        br = sweep("bracket", [d * (lh_r(z0) - 0.03) + Vector((0, 0, z0)), d * (lh_r(zg - 0.25) + 0.12) + Vector((0, 0, zg - 0.2)),
                               d * 0.9 + Vector((0, 0, zg - 0.1))], [0.04, 0.05, 0.055], mat("wood_dark"), sides=4, p=3.0, seg=1,
                   caps=('flat', 'flat'))
        parts.append(tint(br, 0.9))
    NP = 12
    for i in range(NP):
        a = TAU * i / NP
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(tint(sweep("rpost", [d * 0.92 + Vector((0, 0, zg - 0.02)), d * 0.92 + Vector((0, 0, zg + 0.4))], 0.027,
                                mat("wood"), sides=4, p=3.0, seg=1, caps=(None, 'flat')), 0.95))
    parts.append(tint(sweep("rail", ring_pts(0.92, zg + 0.41, 21), 0.034, mat("wood_light"), sides=5, seg=1, closed=True), 1.0))
    parts.append(sweep("rrope", ring_pts(0.925, zg + 0.22, 28, sag=0.035, posts=NP), 0.016, mat("rope"), sides=3, seg=1, closed=True))
    # the lantern room: a cream drum, eight glowing panes between dark mullions, brass rings
    parts.append(tint(lathe("drum", [(0.0, zg), (0.52, zg), (0.52, LH_G0 - 0.03), (0.49, LH_G0), (0.0, LH_G0)], seg=16, mat=mat("cream")),
                      lambda co: 0.85 + 0.15 * smoothstep(zg, LH_G0, co.z)))
    gl = lathe("lampglass", [(0.0, LH_G0), (0.45, LH_G0), (0.45, LH_G1), (0.0, LH_G1)], seg=8, mat=mat("window_glow"))
    glows.append(gl)
    for i in range(8):
        a = TAU * i / 8
        d = Vector((math.cos(a), math.sin(a), 0)) * 0.455
        parts.append(sweep("mullion", [d + Vector((0, 0, LH_G0 - 0.02)), d + Vector((0, 0, LH_G1 + 0.02))], 0.03, mat("roof_wood"),
                           sides=4, p=3.0, seg=1, caps=(None, None)))
    for z in (LH_G0, LH_G1):
        parts.append(H.torus("lring", 0.47, 0.03, (0, 0, z), mat("brass"), seg=(12, 3)))
    # the roof: dark honey-wood shingles curving up to a brass ball, a spike and a little fish weathervane
    z0 = LH_G1 + 0.01
    rp = [(0.0, z0), (0.66, z0), (0.68, z0 + 0.06)]
    n = 9
    for i in range(1, n + 1):
        t = i / n
        r = 0.68 * (1 - t) ** 1.25 * (1 + 0.18 * math.sin(math.pi * t) ** 1.5)
        rp.append((r, z0 + 0.06 + t * 0.78))
    rp[-1] = (0.0, rp[-1][1])
    apex = rp[-1][1]

    def shingle(rr, zz, phi):
        t = (zz - z0 - 0.06) / 0.11
        saw = t - math.floor(t)
        return (rr * (1 + 0.06 * (1 - saw) * smoothstep(z0 + 0.04, z0 + 0.1, zz) * smoothstep(0.02, 0.15, rr)), zz)
    roof = lathe("roof", rp, seg=16, mat=mat("roof_wood"), radial_fn=shingle)
    tint(roof, lambda co: (0.82 + 0.18 * MD.hash01(int((co.z - z0) / 0.11), int((math.atan2(co.y, co.x) % TAU) / TAU * 16))) *
         (0.78 + 0.22 * (((co.z - z0) / 0.11) % 1.0)))
    parts.append(roof)
    parts.append(uvsphere("ball", 0.085, (10, 6), (0, 0, apex + 0.05), mat=mat("brass")))
    parts.append(sweep("spike", [(0, 0, apex + 0.1), (0, 0, apex + 0.42)], [0.018, 0.0], mat("brass"), sides=5, seg=1))
    fish = prism("fish", [(-0.15, 0.0), (-0.05, 0.055), (0.07, 0.04), (0.13, 0.0), (0.07, -0.04), (-0.05, -0.055), (-0.15, 0.0),
                          (-0.2, 0.06), (-0.2, -0.06)], 0.012, mat("brass"))
    for v in fish.data.vertices:
        v.co.z += apex + 0.3
    parts.append(fish)
    parts.append(sweep("vbar", [(-0.12, 0, apex + 0.3), (0.12, 0, apex + 0.3)], 0.008, mat("brass"), sides=4, seg=1))
    # warm mossy rocks hugging the plinth (the front left open for the steps), moss, grass and bits
    rocks = []
    for k, (pos, blobs, tgt) in enumerate((
            ((-1.05, 0.5, 0), [((0, 0, 0.4), (0.58, 0.5, 0.5)), ((0.25, 0.18, 0.62), (0.34, 0.3, 0.32))], 280),
            ((0.9, 0.72, 0), [((0, 0, 0.36), (0.6, 0.45, 0.42)), ((-0.25, 0.05, 0.52), (0.3, 0.28, 0.28))], 260),
            ((1.25, -0.4, 0), [((0, 0, 0.24), (0.38, 0.34, 0.3))], 130),
            ((0.0, 1.2, 0), [((0, 0, 0.26), (0.48, 0.34, 0.32))], 140))):
        r_ = rock(f"lrock{k}", blobs, 40 + k, target=tgt, voxel=0.035)
        xform(r_, Matrix.Translation(pos))
        o = Vector((k * 5.0, 2.0, 0))
        r_["tint"] = [stone_tint(v.co, o) for v in r_.data.vertices]
        rocks.append(r_)
        parts.append(r_)
    for k, r_ in enumerate(rocks[:2] + rocks[3:]):
        h = max(v.co.z for v in r_.data.vertices)
        mo, spots = moss_cushions(r_, rnd, 10, r=(0.08, 0.13), zmin=0.4 * h, nz=0.45, flat=0.5, target=80, min_d=0.06, patches=1, patch_r=0.36)
        if mo:
            parts.append(mo)
            for c in spots[:2]:
                parts.append(blossom("bl", c + Vector((0, 0, 0.05)), (0, 0, 1), 0.045, mat("petal_white"), seg=10))
    mo, _ = moss_cushions(plinth, rnd, 7, r=(0.07, 0.11), zmin=LH_BASE - 0.05, nz=0.7, flat=0.45, target=160, min_d=0.06, patches=2,
                          patch_r=0.22, pred=lambda c, n: math.hypot(c.x, c.y) > LH_R0 + 0.06 and c.y > -0.3)
    if mo:
        parts.append(mo)
    for pos in ((-0.62, -1.2), (0.68, -1.25), (1.5, 0.2), (-1.55, -0.1)):
        parts += dune_tuft((pos[0], pos[1], 0.0), rnd, n=rnd.randint(5, 6), h=rnd.uniform(0.3, 0.45))
    parts += thrift((-0.5, -1.38, 0), 0.24, rnd)
    parts += thrift((0.55, -1.42, 0), 0.2, rnd)
    parts.append(rope_coil((-0.82, -0.85, 0), 0.14, z0=0.0, turns=2.5, per=9))

    house = assemble("lighthouse", parts, rays=14, dist=0.6, strength=0.6)
    win = join(glows, "lighthouse_window")
    set_point_colors(win, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    return house, win



# ---------------------------------------------------------------- beach huts
def plank_wall(name, origin, u, nrm, x0, x1, z0, top, m, rnd, holes=(), pw=0.17, gap=0.014, depth=0.05, kmin=0.88):
    """A wall of vertical planks. Local frame: u runs along the wall, nrm points out of it, z up; planks span
    x0..x1 (along u) from z0 up to top(x) (a function, for gables). holes: (xa, xb, za, zb) rectangles left open
    (a plank crossing one is cut into the pieces below and above it)."""
    origin, u, nrm = Vector(origin), Vector(u).normalized(), Vector(nrm).normalized()
    parts = []
    n = max(1, round((x1 - x0) / pw))
    w = (x1 - x0) / n
    edges = sorted(set([x0 + w * i for i in range(n + 1)] + [h[0] for h in holes] + [h[1] for h in holes]))
    edges = [e for e in edges if x0 - 1e-6 <= e <= x1 + 1e-6]
    merged = [edges[0]]
    for e in edges[1:]:
        if e - merged[-1] > 0.05:
            merged.append(e)
        else:
            merged[-1] = e if e in (x0, x1) else merged[-1]
    for a, b in zip(merged, merged[1:]):
        a2, b2 = a + gap / 2, b - gap / 2
        mid = (a + b) / 2
        spans = [(z0, None)]
        for (xa, xb, za, zb) in holes:
            if xa - 1e-6 <= mid <= xb + 1e-6:
                spans = [(z0, za), (zb, None)]
        for (lo, hi) in spans:
            if hi is not None and hi - lo < 0.03:
                continue
            xs = [b2, a2]
            if hi is None:
                tops = [(b2, top(b2))]
                if a2 < 0 < b2:
                    tops.append((0.0, top(0.0)))
                tops.append((a2, top(a2)))
            else:
                tops = [(b2, hi), (a2, hi)]
            if tops[0][1] - lo < 0.03:
                continue
            outline = [(a2, lo), (b2, lo)] + tops
            pl = prism(name, outline, depth, mat(m))
            k = rnd.uniform(kmin, 1.04)
            M = Matrix.Translation(origin) @ Matrix((u, -nrm, (0, 0, 1))).transposed().to_4x4() @ Matrix.Translation((0, -depth / 2, 0))
            # prism() extrudes along its local Y; the local -Y face is the outer face (towards nrm)
            xform(pl, M)
            tint(pl, lambda co, k=k: k * (0.9 + 0.1 * noise.noise(Vector((co.x * 3, co.y * 3, co.z * 9)))))
            parts.append(pl)
    return parts


def wall_at(origin, u, nrm, x, z, out=0.0):
    return Vector(origin) + Vector(u).normalized() * x + Vector((0, 0, z)) + Vector(nrm).normalized() * out


def frame_xform(origin, u, nrm, x, z, out):
    u, nrm = Vector(u).normalized(), Vector(nrm).normalized()
    return Matrix.Translation(wall_at(origin, u, nrm, x, z, out)) @ Matrix((u, -nrm, (0, 0, 1))).transposed().to_4x4()


def round_window(M, R, glows, trim="cream", bars=True):
    """A round porthole window facing -Y (local), moved by M: glowing glass, a felt-rolled trim ring, a cross."""
    gl = H.cyl("rglass", R, 0.03, (0, 0.0, 0), mat("window_glow"), seg=14, rot=(math.pi / 2, 0, 0))
    xform(gl, M)
    glows.append(gl)
    parts = [H.torus("rtrim", R + 0.02, 0.035, (0, -0.02, 0), mat(trim), rot=(math.pi / 2, 0, 0), seg=(14, 4))]
    if bars:
        parts.append(rbox("rbar", (2 * R, 0.022, 0.022), (0, -0.02, 0), mat(trim), 0.0))
        parts.append(rbox("rbar", (0.022, 0.022, 2 * R), (0, -0.02, 0), mat(trim), 0.0))
    for o in parts:
        xform(o, M)
    return parts


def square_window(M, w, h, glows, trim="cream", sill=True, shutters=None, rnd=None):
    gl = rbox("sglass", (w, 0.03, h), (0, 0.0, 0), mat("window_glow"), 0.0)
    xform(gl, M)
    glows.append(gl)
    fw = 0.055
    parts = []
    for sx in (-1, 1):
        parts.append(rbox("sframe", (fw, 0.05, h + 2 * fw), (sx * (w / 2 + fw / 2), -0.02, 0), mat(trim), 0.0))
    for sz in (-1, 1):
        parts.append(rbox("sframe", (w + 2 * fw + 0.02, 0.055, fw), (0, -0.022, sz * (h / 2 + fw / 2)), mat(trim), 0.0))
    parts.append(rbox("smull", (0.024, 0.03, h), (0, -0.018, 0), mat(trim), 0.0))
    parts.append(rbox("smull", (w, 0.03, 0.024), (0, -0.018, 0), mat(trim), 0.0))
    if sill:
        parts.append(rbox("ssill", (w + 0.2, 0.12, 0.045), (0, -0.06, -h / 2 - fw - 0.01), mat(trim), 0.015, seg=1))
    if shutters:
        for sx in (-1, 1):
            sw = w * 0.5 + 0.02
            sh = rbox("shutter", (sw, 0.035, h + 0.06), (sx * (w / 2 + fw + sw / 2 + 0.02), -0.03, 0), mat(shutters), 0.01, seg=1)
            tint(sh, lambda co: 0.92 + 0.1 * abs(math.sin(co.z * 60)))
            parts.append(sh)
            for z in (-h * 0.25, h * 0.25):
                parts.append(rbox("slat", (sw * 0.8, 0.012, 0.02), (sx * (w / 2 + fw + sw / 2 + 0.02), -0.05, z), mat("cream"), 0.0))
    for o in parts:
        xform(o, M)
    return parts


def plank_door(M, w, h, m, trim, knob=(0.13, 0.45), round_top=False):
    """A plank door facing -Y (local; bottom centre at the origin), with a trim frame, moved by M."""
    parts = []
    ol = arch_outline(w, h, 8) if round_top else [(-w / 2, 0.0), (w / 2, 0.0), (w / 2, h), (-w / 2, h)]
    for k in range(3):
        x0 = -w / 2 + k * w / 3 + 0.006
        x1 = x0 + w / 3 - 0.012
        pl = prism("dplank", [(max(x0, min(x1, px)), pz) for px, pz in ol], 0.045, mat(m), y=-0.01)
        tint(pl, lambda co, k=k: (0.88 + 0.06 * k) * (0.93 + 0.07 * noise.noise(Vector((co.x * 20, 0, co.z * 3)))))
        parts.append(pl)
    for z in (h * 0.22, h * 0.68):
        parts.append(rbox("dbatten", (w * 0.86, 0.02, 0.05), (0, -0.04, z), mat(m), 0.008, seg=1))
    parts.append(uvsphere("knob", 0.03, (8, 5), (knob[0], -0.055, knob[1]), mat=mat("brass")))
    if round_top:
        fr = arch_frame(w, h, 0.045, -0.02, n=8, m=trim, base=0.0)
        parts.append(fr)
    else:
        for sx in (-1, 1):
            parts.append(rbox("dframe", (0.07, 0.06, h + 0.07), (sx * (w / 2 + 0.035), -0.02, h / 2), mat(trim), 0.015, seg=1))
        parts.append(rbox("dframe", (w + 0.2, 0.065, 0.08), (0, -0.022, h + 0.04), mat(trim), 0.015, seg=1))
    for o in parts:
        xform(o, M)
    return parts


def fringe(spots, rnd, L=(0.16, 0.24), w=0.06, per=2, m="thatch", name="fringe"):
    """Rows of flat palm-thatch strands: from each (point, direction, outward) spot a few blades fan along the
    direction and bow outward (like MD.straw_fringe, but wider leafy strands, any material)."""
    parts = []
    for p, dd, od in spots:
        p, dd, od = Vector(p), Vector(dd).normalized(), Vector(od).normalized()
        side = dd.cross(od).normalized()
        for j in range(per):
            l = rnd.uniform(*L)
            d = (dd + side * rnd.uniform(-0.25, 0.25) + od * rnd.uniform(0.05, 0.2)).normalized()
            q = p + side * ((j - (per - 1) / 2) * w * 0.9 + rnd.uniform(-0.015, 0.015))
            b = sweep(name, [q - d * 0.05, q + d * l * 0.45 + od * 0.03, q + d * l], [w, w * 0.85, 0.0], mat(m), sides=3, seg=1,
                      flat=0.3, caps=(None, None), up=tuple(od))
            tint(b, lambda co, q=q, l=l: 0.66 + 0.4 * smoothstep(q.z - l, q.z, co.z) + 0.05 * noise.noise(co * 30))
            parts.append(b)
    return parts


def shag(ob, rnd, amp=0.03, target=None, course=None):
    """Rough up a thatch slab: lumpy, streaky, bundled straw (displacement along the normals). course = (z_top,
    course height): lays the outer surface in overlapping courses, each thickening to a shaggy lower edge."""
    off = Vector((rnd.uniform(0, 30), rnd.uniform(0, 30), 0))

    def phase(c):
        zt, ch = course
        return ((zt - (c.z + 0.025 * math.sin(c.x * 9 + c.y * 4) + 0.012 * noise.noise(c * 7 + off))) / ch) % 1.0
    for v in ob.data.vertices:
        n = v.normal.copy()
        c = v.co.copy()
        push = amp * noise.noise(c * 5 + off) + amp * 0.5 * noise.noise(Vector((c.x * 9, c.y * 9, c.z * 2)) + off)
        if course and n.z > 0.2:
            push += 0.045 * phase(c) ** 1.6 * smoothstep(0.2, 0.5, n.z)
        v.co = c + n * push
    soften(ob, voxel=0, smooth_iters=1, smooth_factor=0.25, target_faces=target)

    def tone(co, n):
        k = (0.86 + 0.12 * noise.noise(Vector((co.x * 8, co.y * 8, co.z * 2)) + off))
        if course and n.z > 0.2:
            k *= 0.72 + 0.34 * phase(co) ** 0.7
        return k * (1.0 if n.z > -0.2 else 0.6)
    tint_n(ob, tone)
    return ob


def gable_thatch(rnd, half_w, y0, y1, ze, zr, T):
    """A shaggy palm-thatch gable roof, ridge along Y from y0 (front) to y1 (back); eaves at x = +-half_w (outer
    top edge at height ze), outer ridge at zr, thickness T. Returns (parts, roof object)."""
    out = [(-half_w, ze), (0.0, zr), (half_w, ze), (half_w - 0.05, ze - T), (0.0, zr - T), (-half_w + 0.05, ze - T)]
    roof = soft_prism_x("thatch", out, y0, y1, mat("thatch"), bevel=0)
    for v in roof.data.vertices:   # extruded along X with the outline in YZ: turn it so the ridge runs along Y
        v.co = Vector((v.co.y, v.co.x, v.co.z))
    roof.data.flip_normals()
    soften(roof, voxel=0.035, smooth_iters=3, smooth_factor=0.5)
    shag(roof, rnd, amp=0.025, target=950, course=(zr + 0.04, 0.17))
    parts = [roof]
    t = (zr - ze) / half_w
    ridge = sweep("ridge", [(0, y0 - 0.06, zr - 0.02), (0.01, (y0 + y1) / 2, zr + 0.015), (0, y1 + 0.06, zr - 0.02)], 0.11, mat("thatch"),
                  sides=8, seg=3, flat=0.8, wob=0.12, wob_f=5.0, seed=21)
    parts.append(tint(ridge, lambda co: 0.72 + 0.12 * noise.noise(co * 7)))
    for sx in (-1, 1):
        down = Vector((sx * math.cos(math.atan(t)), 0, -math.sin(math.atan(t))))
        n_out = Vector((sx * math.sin(math.atan(t)), 0, math.cos(math.atan(t))))
        L = y1 - y0
        nx = int(L / 0.07)
        spots = [((sx * (half_w - 0.04), y0 + L * (i + 0.5) / nx, ze - 0.08), (sx * 0.3, 0, -1), (sx, 0, 0)) for i in range(nx)]
        parts += fringe(spots, rnd, L=(0.18, 0.26), w=0.065, per=1)
        spots = [((sx * 0.08, y0 + L * (i + 0.5) / 9, zr - 0.05), down, n_out) for i in range(9)]
        parts += fringe(spots, rnd, L=(0.12, 0.18), w=0.055, per=1)
    # shaggy verges down the gable ends
    for yy, sy in ((y0, -1), (y1, 1)):
        for sx in (-1, 1):
            spots = []
            for i in range(6):
                xx = sx * (0.12 + (half_w - 0.2) * (i + 0.5) / 6)
                zz = zr - abs(xx) * t - T * 0.5
                spots.append((Vector((xx, yy + sy * 0.03, zz)), (0, sy * 0.4, -1), (0, sy, 0)))
            parts += fringe(spots, rnd, L=(0.14, 0.2), w=0.07, per=1)
    return parts, roof


def crossed_poles(c, sy, h=0.42):
    """Two poles crossing in an X above a ridge end (tiki style), lashed where they cross."""
    c = Vector(c)
    parts = []
    for sx in (-1, 1):
        a = c + Vector((sx * 0.22, 0, -0.18))
        b = c + Vector((-sx * 0.16, sy * 0.04, h * 0.6))
        parts.append(tint(sweep("pole", [a, b], [0.035, 0.028], mat("wood"), sides=5, seg=1, caps=('round', 'round')), 0.9))
    parts.append(lash_loop(c + Vector((0, 0, 0.05)), (0, 1, 0), (1, 0, 0), 0.05, 0.05, r=0.012, n=8))
    return parts


def stilts(pts, z_top, r=0.055, rnd=None):
    parts = []
    for (x, y) in pts:
        p = sweep("stilt", [(x, y, -0.12), (x + 0.005, y, z_top * 0.5), (x, y, z_top)], [r * 1.1, r, r * 0.95], mat("wood"), sides=6,
                  seg=1, caps=(None, 'flat'), wob=0.08, seed=int(x * 10 + y * 7))
        parts.append(tint(p, lambda co: 0.82 + 0.16 * smoothstep(-0.1, z_top, co.z)))
    return parts


def shell_string(top, n, rnd, drop=0.62):
    """A cord hanging from a nail with little shells threaded on it (scallops and spirals)."""
    top = Vector(top)
    bot = top - Vector((0, 0, drop))
    parts = [sweep("cord", [top, top.lerp(bot, 0.5) + Vector((0.008, -0.004, 0)), bot], 0.006, mat("rope"), sides=3, seg=1),
             uvsphere("nail", 0.018, (6, 4), tuple(top + Vector((0, 0.0, 0.01))), mat=mat("brass"))]
    mats = ("shell_pink", "cream", "peach", "shell_pink", "cream", "sand_light")
    for i in range(n):
        p = top.lerp(bot, (i + 0.8) / n)
        m = mats[i % len(mats)]
        if i % 2 == 0:
            parts.append(scallop("sshell", 0.06, m, Matrix.Translation(p + Vector((0, -0.015, -0.02))) @ Matrix.Rotation(-math.pi / 2 + 0.25, 4, 'X')
                                 @ Matrix.Rotation(rnd.uniform(-0.3, 0.3) + math.pi, 4, 'Z'), ribs=5))
        else:
            parts.append(spiral_shell("sspiral", 0.085, 0.028, m, Matrix.Translation(p + Vector((0, -0.02, 0.03))) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'),
                                      turns=2.0, per=6, sides=5))
    return parts


def surfboard(base, top, w, m="coral", stripe="cream"):
    """A felt surfboard leaning from base (on the ground) to top (resting on a wall)."""
    base, top = Vector(base), Vector(top)
    L = (top - base).length
    ob = uvsphere("board", 1.0, (12, 8), (0, 0, 0), scale=(w / 2, 0.035, L / 2), mat=mat(m))
    for v in ob.data.vertices:
        v.co.x *= 1 - 0.35 * max(0.0, v.co.z / (L / 2)) ** 2   # a pointier nose
    st = rbox("stripe", (w * 0.16, 0.074, L * 0.9), (0, 0, 0), mat(stripe), 0.01, seg=1)
    fin = prism("fin", [(-0.06, 0.0), (0.06, 0.0), (0.0, 0.1)], 0.015, mat(stripe))
    for v in fin.data.vertices:
        v.co = Vector((v.co.y, -0.035 - v.co.z, v.co.x - L / 2 + 0.16))
    b = join_t([ob, st, fin], "surfboard")
    d = (top - base).normalized()
    R = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    xform(b, Matrix.Translation((base + top) / 2) @ R)
    tint(b, lambda co: 0.88 + 0.12 * smoothstep(0, 1.4, co.z))
    return b


HUT_A = dict(W=1.5, D=1.25, FZ=0.36, WT=1.46, pitch=math.radians(40), ovx=0.28, porch=0.62, T=0.3)


def build_beach_hut():
    rnd = random.Random(501)
    C = HUT_A
    W, D, FZ, WT, T = C["W"], C["D"], C["FZ"], C["WT"], C["T"]
    tp = math.tan(C["pitch"])
    hw = W / 2 + C["ovx"]
    zr = WT + T + (W / 2) * tp + 0.02
    ze = zr - hw * tp
    yf, yb = -D / 2, D / 2
    y_roof0 = yf - C["porch"]
    parts, glows = [], []

    def gtop(x):
        return min(WT + (W / 2 - abs(x)) * tp, zr - T - 0.03)
    # walls: sky-blue planks (the front and back are gables), a dark core behind the gaps
    parts.append(rbox("core", (W - 0.08, D - 0.08, WT - FZ), (0, 0, (FZ + WT) / 2), mat("wood_dark"), 0.0))
    DW, DH, dx = 0.42, 0.9, 0.24
    parts += plank_wall("plank", (0, yf, 0), (1, 0, 0), (0, -1, 0), -W / 2, W / 2, FZ - 0.02, gtop, "sky", rnd,
                        holes=[(dx - DW / 2 - 0.02, dx + DW / 2 + 0.02, FZ - 0.02, FZ + DH + 0.02)])
    parts += plank_wall("plank", (0, yb, 0), (-1, 0, 0), (0, 1, 0), -W / 2, W / 2, FZ - 0.02, gtop, "sky", rnd)
    for sx in (-1, 1):
        holes = [(-0.18, 0.18, FZ + 0.42, FZ + 0.8)] if sx > 0 else []
        parts += plank_wall("plank", (sx * W / 2, 0, 0), (0, sx, 0), (sx, 0, 0), -D / 2, D / 2, FZ - 0.02, lambda x: WT, "sky", rnd,
                            holes=holes)
    # cream corner boards and a skirt board
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(tint(rbox("corner", (0.09, 0.09, WT - FZ + 0.05), (sx * (W / 2 + 0.01), sy * (D / 2 + 0.01), (FZ + WT) / 2),
                                   mat("cream"), 0.02, seg=1), 0.96))
    for sy in (-1, 1):
        parts.append(rbox("skirt", (W + 0.1, 0.07, 0.1), (0, sy * (D / 2 + 0.035), FZ + 0.03), mat("cream"), 0.0))
    for sx in (-1, 1):
        parts.append(rbox("skirt", (0.07, D + 0.1, 0.1), (sx * (W / 2 + 0.035), 0, FZ + 0.03), mat("cream"), 0.0))
    # the door (butter yellow), the round window, a porthole up in the gable, a square window on the right side
    parts += plank_door(Matrix.Translation((dx, yf - 0.03, FZ)), DW, DH, "butter", "cream")
    parts += round_window(Matrix.Translation((-0.38, yf - 0.035, FZ + 0.6)), 0.16, glows)
    parts += round_window(Matrix.Translation((0.0, yf - 0.035, gtop(0) - 0.3)), 0.09, glows, bars=False)
    parts += square_window(Matrix.Translation((W / 2 + 0.035, 0.0, FZ + 0.61)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'), 0.32, 0.34, glows)
    # floor, porch deck, stilts, porch posts holding up the roof, two steps
    parts.append(tint(rbox("floor", (W + 0.14, D + 0.14, 0.08), (0, 0, FZ - 0.05), mat("wood"), 0.02, seg=1), 0.85))
    np_ = 5
    for i in range(np_):
        y = yf - 0.07 - (C["porch"] - 0.04) * (i + 0.5) / np_
        pl = rbox("deck", (W + 0.1, (C["porch"] - 0.04) / np_ - 0.018, 0.06), (rnd.uniform(-0.01, 0.01), y, FZ - 0.03), mat("wood"), 0.012,
                  seg=1, jitter=0.003, seed=i)
        parts.append(tint(pl, rnd.uniform(0.86, 1.04)))
    parts.append(tint(rbox("joist", (W + 0.1, C["porch"], 0.06), (0, yf - C["porch"] / 2, FZ - 0.1), mat("wood_dark"), 0.01, seg=1), 0.8))
    parts += stilts([(sx * (W / 2 - 0.05), sy * (D / 2 - 0.05)) for sx in (-1, 1) for sy in (-1, 1)], FZ - 0.06)
    for sx in (-1, 1):
        x, y = sx * (W / 2 - 0.02), yf - C["porch"] + 0.06
        top = zr - T - (W / 2 - 0.02) * tp + 0.04
        p = sweep("ppost", [(x, y, -0.12), (x, y, FZ), (x + sx * 0.01, y, top)], [0.055, 0.05, 0.048], mat("wood"), sides=6, seg=1,
                  caps=(None, 'flat'), wob=0.08, seed=7 + sx)
        parts.append(tint(p, lambda co: 0.85 + 0.15 * smoothstep(0, 1.5, co.z)))
        parts.append(rope_wrap((x, y, top - 0.12), (0, 0, 1), 0.06, 0.06, 1.5, r=0.012))
    parts.append(tint(sweep("beam", [(-W / 2 - 0.08, yf - C["porch"] + 0.06, zr - T - (W / 2) * tp + 0.02),
                                     (0, yf - C["porch"] + 0.06, zr - T - 0.06), (W / 2 + 0.08, yf - C["porch"] + 0.06, zr - T - (W / 2) * tp + 0.02)],
                                    0.045, mat("wood"), sides=5, p=3.0, seg=1), 0.9))
    for k, (top_, y) in enumerate(((FZ - 0.13, yf - C["porch"] - 0.13), (FZ - 0.25, yf - C["porch"] - 0.36))):
        st = rbox("step", (0.62, 0.24, 0.05), (dx * 0.5, y, top_ - 0.025), mat("wood"), 0.012, seg=1)
        parts.append(tint(st, 0.95 - 0.04 * k))
    for sx in (-1, 1):
        parts.append(tint(sweep("stringer", [(dx * 0.5 + sx * 0.28, yf - C["porch"] + 0.02, FZ - 0.06), (dx * 0.5 + sx * 0.28, yf - C["porch"] - 0.5, -0.02)],
                                0.03, mat("wood_dark"), sides=4, p=3.0, seg=1), 0.85))
    # the roof: shaggy palm thatch, crossed poles at the ridge ends
    rp, roof = gable_thatch(rnd, hw, y_roof0, yb + 0.25, ze, zr, T)
    parts += rp
    parts += crossed_poles((0, y_roof0 - 0.02, zr + 0.06), -1)
    parts += crossed_poles((0, yb + 0.27, zr + 0.06), 1)
    # a string of shells by the door, a surfboard against the left wall, grass and a shell in the sand
    parts += shell_string((dx + DW / 2 + 0.17, yf - 0.06, FZ + 1.0), 4, rnd, drop=0.56)
    parts.append(surfboard((-W / 2 - 0.42, -0.15, 0.02), (-W / 2 - 0.06, -0.05, 1.38), 0.32))
    for pos in ((-W / 2 - 0.2, yf - 0.35), (W / 2 + 0.25, yf - 0.2), (-0.55, yf - C["porch"] - 0.3)):
        parts += dune_tuft((pos[0], pos[1], 0), rnd, n=5, h=rnd.uniform(0.28, 0.4))
    hut = assemble("beach_hut", parts, rays=14, dist=0.5, strength=0.6)
    win = join(glows, "beach_hut_window")
    set_point_colors(win, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    return hut, win


def hip_thatch(rnd, ax, ay, ze, apex, T, p=4.5):
    """A shaggy hipped (soft pyramid) palm-thatch roof: eave half-sizes ax, ay at height ze, up to apex."""
    prof = [(0.0, apex), (0.18, apex - 0.06 * (apex - ze)), (0.45, ze + 0.62 * (apex - ze)), (0.75, ze + 0.3 * (apex - ze)),
            (1.0, ze), (0.99, ze - 0.06), (0.95, ze - T * 0.8), (0.5, ze - T * 0.7 + 0.25 * (apex - ze) * 0.5), (0.0, apex - T)]
    roof = lathe("thatch", prof, seg=28, mat=mat("thatch"), radial_fn=lambda rr, zz, phi: (rr * squircle_r(phi, p), zz))
    for v in roof.data.vertices:
        v.co.x *= ax
        v.co.y *= ay
    soften(roof, voxel=0.035, smooth_iters=3, smooth_factor=0.5)
    shag(roof, rnd, amp=0.025, target=950, course=(apex + 0.02, 0.17))
    parts = [roof]
    # a shaggy fringe round the eave
    for ring_k, (L, per, step) in ((1.0, ((0.18, 0.26), 1, 0.065)),):
        perim = 2 * (ax + ay) * ring_k
        n = int(perim / step)
        spots = []
        for i in range(n):
            a = TAU * (i + 0.5) / n
            r_ = squircle_r(a, p)
            q = Vector((math.cos(a) * r_ * ax * ring_k, math.sin(a) * r_ * ay * ring_k, 0))
            od = Vector((math.cos(a) / ax, math.sin(a) / ay, 0)).normalized()
            if ring_k == 1.0:
                spots.append((q * 0.97 + Vector((0, 0, ze - 0.08)), od * 0.3 + Vector((0, 0, -1)), od))
            else:
                hit, loc, nrm, _ = roof.ray_cast(q + Vector((0, 0, 6.0)), Vector((0, 0, -1)))
                if hit:
                    dn = (od - Vector((0, 0, 1)) * 0.9).normalized()
                    spots.append((loc - nrm * 0.02, dn, nrm))
        parts += fringe(spots, rnd, L=L, w=0.06, per=per)
    # the topknot: a bundle of strands tied with rope, and a wooden knob
    top = Vector((0, 0, apex - 0.04))
    for i in range(9):
        a = TAU * i / 9 + rnd.uniform(-0.2, 0.2)
        d = Vector((math.cos(a) * 0.55, math.sin(a) * 0.55, 1.0)).normalized()
        b = sweep("knot", [top - d * 0.03, top + d * 0.14 + Vector((0, 0, 0.02)), top + d * 0.24 + Vector((math.cos(a), math.sin(a), 0)) * 0.08 - Vector((0, 0, 0.04))],
                  [0.04, 0.034, 0.0], mat("thatch"), sides=3, seg=1, flat=0.35, caps=(None, None), up=(math.cos(a), math.sin(a), 0))
        parts.append(tint(b, 0.9))
    parts.append(H.torus("tie", 0.07, 0.018, tuple(top + Vector((0, 0, 0.06))), mat("rope"), seg=(10, 4)))
    parts.append(uvsphere("knob", 0.06, (8, 5), tuple(top + Vector((0, 0, 0.2))), mat=mat("wood")))
    return parts, roof


def awning(x0, x1, y_wall, z_top, depth, drop, rnd, stripes=8, mats=("teal", "cream")):
    """A striped felt awning: sloping out from the wall (-Y side) with a scalloped valance and two rods."""
    parts = []
    w = (x1 - x0) / stripes
    for i in range(stripes):
        m = mats[i % 2]
        P0 = Vector((x0 + i * w, y_wall - 0.01, z_top))
        U = Vector((w, 0, 0))
        V = Vector((0, -depth, -drop))
        pn = panel("aw", P0, U, V, 1, 3, 0.008, (0, 0.3, -1), 0.02, mat(m))
        tint(pn, 0.97 if i % 2 else 1.0)
        parts.append(pn)
        # the scalloped flap hanging from the front edge
        e = P0 + V
        ol = [(0.0, 0.0), (w, 0.0)] + [(w / 2 + math.cos(math.pi * k / 6) * w / 2, -0.07 - math.sin(math.pi * k / 6) * 0.07) for k in range(7)]
        fl = prism("flap", ol, 0.012, mat(m))
        xform(fl, Matrix.Translation((e.x, e.y - 0.006, e.z + 0.005)))
        parts.append(tint(fl, 0.95))
    parts.append(tint(sweep("awbar", [(x0 - 0.02, y_wall - depth - 0.01, z_top - drop + 0.01), (x1 + 0.02, y_wall - depth - 0.01, z_top - drop + 0.01)],
                            0.016, mat("wood"), sides=5, seg=1), 0.9))
    for x in (x0 + 0.02, x1 - 0.02):
        parts.append(sweep("awrod", [(x, y_wall, z_top - drop - 0.28), (x, y_wall - depth, z_top - drop)], 0.011, mat("iron"), sides=4, seg=1))
    return parts


HUT_B = dict(W=1.6, D=1.3, FZ=0.44, WT=1.5, T=0.28)


def build_beach_hut_b():
    rnd = random.Random(502)
    C = HUT_B
    W, D, FZ, WT, T = C["W"], C["D"], C["FZ"], C["WT"], C["T"]
    yf, yb = -D / 2, D / 2
    parts, glows = [], []
    parts.append(rbox("core", (W - 0.08, D - 0.08, WT - FZ), (0, 0, (FZ + WT) / 2), mat("wood_dark"), 0.0))
    DW, DH, dx = 0.42, 0.92, -0.38
    wx, wz, ww, wh = 0.34, FZ + 0.6, 0.44, 0.36
    flat = lambda x: WT + 0.04
    parts += plank_wall("plank", (0, yf, 0), (1, 0, 0), (0, -1, 0), -W / 2, W / 2, FZ - 0.02, flat, "peach", rnd,
                        holes=[(dx - DW / 2 - 0.02, dx + DW / 2 + 0.02, FZ - 0.02, FZ + DH + 0.02)], kmin=0.95)
    parts += plank_wall("plank", (0, yb, 0), (-1, 0, 0), (0, 1, 0), -W / 2, W / 2, FZ - 0.02, flat, "peach", rnd, kmin=0.95)
    for sx in (-1, 1):
        holes = [(-0.15, 0.15, FZ + 0.45, FZ + 0.78)] if sx < 0 else []
        parts += plank_wall("plank", (sx * W / 2, 0, 0), (0, sx, 0), (sx, 0, 0), -D / 2, D / 2, FZ - 0.02, flat, "peach", rnd, holes=holes,
                            kmin=0.95)
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(tint(rbox("corner", (0.09, 0.09, WT - FZ + 0.08), (sx * (W / 2 + 0.01), sy * (D / 2 + 0.01), (FZ + WT) / 2 + 0.02),
                                   mat("teal"), 0.02, seg=1), 0.95))
    for sy in (-1, 1):
        parts.append(rbox("skirt", (W + 0.1, 0.07, 0.1), (0, sy * (D / 2 + 0.035), FZ + 0.03), mat("teal"), 0.0))
        parts.append(rbox("fascia", (W + 0.1, 0.06, 0.08), (0, sy * (D / 2 + 0.03), WT), mat("cream"), 0.0))
    for sx in (-1, 1):
        parts.append(rbox("skirt", (0.07, D + 0.1, 0.1), (sx * (W / 2 + 0.035), 0, FZ + 0.03), mat("teal"), 0.0))
        parts.append(rbox("fascia", (0.06, D + 0.1, 0.08), (sx * (W / 2 + 0.03), 0, WT), mat("cream"), 0.0))
    # a teal door with a porthole, the front window with shutters under a striped awning, a side window
    parts += plank_door(Matrix.Translation((dx, yf - 0.03, FZ)), DW, DH, "teal", "cream", knob=(0.13, 0.42), round_top=True)
    parts += round_window(Matrix.Translation((dx, yf - 0.085, FZ + 0.62)), 0.075, glows, trim="brass", bars=False)
    parts += square_window(Matrix.Translation((wx, yf - 0.035, wz)), ww, wh, glows, trim="cream", shutters="teal")
    parts += awning(wx - ww / 2 - 0.22, wx + ww / 2 + 0.22, yf, wz + wh / 2 + 0.13, 0.4, 0.2, rnd, stripes=6)
    parts += square_window(Matrix.Translation((-W / 2 - 0.035, 0.0, FZ + 0.62)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z'), 0.26, 0.28, glows,
                           trim="cream")
    # a flower box under the front window
    bz = wz - wh / 2 - 0.16
    parts.append(tint(rbox("fbox", (ww + 0.16, 0.16, 0.13), (wx, yf - 0.12, bz), mat("cream"), 0.02, seg=1), 0.92))
    for k in range(5):
        x = wx - ww / 2 + (k + 0.5) * ww / 5
        top = Vector((x + rnd.uniform(-0.02, 0.02), yf - 0.13, bz + 0.1 + rnd.uniform(0, 0.04)))
        pm = ("coral_pink", "butter", "shell_pink", "coral", "butter")[k]
        up = Vector((rnd.uniform(-0.3, 0.3), -0.5, 1.0)).normalized()
        R = rnd.uniform(0.045, 0.06)
        parts.append(blossom("fbl", top, up, R, mat(pm), seg=10))
        for s in (-1, 1):
            parts.append(tint(leaf("flf", top - Vector((0, 0, 0.05)), Vector((s * 0.7, -0.6, 0.3)), Vector((0, 0, 1)), 0.1, 0.05, mat("leaf")), 0.9))
    # floor, a little porch at the door with two steps, stilts with cross braces
    parts.append(tint(rbox("floor", (W + 0.14, D + 0.14, 0.08), (0, 0, FZ - 0.05), mat("wood"), 0.02, seg=1), 0.85))
    pd = 0.46
    for i in range(3):
        y = yf - 0.07 - (pd - 0.04) * (i + 0.5) / 3
        parts.append(tint(rbox("deck", (0.86, (pd - 0.04) / 3 - 0.018, 0.06), (dx + 0.06, y, FZ - 0.03), mat("wood"), 0.012, seg=1,
                               jitter=0.003, seed=i), rnd.uniform(0.86, 1.04)))
    for k, (top_, y) in enumerate(((FZ - 0.15, yf - pd - 0.13), (FZ - 0.29, yf - pd - 0.36))):
        parts.append(tint(rbox("step", (0.56, 0.24, 0.05), (dx + 0.06, y, top_ - 0.025), mat("wood"), 0.012, seg=1), 0.95 - 0.04 * k))
    for sx in (-1, 1):
        parts.append(tint(sweep("stringer", [(dx + 0.06 + sx * 0.25, yf - pd + 0.02, FZ - 0.06), (dx + 0.06 + sx * 0.25, yf - pd - 0.5, -0.02)],
                                0.03, mat("wood_dark"), sides=4, p=3.0, seg=1), 0.85))
    sp = [(sx * (W / 2 - 0.05), sy * (D / 2 - 0.05)) for sx in (-1, 1) for sy in (-1, 1)] + [(dx + 0.06 + sx * 0.4, yf - pd + 0.04) for sx in (-1, 1)]
    parts += stilts(sp, FZ - 0.06, r=0.06)
    for sy in (-1, 1):
        for sx in (-1, 1):
            parts.append(tint(sweep("brace", [(sx * (W / 2 - 0.05), sy * (D / 2 - 0.02), 0.04), (-sx * 0.05, sy * (D / 2 - 0.02), FZ - 0.1)],
                                    0.025, mat("wood_dark"), sides=4, p=3.0, seg=1), 0.8))
    # the hipped thatch roof with a topknot
    ax, ay = W / 2 + 0.34, D / 2 + 0.34
    ze = WT + 0.12
    rp, roof = hip_thatch(rnd, ax, ay, ze, ze + 1.0, T)
    parts += rp
    # a potted palm on the porch, grass and a starfish in the sand
    px, py = dx + 0.42, yf - 0.28
    pot = lathe("pot", [(0.0, FZ), (0.09, FZ), (0.12, FZ + 0.18), (0.13, FZ + 0.2), (0.0, FZ + 0.2)], seg=10, mat=mat("coral"))
    xform(pot, Matrix.Translation((px, py, 0)))
    parts.append(tint(pot, 0.9))
    for k in range(3):
        parts += frond((px, py, FZ + 0.18), k * TAU / 3 + 0.4, 1.0, 0.44, 0.16, 5, 0.6, rnd, leaf_m="palm_light")
    for pos in ((W / 2 + 0.2, yf - 0.25), (-W / 2 - 0.25, yf - 0.1), (0.5, yf - 0.55)):

        parts += dune_tuft((pos[0], pos[1], 0), rnd, n=5, h=rnd.uniform(0.28, 0.4))

    hut = assemble("beach_hut_b", parts, rays=14, dist=0.5, strength=0.6)
    win = join(glows, "beach_hut_b_window")
    set_point_colors(win, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    return hut, win



# ---------------------------------------------------------------- boardwalk and pier
def deck_post(x, y, top, rnd, bottom=-1.5, r=0.075, seed=0):
    """A round wooden pile from below the deck up past it, darker and damp toward its foot, a rope wrap near the top."""
    p = sweep("pile", [(x, y, bottom), (x + 0.008, y, (bottom + top) / 2), (x, y, top)], [r * 1.05, r, r * 0.96], mat("wood"), sides=8,
              seg=1, caps=('flat', 'round'), wob=0.07, wob_f=3.0, seed=seed)
    tint(p, lambda co: (0.66 + 0.34 * smoothstep(bottom, bottom + 1.1, co.z)) * (0.92 + 0.08 * noise.noise(Vector((co.x * 20, co.y * 20, co.z * 2)))))
    return [p, rope_wrap((x, y, top - 0.1), (0, 0, 1), r + 0.004, 0.06, 1.6, r=0.013)]


def deck_planks(x0, x1, width, rnd, pitch=0.2, gap=0.025, seed=0):
    """Planks laid across (along Y) from x0 to x1, their tops at z = 0 (a hair of wobble), with gaps between."""
    parts = []
    n = max(1, round((x1 - x0) / pitch))
    w = (x1 - x0) / n
    for i in range(n):
        x = x0 + (i + 0.5) * w
        k = rnd.uniform(0.82, 1.05)
        pl = rbox("plank", (w - gap, width + rnd.uniform(-0.04, 0.04), 0.06), (x + rnd.uniform(-0.004, 0.004), rnd.uniform(-0.02, 0.02), -0.032),
                  mat("wood"), 0.014, seg=1, jitter=0.003, seed=seed + i, rot=(rnd.uniform(-0.012, 0.012), 0, rnd.uniform(-0.025, 0.025)))
        tint(pl, lambda co, k=k: k * (0.9 + 0.1 * noise.noise(Vector((co.x * 30, co.y * 2.5, co.z * 30)))))
        parts.append(pl)
    return parts


def build_boardwalk():
    rnd = random.Random(601)
    parts = deck_planks(-1.0, 1.0, 1.2, rnd, pitch=0.2, seed=1)
    for sy in (-1, 1):
        parts.append(tint(rbox("stringer", (2.0, 0.1, 0.13), (0, sy * 0.42, -0.13), mat("wood_dark"), 0.02, seg=1), 0.8))
    for x in (-1.0, 1.0):   # identical at both ends, so tiled segments share these exactly
        r2 = random.Random(77)
        for sy in (-1, 1):
            parts += deck_post(x, sy * 0.62, 0.22, r2, seed=5 + sy)
        parts.append(tint(rbox("crossbeam", (0.12, 1.36, 0.12), (x, 0, -0.14), mat("wood_dark"), 0.02, seg=1), 0.78))
        for sy in (-1, 1):
            parts.append(lash_loop((x, sy * 0.62, -0.14), (1, 0, 0), (0, 1, 1), 0.11, 0.1, r=0.013, n=8))
    return assemble("boardwalk", parts, rays=12, dist=0.3, strength=0.55, ground=False)


def build_pier():
    rnd = random.Random(602)
    L, Wd = 4.0, 1.1
    parts = deck_planks(0.0, L, Wd, rnd, pitch=0.2, seed=11)
    for sy in (-1, 1):
        parts.append(tint(rbox("stringer", (L, 0.1, 0.13), (L / 2, sy * 0.4, -0.13), mat("wood_dark"), 0.02, seg=1), 0.8))
    for x in (0.12, 2.0, 3.88):
        for sy in (-1, 1):
            if x > 3 and sy < 0:
                continue   # the tall mooring post stands here instead
            parts += deck_post(x, sy * 0.58, 0.2, rnd, seed=int(x * 10) + sy)
        parts.append(tint(rbox("crossbeam", (0.12, 1.26, 0.12), (x, 0, -0.14), mat("wood_dark"), 0.02, seg=1), 0.78))
    # the mooring post at the far corner, carrying a little lantern on a hook
    mx, my, mz = 3.9, -0.58, 1.35
    post = sweep("mpost", [(mx, my, -1.5), (mx + 0.01, my, 0.0), (mx, my, mz)], [0.1, 0.095, 0.088], mat("wood"), sides=9, seg=1,
                 caps=('flat', 'round'), wob=0.07, seed=9)
    tint(post, lambda co: (0.66 + 0.34 * smoothstep(-1.5, -0.4, co.z)) * MD.wood_tint(co))
    parts.append(post)
    parts.append(rope_wrap((mx, my, 0.32), (0, 0, 1), 0.104, 0.1, 2.5, r=0.016))
    parts.append(rope_wrap((mx, my, mz - 0.18), (0, 0, 1), 0.094, 0.05, 1.5, r=0.012))
    arm = sweep("arm", [(mx, my + 0.02, mz - 0.08), (mx + 0.16, my - 0.12, mz - 0.04), (mx + 0.32, my - 0.2, mz - 0.06)], 0.022, mat("iron"),
                sides=5, seg=2)
    parts.append(arm)
    hook = Vector((mx + 0.32, my - 0.2, mz - 0.08))
    ls = 0.55
    parts += MD.lantern_parts(Matrix.Translation(hook - Vector((0, 0, 0.575 * ls + 0.02))) @ Matrix.Scale(ls, 4), hanging=True)
    # a coil of rope on the deck by the post, its end tied round the post
    parts.append(rope_coil((3.45, -0.2, 0), 0.18, z0=0.0, turns=3.0, per=10))
    # a little bucket
    bk = lathe("bucket", [(0.0, 0.0), (0.09, 0.0), (0.115, 0.17), (0.12, 0.18), (0.1, 0.18), (0.085, 0.03), (0.0, 0.03)], seg=12, mat=mat("teal"))
    xform(bk, Matrix.Translation((3.3, 0.32, 0)))
    parts.append(tint(bk, 0.95))
    parts.append(sweep("handle", [(3.19, 0.32, 0.17), (3.3, 0.32, 0.3), (3.41, 0.32, 0.17)], 0.008, mat("iron"), sides=4, seg=3))
    return assemble("pier", parts, rays=12, dist=0.3, strength=0.55, ground=False)


# ---------------------------------------------------------------- corals
def coral_branch(p, d, L, r, depth, rnd, parts, m, spread=0.55):
    """A soft felt coral branch from p along d, forking `depth` more times, ending in round knobs."""
    p, d = Vector(p), Vector(d).normalized()
    bend = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * 0.12 * L
    e = p + d * L
    pts = [p - d * r * 0.5, p + d * L * 0.5 + bend * 0.5, e]
    parts.append(sweep("branch", pts, [r, r * 0.9, r * 0.82], mat(m), sides=6, seg=1, caps=(None, None)))
    if depth <= 0:
        parts.append(uvsphere("knob", r * 1.3, (7, 5), tuple(e + d * r * 0.3), mat=mat(m)))
        return
    parts.append(uvsphere("joint", r * 0.9, (6, 3), tuple(e), mat=mat(m)))
    kids = 2 if rnd.random() < 0.75 else 3
    for k in range(kids):
        a = TAU * k / kids + rnd.uniform(-0.5, 0.5)
        side = d.orthogonal().normalized()
        side = Matrix.Rotation(a, 3, d) @ side
        nd = (d * (1 - spread) + side * spread + Vector((0, 0, 0.35))).normalized()
        coral_branch(e, nd, L * rnd.uniform(0.62, 0.78), r * 0.78, depth - 1, rnd, parts, m, spread)


def coral_base(R, rnd, m="sand", h=0.07):
    return sand_mound(R, h, rnd.randint(0, 99), seg=16, m=m)


def build_coral_a():
    rnd = random.Random(701)
    parts = [coral_base(0.42, rnd)]
    for (x, y, L, r, d, dp) in ((0.0, 0.0, 0.36, 0.075, (0.05, -0.05, 1), 3), (0.13, 0.08, 0.3, 0.06, (0.45, 0.3, 1), 2),
                                (-0.15, 0.06, 0.28, 0.055, (-0.5, 0.2, 1), 2)):
        coral_branch((x, y, 0.02), d, L, r, dp, rnd, parts, "coral_pink")
    # polyps: little lighter dots stitched over the branches
    for o in [p for p in parts if p.name.startswith("knob")]:
        tint(o, 1.12)
    for o in parts:
        if o.name.startswith("branch"):
            tint(o, lambda co: 0.82 + 0.25 * smoothstep(0.0, 0.9, co.z))
    parts.append(scallop("shell", 0.07, "cream", Matrix.Translation((0.26, -0.2, 0.03)) @ Matrix.Rotation(0.6, 4, 'Z')))
    parts += dune_tuft((-0.3, -0.15, 0.02), rnd, n=4, h=0.22)
    return assemble("coral_a", parts, rays=14, dist=0.25, strength=0.6)


def fan_sheet(name, R, open_, m, rnd, ruffle=0.07, holes=2.0, nr=6, nt=14, vein="coral"):
    """A sea-fan: a ruffled felt fan in the XZ plane (stalk at the origin, facing -Y), a single double-sided sheet with
    thick raised veins and a rolled rim."""
    bm = bmesh.new()
    V = {}
    off = Vector((rnd.uniform(0, 40), rnd.uniform(0, 40), 0))
    tints = []
    for i in range(nr + 1):
        f = i / nr
        for j in range(nt + 1):
            th = -open_ + 2 * open_ * j / nt
            Rt = R * (0.8 + 0.2 * math.cos(th * 2.2)) * (1 + 0.1 * math.sin(th * 5 + 1) + 0.05 * noise.noise(Vector((th * 3, 0.5, 0)) + off))
            r = 0.05 + (Rt - 0.05) * f
            x, z = math.sin(th) * r, math.cos(th) * r
            y = ruffle * math.sin(r * 9 + th * 3) * f + 0.06 * f * f + 0.03 * noise.noise(Vector((x * 6, z * 6, 0)) + off) * f
            V[i, j] = bm.verts.new((x, y, z))
            tints.append(0.82 + 0.26 * f)
    faces = []
    for i in range(nr):
        for j in range(nt):
            c = Vector((i + 0.5, j + 0.5, 0))
            if 1 <= i < nr - 1 and noise.noise(c * 0.9 + off) > holes:
                continue   # a gap in the lace
            faces.append(bm.faces.new((V[i, j], V[i, j + 1], V[i + 1, j + 1], V[i + 1, j])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.y for f in bm.faces) > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    mm = mat(m)
    mm.use_backface_culling = False
    me.materials.append(mm)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    ob["tint"] = tints
    parts = [ob]
    def at(th, f, lift=0.0):
        Rt = R * (0.8 + 0.2 * math.cos(th * 2.2)) * (1 + 0.1 * math.sin(th * 5 + 1) + 0.05 * noise.noise(Vector((th * 3, 0.5, 0)) + off))
        r = 0.05 + (Rt - 0.05) * f
        x, z = math.sin(th) * r, math.cos(th) * r
        return Vector((x, ruffle * math.sin(r * 9 + th * 3) * f + 0.06 * f * f + 0.03 * noise.noise(Vector((x * 6, z * 6, 0)) + off) * f - lift, z))
    # raised veins radiating from the stalk and forking halfway, and a rolled rim round the edge
    for k in range(4):
        th = -open_ * 0.75 + 1.5 * open_ * k / 3
        base = [at(th, f, 0.014) for f in (0.0, 0.25, 0.5)]
        parts.append(tint(sweep("vein", base, [0.03, 0.025, 0.02], mat(vein), sides=4, seg=1, caps=(None, None)), 1.0))
        for dth in (-0.17 * open_, 0.17 * open_):
            pts = [base[-1], at(th + dth * 0.6, 0.72, 0.014), at(th + dth, 0.98, 0.014)]
            parts.append(tint(sweep("vein", pts, [0.019, 0.014, 0.008], mat(vein), sides=4, seg=1, caps=(None, 'round')), 1.05))
    rim = [at(-open_ + 2 * open_ * j / nt, 1.0) for j in range(nt + 1)]
    parts.append(tint(sweep("rim", rim, 0.018, mat(vein), sides=4, seg=1, caps=('round', 'round')), 1.05))
    parts.append(tint(sweep("stalk", [(0, 0, -0.04), (0, 0.005, 0.1)], [0.05, 0.035], mat(vein), sides=6, seg=1), 0.8))
    return parts


def build_coral_b():
    rnd = random.Random(702)
    parts = [coral_base(0.45, rnd)]
    big = fan_sheet("fan", 1.0, 0.95, "fan_peach", rnd, vein="coral")
    for o in big:
        xform(o, Matrix.Translation((0.08, 0.1, 0.04)) @ Matrix.Rotation(0.1, 4, 'Z') @ Matrix.Rotation(-0.1, 4, 'X'))
    small = fan_sheet("fan", 0.66, 0.85, "fan_lilac", rnd, nr=5, nt=12, vein="lilac_light")
    for o in small:
        xform(o, Matrix.Translation((-0.2, -0.08, 0.04)) @ Matrix.Rotation(-0.6, 4, 'Z') @ Matrix.Rotation(0.18, 4, 'Y'))
    tiny = fan_sheet("fan", 0.42, 0.8, "fan_lilac", rnd, nr=4, nt=9, vein="lilac_light")
    for o in tiny:
        xform(o, Matrix.Translation((0.28, -0.14, 0.03)) @ Matrix.Rotation(0.7, 4, 'Z') @ Matrix.Rotation(-0.25, 4, 'Y'))
    parts += big + small + tiny
    parts.append(spiral_shell("conch", 0.13, 0.04, "cream", Matrix.Translation((-0.22, -0.22, 0.05)) @ Matrix.Rotation(0.4, 4, 'Z'),
                              turns=2.4, per=7, sides=6))
    return assemble("coral_b", parts, rays=14, dist=0.25, strength=0.55)


def build_coral_c():
    rnd = random.Random(703)
    parts = [coral_base(0.48, rnd, h=0.06)]
    # the brain coral: a soft cushion with meandering grooves
    C = Vector((0.04, 0.02, 0.0))
    dome = uvsphere("brain", 1.0, (34, 16), (0, 0, 0), mat=mat("teal"))
    off = Vector((3.3, 1.7, 0.4))
    gw = []
    for v in dome.data.vertices:
        d = v.co.normalized()
        g = abs(noise.noise(d * 2.8 + off))
        groove = 1 - smoothstep(0.0, 0.14, g)
        rr = 1.0 - 0.12 * groove
        v.co = Vector((d.x * 0.34 * rr, d.y * 0.3 * rr, max(d.z, -0.15) * 0.25 * rr)) + C + Vector((0, 0, 0.1))
        gw.append(groove)
    dome["tint"] = [(1.0 - 0.45 * gw[i]) * (0.86 + 0.14 * smoothstep(0.05, 0.3, v.co.z)) for i, v in enumerate(dome.data.vertices)]
    parts.append(dome)
    # butter tube sprigs (organ-pipe coral) clustered behind-left, open at the top
    for k, (x, y, h, r) in enumerate(((-0.28, 0.14, 0.42, 0.045), (-0.2, 0.22, 0.34, 0.04), (-0.34, 0.03, 0.3, 0.04), (-0.12, 0.27, 0.26, 0.035),
                                      (-0.36, 0.2, 0.22, 0.035), (0.3, 0.18, 0.2, 0.035))):
        prof = [(0.0, 0.0), (r * 1.15, 0.0), (r, h * 0.5), (r * 1.08, h), (r * 1.18, h + 0.012), (r * 0.7, h + 0.008), (r * 0.62, h - 0.05),
                (0.0, h - 0.05)]
        tb = lathe("tube", prof, seg=8, mat=mat("butter"))
        lean = Matrix.Rotation(rnd.uniform(-0.15, 0.15), 4, 'X') @ Matrix.Rotation(rnd.uniform(-0.15, 0.15), 4, 'Y')
        xform(tb, Matrix.Translation((x, y, 0.02)) @ lean)
        tint(tb, lambda co, h=h: 0.82 + 0.25 * smoothstep(0.0, h, co.z))
        parts.append(tb)
        inner = H.cyl("tubein", r * 0.6, 0.01, (0, 0, h - 0.045), mat("coral"), seg=8)
        xform(inner, Matrix.Translation((x, y, 0.02)) @ lean)
        parts.append(tint(inner, 0.7))
    # a little coral-pink anemone and a starfish-pink knob or two
    for k in range(6):
        a = TAU * k / 6
        parts.append(sweep("tent", [(0.3 + math.cos(a) * 0.02, -0.18 + math.sin(a) * 0.02, 0.05),
                                    (0.3 + math.cos(a) * 0.07, -0.18 + math.sin(a) * 0.07, 0.13)], [0.018, 0.012], mat("coral_pink"),
                           sides=4, seg=1, caps=(None, 'round')))
    parts.append(uvsphere("anem", 0.045, (8, 5), (0.3, -0.18, 0.06), scale=(1, 1, 0.7), mat=mat("coral_pink")))
    return assemble("coral_c", parts, rays=14, dist=0.25, strength=0.6)


# ---------------------------------------------------------------- shells, starfish, crab
def sand_dollar(c, R, M=Matrix.Identity(4)):
    prof = [(0.0, R * 0.16), (R * 0.6, R * 0.14), (R * 0.95, R * 0.07), (R, R * 0.02), (R * 0.95, 0.0), (0.0, 0.0)]
    ob = lathe("dollar", prof, seg=16, mat=mat("sand_light"))
    tint(ob, lambda co: 0.95 - 0.22 * (1 - smoothstep(0.0, 0.25, abs(math.cos(2.5 * math.atan2(co.y, co.x))))) *
         smoothstep(R * 0.15, R * 0.3, math.hypot(co.x, co.y)) * (1 - smoothstep(R * 0.55, R * 0.7, math.hypot(co.x, co.y))))
    xform(ob, Matrix.Translation(c) @ M)
    return ob


def build_shells():
    rnd = random.Random(801)
    parts = [sand_mound(0.38, 0.045, 81, seg=18)]
    parts.append(scallop("scallop", 0.12, "shell_pink", Matrix.Translation((-0.1, -0.08, 0.035)) @ Matrix.Rotation(0.5, 4, 'Z')))
    parts.append(spiral_shell("conch", 0.25, 0.075, "peach", Matrix.Translation((0.06, 0.1, 0.1)) @ Matrix.Rotation(-0.5, 4, 'Z') @
                              Matrix.Rotation(0.25, 4, 'X'), turns=3.0, knobs=7, m2="shell_pink", per=8, sides=8))
    parts.append(spiral_shell("whelk", 0.1, 0.03, "cream", Matrix.Translation((0.2, -0.14, 0.06)) @ Matrix.Rotation(2.2, 4, 'Z'),
                              turns=2.4, per=6, sides=6))
    parts.append(spiral_shell("whelk", 0.08, 0.025, "butter", Matrix.Translation((-0.24, 0.12, 0.055)) @ Matrix.Rotation(-1.2, 4, 'Z'),
                              turns=2.2, per=6, sides=6))
    parts.append(sand_dollar(Vector((0.2, 0.18, 0.035)), 0.07, Matrix.Rotation(0.15, 4, 'X')))
    parts.append(scallop("scallop", 0.06, "cream", Matrix.Translation((-0.26, -0.2, 0.03)) @ Matrix.Rotation(-0.8, 4, 'Z'), ribs=5))
    parts.append(pebble((0.02, -0.25, 0.02), 0.035, rnd))
    parts.append(pebble((-0.05, 0.27, 0.02), 0.03, rnd))
    return assemble("shells", parts, rays=14, dist=0.15, strength=0.55)


def starfish_mesh(name, R, H_, m, seed=0, curl=(0.0, 0.0, 0.0, 0.0, 0.0), seg=40):
    """A plump felt starfish lying flat (centre at the origin, z = 0 at its belly)."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    rings = [0.0, 0.22, 0.45, 0.68, 0.86, 0.97, 1.0]
    top = {}
    bot = {}

    def rad(phi):
        return R * (0.38 + 0.62 * (0.5 + 0.5 * math.cos(5 * phi)) ** 0.9)
    for i, t in enumerate(rings):
        for j in range(seg):
            phi = TAU * j / seg
            r = rad(phi) * t
            arm = min(4, int(((phi + TAU / 10) % TAU) / (TAU / 5)))
            hz = H_ * (1 - t ** 2.2) ** 0.5 * (0.7 + 0.3 * (0.5 + 0.5 * math.cos(5 * phi)))
            lift = curl[arm] * t ** 2 * R
            x, y = math.cos(phi) * r, math.sin(phi) * r
            if i == len(rings) - 1:
                top[i, j] = bm.verts.new((x, y, H_ * 0.12 + lift))
                continue
            top[i, j] = bm.verts.new((x, y, H_ * 0.15 + hz + lift))
            bot[i, j] = bm.verts.new((x * 0.98, y * 0.98, lift * 0.8 + H_ * 0.05 * t))
    n = len(rings)
    ct = bm.verts.new((0, 0, H_ * 1.18))
    cb = bm.verts.new((0, 0, 0.0))
    for j in range(seg):
        j1 = (j + 1) % seg
        bm.faces.new((ct, top[1, j], top[1, j1]))
        bm.faces.new((cb, bot[1, j1], bot[1, j]))
        for i in range(1, n - 1):
            bm.faces.new((top[i, j], top[i + 1, j], top[i + 1, j1], top[i, j1]))
            if i < n - 2:
                bm.faces.new((bot[i, j1], bot[i + 1, j1], bot[i + 1, j], bot[i, j]))
        bm.faces.new((bot[n - 2, j1], top[n - 1, j1], top[n - 1, j], bot[n - 2, j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    ob = mesh_object(name, me)
    shade_smooth(ob)
    tint(ob, lambda co: (0.8 + 0.25 * smoothstep(0.0, H_ * 1.1, co.z)) * (0.94 + 0.06 * noise.noise(co * 40)))
    parts = [ob]
    # stitched dots down each arm, and one in the middle
    for k in range(5):
        phi = TAU * k / 5
        for t in (0.3, 0.55, 0.78):
            r = rad(phi) * t
            hz = H_ * 0.15 + H_ * (1 - t ** 2.2) ** 0.5 + curl[k] * t ** 2 * R
            parts.append(uvsphere("dot", R * 0.055 * (1.2 - 0.5 * t), (6, 3), (math.cos(phi) * r, math.sin(phi) * r, hz + R * 0.01),
                                  scale=(1, 1, 0.55), mat=mat("cream")))
    parts.append(uvsphere("dot", R * 0.07, (6, 3), (0, 0, H_ * 1.18 + R * 0.01), scale=(1, 1, 0.55), mat=mat("cream")))
    return join_t(parts, name)


def build_starfish():
    sf = starfish_mesh("star", 0.175, 0.045, "starfish", seed=1, curl=(0.0, 0.08, 0.0, 0.12, 0.04))
    xform(sf, Matrix.Rotation(0.3, 4, 'Z'))
    return assemble("starfish", [sf], rays=12, dist=0.08, strength=0.5)


def build_crab():
    parts = []
    BZ = 0.12
    body = uvsphere("cbody", 1.0, (16, 9), (0, 0, 0), scale=(0.135, 0.105, 0.07), mat=mat("crab"))
    for v in body.data.vertices:
        v.co.z *= 1.0 if v.co.z > 0 else 0.6
        v.co.x *= 1 + 0.08 * max(0.0, -v.co.y / 0.105)
    xform(body, Matrix.Translation((0, 0.01, BZ)))
    tint(body, lambda co: 0.82 + 0.25 * smoothstep(BZ - 0.05, BZ + 0.07, co.z))
    parts.append(body)
    # legs: three a side, bent at the knee, tiptoeing on the sand
    for sx in (-1, 1):
        for k, (ya, spread) in enumerate(((-0.02, 0.0), (0.035, 0.25), (0.08, 0.5))):
            hip = Vector((sx * 0.11, ya, BZ - 0.01))
            d = Vector((sx * math.cos(spread * 0.6), math.sin(spread * 0.9) + 0.1 * k, 0)).normalized()
            knee = hip + d * 0.09 + Vector((0, 0, 0.05))
            foot = hip + d * 0.16 + Vector((0, 0, -BZ + 0.005))
            parts.append(sweep("leg", [hip, knee, foot], [0.017, 0.015, 0.007], mat("crab"), sides=5, seg=2, caps=(None, 'round')))
    # arms raised with big round claws (a pincer and a finger)
    for sx in (-1, 1):
        sh = Vector((sx * 0.1, -0.07, BZ))
        el = sh + Vector((sx * 0.08, -0.06, 0.05))
        wr = el + Vector((sx * 0.02, -0.02, 0.08))
        parts.append(sweep("arm", [sh, el, wr], [0.022, 0.02, 0.022], mat("crab"), sides=6, seg=2, caps=(None, None)))
        cl = uvsphere("claw", 1.0, (10, 6), (0, 0, 0), scale=(0.042, 0.034, 0.06), mat=mat("crab"))
        fin = uvsphere("finger", 1.0, (8, 5), (0, 0, 0), scale=(0.018, 0.02, 0.045), mat=mat("crab"))
        xform(cl, Matrix.Translation(wr + Vector((0, 0, 0.045))) @ Matrix.Rotation(sx * -0.3, 4, 'Y'))
        xform(fin, Matrix.Translation(wr + Vector((sx * -0.05, -0.005, 0.07))) @ Matrix.Rotation(sx * 0.5, 4, 'Y'))
        tint(cl, 1.05)
        tint(fin, 1.0)
        parts += [cl, fin]
    # eyes on stalks, button pupils, a tiny smile and blushing cheeks (warm brown ink, never black)
    for sx in (-1, 1):
        base = Vector((sx * 0.035, -0.06, BZ + 0.05))
        top = base + Vector((sx * 0.012, -0.012, 0.075))
        parts.append(sweep("stalk", [base, top], [0.012, 0.01], mat("crab"), sides=5, seg=1, caps=(None, None)))
        parts.append(uvsphere("eye", 0.03, (10, 6), tuple(top + Vector((0, 0, 0.018))), mat=mat("eye_white")))
        parts.append(uvsphere("pupil", 0.015, (8, 5), tuple(top + Vector((sx * 0.003, -0.024, 0.02))), scale=(1, 0.6, 1.1), mat=mat("ink")))
        parts.append(uvsphere("glint", 0.005, (5, 3), tuple(top + Vector((sx * 0.003 + 0.004, -0.032, 0.026))), mat=mat("eye_white")))
        parts.append(uvsphere("cheek", 0.016, (6, 4), (sx * 0.075, -0.085, BZ + 0.02), scale=(1, 0.4, 0.7), mat=mat("shell_pink")))
    smile = [Vector((math.sin(a) * 0.028, -0.103 - 0.004 * math.cos(a), BZ + 0.012 - 0.012 * math.cos(a))) for a in [-1.0, -0.5, 0.0, 0.5, 1.0]]
    parts.append(sweep("smile", smile, 0.0045, mat("ink"), sides=4, seg=1))
    return assemble("crab", parts, rays=12, dist=0.08, strength=0.5)



# ---------------------------------------------------------------- hammock
def cloth_mat(name):
    m = mat(name)
    m.use_backface_culling = False
    return m


def build_hammock():
    rnd = random.Random(901)
    parts = []
    # two short palms leaning apart, with little crowns
    tops = []
    for sx, seed in ((-1, 911), (1, 912)):
        ctrl = [(sx * 1.2, 0, -0.1), (sx * 1.24, 0.02, 0.8), (sx * 1.38, 0.04, 1.6), (sx * 1.5, 0.05, 2.0)]
        tr, top, tt = ringed_trunk("htrunk", ctrl, 0.17, 0.12, ring=0.28, sides=8, flare=0.3, seed=seed)
        parts.append(tr)
        r2 = random.Random(seed)
        parts += crown(top, frond_set(5, r2, 1.05, 0.38, 6, yaw0=0.3 * sx, tiers=((0.55, 0.45), (0.2, 0.75)), up=0), r2,
                       coconuts=2 if sx > 0 else 0, cr=0.1, boot=0.16)

        parts.append(sand_mound(0.4, 0.07, seed, seg=14))
        tops.append(Vector((sx * 1.27, 0.0, 1.12)))
    # the hammock: a striped felt cradle slung between spreader bars, ropes fanning to the trunks
    X0, X1 = -0.82, 0.82
    hw = 0.36
    zend, sag = 0.98, 0.36
    nu, nv = 16, 6
    stripes = ["cloth_peach", "cloth_cream", "cloth_teal", "cloth_teal", "cloth_cream", "cloth_peach"]
    bm = bmesh.new()
    V = {}
    tints = []
    for i in range(nu + 1):
        u = i / nu
        s = math.sin(math.pi * u)
        for j in range(nv + 1):
            v = -1 + 2 * j / nv
            x = lerp(X0, X1, u)
            y = v * hw * (0.72 + 0.28 * s ** 0.7)
            z = zend - sag * s + 0.15 * (v * v) * (0.35 + 0.65 * s)
            V[i, j] = bm.verts.new((x, y, z))
            tints.append(0.86 + 0.14 * abs(v))
    for i in range(nu):
        for j in range(nv):
            f = bm.faces.new((V[i, j], V[i + 1, j], V[i + 1, j + 1], V[i, j + 1]))
            f.material_index = j
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    me = bpy.data.meshes.new("bed")
    bm.to_mesh(me)
    bm.free()
    for mn in stripes:
        me.materials.append(cloth_mat(mn))
    bed = mesh_object("bed", me)
    shade_smooth(bed)
    bed["tint"] = tints
    parts.append(bed)
    # hemmed long edges with cream tassels hanging off them
    for sj in (0, nv):
        edge = [V_ for V_ in [me.vertices[i * (nv + 1) + sj].co.copy() for i in range(nu + 1)]]
        parts.append(sweep("hem", edge, 0.018, mat("cream"), sides=4, seg=1))
        for i in range(1, nu, 2):
            p = edge[i]
            parts.append(sweep("tassel", [p, p + Vector((0, (1 if sj else -1) * 0.02, -0.09))], [0.012, 0.006], mat("cream"), sides=3, seg=1,
                               caps=(None, 'round')))
    # spreader bars and ropes
    for sx, x, top in ((-1, X0, tops[0]), (1, X1, tops[1])):
        bar = sweep("spreader", [(x, -hw * 0.8, zend + 0.02), (x, hw * 0.8, zend + 0.02)], 0.03, mat("wood"), sides=6, seg=1)
        parts.append(tint(bar, 0.9))
        for k in range(5):
            y = -hw * 0.72 + 1.44 * hw * k / 4
            a = Vector((x, y, zend + 0.02))
            parts.append(sweep("hrope", [a, a.lerp(top, 0.5) + Vector((0, 0, -0.02)), top], 0.008, mat("rope"), sides=3, seg=1))
        parts.append(rope_wrap(top, (0, 0, 1), 0.13, 0.06, 2.0, r=0.016))
    # a little coral pillow at one end
    pil = uvsphere("pillow", 1.0, (10, 6), (0, 0, 0), scale=(0.16, 0.22, 0.06), mat=mat("coral"))
    xform(pil, Matrix.Translation((X0 + 0.26, 0.0, zend - sag * math.sin(math.pi * 0.16) + 0.05)) @ Matrix.Rotation(0.35, 4, 'Y'))
    parts.append(tint(pil, 0.95))
    for pos in ((0.0, -0.45), (-0.5, 0.4), (0.7, 0.35)):
        parts += dune_tuft((pos[0], pos[1], 0), rnd, n=5, h=rnd.uniform(0.25, 0.38))
    return assemble("hammock", parts, rays=14, dist=0.4, strength=0.55)


# ---------------------------------------------------------------- tiki lantern
def bamboo(name, z0, z1, r, node=0.38, seg=8, m="bamboo"):
    """A bamboo cane along Z with swollen nodes (darker rings)."""
    prof = [(0.0, z0), (r * 1.02, z0)]
    z = z0
    nodes = []
    while z + node < z1 - 0.05:
        z += node
        nodes.append(z)
    zs = [z0]
    for zn in nodes:
        prof += [(r, zn - 0.03), (r * 1.14, zn - 0.006), (r * 1.14, zn + 0.006), (r, zn + 0.03)]
    prof += [(r * 0.97, z1), (r * 0.8, z1 + 0.01), (0.0, z1 + 0.01)]
    ob = lathe(name, prof, seg=seg, mat=mat(m))
    tint(ob, lambda co: (0.76 if any(abs(co.z - zn) < 0.012 for zn in nodes) else 0.92 + 0.1 * smoothstep(0.0, 0.03, min([abs(co.z - zn) for zn in nodes] or [1]))) *
         (0.92 + 0.08 * noise.noise(Vector((co.x * 30, co.y * 30, co.z * 2)))))
    return ob


def thatch_cap(c, R, h, rnd, n=14):
    """A little conical thatch hat: a soft cone with a fringe of strands round its rim."""
    c = Vector(c)
    cone = lathe("cap", [(0.0, h), (R * 0.4, h * 0.72), (R * 0.85, h * 0.25), (R, 0.0), (R * 0.9, -0.03), (0.0, h * 0.3)], seg=14, mat=mat("thatch"),
                 radial_fn=lambda rr, zz, phi: (rr * (1 + 0.05 * math.sin(phi * 9)), zz))
    xform(cone, Matrix.Translation(c))
    tint(cone, lambda co: 0.78 + 0.25 * smoothstep(c.z, c.z + h, co.z))
    parts = [cone]
    spots = []
    for i in range(n):
        a = TAU * (i + 0.5) / n
        od = Vector((math.cos(a), math.sin(a), 0))
        spots.append((c + od * R * 0.95 + Vector((0, 0, -0.01)), od * 0.35 + Vector((0, 0, -1)), od))
    parts += fringe(spots, rnd, L=(0.08, 0.12), w=0.045, per=1)
    parts.append(uvsphere("capknob", 0.03, (6, 4), tuple(c + Vector((0, 0, h + 0.015))), mat=mat("wood_dark")))
    return parts


def build_tiki_lantern():
    rnd = random.Random(1001)
    parts = [sand_mound(0.38, 0.07, 1001, seg=16)]
    ZT = 1.72
    pole = bamboo("pole", -0.1, ZT, 0.05, node=0.36)
    shear = Matrix.Shear('XZ', 4, (0.03, 0.0))
    xform(pole, shear)
    parts.append(pole)
    lean = lambda z: Vector((0.03 * z, 0, 0))
    for z, span in ((0.35, 0.08), (ZT - 0.08, 0.1)):
        parts.append(rope_wrap(Vector((0, 0, z)) + lean(z), (0.03, 0, 1), 0.055, span, 2.5, r=0.012))
    # a bamboo cradle of four prongs holding the lantern
    top = Vector((0, 0, ZT)) + lean(ZT)
    for k in range(4):
        a = TAU * k / 4 + 0.4
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(tint(sweep("prong", [top - Vector((0, 0, 0.05)) + d * 0.03, top + d * 0.13 + Vector((0, 0, 0.12)), top + d * 0.15 + Vector((0, 0, 0.26))],
                                0.016, mat("bamboo"), sides=4, seg=2, caps=(None, 'round')), 0.9))
    LC = top + Vector((0, 0, 0.2))
    prof = [(0.0, -0.15), (0.07, -0.145), (0.13, -0.09), (0.15, 0.0), (0.13, 0.09), (0.07, 0.145), (0.0, 0.15)]
    lan = lathe("lantern", prof, seg=12, mat=mat("glow"), radial_fn=lambda rr, zz, phi: (rr * (1 - 0.06 * (0.5 + 0.5 * math.cos(phi * 6))), zz))
    xform(lan, Matrix.Translation(LC))
    parts.append(lan)
    for zz in (-0.15, 0.15):
        parts.append(H.cyl("lcap", 0.065, 0.03, tuple(LC + Vector((0, 0, zz))), mat("wood_dark"), seg=8))
    # woven bands round the lantern's middle (rattan)
    for zz in (-0.06, 0.06):
        parts.append(H.torus("weave", 0.145 if abs(zz) < 0.1 else 0.1, 0.008, tuple(LC + Vector((0, 0, zz))), mat("wood_dark"), seg=(14, 3)))
    parts += thatch_cap(LC + Vector((0, 0, 0.17)), 0.22, 0.2, rnd)
    for pos in ((-0.22, -0.12), (0.2, 0.15)):
        parts += dune_tuft((pos[0], pos[1], 0.03), rnd, n=5, h=rnd.uniform(0.22, 0.3))
    parts.append(pebble((0.16, -0.18, 0.03), 0.05, rnd))
    return assemble("tiki_lantern", parts, rays=12, dist=0.3, strength=0.55)


# ---------------------------------------------------------------- rowboat
def build_rowboat():
    rnd = random.Random(1101)
    parts = []
    HL = 1.02            # half length (bow at +X)

    def B(u):            # half beam at the gunwale
        return 0.43 * math.sqrt(max(0.0, 1 - max(u, 0.0) ** 2.2)) * (1 - 0.3 * max(-u, 0.0) ** 2)

    def zg(u):           # the sheer: rising to the bow and stern
        return 0.44 + 0.06 * u * u + 0.08 * max(u, 0.0) ** 3

    def zk(u):           # the keel, with a little rocker at the bow
        return 0.04 + 0.12 * max(u, 0.0) ** 3 + 0.03 * max(-u, 0.0) ** 3
    nu, nv = 18, 5
    bm = bmesh.new()
    V = {}
    for i in range(nu + 1):
        u = -1 + 2 * i / nu
        x = u * HL
        for s in (-1, 1):
            for j in range(nv + 1):
                v = j / nv
                if j == 0 and s == 1:
                    V[i, 1, 0] = V[i, -1, 0]
                    continue
                y = s * B(u) * math.sin(v * math.pi / 2) ** 0.75
                z = zk(u) + (zg(u) - zk(u)) * (1 - math.cos(v * math.pi / 2)) ** 0.9
                V[i, s, j] = bm.verts.new((x, y, z))
    for i in range(nu):
        for s in (-1, 1):
            for j in range(nv):
                q = (V[i, s, j], V[i + 1, s, j], V[i + 1, s, j + 1], V[i, s, j + 1])
                if len(set(q)) == 4:
                    bm.faces.new(q if s > 0 else q[::-1])
    # the transom (stern board) closing the back
    ring = [V[0, -1, j] for j in range(nv, -1, -1)] + [V[0, 1, j] for j in range(1, nv + 1)]
    bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("hull")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat("wood"))
    hull = mesh_object("hull", me)
    # outward normals: the hull's outside faces away from the centre line
    if sum(p.normal.z for p in me.polygons) > 0:
        me.flip_normals()
    md = hull.modifiers.new("sol", 'SOLIDIFY')
    md.thickness = 0.04
    md.offset = 1.0
    md.use_rim = True
    apply_modifiers(hull)
    shade_smooth(hull)
    assign_material(hull, mat("coral"), lambda c, n: abs(c.y) > 0.05 and n.y * math.copysign(1.0, c.y) > 0.3 and
                    zg(c.x / HL) - 0.13 < c.z < zg(c.x / HL) - 0.05 and c.x / HL > -0.97)
    # strakes: darker lines between the hull planks
    tint(hull, lambda co: (0.8 + 0.2 * smoothstep(0.0, 0.3, abs(math.sin((co.z - zk(co.x / HL)) / max(zg(co.x / HL) - zk(co.x / HL), 0.05) * math.pi * 3)))) *
         (0.92 + 0.08 * noise.noise(Vector((co.x * 4, co.y * 30, co.z * 30)))))
    parts.append(hull)
    # gunwale rails, two thwarts, oarlocks, a bow ring
    for s in (-1, 1):
        pts = [Vector((u * HL, s * (B(u) + 0.012), zg(u) + 0.015)) for u in [-1 + 2 * k / 12 for k in range(13)]]
        pts[-1] = Vector((HL, 0, zg(1.0) + 0.015))
        parts.append(tint(sweep("gunwale", pts, 0.028, mat("wood_dark"), sides=5, p=3.0, seg=1), 0.9))
    for u, w in ((-0.38, 0.11), (0.3, 0.11)):
        y = B(u) - 0.02
        parts.append(tint(rbox("thwart", (w, 2 * y, 0.04), (u * HL, 0, zg(u) - 0.1), mat("wood_light"), 0.01, seg=1), 0.95))
    for s in (-1, 1):
        u = -0.05
        parts.append(H.torus("oarlock", 0.03, 0.008, (u * HL, s * (B(u) + 0.02), zg(u) + 0.06), mat("brass"), rot=(math.pi / 2, 0, 0), seg=(8, 3)))
    parts.append(H.torus("bowring", 0.035, 0.009, (HL - 0.04, 0, zg(1.0) - 0.04), mat("brass"), rot=(0, math.pi / 2, 0), seg=(8, 3)))
    # a rope from the bow ring trailing off onto the sand
    rp = [Vector((HL - 0.02, 0, zg(1.0) - 0.07)), Vector((HL + 0.12, -0.05, 0.25)), Vector((HL + 0.25, -0.15, 0.03)), Vector((HL + 0.5, -0.12, 0.02)),
          Vector((HL + 0.62, 0.02, 0.02))]
    parts.append(sweep("bowrope", rp, 0.016, mat("rope"), sides=4, seg=3))
    # two oars resting inside, crossing the thwarts, their handles poking out over the side
    for k, (a, b) in enumerate((((-0.75, 0.2), (0.55, -0.12)), ((-0.6, -0.22), (0.75, 0.16)))):
        A = Vector((a[0], a[1], zg(a[0] / HL) - 0.05 + 0.02 * k))
        Bv = Vector((b[0], b[1], zg(b[0] / HL) - 0.06 + 0.02 * k))
        d = (Bv - A).normalized()
        parts.append(tint(sweep("oarshaft", [A - d * 0.12, Bv], 0.022, mat("wood_light"), sides=6, seg=1), 0.95))
        blade = uvsphere("oarblade", 1.0, (10, 5), (0, 0, 0), scale=(0.2, 0.075, 0.018), mat=mat("wood_light"))
        R = Vector((1, 0, 0)).rotation_difference(d).to_matrix().to_4x4()
        xform(blade, Matrix.Translation(Bv + d * 0.18) @ R @ Matrix.Rotation(0.3 if k else -0.3, 4, 'X'))
        parts.append(tint(blade, 0.95))
        tip = uvsphere("oartip", 1.0, (8, 4), (0, 0, 0), scale=(0.07, 0.077, 0.02), mat=mat("coral"))
        xform(tip, Matrix.Translation(Bv + d * 0.31) @ R @ Matrix.Rotation(0.3 if k else -0.3, 4, 'X'))
        parts.append(tip)
    boat = join_t(parts, "boat_tmp")
    # pulled up on the sand: rolled a little onto its side, bow raised a touch
    xform(boat, Matrix.Rotation(math.radians(9), 4, 'X') @ Matrix.Rotation(math.radians(-3), 4, 'Y'))
    zmin = min(v.co.z for v in boat.data.vertices)
    xform(boat, Matrix.Translation((0, 0, -zmin - 0.03)))
    rest = [boat, sand_mound(0.45, 0.05, 1102, Ry=0.3, seg=14)]
    xform(rest[1], Matrix.Translation((0.0, -0.1, -0.02)) @ Matrix.Scale(2.2, 4, (1, 0, 0)))
    for pos in ((-1.05, 0.35), (0.7, 0.5)):
        rest += dune_tuft((pos[0], pos[1], 0), rnd, n=5, h=rnd.uniform(0.25, 0.35))
    return assemble("rowboat", rest, rays=14, dist=0.3, strength=0.6)


# ---------------------------------------------------------------- tidepool rocks
def urchin(c, R, rnd, n=22):
    c = Vector(c)
    parts = [uvsphere("urchin", R, (10, 6), tuple(c), scale=(1, 1, 0.8), mat=mat("urchin"))]
    for k in range(n):
        z = rnd.uniform(-0.2, 1.0)
        a = rnd.uniform(0, TAU)
        d = Vector((math.sqrt(1 - z * z) * math.cos(a), math.sqrt(1 - z * z) * math.sin(a), z))
        parts.append(sweep("spine", [c + d * R * 0.7, c + d * R * 2.0], [0.012, 0.0], mat("urchin"), sides=3, seg=1, caps=(None, None)))
    return parts


def build_tidepool_rocks():
    rnd = random.Random(1201)
    parts = []
    # the pool: a sandy basin and a glossy turquoise water disc
    basin = lathe("basin", [(0.0, -0.02), (0.6, -0.02), (0.62, 0.06), (0.0, 0.06)], seg=18, mat=mat("water_deep"))
    parts.append(tint(basin, 0.8))
    water = lathe("pool", [(0.0, 0.1), (0.5, 0.1), (0.62, 0.09), (0.64, 0.05), (0.0, 0.05)], seg=24, mat=mat("water"),
                  radial_fn=lambda rr, zz, phi: (rr * (1 + 0.06 * math.sin(phi * 3 + 1) + 0.04 * math.sin(phi * 5)), zz))
    tint(water, lambda co: 0.85 + 0.2 * smoothstep(0.55, 0.0, math.hypot(co.x, co.y)))
    parts.append(water)
    # the ring of warm rocks
    ring = [(0.0, 0.42, 0.24), (0.6, 0.34, 0.2), (1.25, 0.46, 0.26), (1.95, 0.3, 0.18), (2.6, 0.4, 0.22), (3.3, 0.5, 0.3), (4.0, 0.28, 0.18),
            (4.6, 0.36, 0.2), (5.3, 0.44, 0.24)]
    rocks = []
    for k, (a, s, h) in enumerate(ring):
        rr = 0.66 + 0.08 * math.sin(k * 2.3)
        p = Vector((math.cos(a) * rr, math.sin(a) * rr, 0))
        blobs = [((0, 0, h * 0.55), (s * 0.55, s * 0.45, h * 0.6))]
        if s > 0.35:
            blobs.append(((s * 0.2, s * 0.1, h * 0.8), (s * 0.3, s * 0.28, h * 0.4)))
        r_ = rock(f"trock{k}", blobs, 120 + k, target=150 if s > 0.35 else 110, voxel=0.03)
        xform(r_, Matrix.Translation(p) @ Matrix.Rotation(a, 4, 'Z'))
        o = Vector((k * 3.0, 7.0, 0))
        r_["tint"] = [stone_tint(v.co, o) for v in r_.data.vertices]
        rocks.append(r_)
        parts.append(r_)
    # sea-green weed cushions on a few rocks
    for r_ in rocks[::3]:
        h = max(v.co.z for v in r_.data.vertices)
        mo, _ = moss_cushions(r_, rnd, 5, r=(0.05, 0.08), zmin=0.4 * h, nz=0.5, flat=0.5, target=60, min_d=0.04, patches=1, patch_r=0.16)
        if mo:
            mo.data.materials[0] = mat("seaweed")
            parts.append(mo)
    # a starfish sunning on a rock, an urchin at the water's edge, a coral sprig rising out of the pool
    top = max(rocks[5].data.vertices, key=lambda v: v.co.z).co.copy()
    sf = starfish_mesh("pstar", 0.09, 0.022, "starfish", seed=3, curl=(0.0, 0.1, 0.0, 0.05, 0.08), seg=30)
    xform(sf, Matrix.Translation(top + Vector((0, 0, -0.025))) @ Matrix.Rotation(0.8, 4, 'Z') @ Matrix.Rotation(0.15, 4, 'X'))
    parts.append(sf)
    parts += urchin((0.32, -0.3, 0.1), 0.065, rnd)
    sprig = []
    coral_branch((-0.15, 0.12, 0.04), (0.1, 0.0, 1), 0.16, 0.035, 1, rnd, sprig, "coral_pink", spread=0.6)
    parts += sprig
    parts.append(scallop("shell", 0.06, "shell_pink", Matrix.Translation((0.95, -0.25, 0.01)) @ Matrix.Rotation(1.2, 4, 'Z'), ribs=5))
    return assemble("tidepool_rocks", parts, rays=14, dist=0.3, strength=0.6)


# ---------------------------------------------------------------- tide post
def build_tide_post():
    rnd = random.Random(1301)
    parts = [sand_mound(0.42, 0.06, 1301, seg=16)]
    TOP = 1.5
    hw = 0.085
    post = sweep("tpost", [(0, 0, -0.08), (0.004, 0, TOP * 0.5), (0, 0, TOP)], [hw * 1.03, hw, hw * 0.98], mat("cream"), sides=16, p=3.6, seg=6,
                 caps=('flat', 'round'))
    band = 0.2
    assign_material(post, mat("coral"), lambda c, n: c.z > 0.02 and int(c.z / band) % 2 == 1 and c.z < TOP - 0.01)
    tint(post, lambda co: (0.8 + 0.2 * smoothstep(0.0, 0.5, co.z)) * (0.94 + 0.06 * noise.noise(co * 12)))
    parts.append(post)
    # notch marks on the front: a long tick every 0.2 and a short one between
    for k in range(1, int(TOP / 0.1)):
        z = k * 0.1
        L = 0.1 if k % 2 == 0 else 0.055
        parts.append(rbox("tick", (L, 0.014, 0.016), (-hw * 0.95 + L / 2 + 0.01, -hw - 0.004, z), mat("ink"), 0.0))
    # a cap, a short pole with a coral pennant
    parts.append(tint(rbox("tcap", (0.22, 0.22, 0.05), (0, 0, TOP + 0.02), mat("wood"), 0.015, seg=1), 0.9))
    parts.append(tint(sweep("flagpole", [(0, 0, TOP + 0.04), (0, 0, TOP + 0.42)], 0.016, mat("wood_dark"), sides=5, seg=1, caps=(None, 'round')), 0.9))
    fl = []
    for i in range(7):
        u = i / 6
        x = 0.02 + 0.26 * u
        hh = 0.075 * (1 - u)
        w = 0.015 * math.sin(u * 5.5)
        fl.append((x, hh, w))
    bmf = bmesh.new()
    tv = [bmf.verts.new((x, w - 0.006, TOP + 0.36 + h)) for x, h, w in fl]
    bv = [bmf.verts.new((x, w - 0.006, TOP + 0.36 - h)) for x, h, w in fl]
    tv2 = [bmf.verts.new((x, w + 0.006, TOP + 0.36 + h)) for x, h, w in fl]
    bv2 = [bmf.verts.new((x, w + 0.006, TOP + 0.36 - h)) for x, h, w in fl]
    for i in range(6):
        bmf.faces.new((tv[i], bv[i], bv[i + 1], tv[i + 1]))
        bmf.faces.new((tv2[i + 1], bv2[i + 1], bv2[i], tv2[i]))
        bmf.faces.new((tv[i + 1], tv2[i + 1], tv2[i], tv[i]))
        bmf.faces.new((bv[i], bv2[i], bv2[i + 1], bv[i + 1]))
    bmf.faces.new((tv[0], tv2[0], bv2[0], bv[0]))
    bmesh.ops.recalc_face_normals(bmf, faces=bmf.faces)
    mef = bpy.data.meshes.new("pennant")
    bmf.to_mesh(mef)
    bmf.free()
    mef.materials.append(mat("coral"))
    pen = mesh_object("pennant", mef)
    parts.append(tint(pen, 1.0))
    # rope wound round it, barnacles and seaweed at its foot
    parts.append(rope_wrap((0, 0, 0.72), (0, 0, 1), hw * 1.25, 0.12, 3.0, r=0.016))
    for k in range(9):
        a = rnd.uniform(0, TAU)
        z = rnd.uniform(0.05, 0.36)
        d = Vector((math.cos(a), math.sin(a), 0))
        r = hw * squircle_r(a, 3.6) + 0.005
        bb = lathe("barnacle", [(0.0, 0.0), (0.03, 0.0), (0.022, 0.03), (0.012, 0.032), (0.008, 0.02), (0.0, 0.02)], seg=7, mat=mat("cream"))
        xform(bb, Matrix.Translation(d * r + Vector((0, 0, z))) @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4() @
              Matrix.Scale(rnd.uniform(0.7, 1.2), 4))
        parts.append(tint(bb, rnd.uniform(0.85, 1.0)))
    for k in range(5):
        a = TAU * k / 5 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = [d * (hw + 0.01) + Vector((0, 0, 0.32 - 0.05 * k % 3)), d * (hw + 0.05) + Vector((0, 0, 0.18)), d * (hw + 0.1) + Vector((0, 0, 0.05)),
               d * (hw + 0.2) + Vector((0, 0, 0.04))]
        parts.append(tint(sweep("weed", pts, [0.03, 0.03, 0.025, 0.0], mat("seaweed"), sides=3, seg=2, flat=0.25, caps=(None, None),
                                up=(-d.y, d.x, 0)), rnd.uniform(0.85, 1.05)))
    parts.append(scallop("shell", 0.06, "shell_pink", Matrix.Translation((0.26, -0.2, 0.04)) @ Matrix.Rotation(0.6, 4, 'Z'), ribs=5))
    return assemble("tide_post", parts, rays=12, dist=0.25, strength=0.55)


# ---------------------------------------------------------------- driftwood, dune grass, parasol, buoy, sandcastle
def build_driftwood():
    rnd = random.Random(1401)
    parts = [sand_mound(0.5, 0.04, 1401, Ry=0.3, seg=14)]
    xform(parts[0], Matrix.Scale(1.6, 4, (1, 0, 0)))
    pts = [(-0.72, 0.02, 0.1), (-0.3, -0.03, 0.12), (0.15, 0.03, 0.11), (0.68, -0.02, 0.085)]
    log = sweep("log", pts, [0.12, 0.115, 0.1, 0.085], mat("driftwood"), sides=10, seg=3, caps=('flat', 'flat'), wob=0.14, wob_f=3.5, seed=7)
    off = Vector((2.0, 3.0, 0))
    tint(log, lambda co: (0.82 + 0.18 * noise.noise(Vector((co.x * 2.0, co.y * 26, co.z * 26)) + off)) *
         (1.08 if abs(co.x) > 0.66 else 1.0) * (0.85 + 0.15 * smoothstep(0.0, 0.18, co.z)))
    parts.append(log)
    # a broken branch stub and a gnarled root end
    parts.append(tint(sweep("stub", [(0.0, 0.0, 0.18), (0.08, -0.05, 0.36), (0.12, -0.07, 0.42)], [0.05, 0.035, 0.03], mat("driftwood"), sides=7, seg=2,
                            caps=(None, 'flat'), wob=0.15, seed=3), 0.95))
    for k in range(4):
        a = TAU * k / 4 + 0.4
        d = Vector((-0.6, math.cos(a), math.sin(a) * 0.7)).normalized()
        b = Vector((-0.7, 0, 0.1))
        parts.append(tint(sweep("rootlet", [b, b + d * 0.14, b + d * 0.24 + Vector((0, 0, -0.04))], [0.045, 0.03, 0.012], mat("driftwood"), sides=5,
                                seg=2, caps=(None, None), wob=0.1, seed=k), 0.88))
    # a curl of seaweed draped over the log, trailing onto the sand
    sw = []
    for k in range(11):
        t = k / 10
        a = -0.6 + t * 4.2
        sw.append(Vector((0.2 + t * 0.32, math.cos(a) * 0.14, 0.1 + math.sin(a) * 0.14)))
    sw.append(sw[-1] + Vector((0.1, -0.1, -0.05)))
    sw.append(Vector((sw[-1].x + 0.15, sw[-1].y - 0.08, 0.06)))
    parts.append(tint(sweep("weed", sw, [0.013] * (len(sw) - 1) + [0.0], mat("seaweed"), sides=4, seg=2, flat=4.5, up=(1, 0, 0)), 1.0))
    parts.append(spiral_shell("shell", 0.1, 0.03, "shell_pink", Matrix.Translation((-0.25, -0.24, 0.035)) @ Matrix.Rotation(-0.8, 4, 'Z'),
                              turns=2.2, per=6, sides=6))
    parts += dune_tuft((0.45, 0.22, 0.02), rnd, n=5, h=0.3)
    return assemble("driftwood", parts, rays=12, dist=0.2, strength=0.55)


def build_dune_grass():
    rnd = random.Random(1501)
    parts = [sand_mound(0.32, 0.07, 1501, seg=14)]
    for (x, y, h, n) in ((0.0, 0.0, 0.82, 9), (-0.13, 0.08, 0.62, 7), (0.12, -0.06, 0.55, 6)):
        parts += dune_tuft((x, y, 0.05), rnd, n=n, h=h, spread=0.05, w=0.026)
    parts += thrift((0.16, 0.1, 0.04), 0.36, rnd, R=0.055)
    parts += thrift((-0.12, -0.12, 0.04), 0.28, rnd, R=0.05)
    return assemble("dune_grass", parts, rays=12, dist=0.2, strength=0.55)


def build_parasol():
    rnd = random.Random(1601)
    parts = [sand_mound(0.32, 0.08, 1601, seg=14)]
    H_, R = 1.95, 0.92
    tilt = Matrix.Rotation(math.radians(11), 4, 'Y') @ Matrix.Rotation(math.radians(-4), 4, 'X')
    P = 8

    def scal(rr, zz, phi):
        f = (phi / (TAU / P)) % 1.0
        sag = math.sin(math.pi * f)
        return (rr * (1 - 0.05 * sag * (rr / R)), zz - 0.04 * sag * (rr / R) ** 2)
    prof = [(0.0, H_ + 0.02), (R * 0.3, H_ - 0.04), (R * 0.65, H_ - 0.17), (R, H_ - 0.36), (R * 0.99, H_ - 0.39), (R * 0.6, H_ - 0.22),
            (R * 0.2, H_ - 0.08), (0.0, H_ - 0.05)]
    can = lathe("canopy", prof, seg=P * 4, mat=mat("peach"), radial_fn=scal)
    assign_material(can, mat("cream"), lambda c, n: int(((math.atan2(c.y, c.x) + TAU) % TAU) / (TAU / P)) % 2 == 1)
    tint(can, lambda co: 0.86 + 0.16 * smoothstep(H_ - 0.4, H_, co.z))
    parts.append(can)
    # bobbles hanging at the panel points, a finial, the pole
    for k in range(P):
        a = TAU * k / P
        parts.append(uvsphere("bobble", 0.035, (6, 4), (math.cos(a) * R * 1.0, math.sin(a) * R * 1.0, H_ - 0.43), mat=mat("coral")))
    parts.append(uvsphere("finial", 0.05, (8, 5), (0, 0, H_ + 0.05), mat=mat("wood_dark")))
    parts.append(tint(sweep("pole", [(0, 0, -0.2), (0, 0, H_)], 0.03, mat("wood"), sides=7, seg=1, caps=(None, None)), 0.95))
    parts.append(H.cyl("hinge", 0.042, 0.06, (0, 0, 1.0), mat("brass"), seg=8))
    for o in parts[1:]:
        xform(o, tilt)
    for pos in ((0.24, -0.1), (-0.2, 0.18)):
        parts += dune_tuft((pos[0], pos[1], 0.04), rnd, n=4, h=0.24)
    return assemble("parasol", parts, rays=12, dist=0.35, strength=0.55)


def build_buoy():
    rnd = random.Random(1701)
    parts = []
    prof = [(0.0, -0.22), (0.12, -0.2), (0.21, -0.1), (0.25, 0.0), (0.245, 0.06), (0.2, 0.14), (0.17, 0.25), (0.15, 0.34), (0.1, 0.36), (0.0, 0.36)]
    body = lathe("buoybody", prof, seg=16, mat=mat("cream"))
    assign_material(body, mat("stripe_red"), lambda c, n: c.z < 0.0 or 0.12 < c.z < 0.24 or c.z > 0.33)
    tint(body, lambda co: 0.82 + 0.2 * smoothstep(-0.2, 0.35, co.z))
    parts.append(body)
    parts.append(H.torus("fender", 0.255, 0.03, (0, 0, 0.03), mat("rope"), seg=(18, 4)))
    # the cage: three bars up to a little cap, a brass bell hanging inside
    for k in range(3):
        a = TAU * k / 3
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(sweep("cage", [d * 0.1 + Vector((0, 0, 0.35)), d * 0.08 + Vector((0, 0, 0.5)), Vector((0, 0, 0.6))], 0.012, mat("iron"), sides=4, seg=2))
    parts.append(uvsphere("capball", 0.03, (6, 4), (0, 0, 0.62), mat=mat("coral")))
    bell = lathe("bell", [(0.0, 0.53), (0.025, 0.525), (0.045, 0.48), (0.06, 0.43), (0.07, 0.42), (0.0, 0.42)], seg=10, mat=mat("brass"))
    parts.append(bell)
    parts.append(uvsphere("clapper", 0.014, (5, 3), (0, 0, 0.41), mat=mat("brass")))
    parts.append(H.torus("eye", 0.03, 0.008, (0, -0.2, -0.17), mat("iron"), rot=(0, math.pi / 2, 0), seg=(8, 3)))
    return assemble("buoy", parts, rays=12, dist=0.2, strength=0.5, ground=False)


def build_sandcastle():
    rnd = random.Random(1801)
    parts = [sand_mound(0.45, 0.06, 1801, seg=18, m="sand_dark")]
    off = Vector((5.0, 1.0, 0))

    def bucket_tower(name, c, r, h, crenel=True):
        c = Vector(c)
        prof = [(0.0, 0.0), (r * 1.12, 0.0)]
        for k in range(6):
            z = h * (k + 1) / 6
            prof.append((r * (1.1 - 0.12 * (k + 1) / 6) * (0.97 if k % 2 else 1.0), z))
        prof.append((0.0, h))

        def crn(rr, zz, phi):
            if crenel and zz > h - 1e-4 and rr > 0.01:
                return (rr, zz)
            return (rr, zz)
        t = lathe(name, prof, seg=16, mat=mat("sand"), radial_fn=crn)
        xform(t, Matrix.Translation(c))
        out = [t]
        if crenel:
            for k in range(6):
                a = TAU * k / 6
                out.append(rbox("merlon", (r * 0.42, r * 0.32, r * 0.42), (c.x + math.cos(a) * r * 0.82, c.y + math.sin(a) * r * 0.82, c.z + h + r * 0.18),
                                mat("sand"), r * 0.08, seg=1, rot=(0, 0, a)))
        else:
            cone = lathe(name + "_cone", [(0.0, h + r * 1.5), (r * 0.95, h), (0.0, h)], seg=12, mat=mat("sand"))
            xform(cone, Matrix.Translation(c))
            out.append(cone)
        for o in out:
            tint(o, lambda co: (0.88 + 0.1 * noise.noise(co * 25 + off)) * (0.8 + 0.2 * smoothstep(c.z, c.z + h, co.z)))
        return out
    parts += bucket_tower("keep", (0.0, 0.05, 0.03), 0.15, 0.32)
    parts += bucket_tower("tower", (-0.27, -0.1, 0.02), 0.09, 0.2)
    parts += bucket_tower("tower", (0.27, -0.08, 0.02), 0.09, 0.2, crenel=False)
    parts += bucket_tower("tower", (0.05, 0.3, 0.02), 0.08, 0.17)
    for a, b in (((-0.27, -0.1), (0.0, 0.05)), ((0.27, -0.08), (0.0, 0.05))):
        a, b = Vector((a[0], a[1], 0)), Vector((b[0], b[1], 0))
        c = (a + b) / 2
        d = b - a
        w = rbox("wall", (d.length, 0.07, 0.13), (c.x, c.y - 0.04, 0.09), mat("sand"), 0.02, seg=1, rot=(0, 0, math.atan2(d.y, d.x)))
        parts.append(tint(w, 0.9))
    # an arched door, a shell on top of the keep and a tiny coral flag
    door = prism("door", [(x, z + 0.04) for x, z in arch_outline(0.08, 0.12, 6)], 0.03, mat("sand_dark"))
    xform(door, Matrix.Translation((0, 0.05 - 0.165, 0.0)))
    parts.append(tint(door, 0.55))
    parts.append(scallop("crown", 0.07, "shell_pink", Matrix.Translation((0.0, 0.0, 0.36)) @ Matrix.Rotation(-1.1, 4, 'X')))
    parts.append(sweep("stick", [(0.06, 0.1, 0.33), (0.06, 0.1, 0.62)], 0.007, mat("wood_dark"), sides=4, seg=1))
    flag = prism("flag", [(0.0, 0.0), (0.12, -0.035), (0.0, -0.07)], 0.008, mat("coral"))
    xform(flag, Matrix.Translation((0.065, 0.1, 0.615)))
    parts.append(flag)
    # a little upturned bucket and spade beside it
    bk = lathe("pail", [(0.0, 0.16), (0.07, 0.16), (0.09, 0.0), (0.0, 0.0)], seg=12, mat=mat("teal"))
    xform(bk, Matrix.Translation((0.34, 0.24, 0.0)))
    parts.append(tint(bk, 0.95))
    parts.append(tint(sweep("spade", [(-0.36, 0.22, 0.03), (-0.2, 0.32, 0.04)], 0.012, mat("butter"), sides=4, seg=1), 0.95))
    sp = uvsphere("spadeblade", 1.0, (8, 4), (-0.4, 0.2, 0.025), scale=(0.06, 0.045, 0.012), mat=mat("butter"))
    parts.append(sp)
    return assemble("sandcastle", parts, rays=12, dist=0.15, strength=0.55)


# ---------------------------------------------------------------- main
BUILDERS = [
    ("palm_a", build_palm_a),
    ("palm_b", build_palm_b),
    ("palm_short", build_palm_short),
    ("lighthouse", build_lighthouse),
    ("beach_hut", build_beach_hut),
    ("beach_hut_b", build_beach_hut_b),
    ("boardwalk", build_boardwalk),
    ("pier", build_pier),
    ("coral_a", build_coral_a),
    ("coral_b", build_coral_b),
    ("coral_c", build_coral_c),
    ("shells", build_shells),
    ("starfish", build_starfish),
    ("crab", build_crab),
    ("hammock", build_hammock),
    ("tiki_lantern", build_tiki_lantern),
    ("rowboat", build_rowboat),
    ("tidepool_rocks", build_tidepool_rocks),
    ("tide_post", build_tide_post),
    ("driftwood", build_driftwood),
    ("dune_grass", build_dune_grass),
    ("parasol", build_parasol),
    ("buoy", build_buoy),
    ("sandcastle", build_sandcastle),
]

CAPS = {"palm_a": 5000, "palm_b": 5500, "lighthouse": 6500, "beach_hut": 6000, "beach_hut_b": 6000, "hammock": 5000,
        "pier": 3600, "tidepool_rocks": 3500, "coral_a": 3200, "coral_b": 3200, "palm_short": 3200}
PREVIEW_VIEW = {  # name: (camera direction, lift, margin)
    "buoy": ((0.9, -1.7, 0.6), 0.25, 1.15),
    "boardwalk": ((0.9, -1.7, 0.9), 1.5, 1.15),
    "pier": ((0.9, -1.7, 0.9), 1.5, 1.1),
}


def render_single(objs, show, name, direction=(0.9, -1.7, 0.75), lens=50, margin=1.15, res=640, lift=0.0):
    for o in objs:
        o.hide_render = o not in show
    saved = [o.location.z for o in show]
    for o in show:
        o.location.z += lift
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    cam = frame_camera(show, direction=direction, lens=lens, margin=margin)
    path = os.path.join(PREVIEWS, f"cove_{name}.png")
    render_to(path, cam)
    bpy.data.objects.remove(cam)
    for o, z in zip(show, saved):
        o.location.z = z
    return path


def setup_previews():
    mask_preview_materials(sheen=0.0)
    preview_scene(scale=3.0, floor_color=(0.5, 0.33, 0.16), world=(0.55, 0.46, 0.6))
    sc = bpy.context.scene
    sc.view_settings.exposure = -1.0


def main():
    ensure_dirs()
    reset()
    objs = []
    for name, fn in BUILDERS:
        if ONLY and name not in ONLY:
            continue
        out = fn()
        objs += list(out) if isinstance(out, (list, tuple)) else [out]
    for o in objs:
        d = o.dimensions
        n = tri_count([o])
        cap = CAPS.get(o.name, 3000)
        lo = [min((o.matrix_world @ Vector(c))[i] for c in o.bound_box) for i in range(3)]
        print("TRIS", o.name, n, "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "z %.2f..%.2f" % (lo[2], lo[2] + d.z),
              "mats", ",".join(m.name for m in o.data.materials), "" if n <= cap else "OVER BUDGET %d" % cap)
    hubs = make_hubs()
    if not ONLY:
        export_glb(os.path.join(ASSETS, "cove.glb"), objs + hubs)
    if "--previews" in ARGS:
        previews(objs)


def make_hubs():
    out = []
    for name, loc in HUBS.items():
        if ONLY and name.rsplit("_", 1)[0] not in ONLY:
            continue
        e = bpy.data.objects.new(name, None)
        e.location = loc
        link(e)
        out.append(e)
        print("HUB", name, "Blender (%.3f, %.3f, %.3f)  glTF (%.3f, %.3f, %.3f)" % (loc.x, loc.y, loc.z, loc.x, loc.z, -loc.y))
    return out


HUBS = {"lighthouse_hub": LIGHTHOUSE_HUB}


def previews(objs):
    setup_previews()
    byname = {o.name: o for o in objs}
    for o in objs:
        if o.name.endswith("_window"):   # shown with its house
            continue
        d, lift, margin = PREVIEW_VIEW.get(o.name, ((0.9, -1.7, 0.75), 0.0, 1.15))
        show = [o] + ([byname[o.name + "_window"]] if o.name + "_window" in byname else [])
        render_single(objs, show, o.name, direction=d, lift=lift, margin=margin)
    if not ONLY:
        lineup(objs, byname)
        vignette(objs, byname)


def place_all(objs, byname, layout):
    """Move parts (and their windows) to layout {name: (x, y, z, yaw)}; everything else is hidden. Returns a restore fn."""
    saved = {o.name: (o.location.copy(), o.rotation_euler.copy(), o.hide_render) for o in objs}
    for o in objs:
        o.hide_render = True
    for n, (x, y, z, yaw) in layout.items():
        for o in [byname.get(n), byname.get(n + "_window")]:
            if o is None:
                continue
            o.location = (x, y, z)
            o.rotation_euler = (0, 0, yaw)
            o.hide_render = False
    bpy.context.view_layer.update()

    def restore():
        for o in objs:
            loc, rot, hid = saved[o.name]
            o.location, o.rotation_euler, o.hide_render = loc, rot, hid
    return restore


def lineup(objs, byname):
    """Every part in three ranks: the big ones at the back, the middle-sized, the small scatter in front."""
    ranks = [(["palm_b", "lighthouse", "beach_hut", "palm_a", "beach_hut_b", "hammock"], 6.0, 0.5),
             (["pier", "tiki_lantern", "parasol", "rowboat", "tide_post", "palm_short", "boardwalk"], 1.2, 0.5),
             (["coral_a", "coral_b", "coral_c", "tidepool_rocks", "shells", "starfish", "crab", "driftwood", "dune_grass", "buoy",
               "sandcastle"], -2.0, 0.35)]
    layout = {}
    for names, y, gap in ranks:
        names = [n for n in names if n in byname]
        spans = []
        for n in names:
            o = byname[n]
            xs = [(o.matrix_world @ Vector(c)).x - o.location.x for c in o.bound_box]
            spans.append((min(xs), max(xs)))
        total = sum(b - a for a, b in spans) + gap * (len(names) - 1)
        x = -total / 2
        for n, (a, b) in zip(names, spans):
            layout[n] = (x - a, y, 0.35 if n in ("pier", "boardwalk") else 0.0, 0.0)   # decks sit at z = 0: lift them to show
            x += (b - a) + gap
    restore = place_all(objs, byname, layout)
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = 2000, 1000
    shown = [byname[n] for n in layout]
    cam = frame_camera(shown, direction=(0.1, -1.75, 0.75), lens=40, margin=0.82)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(os.path.join(PREVIEWS, "cove_parts.png"), cam)
    bpy.data.objects.remove(cam)
    restore()


def vignette(objs, byname):
    """A little Coral Cove scene: the lighthouse and palms behind, the huts, a boardwalk running out to the pier over
    a turquoise lagoon, the small things scattered on the sand."""
    layout = {
        "lighthouse": (-5.6, 4.6, 0, 0.3), "palm_b": (-3.0, 6.0, 0, 2.6), "palm_a": (5.6, 5.6, 0, 3.4),
        "beach_hut": (-1.6, 3.0, 0, 0.15), "beach_hut_b": (1.9, 3.4, 0, -0.25), "palm_short": (-3.9, 1.6, 0, 1.0),
        "hammock": (-7.6, 0.8, 0, 0.5), "tiki_lantern": (0.25, 1.4, 0, 0), "parasol": (-1.9, -0.6, 0, 0.4),
        "sandcastle": (-1.0, -1.6, 0, 0.3), "crab": (0.4, -1.9, 0, -0.4), "starfish": (-0.35, -2.4, 0, 0),
        "shells": (1.4, -1.5, 0, 0), "dune_grass": (-3.6, -0.6, 0, 0), "driftwood": (-4.9, -1.9, 0, 0.3),
        "tidepool_rocks": (-2.9, -2.8, 0, 0), "coral_c": (3.0, -2.4, 0, 0),
        "boardwalk": (3.6, 0.6, 0.3, 0), "pier": (6.6, 0.6, 0.3, 0),
        "rowboat": (5.0, -1.7, 0, -0.35), "tide_post": (6.3, -0.7, 0, 0), "buoy": (9.6, -1.6, 0.03, 0),
        "coral_a": (8.4, 3.0, -0.2, 0), "coral_b": (9.4, 2.4, -0.25, 0.4), "dune_grass_2": None,
    }
    layout = {k: v for k, v in layout.items() if v is not None and k in byname}
    # a second boardwalk segment (a linked copy) between the first and the pier
    extra = []
    if "boardwalk" in byname:
        b2 = bpy.data.objects.new("boardwalk_copy", byname["boardwalk"].data)
        link(b2)
        b2.location = (5.6, 0.6, 0.3)

        extra.append(b2)
    restore = place_all(objs, byname, layout)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0)
    me = bpy.data.meshes.new("lagoon")
    bm.to_mesh(me)
    bm.free()
    wm = pbr("preview_lagoon", srgb("#3ecfc6"), rough=0.08)
    me.materials.append(wm)
    lagoon = mesh_object("lagoon", me)
    lagoon.scale = (8.0, 12.0, 1)
    lagoon.location = (14.6, 1.0, 0.03)
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = 1800, 1100
    shown = [byname[n] for n in layout]
    cam = frame_camera(shown, direction=(0.3, -1.5, 1.05), lens=35, margin=0.78)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(os.path.join(PREVIEWS, "cove_scene.png"), cam)
    bpy.data.objects.remove(cam)
    bpy.data.objects.remove(lagoon)
    for o in extra:
        bpy.data.objects.remove(o)
    restore()



if __name__ == "__main__":
    main()
