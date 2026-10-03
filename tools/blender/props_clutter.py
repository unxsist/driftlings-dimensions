"""Homestead clutter and dense foliage -> assets/clutter.glb

The lived-in bits the mockups are full of (docs/art/ref/ui-hud-lantern-felt.png, ui-main-menu-lantern-felt.png,
world-meadow-brooks.png): barrels and crates, woodpiles, log seats, garden patches, washing lines, a well, hay, and
the lush felt shrubs, ferns, lupins and ivy curtains round the islands' rims. The game places them itself round
every level's homes, junctions and open meadow (apps/game/src/v2/world/homestead.ts).

  barrel          a honey-wood barrel with iron hoops (~0.82 tall)
  crate           a plank crate with battens (~0.56)
  crates_stack    two crates, a third on top, a burlap sack leaning on them (~1.1 tall)
  woodpile        split logs stacked between stakes (~1.6 x 0.5, ~0.75 tall)
  log_bench       a felled log seat, the top shaved flat, moss and two toadstools (~1.5 long)
  stump_axe       a stump with an axe in it, chips and a split log (~0.95 tall with the axe)
  flower_pot      a clay pot of daisies and pinks (~0.55)
  flower_pot_b    a clay pot of lupins and buttercups (~0.75)
  planter         a wooden trough of flowers on little feet (~0.95 long)
  bucket          a wooden bucket with a handle (~0.45)
  cart            a hand cart with sacks and a pumpkin (~1.7 long)
  hay_bale        one straw bale with twine (~0.85 x 0.5)
  hay_bales       three bales, two below and one across the top (~1.6 x 1.0, ~0.9 tall)
  well            a little stone well with a shingled roof, crank and bucket (~2.1 tall)
  mailbox         a wooden mailbox on a post with a coral flag (~1.25 tall)
  washing_line    two posts and a sagging rope with felt clothes pegged on (~2.8 long, ~1.75 tall)
  garden_patch    a raised bed of cabbages, pumpkins and carrot tops (~2.1 x 1.3)
  picket_fence    a cream picket segment; posts at x = -1 and +1 (tiles along X, like meadow's fence)
  bush_a/b/c      round felt shrubs (~0.75-1.0 tall): plain moss, with pink blossom, with berries and white flowers
  fern            a fern clump (~0.55 tall)
  lupins          a clump of lupins and a daisy (~0.8 tall)
  ivy_hang        an ivy curtain to drape over a rim: it lies on the ground behind the pivot (+Y, Blender), rolls
                  over the lip at y = 0 and hangs down to z = -2.4 in front (-Y); the game scales it to the drop
  ivy_short       a narrower, shorter curtain (~1.2 wide, hangs to z = -1.3) for low cliffs and walls
  urn             a cream stone urn spilling lilac and pink flowers (Cloud world, ~0.95)
  potted_shrub    a terracotta pot with a round clipped shrub (Cloud world, ~1.15)
  pick_stump      a stump with a pickaxe in it and a miner's lamp hung on a peg (Crystal world, ~1.0)
  crystal_crate   a crate brimming with glowing crystal chunks (Crystal world)

Pivots at the base centre on the ground (z = 0); parts face -Y (glTF +Z). 1 unit = one Driftling.
Colour: unlike the other kits, COLOR_0 carries the albedo (palette colour x baked AO x hand-made variation), and the
parts share three plain materials: "clutter" (matte), "clutter_leaf" (foliage) and "clutter_glow" (lamps), plus
"clutter_crystal" (crystal glow) and "clutter_wet" (the well's water). So a whole island of clutter merges into a
handful of draw calls in the game.
Run: Blender -b --factory-startup -P tools/blender/props_clutter.py -- [--previews] [--only=name,name]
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
import props_meadow as M

ARGS = args()
TAU = 2 * math.pi
ONLY = None
for _a in ARGS:
    if _a.startswith("--only="):
        ONLY = _a.split("=", 1)[1].split(",")

# ---------------------------------------------------------------- palette (albedo, baked into COLOR_0)
CPAL = {
    "c_wood": '#b98a5e', "c_wood_dark": '#8f6142', "c_wood_pale": '#ecca94', "c_honey": '#d49a58', "c_stave": '#c8894c',
    "c_bark": '#86593a', "c_iron": '#5e4c46', "c_rope": '#cfae74',
    "c_hay": '#efc65e', "c_hay_dark": '#d2a046', "c_burlap": '#e4c690', "c_soil": '#7d5134', "c_soil_dark": '#5e3a26',
    "c_cabbage": '#a8d46a', "c_cabbage_dark": '#5e9e3e', "c_pumpkin": '#f28a3a', "c_carrot": '#f49a3c',
    "c_clay": '#dc7a4e', "c_stone": '#e4d4b0', "c_stone_dark": '#bfae8c', "c_paint": '#f6ecd6', "c_shingle": '#94654a',
    "c_rose": '#f27c8c', "c_sky": '#58b2f2', "c_butter": '#ffc93c', "c_lilac": '#a57cf2', "c_cream": '#f7e4c2',
    "c_coral": '#ff6e58', "c_teal": '#3ecfc6', "c_peach": '#ffa56c', "c_pink": '#ff8cc0', "c_white": '#f7f2e6',
    "c_bush_deep": '#4a8a34', "c_bush_moss": '#5a9e34', "c_bush_sage": '#88bc48', "c_bush_lime": '#a6cc4c',
    "c_leaf_a": '#69ae3e', "c_leaf_b": '#96c852', "c_leaf_c": '#52923a', "c_leaf_d": '#b6d45a',
    "c_berry": '#e2465a', "c_ivy": '#4b8a34', "c_ivy_light": '#7cb24a', "c_vine": '#6a6a38', "c_fern": '#5ea03e',
    "c_fern_light": '#8cc054', "c_cap": '#e8604a', "c_stem": '#f3e6cf', "c_water": '#3f9cc4', "c_moss": '#6e8a45',
    "c_crystal": '#7fe8e2', "c_crystal_v": '#b48cf2',
}
# Source materials that glow (from this palette or props_meadow's) -> the kit's glowing materials.
GLOWS = {"glow": "clutter_glow", "gold_glow": "clutter_glow", "window_glow": "clutter_glow", "c_lamp": "clutter_glow",
         "c_crystal_glow": "clutter_crystal"}
WET = {"c_water": "clutter_wet"}


def cm(name):
    """A palette material (its colour ends up in COLOR_0, see bake())."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    if name == "c_lamp":
        return pbr(name, M.srgb('#ffc76a'), rough=0.35, emissive=M.srgb('#ffc76a'))
    if name == "c_crystal_glow":
        return pbr(name, M.srgb('#7fe8e2'), rough=0.3, emissive=M.srgb('#4fe0d8'))
    return pbr(name, M.srgb(CPAL[name]), rough=0.9)


def kit_mat(name):
    """The few materials the exported kit uses: plain white (the colour is in COLOR_0), or glowing."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    if name == "clutter_glow":
        return pbr(name, M.srgb('#ffc76a'), rough=0.35, emissive=M.srgb('#ffc76a'))
    if name == "clutter_crystal":
        return pbr(name, M.srgb('#7fe8e2'), rough=0.3, emissive=M.srgb('#4fe0d8'))
    if name == "clutter_wet":
        return pbr(name, (1.0, 1.0, 1.0), rough=0.25)
    if name == "clutter_leaf":
        return pbr(name, (1.0, 1.0, 1.0), rough=0.95)
    return pbr(name, (1.0, 1.0, 1.0), rough=0.9)


tint, xform, sweep, rbox, prism, leaf, blossom = M.tint, M.xform, M.sweep, M.rbox, M.prism, M.leaf, M.blossom


def bake(name, parts, rays=14, dist=0.3, strength=0.6, ground=True, leafy=False, fn=None):
    """Join parts into one object; COLOR_0 (per corner) = the part's palette colour x baked AO x tint; then
    swap the palette materials for the kit's plain ones ("clutter" / "clutter_leaf", the glowing ones)."""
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
        tints += [float(t)] * n if isinstance(t, (int, float)) else list(t)
    ob = join(parts, name)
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
    me = ob.data
    src = [m.name for m in me.materials]
    alb = [tuple(m.diffuse_color[:3]) for m in me.materials]
    attr = me.color_attributes.new("COLOR_0", 'FLOAT_COLOR', 'CORNER')
    for p in me.polygons:
        mn = src[p.material_index]
        glow = mn in GLOWS
        a = alb[p.material_index]
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            if glow:
                attr.data[li].color = (1.0, 1.0, 1.0, 1.0)
                continue
            k = ao[vi] * tints[vi] * (fn(me.vertices[vi].co, me.vertices[vi].normal) if fn else 1.0)
            attr.data[li].color = (min(1.0, a[0] * k), min(1.0, a[1] * k), min(1.0, a[2] * k), 1.0)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.find("COLOR_0")
    plain = "clutter_leaf" if leafy else "clutter"
    target = []

    def slot(n):
        t = GLOWS.get(n) or WET.get(n) or plain
        if t not in target:
            target.append(t)
        return target.index(t)
    remap = [slot(n) for n in src]
    idx = [remap[p.material_index] for p in me.polygons]
    me.materials.clear()
    for t in target:
        me.materials.append(kit_mat(t))
    for p, i in zip(me.polygons, idx):
        p.material_index = i
    return ob


# ---------------------------------------------------------------- small shared bits
def grain(axis=0, s=1.0, seed=0):
    """Wood grain streaks running along an axis (0 = X, 1 = Y, 2 = Z)."""
    off = Vector((seed * 3.3, seed * 1.7, seed * 5.1))

    def f(co):
        c = [co.x * 24, co.y * 24, co.z * 24]
        c[axis] *= 0.05
        return (0.88 + 0.1 * noise.noise(Vector(c) * s + off) + 0.05 * noise.noise(co * 9 + off))
    return f


def plank(name, size, loc, m="c_wood", rot=(0, 0, 0), seed=0, bevel=0.012, axis=None):
    ax = axis if axis is not None else max(range(3), key=lambda i: size[i])
    ob = rbox(name, size, loc, cm(m), bevel=bevel, seg=1, rot=rot, jitter=0.003, seed=seed)
    off = Vector(loc)
    g = grain(ax, seed=seed)
    tint(ob, lambda co: g(co - off))
    return ob


def tufts(spots, rnd, h=(0.16, 0.26), m="grass"):
    parts = []
    for x, y in spots:
        parts += M.tuft((x, y, 0), rnd, n=rnd.randint(5, 7), h=rnd.uniform(*h), m=m)
    return parts


def ring_loop(z, r, rr=0.014, m="c_iron", n=18, center=(0, 0)):
    pts = [Vector((center[0] + math.cos(TAU * i / n) * r, center[1] + math.sin(TAU * i / n) * r, z)) for i in range(n)]
    return sweep("hoop", pts, rr, cm(m), sides=4, seg=1, closed=True)


def mushroom(base, h, r, rnd):
    base = Vector(base)
    stem = sweep("mstem", [base + Vector((0, 0, -0.02)), base + Vector((0.005, 0, h))], [r * 0.32, r * 0.26], cm("c_stem"),
                 sides=6, seg=1, caps=(None, None))
    cap = M.lathe("mcap", [(0.0, h + r * 0.62), (r * 0.5, h + r * 0.55), (r * 0.92, h + r * 0.25), (r, h + r * 0.05),
                           (r * 0.8, h - 0.005), (0.0, h + r * 0.05)], seg=10, mat=cm("c_cap"))
    xform(cap, Matrix.Translation((base.x, base.y, base.z)))
    tint(cap, lambda co: 0.85 + 0.2 * smoothstep(h, h + r * 0.6, co.z - base.z))
    dots = []
    for k in range(3):
        a = rnd.uniform(0, TAU)
        dots.append(uvsphere("dot", r * 0.13, (5, 3), tuple(base + Vector((math.cos(a) * r * 0.55, math.sin(a) * r * 0.55,
                                                                                    h + r * 0.48))), scale=(1, 1, 0.5),
                             mat=cm("c_stem")))
    return [stem, cap] + dots


def sack(loc, rot, s=1.0, m="c_burlap", seed=0):
    """A burlap sack: a lumpy bag pinched at the neck, tied with twine, a tuft above."""
    ob = uvsphere("sack", 1.0, (12, 8), (0, 0, 0), mat=cm(m))
    off = Vector((seed * 2.1, seed * 4.3, 0))
    for v in ob.data.vertices:
        c = v.co
        t = (c.z + 1) / 2
        pinch = 1 - 0.62 * smoothstep(0.62, 0.9, t)
        c.x *= 0.24 * pinch * (1 + 0.08 * noise.noise(c * 2 + off))
        c.y *= 0.2 * pinch
        c.z = max(-0.85, c.z) * 0.22 + 0.2
        c.z += 0.02 * noise.noise(c * 6 + off)
    tint(ob, lambda co: 0.86 + 0.14 * noise.noise(Vector((co.x * 30, co.y * 30, co.z * 8)) + off))
    parts = [ob]
    parts.append(ring_loop(0.37, 0.07, 0.014, "c_rope", 12))
    top = uvsphere("sacktop", 0.08, (8, 4), (0, 0, 0.44), scale=(1.1, 1.0, 0.55), mat=cm(m))
    parts.append(tint(top, 0.9))
    M_ = Matrix.Translation(loc) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y') @ \
        Matrix.Diagonal((s, s, s, 1))
    for o in parts:
        xform(o, M_)
    return parts


def pumpkin(loc, r, rnd, ribs=8):
    def rib(rr, zz, phi):
        return (rr * (1 - 0.07 * (0.5 + 0.5 * math.cos(ribs * phi)) ** 2), zz)
    prof = [(0.0, 0.04 * r)]
    for k in range(1, 7):
        t = k / 7
        prof.append((r * math.sin(math.pi * t) * 1.05, r * 0.82 * (1 - math.cos(math.pi * t)) * 0.95 + 0.02 * r))
    prof.append((0.0, r * 1.5))
    ob = M.lathe("pumpkin", prof, seg=16, mat=cm("c_pumpkin"), radial_fn=rib)
    tint(ob, lambda co: 0.82 + 0.22 * clamp(co.z / (r * 1.5)))
    stem = sweep("pstem", [(0, 0, r * 1.45), (0.02, 0.01, r * 1.62), (0.05, 0.0, r * 1.7)], [0.028 * r / 0.2, 0.022 * r / 0.2, 0.018 * r / 0.2],
                 cm("c_cabbage_dark"), sides=5, seg=1, caps=(None, 'round'))
    parts = [ob, stem]
    a = rnd.uniform(0, TAU)
    parts.append(leaf("pleaf", (0, 0, r * 1.45), (math.cos(a), math.sin(a), 0.3), (0, 0, 1), r * 1.1, r * 0.8, cm("c_cabbage_dark"), cup=0.4))
    for o in parts:
        xform(o, Matrix.Translation(loc) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z'))
    return parts


def cabbage(loc, r, rnd):
    core = uvsphere("cab", r * 0.62, (8, 6), (0, 0, r * 0.55), mat=cm("c_cabbage"))
    tint(core, 1.05)
    parts = [core]
    for k in range(7):
        a = TAU * k / 7 + rnd.uniform(-0.2, 0.2)
        d = Vector((math.cos(a), math.sin(a), 0.0))
        lf = leaf("cleaf", (0, 0, 0.03), (d.x, d.y, 0.85 if k % 2 else 0.55), (d.x * 0.6, d.y * 0.6, -1), r * 1.25, r * 1.1,
                  cm("c_cabbage_dark" if k % 3 == 0 else "c_cabbage"), cup=0.55)
        tint(lf, rnd.uniform(0.85, 1.05))
        parts.append(lf)
    for o in parts:
        xform(o, Matrix.Translation(loc))
    return parts


def round_leaf(name, base, d, n, L, W, mat_, cup=0.3):
    """A broad, rounded leaf with a little tip (an ovate felt leaf, 16 tris) lying along d, facing n."""
    d = Vector(d).normalized()
    n = Vector(n)
    n = (n - d * n.dot(d)).normalized()
    sv = d.cross(n)
    base = Vector(base)
    outline = [(0.0, 0.0), (0.12, 0.62), (0.38, 0.98), (0.7, 0.86), (1.0, 0.0), (0.7, -0.86), (0.38, -0.98), (0.12, -0.62)]
    bm = bmesh.new()
    ring = [bm.verts.new(base + d * u * L + sv * v * W * 0.5 + n * cup * v * v * W * 0.5) for u, v in outline]
    top = bm.verts.new(base + d * 0.45 * L + n * W * 0.05)
    bot = bm.verts.new(base + d * 0.45 * L - n * W * 0.02)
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


def ivy_leaf(base, d, n, L, m, rnd):
    lf = round_leaf("ileaf", base, d, n, L, L * 0.95, cm(m), cup=0.25)
    return tint(lf, rnd.uniform(0.78, 1.12))


# ---------------------------------------------------------------- barrel, crate, stack
def barrel_parts(Hh=0.82, R=0.3, seed=1, lid=True):
    rnd = random.Random(seed)
    NS = 14
    shade = [rnd.uniform(0.84, 1.08) for _ in range(NS)]

    def bul(z):
        return R * (0.84 + 0.16 * math.sin(math.pi * clamp(z / Hh)))
    prof = [(0.0, 0.0), (bul(0) * 0.97, 0.0)]
    for k in range(0, 9):
        z = Hh * k / 8
        prof.append((bul(z), z))
    prof += [(bul(Hh) * 0.9, Hh + 0.005), (bul(Hh) * 0.86, Hh - 0.035), (0.0, Hh - 0.035)]

    def grooves(rr, zz, phi):
        ph = (phi / TAU * NS) % 1
        g = 1 - 0.03 * max(0.0, 1 - min(ph, 1 - ph) * 6)
        return (rr * g, zz)
    b = M.lathe("barrel", prof, seg=NS * 2, mat=cm("c_stave"), radial_fn=grooves)
    M.assign_material(b, cm("c_wood_pale"), lambda c, n: c.z > Hh - 0.04 and n.z > 0.8)

    def bt(co):
        a = math.atan2(co.y, co.x) % TAU
        s = shade[int(a / TAU * NS + 0.5) % NS]
        return s * (0.9 + 0.08 * noise.noise(Vector((co.x * 4, co.y * 4, co.z * 30)) + Vector((seed, 0, 0)))) * \
            (1 - 0.15 * smoothstep(0.25, 0.0, co.z))
    tint(b, bt)
    parts = [b]
    for z in (0.1, Hh * 0.36, Hh * 0.64, Hh - 0.09):
        parts.append(ring_loop(z, bul(z) + 0.006, 0.016, "c_iron", 22))
    return parts


def build_barrel():
    rnd = random.Random(3)
    parts = barrel_parts()
    parts += tufts([(-0.3, -0.2), (0.28, -0.18), (0.05, 0.33)], rnd)
    parts += M.flower((-0.34, 0.04, 0), 0.2, "petal_white", rnd, R=0.05)
    return bake("barrel", parts, dist=0.3)


def crate_parts(S=0.56, seed=0, m="c_wood", trim="c_wood_dark"):
    rnd = random.Random(seed)
    parts = []
    core = rbox("core", (S * 0.96, S * 0.96, S * 0.96), (0, 0, S / 2), cm(m), bevel=0.015, seg=1, jitter=0.003, seed=seed)

    def ct(co):
        z = co.z / S
        seam = min(abs(z - 1 / 3), abs(z - 2 / 3))
        return (0.9 + 0.08 * noise.noise(Vector((co.x * 2 + seed, co.y * 2, co.z * 25)))) * (1 - 0.3 * max(0.0, 1 - seam * 30))
    tint(core, ct)
    parts.append(core)
    b, h = 0.075, S / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(plank("batten", (b, b, S), (sx * (h - b / 2 + 0.008), sy * (h - b / 2 + 0.008), S / 2), trim, seed=seed + sx + 3 * sy))
    for z in (b / 2 - 0.004, S - b / 2 + 0.004):
        for sy in (-1, 1):
            parts.append(plank("rail", (S - 2 * b + 0.01, b * 0.8, b), (0, sy * (h - b * 0.4 + 0.01), z), trim, seed=seed + 7))
        for sx in (-1, 1):
            parts.append(plank("rail", (b * 0.8, S - 2 * b + 0.01, b), (sx * (h - b * 0.4 + 0.01), 0, z), trim, seed=seed + 9))
    # a diagonal brace across the front and the back
    L = math.hypot(S - 2 * b, S - 2 * b)
    for sy in (-1, 1):
        parts.append(plank("brace", (L * 0.98, 0.03, b * 0.8), (0, sy * (h + 0.006), S / 2), trim, rot=(0, -sy * math.pi / 4, 0), seed=seed + 11))
    return parts


def build_crate():
    rnd = random.Random(5)
    parts = crate_parts(seed=2)
    parts += tufts([(-0.34, -0.2), (0.32, 0.12)], rnd)
    return bake("crate", parts)


def build_crates_stack():
    rnd = random.Random(6)
    parts = []
    for loc, rz, s, sd in (((-0.31, 0.02, 0), 0.06, 1.0, 1), ((0.32, -0.04, 0), -0.12, 0.95, 2), ((0.0, 0.03, 0.555), 0.35, 0.86, 3)):
        cp = crate_parts(seed=sd, m="c_wood" if sd != 2 else "c_honey")
        for o in cp:
            xform(o, Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Diagonal((s, s, s, 1)))
        parts += cp
    parts += sack((0.72, -0.26, 0), (0.0, -0.22, 0.4), 1.0, seed=1)
    parts += pumpkin((-0.55, -0.42, 0), 0.13, rnd)
    parts += tufts([(-0.75, 0.1), (0.1, -0.42), (0.6, 0.35)], rnd)
    return bake("crates_stack", parts, dist=0.35)


# ---------------------------------------------------------------- woodpile, log bench, stump
def log_piece(c, L, R, rnd, axis='X', split=False, m="c_bark"):
    """A log lying along X (or Y): bark round the sides, pale rings on the cut ends."""
    if split:
        # a split quarter: a wedge cross-section extruded along X
        a0 = rnd.uniform(0, TAU)
        outline = [(0.0, 0.0)] + [(math.cos(a0 + t * math.pi / 2) * R, math.sin(a0 + t * math.pi / 2) * R) for t in (0, 0.33, 0.66, 1.0)]
        ob = prism("split", outline, L, cm("c_wood_pale"))
        # prism extrudes along Y: turn it to run along X
        xform(ob, Matrix.Rotation(math.pi / 2, 4, 'Z'))
        M.assign_material(ob, cm(m), lambda cc, n: abs(n.x) < 0.5 and (Vector((0, cc.y, cc.z)).length > R * 0.75))
        tint(ob, lambda co: 0.85 + 0.15 * math.sin(math.hypot(co.y, co.z) * 90))
    else:
        jit = rnd.uniform(-0.01, 0.01)
        ob = sweep("log", [(-L / 2, 0, 0), (0, jit, 0.004), (L / 2, 0, 0)], [R, R * 1.02, R * 0.97], cm(m), sides=8, p=2.0, seg=1,
                   caps=('flat', 'flat'), wob=0.06, wob_f=5.0, seed=rnd.randint(0, 99))
        M.assign_material(ob, cm("c_wood_pale"), lambda cc, n: abs(n.x) > 0.8)
        tint(ob, lambda co: (0.86 + 0.16 * math.sin(math.hypot(co.y, co.z) * 95)) if abs(co.x) > L / 2 - 0.01 else
             0.82 + 0.16 * noise.noise(Vector((co.x * 3, co.y * 22, co.z * 22))))
    M_ = Matrix.Translation(c) @ (Matrix.Rotation(math.pi / 2, 4, 'Z') if axis == 'Y' else Matrix.Identity(4)) @ \
        Matrix.Rotation(rnd.uniform(0, TAU), 4, 'X')
    xform(ob, M_)
    return ob


def build_woodpile():
    """Firewood (round and split pieces) stacked between stakes under a little board roof; the pile runs along X."""
    rnd = random.Random(11)
    parts = []
    R = 0.095
    for r, n in enumerate((7, 6, 7, 5)):
        z = R + r * R * 1.74
        for k in range(n):
            yy = (k - (n - 1) / 2) * R * 2.05
            L = 0.46 + rnd.uniform(-0.05, 0.05)
            parts.append(log_piece(Vector((rnd.uniform(-0.03, 0.03), yy, z)), L, R * rnd.uniform(0.88, 1.06), rnd, split=(r * 3 + k) % 4 == 1))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(sweep("stake", [(sx * 0.15, sy * 0.76, -0.05), (sx * 0.155, sy * 0.77, 0.86)], [0.034, 0.03], cm("c_wood_dark"),
                               sides=6, seg=1, caps=(None, 'round')))
    # a little board roof, its ridge along the pile
    for sx in (-1, 1):
        rf = plank("roof", (0.42, 1.8, 0.035), (0, 0, 0), "c_wood_dark", seed=4 + sx)
        xform(rf, Matrix.Translation((sx * 0.17, 0, 0.92)) @ Matrix.Rotation(sx * 0.42, 4, 'Y'))
        parts.append(rf)
    parts.append(sweep("ridge", [(0, -0.92, 1.0), (0, 0.92, 1.0)], 0.035, cm("c_wood"), sides=6, seg=1))
    parts += tufts([(-0.35, -0.75), (0.38, 0.7), (-0.4, 0.1), (0.42, -0.3)], rnd)
    parts.append(M.pebble((0.35, 0.85, 0), 0.07, rnd))
    out = bake("woodpile", parts, dist=0.3)
    xform(out, Matrix.Rotation(math.pi / 2, 4, 'Z'))   # long along X
    return out


def build_log_bench():
    rnd = random.Random(12)
    L, R = 1.5, 0.19
    log = sweep("blog", [(-L / 2, 0, R), (0, 0.01, R + 0.008), (L / 2, 0, R)], [R, R * 1.03, R * 0.96], cm("c_bark"), sides=12, seg=3,
                caps=('flat', 'flat'), wob=0.05, wob_f=4, seed=3)
    # shave the top flat: the seat
    for v in log.data.vertices:
        if v.co.z > R + R * 0.5:
            v.co.z = R + R * 0.5 + (v.co.z - R - R * 0.5) * 0.08
    M.assign_material(log, cm("c_wood_pale"), lambda c, n: abs(n.x) > 0.8 or (n.z > 0.85 and c.z > R * 1.45))
    tint(log, lambda co: (0.86 + 0.14 * math.sin(math.hypot(co.y, co.z - R) * 95)) if abs(co.x) > L / 2 - 0.01 else
         (0.9 + 0.1 * noise.noise(Vector((co.x * 2, co.y * 30, 0)))) if co.z > R * 1.45 else
         0.8 + 0.16 * noise.noise(Vector((co.x * 3, co.y * 22, co.z * 22))))
    parts = [log]
    for sx in (-1, 1):   # chocks under the ends
        parts.append(tint(rbox("chock", (0.14, 0.34, 0.07), (sx * 0.55, 0, 0.02), cm("c_wood_dark"), 0.02, seg=1, rot=(0, 0, 0.1 * sx)), 0.9))
    moss, _ = M.moss_cushions(log, rnd, 5, r=(0.06, 0.1), zmin=R * 0.6, nz=0.3, pred=lambda c, n: c.x < -0.35 and c.z < R * 1.4)
    if moss:
        moss.data.materials.clear()
        moss.data.materials.append(cm("c_moss"))
        parts.append(moss)
    parts += mushroom((0.62, -0.24, 0), 0.13, 0.07, rnd)
    parts += mushroom((0.72, -0.15, 0), 0.09, 0.05, rnd)
    parts += tufts([(-0.6, -0.26), (0.0, -0.27), (0.45, 0.25), (-0.3, 0.27)], rnd)
    parts += M.flower((-0.2, -0.3, 0), 0.18, "petal_white", rnd, R=0.05)
    return bake("log_bench", parts, dist=0.35)


def stump(R=0.3, Hh=0.4, seed=0):
    def stump_r(rr, zz, phi):
        roots = max(0.0, math.cos(5 * phi + 0.4 + seed)) ** 3 * (1 - smoothstep(0.0, Hh * 0.55, zz))
        bark = 0.04 * math.sin(phi * 9 + 2 * noise.noise(Vector((math.cos(phi) * 2, math.sin(phi) * 2, zz * 3 + seed))))
        return (rr * (1 + 0.5 * roots + bark * (1 - smoothstep(Hh - 0.05, Hh - 0.02, zz))), zz)
    k = R / 0.3
    prof = [(0.0, -0.03), (0.34 * k, -0.03), (0.32 * k, 0.04), (0.285 * k, Hh * 0.32), (0.265 * k, Hh * 0.6), (0.262 * k, Hh * 0.8),
            (0.255 * k, Hh - 0.025), (0.24 * k, Hh - 0.006), (0.2 * k, Hh), (0.1 * k, Hh + 0.002), (0.0, Hh + 0.002)]
    st = M.lathe("stump", prof, seg=22, mat=cm("c_bark"), radial_fn=stump_r)
    M.assign_material(st, cm("c_wood_pale"), lambda c, n: c.z > Hh - 0.015 and n.z > 0.5)
    tint(st, lambda co: (0.86 + 0.14 * math.sin(math.hypot(co.x, co.y) * 75)) if co.z > Hh - 0.015 else
         0.8 + 0.16 * noise.noise(Vector((co.x * 8, co.y * 8, co.z * 2))))
    return st


def build_stump_axe():
    rnd = random.Random(13)
    Hh = 0.42
    parts = [stump(0.3, Hh, 0)]
    # the axe: the handle runs along local Z, the blade along local X (its edge at x = 0.15); tilted so the
    # handle leans up and out and the blade bites down into the top
    handle = sweep("handle", [(0, 0, 0), (0.0, 0, 0.25), (-0.025, 0, 0.5), (0.0, 0, 0.68)], [0.026, 0.024, 0.022, 0.027], cm("c_honey"),
                   sides=7, seg=2, caps=('round', 'round'))
    tint(handle, grain(2))
    head = prism("axehead", [(-0.035, -0.022), (0.05, -0.022), (0.12, -0.075), (0.15, 0.0), (0.12, 0.075), (0.05, 0.03), (-0.035, 0.03)], 0.045,
                 cm("c_iron"))
    edge = prism("edge", [(0.118, -0.07), (0.151, 0.0), (0.118, 0.07), (0.135, 0.0)], 0.047, cm("c_stone"))
    for o in (head, edge):
        xform(o, Matrix.Translation((0, 0, 0.04)))
    Mx = Matrix.Translation((0.0, 0.0, Hh - 0.01)) @ Matrix.Rotation(0.4, 4, 'Z') @ Matrix.Rotation(1.05, 4, 'Y')
    for o in (handle, head, edge):
        xform(o, Mx)
        parts.append(o)
    # chips, a split log leaning on it, grass
    for k in range(7):
        a = rnd.uniform(0, TAU)
        r = rnd.uniform(0.38, 0.62)
        parts.append(tint(rbox("chip", (rnd.uniform(0.05, 0.09), rnd.uniform(0.03, 0.05), 0.014), (math.cos(a) * r, math.sin(a) * r, 0.006),
                               cm("c_wood_pale"), 0.004, seg=1, rot=(0, 0, rnd.uniform(0, TAU))), rnd.uniform(0.85, 1.05)))
    lg = log_piece(Vector((0, 0, 0)), 0.46, 0.09, rnd, split=True)
    xform(lg, Matrix.Translation((-0.4, -0.16, 0.2)) @ Matrix.Rotation(0.4, 4, 'Z') @ Matrix.Rotation(1.15, 4, 'Y'))
    parts.append(lg)
    parts += tufts([(0.36, -0.22), (-0.2, 0.36), (0.3, 0.3)], rnd)
    return bake("stump_axe", parts, dist=0.3)


# ---------------------------------------------------------------- pots, planter, bucket
def clay_pot(r0=0.13, r1=0.19, Hh=0.26, m="c_clay"):
    prof = [(0.0, 0.0), (r0, 0.0), (r0 * 1.02, 0.02), (r1 * 0.96, Hh - 0.03), (r1 * 1.08, Hh - 0.025), (r1 * 1.1, Hh + 0.035),
            (r1 * 1.0, Hh + 0.04), (r1 * 0.95, Hh - 0.005), (0.0, Hh - 0.005)]
    pot = M.lathe("pot", prof, seg=18, mat=cm(m))
    M.assign_material(pot, cm("c_soil"), lambda c, n: n.z > 0.8 and c.z < Hh and math.hypot(c.x, c.y) < r1 * 0.94)
    tint(pot, lambda co: (0.86 + 0.14 * smoothstep(0, Hh, co.z)) * (0.94 + 0.06 * noise.noise(co * 12)))
    return pot


def build_flower_pot():
    rnd = random.Random(21)
    Hh = 0.26
    parts = [clay_pot(Hh=Hh)]
    for k in range(6):
        a = TAU * k / 6 + rnd.uniform(-0.2, 0.2)
        parts.append(leaf("pleaf", (math.cos(a) * 0.04, math.sin(a) * 0.04, Hh - 0.01), (math.cos(a), math.sin(a), 0.5), (0, 0, 1),
                          0.17, 0.08, cm("c_leaf_a" if k % 2 else "c_leaf_b"), cup=0.3))
    for k, pm in enumerate(("petal_white", "petal_pink", "petal_white", "petal_pink", "petal_yellow")):
        a = TAU * k / 5 + 0.3
        r = 0.05 if k else 0.0
        fl = M.flower((math.cos(a) * r, math.sin(a) * r, Hh - 0.01), rnd.uniform(0.18, 0.28), pm, rnd, R=0.055, lean=0.35)
        parts += fl
    return bake("flower_pot", parts, dist=0.25)


def build_flower_pot_b():
    rnd = random.Random(22)
    Hh = 0.3
    parts = [clay_pot(0.15, 0.21, Hh)]
    for k in range(3):
        a = TAU * k / 3
        parts += M.lupin((math.cos(a) * 0.07, math.sin(a) * 0.07, Hh - 0.01), rnd.uniform(0.38, 0.5), rnd,
                         petal=("petal_lilac", "petal_pink", "petal_lilac")[k])
    for k in range(3):
        a = TAU * k / 3 + 1.0
        parts += M.flower((math.cos(a) * 0.13, math.sin(a) * 0.13, Hh - 0.01), rnd.uniform(0.12, 0.18), "petal_yellow", rnd, R=0.045, lean=0.5)
    return bake("flower_pot_b", parts, dist=0.25)


def build_planter():
    rnd = random.Random(23)
    L, W, Hh = 0.95, 0.34, 0.3
    parts = []
    for sy in (-1, 1):
        parts.append(plank("side", (L, 0.04, Hh - 0.05), (0, sy * (W / 2 - 0.02), 0.06 + (Hh - 0.05) / 2), "c_honey", seed=sy + 2))
    for sx in (-1, 1):
        parts.append(plank("end", (0.04, W, Hh - 0.05), (sx * (L / 2 - 0.02), 0, 0.06 + (Hh - 0.05) / 2), "c_wood", seed=sx + 5))
        for sy in (-1, 1):
            parts.append(plank("foot", (0.06, 0.06, 0.08), (sx * (L / 2 - 0.05), sy * (W / 2 - 0.05), 0.04), "c_wood_dark", seed=7))
    parts.append(plank("rim", (L + 0.04, 0.05, 0.03), (0, -(W / 2), Hh + 0.02), "c_wood_dark", seed=8))
    parts.append(plank("rim", (L + 0.04, 0.05, 0.03), (0, W / 2, Hh + 0.02), "c_wood_dark", seed=9))
    soil = rbox("soil", (L - 0.08, W - 0.08, 0.04), (0, 0, Hh - 0.03), cm("c_soil"), 0.015, seg=1)
    parts.append(tint(soil, 0.9))
    # flowers along it, leaves between
    pals = ("petal_pink", "petal_white", "petal_yellow", "petal_lilac", "petal_pink", "petal_white", "petal_pink")
    for k, pm in enumerate(pals):
        x = -L / 2 + 0.1 + k * (L - 0.2) / (len(pals) - 1)
        parts += M.flower((x, rnd.uniform(-0.06, 0.06), Hh - 0.01), rnd.uniform(0.16, 0.26), pm, rnd, R=0.055, lean=0.3)
    for k in range(8):
        x = -L / 2 + 0.08 + k * (L - 0.16) / 7
        a = rnd.uniform(0, TAU)
        parts.append(leaf("tleaf", (x, 0, Hh - 0.01), (math.cos(a), math.sin(a), 0.6), (0, 0, 1), 0.15, 0.07,
                          cm(("c_leaf_a", "c_leaf_b", "c_leaf_c")[k % 3]), cup=0.3))
    parts += M.lupin((0.3, 0.05, Hh - 0.01), 0.42, rnd, petal="petal_lilac")
    parts += tufts([(-0.5, -0.25), (0.52, 0.22)], rnd)
    return bake("planter", parts, dist=0.25)


def bucket_parts(r0=0.14, r1=0.175, Hh=0.3, seed=0, NS=10):
    def grooves(rr, zz, phi):
        ph = (phi / TAU * NS) % 1
        return (rr * (1 - 0.03 * max(0.0, 1 - min(ph, 1 - ph) * 6)), zz)
    prof = [(0.0, 0.0), (r0, 0.0), (r0 + (r1 - r0) * 0.5, Hh * 0.5), (r1, Hh), (r1 - 0.018, Hh + 0.004), (r1 - 0.02, Hh - 0.02),
            (r0 * 0.88 + (r1 - r0) * 0.3, Hh * 0.35), (0.0, Hh * 0.35)]
    b = M.lathe("bucket", prof, seg=NS * 2, mat=cm("c_stave"), radial_fn=grooves)
    M.assign_material(b, cm("c_water"), lambda c, n: n.z > 0.8 and abs(c.z - Hh * 0.35) < 0.01)
    tint(b, lambda co: 0.86 + 0.14 * noise.noise(Vector((co.x * 4, co.y * 4, co.z * 30)) + Vector((seed, 0, 0))))
    parts = [b, ring_loop(0.05, r0 + (r1 - r0) * 0.17 + 0.005, 0.012), ring_loop(Hh - 0.05, r1 - (r1 - r0) * 0.17 + 0.006, 0.012)]
    arc = [Vector((-r1 - 0.01, 0, Hh - 0.04))] + [Vector((-math.cos(t * math.pi) * (r1 + 0.01), 0, Hh + 0.02 + math.sin(t * math.pi) * 0.17))
                                                   for t in (0.15, 0.5, 0.85)] + [Vector((r1 + 0.01, 0, Hh - 0.04))]
    parts.append(sweep("handle", arc, 0.009, cm("c_iron"), sides=4, seg=2))
    return parts


def build_bucket():
    rnd = random.Random(24)
    parts = bucket_parts()
    parts += tufts([(0.22, -0.12), (-0.2, 0.14)], rnd)
    return bake("bucket", parts, dist=0.25)


# ---------------------------------------------------------------- cart
def wheel(c, R=0.3, seed=0):
    parts = [H.torus("rim", R, 0.032, (0, 0, 0), cm("c_wood_dark"), rot=(math.pi / 2, 0, 0), seg=(20, 5)),
             H.torus("tyre", R + 0.02, 0.014, (0, 0, 0), cm("c_iron"), rot=(math.pi / 2, 0, 0), seg=(20, 4)),
             H.cyl("hub", 0.06, 0.1, (0, 0, 0), cm("c_wood"), seg=8, rot=(math.pi / 2, 0, 0))]
    for k in range(6):
        a = TAU * k / 6 + seed
        parts.append(sweep("spoke", [(math.cos(a) * 0.05, 0, math.sin(a) * 0.05), (math.cos(a) * (R - 0.02), 0, math.sin(a) * (R - 0.02))],
                           0.018, cm("c_wood"), sides=5, seg=1, caps=(None, None)))
    for o in parts:
        tint(o, 0.95)
        xform(o, Matrix.Translation(c))
    return parts


def build_cart():
    rnd = random.Random(31)
    parts = []
    R = 0.32
    bz = R + 0.06                     # the bed's underside
    tilt = math.atan2(bz - 0.42, 0.95)   # front rests on a leg
    bed = []
    bed.append(plank("bed", (1.05, 0.62, 0.05), (0, 0, bz + 0.025), "c_wood", seed=1))
    for sy in (-1, 1):
        bed.append(plank("side", (1.05, 0.04, 0.2), (0, sy * 0.31, bz + 0.15), "c_honey", seed=2 + sy))
        bed.append(plank("sidetop", (1.08, 0.06, 0.035), (0, sy * 0.31, bz + 0.26), "c_wood_dark", seed=3))
    for sx in (-1, 1):
        bed.append(plank("end", (0.04, 0.62, 0.2), (sx * 0.525, 0, bz + 0.15), "c_wood", seed=4 + sx))
    for sy in (-1, 1):   # shafts running forward to the handles
        bed.append(sweep("shaft", [(-0.5, sy * 0.25, bz - 0.02), (0.4, sy * 0.25, bz - 0.02), (0.95, sy * 0.24, bz - 0.0), (1.12, sy * 0.24, bz + 0.03)],
                         [0.032, 0.032, 0.03, 0.03], cm("c_wood_dark"), sides=6, seg=2))
    bed.append(sweep("leg", [(0.62, 0, bz - 0.03), (0.66, 0, 0.0)], [0.03, 0.03], cm("c_wood_dark"), sides=6, seg=1, caps=(None, None)))
    bed.append(sweep("legbar", [(0.62, -0.26, bz - 0.03), (0.62, 0.26, bz - 0.03)], 0.025, cm("c_wood_dark"), sides=6, seg=1))
    # load: sacks and a pumpkin
    load = sack((-0.2, -0.1, bz + 0.05), (0.15, 0.0, 0.3), 0.95, seed=2) + sack((0.18, 0.1, bz + 0.05), (-0.25, 0.15, -0.6), 0.9, m="c_cream", seed=3)
    load += pumpkin((0.28, -0.15, bz + 0.05), 0.12, rnd)
    parts += bed + load
    for sy in (-1, 1):
        parts += wheel((-0.1, sy * 0.38, R), R, seed=sy * 0.3)
    parts.append(sweep("axle", [(-0.1, -0.42, R), (-0.1, 0.42, R)], 0.025, cm("c_iron"), sides=6, seg=1))
    parts += tufts([(-0.5, -0.45), (0.9, 0.35), (0.4, -0.45)], rnd)
    out = bake("cart", parts, dist=0.35)
    return out


# ---------------------------------------------------------------- hay
def bale(c, rz=0.0, seed=0, size=(0.85, 0.48, 0.42), subdiv=1):
    sx, sy, sz = size
    ob = rbox("bale", size, (0, 0, sz / 2), cm("c_hay"), bevel=0.07, seg=2, subdiv=subdiv)
    off = Vector((seed * 5.1, seed * 2.3, 0))
    for v in ob.data.vertices:
        v.co += v.normal * (0.012 * noise.noise(Vector((v.co.x * 3, v.co.y * 14, v.co.z * 14)) + off) + 0.008 * noise.noise(v.co * 20 + off))
    tint(ob, lambda co: (0.86 + 0.12 * noise.noise(Vector((co.x * 2, co.y * 40, co.z * 40)) + off)) *
         (0.9 + 0.1 * smoothstep(0, sz, co.z)))
    parts = [ob]
    for x in (-sx * 0.26, sx * 0.26):
        pts = [Vector((x, -sy / 2 - 0.006, 0.02)), Vector((x, -sy / 2 - 0.008, sz + 0.004)), Vector((x, sy / 2 + 0.008, sz + 0.004)),
               Vector((x, sy / 2 + 0.006, 0.02))]
        parts.append(sweep("twine", pts, 0.012, cm("c_rope"), sides=4, seg=1))
    for o in parts:
        xform(o, Matrix.Translation(c) @ Matrix.Rotation(rz, 4, 'Z'))
    return parts


def straw_wisps(rnd, spots):
    parts = []
    for x, y in spots:
        parts += M.tuft((x, y, 0), rnd, n=rnd.randint(4, 6), h=rnd.uniform(0.1, 0.18), m="straw")
    return parts


def build_hay_bale():
    rnd = random.Random(41)
    parts = bale((0, 0, 0), 0.0, 1)
    parts += straw_wisps(rnd, [(-0.48, -0.2), (0.45, 0.24), (0.1, -0.3)])
    return bake("hay_bale", parts, dist=0.3)


def build_hay_bales():
    rnd = random.Random(42)
    parts = bale((-0.25, 0.0, 0), 0.06, 1, subdiv=0) + bale((0.62, 0.08, 0), -0.1, 2, subdiv=0) + bale((0.16, 0.0, 0.42), 1.45, 3, subdiv=0)
    parts += bale((-0.6, -0.62, 0), 0.5, 4, size=(0.8, 0.46, 0.4), subdiv=0)
    parts += straw_wisps(rnd, [(-0.9, 0.2), (1.0, -0.2), (0.2, -0.38), (-0.1, -0.95), (0.3, 0.35)])
    return bake("hay_bales", parts, dist=0.35)


# ---------------------------------------------------------------- well
def build_well():
    rnd = random.Random(51)
    parts = []
    R0, NB = 0.6, 9
    for course in range(2):
        z = 0.15 + course * 0.3
        for k in range(NB):
            a = TAU * (k + 0.5 * (course % 2)) / NB
            w = TAU * R0 / NB * 0.95
            st = rbox("block", (w, 0.24, 0.28), (0, 0, 0), cm("c_stone"), bevel=0.045, seg=1, jitter=0.012, seed=course * 20 + k)
            xform(st, Matrix.Translation((math.cos(a) * R0, math.sin(a) * R0, z)) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z'))
            tint(st, rnd.uniform(0.8, 1.04))
            parts.append(st)
    # the coping: one rounded ring of stone, each stone a shade of its own
    shades = [rnd.uniform(0.84, 1.05) for _ in range(NB)]
    cap = M.lathe("coping", [(0.47, 0.6), (0.46, 0.66), (0.5, 0.7), (0.7, 0.71), (0.75, 0.66), (0.74, 0.6), (0.47, 0.6)], seg=18,
                  mat=cm("c_stone_dark"), radial_fn=lambda rr, zz, phi: (rr * (1 + 0.012 * math.sin(phi * NB * 2)), zz))
    tint(cap, lambda co: shades[int((math.atan2(co.y, co.x) % TAU) / TAU * NB) % NB] * (0.92 + 0.08 * noise.noise(co * 9)))
    parts.append(cap)
    inner = M.lathe("inner", [(0.47, 0.66), (0.47, 0.42), (0.0, 0.42)], seg=16, mat=cm("c_stone_dark"))
    M.assign_material(inner, cm("c_water"), lambda c, n: n.z > 0.8)
    tint(inner, lambda co: 0.55 if co.z > 0.43 else 0.85)
    parts.append(inner)
    # posts, the roof, the crank
    PZ = 1.7
    for sx in (-1, 1):
        p = sweep("wpost", [(sx * 0.62, 0, 0.0), (sx * 0.63, 0.005, 0.9), (sx * 0.62, 0, PZ)], [0.06, 0.055, 0.052], cm("c_wood"),
                  sides=8, p=2.8, seg=2, caps=('flat', 'round'), wob=0.06, seed=sx + 3)
        tint(p, M.wood_tint)
        parts.append(p)
    pitch = 0.62
    for sy in (-1, 1):
        rf = plank("wroof", (1.62, 0.62, 0.05), (0, 0, 0), "c_shingle", seed=10 + sy)
        rf["tint"] = [t * (0.86 + 0.14 * (abs(math.sin(v.co.y * 18)) ** 0.5)) for t, v in zip(rf["tint"], rf.data.vertices)]
        xform(rf, Matrix.Translation((0, sy * 0.27, PZ + 0.2)) @ Matrix.Rotation(-sy * pitch, 4, 'X'))
        parts.append(rf)
    parts.append(sweep("wridge", [(-0.84, 0, PZ + 0.39), (0.84, 0, PZ + 0.39)], 0.045, cm("c_wood_dark"), sides=6, seg=1))
    for sx in (-1, 1):
        g = prism("gable", [(-0.45, PZ + 0.02), (0.45, PZ + 0.02), (0.0, PZ + 0.36)], 0.03, cm("c_wood_dark"))
        xform(g, Matrix.Translation((sx * 0.62, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
        parts.append(tint(g, 0.9))
    AZ = 1.22
    parts.append(sweep("axle", [(-0.66, 0, AZ), (0.78, 0, AZ)], 0.045, cm("c_wood_dark"), sides=8, seg=1))
    parts.append(sweep("crank", [(0.78, 0, AZ), (0.8, 0, AZ - 0.2), (0.92, 0, AZ - 0.2)], [0.022, 0.022, 0.026], cm("c_iron"), sides=5, seg=1))
    parts.append(M.rope_wrap((0.0, 0, AZ), (1, 0, 0), 0.06, 0.24, 4, r=0.014))
    parts.append(sweep("wrope", [(0.06, 0, AZ - 0.05), (0.06, 0, 0.98)], 0.01, cm("c_rope"), sides=4, seg=1))
    bk = bucket_parts(0.1, 0.125, 0.2, 2, NS=7)
    for o in bk:
        xform(o, Matrix.Translation((0.06, 0, 0.74)))
    parts += bk
    parts += tufts([(-0.75, -0.3), (0.7, -0.4), (0.2, -0.78), (-0.4, 0.7)], rnd)
    parts += M.flower((-0.62, -0.55, 0), 0.22, "petal_pink", rnd, R=0.055)
    parts += M.lupin((0.72, 0.5, 0), 0.5, rnd)
    return bake("well", parts, dist=0.35)


# ---------------------------------------------------------------- mailbox, washing line, garden, pickets
def build_mailbox():
    rnd = random.Random(61)
    parts = []
    PZ = 0.95
    post = sweep("mpost", [(0, 0, -0.05), (0.01, 0.0, 0.5), (0, 0, PZ)], [0.055, 0.052, 0.05], cm("c_wood"), sides=8, p=2.8, seg=2,
                 caps=('flat', 'flat'), wob=0.06, seed=2)
    tint(post, M.wood_tint)
    parts.append(post)
    parts.append(plank("shelf", (0.42, 0.24, 0.04), (0, 0, PZ + 0.02), "c_wood_dark", seed=3))
    # the box: a rounded-top tunnel along X, its door at -X
    W, Hb, L = 0.22, 0.17, 0.4
    outline = [(-W / 2, 0.0), (W / 2, 0.0)] + [(math.cos(t) * W / 2, Hb + math.sin(t) * W / 2) for t in [math.pi * k / 8 for k in range(0, 9)]]
    outline = outline[:2] + outline[2:]
    box = prism("mbox", outline, L, cm("c_honey"))
    xform(box, Matrix.Translation((0, 0, PZ + 0.04)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
    box = soft_edges(box)
    tint(box, lambda co: 0.9 + 0.1 * noise.noise(Vector((co.x * 30, co.y * 3, co.z * 3))))
    parts.append(box)
    door = prism("mdoor", outline, 0.02, cm("c_wood_dark"))
    xform(door, Matrix.Translation((-L / 2 - 0.008, 0, PZ + 0.04)) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Diagonal((1.06, 1, 1.04, 1)))
    parts.append(tint(door, 0.95))
    parts.append(uvsphere("knob", 0.018, (6, 4), (-L / 2 - 0.025, 0, PZ + 0.14), mat=cm("c_iron")))
    # the flag on the side
    parts.append(sweep("flagrod", [(0.08, W / 2 + 0.02, PZ + 0.1), (0.08, W / 2 + 0.02, PZ + 0.38)], 0.012, cm("c_iron"), sides=4, seg=1))
    fl = prism("flag", [(0.08, PZ + 0.25), (0.24, PZ + 0.27), (0.22, PZ + 0.34), (0.08, PZ + 0.38)], 0.02, cm("c_coral"), y=W / 2 + 0.02)
    parts.append(fl)
    # a cream leaf painted on the side
    for s in (-1,):
        parts.append(leaf("emb", (0.0, s * (W / 2 + 0.012), PZ + 0.12), (0.3, 0, 1), (0, s, 0), 0.12, 0.07, cm("c_cream"), cup=0.0))
    parts += M.ivy_up(lambda a: 0.055, 0.02, 0.8, 0.8, 2.0, rnd, Lr=(0.07, 0.1))
    parts += tufts([(-0.16, -0.14), (0.18, 0.1), (-0.1, 0.18)], rnd)
    parts += M.flower((0.2, -0.12, 0), 0.22, "petal_pink", rnd, R=0.05)
    parts += M.flower((-0.22, 0.02, 0), 0.18, "petal_white", rnd, R=0.05)
    return bake("mailbox", parts, dist=0.3)


def soft_edges(ob, offset=0.012):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 0.6], offset=offset, segments=1, affect='EDGES',
                    profile=0.5, clamp_overlap=True)
    bm.to_mesh(ob.data)
    bm.free()
    shade_smooth(ob)
    return ob


def garment(kind, x, z0, m, rnd):
    """A felt garment hanging from the line at (x, z0): its outline in XZ, a little thickness, gently turned."""
    if kind == "shirt":
        o = [(-0.2, 0), (-0.08, 0.0), (0.0, -0.04), (0.08, 0.0), (0.2, 0), (0.27, -0.14), (0.19, -0.18), (0.14, -0.1), (0.14, -0.42),
             (-0.14, -0.42), (-0.14, -0.1), (-0.19, -0.18), (-0.27, -0.14)]
    elif kind == "towel":
        o = [(-0.15, 0), (0.15, 0), (0.15, -0.46), (-0.15, -0.46)]
    elif kind == "dress":
        o = [(-0.1, 0), (0.1, 0), (0.12, -0.12), (0.21, -0.4), (-0.21, -0.4), (-0.12, -0.12)]
    elif kind == "sock":
        o = [(-0.04, 0), (0.04, 0), (0.04, -0.2), (0.1, -0.24), (0.1, -0.29), (-0.02, -0.29), (-0.04, -0.25)]
    else:  # pants
        o = [(-0.15, 0), (0.15, 0), (0.17, -0.42), (0.04, -0.42), (0.0, -0.15), (-0.04, -0.42), (-0.17, -0.42)]
    ob = prism("garment", [(x + a, z0 + b) for a, b in o], 0.025, cm(m))
    # stripes on the towel, a darker hem
    if kind == "towel":
        tint(ob, lambda co: 0.82 if (abs(co.z - (z0 - 0.08)) < 0.025 or abs(co.z - (z0 - 0.38)) < 0.025) else 1.0)
    else:
        tint(ob, lambda co: 0.9 + 0.1 * smoothstep(z0 - 0.4, z0, co.z))
    xform(ob, Matrix.Translation((x, 0, z0)) @ Matrix.Rotation(rnd.uniform(-0.25, 0.25), 4, 'Z') @ Matrix.Rotation(rnd.uniform(-0.08, 0.08), 4, 'Y') @
          Matrix.Translation((-x, 0, -z0)))
    pegs = []
    for dx in ((-0.12, 0.12) if kind in ("shirt", "towel", "pants", "dress") else (0.0,)):
        pegs.append(tint(rbox("peg", (0.025, 0.035, 0.075), (x + dx * (1.4 if kind == "shirt" else 1.0), 0, z0 + 0.0), cm("c_wood_pale"), 0.008, seg=1), 0.95))
    return [ob] + pegs


def build_washing_line():
    rnd = random.Random(71)
    parts = []
    X, PZ = 1.35, 1.6
    for sx in (-1, 1):
        p = sweep("lpost", [(sx * X, 0, -0.05), (sx * X + 0.01, 0, 0.8), (sx * X, 0, PZ + 0.1)], [0.05, 0.047, 0.045], cm("c_wood"), sides=8, p=2.6,
                  seg=2, caps=('flat', 'round'), wob=0.07, seed=sx + 8)
        tint(p, M.wood_tint)
        parts.append(p)
        parts.append(sweep("lbar", [(sx * X, -0.18, PZ), (sx * X, 0.18, PZ)], 0.03, cm("c_wood_dark"), sides=6, seg=1))
    sag = 0.2
    line = [Vector((-X, 0, PZ)), Vector((-X * 0.5, 0, PZ - sag * 0.78)), Vector((0, 0, PZ - sag)), Vector((X * 0.5, 0, PZ - sag * 0.78)), Vector((X, 0, PZ))]
    parts.append(sweep("line", line, 0.011, cm("c_rope"), sides=4, seg=4))

    def zat(x):
        t = x / X
        return PZ - sag * (1 - t * t)
    for kind, x, m in (("shirt", -0.88, "c_rose"), ("sock", -0.45, "c_sky"), ("sock", -0.33, "c_butter"), ("towel", 0.02, "c_sky"),
                       ("dress", 0.46, "c_lilac"), ("pants", 0.9, "c_peach")):
        parts += garment(kind, x, zat(x) + 0.005, m, rnd)
    parts += tufts([(-X - 0.15, -0.12), (X + 0.12, 0.1), (-0.3, -0.3), (0.6, 0.2)], rnd)
    parts.append(M.pebble((X - 0.2, -0.2, 0), 0.07, rnd))
    # a wicker basket at the foot of the right post
    bk = M.lathe("basket", [(0.0, 0.0), (0.18, 0.0), (0.22, 0.16), (0.235, 0.18), (0.2, 0.18), (0.17, 0.04), (0.0, 0.04)], seg=16,
                 mat=cm("c_hay_dark"), radial_fn=lambda rr, zz, phi: (rr * (1 + 0.02 * math.sin(phi * 16 + zz * 60)), zz))
    tint(bk, lambda co: 0.85 + 0.15 * abs(math.sin(co.z * 70)))
    xform(bk, Matrix.Translation((X - 0.45, -0.25, 0)))
    parts.append(bk)
    cl = prism("folded", [(-0.13, 0.0), (0.13, 0.0), (0.13, 0.06), (-0.13, 0.06)], 0.2, cm("c_cream"))
    xform(cl, Matrix.Translation((X - 0.45, -0.25, 0.12)))
    parts.append(tint(cl, 0.95))
    return bake("washing_line", parts, dist=0.35)


def build_garden_patch():
    rnd = random.Random(81)
    L, W = 2.0, 1.2
    parts = []
    soil = rbox("bed", (L - 0.1, W - 0.1, 0.16), (0, 0, 0.06), cm("c_soil"), bevel=0.04, seg=1, subdiv=2)
    for v in soil.data.vertices:
        if v.co.z > 0.1:
            v.co.z += 0.035 * math.cos(v.co.y / (W / 3) * math.pi * 2) + 0.01 * noise.noise(v.co * 8)
    tint(soil, lambda co: 0.78 + 0.25 * smoothstep(0.08, 0.17, co.z) + 0.05 * noise.noise(co * 20))
    parts.append(soil)
    for sy in (-1, 1):
        parts.append(plank("edge", (L, 0.06, 0.2), (0, sy * W / 2, 0.08), "c_wood", seed=sy + 1))
    for sx in (-1, 1):
        parts.append(plank("edge", (0.06, W, 0.2), (sx * L / 2, 0, 0.08), "c_wood_dark", seed=sx + 3))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(plank("peg", (0.07, 0.07, 0.26), (sx * L / 2, sy * W / 2, 0.11), "c_wood_dark", seed=5))
    rows = (-W / 3, 0.0, W / 3)
    for k in range(4):
        parts += cabbage((-0.72 + k * 0.48 + rnd.uniform(-0.04, 0.04), rows[0] + rnd.uniform(-0.03, 0.03), 0.14), 0.13 + rnd.uniform(-0.02, 0.02), rnd)
    for k in range(2):
        parts += pumpkin((-0.45 + k * 0.85, rows[1] + rnd.uniform(-0.05, 0.05), 0.15), 0.15 + 0.03 * k, rnd)
    parts.append(sweep("pvine", [(-0.45, rows[1], 0.17), (-0.1, rows[1] + 0.06, 0.19), (0.4, rows[1] - 0.04, 0.18)], 0.012, cm("c_cabbage_dark"), sides=4, seg=2))
    for k in range(3):
        a = rnd.uniform(0, TAU)
        parts.append(leaf("vleaf", (-0.15 + k * 0.25, rows[1], 0.17), (math.cos(a), math.sin(a), 0.4), (0, 0, 1), 0.16, 0.14, cm("c_cabbage_dark"), cup=0.4))
    for k in range(6):
        x = -0.75 + k * 0.3
        parts += M.tuft((x, rows[2], 0.13), rnd, n=5, h=0.2, m="leaf")
        parts.append(uvsphere("carrot", 0.03, (6, 3), (x, rows[2], 0.14), scale=(1, 1, 0.6), mat=cm("c_carrot")))
    parts += tufts([(-1.1, -0.5), (1.1, 0.4), (0.3, -0.7), (-0.6, 0.7)], rnd)
    # a watering can at the corner
    can = M.lathe("can", [(0.0, 0.0), (0.11, 0.0), (0.12, 0.2), (0.1, 0.22), (0.0, 0.22)], seg=12, mat=cm("c_teal"))
    parts.append(tint(can, 0.92))
    parts.append(sweep("spout", [(0.1, 0, 0.06), (0.22, 0, 0.18), (0.27, 0, 0.24)], [0.022, 0.016, 0.02], cm("c_teal"), sides=6, seg=2))
    parts.append(sweep("canhandle", [(-0.08, 0, 0.2), (0.0, 0, 0.32), (0.08, 0, 0.2)], 0.012, cm("c_teal"), sides=4, seg=2))
    for o in parts[-3:]:
        xform(o, Matrix.Translation((L / 2 + 0.25, -W / 2 - 0.1, 0)) @ Matrix.Rotation(-0.6, 4, 'Z'))
    return bake("garden_patch", parts, dist=0.3)


def build_picket_fence():
    rnd = random.Random(91)
    parts = []
    for sx in (-1, 1):
        parts.append(plank("ppost", (0.09, 0.09, 0.85), (sx * 1.0, 0, 0.4), "c_paint", seed=sx))
        parts.append(tint(M.lathe("pcap", [(0.0, 0.85), (0.06, 0.85), (0.07, 0.88), (0.0, 0.95)], seg=8, mat=cm("c_paint")), 0.95))
        xform(parts[-1], Matrix.Translation((sx * 1.0, 0, 0)))
    for z in (0.22, 0.56):
        parts.append(plank("prail", (2.0, 0.035, 0.07), (0, 0.055, z), "c_paint", seed=int(z * 10)))
    n = 9
    for k in range(n):
        x = -0.85 + k * 1.7 / (n - 1)
        h = 0.72 + 0.03 * math.sin(k * 1.7)
        pk = prism("picket", [(-0.045, 0.02), (0.045, 0.02), (0.045, h - 0.06), (0.0, h), (-0.045, h - 0.06)], 0.025, cm("c_paint"))
        xform(pk, Matrix.Translation((x, 0.0, 0)) @ Matrix.Rotation(rnd.uniform(-0.03, 0.03), 4, 'Y'))
        tint(pk, lambda co: (0.86 + 0.14 * smoothstep(0, 0.6, co.z)) * (0.95 + 0.05 * noise.noise(co * 20)))
        parts.append(pk)
    parts += tufts([(-0.6, -0.08), (0.1, -0.1), (0.62, 0.08)], rnd)
    parts += M.flower((-0.3, -0.12, 0), 0.24, "petal_pink", rnd, R=0.05)
    parts += M.flower((0.4, -0.1, 0), 0.2, "petal_yellow", rnd, R=0.05)
    return bake("picket_fence", parts, dist=0.3)


# ---------------------------------------------------------------- foliage
def surface_spots(ob, rnd, n, min_d, pred):
    cands = [(p.center.copy(), p.normal.copy()) for p in ob.data.polygons if pred(p.center, p.normal)]
    rnd.shuffle(cands)
    out = []
    for c, nn in cands:
        if all((c - q).length >= min_d for q, _ in out):
            out.append((c, nn))
        if len(out) >= n:
            break
    return out


def bush(name, seed, R=0.55, Hh=0.8, lobes=6, body="c_bush_moss", leaves=("c_leaf_a", "c_leaf_b"), nleaves=34, flowers=(), nfl=0,
         berries=0, target=320):
    rnd = random.Random(seed)
    els = [H.ell((0, 0, Hh * 0.42), R * 0.78, R * 0.78, Hh * 0.46)]
    for k in range(lobes):
        a = TAU * k / lobes + rnd.uniform(-0.35, 0.35)
        rr = R * rnd.uniform(0.42, 0.6)
        d = R * rnd.uniform(0.42, 0.58)
        z = rnd.uniform(0.28, 0.52) * Hh
        els.append(H.ell((math.cos(a) * d, math.sin(a) * d, z), rr, rr, rr * 0.88))
    els.append(H.ell((rnd.uniform(-0.08, 0.08), rnd.uniform(-0.08, 0.08), Hh * 0.68), R * 0.5, R * 0.5, R * 0.42))
    ob = mesh_object(name + "_core", metaball_mesh(name, els, resolution=0.045))
    off = Vector((seed * 3.7, seed * 1.3, 0))
    for v in ob.data.vertices:
        v.co += v.normal * (noise.noise(v.co * 4 + off) * 0.05 + noise.noise(v.co * 11 + off) * 0.02)
    soften(ob, voxel=0.035, smooth_iters=2, smooth_factor=0.5, target_faces=target)
    zs = [v.co.z for v in ob.data.vertices]
    lo = min(zs)
    for v in ob.data.vertices:
        v.co.z = max(v.co.z - lo - 0.06, -0.04)
    top = max(v.co.z for v in ob.data.vertices)
    ob.data.materials.append(cm(body))
    tint(ob, lambda co: (0.66 + 0.46 * smoothstep(-0.02, top, co.z)) * (0.88 + 0.16 * noise.noise(co * 3.5 + off)))
    parts = [ob]
    spots = surface_spots(ob, rnd, nleaves, R * 0.15, lambda c, nn: nn.z > -0.4 and c.z > 0.05)
    for k, (c, nn) in enumerate(spots):
        t = Vector((-nn.y, nn.x, 0))
        if t.length < 1e-3:
            t = Vector((1, 0, 0))
        t.normalize()
        t = Matrix.Rotation(rnd.uniform(0, TAU), 3, nn) @ t
        d = (nn * 0.6 + t * 0.75 + Vector((0, 0, 0.12))).normalized()
        face = (nn + Vector((0, 0, 0.3)) - d * (nn + Vector((0, 0, 0.3))).dot(d)).normalized()
        L = rnd.uniform(0.19, 0.26) * (R / 0.55) ** 0.6
        lf = round_leaf("bleaf", c - nn * 0.03, d, face, L, L * 0.78, cm(leaves[k % len(leaves)]), cup=0.35)
        tint(lf, (0.76 + 0.36 * smoothstep(0, top, c.z)) * rnd.uniform(0.88, 1.12))
        parts.append(lf)
    if nfl:
        for k, (c, nn) in enumerate(surface_spots(ob, rnd, nfl, R * 0.28, lambda c, nn: nn.z > 0.15 and c.z > Hh * 0.3)):
            r = rnd.uniform(0.055, 0.075)
            parts.append(tint(blossom("bfl", c + nn * 0.02, nn, r, M.mat(flowers[k % len(flowers)]), petals=5, seg=10), rnd.uniform(0.95, 1.05)))
            parts.append(uvsphere("bheart", r * 0.32, (5, 3), tuple(c + nn * (0.02 + r * 0.12)), scale=(1, 1, 0.7), mat=M.mat("petal_yellow")))
    if berries:
        for c, nn in surface_spots(ob, rnd, berries, R * 0.3, lambda c, nn: abs(nn.z) < 0.7 and c.z > Hh * 0.2):
            t = Vector((-nn.y, nn.x, 0)).normalized() if Vector((-nn.y, nn.x, 0)).length > 1e-3 else Vector((1, 0, 0))
            for j in range(3):
                q = c + nn * 0.03 + t * (j - 1) * 0.04 + Vector((0, 0, 0.03 if j == 1 else 0))
                parts.append(uvsphere("berry", 0.032, (6, 4), tuple(q), mat=cm("c_berry")))
    return bake(name, parts, rays=14, dist=0.45, strength=0.7, leafy=True)


def build_bush_a():
    return bush("bush_a", 101, R=0.6, Hh=0.85, lobes=6, body="c_bush_moss", leaves=("c_leaf_a", "c_leaf_c", "c_leaf_b"), nleaves=62)


def build_bush_b():
    return bush("bush_b", 102, R=0.52, Hh=0.78, lobes=5, body="c_bush_sage", leaves=("c_leaf_b", "c_leaf_a", "c_leaf_d"), nleaves=40,
                flowers=("petal_pink", "petal_pink", "petal_white"), nfl=13)


def build_bush_c():
    return bush("bush_c", 103, R=0.66, Hh=0.95, lobes=7, body="c_bush_deep", leaves=("c_leaf_c", "c_leaf_a", "c_leaf_c"), nleaves=40,
                flowers=("petal_white",), nfl=4, berries=4, target=260)


def frond(a, L, rnd, m="c_fern", lift=0.75):
    """One fern frond: a serrated, slightly folded ribbon arching out and down."""
    d = Vector((math.cos(a), math.sin(a), 0))
    s = Vector((-d.y, d.x, 0))
    N = 14
    rows = []
    bm = bmesh.new()
    droop = rnd.uniform(0.55, 0.8)
    for i in range(N + 1):
        t = i / N
        sp = d * (L * 0.92 * t) + Vector((0, 0, L * (lift * t - droop * t * t)))
        w = L * 0.17 * math.sin(math.pi * min(1.0, t * 1.05)) ** 0.7 * (0.6 + 0.4 * (1 if i % 2 else 0)) if 0 < i < N else 0.0
        tang = d * L * 0.92 + Vector((0, 0, L * (lift - 2 * droop * t)))
        up = tang.normalized().cross(s).normalized()
        fold = 0.25 * w
        rows.append((sp, w, up, fold))
    top, bot = [], []
    for sp, w, up, fold in rows:
        th = 0.008
        top.append([bm.verts.new(sp - s * w + up * (fold * 0.0 + th)), bm.verts.new(sp + up * (fold + th)), bm.verts.new(sp + s * w + up * th)])
        bot.append([bm.verts.new(sp - s * w - up * th), bm.verts.new(sp + up * (fold - th)), bm.verts.new(sp + s * w - up * th)])
    for i in range(N):
        for j in range(2):
            bm.faces.new((top[i][j], top[i][j + 1], top[i + 1][j + 1], top[i + 1][j]))
            bm.faces.new((bot[i][j], bot[i + 1][j], bot[i + 1][j + 1], bot[i][j + 1]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("frond")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(cm(m))
    ob = mesh_object("frond", me)
    shade_smooth(ob)
    tint(ob, lambda co: 0.68 + 0.4 * clamp(math.hypot(co.x, co.y) / L))
    return ob


def build_fern():
    rnd = random.Random(111)
    parts = []
    n = 8
    for k in range(n):
        a = TAU * k / n + rnd.uniform(-0.25, 0.25)
        parts.append(frond(a, rnd.uniform(0.55, 0.75), rnd, m="c_fern" if k % 3 else "c_fern_light", lift=rnd.uniform(0.8, 1.15)))
    for k in range(2):   # young curled fronds in the middle
        a = TAU * k / 3 + 0.5
        parts.append(frond(a, 0.32, rnd, m="c_fern_light", lift=1.6))
    return bake("fern", parts, rays=12, dist=0.35, strength=0.65, leafy=True)


def build_lupins():
    rnd = random.Random(121)
    parts = []
    for k, (x, y, h, pm) in enumerate(((-0.08, 0.02, 0.72, "petal_lilac"), (0.1, -0.05, 0.6, "petal_pink"), (0.02, 0.12, 0.5, "petal_lilac"),
                                      (-0.18, -0.12, 0.45, "petal_white"))):
        parts += M.lupin((x, y, 0), h, rnd, petal=pm)
    parts += M.flower((0.2, 0.1, 0), 0.24, "petal_white", rnd, R=0.055)
    parts += tufts([(0.18, -0.16), (-0.2, 0.15)], rnd, h=(0.2, 0.3))
    return bake("lupins", parts, rays=12, dist=0.3, leafy=True)


def ivy(name, seed, W=2.0, Lmax=2.4, strands=9, lip=0.36):
    rnd = random.Random(seed)
    parts = []
    for i in range(strands):
        x = -W / 2 + W * (i + rnd.uniform(0.2, 0.8)) / strands
        mid = 1 - abs(2 * (i + 0.5) / strands - 1)
        L = Lmax * clamp(rnd.uniform(0.3, 0.7) + 0.45 * mid, 0.25, 1.0)
        sw = rnd.uniform(-0.15, 0.15)
        pts = [Vector((x + rnd.uniform(-0.1, 0.1), lip, 0.025)), Vector((x, lip * 0.45, 0.04)), Vector((x, 0.02, 0.0)),
               Vector((x, -0.1, -0.12))]
        K = max(2, int(L / 0.35))
        for k in range(1, K + 1):
            t = k / K
            pts.append(Vector((x + sw * t + 0.05 * math.sin(t * 5 + i), -0.13 - 0.04 * t, -0.12 - (L - 0.12) * t)))
        vine = sweep("ivine", pts, [0.014] * (len(pts) - 1) + [0.005], cm("c_vine"), sides=3, seg=1, caps=(None, None))
        parts.append(vine)
        C, _ = M.catmull(pts, 3)
        acc, side = 0.0, 1
        for k in range(1, len(C) - 1):
            acc += (C[k] - C[k - 1]).length
            if acc < 0.085:
                continue
            acc = 0.0
            side = -side
            c = C[k]
            tang = (C[k + 1] - C[k - 1]).normalized()
            hanging = c.z < -0.05
            out = Vector((0, -1, 0)) if hanging else Vector((0, 0, 1))
            sv = tang.cross(out).normalized()
            d = (sv * side * 0.75 + out * 0.3 + (Vector((0, 0, -0.55)) if hanging else -tang * 0.2)).normalized()
            nrm = (out - d * out.dot(d)).normalized()
            tip = 1 - 0.4 * clamp(-c.z / max(L, 0.1))
            Ls = rnd.uniform(0.15, 0.21) * tip
            parts.append(ivy_leaf(c + out * 0.01, d, nrm, Ls, ("c_ivy", "c_ivy_light", "c_ivy")[rnd.randint(0, 2)], rnd))
    # a cushion of leaves on the lip, where the curtain grows from
    for k in range(int(W * 12)):
        x = rnd.uniform(-W / 2, W / 2)
        y = rnd.uniform(-0.02, lip * 1.1)
        a = rnd.uniform(0, TAU)
        parts.append(ivy_leaf(Vector((x, y, 0.015)), (math.cos(a), math.sin(a), 0.12), (0, 0, 1), rnd.uniform(0.16, 0.22),
                              ("c_ivy", "c_ivy_light")[k % 2], rnd))

    def shade(co, n):
        return 0.72 + 0.32 * smoothstep(-Lmax, 0.05, co.z)
    return bake(name, parts, rays=10, dist=0.25, strength=0.45, ground=False, leafy=True, fn=shade)


def build_ivy_hang():
    return ivy("ivy_hang", 131, W=2.0, Lmax=2.4, strands=8)


def build_ivy_short():
    return ivy("ivy_short", 132, W=1.2, Lmax=1.3, strands=6)


# ---------------------------------------------------------------- Cloud world: urn, potted shrub
def build_urn():
    rnd = random.Random(141)
    prof = [(0.0, 0.0), (0.24, 0.0), (0.24, 0.07), (0.17, 0.09), (0.11, 0.16), (0.1, 0.3), (0.13, 0.34), (0.26, 0.42), (0.32, 0.56),
            (0.34, 0.66), (0.37, 0.68), (0.37, 0.72), (0.3, 0.72), (0.28, 0.68), (0.0, 0.68)]
    urn = M.lathe("urn", prof, seg=20, mat=cm("c_stone"),
                  radial_fn=lambda rr, zz, phi: (rr * (1 + (0.04 * max(0.0, math.cos(phi * 10)) if 0.4 < zz < 0.64 else 0)), zz))
    M.assign_material(urn, cm("c_soil"), lambda c, n: n.z > 0.8 and 0.6 < c.z < 0.7 and math.hypot(c.x, c.y) < 0.29)
    tint(urn, lambda co: (0.82 + 0.18 * smoothstep(0, 0.7, co.z)) * (0.92 + 0.08 * noise.noise(co * 10)))
    parts = [urn]
    Z = 0.7
    for k in range(5):
        a = TAU * k / 5 + rnd.uniform(-0.2, 0.2)
        parts += M.flower((math.cos(a) * 0.12, math.sin(a) * 0.12, Z - 0.02), rnd.uniform(0.16, 0.26), ("petal_lilac", "petal_pink", "petal_white")[k % 3],
                          rnd, R=0.06, lean=0.4)
    # trailing vines spilling over the rim
    for k in range(5):
        a = TAU * k / 5 + 0.6
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = [d * 0.2 + Vector((0, 0, Z)), d * 0.36 + Vector((0, 0, Z + 0.04)), d * 0.42 + Vector((0, 0, Z - 0.12)),
               d * 0.4 + Vector((0, 0, Z - rnd.uniform(0.3, 0.45)))]
        parts.append(sweep("trail", pts, [0.012, 0.011, 0.009, 0.004], cm("c_vine"), sides=4, seg=2))
        C, _ = M.catmull(pts, 2)
        for j, c in enumerate(C[1:-1]):
            parts.append(ivy_leaf(c + d * 0.01, (d + Vector((0, 0, -0.5))).normalized() if j % 2 else Vector((d.y, -d.x, -0.3)), d, 0.08,
                                  "c_leaf_b", rnd))
            if j % 3 == 1:
                parts.append(blossom("tfl", c + d * 0.03, d, 0.04, M.mat("petal_pink" if k % 2 else "petal_lilac"), seg=10))
    return bake("urn", parts, dist=0.3)


def build_potted_shrub():
    rnd = random.Random(151)
    Hp = 0.36
    parts = [clay_pot(0.17, 0.24, Hp)]
    parts.append(sweep("trunk", [(0, 0, Hp - 0.02), (0.01, 0, Hp + 0.3)], [0.03, 0.025], cm("c_bark"), sides=6, seg=1))
    ball = mesh_object("topiary", metaball_mesh("topiary", [H.ell((0, 0, Hp + 0.55), 0.3, 0.3, 0.3)] +
                                                 [H.ell((math.cos(a) * 0.1, math.sin(a) * 0.1, Hp + 0.55 + 0.05 * math.sin(a * 2)), 0.2, 0.2, 0.2)
                                                  for a in (0.3, 2.4, 4.4)], resolution=0.04))
    for v in ball.data.vertices:
        v.co += v.normal * (noise.noise(v.co * 9) * 0.02)
    soften(ball, voxel=0.03, smooth_iters=2, target_faces=300)
    ball.data.materials.append(cm("c_bush_sage"))
    tint(ball, lambda co: 0.68 + 0.4 * smoothstep(Hp + 0.25, Hp + 0.85, co.z))
    parts.append(ball)
    for c, nn in surface_spots(ball, rnd, 26, 0.09, lambda c, nn: True):
        t = Vector((-nn.y, nn.x, 0)).normalized() if Vector((-nn.y, nn.x, 0)).length > 1e-3 else Vector((1, 0, 0))
        d = (nn * 0.7 + t * 0.7).normalized()
        parts.append(tint(leaf("tleaf", c - nn * 0.02, d, (nn - d * nn.dot(d)).normalized(), 0.12, 0.08, cm("c_leaf_b" if rnd.random() < 0.5 else "c_leaf_a"),
                               cup=0.3), 0.8 + 0.3 * smoothstep(Hp + 0.3, Hp + 0.85, c.z)))
    for c, nn in surface_spots(ball, rnd, 5, 0.15, lambda c, nn: nn.z > 0.2):
        parts.append(blossom("pfl", c + nn * 0.02, nn, 0.045, M.mat("petal_white"), seg=10))
    return bake("potted_shrub", parts, dist=0.3)


# ---------------------------------------------------------------- Crystal world: pick stump, crystal crate
def build_pick_stump():
    rnd = random.Random(161)
    Hh = 0.45
    parts = [stump(0.32, Hh, 1)]
    # the pickaxe: its head along local X (tips bending towards the handle), the handle up local Z; turned so
    # the +X tip is driven into the stump and the handle sticks up and out
    handle = sweep("phandle", [(0, 0, 0.0), (0.01, 0, 0.3), (0.0, 0, 0.64)], [0.027, 0.024, 0.027], cm("c_honey"), sides=7, seg=2)
    tint(handle, grain(2))
    head = sweep("phead", [(-0.27, 0, 0.07), (-0.13, 0, 0.015), (0.0, 0, 0.0), (0.13, 0, 0.015), (0.27, 0, 0.07)], [0.006, 0.026, 0.036, 0.026, 0.006],
                 cm("c_iron"), sides=6, seg=2, p=2.8)
    rib = sweep("ribbon", [(0.03, 0, 0.1), (0.09, 0.02, 0.04), (0.12, -0.02, -0.03)], [0.022, 0.016, 0.004], cm("c_coral"), sides=4, seg=2, flat=0.35)
    Mx = Matrix.Translation((-0.08, 0.02, Hh + 0.14)) @ Matrix.Rotation(0.5, 4, 'Z') @ Matrix.Rotation(0.95, 4, 'Y')
    for o in (handle, head, rib):
        xform(o, Mx)
        parts.append(o)
    # a peg with a miner's lamp hanging off it
    parts.append(sweep("peg", [(0.2, -0.18, Hh - 0.12), (0.36, -0.29, Hh - 0.05)], 0.022, cm("c_wood_dark"), sides=5, seg=1))
    lamp = [rbox("lbase", (0.1, 0.1, 0.02), (0, 0, 0.01), cm("c_iron"), 0.006, seg=1),
            rbox("lglass", (0.075, 0.075, 0.11), (0, 0, 0.075), cm("c_lamp"), 0.015, seg=1),
            M.lathe("lroof", [(0.0, 0.18), (0.065, 0.13), (0.0, 0.13)], seg=8, mat=cm("c_iron")),
            H.torus("lring", 0.02, 0.006, (0, 0, 0.2), cm("c_iron"), rot=(math.pi / 2, 0, 0), seg=(8, 4))]
    for o in lamp:
        xform(o, Matrix.Translation((0.35, -0.28, Hh - 0.3)))
        parts.append(o)
    # rock chips and a little crystal by the foot
    for k in range(5):
        a = rnd.uniform(0, TAU)
        parts.append(M.pebble((math.cos(a) * 0.45, math.sin(a) * 0.45, 0), rnd.uniform(0.04, 0.07), rnd, m="stone"))
    cr = prism("crystal", [(-0.035, 0.0), (0.035, 0.0), (0.03, 0.16), (0.0, 0.21), (-0.03, 0.16)], 0.06, cm("c_crystal_glow"))
    xform(cr, Matrix.Translation((-0.4, -0.2, 0)) @ Matrix.Rotation(0.3, 4, 'Y'))
    parts.append(cr)
    return bake("pick_stump", parts, dist=0.3)


def build_crystal_crate():
    rnd = random.Random(171)
    parts = crate_parts(seed=4)
    S = 0.56
    for k in range(7):
        x, y = rnd.uniform(-0.17, 0.17), rnd.uniform(-0.17, 0.17)
        h = rnd.uniform(0.14, 0.3)
        w = rnd.uniform(0.04, 0.07)
        cr = prism("crystal", [(-w, 0.0), (w, 0.0), (w * 0.85, h * 0.75), (0.0, h), (-w * 0.85, h * 0.75)], w * 1.4, cm("c_crystal_glow"))
        xform(cr, Matrix.Translation((x, y, S - 0.06)) @ Matrix.Rotation(rnd.uniform(-0.5, 0.5), 4, 'Y') @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z') @
              Matrix.Rotation(rnd.uniform(-0.3, 0.3), 4, 'X'))
        parts.append(cr)
    parts += tufts([(-0.36, -0.2)], rnd)
    return bake("crystal_crate", parts)


# ---------------------------------------------------------------- main
BUILDERS = [
    ("barrel", build_barrel), ("crate", build_crate), ("crates_stack", build_crates_stack), ("woodpile", build_woodpile),
    ("log_bench", build_log_bench), ("stump_axe", build_stump_axe), ("flower_pot", build_flower_pot), ("flower_pot_b", build_flower_pot_b),
    ("planter", build_planter), ("bucket", build_bucket), ("cart", build_cart), ("hay_bale", build_hay_bale), ("hay_bales", build_hay_bales),
    ("well", build_well), ("mailbox", build_mailbox), ("washing_line", build_washing_line), ("garden_patch", build_garden_patch),
    ("picket_fence", build_picket_fence), ("bush_a", build_bush_a), ("bush_b", build_bush_b), ("bush_c", build_bush_c), ("fern", build_fern),
    ("lupins", build_lupins), ("ivy_hang", build_ivy_hang), ("ivy_short", build_ivy_short), ("urn", build_urn), ("potted_shrub", build_potted_shrub),
    ("pick_stump", build_pick_stump), ("crystal_crate", build_crystal_crate),
]
CAPS = {"bush_a": 1500, "bush_b": 1500, "bush_c": 1500, "fern": 1500, "lupins": 1500}


def render_single(objs, show, name, direction=(0.9, -1.7, 0.75), lens=50, margin=1.15, res=480, lift=0.0):
    for o in objs:
        o.hide_render = o not in show
    for o in show:
        o.location.z += lift
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    cam = frame_camera(show, direction=direction, lens=lens, margin=margin)
    render_to(os.path.join(PREVIEWS, f"clutter_{name}.png"), cam)
    bpy.data.objects.remove(cam)
    for o in show:
        o.location.z -= lift


def lineup(objs, byname):
    back = ["well", "washing_line", "woodpile", "crates_stack", "hay_bales", "cart", "garden_patch"]
    mid = ["mailbox", "picket_fence", "log_bench", "stump_axe", "planter", "barrel", "crate", "hay_bale", "urn", "potted_shrub", "pick_stump", "crystal_crate"]
    front = ["bush_a", "bush_b", "bush_c", "fern", "lupins", "flower_pot", "flower_pot_b", "bucket"]
    saved = {o.name: o.location.copy() for o in objs}
    for o in objs:
        o.hide_render = o.name.startswith("ivy")
    bpy.context.view_layer.update()

    def rank(names, y, gap):
        items = [byname[n] for n in names if n in byname]
        spans = []
        for o in items:
            xs = [(o.matrix_world @ Vector(c)).x - o.location.x for c in o.bound_box]
            spans.append((min(xs), max(xs)))
        total = sum(b - a for a, b in spans) + gap * (len(items) - 1)
        x = -total / 2
        for o, (a, b) in zip(items, spans):
            o.location = (x - a, y, 0)
            x += (b - a) + gap
    rank(back, 2.6, 0.4)
    rank(mid, 0.6, 0.3)
    rank(front, -1.2, 0.3)
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = 1800
    sc.render.resolution_y = 900
    shown = [byname[n] for n in back + mid + front if n in byname]
    cam = frame_camera(shown, direction=(0.12, -1.75, 0.9), lens=40, margin=0.8)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(os.path.join(PREVIEWS, "clutter_parts.png"), cam)
    bpy.data.objects.remove(cam)
    for o in objs:
        o.location = saved[o.name]


def ivy_scene(objs, byname):
    """The ivy curtains draped over a block (a stand-in rim)."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 1.5, -1.5))
    blk = bpy.context.active_object
    blk.scale = (5.0, 3.0, 3.0)
    blk.data.materials.append(pbr("preview_rock", (0.45, 0.38, 0.3), rough=0.9))
    show = [blk]
    for n, x in (("ivy_hang", -1.0), ("ivy_short", 1.2)):
        if n in byname:
            o = byname[n]
            o.location = (x, 0, 0)
            show.append(o)
    for o in objs:
        o.hide_render = o not in show
    fl = bpy.data.objects.get("preview_floor")
    if fl:
        fl.hide_render = True
    sc = bpy.context.scene
    sc.render.resolution_x = 900
    sc.render.resolution_y = 700
    cam = camera("ivycam", (1.5, -6.5, 1.2), (0, 0, -1.0), lens=40)
    render_to(os.path.join(PREVIEWS, "clutter_ivy.png"), cam)
    bpy.data.objects.remove(cam)
    bpy.data.objects.remove(blk)
    if fl:
        fl.hide_render = False
    for o in objs:
        o.location = (0, 0, 0)


def main():
    ensure_dirs()
    reset()
    objs = []
    for name, fn in BUILDERS:
        if ONLY and name not in ONLY:
            continue
        objs.append(fn())
    for o in objs:
        d = o.dimensions
        n = tri_count([o])
        cap = CAPS.get(o.name, 3000)
        print("TRIS", o.name, n, "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "" if n <= cap else "OVER BUDGET %d" % cap)
    if not ONLY:
        export_glb(os.path.join(ASSETS, "clutter.glb"), objs)
    if "--previews" in ARGS:
        mask_preview_materials(sheen=0.0)
        preview_scene(scale=3.0, floor_color=(0.2, 0.28, 0.1))
        bpy.context.scene.view_settings.exposure = -1.0
        byname = {o.name: o for o in objs}
        for o in objs:
            if o.name.startswith("ivy"):
                continue
            render_single(objs, [o], o.name)
        if any(n.startswith("ivy") for n in byname):
            ivy_scene(objs, byname)
        if not ONLY:
            lineup(objs, byname)


if __name__ == "__main__":
    main()
