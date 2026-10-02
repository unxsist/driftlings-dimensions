"""Meadow & Brooks prop kit -> assets/meadow.glb

Built part by part (docs/art/ref/props-attributes.png, world-meadow-brooks.png, ART_DIRECTION.md 4-5):
  signpost_post    weathered post ~2.6 tall, iron lantern on top, ivy, flowers and stones at its foot
  signpost_arrow   one pale arrow board (1.1 x 0.28 x 0.07); pivot at its back end on the post axis,
                   pointing +X, centre height z = 0 (the game rotates it about Z and places it on the post)
  guide_arrow      glowing golden arrow on a stake in a stump with a glowing rune; points +X; ~1.6 tall
  lantern_post     crooked post ~2.4 tall, arm with a hanging lantern, small blue banner
  fence            rustic segment: posts centred at x = -1 and x = +1 (pitch 2.0, so segments share their
                   end posts when tiled along X), two rails, rope lashings; ~0.8 tall
  beehive_skep     straw skep on a little stand (~0.8)
  beehive_box      two-tier box hive with a slate roof on legs (~0.8)
  windmill_body    small stone tower mill (~4.5 tall to the finial) with a wooden cap, door and window
  windmill_blades  four lattice sails (~3.7 across); pivot = hub centre, spins about Y (the sails face -Y).
                   The hub sits at HUB = (0, -1.06, 3.36) in Blender (glTF (0, 3.36, 1.06)); printed as "HUB z=..."
                   and exported as the empty node "windmill_hub".
  boulder_a/b      mossy boulders (~0.9 / ~1.4 tall) with tiny white flowers
  crumble_wall     breakable wall of stacked, cracked stone blocks (~2.2 x 0.7 x 1.8)
  stepping_stones  five flat stones in a gentle arc along X (~2.5 long)
  reeds            a clump of reeds and cattails with a couple of flowers (~1.2 tall)
  sheep            a fluffy round sheep (~0.9 tall), facing -Y
  cottage          thatched, timber-framed cottage (~3.4 x 2.5, ~3.5 tall to the chimney pot): stone plinth, cream
                   plaster, shaggy straw thatch with a fringed eave, round-topped door facing -Y, a lantern by it
  cottage_window   the cottage's glowing glass (windows and the lantern; materials window_glow, glow), its own part
                   with the same pivot: place both at the same transform (the game's assemblePart() does)
  cottage_hub      empty at the top of the chimney pot (where smoke would rise); COTTAGE_HUB in Blender coords
  pine_a / pine_b  soft felt pines of stacked scalloped tiers (~3.1 / ~4.3 tall); pine_b a touch bluer
Every part is one object with its pivot at the base centre on the ground (z = 0) unless noted above.
Units: 1 = one lemming height. Blender Z-up, parts face -Y (the exporter converts to glTF Y-up / +Z).
COLOR_0: rgb = baked ambient occlusion (times a little hand-made variation), a = 1.
Glowing bits use emissive materials ("glow", "gold_glow").
Run: Blender -b --factory-startup -P tools/blender/props_meadow.py -- [--previews] [--only=name,name]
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

ARGS = args()
TAU = 2 * math.pi
ONLY = None
for _a in ARGS:
    if _a.startswith("--only="):
        ONLY = _a.split("=", 1)[1].split(",")


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ---------------------------------------------------------------- materials (meadow palette)
# name: (colour, roughness, metallic, emissive colour)
PAL = {
    "wood": ('#b08e68', 0.85),
    "wood_dark": ('#8c6a47', 0.9),
    "wood_pale": ('#d3b58c', 0.85),
    "paint": ('#f4ecd8', 0.8),
    "iron": ('#3d3733', 0.55, 0.5),
    "glow": ('#ffc76a', 0.35, 0.0, '#ffc76a'),
    "gold_glow": ('#e9ad3c', 0.35, 0.0, '#e8962a'),
    "stone": ('#e6d6b3', 0.9),
    "rock": ('#b9af9b', 0.9),
    "moss": ('#6e8a45', 0.95),
    "leaf": ('#7fa24a', 0.85),
    "vine": ('#5e6b37', 0.9),
    "grass": ('#9cc05a', 0.9),
    "rope": ('#cfae74', 0.95),
    "banner": ('#5b7fb0', 0.9),
    "cream": ('#f1efe8', 0.9),
    "petal_white": ('#f7f2e6', 0.8),
    "petal_pink": ('#f2a3b9', 0.8),
    "petal_lilac": ('#a88be0', 0.8),
    "petal_yellow": ('#f3c35a', 0.7),
    "straw": ('#d9a54f', 0.95),
    "honey_wood": ('#c9955a', 0.85),
    "roof": ('#6a7280', 0.85),
    "hole": ('#2b211b', 1.0),
    "wool": ('#f4efe3', 1.0),
    "sheep_dark": ('#3f3531', 0.8),
    "eye": ('#110d0b', 0.2),
    "reed": ('#86a44b', 0.85),
    "cattail": ('#7b4f2d', 0.95),
    "sail": ('#efe3c8', 0.95),
    "plaster": ('#f7e4ba', 0.92),
    "thatch": ('#d8bc6a', 0.95),  # reads golden under the game's warm light (not salmon)
    "clay": ('#c4744a', 0.9),
    "window_glow": ('#ffc04a', 0.4, 0.0, '#ffcf7c'),
    "pine": ('#437a4f', 0.95),
    "pine_blue": ('#3a7261', 0.95),
    "bark": ('#83573a', 0.95),
}
GLOW = ("glow", "gold_glow", "window_glow")


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    spec = PAL[name]
    em = srgb(spec[3]) if len(spec) > 3 and spec[3] else None
    return pbr(name, srgb(spec[0]), rough=spec[1], metal=spec[2] if len(spec) > 2 else 0.0, emissive=em)


# ---------------------------------------------------------------- geometry helpers
def xform(ob, M):
    ob.data.transform(M)
    return ob


def tint(ob, t):
    """Per-part brightness variation carried into the joined object's COLOR_0 (constant or fn(co))."""
    if callable(t):
        ob["tint"] = [float(t(v.co)) for v in ob.data.vertices]
    else:
        ob["tint"] = float(t)
    return ob


def tint_n(ob, fn):
    """Like tint(), with fn(co, normal)."""
    ob["tint"] = [float(fn(v.co, v.normal)) for v in ob.data.vertices]
    return ob


def superellipse(a, p):
    c, s = math.cos(a), math.sin(a)
    return (math.copysign(abs(c) ** (2 / p), c), math.copysign(abs(s) ** (2 / p), s))


def squircle_r(phi, p):
    return 1.0 / (abs(math.cos(phi)) ** p + abs(math.sin(phi)) ** p) ** (1.0 / p)


def catmull(pts, seg, closed=False):
    P = [Vector(p) for p in pts]
    n = len(P)
    if closed:
        def get(i):
            return P[i % n]
        spans = n
    else:
        def get(i):
            if i < 0:
                return P[0] * 2 - P[1]
            if i >= n:
                return P[-1] * 2 - P[-2]
            return P[i]
        spans = n - 1
    out, par = [], []
    for i in range(spans):
        p0, p1, p2, p3 = get(i - 1), get(i), get(i + 1), get(i + 2)
        for k in range(seg):
            t = k / seg
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
            par.append(i + t)
    if not closed:
        out.append(P[-1].copy())
        par.append(n - 1)
    return out, par


def sweep(name, pts, radii, mat_, sides=8, p=2.0, seg=4, caps=('round', 'round'), closed=False,
          wob=0.0, wob_f=4.0, flat=1.0, up=None, seed=0, twist=0.0):
    """A tube through pts (Catmull-Rom). radii: scalar or one per point (0 = pointed end).
    Cross-section is a superellipse (p=2 round, p>3 rounded square), optionally flattened (blades)."""
    C, par = catmull(pts, seg, closed)
    n = len(pts)
    rl = list(radii) if isinstance(radii, (list, tuple)) else [radii] * n

    def rad(u):
        i = int(math.floor(u))
        f = u - i
        if closed:
            return lerp(rl[i % n], rl[(i + 1) % n], f)
        i = min(i, n - 1)
        return lerp(rl[i], rl[min(i + 1, n - 1)], f)
    m = len(C)
    T = []
    for i in range(m):
        if closed:
            d = C[(i + 1) % m] - C[(i - 1) % m]
        else:
            d = C[min(i + 1, m - 1)] - C[max(i - 1, 0)]
        T.append(d.normalized())
    upv = Vector(up) if up else (Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0)))
    N = [(upv - T[0] * upv.dot(T[0])).normalized()]
    for i in range(1, m):
        v = N[-1] - T[i] * N[-1].dot(T[i])
        N.append(v.normalized() if v.length > 1e-6 else N[-1])
    bm = bmesh.new()
    off = Vector((seed * 7.1, seed * 3.3, seed * 5.7))
    rings = []
    for i in range(m):
        r = rad(par[i])
        if r < 1e-5 and not closed and i in (0, m - 1):
            rings.append([bm.verts.new(C[i])])
            continue
        B = T[i].cross(N[i])
        ring = []
        for j in range(sides):
            a = TAU * j / sides + twist * par[i]
            cx, cy = superellipse(a, p)
            q = C[i] + (N[i] * cx * flat + B * cy) * r
            if wob:
                q = C[i] + (q - C[i]) * (1 + wob * noise.noise(q * wob_f + off))
            ring.append(bm.verts.new(q))
        rings.append(ring)

    def bridge(a, b):
        if len(a) == 1 and len(b) == 1:
            return
        if len(a) == 1:
            for j in range(sides):
                bm.faces.new((a[0], b[j], b[(j + 1) % sides]))
        elif len(b) == 1:
            for j in range(sides):
                bm.faces.new((a[j], a[(j + 1) % sides], b[0]))
        else:
            for j in range(sides):
                bm.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
    for i in range(m - 1):
        bridge(rings[i], rings[i + 1])
    if closed:
        bridge(rings[-1], rings[0])
    else:
        for end, idx, sgn in ((0, 0, -1), (1, m - 1, 1)):
            kind = caps[end]
            ring = rings[idx]
            if not kind or len(ring) == 1:
                continue
            c = C[idx]
            t = T[idx] * sgn
            r = rad(par[idx])
            if kind == 'round':
                mid = [bm.verts.new(c + (v.co - c) * 0.72 + t * r * 0.42) for v in ring]
                tip = [bm.verts.new(c + t * r * 0.6)]
            else:  # flat with a soft rim
                mid = [bm.verts.new(c + (v.co - c) * 0.86 + t * r * 0.12) for v in ring]
                tip = [bm.verts.new(c + t * r * 0.14)]
            if end == 0:
                bridge(tip, mid)
                bridge(mid, ring)
            else:
                bridge(ring, mid)
                bridge(mid, tip)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat_:
        me.materials.append(mat_)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def rbox(name, size, loc, mat_, bevel=0.02, seg=2, rot=(0, 0, 0), jitter=0.0, seed=0, subdiv=0):
    """A soft bevelled box (optionally catmull-clark'd once and jittered so it isn't CG-perfect)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=seg,
                        affect='EDGES', profile=0.5, clamp_overlap=True)
    if subdiv:
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=subdiv, use_grid_fill=True, smooth=0.0)
    if jitter:
        off = Vector((seed * 3.7, seed * 1.9, seed * 5.3))
        for v in bm.verts:
            v.co += Vector((noise.noise(v.co * 3 + off), noise.noise(v.co * 3 + off + Vector((9, 0, 0))),
                            noise.noise(v.co * 3 + off + Vector((0, 9, 0))))) * jitter
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat_:
        me.materials.append(mat_)
    ob = mesh_object(name, me)
    ob.rotation_euler = rot
    ob.location = loc
    H.apply_transform(ob)
    shade_smooth(ob)
    return ob


def prism(name, outline, depth, mat_, y=0.0):
    """Extrude an XZ outline (convex or not) from y - depth/2 to y + depth/2."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y - depth / 2, z)) for x, z in outline]
    b = [bm.verts.new((x, y + depth / 2, z)) for x, z in outline]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    n = len(outline)
    for i in range(n):
        bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat_:
        me.materials.append(mat_)
    return mesh_object(name, me)


def leaf(name, base, d, n, L, W, mat_, cup=0.25):
    """A small closed ivy/grass leaf (a thin lens, 16 tris) lying along d, facing n."""
    d = Vector(d).normalized()
    n = Vector(n)
    n = (n - d * n.dot(d)).normalized()
    s = d.cross(n)
    base = Vector(base)
    outline = [(0.0, 0.0), (0.28, 0.8), (0.68, 0.62), (1.0, 0.0), (0.68, -0.62), (0.28, -0.8)]
    bm = bmesh.new()
    ring = [bm.verts.new(base + d * u * L + s * v * W * 0.5 + n * cup * v * v * W * 0.5) for u, v in outline]
    top = bm.verts.new(base + d * 0.42 * L + n * W * 0.12)
    bot = bm.verts.new(base + d * 0.42 * L - n * W * 0.02)
    k = len(ring)
    for i in range(k):
        bm.faces.new((top, ring[i], ring[(i + 1) % k]))
        bm.faces.new((bot, ring[(i + 1) % k], ring[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def blossom(name, c, up, R, mat_, petals=5, seg=20):
    """A flat-ish flower head: petals as a scalloped closed disc facing `up`."""
    up = Vector(up).normalized()
    a0 = Vector((1, 0, 0)) if abs(up.x) < 0.9 else Vector((0, 1, 0))
    u = (a0 - up * a0.dot(up)).normalized()
    v = up.cross(u)
    c = Vector(c)
    bm = bmesh.new()
    ring = []
    for i in range(seg):
        a = TAU * i / seg
        r = R * (0.42 + 0.58 * (0.5 + 0.5 * math.cos(petals * a)) ** 0.55)
        cupz = 0.18 * R * (r / R) ** 2
        ring.append(bm.verts.new(c + (u * math.cos(a) + v * math.sin(a)) * r + up * cupz))
    top = bm.verts.new(c + up * R * 0.12)
    bot = bm.verts.new(c - up * R * 0.12)
    for i in range(seg):
        bm.faces.new((top, ring[i], ring[(i + 1) % seg]))
        bm.faces.new((bot, ring[(i + 1) % seg], ring[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def flower(base, h, petal, rnd, R=0.06, lean=0.25, leafy=0.7):
    """Stem + blossom + yellow heart (+ maybe a leaf). Returns parts."""
    base = Vector(base)
    a = rnd.uniform(0, TAU)
    dx = Vector((math.cos(a), math.sin(a), 0)) * lean * h
    top = base + Vector((0, 0, h)) + dx
    stem = sweep("stem", [base + Vector((0, 0, -0.02)), base + Vector((0, 0, h * 0.5)) + dx * 0.3, top],
                 [0.01, 0.008, 0.007], mat("vine"), sides=4, seg=1, caps=(None, None))
    upd = (Vector((0, 0, 1)) + dx.normalized() * 0.5).normalized() if dx.length else Vector((0, 0, 1))
    head = blossom("blossom", top, upd, R, mat(petal), seg=15)
    tint(head, rnd.uniform(0.94, 1.05))
    heart = uvsphere("heart", R * 0.34, (6, 3), tuple(top + upd * R * 0.14), scale=(1, 1, 0.7), mat=mat("petal_yellow"))
    parts = [stem, head, heart]
    if rnd.random() < leafy:
        d = (Vector((-dx.x, -dx.y, 0)).normalized() if dx.length else Vector((1, 0, 0))) + Vector((0, 0, 0.7))
        parts.append(leaf("sleaf", base + Vector((0, 0, h * 0.25)), d, Vector((0, 0, 1)), h * 0.45, h * 0.2, mat("leaf")))
    return parts


def lupin(base, h, rnd, petal="petal_lilac"):
    """A lupin spike: rings of little florets tapering up a stem, with a leaf fan at the foot."""
    base = Vector(base)
    z0 = base.z + h * 0.4
    L = h * 0.6
    stem = sweep("lstem", [base + Vector((0, 0, -0.02)), base + Vector((0.01, 0, z0 + 0.02 - base.z))], [0.012, 0.01],
                 mat("vine"), sides=4, seg=1, caps=(None, None))
    rings = 11
    prof = [(0.0, z0 - 0.015)]
    for k in range(rings):
        t = k / (rings - 1)
        rr = (0.052 - 0.04 * t ** 1.3) * h / 0.55
        prof.append((rr * (1.0 if k % 2 == 0 else 0.72), z0 + L * 0.93 * t))
    prof.append((0.0, z0 + L))
    spike = lathe("spike", prof, seg=8, mat=mat(petal),
                  radial_fn=lambda rr, zz, phi: (rr * (1 + 0.18 * math.cos(phi * 4 + zz * 60)), zz))
    spike.data.transform(Matrix.Translation((base.x + 0.01, base.y, 0)))
    tint(spike, lambda co: 0.8 + 0.28 * smoothstep(z0, z0 + L, co.z))
    parts = [stem, spike]
    for k in range(5):
        a = TAU * k / 5 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0.45))
        parts.append(leaf("lleaf", base + Vector((0, 0, 0.06)), d, Vector((0, 0, 1)), h * 0.26, h * 0.1, mat("leaf")))
    return parts


def tuft(base, rnd, n=7, h=0.22, spread=0.06, w=0.022, m="grass"):
    """A clump of curved grass blades (3-sided, tapering to a point)."""
    base = Vector(base)
    parts = []
    for i in range(n):
        a = TAU * i / n + rnd.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        hh = h * rnd.uniform(0.65, 1.15)
        o = base + d * rnd.uniform(0, spread)
        lean = rnd.uniform(0.2, 0.5) * hh
        pts = [o + Vector((0, 0, -0.02)), o + d * lean * 0.25 + Vector((0, 0, hh * 0.55)), o + d * lean + Vector((0, 0, hh))]
        b = sweep("blade", pts, [w, w * 0.75, 0.0], mat(m), sides=3, seg=1, flat=0.35, caps=(None, None),
                  up=(-d.y, d.x, 0))
        tint(b, lambda co, z0=base.z, hh=hh: 0.78 + 0.32 * smoothstep(z0, z0 + hh, co.z))
        parts.append(b)
    return parts


def pebble(loc, s, rnd, m="stone"):
    ob = uvsphere("pebble", 1.0, (8, 5), (0, 0, 0), scale=(s * rnd.uniform(0.9, 1.3), s, s * rnd.uniform(0.5, 0.7)), mat=mat(m))
    off = Vector((rnd.uniform(0, 40), rnd.uniform(0, 40), 0))
    for v in ob.data.vertices:
        v.co += v.normal * noise.noise(v.co * 5 / max(s, 0.05) * 0.2 + off) * s * 0.18
    xform(ob, Matrix.Translation(Vector(loc) + Vector((0, 0, s * 0.2))) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z'))
    tint(ob, rnd.uniform(0.82, 1.0))
    return ob


def ground_bits(center, radius, rnd, flowers=(), tufts=3, pebbles=2, fl_h=(0.14, 0.26), avoid=0.0):
    """Grass tufts, pebbles and little flowers scattered round a point (outside `avoid`)."""
    c = Vector(center)
    parts = []

    def spot():
        a = rnd.uniform(0, TAU)
        r = rnd.uniform(avoid, radius)
        return c + Vector((math.cos(a) * r, math.sin(a) * r, 0))
    for _ in range(tufts):
        parts += tuft(spot(), rnd, n=rnd.randint(5, 8), h=rnd.uniform(0.16, 0.26))
    for _ in range(pebbles):
        parts.append(pebble(spot(), rnd.uniform(0.05, 0.09), rnd))
    for pm in flowers:
        parts += flower(spot(), rnd.uniform(*fl_h), pm, rnd)
    return parts


# ---------------------------------------------------------------- assembling + colour
def assemble(name, parts, rays=16, dist=0.35, strength=0.6, ground=True, fn=None):
    """Join parts into one object, bake AO (+ a ground plane) into COLOR_0.rgb, alpha = 1."""
    if "--debug" in ARGS:
        agg = {}
        for o in parts:
            k = o.name.split(".")[0]
            agg[k] = agg.get(k, 0) + tri_count([o])
        print("PARTTRIS", name, sorted(agg.items(), key=lambda kv: -kv[1]))
    tints = []
    for o in parts:
        n = len(o.data.vertices)
        t = o.get("tint", 1.0)
        if isinstance(t, (int, float)):
            tints += [float(t)] * n
        else:
            tints += list(t)
    ob = join(parts, name)
    assert len(tints) == len(ob.data.vertices), (name, len(tints), len(ob.data.vertices))
    others = []
    if ground:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
        me = bpy.data.meshes.new("tmp_ground")
        bm.to_mesh(me)
        bm.free()
        others = [mesh_object("tmp_ground", me)]
    ao = bake_ao(ob, rays=rays, dist=dist, strength=strength, others=others)
    for o in others:
        bpy.data.objects.remove(o)
    glow_v = set()
    for p in ob.data.polygons:
        m = ob.data.materials[p.material_index]
        if m and m.name in GLOW:
            glow_v.update(p.vertices)

    def col(i, co, n):
        if i in glow_v:
            return (1.0, 1.0, 1.0, 1.0)
        k = clamp(ao[i] * tints[i] * (fn(co, n) if fn else 1.0))
        return (k, k, k, 1.0)
    set_point_colors(ob, col)
    return ob


# ---------------------------------------------------------------- lantern (shared)
def lantern_parts(M, hanging=False):
    """Little iron lantern with warm glowing glass; origin at its base centre, ~0.6 tall (ring included)."""
    iron, glass = mat("iron"), mat("glow")
    P = [rbox("l_base", (0.25, 0.25, 0.045), (0, 0, 0.0225), iron, 0.014, seg=1)]
    P.append(rbox("l_glass", (0.19, 0.19, 0.26), (0, 0, 0.175), glass, 0.03, seg=2))
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.append(sweep("l_post", [(sx * 0.1, sy * 0.1, 0.035), (sx * 0.1, sy * 0.1, 0.315)], 0.019, iron,
                           sides=6, p=3.0, seg=1, caps=(None, None)))
    P.append(rbox("l_top", (0.27, 0.27, 0.04), (0, 0, 0.325), iron, 0.014, seg=1))
    sq = (lambda rr, zz, phi: (rr * squircle_r(phi, 5.0), zz))
    P.append(lathe("l_roof", [(0.0, 0.5), (0.028, 0.495), (0.09, 0.44), (0.165, 0.37), (0.172, 0.35), (0.0, 0.35)],
                   seg=16, mat=iron, radial_fn=sq))
    P.append(uvsphere("l_knob", 0.03, (6, 4), (0, 0, 0.51), mat=iron))
    P.append(H.torus("l_ring", 0.045, 0.012, (0, 0, 0.575), iron, rot=(math.pi / 2, 0, 0), seg=(10, 4)))
    if hanging:
        P.append(lathe("l_foot", [(0.0, 0.0), (0.06, -0.005), (0.02, -0.05), (0.0, -0.07)], seg=8, mat=iron))
    for o in P:
        xform(o, M)
    return P


# ---------------------------------------------------------------- 1. signpost_post
POST_Z = 1.95   # top of the signpost's wooden post (the lantern sits above)


def ivy_up(axis_r, z0, z1, turns, a0, rnd, Lr=(0.08, 0.12), every=1):
    """A vine spiralling up a vertical post (radius axis_r(phi)) with leaves; returns parts."""
    pts = []
    N = max(5, int((z1 - z0) / 0.13))
    for k in range(N + 1):
        t = k / N
        a = a0 + t * turns * TAU
        r = axis_r(a) + 0.014 + 0.006 * math.sin(k * 1.7)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, z0 + t * (z1 - z0))))
    vine = sweep("vine", pts, [0.015] * (len(pts) - 1) + [0.006], mat("vine"), sides=5, seg=1, caps=(None, 'round'))
    parts = [vine]
    C, _ = catmull(pts, 2)
    for k in range(1, len(C) - 1, every):
        c = C[k]
        out = Vector((c.x, c.y, 0)).normalized()
        tang = (C[k + 1] - C[k - 1]).normalized()
        side = 1 if k % 2 else -1
        d = (tang * 0.3 + out * 0.4 + Vector((0, 0, 0.3)) + out.cross(Vector((0, 0, 1))) * side * 0.7).normalized()
        nrm = (out + Vector((0, 0, 0.35)) + d * -0.2).normalized()
        L = rnd.uniform(*Lr) * (0.75 + 0.25 * smoothstep(z0, z1, c.z) if z1 > 1.2 else 1)
        lf = leaf("ivyleaf", c + out * 0.008, d, nrm, L, L * 0.9, mat("leaf"))
        tint(lf, rnd.uniform(0.8, 1.12))
        parts.append(lf)
    return parts


def carve_grooves(ob, grooves, depth=0.016, width=0.2, axis=(0.0, 0.0)):
    """Press a few vertical grain grooves / cracks into a vertical post: (angle, z0, z1).
    Returns per-vertex groove weights (for darkening them)."""
    ws = []
    ax, ay = axis
    for v in ob.data.vertices:
        c = v.co
        r = math.hypot(c.x - ax, c.y - ay)
        wsum = 0.0
        if r > 1e-4:
            a = math.atan2(c.y - ay, c.x - ax)
            for (ga, z0, z1) in grooves:
                da = abs((a - ga + math.pi) % TAU - math.pi)
                w = max(0.0, 1 - da / width)
                f = smoothstep(z0, z0 + 0.12, c.z) * (1 - smoothstep(z1 - 0.12, z1, c.z))
                if w * f > 0:
                    k = 1 - depth * w * w * f / r
                    c.x = ax + (c.x - ax) * k
                    c.y = ay + (c.y - ay) * k
                    wsum = max(wsum, w * w * f)
        ws.append(wsum)
    return ws


def wood_tint(co, s=1.0):
    """Weathered wood: streaky grain along Z, darker and damper near the ground."""
    return (0.86 + 0.12 * noise.noise(Vector((co.x * 22, co.y * 22, co.z * 1.1)) * s) +
            0.05 * noise.noise(co * 9) - 0.14 * smoothstep(0.4, 0.0, co.z))


def build_signpost_post():
    rnd = random.Random(21)
    P = 3.6
    hw = 0.112

    def post_r(a):
        return hw * squircle_r(a, P)
    post = sweep("post", [(0, 0, -0.06), (0.006, 0.004, 0.7), (-0.004, -0.002, 1.4), (0, 0, POST_Z)],
                 [hw * 1.06, hw * 1.02, hw, hw * 0.97], mat("wood"), sides=20, p=P, seg=4, caps=('flat', 'round'),
                 wob=0.05, wob_f=2.5, seed=1)
    gw = carve_grooves(post, [(0.35, 0.1, 1.6), (1.9, 0.5, 1.9), (3.3, -0.1, 1.1), (4.6, 0.9, 1.9), (5.5, 0.2, 0.9),
                              (2.6, 0.2, 1.3), (0.95, 1.0, 1.85)], depth=0.024)
    post["tint"] = [wood_tint(v.co) * (1 - 0.4 * gw[i]) for i, v in enumerate(post.data.vertices)]
    parts = [post]
    parts.append(tint(rbox("cap", (0.29, 0.29, 0.065), (0, 0, POST_Z + 0.03), mat("wood_dark"), 0.024, seg=1,
                           jitter=0.005, seed=2), 0.95))
    # iron band where the lantern's bracket grips the post
    parts.append(sweep("band", [Vector((math.cos(a), math.sin(a), 0)) * post_r(a) * 1.02 + Vector((0, 0, POST_Z - 0.13))
                                for a in [TAU * i / 12 for i in range(12)]], 0.015, mat("iron"), sides=4, seg=1, closed=True))
    parts += lantern_parts(Matrix.Translation((0, 0, POST_Z + 0.065)))
    # ivy: two vines winding up
    parts += ivy_up(post_r, 0.02, 1.84, 1.1, 0.7, rnd, Lr=(0.1, 0.14))
    parts += ivy_up(post_r, 0.02, 1.0, -0.65, 3.6, rnd, Lr=(0.09, 0.12))
    # a lupin, flowers, grass and stones at the foot
    parts += lupin((0.2, -0.14, 0), 0.55, rnd)
    for pos, pm in (((-0.22, -0.16), "petal_pink"), ((-0.3, 0.04), "petal_white"), ((0.3, 0.06), "petal_pink")):
        parts += flower((pos[0], pos[1], 0), rnd.uniform(0.15, 0.26), pm, rnd)
    for pos in ((-0.12, -0.2), (0.24, -0.02), (-0.2, 0.18), (0.1, 0.22)):
        parts += tuft((pos[0], pos[1], 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.2, 0.3))
    parts.append(pebble((-0.26, -0.06, 0), 0.1, rnd))
    parts.append(pebble((0.16, 0.2, 0), 0.075, rnd))
    return assemble("signpost_post", parts, dist=0.35)


# ---------------------------------------------------------------- 2. signpost_arrow
ARROW_L, ARROW_H, ARROW_T = 1.1, 0.28, 0.07


def build_signpost_arrow():
    rnd = random.Random(4)
    L, Hh, Tk = ARROW_L, ARROW_H, ARROW_T
    tip0 = L - 0.22
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * L + L / 2, v.co.y * Tk, v.co.z * Hh))
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).x) > 0.5],
                              cuts=11, use_grid_fill=True)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).z) > 0.2],
                              cuts=2, use_grid_fill=True)
    # the pointed end
    for v in bm.verts:
        x = v.co.x
        if x > tip0 - 0.01:
            k = clamp((L - x) / (L - tip0))
            v.co.z *= max(k, 0.08)
            v.co.y *= 0.85 + 0.15 * k
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.9],
                    offset=0.017, segments=2, affect='EDGES', profile=0.5, clamp_overlap=True)
    off = Vector((3.1, 7.7, 1.3))
    for v in bm.verts:
        c = v.co
        # two grain grooves along both faces (fading out towards the point)
        if abs(v.normal.y) > 0.8:
            for gz in (-0.047, 0.047):
                w = max(0.0, 1 - abs(c.z - gz * (1 if c.x < tip0 else clamp((L - c.x) / (L - tip0)))) / 0.03)
                c.y -= math.copysign(0.009, c.y) * w * (1 - smoothstep(tip0 - 0.1, tip0 + 0.05, c.x))
        # a slightly irregular, hand-cut outline and a gentle warp
        c.z *= 1 + 0.05 * noise.noise(Vector((c.x * 3, 0, 0)) + off)
        c.y += 0.006 * math.sin(c.x * 2.2) + 0.003 * noise.noise(c * 8 + off)
        c.z += 0.007 * noise.noise(Vector((c.x * 6, c.z * 6, 0)) + off)
    me = bpy.data.meshes.new("board")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat("wood_pale"))
    board = mesh_object("board", me)
    shade_smooth(board)
    # grain streaks along the board, darker worn ends
    tint_n(board, lambda co, n: (0.88 + 0.12 * noise.noise(Vector((co.x * 2.5, co.y * 30, co.z * 38)) + off)) *
           (1 - 0.12 * smoothstep(0.85, 1.1, co.x)) * (1 - 0.22 * smoothstep(0.75, 0.2, abs(n.y))))
    parts = [board]
    # nails, both faces
    for z in (-0.07, 0.07):
        for s in (-1, 1):
            parts.append(uvsphere("nail", 1.0, (7, 4), (0.18 + rnd.uniform(-0.01, 0.01), s * (Tk / 2 + 0.001), z),
                                  scale=(0.021, 0.01, 0.021), mat=mat("iron")))
    # a painted pale chevron (">") near the tip, both faces
    chev = [(0.0, 0.075), (0.075, 0.0), (0.0, -0.075), (-0.04, -0.075), (0.035, 0.0), (-0.04, 0.075)]
    for s in (-1, 1):
        for dx in (0.0, 0.085):
            st = prism("paint", [(x + 0.66 + dx, z) for x, z in chev], 0.008, mat("paint"), y=s * (Tk / 2 - 0.001))
            tint(st, 0.97)
            parts.append(st)
    return assemble("signpost_arrow", parts, dist=0.2, strength=0.5, ground=False)


# ---------------------------------------------------------------- small shared bits
def sparkle(loc, r, m="gold_glow"):
    return uvsphere("sparkle", r, (4, 2), tuple(loc), scale=(1, 1, 1.7), mat=mat(m))


def rope_wrap(center, axis, radius, span, turns, r=0.013, name="rope"):
    """A few coils of rope round a (virtual) cylinder along `axis`."""
    axis = Vector(axis).normalized()
    a0 = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = (a0 - axis * a0.dot(axis)).normalized()
    v = axis.cross(u)
    n = max(6, int(turns * 8))
    pts = []
    for k in range(n + 1):
        t = k / n
        a = t * turns * TAU
        pts.append(Vector(center) + axis * lerp(-span / 2, span / 2, t) + (u * math.cos(a) + v * math.sin(a)) * radius)
    return sweep(name, pts, r, mat("rope"), sides=4, seg=1)


def lash_loop(center, normal, u_dir, a_u, a_v, r=0.014, n=12):
    """One closed rope loop (an ellipse in the plane with this normal) - two make an X lashing."""
    normal = Vector(normal).normalized()
    u = Vector(u_dir)
    u = (u - normal * u.dot(normal)).normalized()
    v = normal.cross(u)
    pts = [Vector(center) + u * math.cos(TAU * k / n) * a_u + v * math.sin(TAU * k / n) * a_v for k in range(n)]
    return sweep("lash", pts, r, mat("rope"), sides=4, seg=1, closed=True)


def assign_material(ob, m, pred):
    """Give faces that satisfy pred(center, normal) the material m (added as a new slot)."""
    me = ob.data
    if m.name not in [x.name for x in me.materials]:
        me.materials.append(m)
    idx = [x.name for x in me.materials].index(m.name)
    for p in me.polygons:
        if pred(p.center, p.normal):
            p.material_index = idx
    return ob


def cloth(name, x0, x1, ztop, length, notch, mat_, t=0.008, nx=6, nz=8, wave=0.025, y=0.0):
    """A hanging banner: a thin double-sided slab with a swallowtail bottom and a gentle ripple.
    Returns (object, surface_y(x, z) of its front (-Y) face)."""
    def wav(u, v):
        return wave * math.sin(v * 3.2 + u * 2.4) * v + 0.008 * math.sin(u * TAU)
    bm = bmesh.new()
    F, B = {}, {}
    for i in range(nx + 1):
        u = i / nx
        zb = -length + notch * (1 - abs(2 * u - 1))
        for j in range(nz + 1):
            v = j / nz
            x = lerp(x0, x1, u)
            z = ztop + zb * v
            w = wav(u, v)
            F[i, j] = bm.verts.new((x, y + w - t, z))
            B[i, j] = bm.verts.new((x, y + w + t, z))
    for i in range(nx):
        for j in range(nz):
            bm.faces.new((F[i, j], F[i + 1, j], F[i + 1, j + 1], F[i, j + 1]))
            bm.faces.new((B[i, j + 1], B[i + 1, j + 1], B[i + 1, j], B[i, j]))
    border = [(i, 0) for i in range(nx)] + [(nx, j) for j in range(nz)] + \
             [(i, nz) for i in range(nx, 0, -1)] + [(0, j) for j in range(nz, 0, -1)]
    for k in range(len(border)):
        a, b = border[k], border[(k + 1) % len(border)]
        bm.faces.new((F[a], B[a], B[b], F[b]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_)
    ob = mesh_object(name, me)
    shade_smooth(ob)

    def surf_y(x, z):
        u = (x - x0) / (x1 - x0)
        zb = -length + notch * (1 - abs(2 * u - 1))
        v = clamp((z - ztop) / zb)
        return y + wav(u, v) - t
    return ob, surf_y


# ---------------------------------------------------------------- 3. guide_arrow
def build_guide_arrow():
    rnd = random.Random(33)
    parts = []
    top_z = 0.372

    def stump_r(rr, zz, phi):
        roots = max(0.0, math.cos(5 * phi + 0.4)) ** 3 * (1 - smoothstep(0.0, 0.22, zz))
        bark = 0.04 * math.sin(phi * 9 + 2 * noise.noise(Vector((math.cos(phi) * 2, math.sin(phi) * 2, zz * 3))))
        return (rr * (1 + 0.5 * roots + bark * (1 - smoothstep(0.3, 0.34, zz))), zz)
    prof = [(0.0, -0.03), (0.34, -0.03), (0.32, 0.04), (0.285, 0.12), (0.265, 0.22), (0.262, 0.3), (0.255, 0.345),
            (0.24, 0.364), (0.2, 0.368), (0.15, 0.37), (0.1, 0.371), (0.05, top_z), (0.0, top_z)]
    stump = lathe("stump", prof, seg=28, mat=mat("wood_dark"), radial_fn=stump_r)
    assign_material(stump, mat("wood_pale"), lambda c, n: c.z > 0.355 and n.z > 0.5)
    tint(stump, lambda co: (0.86 + 0.14 * math.sin(math.hypot(co.x, co.y) * 75)) if co.z > 0.355 else
         0.85 + 0.15 * noise.noise(Vector((co.x * 8, co.y * 8, co.z * 2))))
    parts.append(stump)
    # the rune on the stump's front, raised a hair off the bark
    def on_front(x, z, lift=0.012):
        hit, loc, n, i = stump.ray_cast(Vector((x, -2, z)), Vector((0, 1, 0)))
        return Vector((x, (loc.y if hit else -0.27) - lift, z))
    rz = 0.19
    dia = [(0, rz + 0.085), (0.035, rz + 0.045), (0.06, rz), (0.035, rz - 0.045), (0, rz - 0.085), (-0.035, rz - 0.045),
           (-0.06, rz), (-0.035, rz + 0.045)]
    parts.append(sweep("rune", [on_front(x, z) for x, z in dia], 0.013, mat("gold_glow"), sides=4, seg=1, closed=True))
    parts.append(sweep("rune", [on_front(0, rz + 0.04), on_front(0, rz - 0.035)], [0.012, 0.012], mat("gold_glow"), sides=4, seg=1))
    parts.append(uvsphere("rune", 0.016, (6, 3), tuple(on_front(0, rz - 0.052, 0.01)), mat=mat("gold_glow")))
    # the stake, a twine binding under the arrow
    AZ = 1.3
    stake = sweep("stake", [(0, 0, 0.2), (0.012, 0.006, 0.7), (-0.01, 0.0, 1.05), (0, 0, AZ)], [0.042, 0.038, 0.035, 0.033],
                  mat("wood"), sides=8, p=2.4, seg=3, wob=0.1, seed=4)
    tint(stake, wood_tint)
    parts.append(stake)
    parts.append(rope_wrap((0, 0, AZ - 0.2), (0, 0, 1), 0.045, 0.07, 3, r=0.011))
    # the arrow: a chunky pillowy shape, glowing gold, pointing +X
    outline = [(-0.33, -0.075), (0.07, -0.075), (0.05, -0.205), (0.37, 0.0), (0.05, 0.205), (0.07, 0.075),
               (-0.33, 0.075), (-0.27, 0.0)]
    arrow = prism("arrow", [(x, z) for x, z in outline], 0.11, mat("gold_glow"))
    arrow = soften(arrow, voxel=0.011, smooth_iters=6, smooth_factor=0.6, target_faces=640)
    xform(arrow, Matrix.Translation((0, 0, AZ)))
    parts.append(arrow)
    # magic: a wisp spiralling up round the stake, and sparkles
    pts = []
    N = 22
    for k in range(N + 1):
        t = k / N
        a = 0.6 + t * 2.3 * TAU
        r = 0.09 + 0.1 * math.sin(t * math.pi)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, 0.45 + t * 1.15)))
    rr = [0.004 + 0.012 * math.sin(math.pi * k / N) ** 0.7 for k in range(N + 1)]
    rr[0] = rr[-1] = 0.0
    parts.append(sweep("wisp", pts, rr, mat("gold_glow"), sides=4, seg=1))
    for loc, r in (((0.22, -0.1, 1.52), 0.022), ((-0.2, -0.06, 1.45), 0.016), ((0.12, 0.08, 1.6), 0.014),
                   ((-0.14, -0.12, 0.95), 0.018), ((0.18, -0.05, 0.75), 0.014), ((-0.05, -0.16, 1.2), 0.012)):
        parts.append(sparkle(loc, r))
    # grass, a couple of flowers and pebbles round the stump
    for pos in ((-0.34, -0.12), (0.3, -0.22), (0.36, 0.14), (-0.22, 0.3), (0.02, -0.36)):
        parts += tuft((pos[0], pos[1], 0), rnd, n=rnd.randint(5, 7), h=rnd.uniform(0.16, 0.26))
    parts += flower((-0.3, -0.25, 0), 0.17, "petal_white", rnd, R=0.05)
    parts += flower((0.38, -0.02, 0), 0.2, "petal_yellow", rnd, R=0.05)
    parts.append(pebble((0.22, -0.34, 0), 0.07, rnd))
    return assemble("guide_arrow", parts, dist=0.3)


# ---------------------------------------------------------------- 4. lantern_post
def build_lantern_post():
    rnd = random.Random(55)
    parts = []
    pts = [(0, 0, -0.06), (0.035, 0.01, 0.55), (-0.03, 0.02, 1.15), (0.02, -0.015, 1.7), (-0.005, 0, 2.32)]
    post = sweep("post", pts, [0.108, 0.1, 0.095, 0.09, 0.086], mat("wood"), sides=12, p=2.8, seg=3,
                 caps=('flat', 'round'), wob=0.07, wob_f=2.2, seed=5)
    gw = carve_grooves(post, [(0.4, 0.2, 1.4), (2.2, 0.6, 2.2), (3.9, 0.0, 1.0), (5.2, 1.1, 2.25)], depth=0.02, width=0.3)
    post["tint"] = [wood_tint(v.co) * (1 - 0.35 * gw[i]) for i, v in enumerate(post.data.vertices)]
    parts.append(post)
    AZ = 2.18
    arm = sweep("arm", [(-0.13, 0, AZ - 0.01), (0.3, 0, AZ + 0.01), (0.78, 0, AZ + 0.04)], 0.06, mat("wood"),
                sides=10, p=3.0, seg=3, flat=1.15, wob=0.08, seed=6)
    tint(arm, lambda co: wood_tint(Vector((co.z, co.y, co.x))))
    parts.append(arm)
    brace = sweep("brace", [(0.04, 0, 1.7), (0.42, 0, AZ + 0.0)], [0.036, 0.034], mat("wood_dark"), sides=8, seg=2, wob=0.1, seed=7)
    parts.append(brace)
    # rope lashings: an X at the post/arm joint, coils where the brace meets the arm
    parts.append(lash_loop((0, 0, AZ), (1, 0, 1), (1, 0, -1), 0.13, 0.085))
    parts.append(lash_loop((0, 0, AZ), (1, 0, -1), (1, 0, 1), 0.13, 0.085))
    parts.append(rope_wrap((0.43, 0, AZ + 0.012), (1, 0, 0.05), 0.072, 0.07, 2.2, r=0.012))
    # hook ring round the arm, two chain links, the lantern
    HX = 0.66
    parts.append(H.torus("hook", 0.085, 0.012, (HX, 0, AZ + 0.03), mat("iron"), rot=(0, math.pi / 2, 0), seg=(12, 4)))
    l1z = AZ + 0.03 - 0.085 - 0.03
    parts.append(H.torus("link", 0.035, 0.009, (HX, 0, l1z), mat("iron"), rot=(math.pi / 2, 0, 0), seg=(8, 4)))
    l2z = l1z - 0.06
    parts.append(H.torus("link", 0.035, 0.009, (HX, 0, l2z), mat("iron"), rot=(math.pi / 2, 0, math.pi / 2), seg=(8, 4)))
    lz = l2z - 0.035 - 0.575 - 0.02
    parts += lantern_parts(Matrix.Translation((HX, 0, lz)), hanging=True)
    # the little blue banner on a rod on the other side
    BZ = 1.98
    parts.append(sweep("rod", [(0.0, 0, BZ), (-0.47, 0, BZ + 0.02)], 0.02, mat("wood_dark"), sides=6, seg=1))
    parts.append(uvsphere("rodknob", 0.034, (6, 4), (-0.48, 0, BZ + 0.02), mat=mat("wood_dark")))
    ban, surf = cloth("banner", -0.42, -0.14, BZ - 0.015, 0.56, 0.11, mat("banner"), nz=6)
    tint(ban, lambda co: 0.9 + 0.1 * smoothstep(BZ - 0.6, BZ, co.z))
    parts.append(ban)
    parts.append(sweep("hem", [(-0.425, 0, BZ + 0.004), (-0.135, 0, BZ + 0.006)], 0.028, mat("banner"), sides=8, seg=1))
    # a cream leaf-sprig emblem, both faces
    cx, cz = -0.28, BZ - 0.26
    for s in (-1, 1):
        def at(x, z, lift=0.003, s=s):
            y0 = surf(x, z)
            return Vector((x, (y0 - lift) if s < 0 else (y0 + 0.016 + lift), z))
        nrm = Vector((0, s, 0))
        parts.append(leaf("emblem", at(cx, cz - 0.09), (0, 0, 1), nrm, 0.2, 0.1, mat("cream"), cup=0.0))
        parts.append(leaf("emblem", at(cx, cz - 0.03), (-0.8, 0, 0.7), nrm, 0.1, 0.06, mat("cream"), cup=0.0))
        parts.append(leaf("emblem", at(cx, cz - 0.03), (0.8, 0, 0.7), nrm, 0.1, 0.06, mat("cream"), cup=0.0))
    # ivy, grass, a stone and flowers at the foot
    parts += ivy_up(lambda a: 0.1, 0.02, 1.45, 0.85, 4.0, rnd, Lr=(0.09, 0.13))
    for pos in ((-0.2, -0.16), (0.22, -0.1), (-0.12, 0.2)):
        parts += tuft((pos[0], pos[1], 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.2, 0.3))
    parts.append(pebble((0.2, 0.14, 0), 0.1, rnd))
    parts += flower((-0.28, -0.05, 0), 0.2, "petal_white", rnd)
    parts += flower((0.12, -0.26, 0), 0.16, "petal_pink", rnd)
    return assemble("lantern_post", parts, dist=0.35)


# ---------------------------------------------------------------- 5. fence
FENCE_H = (0.34, 0.62)   # rail heights


def fence_post(x):
    """Identical at both ends, so segments tiled along X share their end posts exactly."""
    p = sweep("fpost", [(0, 0, -0.06), (0.012, 0.006, 0.42), (-0.004, 0, 0.8)], [0.082, 0.077, 0.072], mat("wood"),
              sides=12, p=2.6, seg=3, caps=('flat', 'round'), wob=0.09, wob_f=4.0, seed=3)
    gw = carve_grooves(p, [(0.5, 0.05, 0.7), (2.4, 0.2, 0.78), (4.3, 0.0, 0.5)], depth=0.014, width=0.35)
    p["tint"] = [wood_tint(v.co) * (1 - 0.35 * gw[i]) for i, v in enumerate(p.data.vertices)]
    parts = [p]
    moss = uvsphere("fmoss", 1.0, (8, 4), (0.004, 0.0, 0.83), scale=(0.07, 0.066, 0.03), mat=mat("moss"))
    for v in moss.data.vertices:
        v.co += v.normal * 0.008 * noise.noise(v.co * 40)
    parts.append(tint(moss, lambda co: 0.85 + 0.2 * noise.noise(co * 30)))
    for z in FENCE_H:
        parts.append(lash_loop((0, 0, z), (1, 0, 1), (1, 0, -1), 0.12, 0.092, r=0.013))
        parts.append(lash_loop((0, 0, z), (1, 0, -1), (1, 0, 1), 0.12, 0.092, r=0.013))
    for o in parts:
        xform(o, Matrix.Translation((x, 0, 0)))
    return parts


def build_fence():
    rnd = random.Random(8)
    parts = fence_post(-1.0) + fence_post(1.0)
    for k, z in enumerate(FENCE_H):
        dz = (0.012, -0.01) if k == 0 else (-0.008, 0.014)
        pts = [(-1.0, 0.0, z + dz[0]), (-0.55, 0.01, z - 0.008), (-0.1, 0.004, z - 0.02), (0.4, -0.01, z - 0.016),
               (1.0, 0.0, z + dz[1])]
        radii = [0.05, 0.041, 0.048, 0.038, 0.046] if k == 0 else [0.042, 0.05, 0.039, 0.047, 0.043]
        rail = sweep("rail", pts, radii, mat("wood"), sides=10, p=3.2, flat=1.25, seg=3, wob=0.14, wob_f=2.6, seed=10 + k,
                     twist=0.15)
        tint(rail, lambda co, k=k: (0.93 + 0.05 * k) * wood_tint(Vector((co.z, co.y, co.x)), 1.0))
        parts.append(rail)
    # grass and a flower along the foot (kept off the shared end posts)
    for x in (-0.62, -0.1, 0.45):
        parts += tuft((x + rnd.uniform(-0.1, 0.1), rnd.uniform(-0.12, 0.12), 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.18, 0.28))
    parts += flower((0.12, -0.1, 0), 0.2, "petal_white", rnd)
    parts += flower((-0.4, 0.08, 0), 0.16, "petal_lilac", rnd)
    return assemble("fence", parts, dist=0.3)


# ---------------------------------------------------------------- 6. beehives
def build_beehive_skep():
    rnd = random.Random(61)
    parts = []
    SZ = 0.22
    wob = (lambda rr, zz, phi: (rr * (1 + 0.035 * noise.noise(Vector((math.cos(phi) * 2, math.sin(phi) * 2, 0.5)))), zz))
    board = lathe("board", [(0.0, SZ + 0.055), (0.29, SZ + 0.055), (0.32, SZ + 0.035), (0.305, SZ), (0.0, SZ)], seg=20,
                  mat=mat("wood"), radial_fn=wob)
    tint(board, lambda co: wood_tint(Vector((co.x, co.z, co.y))))
    parts.append(board)
    for k in range(3):
        a = TAU * k / 3 + 0.5
        parts.append(sweep("leg", [(math.cos(a) * 0.17, math.sin(a) * 0.17, SZ + 0.01), (math.cos(a) * 0.24, math.sin(a) * 0.24, -0.03)],
                           [0.033, 0.03], mat("wood_dark"), sides=6, seg=1, caps=(None, None)))
    # the skep: a coiled straw dome
    z0 = SZ + 0.055
    Hs = 0.53
    prof = [(0.0, z0 + 0.002), (0.25, z0 + 0.002)]
    n = 44
    for i in range(n + 1):
        t = i / n
        r = 0.275 * (1 - t ** 2.4) ** 0.5 * (1 + 0.05 * math.sin(t * math.pi) ** 2)
        prof.append((max(r, 0.0), z0 + 0.012 + t * Hs))
    prof[-1] = (0.0, z0 + 0.012 + Hs)
    pitch = Hs / 9.0

    def coil(rr, zz, phi):
        ph = (zz - z0 - 0.012) / pitch + phi / TAU * 0.25
        ridge = abs(math.sin(math.pi * ph)) ** 0.55
        return (rr * (1 + 0.06 * (ridge - 0.6) * smoothstep(0.02, 0.1, rr)), zz)
    skep = lathe("skep", prof, seg=24, mat=mat("straw"), radial_fn=coil)
    # the entrance: a dark little arch pressed in at the front bottom
    me = skep.data
    hole_v = set()
    for p_ in me.polygons:
        c = p_.center
        if c.y < -0.12 and abs(c.x) < 0.075 and c.z < z0 + 0.1:
            hole_v.update(p_.vertices)
    assign_material(skep, mat("hole"), lambda c, nn: c.y < -0.12 and abs(c.x) < 0.075 and c.z < z0 + 0.1)
    for i in hole_v:
        v = me.vertices[i]
        rad = Vector((v.co.x, v.co.y, 0)).normalized()
        v.co -= rad * 0.03
    tint(skep, lambda co: (0.9 + 0.12 * abs(math.sin(math.pi * (co.z - z0 - 0.012) / pitch))) *
         (0.92 + 0.08 * noise.noise(co * 14)) * (1 - 0.1 * smoothstep(0.35, 0.0, co.z - z0)))
    parts.append(skep)
    parts.append(tint(uvsphere("knob", 0.05, (8, 5), (0, 0, z0 + Hs + 0.02), scale=(1, 1, 0.8), mat=mat("straw")), 0.9))
    # a binding band round the bottom coil
    parts.append(sweep("band", [Vector((math.cos(a) * 0.29, math.sin(a) * 0.29, z0 + 0.045)) for a in [TAU * i / 16 for i in range(16)]],
                       0.018, mat("straw"), sides=5, seg=1, closed=True))
    for pos in ((-0.3, -0.2), (0.28, -0.22), (0.1, 0.3)):
        parts += tuft((pos[0], pos[1], 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.18, 0.28))
    parts += flower((-0.12, -0.33, 0), 0.18, "petal_lilac", rnd, R=0.05)
    parts += flower((0.34, 0.05, 0), 0.22, "petal_white", rnd, R=0.05)
    return assemble("beehive_skep", parts, dist=0.3)


def build_beehive_box():
    rnd = random.Random(62)
    parts = []
    LZ = 0.2
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(sweep("leg", [(sx * 0.2, sy * 0.16, -0.03), (sx * 0.175, sy * 0.145, LZ + 0.01)], [0.03, 0.028],
                               mat("wood_dark"), sides=6, seg=1, caps=(None, None)))
    parts.append(tint(rbox("stand", (0.5, 0.44, 0.05), (0, 0, LZ + 0.025), mat("wood"), 0.016, jitter=0.004, seed=1), 0.92))
    z = LZ + 0.05
    b1 = rbox("box1", (0.42, 0.38, 0.2), (0, 0, z + 0.1), mat("honey_wood"), 0.022, jitter=0.005, seed=2, subdiv=1)
    tint(b1, lambda co: 0.9 + 0.1 * noise.noise(Vector((co.x * 3, co.y * 3, co.z * 30))))
    parts.append(b1)
    parts.append(rbox("slot", (0.16, 0.03, 0.026), (0, -0.19, z + 0.035), mat("hole"), 0.008, seg=1))
    parts.append(tint(rbox("landing", (0.22, 0.08, 0.02), (0, -0.215, z + 0.012), mat("wood"), 0.007, seg=1), 0.9))
    z += 0.2
    parts.append(tint(rbox("trim", (0.45, 0.41, 0.026), (0, 0, z + 0.013), mat("wood_dark"), 0.01, seg=1), 0.95))
    z += 0.026
    b2 = rbox("box2", (0.42, 0.38, 0.17), (0, 0, z + 0.085), mat("honey_wood"), 0.022, jitter=0.005, seed=3, subdiv=1)
    tint(b2, lambda co: 1.0 + 0.08 * noise.noise(Vector((co.x * 3, co.y * 3, co.z * 30)) + Vector((4, 0, 0))))
    parts.append(b2)
    for sx in (-1, 1):  # hand cleats on the sides
        parts.append(tint(rbox("cleat", (0.025, 0.14, 0.03), (sx * 0.222, 0, z + 0.11), mat("wood_dark"), 0.008, seg=1), 0.9))
    z += 0.17
    parts.append(tint(rbox("lid", (0.47, 0.43, 0.028), (0, 0, z + 0.014), mat("wood_dark"), 0.01, seg=1), 0.95))
    z += 0.028
    # a gabled roof of slate tiles, ridge along X
    pitch = math.radians(33)
    half = 0.2
    ridge = z + half * math.tan(pitch) + 0.02
    for sx in (-1, 1):  # gable ends
        g = prism("gable", [(-half, z), (half, z), (0.0, ridge - 0.01)], 0.02, mat("wood_dark"))
        for v in g.data.vertices:
            v.co = Vector((v.co.y + sx * 0.2, v.co.x, v.co.z))
        parts.append(g)
    for sy in (-1, 1):
        for row in range(3):
            d = 0.055 + row * 0.085
            yy = sy * d * math.cos(pitch)
            zz = ridge - d * math.sin(pitch) + 0.012 + (2 - row) * 0.004
            for k in range(4):
                x = -0.2 + k * 0.135 + (0.03 if row % 2 else 0)
                w = 0.13 if not (row % 2 and k == 3) else 0.09
                tile = rbox("tile", (w, 0.11, 0.022), (0, 0, 0), mat("roof"), 0.008, seg=1, jitter=0.004, seed=row * 7 + k)
                xform(tile, Matrix.Translation((x - 0.005 + rnd.uniform(-0.004, 0.004), yy, zz)) @
                      Matrix.Rotation(-sy * pitch + rnd.uniform(-0.04, 0.04), 4, 'X') @ Matrix.Rotation(rnd.uniform(-0.05, 0.05), 4, 'Z'))
                tint(tile, rnd.uniform(0.82, 1.05))
                parts.append(tile)
    parts.append(sweep("ridge", [(-0.29, 0, ridge + 0.02), (0.29, 0, ridge + 0.022)], 0.028, mat("roof"), sides=8, seg=1, flat=0.8))
    for pos in ((-0.33, -0.22), (0.3, -0.25), (0.34, 0.2)):
        parts += tuft((pos[0], pos[1], 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.18, 0.28))
    parts += flower((-0.24, -0.34, 0), 0.2, "petal_yellow", rnd, R=0.05)
    parts += flower((0.12, -0.36, 0), 0.15, "petal_white", rnd, R=0.045)
    return assemble("beehive_box", parts, dist=0.3)


# ---------------------------------------------------------------- rocks (boulders, stepping stones, wall)
def rock(name, blobs, seed, planes=12, facet=0.95, voxel=0.03, target=1500, sink=0.1, m="rock"):
    """A chunky boulder: metaball lumps, flattened against a few random planes (soft facets), softened."""
    els = [H.ell(co, *r) for co, r in blobs]
    ob = mesh_object(name, metaball_mesh(name, els, resolution=0.04))
    rnd = random.Random(seed)
    vs = ob.data.vertices
    cen = sum((v.co for v in vs), Vector()) / len(vs)
    for k in range(planes):
        th = rnd.uniform(0, TAU)
        el = rnd.uniform(1.3, 1.5) if k == 0 else rnd.uniform(-0.15, 1.0)
        nrm = Vector((math.cos(el) * math.cos(th), math.cos(el) * math.sin(th), math.sin(el)))
        dmax = max((v.co - cen).dot(nrm) for v in vs)
        d = dmax * (0.78 if k == 0 else rnd.uniform(0.68, 0.84))
        for v in vs:
            sd = (v.co - cen).dot(nrm) - d
            if sd > 0:
                v.co -= nrm * sd * facet
    off = Vector((seed * 3.1, seed * 1.3, 0))
    for v in vs:
        v.co += v.normal * (noise.noise(v.co * 1.6 + off) * 0.06 + noise.noise(v.co * 5 + off) * 0.015)
    soften(ob, voxel=voxel, smooth_iters=1, smooth_factor=0.5)
    zs = [v.co.z for v in ob.data.vertices]
    lo, hi = min(zs), max(zs)
    for v in ob.data.vertices:
        v.co.z = max(v.co.z - lo - (hi - lo) * sink, -0.05)
    soften(ob, voxel=voxel, smooth_iters=1, smooth_factor=0.4, target_faces=target)
    ob.data.materials.append(mat(m))
    return ob


def moss_cushions(ob, rnd, n, r=(0.1, 0.18), zmin=0.0, nz=0.55, flat=0.38, target=500, min_d=None, name="moss",
                  pred=None, patches=0, patch_r=0.35):
    """Soft lumpy moss cushions sitting on the up-facing surface of ob (metaballs half-sunk into it).
    patches > 0: grow them round that many seed spots (big irregular patches rather than scattered dots)."""
    me = ob.data
    cands = [(p_.center.copy(), p_.normal.copy()) for p_ in me.polygons
             if p_.normal.z > nz and p_.center.z > zmin and (pred is None or pred(p_.center, p_.normal))]
    rnd.shuffle(cands)
    if patches and cands:
        seeds = []
        for c, _ in sorted(cands, key=lambda cn: -cn[0].z - rnd.uniform(0, 0.3)):
            if all((c - q).length > patch_r * 1.3 for q in seeds):
                seeds.append(c)
            if len(seeds) >= patches:
                break
        off = Vector((rnd.uniform(0, 9), rnd.uniform(0, 9), 0))
        cands = [cn for cn in cands if min((cn[0] - q).length for q in seeds) <
                 patch_r * (0.75 + 0.5 * noise.noise(cn[0] * 4 + off))]
    els, placed = [], []
    md = min_d if min_d is not None else r[0] * 1.1
    for c, nrm in cands:
        if any((c - q).length < md for q in placed):
            continue
        placed.append(c)
        rr = rnd.uniform(*r)
        e = H.ell(tuple(c + nrm * rr * flat * 0.15), rr, rr * rnd.uniform(0.75, 1.0), rr * flat)
        e["rot"] = nrm.to_track_quat('Z', 'Y')
        els.append(e)
        if len(placed) >= n:
            break
    if not els:
        return None, []
    mo = mesh_object(name, metaball_mesh(name, els, resolution=min(r) * 0.18))
    off = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), 0))
    for v in mo.data.vertices:
        v.co += v.normal * (noise.noise(v.co * 18 + off) * 0.012 + noise.noise(v.co * 45 + off) * 0.004)
    soften(mo, voxel=0, smooth_iters=1, target_faces=target)
    mo.data.materials.append(mat("moss"))
    tint(mo, lambda co: 0.82 + 0.32 * clamp(0.5 + noise.noise(co * 9 + off)))
    return mo, placed


def stone_tint(co, off, w=0.0):
    k = 0.84 + 0.12 * noise.noise(co * 3 + off) + 0.05 * noise.noise(co * 11 + off)
    k *= 0.8 + 0.2 * smoothstep(-0.02, 0.15, co.z)
    m = 0.82 + 0.3 * clamp(0.5 + noise.noise(co * 9 + off))
    return lerp(k, m, w)


def moss_flowers(ob, rnd, n, R=0.032, pm="petal_white", min_d=0.14, moss_only=True):
    me = ob.data
    mi = [m.name for m in me.materials].index("moss") if "moss" in [m.name for m in me.materials] else -1
    cands = [p_ for p_ in me.polygons if p_.normal.z > 0.55 and (p_.material_index == mi or not moss_only)]
    rnd.shuffle(cands)
    out, placed = [], []
    for p_ in cands:
        c = p_.center.copy()
        if any((c - q).length < min_d for q in placed):
            continue
        placed.append(c)
        up = (p_.normal + Vector((0, 0, 0.8))).normalized()
        r = R * rnd.uniform(0.8, 1.2)
        out.append(tint(blossom("blossom", c + up * 0.012, up, r, mat(pm), seg=10), rnd.uniform(0.95, 1.05)))
        out.append(uvsphere("heart", r * 0.35, (5, 3), tuple(c + up * (0.012 + r * 0.14)), mat=mat("petal_yellow")))
        if len(placed) >= n:
            break
    return out


def foot_bits(ob, rnd, tufts=5, flowers=(), pebbles=2, push=0.05):
    """Grass/flowers/pebbles round the foot of a rock-like object."""
    foot = [v.co.copy() for v in ob.data.vertices if 0.0 < v.co.z < 0.08]
    rnd.shuffle(foot)
    cen = sum(foot, Vector()) / max(len(foot), 1)
    cen.z = 0
    chosen = []
    for f in foot:
        f = Vector((f.x, f.y, 0))
        if all((f - q).length > 0.25 for q in chosen):
            chosen.append(f)
    out = []
    k = 0
    for f in chosen:
        d = (f - cen).normalized()
        q = f + d * push
        if k < tufts:
            out += tuft(q, rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.2, 0.3))
        elif k < tufts + len(flowers):
            out += flower(q + d * 0.04, rnd.uniform(0.14, 0.22), flowers[k - tufts], rnd, R=0.045)
        elif k < tufts + len(flowers) + pebbles:
            out.append(pebble(q + d * 0.06, rnd.uniform(0.05, 0.09), rnd))
        k += 1
    return out


def boulder(name, lumps, seed, target, moss=((16, (0.07, 0.13)),), extra=()):
    rnd = random.Random(seed)
    rocks = []
    for k, (blobs, off) in enumerate(lumps):
        r = rock(f"{name}_r{k}", blobs, seed * 10 + k, target=target[k])
        xform(r, Matrix.Translation(off))
        o = Vector((seed * 5.0 + k, 2.0, 0))
        r["tint"] = [stone_tint(v.co, o) for v in r.data.vertices]
        rocks.append(r)
    parts = list(rocks)
    for k, r in enumerate(rocks):
        h = max(v.co.z for v in r.data.vertices)
        nm, rr = moss[min(k, len(moss) - 1)]
        mo, spots = moss_cushions(r, rnd, nm, r=rr, zmin=0.45 * h, nz=0.5, flat=0.5, target=500 if k == 0 else 180,
                                  min_d=rr[0] * 0.75, patches=3 if k == 0 else 1, patch_r=0.42 if k == 0 else 0.26)
        if mo:
            parts.append(mo)
            # tiny white flowers dotted on the moss
            for c in spots[:4 if k == 0 else 2]:
                up = Vector((0, 0, 1))
                q = c + Vector((rnd.uniform(-0.05, 0.05), rnd.uniform(-0.05, 0.05), 0))
                hit, loc, nrm, _ = mo.ray_cast(q + Vector((0, 0, 1.5)), Vector((0, 0, -1)))
                if hit:
                    R = rnd.uniform(0.04, 0.052)
                    up = (nrm + Vector((0, 0, 1))).normalized()
                    parts.append(blossom("blossom", loc + up * 0.01, up, R, mat("petal_white"), seg=10))
                    parts.append(uvsphere("heart", R * 0.35, (5, 3), tuple(loc + up * (0.01 + R * 0.14)), mat=mat("petal_yellow")))
    parts += foot_bits(rocks[0], rnd, tufts=4, flowers=("petal_white", "petal_white"), pebbles=2)
    parts += list(extra)
    return assemble(name, parts, dist=0.5, strength=0.65)


def build_boulder_a():
    lumps = [([((0, 0, 0.45), (0.55, 0.47, 0.48)), ((0.22, 0.08, 0.62), (0.34, 0.3, 0.3)), ((-0.25, -0.1, 0.32), (0.36, 0.34, 0.3))],
              Vector((0, 0, 0)))]
    return boulder("boulder_a", lumps, 3, [1400])


def build_boulder_b():
    lumps = [([((0, 0, 0.7), (0.62, 0.55, 0.72)), ((0.28, 0.12, 0.95), (0.36, 0.34, 0.4)), ((-0.3, -0.05, 0.45), (0.42, 0.4, 0.42))],
              Vector((0, 0, 0))),
             ([((0, 0, 0.3), (0.34, 0.3, 0.3)), ((0.1, 0.05, 0.4), (0.2, 0.2, 0.18))], Vector((0.62, -0.38, 0)))]
    return boulder("boulder_b", lumps, 7, [1150, 360], moss=((22, (0.08, 0.15)), (7, (0.06, 0.1))))


def flat_stone(name, R, top, seed, ex=0.82):
    off = Vector((seed * 5.0, seed * 2.0, 0))

    def rf(rr, zz, phi):
        c, s_ = math.cos(phi), math.sin(phi)
        k = 1 + 0.14 * noise.noise(Vector((c * 1.2, s_ * 1.2, 0)) + off) + 0.05 * noise.noise(Vector((c * 4, s_ * 4, 0)) + off)
        bump = 0.012 * noise.noise(Vector((c * rr * 7, s_ * rr * 7, 0.3)) + off) if zz > top - 0.02 else 0.0
        return (rr * k, zz + bump)
    prof = [(0.0, top + 0.008), (0.3 * R, top + 0.007), (0.58 * R, top + 0.002), (0.8 * R, top - 0.008),
            (0.93 * R, top - 0.028), (R, top - 0.06), (R * 0.99, 0.0), (R * 0.9, -0.05), (0.0, -0.05)]
    ob = lathe(name, prof, seg=22, mat=mat("rock"), radial_fn=rf)
    for v in ob.data.vertices:
        v.co.y *= ex
    return ob


def build_stepping_stones():
    rnd = random.Random(12)
    parts = []
    xs = [-1.02, -0.5, 0.02, 0.53, 1.04]
    Rs = [0.25, 0.23, 0.28, 0.22, 0.25]
    tops = [0.1, 0.12, 0.105, 0.12, 0.095]
    for k, (x, R, top) in enumerate(zip(xs, Rs, tops)):
        st = flat_stone("stone", R, top, 20 + k, ex=rnd.uniform(0.75, 0.9))
        y = 0.2 * (x / 1.04) ** 2 - 0.1
        xform(st, Matrix.Translation((x + rnd.uniform(-0.03, 0.03), y, 0)) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z') @
              Matrix.Rotation(rnd.uniform(-0.04, 0.04), 4, 'X'))
        o = Vector((k * 7.0, 1.0, 0))
        tt = rnd.uniform(0.9, 1.04)
        st["tint"] = [tt * stone_tint(v.co + Vector((0, 0, 0.1)), o) for v in st.data.vertices]
        parts.append(st)
        if k in (1, 3):   # a thin rim of moss creeping onto a couple of the stones
            cx, cy = x, y
            mo, _ = moss_cushions(st, rnd, 8, r=(0.05, 0.075), nz=0.75, flat=0.3, target=150, min_d=0.04, patches=1,
                                  patch_r=0.16, pred=lambda c, n, cx=cx, cy=cy, R=R: math.hypot(c.x - cx, c.y - cy) > 0.45 * R)
            if mo:
                parts.append(mo)

    # tufts, little flowers and pebbles between the stones
    for x, y in ((-0.78, 0.18), (-0.25, -0.24), (0.3, 0.2), (0.8, -0.18), (-1.3, -0.1), (1.32, 0.2)):
        parts += tuft((x, y, 0), rnd, n=rnd.randint(5, 7), h=rnd.uniform(0.12, 0.2))
    for x, y, pm in ((-0.74, -0.18, "petal_white"), (0.28, -0.22, "petal_white"), (0.78, 0.2, "petal_pink"),
                     (-0.2, 0.24, "petal_white"), (1.1, -0.26, "petal_yellow")):
        parts += flower((x, y, 0), rnd.uniform(0.08, 0.13), pm, rnd, R=0.04, leafy=0.0)
    for x, y in ((-0.3, 0.2), (0.75, -0.3), (-1.25, 0.2)):
        parts.append(pebble((x, y, -0.01), rnd.uniform(0.04, 0.06), rnd))
    return assemble("stepping_stones", parts, dist=0.3)


# ---------------------------------------------------------------- 7. windmill
TOWER_H = 3.0
HUB = Vector((0.0, -1.06, 3.36))   # windmill_blades pivot (Blender coords; glTF: (0, 3.36, 1.06))
COURSE = 0.3                       # stone course height
NBLOCK = 9                         # blocks per course


def tower_r(z):
    """Tower radius: a little flare at the foot, gentle taper up."""
    return 0.9 - 0.18 * (z / TOWER_H) + 0.08 * (1 - smoothstep(0.0, 0.35, z))


def block_of(z, phi):
    c = int(math.floor(z / COURSE))
    u = (phi / TAU) * NBLOCK + 0.5 * (c % 2)
    b = int(math.floor(u))
    return c, b % NBLOCK, u - math.floor(u), z / COURSE - c


def hash01(a, b):
    return (math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1.0


def panel(name, P0, U, V, nu, nv, thick, bdir, billow, mat_):
    """A thin double-sided cloth/board patch P0 + U*u + V*v, billowing along bdir."""
    bdir = Vector(bdir)
    nrm = U.cross(V).normalized()
    bm = bmesh.new()
    F, B = {}, {}
    for i in range(nu + 1):
        for j in range(nv + 1):
            u, v = i / nu, j / nv
            q = P0 + U * u + V * v + bdir * billow * math.sin(math.pi * u) * math.sin(math.pi * v)
            F[i, j] = bm.verts.new(q - nrm * thick)
            B[i, j] = bm.verts.new(q + nrm * thick)
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((F[i, j], F[i + 1, j], F[i + 1, j + 1], F[i, j + 1]))
            bm.faces.new((B[i, j + 1], B[i + 1, j + 1], B[i + 1, j], B[i, j]))
    border = [(i, 0) for i in range(nu)] + [(nu, j) for j in range(nv)] + \
             [(i, nv) for i in range(nu, 0, -1)] + [(0, j) for j in range(nv, 0, -1)]
    for k in range(len(border)):
        a, b = border[k], border[(k + 1) % len(border)]
        bm.faces.new((F[a], B[a], B[b], F[b]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def build_windmill_body():
    rnd = random.Random(71)
    parts = []
    # the stone tower: pillowy ashlar blocks in staggered courses (displaced lathe)
    rings = int(TOWER_H / COURSE) * 3
    prof = [(0.0, -0.05), (tower_r(0) + 0.02, -0.05)]
    for i in range(rings + 1):
        z = TOWER_H * i / rings
        prof.append((tower_r(z), z))
    prof.append((0.0, TOWER_H))

    def ashlar(rr, zz, phi):
        if zz < -0.01 or rr < 0.2:
            return (rr, zz)
        c, b, u, v = block_of(min(zz, TOWER_H - 1e-4), phi)
        pil = (math.sin(math.pi * u) ** 0.4) * (math.sin(math.pi * min(v, 1.0)) ** 0.4)
        bulge = 0.018 * (hash01(c, b) - 0.5)
        return (rr * (1 + 0.04 * (pil - 0.7)) + bulge * pil, zz)
    tower = lathe("tower", prof, seg=NBLOCK * 4, mat=mat("stone"), radial_fn=ashlar)
    me = tower.data
    # the doorway and window: press the wall back into flat recesses
    DW, DH = 0.62, 1.0
    WZ, WW, WH, WA = 1.95, 0.32, 0.42, math.radians(-90 + 32)
    y_door = -(tower_r(0.5) - 0.07)
    for v in me.vertices:
        c = v.co
        if c.y < 0 and -0.06 < c.z < DH + 0.12:
            top = DH - DW / 2
            inside = abs(c.x) - DW / 2 if c.z < top else math.hypot(c.x, c.z - top) - DW / 2
            k = 1 - smoothstep(-0.02, 0.06, inside)
            if k > 0 and c.y < y_door:
                c.y = lerp(c.y, y_door, k)
    wdir = Vector((math.cos(WA), math.sin(WA), 0))
    wside = Vector((-wdir.y, wdir.x, 0))
    w_depth = tower_r(WZ) - 0.06
    for v in me.vertices:
        c = v.co
        dd = c.dot(wdir)
        if dd <= w_depth:
            continue
        lx = c.dot(wside)
        top = WZ + WH / 2 - WW / 2
        inside = abs(lx) - WW / 2 if c.z < top else math.hypot(lx, c.z - top) - WW / 2
        if c.z < WZ - WH / 2:
            inside = max(inside, (WZ - WH / 2) - c.z)
        k = 1 - smoothstep(-0.02, 0.05, inside)
        if k > 0:
            v.co -= wdir * (dd - w_depth) * k
    off = Vector((1.7, 3.3, 0))

    def tower_tint(co):
        phi = math.atan2(co.y, co.x) % TAU
        c, b, u, v = block_of(clamp(co.z, 0, TOWER_H - 1e-4), phi)
        joint = 1 - (math.sin(math.pi * u) ** 0.3) * (math.sin(math.pi * v) ** 0.3)
        k = (0.84 + 0.14 * hash01(c + 3, b + 1)) * (1 - 0.3 * joint) * (0.93 + 0.07 * noise.noise(co * 6 + off))
        return k * (0.85 + 0.15 * smoothstep(0.0, 0.5, co.z))
    tint(tower, tower_tint)
    parts.append(tower)
    # door: planks, iron straps, a ring pull, a bent stone frame round the arch and a doorstep
    outline = [(-DW / 2, 0.0), (DW / 2, 0.0)] + [(DW / 2 * math.cos(math.pi * i / 10), DH - DW / 2 + DW / 2 * math.sin(math.pi * i / 10))
                                                   for i in range(11)]
    for k in range(3):
        x0 = -DW / 2 + k * DW / 3 + 0.008
        x1 = x0 + DW / 3 - 0.016
        pl = prism("plank", [(max(x0, min(x1, px)), pz) for px, pz in outline], 0.06, mat("wood"), y=y_door + 0.01)
        tint(pl, 0.88 + 0.08 * k)
        parts.append(pl)
    for z in (0.28, 0.7):
        parts.append(rbox("strap", (DW * 0.9, 0.02, 0.05), (0, y_door - 0.03, z), mat("iron"), 0.01, seg=1))
    parts.append(H.torus("pull", 0.045, 0.01, (0.16, y_door - 0.05, 0.5), mat("iron"), rot=(0, 0, 0), seg=(8, 3)))
    arch = [Vector((DW / 2 + 0.07, y_door - 0.02, -0.02))]
    for i in range(13):
        a = math.pi * i / 12
        arch.append(Vector((math.cos(a) * (DW / 2 + 0.07), y_door - 0.03 - 0.02 * math.sin(a), DH - DW / 2 + math.sin(a) * (DW / 2 + 0.07))))
    arch.append(Vector((-DW / 2 - 0.07, y_door - 0.02, -0.02)))
    fr = sweep("doorframe", arch, 0.075, mat("stone"), sides=5, p=3.0, seg=1, caps=('flat', 'flat'), wob=0.08, wob_f=5, seed=9)
    tint(fr, lambda co: 0.95 + 0.05 * noise.noise(co * 7))
    parts.append(fr)
    step = rbox("step", (DW + 0.3, 0.34, 0.1), (0, y_door - 0.2, 0.03), mat("stone"), 0.04, seg=1, jitter=0.012, seed=5)
    tint(step, 0.85)
    parts.append(step)
    # window: glowing glass, a wooden cross, a little sill
    wc = wdir * (w_depth + 0.01) + Vector((0, 0, WZ))
    M = Matrix.Translation(wc) @ Matrix((wside, wdir, (0, 0, 1))).transposed().to_4x4()
    wout = [(-WW / 2, -WH / 2), (WW / 2, -WH / 2)] + [(WW / 2 * math.cos(math.pi * i / 8), WH / 2 - WW / 2 + WW / 2 * math.sin(math.pi * i / 8))
                                                      for i in range(9)]
    gl = prism("glass", wout, 0.03, mat("glow"))
    xform(gl, M)
    parts.append(gl)
    for (sx, sz) in ((0.024, WH), (WW, 0.024)):
        mb = rbox("mull", (sx, 0.03, sz), (0, 0.02 * -1 + 0.0, 0), mat("wood_dark"), 0.006, seg=1)
        xform(mb, M @ Matrix.Translation((0, 0.03, -0.02 if sz < 0.1 else 0)))
        parts.append(mb)
    wfr = [Vector((WW / 2 + 0.035, 0.03, -WH / 2))] + \
          [Vector((math.cos(math.pi * i / 8) * (WW / 2 + 0.035), 0.035, WH / 2 - WW / 2 + math.sin(math.pi * i / 8) * (WW / 2 + 0.035))) for i in range(9)] + \
          [Vector((-WW / 2 - 0.035, 0.03, -WH / 2))]
    wf = sweep("wframe", wfr, 0.03, mat("wood_dark"), sides=5, seg=1)
    xform(wf, M)
    parts.append(wf)
    sill = rbox("sill", (WW + 0.14, 0.14, 0.05), (0, 0.06, -WH / 2 - 0.03), mat("stone"), 0.018, seg=1)
    xform(sill, M)
    parts.append(tint(sill, 0.9))
    # the wooden cap: a curb ring, a shingled ogee roof, a finial, and the windshaft housing
    curb = lathe("curb", [(0.0, TOWER_H - 0.02), (tower_r(TOWER_H) + 0.06, TOWER_H - 0.02), (tower_r(TOWER_H) + 0.08, TOWER_H + 0.06),
                          (tower_r(TOWER_H) + 0.06, TOWER_H + 0.14), (0.0, TOWER_H + 0.14)], seg=20, mat=mat("wood_dark"))
    parts.append(tint(curb, 0.85))
    z0 = TOWER_H + 0.12
    capp = [(0.0, z0), (0.9, z0), (0.9, z0 + 0.06)]
    n = 12
    for i in range(1, n + 1):
        t = i / n
        r = 0.9 * (1 - t) ** 0.85 * (1 + 0.12 * math.sin(math.pi * t) ** 2)
        capp.append((r, z0 + 0.06 + t * 1.05))
    capp[-1] = (0.0, capp[-1][1])

    def shingles(rr, zz, phi):
        t = (zz - z0 - 0.06) / 0.105
        saw = (t - math.floor(t))
        return (rr * (1 + 0.05 * (1 - saw) * smoothstep(z0 + 0.04, z0 + 0.1, zz) * smoothstep(0.02, 0.2, rr)), zz)
    roof = lathe("caproof", capp, seg=22, mat=mat("wood_dark"), radial_fn=shingles)
    tint(roof, lambda co: (0.85 + 0.15 * hash01(int((co.z - z0) / 0.105), int((math.atan2(co.y, co.x) % TAU) / TAU * 20 + (int((co.z - z0) / 0.105) % 2) * 0.5))) *
         (0.8 + 0.2 * ((co.z - z0) / 0.105 % 1)))
    parts.append(roof)
    parts.append(lathe("finial", [(0.0, z0 + 1.08), (0.06, z0 + 1.1), (0.07, z0 + 1.16), (0.03, z0 + 1.22), (0.012, z0 + 1.32), (0.0, z0 + 1.35)],
                       seg=10, mat=mat("wood")))
    # windshaft: a stout beam out of the cap's front to the hub, with an iron collar where it leaves the roof
    shaft = sweep("shaft", [(0, -0.4, HUB.z - 0.03), (0, HUB.y + 0.06, HUB.z)], 0.1, mat("wood"), sides=10, seg=1, caps=(None, 'flat'))
    parts.append(tint(shaft, 0.85))
    parts.append(H.torus("collar", 0.11, 0.022, (0, -0.86, HUB.z - 0.012), mat("iron"), rot=(math.pi / 2, 0, 0), seg=(12, 3)))
    # ivy up the tower's side, flowers and grass round the foot
    parts += ivy_up(lambda a: tower_r(0.8) + 0.02, 0.02, 1.7, 0.2, math.radians(-150), rnd, Lr=(0.13, 0.18))
    parts += ivy_up(lambda a: tower_r(0.4) + 0.03, 0.02, 0.75, -0.1, math.radians(-25), rnd, Lr=(0.11, 0.15))
    for a in (-2.6, -1.95, -0.85, 0.6):
        r = tower_r(0) + 0.1
        parts += tuft((math.cos(a) * r, math.sin(a) * r, 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.22, 0.34))
    for a, pm in ((-2.2, "petal_pink"), (-0.55, "petal_white")):
        r = tower_r(0) + 0.16
        parts += flower((math.cos(a) * r, math.sin(a) * r, 0), rnd.uniform(0.2, 0.3), pm, rnd, leafy=0.0)
    return assemble("windmill_body", parts, rays=14, dist=0.5, strength=0.6)


def build_windmill_blades():
    """Four lattice sails round the hub; built round the origin (the pivot), sails in the XZ plane (facing -Y)."""
    parts = []
    L = 1.85
    for k in range(4):
        a = math.radians(45) + k * math.pi / 2
        d = Vector((math.cos(a), 0, math.sin(a)))
        sd = Vector((-math.sin(a), 0, math.cos(a)))  # the sail sits on this side of the stock
        yf = -0.07
        stock = sweep("stock", [d * 0.05 + Vector((0, yf + 0.02, 0)), d * L + Vector((0, yf + 0.02, 0))], [0.05, 0.036],
                      mat("wood_dark"), sides=6, p=3.2, seg=1, caps=(None, 'round'))
        parts.append(tint(stock, 0.9))
        r0, r1, w = 0.42, L - 0.05, 0.46
        for off in (0.23, w):
            bar = sweep("hemlath", [d * r0 + sd * off + Vector((0, yf, 0)), d * r1 + sd * off + Vector((0, yf, 0))], 0.02,
                        mat("wood"), sides=5, seg=1)
            parts.append(bar)
        nbar = 9
        for i in range(nbar):
            rr = r0 + (r1 - r0) * i / (nbar - 1)
            bar = sweep("sailbar", [d * rr + Vector((0, yf, 0)) - sd * 0.06, d * rr + sd * (w + 0.02) + Vector((0, yf, 0))], 0.016,
                        mat("wood"), sides=5, seg=1, caps=('round', 'round'))
            parts.append(tint(bar, 0.95))
        # canvas behind the lattice, bellying back in the wind
        cv = panel("canvas", d * (r0 + 0.02) + sd * 0.02 + Vector((0, yf + 0.035, 0)), d * (r1 - r0 - 0.08), sd * (w - 0.03), 8, 3, 0.006,
                   (0, 1, 0), 0.045, mat("sail"))
        tint(cv, lambda co: 0.92 + 0.08 * noise.noise(co * 5))
        parts.append(cv)
    hub = lathe("hub", [(0.0, 0.2), (0.1, 0.19), (0.14, 0.14), (0.15, 0.05), (0.14, -0.02), (0.0, -0.02)], seg=12, mat=mat("wood_dark"))
    xform(hub, Matrix.Rotation(math.pi / 2, 4, 'X'))   # lathe axis Z -> -Y (the cap bulges towards the front)
    parts.append(tint(hub, 0.85))
    for k in range(4):
        a = k * math.pi / 2
        parts.append(uvsphere("bolt", 0.024, (6, 3), (math.cos(a) * 0.1, -0.2, math.sin(a) * 0.1), mat=mat("iron")))
    parts.append(H.torus("band", 0.15, 0.018, (0, -0.1, 0), mat("iron"), rot=(math.pi / 2, 0, 0), seg=(16, 4)))
    return assemble("windmill_blades", parts, rays=10, dist=0.25, strength=0.4, ground=False)


# ---------------------------------------------------------------- 9. crumble_wall
WALL = [  # (z0, height, [(x0, x1), ...]) courses of blocks; gaps are where it has crumbled
    (0.0, 0.37, [(-1.1, -0.56), (-0.54, 0.03), (0.05, 0.58), (0.6, 1.1)]),
    (0.37, 0.35, [(-1.08, -0.8), (-0.78, -0.24), (-0.22, 0.3), (0.32, 0.84), (0.86, 1.1)]),
    (0.72, 0.36, [(-1.06, -0.54), (-0.52, 0.0), (0.02, 0.52), (0.54, 1.04)]),
    (1.08, 0.36, [(-1.04, -0.78), (-0.76, -0.2), (0.1, 0.62), (0.64, 0.96)]),
    (1.44, 0.36, [(-1.0, -0.47), (-0.45, -0.18), (0.3, 0.74)]),
]
CRACKED = {(0, 1), (2, 2), (3, 2), (1, 3)}


def build_crumble_wall():
    rnd = random.Random(91)
    parts = []
    D = 0.66
    for ci, (z0, hh, blocks) in enumerate(WALL):
        for bi, (x0, x1) in enumerate(blocks):
            w = x1 - x0 - 0.02
            cx = (x0 + x1) / 2
            dy = rnd.uniform(-0.03, 0.03) + (0.05 if ci == 4 and bi == 2 else 0)
            rot = (rnd.uniform(-0.03, 0.03), rnd.uniform(-0.03, 0.03) + (0.12 if ci == 4 and bi == 1 else 0), rnd.uniform(-0.04, 0.04))
            d = D * rnd.uniform(0.92, 1.0)
            if (ci, bi) in CRACKED:
                # split by a crack into two pieces with a sliver of gap
                f = rnd.uniform(0.4, 0.6)
                w1, w2 = w * f - 0.012, w * (1 - f) - 0.012
                for (ww, xx, extra) in ((w1, x0 + 0.01 + w1 / 2, (0, 0, 0.02)), (w2, x1 - 0.01 - w2 / 2, (0, 0, -0.02))):
                    b = rbox("block", (ww, d, hh - 0.02), (xx, dy, z0 + hh / 2), mat("rock"), 0.05, seg=1,
                             rot=(rot[0], rot[1] + extra[2], rot[2]), jitter=0.018, seed=ci * 10 + bi + int(xx * 10))
                    parts.append(b)
            else:
                b = rbox("block", (w, d, hh - 0.02), (cx, dy, z0 + hh / 2), mat("rock"), 0.065, seg=1, rot=rot, jitter=0.022,
                         seed=ci * 10 + bi)
                parts.append(b)
            b = parts[-1]
    # rubble fallen at the foot
    for (x, y, s) in ((0.0, -0.5, 0.26), (0.28, -0.62, 0.18), (-0.3, -0.55, 0.2), (0.52, 0.5, 0.2), (-0.15, -0.8, 0.12)):
        parts.append(rbox("rubble", (s * 1.2, s, s * 0.8), (x, y, s * 0.3), mat("rock"), 0.03, seg=1,
                          rot=(rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(0, TAU)), jitter=0.015, seed=int(x * 50 + 99)))
    off = Vector((5, 5, 0))
    for o in parts:
        tt = rnd.uniform(0.82, 1.0)
        tint(o, lambda co, tt=tt: tt * (0.9 + 0.1 * noise.noise(co * 6 + off)) * (0.8 + 0.2 * smoothstep(0.0, 0.3, co.z)))
    # moss cushions on the upper blocks, grass and little flowers along the foot
    tops = join([mesh_object("tmp", o.data.copy()) for o in parts[:len(parts) - 5]], "tmp_tops")
    mo, spots = moss_cushions(tops, rnd, 24, r=(0.08, 0.14), zmin=0.7, nz=0.6, flat=0.5, target=700, min_d=0.09,
                              patches=4, patch_r=0.3)
    bpy.data.objects.remove(tops)
    if mo:
        parts.append(mo)
    for x, y in ((-0.9, -0.42), (-0.55, -0.45), (0.35, -0.42), (0.85, -0.44), (-0.7, 0.42), (0.2, 0.45), (0.95, 0.4)):
        parts += tuft((x, y, 0), rnd, n=rnd.randint(5, 7), h=rnd.uniform(0.18, 0.28))
    for x, y in ((-0.75, -0.5), (0.62, -0.46), (0.1, -0.95)):
        parts += flower((x, y, 0), rnd.uniform(0.1, 0.16), "petal_white", rnd, R=0.045, leafy=0.0)
    return assemble("crumble_wall", parts, dist=0.4, strength=0.65)


# ---------------------------------------------------------------- 11. reeds
def build_reeds():
    rnd = random.Random(111)
    parts = []
    for i in range(24):
        a = rnd.uniform(0, TAU)
        r0 = rnd.uniform(0, 0.16)
        base = Vector((math.cos(a) * r0, math.sin(a) * r0, 0))
        d = Vector((math.cos(a), math.sin(a), 0))
        h = rnd.uniform(0.55, 1.02)
        lean = rnd.uniform(0.1, 0.4) * h
        pts = [base + Vector((0, 0, -0.02)), base + d * lean * 0.12 + Vector((0, 0, h * 0.4)),
               base + d * lean * 0.5 + Vector((0, 0, h * 0.78)), base + d * lean + Vector((0, 0, h * 0.97))]
        bl = sweep("reed", pts, [0.03, 0.026, 0.017, 0.0], mat("reed"), sides=3, seg=1, flat=0.28, up=(-d.y, d.x, 0))
        tint(bl, lambda co, h=h: 0.72 + 0.3 * smoothstep(0, h, co.z) + 0.05 * noise.noise(co * 20))
        parts.append(bl)
    for (x, y, h) in ((0.03, 0.02, 1.02), (-0.1, 0.06, 0.92), (0.1, -0.05, 0.86), (-0.02, -0.1, 0.76)):
        lean = Vector((x, y, 0)) * 0.5
        top = Vector((x, y, 0)) + lean + Vector((0, 0, h))
        parts.append(sweep("ctstem", [(x, y, -0.02), Vector((x, y, h * 0.5)) + lean * 0.3, top + Vector((0, 0, 0.14))],
                           [0.012, 0.01, 0.006], mat("reed"), sides=4, seg=1, caps=(None, 'round')))
        head = lathe("cattail", [(0.0, -0.1), (0.022, -0.095), (0.034, -0.07), (0.036, 0.0), (0.034, 0.06), (0.022, 0.085), (0.0, 0.09)],
                     seg=8, mat=mat("cattail"))
        xform(head, Matrix.Translation(top - Vector((0, 0, 0.02))) @ Vector((0, 0, 1)).rotation_difference(
            (top - Vector((x, y, h * 0.5)) - lean * 0.3).normalized()).to_matrix().to_4x4())
        tint(head, lambda co: 0.85 + 0.15 * noise.noise(co * 40))
        parts.append(head)
    # broad brook leaves and a couple of flowers at the foot
    for k in range(9):
        a = TAU * k / 9 + rnd.uniform(-0.2, 0.2)
        d = Vector((math.cos(a), math.sin(a), rnd.uniform(0.5, 0.9)))
        lf = leaf("bleaf", Vector((math.cos(a) * 0.1, math.sin(a) * 0.1, 0.02)), d, Vector((0, 0, 1)), rnd.uniform(0.2, 0.3),
                  rnd.uniform(0.08, 0.11), mat("leaf"), cup=0.4)
        parts.append(tint(lf, rnd.uniform(0.85, 1.05)))
    parts += flower((0.22, -0.12, 0), 0.34, "petal_pink", rnd, R=0.065)
    parts += flower((-0.2, -0.16, 0), 0.26, "petal_pink", rnd, R=0.06)
    parts += flower((0.06, -0.25, 0), 0.2, "petal_white", rnd, R=0.05)
    parts += lupin((-0.26, -0.04, 0), 0.5, rnd, petal="petal_pink")
    return assemble("reeds", parts, dist=0.3, strength=0.55)


# ---------------------------------------------------------------- 12. sheep
def build_sheep():
    rnd = random.Random(121)
    parts = []
    BZ = 0.5
    els = [H.ell((0, 0.02, BZ), 0.3, 0.4, 0.26)]
    # woolly clumps over the top and sides of the body
    for i in range(52):
        u = rnd.uniform(-0.35, 1.0)
        a = rnd.uniform(0, TAU)
        dvec = Vector((math.sqrt(1 - u * u) * math.cos(a), math.sqrt(1 - u * u) * math.sin(a), u))
        p_ = Vector((0, 0.02, BZ)) + Vector((dvec.x * 0.3, dvec.y * 0.4, dvec.z * 0.26))
        rr = rnd.uniform(0.08, 0.12)
        els.append({"co": tuple(p_ + dvec * 0.02), "radius": rr, "stiffness": 2.0})
    els.append({"co": (0, 0.44, BZ + 0.1), "radius": 0.1, "stiffness": 2.0})   # tail puff
    body = mesh_object("wool", metaball_mesh("wool", els, resolution=0.02, threshold=0.6))
    body = soften(body, voxel=0.018, smooth_iters=2, smooth_factor=0.5, target_faces=1500)
    body.data.materials.append(mat("wool"))
    tint(body, lambda co: 0.9 + 0.1 * noise.noise(co * 12))
    parts.append(body)
    # the dark face: a rounded head with a softer muzzle, tilted a little down
    hc = Vector((0, -0.44, BZ + 0.14))
    hels = [H.ell(tuple(hc), 0.12, 0.13, 0.13), H.ell(tuple(hc + Vector((0, -0.09, -0.06))), 0.085, 0.1, 0.085)]
    head = mesh_object("head", metaball_mesh("head", hels, resolution=0.012))
    head = soften(head, voxel=0.012, smooth_iters=2, target_faces=420)
    head.data.materials.append(mat("sheep_dark"))
    parts.append(head)
    # a woolly tuft on the brow
    tels = [{"co": tuple(hc + Vector((x, 0.02 + y, 0.11))), "radius": 0.06, "stiffness": 2.0}
            for x, y in ((0.0, 0.0), (-0.05, 0.03), (0.05, 0.03), (0.0, 0.06))]
    tuftm = mesh_object("brow", metaball_mesh("brow", tels, resolution=0.012))
    tuftm = soften(tuftm, voxel=0.012, smooth_iters=2, target_faces=200)
    tuftm.data.materials.append(mat("wool"))
    parts.append(tuftm)
    # ears sticking out sideways, drooping a little
    for s in (-1, 1):
        ear = uvsphere("ear", 1.0, (8, 5), (0, 0, 0), scale=(0.1, 0.035, 0.045), mat=mat("sheep_dark"))
        xform(ear, Matrix.Translation(hc + Vector((s * 0.15, 0.03, 0.03))) @ Matrix.Rotation(s * -0.45, 4, 'Y') @ Matrix.Rotation(s * 0.3, 4, 'Z'))
        parts.append(ear)
    # eyes: glossy dark beads with a tiny highlight
    for s in (-1, 1):
        e = hc + Vector((s * 0.068, -0.1, 0.035))
        parts.append(uvsphere("eye", 0.022, (8, 5), tuple(e), mat=mat("eye")))
        parts.append(uvsphere("glint", 0.007, (5, 3), tuple(e + Vector((s * 0.004 + 0.004, -0.017, 0.01))), mat=mat("cream")))
    # four short dark legs
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 0.14, sy * 0.2 + 0.02
            parts.append(sweep("leg", [(x, y, BZ - 0.1), (x * 1.05, y, 0.12), (x * 1.08, y, 0.04)], [0.056, 0.052, 0.058],
                               mat("sheep_dark"), sides=8, seg=2, caps=(None, 'round')))
    return assemble("sheep", parts, dist=0.3, strength=0.55)


# ---------------------------------------------------------------- 13. cottage (thatched, timber-framed)
CW, CD = 2.5, 1.6                  # wall length (X) and depth (Y)
C_PL, C_WT = 0.42, 1.65            # stone plinth top, wall top (the eaves line)
C_PITCH = math.radians(47)
C_T = 0.36                         # thatch thickness (vertical)
C_OV = (0.3, 0.28)                 # eave overhang (Y), verge overhang past the gables (X)
C_ZR = C_WT - 0.02 + C_T + (CD / 2) * math.tan(C_PITCH)   # the thatch's outer ridge height
C_DOOR = (0.3, 0.52, 1.02)         # door centre x, width, height (to the top of its arch)
CHIMNEY = (0.74, 0.22)             # the chimney stack's x, y (on the back slope)
COTTAGE_HUB = Vector((CHIMNEY[0], CHIMNEY[1], 3.52))   # top of the chimney pot (smoke rises from here)


def soft_prism_x(name, outline_yz, x0, x1, mat_, bevel=0.04, seg=2):
    """Extrude a YZ outline along X (x0 .. x1), edges softly bevelled."""
    ob = prism(name, outline_yz, x1 - x0, mat_, y=(x0 + x1) / 2)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for v in bm.verts:
        v.co = Vector((v.co.y, v.co.x, v.co.z))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5, clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def beam(name, p0, p1, w, m="wood_dark", seed=0):
    """A hand-hewn timber between two points (rounded square section, a little wobbly)."""
    b = sweep(name, [p0, p1], w, mat(m), sides=8, p=3.4, seg=1, caps=('flat', 'flat'), wob=0.07, wob_f=3.0, seed=seed)
    return tint(b, lambda co: 0.86 + 0.1 * noise.noise(co * 6 + Vector((seed, 0, 0))))


def cottage_window(name, w, h, M, glows, box=False, rnd=None):
    """A square-paned window facing -Y (centre at the origin, wall face at y = 0), moved by M:
    wooden frame, cross mullions and sill on the house; the glowing glass goes into `glows`."""
    wood, dark = mat("wood"), mat("wood_dark")
    parts = []
    glass = rbox(name + "_g", (w, 0.03, h), (0, -0.012, 0), mat("window_glow"), 0.01, seg=1)
    fw = 0.065
    for sx in (-1, 1):
        parts.append(rbox(name + "_fs", (fw, 0.07, h + 2 * fw), (sx * (w / 2 + fw / 2 - 0.01), -0.03, 0), wood, 0.018, seg=1,
                          jitter=0.004, seed=3))
    parts.append(rbox(name + "_ft", (w + 2 * fw + 0.04, 0.08, fw + 0.01), (0, -0.035, h / 2 + fw / 2 - 0.01), wood, 0.02, seg=1,
                      jitter=0.004, seed=4))
    parts.append(rbox(name + "_m1", (w, 0.035, 0.03), (0, -0.03, 0), dark, 0.0))
    parts.append(rbox(name + "_m2", (0.03, 0.035, h), (0, -0.03, 0), dark, 0.0))
    parts.append(tint(rbox(name + "_sill", (w + 0.2, 0.15, 0.055), (0, -0.06, -h / 2 - 0.04), wood, 0.02, seg=1, jitter=0.004, seed=5), 0.95))
    if box:   # a window box of flowers under the sill
        bz = -h / 2 - 0.15
        parts.append(tint(rbox(name + "_box", (w + 0.12, 0.16, 0.14), (0, -0.12, bz), mat("honey_wood"), 0.022, seg=1, jitter=0.005, seed=6),
                          lambda co: 0.88 + 0.1 * noise.noise(Vector((co.x * 2, co.y * 2, co.z * 30)))))
        n = 6
        for k in range(n):
            x = -w / 2 + (k + 0.5) * w / n + rnd.uniform(-0.02, 0.02)
            top = Vector((x, -0.12 + rnd.uniform(-0.03, 0.03), bz + 0.1 + rnd.uniform(0.0, 0.05)))
            pm = ("petal_pink", "petal_white", "petal_lilac", "petal_pink", "petal_yellow", "petal_white")[k]
            R = rnd.uniform(0.045, 0.06)
            up = Vector((rnd.uniform(-0.3, 0.3), -0.5, 1.0)).normalized()
            parts.append(tint(blossom(name + "_bl", top, up, R, mat(pm), seg=12), rnd.uniform(0.94, 1.05)))
            parts.append(uvsphere(name + "_ht", R * 0.34, (5, 3), tuple(top + up * R * 0.14), mat=mat("petal_yellow")))
            for s in (-1, 1):
                d = Vector((s * 0.7, -0.6, 0.3))
                parts.append(tint(leaf(name + "_lf", top - Vector((0, 0, 0.05)), d, Vector((0, 0, 1)), 0.11, 0.055, mat("leaf")),
                                  rnd.uniform(0.85, 1.0)))
    for o in parts + [glass]:
        xform(o, M)
    glows.append(glass)
    return parts


def thatch_roof(rnd):
    """The thick, shaggy thatch: a soft slab over the ridge with layered courses and a drooping eave."""
    t = math.tan(C_PITCH)
    Ye, Xe = CD / 2 + C_OV[0], CW / 2 + C_OV[1]
    zr = C_ZR
    ze = zr - Ye * t
    out = [(-Ye, ze), (0.0, zr), (Ye, ze), (Ye - 0.05, ze - C_T - 0.08), (0.0, zr - C_T), (-Ye + 0.05, ze - C_T - 0.08)]
    roof = soft_prism_x("thatch", out, -Xe, Xe, mat("thatch"), bevel=0)
    for v in roof.data.vertices:   # half-hipped: the gable ends lean in toward the ridge
        k = smoothstep(ze - C_T, zr, v.co.z)
        v.co.x *= 1 - 0.11 * k
    soften(roof, voxel=0.035, smooth_iters=4, smooth_factor=0.5)
    off = Vector((rnd.uniform(0, 30), rnd.uniform(0, 30), 0))
    me = roof.data
    course, bw = 0.22, 0.26   # course height, bundle width

    def lay(c):
        """(course fraction 0 at its top .. 1 at its tufted lower edge, bundle bulge 0..1) at a point on the thatch."""
        z = c.z + 0.035 * math.sin(c.x * 11 + c.y * 2)   # wavy course edges
        ph = (zr + 0.06 - z) / course
        row = math.floor(ph)
        u = c.x / bw + 0.5 * (row % 2) + 0.15 * noise.noise(Vector((row * 1.7, 0.3, 0)) + off)
        bun = math.sin(math.pi * (u - math.floor(u))) ** 0.6
        return ph - row, bun

    def straw(c):   # streaks running down the slope (fine along X, long along the fall line)
        return noise.noise(Vector((c.x * 6.5, c.y * 1.2, c.z * 1.2)) + off)
    for v in me.vertices:
        n = v.normal.copy()
        c = v.co.copy()
        outer = smoothstep(-0.1, 0.4, n.z)
        f, bun = lay(c)
        push = (0.04 * f ** 1.4 + 0.03 * bun * f ** 0.6) * outer
        shag = 0.02 * noise.noise(c * 6 + off) + 0.012 * noise.noise(c * 19 + off) + 0.014 * straw(c) * outer
        v.co = c + n * (push + shag)
        if c.z < ze + 0.08:   # the eave droops in soft lobes
            v.co.z -= 0.05 * (0.5 + 0.5 * math.sin(c.x * 8.5 + c.y * 3)) * smoothstep(ze + 0.08, ze - 0.2, c.z)
    soften(roof, voxel=0, smooth_iters=1, smooth_factor=0.25, target_faces=3200)

    def tone(co, n):
        f, bun = lay(co)
        k = (0.74 + 0.26 * f ** 0.7) * (0.9 + 0.1 * bun) * (0.92 + 0.08 * noise.noise(co * 5 + off)) * (0.93 + 0.09 * straw(co))
        return k * (1.0 if n.z > -0.2 else 0.62)   # the underside of the overhang is in deep straw shade
    tint_n(roof, tone)
    return roof, ze


def straw_fringe(spots, rnd, L=(0.13, 0.21), w=0.05, per=2, name="fringe"):
    """A row of straw tufts on the thatch: from each (point, direction, outward) spot, a few flat blades
    fanning along the direction and bowing outward."""
    parts = []
    for p, dd, od in spots:
        p, dd, od = Vector(p), Vector(dd).normalized(), Vector(od).normalized()
        side = dd.cross(od).normalized()
        for j in range(per):
            l = rnd.uniform(*L)
            d = (dd + side * rnd.uniform(-0.3, 0.3) + od * rnd.uniform(0.05, 0.25)).normalized()
            q = p + side * ((j - (per - 1) / 2) * 0.045 + rnd.uniform(-0.015, 0.015))
            b = sweep(name, [q - d * 0.05, q + d * l * 0.45 + od * 0.025, q + d * l], [w, w * 0.8, 0.0], mat("thatch"), sides=3, seg=1,
                      flat=0.4, caps=(None, None), up=tuple(od))
            tint(b, lambda co, q=q, l=l: 0.62 + 0.3 * smoothstep(q.z - l, q.z, co.z) + 0.05 * noise.noise(co * 30))
            parts.append(b)
    return parts


def build_cottage():
    rnd = random.Random(131)
    parts, glows = [], []
    yf = -CD / 2
    dx, DW, DH = C_DOOR
    # walls: warm plaster, a house-shaped block (gables at the ends) on a stone plinth
    apex = C_ZR - C_T - 0.05
    walls = soft_prism_x("walls", [(-CD / 2, C_PL - 0.08), (CD / 2, C_PL - 0.08), (CD / 2, C_WT), (0.0, apex), (-CD / 2, C_WT)],
                         -CW / 2, CW / 2, mat("plaster"), bevel=0.035)
    off = Vector((4.0, 1.0, 0))
    tint(walls, lambda co: (1.0 + 0.05 * noise.noise(co * 2.5 + off) + 0.03 * noise.noise(co * 9 + off)) *
         (0.9 + 0.12 * smoothstep(C_PL, C_PL + 0.5, co.z)))
    parts.append(walls)
    # plinth: a core of rubble, faced with chunky pillowy stones (a gap for the door)
    core_h = C_PL
    for (x0, x1) in ((-CW / 2 - 0.05, dx - DW / 2 - 0.1), (dx + DW / 2 + 0.1, CW / 2 + 0.05)):
        parts.append(tint(rbox("pcore", (x1 - x0, 0.2, core_h), ((x0 + x1) / 2, yf + 0.04, core_h / 2), mat("rock"), 0.03, seg=1), 0.75))
    parts.append(tint(rbox("pcore", (CW + 0.1, 0.2, core_h), (0, -yf - 0.04, core_h / 2), mat("rock"), 0.03, seg=1), 0.75))
    for sx in (-1, 1):
        parts.append(tint(rbox("pcore", (0.2, CD + 0.1, core_h), (sx * (CW / 2 - 0.04), 0, core_h / 2), mat("rock"), 0.03, seg=1), 0.75))

    def stones(p0, p1, normal, skip=None, seed=0):
        p0, p1, normal = Vector(p0), Vector(p1), Vector(normal)
        L = (p1 - p0).length
        d = (p1 - p0).normalized()
        u = 0.0
        k = 0
        while u < L - 0.05:
            w = min(rnd.uniform(0.3, 0.46), L - u)
            c = p0 + d * (u + w / 2)
            u += w + 0.015
            k += 1
            if skip and skip[0] < c.x < skip[1]:
                continue
            h = C_PL * rnd.uniform(0.88, 1.06)
            st = rbox("pstone", (w - 0.02, 0.2, h), (0, 0, 0), mat("rock"), 0.075, seg=1, jitter=0.018, seed=seed * 31 + k)
            yaw = math.atan2(d.y, d.x)
            xform(st, Matrix.Translation(c + normal * 0.06 + Vector((0, 0, h / 2 - 0.03))) @ Matrix.Rotation(yaw + rnd.uniform(-0.05, 0.05), 4, 'Z')
                  @ Matrix.Rotation(rnd.uniform(-0.04, 0.04), 4, 'X'))
            o = Vector((seed * 5.0 + k, 3.0, 0))
            tt = rnd.uniform(0.82, 1.04)
            st["tint"] = [tt * stone_tint(v.co, o) for v in st.data.vertices]
            parts.append(st)
    hx, hy = CW / 2, CD / 2
    stones((-hx - 0.02, yf, 0), (hx + 0.02, yf, 0), (0, -1, 0), skip=(dx - DW / 2 - 0.05, dx + DW / 2 + 0.05), seed=1)
    stones((hx + 0.02, hy, 0), (-hx - 0.02, hy, 0), (0, 1, 0), seed=2)
    stones((-hx, hy + 0.02, 0), (-hx, -hy - 0.02, 0), (-1, 0, 0), seed=3)
    stones((hx, -hy - 0.02, 0), (hx, hy + 0.02, 0), (1, 0, 0), seed=4)
    # the timber frame: corner posts, sill beams and top plates, posts by the door, braces on the ends
    TW = 0.13
    zs, zt = C_PL + 0.05, C_WT - 0.05
    s = 0
    for sx in (-1, 1):
        for sy in (-1, 1):
            s += 1
            parts.append(beam("post", (sx * hx, sy * hy, C_PL - 0.04), (sx * hx, sy * hy, C_WT + 0.02), TW * 0.6, seed=s))
    for sy in (-1, 1):
        for z, k in ((zs, 0), (zt, 1)):
            if sy < 0 and k == 0:   # the front sill beam stops at the door
                parts.append(beam("sill", (-hx - 0.04, sy * hy, z), (dx - DW / 2 - 0.08, sy * hy, z), TW * 0.5, seed=10))
                parts.append(beam("sill", (dx + DW / 2 + 0.08, sy * hy, z), (hx + 0.04, sy * hy, z), TW * 0.5, seed=11))
            else:
                parts.append(beam("plate", (-hx - 0.06, sy * hy, z), (hx + 0.06, sy * hy, z), TW * 0.5, seed=12 + k + sy))
    for sx in (-1, 1):
        for z, k in ((zs, 0), (zt, 1)):
            parts.append(beam("plate", (sx * hx, -hy - 0.04, z), (sx * hx, hy + 0.04, z), TW * 0.5, seed=20 + k + sx))
        # a middle post and two braces on each end wall, a king post up the gable
        parts.append(beam("mid", (sx * hx, 0, zs), (sx * hx, 0, zt), TW * 0.45, seed=30 + sx))
        for sy in (-1, 1):
            parts.append(beam("brace", (sx * hx, sy * (hy - 0.06), zs + 0.05), (sx * hx, sy * 0.09, zt - 0.06), TW * 0.4, seed=33 + sy + sx))
        if sx > 0:
            parts.append(beam("king", (sx * hx, 0, zt), (sx * hx, 0, apex - 0.12), TW * 0.45, seed=36))
            for sy in (-1, 1):
                parts.append(beam("strut", (sx * hx, sy * 0.55, zt), (sx * hx, 0.0, zt + 0.5), TW * 0.36, seed=37 + sy))
    # front: posts flanking the door, a rail under the windows
    for x in (dx - DW / 2 - 0.08, dx + DW / 2 + 0.08):
        parts.append(beam("dpost", (x, yf, 0.02), (x, yf, zt), TW * 0.5, seed=40 + int(x * 10)))
    parts.append(beam("rail", (-hx, yf, 0.8), (dx - DW / 2 - 0.08, yf, 0.8), TW * 0.4, seed=43))
    parts.append(beam("rail", (dx + DW / 2 + 0.08, yf, 0.8), (hx, yf, 0.8), TW * 0.4, seed=44))
    parts.append(beam("rail", (-hx, -yf, 0.8), (hx, -yf, 0.8), TW * 0.4, seed=45))
    # windows: a wide one with a flower box and a narrow one on the front, one on the back, one up a gable, one on an end
    wz = 1.1
    parts += cottage_window("wa", 0.5, 0.44, Matrix.Translation((-0.66, yf - 0.035, wz)), glows, box=True, rnd=rnd)
    parts += cottage_window("wb", 0.26, 0.4, Matrix.Translation((0.98, yf - 0.035, wz)), glows)
    parts += cottage_window("wc", 0.46, 0.4, Matrix.Translation((-0.45, -yf + 0.035, wz)) @ Matrix.Rotation(math.pi, 4, 'Z'), glows)
    parts += cottage_window("wd", 0.3, 0.3, Matrix.Translation((-hx - 0.035, 0, 2.02)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z'), glows)
    parts += cottage_window("we", 0.24, 0.26, Matrix.Translation((hx + 0.035, -0.3, 1.12)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'), glows)
    # the round-topped door: planks, iron straps, a ring pull, a timber frame and a stone step
    ydoor = yf - 0.02
    outline = [(-DW / 2, 0.0), (DW / 2, 0.0)] + [(DW / 2 * math.cos(math.pi * i / 10), DH - DW / 2 + DW / 2 * math.sin(math.pi * i / 10))
                                                   for i in range(11)]
    for k in range(3):
        x0 = -DW / 2 + k * DW / 3 + 0.006
        x1 = x0 + DW / 3 - 0.012
        pl = prism("plank", [(dx + max(x0, min(x1, px)), pz) for px, pz in outline], 0.06, mat("honey_wood"), y=ydoor)
        tint(pl, lambda co, k=k: (0.86 + 0.07 * k) * (0.92 + 0.08 * noise.noise(Vector((co.x * 20, 0, co.z * 2)))))
        parts.append(pl)
    for z in (0.26, 0.72):
        parts.append(rbox("strap", (DW * 0.86, 0.02, 0.045), (dx, ydoor - 0.035, z), mat("iron"), 0.01, seg=1))
    parts.append(H.torus("pull", 0.04, 0.009, (dx + 0.15, ydoor - 0.05, 0.5), mat("iron"), seg=(8, 3)))
    arch = [Vector((dx + DW / 2 + 0.06, ydoor - 0.01, 0.0))]
    for i in range(13):
        a = math.pi * i / 12
        arch.append(Vector((dx + math.cos(a) * (DW / 2 + 0.06), ydoor - 0.02, DH - DW / 2 + math.sin(a) * (DW / 2 + 0.06))))
    arch.append(Vector((dx - DW / 2 - 0.06, ydoor - 0.01, 0.0)))
    parts.append(tint(sweep("doorframe", arch, 0.06, mat("wood_dark"), sides=5, p=3.0, seg=1, caps=('flat', 'flat'), wob=0.08,
                            wob_f=5, seed=9), 0.9))
    step = rbox("step", (DW + 0.34, 0.34, 0.1), (dx, yf - 0.21, 0.035), mat("rock"), 0.04, seg=1, jitter=0.012, seed=5)
    step["tint"] = [0.95 * stone_tint(v.co, Vector((2, 2, 0))) for v in step.data.vertices]
    parts.append(step)
    # a lantern on an iron bracket beside the door (its glass glows with the windows)
    bx = dx - DW / 2 - 0.27
    bz = 1.5
    parts.append(sweep("bracket", [(bx, yf + 0.01, bz), (bx, yf - 0.33, bz + 0.02)], 0.018, mat("iron"), sides=6, seg=1))
    parts.append(sweep("bracket2", [(bx, yf + 0.01, bz - 0.2), (bx, yf - 0.2, bz + 0.01)], 0.012, mat("iron"), sides=5, seg=1))
    ls = 0.55
    lz = bz + 0.02 - 0.045 * ls - 0.575 * ls
    for o in lantern_parts(Matrix.Translation((bx, yf - 0.3, lz)) @ Matrix.Scale(ls, 4), hanging=True):
        (glows if o.data.materials[0].name == "glow" else parts).append(o)
    # the thatch, a rolled ridge pinned with hazel spars, moss creeping over it
    roof, ze = thatch_roof(rnd)
    parts.append(roof)
    Xe = (CW / 2 + C_OV[1]) * 0.89
    ridge = sweep("ridge", [(-Xe, 0, C_ZR + 0.0), (-Xe * 0.4, 0.01, C_ZR + 0.03), (Xe * 0.3, -0.01, C_ZR + 0.025), (Xe, 0, C_ZR)],
                  0.15, mat("thatch"), sides=10, p=2.0, seg=3, flat=0.75, wob=0.12, wob_f=5.0, seed=13, caps=('round', 'round'))
    tint(ridge, lambda co: 0.7 + 0.1 * noise.noise(co * 7))
    parts.append(ridge)
    # thick rolled eaves, front and back
    t = math.tan(C_PITCH)
    Ye = CD / 2 + C_OV[0]
    for sy in (-1, 1):
        y = sy * (Ye - 0.1)
        z = C_ZR - (Ye - 0.1) * t - C_T * 0.55
        xs = [-Xe * 1.04, -Xe * 0.5, 0.0, Xe * 0.5, Xe * 1.04]
        roll = sweep("eave", [(x, y + sy * 0.015 * (k % 2), z - 0.012 * (k % 2)) for k, x in enumerate(xs)], 0.15, mat("thatch"),
                     sides=10, seg=2, flat=0.85, wob=0.14, wob_f=5.0, seed=14 + sy, caps=('round', 'round'))
        tint(roll, lambda co: (0.86 + 0.1 * noise.noise(Vector((co.x * 5.5, co.y, co.z)) * 1.0 + Vector((sy, 0, 0)))) *
             (0.72 + 0.28 * smoothstep(z - 0.12, z + 0.1, co.z)))
        parts.append(roll)
        # a fringe of straw hanging off the eave, and two rows of tufts on the slope above it
        down = Vector((0, sy * math.cos(C_PITCH), -math.sin(C_PITCH)))
        n_out = Vector((0, sy * math.sin(C_PITCH), math.cos(C_PITCH)))
        nx = 34
        spots = [((-Xe + 2 * Xe * (i + 0.5) / nx, y + sy * 0.11, z - 0.07), (0, sy * 0.35, -1), (0, sy, 0)) for i in range(nx)]
        parts += straw_fringe(spots, rnd, L=(0.14, 0.22), w=0.05)
        for zr_ in (ze + 0.42, ze + 0.86):
            ys = (C_ZR - zr_) / t
            spots = []
            nr = 22
            for i in range(nr):
                x = (-Xe + 2 * Xe * (i + 0.5) / nr) * 0.94 + rnd.uniform(-0.03, 0.03)
                hit, loc, nrm, _ = roof.ray_cast(Vector((x, sy * ys, 6.0)), Vector((0, 0, -1)))
                if hit and nrm.z > 0.3:
                    spots.append((loc - n_out * 0.02, down, n_out))
            parts += straw_fringe(spots, rnd, L=(0.12, 0.18), w=0.05, per=1)
        # the ridge roll's skirt
        spots = [((-Xe * 0.95 + 1.9 * Xe * (i + 0.5) / 18, sy * 0.1, C_ZR - 0.06), down, n_out) for i in range(18)]
        parts += straw_fringe(spots, rnd, L=(0.13, 0.19), w=0.05, per=1)
    # shaggy verges down the gable ends
    for sx in (-1, 1):
        for sy in (-1, 1):
            spots = []
            for i in range(7):
                yy = sy * (0.15 + (Ye - 0.25) * (i + 0.5) / 7)
                zz = C_ZR - abs(yy) * t - C_T * 0.75
                hit, loc, nrm, _ = roof.ray_cast(Vector((sx * 5.0, yy, zz)), Vector((-sx, 0, 0)))
                if hit:
                    spots.append((loc - Vector((sx * 0.03, 0, 0)), (sx * 0.3, sy * 0.3, -1), (sx, 0, 0)))
            parts += straw_fringe(spots, rnd, L=(0.12, 0.18), w=0.05, per=2)
    mo, _ = moss_cushions(roof, rnd, 16, r=(0.07, 0.12), zmin=ze + 0.1, nz=0.45, flat=0.5, target=300, min_d=0.07,
                          patches=3, patch_r=0.28, pred=lambda c, n: c.y < -0.35 and abs(c.x) > 0.3)
    if mo:
        parts.append(mo)
    # the chimney: a stack of chunky stones with a cap slab and a clay pot, rising from the back slope
    cx, cy = CHIMNEY
    z = C_ZR - cy * t - 0.2
    for k in range(4):
        h = 0.23
        st = rbox("chim", (0.5 - k * 0.012, 0.46 - k * 0.01, h), (0, 0, 0), mat("rock"), 0.07, seg=1, jitter=0.02, seed=50 + k)
        xform(st, Matrix.Translation((cx + rnd.uniform(-0.015, 0.015), cy, z + h / 2)) @ Matrix.Rotation(rnd.uniform(-0.06, 0.06), 4, 'Z'))
        o = Vector((k * 3.0, 9.0, 0))
        st["tint"] = [rnd.uniform(0.9, 1.0) * stone_tint(v.co - Vector((0, 0, z)), o) for v in st.data.vertices]
        parts.append(st)
        z += h - 0.01
    parts.append(tint(rbox("chimcap", (0.6, 0.56, 0.08), (cx, cy, z + 0.03), mat("rock"), 0.03, seg=1, jitter=0.01, seed=60), 0.8))
    z += 0.07
    pot = lathe("pot", [(0.0, z), (0.12, z), (0.105, z + 0.07), (0.095, z + 0.1), (0.115, z + 0.12), (0.115, COTTAGE_HUB.z - 0.01),
                        (0.08, COTTAGE_HUB.z - 0.01), (0.07, COTTAGE_HUB.z - 0.05), (0.0, COTTAGE_HUB.z - 0.05)], seg=12, mat=mat("clay"))
    xform(pot, Matrix.Translation((cx, cy, 0)))
    tint(pot, lambda co: 0.9 if co.z < COTTAGE_HUB.z - 0.04 else 0.45)
    parts.append(pot)
    # round felt shrubs at the front corners, flowers, lupins and grass along the foot
    for (x, y, r, sd) in ((-hx - 0.12, yf - 0.1, 0.32, 1), (hx + 0.1, yf + 0.1, 0.26, 2)):
        els = [H.ell((x, y, r * 0.7), r, r * 0.9, r * 0.8)]
        for k in range(5):
            a = TAU * k / 5 + sd
            els.append(H.ell((x + math.cos(a) * r * 0.6, y + math.sin(a) * r * 0.5, r * rnd.uniform(0.6, 1.0)), r * 0.55, r * 0.55, r * 0.5))
        sh = mesh_object("shrub", metaball_mesh("shrub", els, resolution=0.03))
        sh = soften(sh, voxel=0.03, smooth_iters=2, target_faces=200)
        for v in sh.data.vertices:
            v.co.z = max(v.co.z, -0.02)
        sh.data.materials.append(mat("leaf"))
        so = Vector((sd * 7.0, 0, 0))
        tint(sh, lambda co, so=so: (0.82 + 0.25 * smoothstep(0, 0.6, co.z)) * (0.9 + 0.15 * noise.noise(co * 9 + so)))
        parts.append(sh)
        for k in range(3):
            a = rnd.uniform(-2.6, -0.5)
            c = Vector((x + math.cos(a) * r * 0.75, y + math.sin(a) * r * 0.7, r * rnd.uniform(0.75, 1.1)))
            R = rnd.uniform(0.045, 0.06)
            up = Vector((math.cos(a), math.sin(a), 1.2)).normalized()
            parts.append(blossom("sbl", c, up, R, mat("petal_white" if k % 2 else "petal_pink"), seg=10))
            parts.append(uvsphere("sht", R * 0.34, (5, 3), tuple(c + up * R * 0.14), mat=mat("petal_yellow")))
    parts += lupin((dx - DW / 2 - 0.2, yf - 0.2, 0), 0.5, rnd, petal="petal_lilac")
    parts += flower((-hx + 0.25, yf - 0.24, 0), 0.24, "petal_pink", rnd, R=0.055)
    for (x, pm) in ((dx + DW / 2 + 0.2, "petal_white"), (dx + DW / 2 + 0.42, "petal_pink"), (-0.95, "petal_yellow"),
                    (-0.35, "petal_white"), (0.72, "petal_lilac")):
        parts += flower((x + rnd.uniform(-0.04, 0.04), yf - 0.17 - rnd.uniform(0, 0.12), 0), rnd.uniform(0.16, 0.26), pm, rnd, R=0.05)
    for (x, y) in ((-0.5, yf - 0.16), (0.95, yf - 0.15), (-hx - 0.14, 0.3), (hx + 0.14, -0.2), (0.4, -yf + 0.16), (-0.9, -yf + 0.15)):
        parts += tuft((x, y, 0), rnd, n=rnd.randint(6, 8), h=rnd.uniform(0.2, 0.3))
    house = assemble("cottage", parts, rays=14, dist=0.5, strength=0.6)
    win = join(glows, "cottage_window")
    set_point_colors(win, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    return house, win


# ---------------------------------------------------------------- 14. pines
def pine(name, Ht, R0, tiers, seed, seg=18, lean=(0.0, 0.0), m="pine"):
    """A soft felt pine: stacked scalloped tiers on a short warm trunk, roots and grass at its foot."""
    rnd = random.Random(seed)
    parts = []
    rt = 0.09 + 0.02 * Ht
    lo = Ht * 0.16                     # the lowest tier's hem
    trunk = sweep("trunk", [(0, 0, -0.06), (0.01, 0, lo * 0.7), (0.0, 0.01, Ht * 0.5)], [rt, rt * 0.82, rt * 0.6], mat("bark"),
                  sides=9, seg=2, caps=('flat', 'round'), wob=0.08, wob_f=4.0, seed=seed)
    tint(trunk, lambda co: 0.8 + 0.18 * smoothstep(-0.05, lo, co.z) + 0.06 * noise.noise(Vector((co.x * 20, co.y * 20, co.z * 2))))
    parts.append(trunk)
    for k in range(4):
        a = TAU * k / 4 + rnd.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        root = sweep("root", [Vector((0, 0, lo * 0.45)) + d * rt * 0.3, d * (rt + 0.1) + Vector((0, 0, 0.06)), d * (rt + 0.24) + Vector((0, 0, -0.03))],
                     [rt * 0.45, rt * 0.3, 0.012], mat("bark"), sides=6, seg=2, caps=(None, None))
        parts.append(tint(root, 0.78))
    for k in range(tiers):
        f = k / (tiers - 1)
        z0 = lo + (Ht * 0.83 - lo) * f ** 0.95
        R = R0 * (1 - 0.7 * f)
        h = (Ht - z0) if k == tiers - 1 else min(Ht - z0, (Ht - lo) / tiers * 1.95)
        L = 6 if k == tiers - 1 else rnd.choice((7, 8, 9))
        ph = rnd.uniform(0, TAU)
        off = Vector((seed * 3.1 + k * 2.3, k * 1.7, 0.0))
        # a puffy cone with a thick rolled hem (felt, not paper)
        prof = [(0.0, h), (0.14 * R, 0.86 * h), (0.46 * R, 0.62 * h), (0.76 * R, 0.36 * h), (0.94 * R, 0.14 * h), (1.01 * R, 0.065 * h),
                (1.03 * R, 0.0), (1.0 * R, -0.065 * h), (0.88 * R, -0.1 * h), (0.5 * R, -0.06 * h), (0.0, 0.1 * h)]

        def rf(rr, zz, phi, R=R, h=h, L=L, ph=ph, off=off):
            w = clamp(rr / R)
            lob = 0.5 + 0.5 * math.cos(L * phi + ph)
            nn = noise.noise(Vector((math.cos(phi) * 1.6, math.sin(phi) * 1.6, zz * 2.0)) + off)
            r2 = rr * (1 + (0.12 * lob - 0.05) * w ** 2 + 0.06 * nn * w)
            z2 = zz - 0.08 * h * lob * w ** 3 + 0.03 * h * nn * w
            return (r2, z2)
        tier = lathe("tier", prof, seg=seg, mat=mat(m), radial_fn=rf)
        xform(tier, Matrix.Translation((lean[0] * f + rnd.uniform(-0.02, 0.02), lean[1] * f + rnd.uniform(-0.02, 0.02), z0)) @
              Matrix.Rotation(rnd.uniform(-0.05, 0.05), 4, 'X') @ Matrix.Rotation(rnd.uniform(-0.05, 0.05), 4, 'Y'))
        tint(tier, lambda co, z0=z0, h=h, f=f, off=off: (0.8 + 0.28 * smoothstep(z0 - 0.08 * h, z0 + 0.8 * h, co.z)) *
             (0.92 + 0.12 * f) * (0.93 + 0.1 * noise.noise(co * 7 + off)))
        parts.append(tier)
    # grass, a pebble and a couple of fallen cones at the foot
    for k in range(3):
        a = TAU * k / 3 + rnd.uniform(-0.5, 0.5)
        r = rt + rnd.uniform(0.25, 0.4)
        parts += tuft((math.cos(a) * r, math.sin(a) * r, 0), rnd, n=rnd.randint(5, 7), h=rnd.uniform(0.18, 0.28))
    a = rnd.uniform(0, TAU)
    parts.append(pebble((math.cos(a) * (rt + 0.35), math.sin(a) * (rt + 0.35), 0), 0.08, rnd))
    for k in range(2):
        a = rnd.uniform(0, TAU)
        r = rt + rnd.uniform(0.2, 0.5)
        cone = uvsphere("cone", 1.0, (7, 4), (0, 0, 0), scale=(0.045, 0.045, 0.075), mat=mat("bark"))
        xform(cone, Matrix.Translation((math.cos(a) * r, math.sin(a) * r, 0.04)) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z') @
              Matrix.Rotation(1.4, 4, 'X'))
        parts.append(tint(cone, 0.85))
    return assemble(name, parts, rays=14, dist=0.45, strength=0.6)


def build_pine_a():
    return pine("pine_a", 3.0, 0.78, 4, 141, seg=20, lean=(0.04, 0.02))


def build_pine_b():
    return pine("pine_b", 4.2, 0.98, 5, 142, seg=18, lean=(-0.05, 0.03), m="pine_blue")


# ---------------------------------------------------------------- main
BUILDERS = [
    ("signpost_post", build_signpost_post),
    ("signpost_arrow", build_signpost_arrow),
    ("guide_arrow", build_guide_arrow),
    ("lantern_post", build_lantern_post),
    ("fence", build_fence),
    ("beehive_skep", build_beehive_skep),
    ("beehive_box", build_beehive_box),
    ("boulder_a", build_boulder_a),
    ("boulder_b", build_boulder_b),
    ("stepping_stones", build_stepping_stones),
    ("windmill_body", build_windmill_body),
    ("windmill_blades", build_windmill_blades),
    ("crumble_wall", build_crumble_wall),
    ("reeds", build_reeds),
    ("sheep", build_sheep),
    ("cottage", build_cottage),
    ("pine_a", build_pine_a),
    ("pine_b", build_pine_b),
]


PREVIEW_VIEW = {  # name: (camera direction, lift above the floor for the preview)
    "signpost_arrow": ((0.35, -1.6, 0.45), 0.4),
    "windmill_blades": ((0.25, -1.8, 0.2), 2.2),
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
    render_to(os.path.join(PREVIEWS, f"meadow_{name}.png"), cam)
    bpy.data.objects.remove(cam)
    for o, z in zip(show, saved):
        o.location.z = z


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
        cap = {"windmill_body": 5000, "cottage": 16000, "pine_a": 2500, "pine_b": 2500}.get(o.name, 3000)
        print("TRIS", o.name, n, "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "" if n <= cap else "OVER BUDGET %d" % cap)
    print("HUB z=%.3f  (windmill_blades pivot; Blender xyz = %.2f, %.2f, %.2f; glTF xyz = %.2f, %.2f, %.2f)" %
          (HUB.z, HUB.x, HUB.y, HUB.z, HUB.x, HUB.z, -HUB.y))
    hub = bpy.data.objects.new("windmill_hub", None)   # marker: where the game mounts windmill_blades
    hub.location = HUB
    link(hub)
    chub = bpy.data.objects.new("cottage_hub", None)   # marker: the top of the cottage's chimney pot
    chub.location = COTTAGE_HUB
    link(chub)
    if not ONLY:
        export_glb(os.path.join(ASSETS, "meadow.glb"), objs + [hub, chub])
    if "--previews" in ARGS:
        mask_preview_materials(sheen=0.0)
        preview_scene(scale=3.0, floor_color=(0.2, 0.28, 0.1))
        bpy.context.scene.view_settings.exposure = -1.0
        byname = {o.name: o for o in objs}
        for o in objs:
            if o.name.endswith("_window"):   # shown with its house
                continue
            d, lift = PREVIEW_VIEW.get(o.name, ((0.9, -1.7, 0.75), 0.0))
            show = [o] + ([byname[o.name + "_window"]] if o.name + "_window" in byname else [])
            render_single(objs, show, o.name, direction=d, lift=lift)
        if all(n in byname for n in ("cottage", "cottage_window", "pine_a", "pine_b")):
            cottage_scene(objs, byname)
        if "windmill_body" in byname and "windmill_blades" in byname:
            bl = byname["windmill_blades"]
            bl.location = HUB
            bl.rotation_euler = (0, math.radians(12), 0)
            render_single(objs, [byname["windmill_body"], bl], "windmill", direction=(0.8, -1.8, 0.45), margin=1.1, res=720)
            bl.location = (0, 0, 0)
            bl.rotation_euler = (0, 0, 0)
        if not ONLY:
            lineup(objs, byname)


def cottage_scene(objs, byname):
    """The cottage with the two pines beside it, as in the HUD mockup."""
    place = {"cottage": ((0, 0, 0), 0.0), "cottage_window": ((0, 0, 0), 0.0), "pine_b": ((3.0, 1.4, 0), 0.4),
             "pine_a": ((3.9, -0.3, 0), 1.3)}
    saved = {n: (byname[n].location.copy(), byname[n].rotation_euler.copy()) for n in place}
    for n, (loc, rz) in place.items():
        byname[n].location = loc
        byname[n].rotation_euler = (0, 0, rz)
    render_single(objs, [byname[n] for n in place], "cottage_pines", direction=(0.6, -1.8, 0.8), margin=1.05, res=900)
    for n, (loc, rot) in saved.items():
        byname[n].location = loc
        byname[n].rotation_euler = rot


def lineup(objs, byname):
    """All the parts together: tall things in a back rank, small ones in front; arrows on the signpost."""
    extra = []
    sp = byname["signpost_post"]
    for z, yaw in ((1.72, 20), (1.46, 160), (1.2, -35)):
        a = bpy.data.objects.new("arrow_copy", byname["signpost_arrow"].data)
        link(a)
        a.parent = sp
        a.location = (0, 0, z)
        a.rotation_euler = (0, 0, math.radians(yaw))
        extra.append(a)
    bl = byname["windmill_blades"]
    bl.parent = byname["windmill_body"]
    bl.location = HUB
    bl.rotation_euler = (0, math.radians(12), 0)
    back = ["crumble_wall", "lantern_post", "windmill_body", "cottage", "signpost_post", "pine_b", "pine_a", "boulder_b"]
    win = byname["cottage_window"]
    win.parent = byname["cottage"]
    front = ["fence", "beehive_skep", "guide_arrow", "sheep", "boulder_a", "beehive_box", "reeds", "stepping_stones"]
    saved = {o.name: o.location.copy() for o in objs}
    for o in objs:
        o.hide_render = False
    byname["signpost_arrow"].location = (50, 50, -50)   # (shown on the post instead)
    bpy.context.view_layer.update()

    def rank(names, y, gap):
        items = [byname[n] for n in names]
        spans = []
        for o in items:
            xs = [(o.matrix_world @ Vector(c)).x - o.location.x for c in o.bound_box]
            if o.name == "windmill_body":   # leave room for the sails
                xs += [-1.7, 1.7]
            spans.append((min(xs), max(xs)))
        total = sum(b - a for a, b in spans) + gap * (len(items) - 1)
        x = -total / 2
        for o, (a, b) in zip(items, spans):
            o.location = (x - a, y, 0)
            x += (b - a) + gap
    rank(back, 2.2, 0.55)
    rank(front, -1.2, 0.45)
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = 1800
    sc.render.resolution_y = 900
    shown = [byname[n] for n in back + front]
    cam = frame_camera(shown, direction=(0.12, -1.75, 0.62), lens=40, margin=0.88)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(os.path.join(PREVIEWS, "meadow_parts.png"), cam)
    bpy.data.objects.remove(cam)
    for a in extra:
        bpy.data.objects.remove(a)
    bl.parent = None
    win.parent = None
    for o in objs:
        o.location = saved[o.name]
    bl.rotation_euler = (0, 0, 0)


if __name__ == "__main__":
    main()
