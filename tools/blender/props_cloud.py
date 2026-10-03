"""Cloud Sea & Sky Ruins prop kit -> assets/cloud.glb

Reference: docs/art/ref/world-cloud-sea-ruins.png (ART_DIRECTION.md section 4). Soft, chunky and
bevelled, slightly irregular, hand-made; never hard CG edges.

Parts (one mesh object each, exported at the origin; Blender Z-up, fronts face -Y):
  rune_stone       floating faceted diamond stone (~1.4 tall), glowing swirl rune front and back.
                   Pivot at its own centre (the game floats and spins it).
  rune_pedestal    round plinth (~0.5 tall, ~1.66 wide), glowing rune ring inlaid on top (rune lift base)
  pillar           whole fluted marble column (~3.5 tall), base and capital, climbing vines and flowers
  pillar_broken_a  broken column (~2 tall), jagged top, a tuft growing on the break
  pillar_broken_b  stump (~1.2 tall) and a fallen drum lying beside it (pivot at the pair's footprint centre)
  arch             ruined arch (~4 tall x 3.5 wide, opening 2.1 wide x 3.35 high), a voussoir missing
                   and fallen at the foot, glowing keystone rune, hanging vines and flowers
  banner           pole (~3 tall), crossbar, blue swallowtail cloth with a pale rune, orange pennant
  wind_chime       brass bell, brass and crystal chimes on a crossbar, crystal drop, paper tail (~1.2).
                   Pivot at the hanging point (top); everything hangs below z = 0.
  sky_dock         wooden dock (~3 x 2 deck, +X/-X ends open), deck top at z = 0, legs hang to z = -1.2,
                   rope railing on the two long sides (posts at y = +-1.07), coiled rope
  sail             mast (~4 tall) on crossed feet, triangular cream sail on a boom (+X), rigging, pennant
  bird_nest        twig nest with two little white birds and an egg (~0.55 tall)
  cloud_puff       soft cloud (~3 wide), pivot at its centre
  updraft_vent     (Gate E, props_cloud_e.py) a round vent where an updraft starts; empty `vent_hub` at its throat
  kite_post        (Gate E, props_cloud_e.py) a kite-and-streamer marker pole for updraft paths (~2.3 tall)
  steps            three worn sandstone steps, 1.6 wide (Y), rising 0.9 over 1.8 along +X
                   (x = -0.9 at the ground to x = +0.9 at the top, treads at z = 0.3 / 0.6 / 0.9)

COLOR_0: rgb = baked ambient occlusion (with a slight per-stone / per-plank tint; the cloud's
underside is a touch cooler), 1.0 on glowing (emissive) bits; alpha = 1.
Units: 1 = one lemming height. Budgets: <= 3000 tris per part (arch <= 5000).
Run: Blender -b --factory-startup -P tools/blender/props_cloud.py -- [--previews] [--only=pillar,arch]
     (--only skips the export unless --export is also given)
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix, Euler, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

ARGS = args()
TAU = 2 * math.pi
K_MB = 1.0 / 0.575  # metaball radius for a given surface radius (threshold 0.6, stiffness 2)
GLOW = ("rune", "crystal", "glow_warm")


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def materials():
    # Rich, not dusty: the logo's leaf green, sky blue, gold and pink against white marble.
    M = dict(
        marble=pbr("marble", srgb('#f1eadc'), rough=0.75),
        sandstone=pbr("sandstone", srgb('#ebc883'), rough=0.9),
        runestone=pbr("runestone", srgb('#a3aecb'), rough=0.6),
        rune=pbr("rune", srgb('#7486f2'), rough=0.4, emissive=srgb('#7d8dff')),
        vine=pbr("vine", srgb('#4f9c34'), rough=0.85),
        leaf=pbr("leaf", srgb('#68c040'), rough=0.8),
        petal=pbr("flower_white", srgb('#fdf9f0'), rough=0.7),
        petal_peach=pbr("flower_peach", srgb('#ff9cc4'), rough=0.7),
        heart=pbr("flower_heart", srgb('#ffc22e'), rough=0.6),
        cloth_blue=pbr("cloth_blue", srgb('#3d94ee'), rough=0.9),
        cloth_orange=pbr("cloth_orange", srgb('#ff9638'), rough=0.9),
        cloth_cream=pbr("cloth_cream", srgb('#fbf1dc'), rough=0.9),
        brass=pbr("brass", srgb('#e8b03c'), rough=0.35, metal=0.5),
        wood=pbr("wood", srgb('#a8703e'), rough=0.8),
        wood_dark=pbr("wood_dark", srgb('#6f4a2c'), rough=0.85),
        rope=pbr("rope", srgb('#d8b474'), rough=0.9),
        crystal=pbr("crystal", srgb('#a9c9f5'), rough=0.25, emissive=(0.28, 0.45, 0.85)),
        twig=pbr("twig", srgb('#8f6a3c'), rough=0.9),
        straw=pbr("straw", srgb('#d8b064'), rough=0.9),
        feather=pbr("feather", srgb('#f7f5f0'), rough=0.8),
        feather_grey=pbr("feather_grey", srgb('#cdd2dc'), rough=0.8),
        beak=pbr("beak", srgb('#ff9a3c'), rough=0.6),
        eye=pbr("eye", srgb('#2b2330'), rough=0.3),
        egg=pbr("egg", srgb('#8fd0f8'), rough=0.6),
        cloud=pbr("cloud", srgb('#f5f3ef'), rough=0.95),
    )
    return PT.add_materials(M)


# ---------------------------------------------------------------- small mesh helpers
def xform(ob, loc=(0, 0, 0), rot=(0, 0, 0), scale=None):
    M = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4()
    if scale is not None:
        M = M @ Matrix.Diagonal((*scale, 1.0))
    ob.data.transform(M)
    return ob


def bm_obj(bm, name, mat=None, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    if smooth:
        shade_smooth(ob)
    return ob


def _shape(bm, bevel, seg, jitter, seed, freq, sharp=0.5):
    """wobble the verts (coherent noise, so the block stays one piece), then round the sharp edges."""
    if jitter:
        off = Vector((seed * 7.13 + 0.3, seed * 3.71 + 1.7, seed * 1.37 + 5.1))
        for v in bm.verts:
            v.co += noise.noise_vector(v.co * freq + off) * jitter
    if bevel:
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > sharp]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=seg, affect='EDGES', profile=0.5,
                        clamp_overlap=True)


def rbox(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bevel=0.04, seg=2, jitter=0.0, seed=0,
         freq=2.0, top_cuts=0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if top_cuts:
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if all(v.co.z > 0 for v in e.verts)],
                                  cuts=top_cuts, use_grid_fill=True)
    _shape(bm, bevel, seg, jitter, seed, freq)
    ob = bm_obj(bm, name, mat)
    return xform(ob, loc, rot)


def prism(name, outline, lo, hi, axis='Z', mat=None, bevel=0.03, seg=2, jitter=0.0, seed=0, freq=2.5):
    """extrude a 2D outline: axis 'Z' -> outline in (x, y) from z=lo..hi; axis 'Y' -> outline in (x, z)."""
    bm = bmesh.new()

    def P(a, b, h):
        return (a, b, h) if axis == 'Z' else (a, h, b)
    v0 = [bm.verts.new(P(a, b, lo)) for a, b in outline]
    v1 = [bm.verts.new(P(a, b, hi)) for a, b in outline]
    bm.faces.new(v0)
    bm.faces.new(v1[::-1])
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _shape(bm, bevel, seg, jitter, seed, freq)
    return bm_obj(bm, name, mat)


def arc_outline(a0, a1, r_in, r_out, n, cx=0.0, cz=0.0):
    pts = [(cx + math.cos(a0 + (a1 - a0) * t / n) * r_out, cz + math.sin(a0 + (a1 - a0) * t / n) * r_out)
           for t in range(n + 1)]
    pts += [(cx + math.cos(a0 + (a1 - a0) * t / n) * r_in, cz + math.sin(a0 + (a1 - a0) * t / n) * r_in)
            for t in range(n, -1, -1)]
    return pts


def torus(name, R_, r, loc=(0, 0, 0), mat=None, rot=(0, 0, 0), seg=(24, 6)):
    bm = bmesh.new()
    vs = []
    for i in range(seg[0]):
        a = TAU * i / seg[0]
        for j in range(seg[1]):
            b = TAU * j / seg[1]
            vs.append(bm.verts.new(((R_ + r * math.cos(b)) * math.cos(a), (R_ + r * math.cos(b)) * math.sin(a),
                                    r * math.sin(b))))
    for i in range(seg[0]):
        for j in range(seg[1]):
            i2, j2 = (i + 1) % seg[0], (j + 1) % seg[1]
            bm.faces.new((vs[i * seg[1] + j], vs[i2 * seg[1] + j], vs[i2 * seg[1] + j2], vs[i * seg[1] + j2]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = bm_obj(bm, name, mat)
    return xform(ob, loc, rot)


def harden_bevel(ob, width, seg=2, angle=30):
    """bevel sharp edges and harden the normals: flat facets with soft, rounded edges."""
    m = ob.modifiers.new("bev", 'BEVEL')
    m.width = width
    m.segments = seg
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(angle)
    m.harden_normals = True
    m.profile = 0.5
    apply_modifiers(ob)
    return ob


def solidify(ob, thick):
    m = ob.modifiers.new("sol", 'SOLIDIFY')
    m.thickness = thick
    m.offset = 0.0
    m.use_rim = True
    m.use_even_offset = True
    apply_modifiers(ob)
    shade_smooth(ob)
    return ob


def sheet(name, P, nu, nv, mat, thick):
    """a cloth sheet from P(u, v) (u, v in 0..1), solidified so it shows from both sides."""
    bm = bmesh.new()
    g = [[bm.verts.new(P(i / nu, j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
    ob = bm_obj(bm, name, mat)
    return solidify(ob, thick)


def catmull(pts, step):
    """Catmull-Rom through pts, resampled every ~step (end points kept)."""
    P = [Vector(p) for p in pts]
    P = [P[0] + (P[0] - P[1])] + P + [P[-1] + (P[-1] - P[-2])]
    dense = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(16):
            t = k / 16
            dense.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
                                (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    dense.append(P[-2])
    out = [dense[0]]
    acc = 0.0
    for a, b in zip(dense, dense[1:]):
        acc += (b - a).length
        if acc >= step:
            out.append(b)
            acc = 0.0
    if (out[-1] - dense[-1]).length > step * 0.35:
        out.append(dense[-1])
    else:
        out[-1] = dense[-1]
    return out


def rope(name, pts, r, mat, sides=1, res=1):
    return tube(name, [Vector(p) for p in pts], r, mat, res=res, bevel_res=sides)


def sag(a, b, s, n=7):
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, i / (n - 1)) - Vector((0, 0, s * 4 * (i / (n - 1)) * (1 - i / (n - 1)))) for i in range(n)]


class Batch:
    """many tiny closed pieces (leaves, flowers, glyphs) in one bmesh with material slots."""

    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []
        self.closed = []

    def mi(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def v(self, co):
        return self.bm.verts.new(co)

    def f(self, vs, mat, closed=True):
        f = self.bm.faces.new(vs)
        f.material_index = self.mi(mat)
        f.smooth = True
        if closed:
            self.closed.append(f)
        return f

    def leaf(self, base, d, n, L, W, mat, curl=0.35, droop=0.15, rings=1):
        d = Vector(d).normalized()
        s = d.cross(Vector(n))
        if s.length < 1e-6:
            s = d.orthogonal()
        s.normalize()
        n = s.cross(d).normalized()
        base = Vector(base)

        def P(x, y, z):
            return self.v(base + d * x + s * y + n * z)
        b = P(0, 0, 0)
        tip = P(L, 0, -droop * L)
        stations = [(0.42, 0.5)] if rings == 1 else [(0.28, 0.46), (0.62, 0.42)]
        rs = []
        t = W * 0.1
        for fx, fw in stations:
            x, w = fx * L, fw * W
            dz = -droop * L * fx * fx
            rs.append([P(x, 0, dz + t), P(x, w, dz + curl * w), P(x, 0, dz - t * 0.7), P(x, -w, dz + curl * w)])
        for i in range(4):
            j = (i + 1) % 4
            self.f((b, rs[0][j], rs[0][i]), mat)
            self.f((rs[-1][i], rs[-1][j], tip), mat)
        for ra, rb in zip(rs, rs[1:]):
            for i in range(4):
                j = (i + 1) % 4
                self.f((ra[i], ra[j], rb[j], rb[i]), mat)

    def flower(self, c, n, r, petal, heart, k=5, spin=0.0):
        c = Vector(c)
        n = Vector(n).normalized()
        s = n.orthogonal().normalized()
        t = n.cross(s)
        ring = []
        hw = 0.55 * math.pi / k
        for i in range(k):
            a = spin + TAU * i / k
            for da, rr, lift in ((-hw, 0.95, 0.2), (hw, 0.95, 0.2), (math.pi / k, 0.3, 0.02)):
                aa = a + da
                ring.append(self.v(c + (s * math.cos(aa) + t * math.sin(aa)) * rr * r + n * lift * r))
        top = self.v(c + n * 0.08 * r)
        bot = self.v(c - n * 0.12 * r)
        m = len(ring)
        for i in range(m):
            j = (i + 1) % m
            self.f((top, ring[i], ring[j]), petal)
            self.f((bot, ring[j], ring[i]), petal)
        hr = [self.v(c + (s * math.cos(TAU * i / 5) + t * math.sin(TAU * i / 5)) * 0.3 * r + n * 0.1 * r)
              for i in range(5)]
        apex = self.v(c + n * 0.28 * r)
        for i in range(5):
            self.f((apex, hr[i], hr[(i + 1) % 5]), heart)
        self.f(hr[::-1], heart)

    def gem(self, c, up, side, h, w, d, mat, sides=4):
        """a small bipyramid (glowing dots, crystal drops)."""
        c, up, side = Vector(c), Vector(up).normalized(), Vector(side).normalized()
        fw = up.cross(side).normalized()
        ring = [self.v(c + side * math.cos(TAU * i / sides) * w + fw * math.sin(TAU * i / sides) * d)
                for i in range(sides)]
        a, b = self.v(c + up * h), self.v(c - up * h)
        for i in range(sides):
            j = (i + 1) % sides
            self.f((a, ring[i], ring[j]), mat)
            self.f((b, ring[j], ring[i]), mat)

    def slab(self, c, u, v, lu, lv, th, mat):
        """a flat box (glyph stroke): centre c, in-plane axes u, v, lengths lu, lv, thickness th."""
        c, u, v = Vector(c), Vector(u).normalized(), Vector(v).normalized()
        n = u.cross(v).normalized()
        vs = [self.v(c + u * (sx * lu / 2) + v * (sy * lv / 2) + n * (sz * th / 2))
              for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            self.f([vs[i] for i in q], mat)

    def tuft(self, c, M, rnd, n=6, size=0.16, spread=0.7, flowers=0, peach=False, up=(0, 0, 1)):
        c = Vector(c)
        up = Vector(up).normalized()
        s = up.orthogonal().normalized()
        t = up.cross(s)
        a0 = rnd.uniform(0, TAU)
        for i in range(n):
            a = a0 + TAU * i / n + rnd.uniform(-0.3, 0.3)
            radial = s * math.cos(a) + t * math.sin(a)
            d = (radial * spread * rnd.uniform(0.6, 1.2) + up).normalized()
            self.leaf(c + radial * 0.02, d, radial - up * 0.3, size * rnd.uniform(0.75, 1.2), size * 0.5,
                      M["leaf"], curl=0.4, droop=0.35)
        for i in range(flowers):
            a = a0 + TAU * (i + 0.5) / max(flowers, 1)
            radial = s * math.cos(a) + t * math.sin(a)
            p = c + up * size * rnd.uniform(0.55, 0.8) + radial * size * 0.35 * (flowers > 1)
            self.flower(p, (up + radial * 0.5), size * 0.42, M["petal_peach"] if (peach and i % 2 == 0) else M["petal"],
                        M["heart"], spin=rnd.uniform(0, 1))

    def to_obj(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.closed)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        ob = mesh_object(name, me)
        shade_smooth(ob)
        return ob


def vine(B, pts, radius, M, rnd, step=0.09, away=None, leaf=(0.12, 0.075), every=1, flowers=(), name="vine",
         taper=(1.0, 0.55), leaf_rings=2, sides=0, pairs=False, flower_r=0.075):
    """a vine through pts with alternating leaves; flowers: list of (fraction, peach?)."""
    S = catmull(pts, step)
    tb = tube(name, S, radius, M["vine"], res=1, bevel_res=sides, taper=taper)
    for i in range(1, len(S)):
        if i % every:
            continue
        p = S[i]
        tan = (S[min(i + 1, len(S) - 1)] - S[i - 1]).normalized()
        n = away(p) if away else Vector((0, -1, 0))
        side = 1 if i % 2 else -1
        s = tan.cross(n)
        if s.length < 1e-6:
            continue
        s.normalize()
        f = 1 - 0.35 * i / len(S)
        for sd in ((side, -side) if pairs else (side,)):
            d = (tan * rnd.uniform(0.2, 0.6) + s * sd).normalized()
            B.leaf(p + s * sd * radius * 0.8, d, n, leaf[0] * f * rnd.uniform(0.8, 1.2),
                   leaf[1] * f * rnd.uniform(0.85, 1.15), M["leaf"], rings=leaf_rings)
    for frac, peach in flowers:
        i = min(len(S) - 1, max(1, int(frac * (len(S) - 1))))
        p = S[i]
        n = away(p) if away else Vector((0, -1, 0))
        B.flower(p + n * 0.035, n + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0.3)),
                 flower_r * rnd.uniform(0.85, 1.15), M["petal_peach"] if peach else M["petal"], M["heart"],
                 spin=rnd.uniform(0, 1))
    return tb


# ---------------------------------------------------------------- colours
def islands(me):
    parent = list(range(len(me.vertices)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for e in me.edges:
        a, b = find(e.vertices[0]), find(e.vertices[1])
        if a != b:
            parent[a] = b
    return [find(i) for i in range(len(me.vertices))]


def finish(ob, dist=0.4, strength=0.6, rays=20, ground=True, tint=0.0, tint_mats=None, mottle=0.0, fn=None,
           seed=1):
    """bake AO into COLOR_0 (rgb), alpha = 1. Glowing materials stay at 1. tint: per-piece variation
    (only for pieces whose material is in tint_mats, if given). fn(i, co, n, matname, g) -> rgb."""
    others = []
    if ground:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=20)
        gp = bm_obj(bm, "ao_ground", smooth=False)
        gp.data.transform(Matrix.Translation((0, 0, -0.004)))
        others = [gp]
    ao = bake_ao(ob, rays=rays, dist=dist, strength=strength, others=others)
    for o in others:
        bpy.data.objects.remove(o)
    me = ob.data
    vmat = [""] * len(me.vertices)
    for p in me.polygons:
        m = me.materials[p.material_index] if me.materials else None
        for vi in p.vertices:
            vmat[vi] = m.name if m else ""
    isl = islands(me) if tint else None
    rnd = random.Random(seed)
    tints = {}

    def col(i, co, n):
        mname = vmat[i]
        if mname in GLOW:
            return (1.0, 1.0, 1.0, 1.0)
        g = ao[i]
        if tint and (tint_mats is None or mname in tint_mats):
            k = isl[i]
            if k not in tints:
                w = rnd.random()
                tints[k] = (1 - tint * rnd.random(), 1 - tint * 0.25 * w, 1 - tint * 0.6 * w)
            t3 = tints[k]
        else:
            t3 = (1.0, 1.0, 1.0)
        if mottle:
            g *= 1 - mottle * (0.5 + 0.5 * noise.noise(co * 2.2 + Vector((seed, 0, 0))))
        if fn:
            r, gg, b = fn(i, co, n, mname, g)
        else:
            r = gg = b = g
        return (r * t3[0], gg * t3[0] * t3[1], b * t3[0] * t3[2], 1.0)
    set_point_colors(ob, col)
    return ob


def recentre(ob, z_only=False):
    pts = [v.co for v in ob.data.vertices]
    c = Vector(((min(p.x for p in pts) + max(p.x for p in pts)) / 2, (min(p.y for p in pts) + max(p.y for p in pts)) / 2,
                (min(p.z for p in pts) + max(p.z for p in pts)) / 2))
    if z_only:
        c = Vector((0, 0, c.z))
    ob.data.transform(Matrix.Translation(-c))
    return ob


# ================================================================ parts
def build_rune_stone(M):
    """chunky cushion-cut crystal: a front and back table, crown facets, a narrow girdle band."""
    out = [(0.0, 0.72), (0.35, 0.25), (0.31, -0.23), (0.0, -0.70), (-0.31, -0.22), (-0.36, 0.24)]
    D, G = 0.27, 0.08
    TS, TZ = 0.52, 0.02
    rj = random.Random(3)
    bm = bmesh.new()
    g0 = [bm.verts.new((x, -G, z)) for x, z in out]
    g1 = [bm.verts.new((x, G, z)) for x, z in out]
    tf = [bm.verts.new((x * TS, -D, z * 0.56 + TZ)) for x, z in out]
    tb = [bm.verts.new((x * TS, D, z * 0.56 + TZ)) for x, z in out]
    n = len(out)
    bm.faces.new(tf)
    bm.faces.new(tb[::-1])
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((tf[i], tf[j], g0[j], g0[i]))
        bm.faces.new((g0[i], g0[j], g1[j], g1[i]))
        bm.faces.new((g1[i], g1[j], tb[j], tb[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for v in g0 + g1:
        v.co += Vector((rj.uniform(-1, 1) * 0.022, rj.uniform(-1, 1) * 0.012, rj.uniform(-1, 1) * 0.022))
    body = bm_obj(bm, "rs_body", M["runestone"])
    harden_bevel(body, 0.045, seg=3, angle=20)

    # the swirl rune: a spiral with a lift chevron over it and a drop under it
    def strokes(face_y, mirror):
        sx = -1 if mirror else 1
        cz = 0.02
        sp = []
        th_end = 2.4 * math.pi
        for k in range(20):
            th = th_end * k / 19
            r = 0.014 + 0.1 * th / th_end
            sp.append(Vector((sx * r * math.cos(th + math.pi / 2), face_y, cz + r * math.sin(th + math.pi / 2))))
        chev = [Vector((sx * -0.11, face_y, 0.2)), Vector((0, face_y, 0.29)), Vector((sx * 0.11, face_y, 0.2))]
        parts = [tube("rs_swirl", sp, 0.02, M["rune"], res=2, bevel_res=1, taper=(0.7, 1.0)),
                 tube("rs_chev", chev, 0.02, M["rune"], res=1, bevel_res=1)]
        for o in parts:
            for v in o.data.vertices:
                v.co.y = face_y + (v.co.y - face_y) * 0.45
        return parts
    fy = -D - 0.004
    parts = [body] + strokes(fy, False) + strokes(-fy, True)
    B = Batch()
    for y, sgn in ((fy - 0.004, -1), (-fy + 0.004, 1)):
        B.gem((0, y, 0.37), (0, 0, 1), (1, 0, 0), 0.04, 0.026, 0.012, M["rune"])
        B.gem((0, y, -0.2), (0, 0, 1), (1, 0, 0), 0.05, 0.03, 0.012, M["rune"])
        for x in (-0.12, 0.12):
            B.gem((x, y, -0.13), (0, 0, 1), (1, 0, 0), 0.02, 0.015, 0.01, M["rune"])
    parts.append(B.to_obj("rs_dots"))
    ob = join(parts, "rune_stone")
    recentre(ob)
    return finish(ob, dist=0.25, strength=0.35, ground=False)


def build_rune_pedestal(M):
    rnd = random.Random(21)
    parts = []

    def wob(k, amp=0.012):
        return lambda rr, zz, phi: (rr * (1 + amp * noise.noise(Vector((math.cos(phi) * 2.2, math.sin(phi) * 2.2, zz * 3 + k)))), zz)
    # a low sandstone step
    parts.append(lathe("ped_base", [(0.0, 0.0), (0.8, 0.0), (0.83, 0.025), (0.835, 0.075), (0.81, 0.105), (0.76, 0.12),
                                    (0.0, 0.12)], seg=28, mat=M["sandstone"], radial_fn=wob(1, 0.018)))
    # the drum: a ring of chunky marble blocks, every other one with a small glowing glyph
    B = Batch()
    k = 9
    for i in range(k):
        a0 = TAU * i / k + 0.022 + rnd.uniform(-0.03, 0.03)
        a1 = TAU * (i + 1) / k - 0.022 + rnd.uniform(-0.03, 0.03)
        ro = 0.7 + rnd.uniform(-0.012, 0.02)
        parts.append(prism(f"drum{i}", arc_outline(a0, a1, 0.45, ro, 2), 0.115, 0.415 + rnd.uniform(-0.012, 0.01), 'Z',
                           M["marble"], bevel=0.04, seg=2, jitter=0.014, seed=i, freq=2.0))
        if i % 2 == 0:
            am = (a0 + a1) / 2
            rad = Vector((math.cos(am), math.sin(am), 0))
            B.gem(rad * (ro + 0.012) + Vector((0, 0, 0.27)), (0, 0, 1), rad.cross(Vector((0, 0, 1))), 0.06, 0.035, 0.012,
                  M["rune"])
    # the cap: a marble disc with a soft rounded rim and a channel holding the glowing ring
    parts.append(lathe("ped_cap", [(0.0, 0.40), (0.7, 0.40), (0.735, 0.415), (0.752, 0.45), (0.737, 0.485), (0.7, 0.502),
                                   (0.585, 0.502), (0.565, 0.486), (0.435, 0.486), (0.415, 0.502), (0.0, 0.502)],
                       seg=28, mat=M["marble"], radial_fn=wob(2, 0.008)))
    parts.append(torus("ped_ring", 0.5, 0.032, (0, 0, 0.492), M["rune"], seg=(32, 5)))
    parts.append(torus("ped_ring2", 0.14, 0.022, (0, 0, 0.5), M["rune"], seg=(18, 4)))
    up = Vector((0, 0, 1))
    for i in range(8):
        a = TAU * i / 8 + TAU / 16
        rad = Vector((math.cos(a), math.sin(a), 0))
        tan = Vector((-math.sin(a), math.cos(a), 0))
        c = rad * 0.31 + Vector((0, 0, 0.505))
        kind = i % 3
        if kind == 0:  # a radial line with a dot
            B.slab(c - rad * 0.01, rad, tan, 0.13, 0.032, 0.016, M["rune"])
            B.gem(c + rad * 0.1, up, rad, 0.012, 0.028, 0.028, M["rune"])
        elif kind == 1:  # chevron pointing out
            for sg in (-1, 1):
                d = (rad + tan * sg * 0.9).normalized()
                B.slab(c + tan * sg * 0.034 - rad * 0.0, d, up.cross(d), 0.1, 0.03, 0.016, M["rune"])
        else:  # a diamond
            B.gem(c, up, rad, 0.012, 0.065, 0.042, M["rune"])
    B.gem((0, 0, 0.506), up, (1, 0, 0), 0.012, 0.065, 0.065, M["rune"])
    # leaves creeping round the foot
    B.tuft((math.cos(-1.1) * 0.8, math.sin(-1.1) * 0.8, 0.0), M, rnd, n=6, size=0.2, flowers=2)
    B.tuft((math.cos(2.4) * 0.8, math.sin(2.4) * 0.8, 0.0), M, rnd, n=5, size=0.17, flowers=1, peach=True)
    parts.append(B.to_obj("ped_bits"))
    ob = join(parts, "rune_pedestal")
    return finish(ob, dist=0.3, strength=0.55, tint=0.1, tint_mats=("marble",), seed=4)


# ---------------------------------------------------------------- columns
R_SHAFT = 0.35
FLUTES = 12
SHAFT_SEG = 48


def shaft_r(z, z0, z1):
    t = (z - z0) / max(z1 - z0, 1e-6)
    return R_SHAFT - 0.035 * t ** 1.4


def fluted(z0, z1, flutes=FLUTES, depth=0.085, fade_top=True, seed=0):
    """concave channels with crisp arrises between them (4 lathe segments per flute)."""
    def f(rr, zz, phi):
        fade = smoothstep(z0, z0 + 0.12, zz) * ((1 - smoothstep(z1 - 0.12, z1, zz)) if fade_top else 1.0)
        c = abs(math.sin(flutes * phi / 2)) ** 0.6
        w = 1 + 0.012 * noise.noise(Vector((math.cos(phi) * 1.5, math.sin(phi) * 1.5, zz * 1.2 + seed)))
        return rr * w * (1 - depth * fade * c), zz
    return f


def sharpen(ob, deg=45):
    ob.data.set_sharp_from_angle(angle=math.radians(deg))
    return ob


def top_z(ob, x, y):
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    hit = bvh.ray_cast(Vector((x, y, 50)), Vector((0, 0, -1)))
    return hit[0].z if hit[0] is not None else 0.0


def column_base(M, seed):
    parts = [rbox("plinth", (1.0, 1.0, 0.2), (0, 0, 0.1), mat=M["marble"], bevel=0.05, seg=2, jitter=0.02,
                  seed=seed, freq=1.5)]
    w = lambda rr, zz, phi: (rr * (1 + 0.014 * noise.noise(Vector((math.cos(phi) * 2, math.sin(phi) * 2, seed)))), zz)
    parts.append(lathe("cbase", [(0.0, 0.2), (0.47, 0.2), (0.5, 0.225), (0.505, 0.275), (0.47, 0.315), (0.41, 0.33),
                                 (0.42, 0.355), (0.405, 0.38), (0.37, 0.4), (0.355, 0.43), (0.0, 0.43)],
                       seg=20, mat=M["marble"], radial_fn=w))
    return parts


def broken_shaft(M, z_top, tilt, seed, rings=8, amp=0.14):
    z0 = 0.42
    prof = []
    for i in range(rings + 1):
        z = z0 + (z_top - z0) * i / rings
        prof.append((shaft_r(z, z0, 3.08), z))
    rt = shaft_r(z_top, z0, 3.08)
    prof += [(rt * 0.72, z_top), (rt * 0.4, z_top), (0.0, z_top)]
    sh = lathe("shaft", prof, seg=SHAFT_SEG, mat=M["marble"], radial_fn=fluted(z0, z_top, fade_top=False, seed=seed))
    off = Vector((seed * 3.1, seed * 1.7, 0))
    for v in sh.data.vertices:
        if v.co.z > z_top - 1e-4:
            q = Vector((v.co.x, v.co.y, 0))
            jag = tilt * v.co.x / rt + amp * noise.noise(q * 5.5 + off) + 0.5 * amp * noise.noise(q * 13 + off)
            v.co.z += jag * (0.55 + 0.45 * min(1.0, q.length / rt))
            v.co.x *= 1 + 0.06 * noise.noise(q * 9 + off)
            v.co.y *= 1 + 0.06 * noise.noise(q * 9 + off + Vector((4, 0, 0)))
    # the ring below the break is a bit chipped too
    for v in sh.data.vertices:
        if z_top - (z_top - z0) / rings - 1e-4 < v.co.z < z_top - 1e-4:
            v.co.z += 0.4 * amp * noise.noise(Vector((v.co.x, v.co.y, 0)) * 6 + off)
    sh.data.update()
    return sharpen(sh)


def column_vine(B, M, rnd, z_end, turns=1.1, a0=-1.9, flowers=(), leaf=(0.19, 0.12), offset=(0, 0, 0), pairs=False):
    off = Vector(offset)
    pts = [(math.cos(a0) * 0.62, math.sin(a0) * 0.62, 0.0), (math.cos(a0) * 0.55, math.sin(a0) * 0.55, 0.13),
           (math.cos(a0 + 0.1) * 0.53, math.sin(a0 + 0.1) * 0.53, 0.28)]
    n = max(4, int((z_end - 0.45) / 0.22))
    for k in range(n + 1):
        t = k / n
        a = a0 + 0.2 + t * TAU * turns
        z = 0.47 + t * (z_end - 0.47)
        r = shaft_r(z, 0.42, 3.08) + 0.03 + 0.012 * math.sin(k * 1.7)
        pts.append((math.cos(a) * r, math.sin(a) * r, z))
    pts = [Vector(p) + off for p in pts]

    def away(p):
        q = p - off
        return (Vector((q.x, q.y, 0)).normalized() + Vector((0, 0, 0.25))).normalized()
    return vine(B, pts, 0.03, M, rnd, step=0.12, away=away, leaf=leaf, flowers=flowers, pairs=pairs, flower_r=0.085)


def build_pillar(M):
    rnd = random.Random(11)
    parts = column_base(M, 1)
    z0, z1 = 0.42, 3.08
    prof = [(shaft_r(z0 + (z1 - z0) * i / 7, z0, z1), z0 + (z1 - z0) * i / 7) for i in range(8)]
    parts.append(sharpen(lathe("shaft", prof, seg=SHAFT_SEG, mat=M["marble"], radial_fn=fluted(z0, z1, seed=2))))
    w = lambda rr, zz, phi: (rr * (1 + 0.01 * noise.noise(Vector((math.cos(phi) * 2, math.sin(phi) * 2, 3)))), zz)
    parts.append(lathe("capital", [(0.33, 3.04), (0.355, 3.06), (0.365, 3.09), (0.345, 3.115), (0.36, 3.135),
                                   (0.42, 3.18), (0.47, 3.235), (0.485, 3.27), (0.47, 3.29), (0.0, 3.29)],
                       seg=20, mat=M["marble"], radial_fn=w))
    ab = rbox("abacus", (0.98, 0.98, 0.2), (0, 0, 3.39), mat=M["marble"], bevel=0.05, seg=2, jitter=0.02, seed=5, freq=1.5)
    # a chipped corner
    for v in ab.data.vertices:
        c = Vector((0.49, -0.49, 3.49))
        d = (v.co - c).length
        if d < 0.26:
            v.co += (Vector((0, 0, 3.39)) - v.co).normalized() * 0.1 * (1 - d / 0.26)
    parts.append(ab)
    B = Batch()
    parts.append(column_vine(B, M, rnd, 2.85, turns=1.15, flowers=((0.3, False), (0.5, True), (0.7, False), (0.88, False))))
    # a strand spilling over the abacus edge and hanging down
    hang = [(0.24, -0.2, 3.5), (0.3, -0.47, 3.52), (0.33, -0.54, 3.36), (0.33, -0.53, 3.05), (0.37, -0.55, 2.72)]
    parts.append(vine(B, hang, 0.024, M, rnd, step=0.11, away=lambda p: Vector((0.2, -1, 0.1)).normalized(),
                      leaf=(0.16, 0.1), flowers=((1.0, True),), flower_r=0.08))
    B.tuft((0.52, 0.56, 0.0), M, rnd, n=6, size=0.2, flowers=2)
    B.tuft((-0.3, 0.25, 3.49), M, rnd, n=5, size=0.18, flowers=1)
    parts.append(B.to_obj("pillar_bits"))
    ob = join(parts, "pillar")
    return finish(ob, dist=0.45, strength=0.6, mottle=0.05)


def build_pillar_broken_a(M):
    rnd = random.Random(12)
    parts = column_base(M, 3)
    sh = broken_shaft(M, 1.82, tilt=0.16, seed=3, rings=5, amp=0.13)
    parts.append(sh)
    # a broken shard lying on the plinth
    parts.append(rbox("shard", (0.26, 0.18, 0.14), (0.36, -0.33, 0.26), rot=(0.3, -0.2, 0.7), mat=M["marble"],
                      bevel=0.03, seg=1, jitter=0.03, seed=9, freq=4))
    B = Batch()
    parts.append(column_vine(B, M, rnd, 1.55, turns=0.8, a0=-2.4, flowers=((0.4, False), (0.78, True))))
    B.tuft((-0.08, 0.06, top_z(sh, -0.08, 0.06) - 0.02), M, rnd, n=7, size=0.2, flowers=1)
    B.tuft((0.53, 0.42, 0.0), M, rnd, n=6, size=0.19, flowers=1, peach=True)
    parts.append(B.to_obj("pba_bits"))
    ob = join(parts, "pillar_broken_a")
    return finish(ob, dist=0.45, strength=0.6, mottle=0.05)


def build_pillar_broken_b(M):
    rnd = random.Random(13)
    SX = -0.42  # the stump; the drum lies at +X
    parts = column_base(M, 7)
    sh = broken_shaft(M, 0.98, tilt=-0.1, seed=7, rings=3, amp=0.1)
    parts.append(sh)
    for p in parts:
        p.data.transform(Matrix.Translation((SX, 0, 0)))
    # the fallen drum: a fluted section on its side, one clean chamfered end, one broken
    L = 0.8
    prof = [(0.0, 0.0), (0.3, 0.0), (0.33, 0.012), (0.345, 0.04)] + \
           [(0.345 - 0.008 * i / 3, 0.04 + (L - 0.04) * i / 3) for i in range(1, 4)] + [(0.24, L), (0.12, L), (0.0, L)]
    dr = lathe("drum", prof, seg=SHAFT_SEG, mat=M["marble"], radial_fn=fluted(0.04, L + 1, fade_top=False, seed=8))
    off = Vector((5, 2, 0))
    for v in dr.data.vertices:
        if v.co.z > L - 1e-4:
            q = Vector((v.co.x, v.co.y, 0))
            v.co.z += 0.09 * noise.noise(q * 6 + off) + 0.06 * v.co.x / 0.33
    dr.data.update()
    sharpen(dr)
    xform(dr, (0.2, 0.24, 0.3), (0, math.pi / 2, -0.55))
    for v in dr.data.vertices:  # settle it into the ground a touch
        v.co.z -= 0.02
    parts.append(dr)
    parts.append(rbox("chunk", (0.2, 0.16, 0.12), (-0.05, -0.64, 0.05), rot=(0.2, 0.4, 0.9), mat=M["marble"], bevel=0.03,
                      seg=1, jitter=0.03, seed=4, freq=4))
    parts.append(rbox("chunk2", (0.13, 0.12, 0.09), (0.95, -0.55, 0.03), rot=(0.5, 0.1, 0.3), mat=M["marble"],
                      bevel=0.025, seg=1, jitter=0.02, seed=6, freq=4))
    B = Batch()
    parts.append(column_vine(B, M, rnd, 0.9, turns=0.55, a0=-1.3, flowers=((0.75, True),), offset=(SX, 0, 0)))
    B.tuft((SX + 0.02, 0.05, top_z(sh, SX + 0.02, 0.05) - 0.02), M, rnd, n=6, size=0.18, flowers=1)
    B.tuft((1.05, 0.2, 0.0), M, rnd, n=6, size=0.19, flowers=2, peach=True)
    B.tuft((0.12, -0.5, 0.0), M, rnd, n=5, size=0.16, flowers=1)
    # a vine creeping over the drum
    dv = [(0.93, 0.42, 0.0), (0.82, 0.25, 0.4), (0.6, 0.0, 0.66), (0.4, -0.22, 0.47), (0.33, -0.38, 0.05)]
    parts.append(vine(B, dv, 0.024, M, rnd, step=0.11, away=lambda p: Vector((-0.3, -0.5, 1)).normalized(),
                      leaf=(0.16, 0.1), flowers=((0.55, False),)))
    parts.append(B.to_obj("pbb_bits"))
    ob = join(parts, "pillar_broken_b")
    # centre the pair's footprint on the origin
    pts = [v.co for v in ob.data.vertices]
    cx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2
    cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2
    ob.data.transform(Matrix.Translation((-cx, -cy, 0)))
    return finish(ob, dist=0.45, strength=0.6, mottle=0.05)


# ---------------------------------------------------------------- arch
def chip(ob, corner, radius, depth):
    """knock a corner off a block: pull the verts near `corner` in towards the block's middle."""
    c = Vector(corner)
    mid = sum((v.co for v in ob.data.vertices), Vector()) / len(ob.data.vertices)
    for v in ob.data.vertices:
        d = (v.co - c).length
        if d < radius:
            v.co += (mid - v.co).normalized() * depth * (1 - d / radius) ** 1.2
    ob.data.update()
    return ob


def build_arch(M):
    rnd = random.Random(31)
    PX, PW, PD = 1.4, 0.72, 0.7
    SPRING, RIN, ROUT = 2.3, 1.05, 1.58
    marble, sand = M["marble"], M["sandstone"]
    parts = []
    for side in (-1, 1):
        cx = side * PX
        parts.append(rbox("base", (0.94, 0.88, 0.3), (cx, 0, 0.13), mat=sand, bevel=0.05, seg=2, jitter=0.02,
                          seed=2 + side, freq=1.2))
        z = 0.28
        for ci, h in enumerate((0.48, 0.46, 0.5, 0.4)):
            if ci == (1 if side < 0 else 2):  # one course of two narrower stones
                w1 = PW * rnd.uniform(0.42, 0.56)
                for xa, xb in ((cx - PW / 2, cx - PW / 2 + w1), (cx - PW / 2 + w1, cx + PW / 2)):
                    parts.append(rbox("c", (xb - xa - 0.02, PD + rnd.uniform(-0.02, 0.03), h - 0.02),
                                      ((xa + xb) / 2, rnd.uniform(-0.02, 0.02), z + h / 2),
                                      rot=(0, 0, rnd.uniform(-0.04, 0.04)), mat=marble, bevel=0.05, seg=2, jitter=0.02,
                                      seed=10 * side + ci + int(xa * 10), freq=1.5))
            else:
                w = PW + rnd.uniform(-0.02, 0.03)
                parts.append(rbox("c", (w, PD + rnd.uniform(-0.02, 0.03), h - 0.02),
                                  (cx + rnd.uniform(-0.025, 0.025), rnd.uniform(-0.015, 0.015), z + h / 2),
                                  rot=(rnd.uniform(-0.015, 0.015), rnd.uniform(-0.015, 0.015), rnd.uniform(-0.045, 0.045)),
                                  mat=marble, bevel=0.055, seg=2, jitter=0.024, seed=10 * side + ci, freq=1.3))
            z += h
        imp = rbox("impost", (0.9, 0.84, 0.18), (cx, 0, z + 0.09), mat=sand, bevel=0.045, seg=2, jitter=0.015,
                   seed=50 + side, freq=1.2)
        if side > 0:  # the right impost's outer front corner has broken away
            chip(imp, (cx + 0.45, -0.42, z + 0.18), 0.32, 0.13)
        parts.append(imp)
    # voussoirs from the left spring (angle pi) to the right (0); #6 has fallen out, #7 has slipped
    k = 9
    d_ang = math.pi / k
    for i in range(k):
        if i == 6:
            continue
        a0 = math.pi - i * d_ang - 0.013
        a1 = math.pi - (i + 1) * d_ang + 0.013
        key = i == 4
        ro = ROUT + (0.16 if key else rnd.uniform(-0.03, 0.04))
        dep = 0.8 if key else 0.68 + rnd.uniform(-0.02, 0.03)
        blk = prism("v", arc_outline(a0, a1, RIN - (0.04 if key else 0.0), ro, 2, 0.0, SPRING), -dep / 2, dep / 2, 'Y',
                    sand if key else marble, bevel=0.05, seg=2, jitter=0.02, seed=100 + i, freq=1.4)
        if i == 7:
            am = (a0 + a1) / 2
            c = Vector((math.cos(am) * 1.3, 0, SPRING + math.sin(am) * 1.3))
            blk.data.transform(Matrix.Translation(c + Vector((0.012, 0, -0.04))) @ Matrix.Rotation(0.07, 4, 'Y')
                               @ Matrix.Translation(-c))
        parts.append(blk)
    # the fallen voussoir at the right pier's foot, and a smaller chunk
    fb = prism("fallen", arc_outline(math.pi / 2 + 0.17, math.pi / 2 - 0.17, RIN, ROUT, 2, 0.0, -1.3), -0.34, 0.34, 'Y',
               marble, bevel=0.05, seg=2, jitter=0.03, seed=77, freq=1.6)
    xform(fb, (2.2, -0.3, 0.0), (0.25, 0.0, 0.5))
    lo = min(v.co.z for v in fb.data.vertices)
    fb.data.transform(Matrix.Translation((0, 0, -lo - 0.04)))
    parts.append(fb)
    parts.append(rbox("chip", (0.22, 0.18, 0.14), (1.72, -0.66, 0.05), rot=(0.3, 0.2, 0.8), mat=marble, bevel=0.03,
                      seg=1, jitter=0.03, seed=5, freq=4))
    # a glowing swirl rune on the keystone's face
    B = Batch()
    ky = -0.4 - 0.006
    kc = Vector((0, ky, SPRING + 1.33))
    sp = []
    for j in range(16):
        th = 2.4 * math.pi * j / 15
        r = 0.016 + 0.11 * th / (2.4 * math.pi)
        sp.append(kc + Vector((r * math.cos(th + math.pi / 2), 0, r * math.sin(th + math.pi / 2))))
    sw = tube("ks_rune", sp, 0.025, M["rune"], res=2, bevel_res=0)
    for v in sw.data.vertices:
        v.co.y = ky + (v.co.y - ky) * 0.5
    parts.append(sw)
    B.gem(kc + Vector((0, -0.004, 0.22)), (0, 0, 1), (1, 0, 0), 0.06, 0.038, 0.014, M["rune"])
    B.gem(kc + Vector((0, -0.004, -0.2)), (0, 0, 1), (1, 0, 0), 0.05, 0.03, 0.014, M["rune"])

    # ivy up the left pier's face and over the arch, ending in a dangling tip by the gap
    front = -0.37
    main = [(-1.12, -0.46, 0.0), (-1.16, front - 0.04, 0.35), (-1.3, front - 0.02, 0.9), (-1.2, front - 0.03, 1.45),
            (-1.34, front - 0.02, 1.95), (-1.28, front - 0.08, 2.35)]
    for a in (0.94, 0.86, 0.76, 0.64, 0.54, 0.46, 0.4):
        rr = 1.33 + 0.07 * math.sin(a * 17)
        main.append((math.cos(a * math.pi) * rr, front - 0.05, SPRING + math.sin(a * math.pi) * rr))
    main += [(0.93, front - 0.1, 3.1), (1.0, front - 0.12, 2.85)]
    fl = lambda p: Vector((0, -1, 0.15)).normalized()
    parts.append(vine(B, main, 0.034, M, rnd, step=0.14, away=fl, leaf=(0.21, 0.13), leaf_rings=1,
                      flowers=((0.2, False), (0.42, True), (0.62, False), (0.84, True), (0.99, False)),
                      flower_r=0.09))
    # strands hanging from the intrados, a flower at each tip
    for (a, L, peach) in ((0.64, 0.9, False), (0.52, 0.6, True), (0.8, 0.65, False), (0.28, 0.5, False)):
        ang = a * math.pi
        p0 = Vector((math.cos(ang) * (RIN + 0.02), -0.18 + rnd.uniform(-0.1, 0.08), SPRING + math.sin(ang) * (RIN - 0.02)))
        pts = [p0 + Vector((0, 0, 0.02)), p0 + Vector((0.02, -0.03, -L * 0.35)), p0 + Vector((-0.03, -0.05, -L * 0.7)),
               p0 + Vector((0.01, -0.07, -L))]
        parts.append(vine(B, pts, 0.02, M, rnd, step=0.11, away=lambda p: Vector((0, -1, 0)), leaf=(0.15, 0.095),
                          leaf_rings=1, flowers=((1.0, peach),), taper=(1.0, 0.6), flower_r=0.085))
    # a trailing strand on the back face
    back = [(1.3, 0.38, 2.3), (1.15, 0.41, 2.9), (0.8, 0.43, 3.4), (0.55, 0.43, 3.55), (0.4, 0.45, 3.3)]
    parts.append(vine(B, back, 0.026, M, rnd, step=0.14, away=lambda p: Vector((0, 1, 0.1)).normalized(),
                      leaf=(0.18, 0.11), leaf_rings=1, flowers=((0.5, False),)))
    # tufts: pier feet, on the impost, on top of the arch
    B.tuft((-1.92, -0.3, 0.0), M, rnd, n=6, size=0.22, flowers=2)
    B.tuft((0.96, -0.42, 0.0), M, rnd, n=5, size=0.2, flowers=1, peach=True)
    B.tuft((-0.36, 0.05, SPRING + ROUT + 0.07), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    parts.append(B.to_obj("arch_bits"))
    ob = join(parts, "arch")
    return finish(ob, dist=0.6, strength=0.6, tint=0.12, tint_mats=("marble", "sandstone"), mottle=0.05, seed=3)


# ---------------------------------------------------------------- banner
def build_banner(M):
    rnd = random.Random(51)
    parts = []
    parts.append(rbox("foot", (0.38, 0.36, 0.18), (0, 0, 0.07), mat=M["marble"], bevel=0.05, seg=2, jitter=0.02,
                      seed=2, freq=2))
    parts.append(tube("pole", [Vector((0, 0, 0.1)), Vector((0.0, 0, 1.5)), Vector((0.0, 0, 3.02))], 0.045, M["wood"],
                      res=1, bevel_res=2, taper=(1.15, 0.85)))
    parts.append(uvsphere("finial", 0.065, (12, 8), (0, 0, 3.08), mat=M["brass"]))
    parts.append(lathe("spike", [(0.0, 3.12), (0.03, 3.12), (0.0, 3.26)], seg=8, mat=M["brass"]))
    parts.append(torus("collar", 0.05, 0.014, (0, 0, 2.8), M["brass"], seg=(12, 4)))
    TOP = 2.78
    parts.append(tube("bar", [Vector((-0.1, 0, TOP)), Vector((0.9, 0, TOP))], 0.028, M["wood"], res=1, bevel_res=1))
    for x in (-0.12, 0.92):
        parts.append(uvsphere("knob", 0.04, (10, 6), (x, 0, TOP), mat=M["brass"]))
    # the cloth: hangs under the bar, swallowtail at the bottom, wind pushes it to +X and ripples it
    X0, WID, L = 0.14, 0.66, 1.55

    def vmax(u):
        return 1 - 0.2 * max(0.0, 1 - abs(2 * u - 1)) ** 1.1

    def P(u, v):
        vv = v * vmax(u)
        x = X0 + WID * u + 0.1 * vv * vv
        y = (0.07 * math.sin(u * math.pi * 2.4 + vv * 2.4) * (0.3 + vv) + 0.04 * math.sin(vv * math.pi * 1.6)) \
            * smoothstep(0.0, 0.12, vv)
        z = TOP - 0.05 - L * vv
        return Vector((x, y, z))
    TH = 0.018
    cloth = sheet("cloth", P, 10, 16, M["cloth_blue"], TH)
    parts.append(cloth)
    # the sleeve wrapping the bar
    parts.append(tube("sleeve", [Vector((X0 - 0.01, 0, TOP)), Vector((X0 + WID + 0.01, 0, TOP))], 0.05,
                      M["cloth_blue"], res=1, bevel_res=2))

    def N(u, v):
        e = 1e-3
        du = P(min(u + e, 1), v) - P(max(u - e, 0), v)
        dv = P(u, min(v + e, 1)) - P(u, max(v - e, 0))
        return du.cross(dv).normalized()
    B = Batch()

    def ribbon(uv_pts, w, mat, closed=False, step=0.02):
        pts = [Vector((a, b, 0)) for a, b in uv_pts]
        if closed:
            pts.append(pts[0])
        dense = []
        for a, b in zip(pts, pts[1:]):
            n = max(1, int(((b - a).length) / step))
            dense += [a.lerp(b, i / n) for i in range(n)]
        dense.append(pts[-1])
        for sgn in (1, -1):
            rows = []
            for i, q in enumerate(dense):
                a = dense[max(i - 1, 0)]
                b = dense[min(i + 1, len(dense) - 1)]
                t = Vector(((b.x - a.x) * WID, (b.y - a.y) * L, 0)).normalized()
                pu, pv = -t.y * w / WID, t.x * w / L
                row = []
                for s in (-1, 1):
                    u, v = q.x + pu * s, q.y + pv * s
                    row.append(B.v(P(u, v) + N(u, v) * sgn * (TH / 2 + 0.003)))
                rows.append(row)
            for ra, rb in zip(rows, rows[1:]):
                f = B.f((ra[0], rb[0], rb[1], ra[1]), mat, closed=False)
                f.normal_update()
                c = (ra[0].co + rb[1].co) / 2
                u_guess = (c.x - X0) / WID
                if f.normal.dot(N(clamp(u_guess), 0.5) * sgn) < 0:
                    f.normal_flip()
    # rune: a diamond with a line through it, a dot inside, and a chevron over it
    cu, cv = 0.5, 0.4
    ribbon([(cu, cv - 0.15), (cu + 0.2, cv), (cu, cv + 0.15), (cu - 0.2, cv)], 0.022, M["cloth_cream"], closed=True)
    ribbon([(cu, cv - 0.27), (cu, cv + 0.3)], 0.02, M["cloth_cream"])
    ribbon([(cu - 0.17, cv - 0.2), (cu, cv - 0.29), (cu + 0.17, cv - 0.2)], 0.018, M["cloth_cream"])
    # a hem stripe following the swallowtail
    ribbon([(u, 0.9) for u in (0.03, 0.26, 0.5, 0.74, 0.97)], 0.022, M["cloth_orange"])
    ribbon([(u, 0.06) for u in (0.03, 0.5, 0.97)], 0.014, M["cloth_orange"])
    for u in (0.02, 0.98):
        tip = P(u, 1.0)
        B.gem(tip + Vector((0, 0, -0.03)), (0, 0, 1), (1, 0, 0), 0.035, 0.022, 0.022, M["brass"], sides=5)
    parts.append(B.to_obj("banner_bits"))
    # an orange pennant above the bar, flying with the same wind
    def Q(u, v):
        h = 0.07 * (1 - u * 0.92)
        return Vector((0.05 + 0.5 * u, 0.04 * math.sin(u * 5.5) * u, 2.97 + (v - 0.5) * 2 * h - 0.05 * u * u))
    parts.append(sheet("pennant", Q, 8, 2, M["cloth_orange"], 0.012))
    # rope lashing where the bar meets the pole
    lash = [Vector((0.055 * math.cos(a), 0.055 * math.sin(a), TOP - 0.05 + 0.1 * a / (3 * TAU))) for a in
            [i * TAU / 6 for i in range(19)]]
    parts.append(tube("lash", lash, 0.012, M["rope"], res=1, bevel_res=0))
    B2 = Batch()
    B2.tuft((0.22, -0.14, 0.0), M, rnd, n=6, size=0.18, flowers=1)
    B2.tuft((-0.2, 0.16, 0.0), M, rnd, n=5, size=0.15, flowers=1, peach=True)
    parts.append(B2.to_obj("banner_tufts"))
    parts.append(rbox("stone", (0.2, 0.17, 0.1), (-0.26, -0.1, 0.03), rot=(0.1, 0.05, 0.6), mat=M["marble"], bevel=0.04,
                      seg=1, jitter=0.02, seed=3, freq=3))
    parts.append(rbox("stone", (0.14, 0.12, 0.08), (0.12, 0.26, 0.025), rot=(0.05, 0.1, 0.2), mat=M["marble"], bevel=0.03,
                      seg=1, jitter=0.015, seed=4, freq=3))
    ob = join(parts, "banner")
    return finish(ob, dist=0.3, strength=0.5)


# ---------------------------------------------------------------- wind chime
def build_wind_chime(M):
    rnd = random.Random(61)
    parts = []
    B = Batch()
    parts.append(torus("hook", 0.04, 0.011, (0, 0, -0.04), M["brass"], rot=(math.pi / 2, 0, 0), seg=(14, 5)))
    BZ = -0.27
    HW = 0.36
    for x in (-HW + 0.04, HW - 0.04):
        parts.append(rope("str", [(0, 0, -0.08), (x, 0, BZ + 0.02)], 0.005, M["rope"], sides=0))
    parts.append(tube("bar", [Vector((-HW, 0, BZ)), Vector((HW, 0, BZ))], 0.024, M["wood"], res=1, bevel_res=1))
    for x in (-HW - 0.02, HW + 0.02):
        parts.append(uvsphere("knob", 0.032, (10, 6), (x, 0, BZ), mat=M["brass"]))
    # the bell, hung from the middle of the bar
    bell = [(0.0, -0.33), (0.026, -0.33), (0.046, -0.345), (0.062, -0.375), (0.07, -0.43), (0.085, -0.49),
            (0.108, -0.522), (0.118, -0.542), (0.105, -0.55), (0.09, -0.533), (0.072, -0.5), (0.058, -0.44),
            (0.045, -0.38), (0.02, -0.355), (0.0, -0.355)]
    parts.append(lathe("bell", bell, seg=20, mat=M["brass"]))
    parts.append(torus("bloop", 0.022, 0.008, (0, 0, -0.318), M["brass"], rot=(math.pi / 2, 0, 0), seg=(10, 4)))
    parts.append(rope("bstr", [(0, 0, BZ - 0.02), (0, 0, -0.3)], 0.005, M["rope"], sides=0))
    parts.append(torus("bband", 0.09, 0.008, (0, 0, -0.5), M["brass"], seg=(20, 4)))
    # the clapper, a crystal drop, and a paper tail to catch the wind
    parts.append(rope("cstr", [(0, 0, -0.35), (0, 0, -0.72)], 0.005, M["rope"], sides=0))
    parts.append(uvsphere("clapper", 0.026, (10, 6), (0, 0, -0.535), mat=M["brass"]))
    B.gem((0, 0, -0.8), (0, 0, 1), (1, 0, 0), 0.085, 0.045, 0.045, M["crystal"], sides=6)
    parts.append(rope("tstr", [(0, 0, -0.88), (0, 0, -0.93)], 0.005, M["rope"], sides=0))

    def T(u, v):
        w = 0.06
        vv = v * (1 - 0.18 * max(0.0, 1 - abs(2 * u - 1)))  # a notch at the bottom
        return Vector(((u - 0.5) * 2 * w + 0.03 * vv * vv, 0.035 * math.sin(vv * 3.0) * vv, -0.93 - 0.27 * vv))
    parts.append(sheet("tail", T, 4, 6, M["cloth_orange"], 0.008))
    B.gem((0, -0.009, -1.03), (0, 0, 1), (1, 0, 0), 0.03, 0.02, 0.004, M["cloth_cream"])
    B.gem((0, 0.009, -1.03), (0, 0, 1), (1, 0, 0), 0.03, 0.02, 0.004, M["cloth_cream"])
    # chimes: brass tubes (inner pair) and crystal rods (outer pair) on strings
    for x, L, kind in ((-0.3, 0.28, "crystal"), (-0.18, 0.42, "brass"), (0.18, 0.38, "brass"), (0.3, 0.31, "crystal")):
        top = BZ - 0.06 - rnd.uniform(0.0, 0.03)
        parts.append(rope("cs", [(x, 0, BZ - 0.02), (x, 0, top)], 0.005, M["rope"], sides=0))
        if kind == "brass":
            parts.append(lathe("chime", [(0.0, top - 0.005), (0.018, top - 0.01), (0.021, top - 0.03), (0.021, top - L + 0.01),
                                         (0.016, top - L), (0.0, top - L)], seg=10, mat=M["brass"]))
            parts.append(torus("cring", 0.021, 0.005, (x, 0, top - 0.05), M["brass"], seg=(10, 3)))
            parts[-2].data.transform(Matrix.Translation((x, 0, 0)))
        else:
            B.gem((x, 0, top - L / 2), (0, 0, 1), (1, 0, 0), L / 2, 0.03, 0.03, M["crystal"], sides=6)
    parts.append(B.to_obj("chime_bits"))
    ob = join(parts, "wind_chime")
    return finish(ob, dist=0.12, strength=0.45, ground=False)


# ---------------------------------------------------------------- sky dock
def log(name, x, y, z0, z1, r, mat, seed=0, lean=(0.0, 0.0)):
    """a round post with a rounded top and a little taper."""
    prof = [(0.0, z0), (r * 0.8, z0), (r * 0.98, z0 + 0.05), (r * 0.95, (z0 + z1) / 2), (r * 0.92, z1 - 0.08),
            (r * 0.78, z1 - 0.015), (r * 0.4, z1 + 0.012), (0.0, z1 + 0.016)]
    w = lambda rr, zz, phi: (rr * (1 + 0.05 * noise.noise(Vector((math.cos(phi) * 1.5, math.sin(phi) * 1.5, zz * 2 + seed)))), zz)
    ob = lathe(name, prof, seg=8, mat=mat, radial_fn=w)
    for v in ob.data.vertices:
        t = (v.co.z - z0) / (z1 - z0)
        v.co.x += x + lean[0] * t
        v.co.y += y + lean[1] * t
    return ob


def build_sky_dock(M):
    rnd = random.Random(71)
    parts = []
    x = -1.5
    i = 0
    while x < 1.46:
        w = rnd.uniform(0.26, 0.32)
        if x + w > 1.5:
            w = 1.5 - x
        if w < 0.14:
            break
        L = 2.0 + rnd.uniform(-0.05, 0.1)
        yo = rnd.uniform(-0.05, 0.05)
        if i == 6:  # a short, broken plank
            L, yo = 1.7, 0.14
        mat = M["wood_dark"] if i in (2, 8) else M["wood"]
        parts.append(rbox("pl", (w - 0.035, L, 0.08), (x + w / 2, yo, -0.04 + rnd.uniform(-0.006, 0.0)),
                          rot=(rnd.uniform(-0.012, 0.012), rnd.uniform(-0.02, 0.02), rnd.uniform(-0.03, 0.03)),
                          mat=mat, bevel=0.02, seg=2, jitter=0.012, seed=i, freq=2.5))
        x += w
        i += 1
    PY = 1.07
    post_x = (-1.38, 0.05, 1.42)
    for px in post_x:
        parts.append(rbox("joist", (0.14, 2 * PY + 0.1, 0.16), (px, 0, -0.16), mat=M["wood_dark"], bevel=0.025, seg=1,
                          jitter=0.01, seed=int(px * 10) + 40))
    tops = {}
    for sy in (-1, 1):
        for j, px in enumerate(post_x):
            lean = (rnd.uniform(-0.03, 0.03), rnd.uniform(-0.02, 0.02))
            parts.append(log("post", px, sy * PY, -1.2, 0.74, 0.085, M["wood"], seed=j + sy * 4, lean=lean))
            top = Vector((px + lean[0], sy * PY + lean[1], 0.74))
            tops[(sy, j)] = top
            # rope wraps round the post under the rail
            wrap = [Vector((top.x + 0.098 * math.cos(a), top.y + 0.098 * math.sin(a), 0.53 + 0.07 * a / (2 * TAU)))
                    for a in [k * TAU / 4 for k in range(9)]]
            parts.append(tube("wrap", wrap, 0.019, M["rope"], res=1, bevel_res=0))
        for j in range(len(post_x) - 1):
            a, b = tops[(sy, j)], tops[(sy, j + 1)]
            parts.append(rope("rail", sag(a - Vector((0, 0, 0.14)), b - Vector((0, 0, 0.14)), 0.13, n=7), 0.023,
                              M["rope"], sides=1))
        # cross braces under the deck, both leaning the same way
        for j in range(len(post_x) - 1):
            xa, xb = post_x[j], post_x[j + 1]
            a, b = Vector((xa, sy * (PY + 0.03), -0.36)), Vector((xb, sy * (PY + 0.03), -1.02))
            d = b - a
            parts.append(rbox("brace", (d.length, 0.08, 0.12), tuple((a + b) / 2), rot=(0, -math.atan2(d.z, d.x), 0),
                              mat=M["wood_dark"], bevel=0.02, seg=1, jitter=0.008, seed=80 + j))
    # a coil of rope on the deck, its end trailing to a post
    coil = []
    for k in range(17):
        a = TAU * k / 7
        coil.append(Vector((0.95 + 0.16 * math.cos(a), 0.52 + 0.16 * math.sin(a), 0.023 + 0.022 * k / 7)))
    coil += [Vector((1.18, 0.4, 0.022)), Vector((1.33, 0.2, 0.022))]
    parts.append(tube("coil", coil, 0.024, M["rope"], res=1, bevel_res=0))
    ob = join(parts, "sky_dock")
    return finish(ob, dist=0.35, strength=0.6, ground=False, tint=0.14, tint_mats=("wood", "wood_dark"), seed=7)


# ---------------------------------------------------------------- sail
def build_sail(M):
    rnd = random.Random(81)
    parts = []
    for k, a in enumerate((math.pi / 4, -math.pi / 4)):
        parts.append(rbox("foot", (1.15, 0.16, 0.14), (0, 0, 0.07 + 0.005 * k), rot=(0, 0, a), mat=M["wood_dark"],
                          bevel=0.03, seg=2, jitter=0.01, seed=k))
    parts.append(rbox("socket", (0.28, 0.28, 0.3), (0, 0, 0.15), mat=M["wood"], bevel=0.04, seg=2, jitter=0.01, seed=5))
    feet = []
    for a in (math.pi / 4, 3 * math.pi / 4, -3 * math.pi / 4, -math.pi / 4):
        p = Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.0))
        feet.append(p)
        parts.append(uvsphere("weight", 0.12, (10, 7), (p.x, p.y, 0.1), scale=(1.1, 1.0, 0.75), mat=M["marble"]))
    parts.append(tube("mast", [Vector((0, 0, 0.2)), Vector((0, 0, 2.0)), Vector((0, 0, 4.0))], 0.065, M["wood"], res=1,
                      bevel_res=2, taper=(1.0, 0.62)))
    parts.append(uvsphere("mtop", 0.06, (10, 6), (0, 0, 4.03), mat=M["brass"]))
    BOOM0, BOOM1 = Vector((0.05, 0, 1.05)), Vector((1.78, 0, 1.12))
    parts.append(tube("boom", [BOOM0, BOOM1], 0.04, M["wood"], res=1, bevel_res=1, taper=(1.0, 0.75)))
    parts.append(uvsphere("bknob", 0.042, (8, 6), tuple(BOOM1 + Vector((0.02, 0, 0))), mat=M["brass"]))
    # the sail: a triangular grid between tack, clew and head, with a belly to -Y and a curved leech
    TACK, CLEW, HEAD = Vector((0.1, 0, 1.13)), Vector((1.68, 0, 1.18)), Vector((0.1, 0, 3.72))
    n = 12
    bm = bmesh.new()
    rows = []
    perp = Vector((HEAD.z - CLEW.z, 0, -(HEAD.x - CLEW.x))).normalized()
    perp = Vector((abs(perp.x), 0, abs(perp.z)))
    for i in range(n + 1):
        row = []
        for j in range(n - i + 1):
            b = j / n  # clew weight
            c = i / n  # head weight
            a = 1 - b - c
            p = TACK * a + CLEW * b + HEAD * c
            p.y -= 0.3 * 27 * a * b * c * (0.8 + 0.2 * c)
            p += perp * 0.13 * 4 * b * c * (1 - a) ** 2
            p.z -= 0.05 * 4 * a * b * (1 - c) ** 2
            row.append(bm.verts.new(p))
        rows.append(row)
    for i in range(n):
        band = 1 if i in (2, 3) else (2 if i == 8 else 0)
        for j in range(n - i):
            f = bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j]))
            f.material_index = band
            if j < n - i - 1:
                f = bm.faces.new((rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
                f.material_index = band
    sail = bm_obj(bm, "sailcloth", M["cloth_cream"])
    sail.data.materials.append(M["cloth_blue"])
    sail.data.materials.append(M["cloth_orange"])
    solidify(sail, 0.014)
    parts.append(sail)
    # mast hoops holding the luff
    for z in (1.45, 2.05, 2.65, 3.25):
        parts.append(torus("hoop", 0.085, 0.013, (0, 0, z), M["wood"], rot=(0.08, 0, 0), seg=(14, 4)))
    # lashings
    for c, r in ((BOOM0 + Vector((0.06, 0, 0)), 0.05), (Vector((0.0, 0, 3.8)), 0.06)):
        w = [c + Vector((0.0, r * math.cos(a), r * math.sin(a))) if c.z < 2 else
             c + Vector((r * math.cos(a), r * math.sin(a), 0.05 * a / TAU)) for a in [k * TAU / 6 for k in range(13)]]
        parts.append(tube("lash", w, 0.012, M["rope"], res=1, bevel_res=0))
    # rigging: stays to three feet, a topping lift to the boom end, and the sheet down to the fourth foot
    mh = Vector((0, 0, 3.86))
    for f in (feet[1], feet[2], feet[0]):
        parts.append(rope("stay", [mh, f + Vector((0, 0, 0.16))], 0.011, M["rope"], sides=0))
    parts.append(rope("lift", [mh + Vector((0.03, 0, 0.04)), BOOM1 - Vector((0.03, 0, 0))], 0.01, M["rope"], sides=0))
    parts.append(rope("sheet", sag(BOOM1 - Vector((0.06, 0, 0.03)), feet[3] + Vector((0.02, 0, 0.16)), 0.08, n=7), 0.013,
                      M["rope"], sides=1))
    # a pennant on the masthead
    def Q(u, v):
        h = 0.08 * (1 - u * 0.92)
        return Vector((0.06 + 0.62 * u, 0.05 * math.sin(u * 6.0) * u, 3.9 + (v - 0.5) * 2 * h - 0.06 * u * u))
    parts.append(sheet("pennant", Q, 8, 2, M["cloth_orange"], 0.012))
    B = Batch()
    B.tuft((0.35, -0.2, 0.0), M, rnd, n=5, size=0.15, flowers=1)
    B.tuft((-0.3, 0.3, 0.0), M, rnd, n=5, size=0.14, flowers=1, peach=True)
    parts.append(B.to_obj("sail_tufts"))
    ob = join(parts, "sail")
    sail_verts = None

    def seams(i, co, nn, mname, g):
        if mname == "cloth_cream":
            # faint panel seams running up the sail
            s = abs(math.sin(co.x * math.pi / 0.32))
            g *= 0.93 + 0.07 * smoothstep(0.0, 0.25, s)
        return (g, g, g)
    return finish(ob, dist=0.4, strength=0.5, fn=seams)


# ---------------------------------------------------------------- bird nest
def bird(M, pos, yaw, s=1.0, tilt=0.0, name="bird"):
    els = [
        {"type": "ELLIPSOID", "co": (0, 0.02, 0.1), "radius": 0.13 * K_MB, "size": (0.8, 1.0, 0.76)},
        {"type": "BALL", "co": (0, -0.075, 0.2), "radius": 0.078 * K_MB},
        {"type": "ELLIPSOID", "co": (0, 0.15, 0.14), "radius": 0.06 * K_MB, "size": (0.55, 1.0, 0.35),
         "rot": Euler((0.5, 0, 0)).to_quaternion()},
    ]
    body = mesh_object(name + "_b", metaball_mesh(name + "_b", els, resolution=0.012))
    body = soften(body, voxel=0.012, smooth_iters=3, target_faces=470)
    body.data.materials.append(M["feather"])
    parts = [body]
    for sx in (-1, 1):
        wg = uvsphere("wing", 1.0, (8, 6), (sx * 0.1, 0.035, 0.115), scale=(0.028, 0.095, 0.058), mat=M["feather_grey"])
        wg.data.transform(Matrix.Translation((sx * 0.1, 0.035, 0.115)) @ Matrix.Rotation(-0.35, 4, 'X') @
                          Matrix.Rotation(sx * 0.12, 4, 'Z') @ Matrix.Translation((-sx * 0.1, -0.035, -0.115)))
        parts.append(wg)
        parts.append(uvsphere("eye", 0.013, (6, 4), (sx * 0.042, -0.137, 0.222), mat=M["eye"]))
    parts.append(lathe("beak", [(0.0, 0.0), (0.024, 0.0), (0.0, 0.055)], seg=6, mat=M["beak"]))
    xform(parts[-1], (0, -0.145, 0.195), (math.pi / 2 + 0.15, 0, 0))
    ob = join(parts, name)
    # head tilt, then place
    ob.data.transform(Matrix.Translation(pos) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'Y')
                      @ Matrix.Diagonal((s, s, s, 1)))
    return ob


def build_bird_nest(M):
    rnd = random.Random(91)
    parts = []
    w = lambda rr, zz, phi: (rr * (1 + 0.08 * noise.noise(Vector((math.cos(phi) * 3, math.sin(phi) * 3, zz * 8)))), zz)
    parts.append(lathe("bowl", [(0.0, 0.03), (0.17, 0.0), (0.28, 0.05), (0.35, 0.13), (0.36, 0.2), (0.33, 0.255),
                                (0.28, 0.265), (0.24, 0.23), (0.19, 0.17), (0.0, 0.15)], seg=18, mat=M["twig"],
                       radial_fn=w))

    def outer_r(z):
        return 0.3 + 0.06 * math.sin(min(1.0, max(0.0, (z - 0.02) / 0.2)) * math.pi / 2)
    # woven twigs: short bent arcs round the outside, their ends poking out
    for k in range(22):
        z = 0.03 + (k % 11) * 0.021 + rnd.uniform(-0.008, 0.008)
        a0 = rnd.uniform(0, TAU)
        span = rnd.uniform(1.6, 2.6)
        pts = []
        for j in range(6):
            a = a0 + span * j / 5
            end = j in (0, 5)
            rr = outer_r(z) + 0.012 + (0.035 if end else rnd.uniform(-0.006, 0.012))
            pts.append(Vector((math.cos(a) * rr, math.sin(a) * rr, z + rnd.uniform(-0.018, 0.018) + (0.02 if end else 0))))
        parts.append(tube("tw", pts, rnd.uniform(0.011, 0.015), M["straw"] if k % 3 == 1 else M["twig"], res=1,
                          bevel_res=0, taper=(0.8, 0.6)))
    # stray twigs poking out of the rim
    for k in range(10):
        a = rnd.uniform(0, TAU)
        z = rnd.uniform(0.12, 0.25)
        p0 = Vector((math.cos(a) * 0.3, math.sin(a) * 0.3, z))
        d = Vector((math.cos(a + rnd.uniform(-1.2, 1.2)), math.sin(a + rnd.uniform(-1.2, 1.2)), rnd.uniform(-0.2, 0.6)))
        parts.append(tube("st", [p0, p0 + d.normalized() * rnd.uniform(0.12, 0.2)], 0.008, M["twig"], res=1, bevel_res=0,
                          taper=(1.0, 0.5)))
    parts.append(bird(M, Vector((-0.1, 0.03, 0.13)), 0.35, s=1.3, tilt=0.0, name="birdA"))
    parts.append(bird(M, Vector((0.12, 0.05, 0.13)), -0.45, s=1.18, tilt=-0.18, name="birdB"))
    parts.append(uvsphere("egg", 1.0, (8, 6), (0.02, -0.18, 0.2), scale=(0.045, 0.045, 0.058), mat=M["egg"]))
    B = Batch()
    B.leaf((0.3, -0.2, 0.2), (0.6, -0.8, 0.1), (0.3, -0.3, 1), 0.13, 0.08, M["leaf"], rings=2)
    B.leaf((0.32, -0.16, 0.2), (0.9, -0.2, 0.3), (0.2, -0.1, 1), 0.11, 0.07, M["leaf"], rings=2)
    B.flower((0.3, -0.22, 0.27), (0.3, -0.5, 1.0), 0.055, M["petal_peach"], M["heart"])
    parts.append(B.to_obj("nest_bits"))
    ob = join(parts, "bird_nest")
    return finish(ob, dist=0.18, strength=0.6)


# ---------------------------------------------------------------- cloud
def build_cloud_puff(M):
    """cauliflower puffs: a broad base and rounder bumps crowding the top, flat-ish underneath."""
    rnd = random.Random(7)
    spec = [((0, 0, 0.0), 0.72), ((0.72, 0.05, -0.1), 0.55), ((-0.75, -0.05, -0.08), 0.55), ((1.25, 0.08, -0.2), 0.36),
            ((-1.25, 0.0, -0.18), 0.38), ((0.05, 0.4, -0.05), 0.5), ((0.1, -0.4, -0.05), 0.5),
            ((0.32, -0.12, 0.48), 0.44), ((-0.36, 0.12, 0.42), 0.42), ((0.0, 0.1, 0.66), 0.34), ((0.72, 0.25, 0.26), 0.34),
            ((-0.72, -0.28, 0.2), 0.33), ((0.62, -0.32, 0.12), 0.3), ((-0.55, 0.36, 0.12), 0.3), ((1.0, -0.15, 0.05), 0.28),
            ((-1.02, 0.2, 0.04), 0.27)]
    els = [{"co": c, "radius": r * K_MB * 0.84, "stiffness": 3.0} for c, r in spec]
    ob = mesh_object("cloud_puff", metaball_mesh("cloud_puff", els, resolution=0.04, threshold=0.7))
    ob = soften(ob, voxel=0.035, smooth_iters=2, smooth_factor=0.5, target_faces=2000)
    for v in ob.data.vertices:
        if v.co.z < -0.3:
            v.co.z = -0.3 + (v.co.z + 0.3) * 0.35
    ob.data.update()
    ob.data.materials.append(M["cloud"])
    recentre(ob)

    def cool(i, co, n, mname, g):
        k = smoothstep(0.1, -0.4, co.z) * 0.1
        return (g * (1 - k * 1.2), g * (1 - k * 0.6), g)
    return finish(ob, dist=0.6, strength=0.5, ground=False, fn=cool)


# ---------------------------------------------------------------- steps
def build_steps(M):
    """three courses of cut sandstone; each tread is a row of 2-3 stones, the courses under it show at the sides."""
    rnd = random.Random(101)
    parts = []
    W = 1.6
    for k in range(3):
        z0, z1 = 0.3 * k, 0.3 * k + 0.3
        cols = list(range(k, 3))
        groups = [[cols[0]]]  # the exposed tread row is always its own row of stones
        if len(cols) == 3:
            groups.append(cols[1:])
        elif len(cols) == 2:
            groups.append([cols[1]])
        for g in groups:
            xa, xb = -0.9 + 0.6 * g[0], -0.9 + 0.6 * (g[-1] + 1)
            tread = g[0] == k
            nb = rnd.choice((2, 3)) if tread else 2
            cuts = sorted(rnd.uniform(0.25, 0.75) for _ in range(nb - 1)) if nb == 2 else [rnd.uniform(0.28, 0.38), rnd.uniform(0.62, 0.72)]
            ys = [-W / 2] + [-W / 2 + W * c for c in cuts] + [W / 2]
            for i in range(nb):
                ya, yb = ys[i] + 0.01, ys[i + 1] - 0.01
                blk = rbox("st", (xb - xa - 0.022, yb - ya, z1 - z0 - 0.014),
                           ((xa + xb) / 2 + rnd.uniform(-0.012, 0.012), (ya + yb) / 2, (z0 + z1) / 2 - 0.005),
                           rot=(rnd.uniform(-0.01, 0.01), rnd.uniform(-0.01, 0.01), rnd.uniform(-0.025, 0.025)),
                           mat=M["sandstone"], bevel=0.038, seg=2, jitter=0.022, seed=k * 7 + i + len(parts),
                           freq=1.6, top_cuts=2 if tread else 0)
                if tread:
                    # feet have worn a hollow into the middle of the tread and rounded its nose
                    for v in blk.data.vertices:
                        if v.co.z > z1 - 0.05:
                            u = (v.co.x - (xa + 0.3)) / 0.32
                            t = v.co.y / 0.75
                            v.co.z -= 0.03 * max(0.0, 1 - u * u) * max(0.0, 1 - t * t)
                            if v.co.x < xa + 0.07:
                                v.co.z -= 0.025 * (1 - (v.co.x - xa) / 0.07)
                if k == 2 and i == nb - 1:
                    chip(blk, (0.9, W / 2, z1), 0.2, 0.07)
                parts.append(blk)
    B = Batch()
    B.tuft((-0.5, -0.83, 0.0), M, rnd, n=6, size=0.2, flowers=1)
    B.tuft((0.45, 0.84, 0.0), M, rnd, n=7, size=0.21, flowers=2, peach=True)
    B.tuft((0.62, -0.8, 0.9), M, rnd, n=5, size=0.16, flowers=1)
    B.tuft((-0.28, 0.66, 0.29), M, rnd, n=4, size=0.13, flowers=0)
    B.tuft((0.28, -0.3, 0.6), M, rnd, n=4, size=0.11, flowers=0)
    # a vine creeping over the top step's side
    parts.append(vine(B, [(0.2, -0.86, 0.0), (0.3, -0.84, 0.35), (0.34, -0.83, 0.62), (0.5, -0.82, 0.88), (0.68, -0.7, 0.92)],
                      0.022, M, rnd, step=0.1, away=lambda p: Vector((0, -1, 0.3)).normalized(), leaf=(0.14, 0.09),
                      flowers=((0.7, False),)))
    parts.append(B.to_obj("steps_bits"))
    ob = join(parts, "steps")
    return finish(ob, dist=0.35, strength=0.6, tint=0.14, tint_mats=("sandstone",), seed=9)


PARTS = [
    ("rune_stone", build_rune_stone),
    ("rune_pedestal", build_rune_pedestal),
    ("pillar", build_pillar),
    ("pillar_broken_a", build_pillar_broken_a),
    ("pillar_broken_b", build_pillar_broken_b),
    ("arch", build_arch),
    ("banner", build_banner),
    ("wind_chime", build_wind_chime),
    ("sky_dock", build_sky_dock),
    ("sail", build_sail),
    ("bird_nest", build_bird_nest),
    ("cloud_puff", build_cloud_puff),
    ("steps", build_steps),
]
# preview only: lift the floating / hanging parts off the floor
LIFT = {"rune_stone": 1.1, "cloud_puff": 1.4, "wind_chime": 1.5, "sky_dock": 1.22}
CAM = {"steps": (-1.3, -1.5, 0.95), "pillar_broken_b": (0.5, -1.8, 0.8)}


def main():
    ensure_dirs()
    reset()
    only = None
    for a in ARGS:
        if a.startswith("--only="):
            only = set(a.split("=", 1)[1].split(","))
    M = materials()
    objs = []
    for name, fn in PARTS:
        if only and name not in only:
            continue
        ob = fn(M)
        assert ob.name == name, (ob.name, name)
        objs.append(ob)
    for o in objs:
        d = o.dimensions
        print("TRIS", o.name, tri_count([o]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
              "mats", ",".join(m.name for m in o.data.materials))
    if not only or "--export" in ARGS:
        export_glb(os.path.join(ASSETS, "cloud.glb"), objs + E.hub_objects() + PT.hub_objects())
    if "--previews" in ARGS:
        mask_preview_materials()
        for mname in GLOW:  # preview only: let the glow read (the GLB keeps strength 1)
            m = bpy.data.materials.get(mname)
            if m:
                m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1.8
        preview_scene(scale=2.2, floor_color=(0.4, 0.5, 0.33), world=(0.42, 0.56, 0.74))
        sc = bpy.context.scene
        sc.view_settings.exposure = -1.25
        for o in objs:
            o.location.z = LIFT.get(o.name, 0.0)
        for o in objs:
            for p in objs:
                p.hide_render = p is not o
            sc.render.resolution_x = sc.render.resolution_y = 640
            cam = frame_camera([o], direction=CAM.get(o.name, (0.8, -1.7, 0.7)), lens=50, margin=1.08)
            render_to(os.path.join(PREVIEWS, f"cloud_{o.name}.png"), cam)
            bpy.data.objects.remove(cam)
        for p in objs:
            p.hide_render = False
        if not only:
            sd = bpy.data.lights.new("row_sun", 'SUN')  # even light along the long row
            sd.energy = 2.2
            sd.color = (1.0, 0.93, 0.84)
            sd.angle = math.radians(8)
            so = bpy.data.objects.new("row_sun", sd)
            so.rotation_euler = (math.radians(50), 0, math.radians(-30))
            link(so)
            preview_row(objs, os.path.join(PREVIEWS, "cloud_parts.png"), gap=0.5, direction=(0.35, -1.8, 0.55),
                        res=2000, margin=1.02)


import props_cloud_e as E      # noqa: E402  (Gate E: updraft vent and kite post for the Kite skill)
E.register(sys.modules[__name__])
# The art pass: temple and gardens, plants, sky life (coloured with props_cloud_paint's palette).
import props_cloud_paint as PT  # noqa: E402
PT.P = sys.modules[__name__]
import props_cloud_temple as TEMPLE  # noqa: E402
import props_cloud_garden as GARDEN  # noqa: E402
import props_cloud_sky as SKY  # noqa: E402
for _m in (TEMPLE, GARDEN, SKY):
    _m.register(sys.modules[__name__])


if __name__ == "__main__":
    main()
