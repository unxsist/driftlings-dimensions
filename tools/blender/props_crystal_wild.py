"""Crystal Caverns, the living cave (built by props_crystal.py into assets/crystal.glb).

Gems in the logo's colours, glowing plants, cave creatures and light:
  amethyst_cluster      ~1.5 tall: deep violet crystals with citrine sparks on a dark rock heap
  aquamarine_cluster    ~1.3 tall: bright aqua crystals with amethyst accents
  rose_quartz_cluster   ~1.0 tall: stubby, wide rose crystals with aqua accents
  citrine_cluster       ~0.9 tall: golden crystals with rose accents
  crystal_spire         ~4.4 tall hero: an amethyst spire with rose, citrine and aqua companions (a big for the BIGS)
  geode_open            a geode split open: one half on its edge glowing aqua inside, one lying glowing violet
  cave_mushrooms        tall magenta bell caps with glowing gold gills on a mossy rock
  glow_ferns            bioluminescent ferns: leaf-green fronds, glowing aqua fiddleheads and bulbs
  crystal_lantern       a crooked wooden staff hanging an iron cage with a glowing aqua crystal in it
  ore_vein_rock         a big boulder seamed with gold ore and a glowing citrine vein, aqua crystals breaking out
  mossy_stalagmite      a tiered rock spire under leaf-green moss, glowing sprouts and crystals on its ledges
  crystal_pool          a ring of rocks round a sunken pool, crystals on the rim stones
  crystal_pool_glow     the pool's glowing water and floating petals (same pivot as crystal_pool), material pool_glow
  light_fall            a crag crowned with crystals; light spills from a notch in its face into a basin
  light_fall_glow       the falling sheet of light and the basin's glow (same pivot), material light_flow
  gem_arch              a stone arch (~3.3 tall, 2.6 open) studded with gems of all four colours, a lantern at the key;
                        the opening runs along glTF Z (Blender Y), the arch spans glTF X
  bat_roost             a gnarled root arch with three sleeping bats hanging from it
  bat                   one bat, wings spread (~0.9 span along X), pivot at the body's centre, facing glTF +Z.
                        Its colours are in COLOR_0 (material bat_felt is white): the game flaps it in a shader,
                        rotating each vertex about the body's long axis by its distance out along X.
  glow_threads          glow-worm threads: a tuft of roots with beaded threads hanging ~0.4-2.4 below it.
                        Pivot at the TOP (y = 0); they hang to negative y.
  gem_pebbles           ground cover: pebbles and small cut gems of all colours
  crystal_flowers       a tuft of glowing flowers with crystal petals
  floating_gem_a/b/c    a cut gem (bipyramid, ~0.5 tall) in amethyst / aquamarine / citrine, pivot at its centre
All pivots at the base centre on the ground unless noted; Blender Z-up, fronts face -Y.
"""
import math
import random
from contextlib import contextmanager
import bmesh
import bpy
from mathutils import Vector, Matrix, noise

from common import set_point_colors, bake_ao, tri_count, uvsphere, clamp, smoothstep, join, lathe

TAU = 2 * math.pi
P = None          # the props_crystal module (passed in by register())

W_ORDER = ["amethyst_cluster", "aquamarine_cluster", "rose_quartz_cluster", "citrine_cluster", "crystal_spire",
           "geode_open", "cave_mushrooms", "glow_ferns", "crystal_lantern", "ore_vein_rock", "mossy_stalagmite",
           "crystal_pool", "crystal_pool_glow", "light_fall", "light_fall_glow", "gem_arch", "bat_roost", "bat",
           "glow_threads", "gem_pebbles", "crystal_flowers", "floating_gem_a", "floating_gem_b", "floating_gem_c"]

GEMS = ("amethyst", "aquamarine", "rose_quartz", "citrine")


def materials():
    M, pbr, lin, glow = P.M, P.pbr, P.lin, P.glow_of
    # The logo's gems: deep, saturated bodies with a glow that stays coloured under bloom.
    M["amethyst"] = pbr("amethyst", lin('#7a2ee6'), rough=0.24, emissive=glow('#9446ff', 0.36))
    M["aquamarine"] = pbr("aquamarine", lin('#12bde6'), rough=0.24, emissive=glow('#1cd8ff', 0.34))
    M["rose_quartz"] = pbr("rose_quartz", lin('#f2409a'), rough=0.26, emissive=glow('#ff4fae', 0.34))
    M["citrine"] = pbr("citrine", lin('#ffaa14'), rough=0.24, emissive=glow('#ffb81e', 0.36))
    M["gold_ore"] = pbr("gold_ore", lin('#ffc23a'), rough=0.32, metal=0.65, emissive=glow('#ffa81c', 0.12))
    M["vein_glow"] = pbr("vein_glow", lin('#ffd25a'), rough=0.4, emissive=glow('#ffbe2e', 0.9))
    M["geode_aqua"] = pbr("geode_aqua", lin('#0f6f9a'), rough=0.45, emissive=glow('#16b8e8', 0.45))
    M["geode_violet"] = pbr("geode_violet", lin('#4a1f9e'), rough=0.45, emissive=glow('#8a3cf0', 0.45))
    M["moss_green"] = pbr("moss_green", lin('#3f9e2c'), rough=0.95, emissive=glow('#4cc22c', 0.08))
    M["cap_magenta"] = pbr("cap_magenta", lin('#c4268e'), rough=0.6, emissive=glow('#e0309e', 0.2))
    M["gills_gold"] = pbr("gills_gold", lin('#ffd35e'), rough=0.6, emissive=glow('#ffc23a', 0.95))
    M["stem_cream"] = pbr("stem_cream", lin('#f2e2c8'), rough=0.8)
    M["fern_green"] = pbr("fern_green", lin('#36b85a'), rough=0.8, emissive=glow('#22d070', 0.22))
    M["bulb_aqua"] = pbr("bulb_aqua", lin('#7ff6ff'), rough=0.4, emissive=glow('#3ee8ff', 1.0))
    M["bulb_rose"] = pbr("bulb_rose", lin('#ff8ad0'), rough=0.4, emissive=glow('#ff5cbc', 0.95))
    M["pool_glow"] = pbr("pool_glow", lin('#36e2ff'), rough=0.15, emissive=glow('#22c8ff', 0.75))
    M["light_flow"] = pbr("light_flow", lin('#c8f8ff'), rough=0.3, emissive=glow('#8aeeff', 1.0))
    M["bark"] = pbr("bark", lin('#6e4a34'), rough=0.95)
    M["bat_felt"] = pbr("bat_felt", (1.0, 1.0, 1.0), rough=0.9)
    M["thread_silk"] = pbr("thread_silk", lin('#cfefff'), rough=0.6, emissive=glow('#7fd8ff', 0.25))
    M["thread_glow"] = pbr("thread_glow", lin('#c8fff2'), rough=0.4, emissive=glow('#6affe0', 1.0))


@contextmanager
def swap(**kw):
    """temporarily stand other materials in for the base kit's (to reuse its builders in new colours)."""
    M = P.M
    old = {k: M[k] for k in kw}
    for k, v in kw.items():
        M[k] = M[v]
    try:
        yield
    finally:
        M.update(old)


def report(ob):
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
          "mats", ",".join(m.name for m in ob.data.materials))
    return ob


def glow_part(ob):
    """COLOR_0 = white (glowing parts carry no AO)."""
    set_point_colors(ob, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    return report(ob)


def moss_on(kit, name, objs, seed, box, n_big=10, n_small=16, mat="moss_green", min_nz=0.55, target=520, big=(0.06, 0.1), small=(0.03, 0.055)):
    """moss cushions on the upward faces of objs inside box (x0, x1, y0, y1)."""
    rnd = random.Random(seed)
    bvh = P.bvh_of(objs)
    els = P.lumps(bvh, rnd, n_big, box, big, zsize=0.7, min_nz=min_nz)
    els += P.lumps(bvh, rnd, n_small, box, small, zsize=0.85, min_nz=min_nz - 0.1)
    if not els:
        return None
    return kit.add(P.blob_mesh(name, els, P.M[mat], 0.022, target, smooth_iters=2, bump=0.005, seed=seed))


def nugget(name, s, mat, seed):
    """a small faceted lump (gold ore, gravel): the hull of a few jittered points, flat-shaded, no bevel."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    vs = []
    for k in range(8):
        u = 1 - 2 * (k + 0.5) / 8
        a = k * 2.4 + rnd.uniform(-0.4, 0.4)
        rr = math.sqrt(max(0.0, 1 - u * u))
        f = rnd.uniform(0.75, 1.15)
        vs.append(bm.verts.new((rr * math.cos(a) * s * f, rr * math.sin(a) * s * f * 0.85, u * s * 0.7 * f)))
    bmesh.ops.convex_hull(bm, input=vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return P.bm_object(name, bm, mat, smooth=False)


def gem(name, h, w, mat, seed, at, direction, sides=5, tip=1.6, lo=0.5, kit=None, root=0.6, bevel=0.09):
    rnd = random.Random(seed)
    ob, g = P.crystal(name, h, w, mat, seed, sides=sides, tip=tip, root=root, bevel=bevel)
    P.xform(ob, Matrix.Translation(at) @ P.aim(direction, rnd.uniform(0, TAU)))
    if kit:
        kit.add_crystal(ob, g, lo=lo)
    return ob, g


# ---------------------------------------------------------------- 1. clusters in the logo's gems
def build_amethyst_cluster():
    return P.build_cluster("amethyst_cluster", 1.5, 0.52, 0.4, "amethyst", ("citrine", "amethyst"), 141, shards=2,
                           wmul=1.05, n_sec=2, n_ter=3, n_small=3)


def build_aquamarine_cluster():
    return P.build_cluster("aquamarine_cluster", 1.3, 0.5, 0.36, "aquamarine", ("amethyst", "aquamarine"), 157, shards=2,
                           wmul=0.9, n_sec=3, n_ter=3, n_small=2, sec_h=(0.55, 0.72))


def build_rose_quartz_cluster():
    return P.build_cluster("rose_quartz_cluster", 1.0, 0.56, 0.32, "rose_quartz", ("aquamarine", "rose_quartz"), 163, shards=2,
                           wmul=1.45, n_sec=3, n_ter=4, n_small=2, tilt_mul=1.25, sec_h=(0.68, 0.84))


def build_citrine_cluster():
    return P.build_cluster("citrine_cluster", 0.9, 0.42, 0.28, "citrine", ("rose_quartz",), 171, shards=1,
                           wmul=1.0, n_sec=2, n_ter=3, n_small=2, tilt_mul=1.1)


# ---------------------------------------------------------------- 2. crystal spire (hero)
def build_crystal_spire():
    kit = P.Kit("crystal_spire")
    rocks = P.rock_base(kit, 1.5, 1.3, 181, count=7, spread=0.62)
    bvh = P.bvh_of(rocks)
    Am, Aq, Ro, Ci = (P.M[g] for g in GEMS)
    FR = -math.pi / 2
    rz = P.surface_z(bvh, 0, 0.1)
    specs = [
        (math.pi / 2, 0.05, 4.6 - rz, 0.52, Am, 0.05, 7),
        (math.pi + 0.3, 0.3, 2.7, 0.36, Ro, 0.26, 6),
        (-0.35, 0.36, 2.3, 0.3, Aq, 0.26, 6),
        (math.pi / 2 + 0.8, 0.44, 2.0, 0.27, Ci, 0.3, 6),
        (math.pi / 2 - 0.9, 0.46, 1.7, 0.24, Am, 0.32, 6),
        (FR + 0.6, 0.64, 1.25, 0.19, Ro, 0.42, 6),
        (FR - 0.7, 0.66, 1.2, 0.18, Aq, 0.42, 6),
        (FR + 0.05, 0.82, 0.8, 0.15, Ci, 0.55, 5),
        (math.pi - 0.5, 0.86, 0.75, 0.14, Am, 0.6, 5),
        (0.5, 0.9, 0.65, 0.13, Ro, 0.62, 5),
        (math.pi / 2 + 1.6, 0.82, 0.85, 0.15, Aq, 0.55, 6),
        (FR - 1.3, 0.95, 0.48, 0.1, Ci, 0.68, 5),
        (FR + 1.25, 0.95, 0.44, 0.1, Am, 0.66, 5),
        (math.pi + 0.95, 0.95, 0.45, 0.1, Aq, 0.68, 5),
    ]
    rnd = random.Random(182)
    for i, (az, tilt, h, w, mat, rr, sides) in enumerate(specs):
        x, y = math.cos(az) * rr * 1.45, math.sin(az) * rr * 1.45
        ob, g = P.crystal(f"spire_c{i}", h, w, mat, 1800 + i, sides=sides, tip=rnd.uniform(1.6, 2.2) if i else 2.6)
        z = P.surface_z(bvh, x, y) - w * 0.4
        P.xform(ob, Matrix.Translation((x, y, z)) @ P.aim(P.lean(az + rnd.uniform(-0.15, 0.15), tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.36)
    moss_on(kit, "spire_moss", rocks, 183, (-1.6, 1.6, -1.6, 1.6), n_big=8, n_small=12, target=420)
    for s, (a, d, sz, m) in enumerate([(FR + 0.5, 1.7, 0.32, Ci), (FR - 0.9, 1.6, 0.26, Ro)]):
        P.shard(kit, f"spire_shard{s}", math.cos(a) * d, math.sin(a) * d, sz, m, 190 + s, rz=a + 1.3)
    return P.finish(kit, dist=1.0, mottle=0.1)


# ---------------------------------------------------------------- 3. geode, split open
def build_geode_open():
    kit = P.Kit("geode_open")
    # the big half stands on its edge, its cut face toward the front; the small one lies face up beside it
    with swap(crystal_violet="aquamarine", geode_inner="geode_aqua"):
        P.geode_half(kit, "go_big", 0.82, 21, Vector((0.12, -1.0, 0.32)), (-0.32, 0.12, 0.0), n_small=44, n_big=7)
    with swap(crystal_violet="amethyst", geode_inner="geode_violet"):
        P.geode_half(kit, "go_small", 0.5, 22, Vector((0.25, -0.35, 1.0)), (0.78, -0.42, 0.0), n_small=22, n_big=3)
    rnd = random.Random(23)
    for i, (x, y, h, m, az) in enumerate([(0.42, -0.86, 0.26, "aquamarine", -1.2), (-1.0, -0.4, 0.2, "amethyst", math.pi + 0.4),
                                          (1.18, 0.1, 0.18, "citrine", 0.3)]):
        P.shard(kit, f"go_loose{i}", x, y, h, P.M[m], 30 + i, rz=az)
    ob = kit.join()
    tint = kit.tint
    # sit both halves down: flatten their undersides into contact patches, bottoms at z = 0
    for (x0, x1), cut in (((-9, 0.32), 0.16), ((0.32, 9), 0.06)):
        vs = [v for v in ob.data.vertices if x0 <= v.co.x < x1]
        lo = min(v.co.z for v in vs)
        for v in vs:
            v.co.z = max(v.co.z, lo + cut)
    lo = min(v.co.z for v in ob.data.vertices)
    for v in ob.data.vertices:
        v.co.z -= lo
    ob.data.update()
    ao = bake_ao(ob, rays=20, dist=0.4, strength=0.7, others=[P.ground()])
    set_point_colors(ob, lambda i, co, n: (clamp(ao[i] * tint[i]),) * 3 + (1.0,))
    return report(ob)


# ---------------------------------------------------------------- 4. cave mushrooms
def build_cave_mushrooms():
    kit = P.Kit("cave_mushrooms")
    rocks = [P.hull_rock("cm_rock0", (0.38, 0.3, 0.14), 51, P.M["rock"], loc=(0.0, 0.05, -0.03), rotz=0.6, n=12, seg=1),
             P.hull_rock("cm_rock1", (0.22, 0.18, 0.1), 52, P.M["rock"], loc=(0.36, -0.14, -0.02), rotz=1.4, n=11, seg=1),
             P.hull_rock("cm_rock2", (0.2, 0.16, 0.08), 53, P.M["rock"], loc=(-0.38, -0.08, -0.02), rotz=2.4, n=10, seg=1)]
    for r in rocks:
        kit.add(r)
    moss_on(kit, "cm_moss", rocks, 54, (-0.55, 0.55, -0.35, 0.35), n_big=8, n_small=12, target=360)
    bvh = P.bvh_of(kit.objs)
    specs = [  # (x, y, height, cap radius, lean): tall and slender, like the concept sheet's bells
        (0.02, 0.1, 1.05, 0.24, (-0.12, 0.08, 0)),
        (0.22, -0.04, 0.78, 0.18, (0.4, -0.05, 0)),
        (-0.2, -0.04, 0.62, 0.15, (-0.45, -0.15, 0)),
        (0.12, -0.24, 0.42, 0.11, (0.25, -0.5, 0)),
        (-0.36, -0.16, 0.3, 0.08, (-0.5, -0.3, 0)),
        (0.42, -0.2, 0.26, 0.07, (0.6, -0.2, 0)),
        (-0.06, -0.3, 0.2, 0.06, (0.0, -0.6, 0)),
    ]
    with swap(mushroom_cap="cap_magenta", mushroom_gills="gills_gold", mushroom_stem="stem_cream"):
        for i, (x, y, h, cr, ld) in enumerate(specs):
            z = P.surface_z(bvh, x, y) - 0.03
            P.mushroom(kit, f"cm{i}", Vector((x, y, z)), h, cr, ld, 70 + i, spots=(7, 5, 4, 3, 0, 0, 0)[i], bend=0.18)
    return P.finish(kit, dist=0.25)


# ---------------------------------------------------------------- 5. glowing ferns
def build_glow_ferns():
    import props_mushroom as MU
    kit = P.Kit("glow_ferns")
    rnd = random.Random(61)
    rocks = [P.hull_rock("gf_rock0", (0.3, 0.26, 0.1), 62, P.M["rock"], loc=(0, 0, -0.03), rotz=0.2, n=11, seg=1)]
    kit.add(rocks[0])
    moss_on(kit, "gf_moss", rocks, 63, (-0.35, 0.35, -0.3, 0.3), n_big=7, n_small=10, target=300)
    for k in range(7):
        ang = TAU * k / 7 + rnd.uniform(-0.25, 0.25)
        b = (math.cos(ang) * 0.06, math.sin(ang) * 0.06, 0.08)
        kit.add(MU.frond(f"gf_frond{k}", b, ang, rnd.uniform(0.62, 0.86), P.M["fern_green"], 400 + k, lobes=rnd.choice((9, 10, 11)),
                         width=0.13, rise=rnd.uniform(0.95, 1.3), samples=5))
    for k, ang in enumerate((0.5, 3.4)):
        kit.add(MU.fiddlehead(f"gf_fid{k}", (math.cos(ang) * 0.05, math.sin(ang) * 0.05, 0.08), ang + 0.4, 0.4 + 0.12 * k, P.M["bulb_aqua"]))
    # glowing bulbs on nodding stalks
    for k, (ang, dist, h, mat) in enumerate([(-1.2, 0.2, 0.62, "bulb_aqua"), (-0.4, 0.24, 0.46, "bulb_rose"), (-2.1, 0.18, 0.72, "bulb_aqua"),
                                             (1.9, 0.2, 0.5, "bulb_rose")]):
        d = Vector((math.cos(ang), math.sin(ang), 0))
        b = d * dist + Vector((0, 0, 0.04))
        top = b + d * 0.14 * h + Vector((0, 0, h))
        pts = MU.catmull([b, b + d * 0.02 + Vector((0, 0, h * 0.6)), top], 4)
        kit.add(MU.sweep(f"gf_stalk{k}", pts, lambda t: 0.012 * (1 - 0.4 * t), P.M["fern_green"], sides=5))
        br = 0.045 + 0.01 * (k % 2)
        kit.add(uvsphere(f"gf_bulb{k}", br, (8, 6), tuple(pts[-1] + Vector((0, 0, br * 0.5))), (1, 1, 1.25), mat=P.M[mat]))
    return P.finish(kit, dist=0.18)


# ---------------------------------------------------------------- 6. crystal lantern
def build_crystal_lantern():
    import props_mushroom as MU
    kit = P.Kit("crystal_lantern")
    rnd = random.Random(91)
    # a crooked staff: a bent branch with a hooked top
    pts = MU.catmull([(0, 0, -0.05), (0.03, 0.0, 0.7), (-0.04, 0.02, 1.4), (0.02, 0.0, 1.95), (0.2, 0.0, 2.22), (0.42, 0.0, 2.18),
                      (0.52, 0.0, 2.06)], 4)
    kit.add_tinted(MU.sweep("cl_staff", pts, lambda t: 0.075 * (1 - 0.55 * t) + 0.02, P.M["wood"], sides=7), rnd, 0.85, 1.0)
    P.rope_wrap(kit, "cl_wrap", (0.0, 0.0, 1.55), (0, 0, 1), 0.07, turns=3, pitch=0.035)
    # the cage: an iron ring and cap, four bars, the crystal in it
    hx, hz = 0.52, 2.0
    kit.add(P.sweep("cl_chain", [(hx, 0, hz + 0.06), (hx, 0, hz - 0.12)], 0.01, seg=4, mat=P.M["iron"]))
    top, bot = hz - 0.14, hz - 0.62
    cap = lathe("cl_cap", [(0.0, top + 0.04), (0.05, top + 0.03), (0.14, top - 0.04), (0.13, top - 0.06), (0.0, top - 0.06)], seg=8, mat=P.M["iron"])
    cap.data.transform(Matrix.Translation((hx, 0, 0)))
    kit.add(cap)
    for k in range(5):
        a = TAU * k / 5
        kit.add(P.sweep(f"cl_bar{k}", [(hx + math.cos(a) * 0.12, math.sin(a) * 0.12, top - 0.05),
                                       (hx + math.cos(a) * 0.14, math.sin(a) * 0.14, (top + bot) / 2),
                                       (hx + math.cos(a) * 0.09, math.sin(a) * 0.09, bot)], 0.012, seg=4, mat=P.M["iron"]))
    base = lathe("cl_base", [(0.0, bot - 0.03), (0.1, bot - 0.03), (0.11, bot + 0.01), (0.0, bot + 0.01)], seg=8, mat=P.M["iron"])
    base.data.transform(Matrix.Translation((hx, 0, 0)))
    kit.add(base)
    gem("cl_gem", 0.4, 0.085, P.M["aquamarine"], 93, (hx, 0, bot + 0.0), (0, 0, 1), sides=6, tip=1.5, lo=0.85, kit=kit)
    gem("cl_gem2", 0.22, 0.05, P.M["amethyst"], 94, (hx + 0.04, 0.03, bot + 0.0), (0.4, 0.3, 1), sides=5, lo=0.85, kit=kit)
    # the foot: stones, moss, a little amethyst cluster
    foot = [kit.add(P.hull_rock(f"cl_stone{k}", (r, r * 0.85, r * 0.6), 95 + k, P.M["rock"], loc=(x, y, -0.01), rotz=rnd.uniform(0, TAU), n=10, seg=1))
            for k, (x, y, r) in enumerate([(0.18, -0.14, 0.17), (-0.2, -0.1, 0.15), (0.02, 0.22, 0.14), (0.3, 0.14, 0.1)])]
    moss_on(kit, "cl_moss", foot, 96, (-0.35, 0.4, -0.3, 0.32), n_big=5, n_small=8, mat="moss", target=220)
    bvh = P.bvh_of(foot)
    for i, (x, y, h, m, az) in enumerate([(0.24, -0.16, 0.28, "amethyst", -0.6), (0.3, -0.06, 0.2, "amethyst", 0.2),
                                          (-0.22, -0.12, 0.18, "citrine", math.pi + 0.3)]):
        gem(f"cl_foot{i}", h, h * 0.24, P.M[m], 97 + i, (x, y, P.surface_z(bvh, x, y) - 0.03), P.lean(az, 0.45), kit=kit)
    print("LANTERN_LIGHT crystal_lantern %.2f %.2f %.2f" % (hx, 0, (top + bot) / 2))
    return P.finish(kit, dist=0.3)


# ---------------------------------------------------------------- 7. ore vein rock
def surface_line(bvh, ctrl, n, centre):
    """points on a rock's surface along a curve: each sample cast in from outside toward `centre`."""
    import props_mushroom as MU
    out = []
    for p in MU.catmull([Vector(c) for c in ctrl], n):
        d = (p - centre)
        d.normalize()
        hit = bvh.ray_cast(centre + d * 4, -d, 8)
        if hit[0] is not None:
            out.append((hit[0], hit[1]))
    return out


def build_ore_vein_rock():
    kit = P.Kit("ore_vein_rock")
    rnd = random.Random(201)
    main = kit.add(P.hull_rock("ov_main", (0.78, 0.62, 0.62), 202, P.M["rock"], loc=(0, 0, -0.06), rotz=0.3, n=20))
    side = kit.add(P.hull_rock("ov_side", (0.42, 0.36, 0.34), 203, P.M["rock"], loc=(0.72, 0.18, -0.04), rotz=1.2, n=14))
    kit.add(P.hull_rock("ov_peb", (0.18, 0.15, 0.12), 204, P.M["rock"], loc=(-0.7, -0.42, -0.02), rotz=2.0, n=10, seg=1))
    bvh = P.bvh_of([main, side])
    c = Vector((0, 0, 0.45))
    # a glowing citrine seam winding across the front, gold nuggets along it
    seam = surface_line(bvh, [(-0.95, -0.2, 0.25), (-0.5, -0.7, 0.55), (0.0, -0.75, 0.75), (0.45, -0.6, 0.45), (0.9, -0.3, 0.6)], 16, c)
    pts = [p + n * 0.012 for p, n in seam]
    if len(pts) > 3:
        kit.add(P.sweep("ov_seam", pts, 0.028, seg=4, mat=P.M["vein_glow"]))
    for k, (p, n) in enumerate(seam[1::2]):
        s = rnd.uniform(0.05, 0.09)
        nug = nugget(f"ov_nug{k}", s, P.M["gold_ore"], 210 + k)
        P.xform(nug, Matrix.Translation(p + n * (-0.01) + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * 0.05) @ P.aim(n, rnd.uniform(0, TAU)))
        kit.add(nug)
    # a second, thinner seam up the back with more gold
    seam2 = surface_line(bvh, [(-0.6, 0.5, 0.2), (-0.2, 0.3, 0.95), (0.3, 0.45, 0.8), (0.75, 0.4, 0.5)], 10, c)
    if len(seam2) > 3:
        kit.add(P.sweep("ov_seam2", [p + n * 0.01 for p, n in seam2], 0.018, seg=4, mat=P.M["vein_glow"]))
    for k, (p, n) in enumerate(seam2[::2]):
        s = rnd.uniform(0.04, 0.07)
        nug = nugget(f"ov_nugb{k}", s, P.M["gold_ore"], 230 + k)
        P.xform(nug, Matrix.Translation(p) @ P.aim(n, rnd.uniform(0, TAU)))
        kit.add(nug)
    # aqua crystals breaking out of the top and one side
    for i, (x, y, h, m) in enumerate([(0.1, -0.15, 0.5, "aquamarine"), (0.25, -0.05, 0.36, "aquamarine"), (-0.05, 0.05, 0.3, "amethyst"),
                                      (0.75, 0.1, 0.32, "aquamarine")]):
        hit = bvh.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)), 6)
        if hit[0] is None:
            continue
        d = (hit[1] + Vector((0, 0, 0.8))).normalized()
        gem(f"ov_c{i}", h, h * 0.22, P.M[m], 240 + i, hit[0] - d * h * 0.06, d, sides=6, kit=kit, lo=0.45)
    return P.finish(kit, dist=0.45, mottle=0.12)


# ---------------------------------------------------------------- 8. mossy stalagmite
def build_mossy_stalagmite():
    kit = P.Kit("mossy_stalagmite")
    rnd = random.Random(251)
    ledges = P.tiered_spire(kit, "ms", 2.3, 0.46, 252, lean_v=(0.08, -0.05), tiers=4)
    P.tiered_spire(kit, "ms_twin", 1.1, 0.22, 253, base=(0.46, -0.22), lean_v=(0.2, -0.1), tiers=2, sides=6)
    feet = [kit.add(P.hull_rock(f"ms_foot{k}", (r, r * 0.85, r * 0.6), 254 + k, P.M["rock"], loc=(x, y, -0.02), rotz=rnd.uniform(0, TAU), n=10, seg=1))
            for k, (x, y, r) in enumerate([(-0.45, -0.3, 0.18), (0.1, 0.5, 0.15), (-0.5, 0.25, 0.12)])]
    spire = list(kit.objs)
    moss = moss_on(kit, "ms_moss", spire, 256, (-0.8, 0.8, -0.8, 0.8), n_big=16, n_small=26, min_nz=0.45, target=900,
                   big=(0.06, 0.11), small=(0.035, 0.06))
    surf = P.bvh_of(spire + ([moss] if moss else []))
    # glowing sprouts and crystals on the ledges
    for k, (z1, c1, rl) in enumerate(ledges):
        for j in range(2):
            az = rnd.uniform(0, TAU)
            o = c1 + Vector((math.cos(az), math.sin(az), 0)) * rl * 0.85
            z = P.surface_z(surf, o.x, o.y, top=z1 + 1.0, miss=z1)
            if j == 0:
                P.sprout(kit, f"ms_sp{k}", Vector((o.x, o.y, z - 0.01)), 0.18 + 0.04 * (k % 2), (math.cos(az), math.sin(az), 0), 260 + k, bulb_r=0.032)
            else:
                m = ("aquamarine", "rose_quartz", "citrine")[k % 3]
                gem(f"ms_c{k}", 0.26 - 0.03 * k, 0.06, P.M[m], 270 + k, (o.x, o.y, z - 0.03), P.lean(az, 0.5), kit=kit)
    for i, (x, y, h, m, az) in enumerate([(-0.42, -0.38, 0.36, "aquamarine", -2.0), (-0.3, -0.48, 0.24, "amethyst", -1.4),
                                          (0.35, 0.42, 0.26, "rose_quartz", 1.0)]):
        gem(f"ms_fc{i}", h, h * 0.24, P.M[m], 280 + i, (x, y, P.surface_z(surf, x, y) - 0.04), P.lean(az, 0.4), kit=kit)
    return P.finish(kit, dist=0.45, mottle=0.08)


# ---------------------------------------------------------------- 9. crystal pool
POOL_R = 0.95
POOL_Z = 0.07


def build_crystal_pool():
    kit = P.Kit("crystal_pool")
    rnd = random.Random(301)
    # a basin floor, then a ring of chunky rim stones round it
    floor = P.hull_rock("cp_floor", (POOL_R * 1.05, POOL_R * 0.92, 0.08), 302, P.M["rock"], loc=(0, 0, -0.12), n=14, seg=1)
    kit.add(floor)
    stones = []
    n = 11
    for k in range(n):
        a = TAU * k / n + rnd.uniform(-0.12, 0.12)
        r = rnd.uniform(0.2, 0.3) * (1.25 if k in (2, 7) else 1.0)
        x, y = math.cos(a) * POOL_R * 1.08, math.sin(a) * POOL_R * 0.95
        st = P.hull_rock(f"cp_rim{k}", (r, r * 0.8, r * 0.55), 310 + k, P.M["rock"], loc=(x, y, -0.04), rotz=a + rnd.uniform(-0.3, 0.3), n=11, seg=1)
        stones.append(kit.add(st))
    moss_on(kit, "cp_moss", stones, 320, (-1.4, 1.4, -1.3, 1.3), n_big=8, n_small=14, mat="moss", target=380)
    bvh = P.bvh_of(stones)
    # crystals on the rim, leaning out over the water and away
    for i, k in enumerate((1, 2, 5, 7, 9)):
        a = TAU * k / n
        x, y = math.cos(a) * POOL_R * 1.1, math.sin(a) * POOL_R * 0.98
        z = P.surface_z(bvh, x, y)
        m = ("aquamarine", "amethyst", "aquamarine", "rose_quartz", "citrine")[i]
        for j, (h, tilt, da) in enumerate(((0.55, 0.3, 0.0), (0.34, 0.6, 0.6), (0.26, 0.7, -0.7))[:3 if i in (1, 3) else 2]):
            out = a + math.pi + da if j == 0 else a + da
            gem(f"cp_c{i}{j}", h * (1.2 if i == 1 else 1.0), h * 0.22, P.M[m], 330 + i * 5 + j, (x, y, z - 0.05), P.lean(out, tilt), kit=kit, lo=0.45)
    return P.finish(kit, dist=0.35, mottle=0.08)


def build_crystal_pool_glow():
    rnd = random.Random(341)
    parts = []
    bm = bmesh.new()
    n = 28
    c = bm.verts.new((0, 0, POOL_Z))
    ring = []
    for k in range(n):
        a = TAU * k / n
        r = POOL_R * (1.0 + 0.06 * noise.noise(Vector((math.cos(a), math.sin(a), 0.3)) * 2))
        ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r * 0.9, POOL_Z)))
    for k in range(n):
        bm.faces.new((c, ring[k], ring[(k + 1) % n]))
    parts.append(P.bm_object("cpg_water", bm, P.M["pool_glow"], smooth=False))
    # a few floating glow petals
    for k in range(5):
        a, d = rnd.uniform(0, TAU), rnd.uniform(0.2, 0.7)
        s = rnd.uniform(0.05, 0.08)
        parts.append(uvsphere(f"cpg_pad{k}", 1.0, (8, 3), (math.cos(a) * d, math.sin(a) * d * 0.9, POOL_Z + 0.012), (s, s, s * 0.25),
                              mat=P.M["bulb_rose" if k % 2 else "bulb_aqua"]))
    return glow_part(join(parts, "crystal_pool_glow"))


# ---------------------------------------------------------------- 10. light fall
FALL_TOP = (0.0, -0.4, 2.9)


def build_light_fall():
    kit = P.Kit("light_fall")
    rnd = random.Random(361)
    # the crag: a chunky rock tower, set back so the light falls in front of it
    P.tiered_spire(kit, "lf_crag", 3.2, 0.7, 362, base=(0, 0.25), lean_v=(0.0, 0.1), tiers=3, sides=7)
    kit.add(P.hull_rock("lf_shoulder", (0.5, 0.42, 0.55), 363, P.M["rock"], loc=(0.55, 0.35, -0.04), rotz=0.8, n=14))
    kit.add(P.hull_rock("lf_shoulder2", (0.42, 0.36, 0.4), 364, P.M["rock"], loc=(-0.58, 0.3, -0.04), rotz=2.1, n=13))
    # the lip the light pours over
    kit.add(P.hull_rock("lf_lip", (0.3, 0.22, 0.12), 365, P.M["slate"], loc=(FALL_TOP[0], FALL_TOP[1] + 0.12, FALL_TOP[2] - 0.12), rotz=0.1, n=10, seg=1))
    crag = list(kit.objs)
    # the basin at its foot: a ring of stones
    n = 9
    stones = []
    for k in range(n):
        a = TAU * k / n
        if math.sin(a) > 0.55:      # open toward the crag
            continue
        r = rnd.uniform(0.16, 0.24)
        stones.append(kit.add(P.hull_rock(f"lf_rim{k}", (r, r * 0.8, r * 0.5), 370 + k, P.M["rock"],
                                          loc=(math.cos(a) * 0.62, -0.75 + math.sin(a) * 0.5, -0.03), rotz=a, n=10, seg=1)))
    moss_on(kit, "lf_moss", crag + stones, 380, (-1.2, 1.2, -1.4, 1.0), n_big=12, n_small=20, mat="moss", target=600)
    bvh = P.bvh_of(crag)
    # a crown of crystals on top, crystals breaking out of the crag's sides
    top = max(v.co.z for o in crag[:3] for v in o.data.vertices)
    for i, (az, tilt, h, m) in enumerate([(0.0, 0.08, 0.95, "aquamarine"), (2.2, 0.45, 0.6, "amethyst"), (-2.1, 0.5, 0.55, "aquamarine"),
                                          (0.9, 0.6, 0.42, "rose_quartz"), (-0.9, 0.7, 0.36, "citrine"), (3.4, 0.6, 0.4, "amethyst")]):
        x, y = math.cos(az) * 0.08 * (i > 0), 0.25 + math.sin(az) * 0.08 * (i > 0)
        z = P.surface_z(bvh, x, y, top=top + 2) - 0.08
        gem(f"lf_crown{i}", h, h * 0.2, P.M[m], 390 + i, (x, y, z), P.lean(az, tilt), sides=6, kit=kit, lo=0.45)
    for i, (az, zf, h, m) in enumerate([(-2.5, 0.35, 0.36, "amethyst"), (-0.6, 0.55, 0.3, "aquamarine"), (2.8, 0.25, 0.32, "rose_quartz")]):
        d = Vector((math.cos(az), math.sin(az), 0))
        o = Vector((0, 0.25, 3.2 * zf))
        hit = bvh.ray_cast(o + d * 3, -d, 4)
        if hit[0] is not None:
            gem(f"lf_side{i}", h, h * 0.22, P.M[m], 400 + i, hit[0] - d * 0.03, (d + Vector((0, 0, 0.7))).normalized(), kit=kit)
    print("LANTERN_LIGHT light_fall %.2f %.2f %.2f" % (0, -0.7, 0.6))
    return P.finish(kit, dist=0.45, mottle=0.1)


def build_light_fall_glow():
    """the falling sheet (a bowed ribbon from the lip to the basin) and the basin's glowing pool."""
    x0, y0, z0 = FALL_TOP
    bm = bmesh.new()
    rows = []
    N, Wd = 14, 0.34
    for i in range(N + 1):
        t = i / N
        # a lip spill: out a little, then down, then flaring into the basin
        y = y0 - 0.08 - 0.32 * math.sin(t * math.pi * 0.5) - 0.18 * t * t
        z = z0 - t * (z0 - 0.06)
        w = Wd * (0.55 + 0.45 * t) * (1 + 0.15 * math.sin(t * 9))
        row = [bm.verts.new((x0 + s * w, y + 0.03 * math.sin(s * 3 + t * 5), z)) for s in (-1, -0.33, 0.33, 1)]
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(3):
            bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
    # two-sided: a back copy, flipped
    sheet = P.bm_object("lfg_sheet", bm, P.M["light_flow"], smooth=True)
    back = sheet.copy()
    back.data = sheet.data.copy()
    back.data.flip_normals()
    P.link(back)
    # the basin: a glowing disc, and a soft splash ring where the light lands
    bm2 = bmesh.new()
    c = bm2.verts.new((0, -0.78, 0.07))
    ring = [bm2.verts.new((math.cos(TAU * k / 18) * 0.55, -0.78 + math.sin(TAU * k / 18) * 0.42, 0.07)) for k in range(18)]
    for k in range(18):
        bm2.faces.new((c, ring[k], ring[(k + 1) % 18]))
    pool = P.bm_object("lfg_pool", bm2, P.M["pool_glow"], smooth=False)
    splash = lathe("lfg_splash", [(0.12, 0.06), (0.32, 0.12), (0.42, 0.09), (0.3, 0.06)], seg=12, mat=P.M["light_flow"])
    splash.data.transform(Matrix.Translation((x0, -0.78, 0.0)))
    return glow_part(join([sheet, back, pool, splash], "light_fall_glow"))


# ---------------------------------------------------------------- 11. gem arch
def rock_tube(name, pts, radii, seed, seg=7, lump=0.22):
    """a natural rock limb: a tube along pts, its surface pushed in and out by noise, flat-shaded facets."""
    ob = P.sweep(name, pts, radii, seg=seg, mat=P.M["rock"])
    off = Vector((seed * 1.7, seed * 0.3, 2.1))
    for v in ob.data.vertices:
        n = v.normal.copy()
        v.co += n * (noise.noise(v.co * 1.6 + off) * lump + noise.noise(v.co * 4.0 + off) * lump * 0.35)
    for p in ob.data.polygons:
        p.use_smooth = False
    return ob


def build_gem_arch():
    kit = P.Kit("gem_arch")
    rnd = random.Random(421)
    span, H = 1.6, 3.05        # the arch's centre line: half width and apex height
    n = 18
    pts, radii = [], []
    for k in range(n + 1):
        a = math.pi + 0.1 - (math.pi + 0.2) * k / n
        pts.append(Vector((math.cos(a) * span, 0, max(-0.25, math.sin(a) * H))))
        t = abs(k / n - 0.5) * 2              # 1 at the feet, 0 at the top
        radii.append(0.3 + 0.2 * t ** 1.5 + rnd.uniform(-0.03, 0.03))
    stones = [kit.add(rock_tube("ga_arch", pts, radii, 422, lump=0.3))]
    # chunky stones riding the arch break up its line
    for k in range(1, n, 2):
        p, r = pts[k], radii[k]
        tang = (pts[k + 1] - pts[k - 1]).normalized()
        st = P.hull_rock(f"ga_blk{k}", (r * 1.1, r * 1.05, r * 0.85), 425 + k, P.M["rock"], n=11, seg=1)
        zs = [v.co.z for v in st.data.vertices]
        P.xform(st, Matrix.Translation(p + Vector((rnd.uniform(-0.05, 0.05), rnd.uniform(-0.08, 0.08), 0)))
                @ Matrix.Rotation(-math.atan2(tang.z, tang.x), 4, 'Y') @ Matrix.Rotation(rnd.uniform(-0.3, 0.3), 4, 'X')
                @ Matrix.Translation((0, 0, -(min(zs) + max(zs)) / 2)))
        stones.append(kit.add(st))
    # chunky boulders at its feet, and a couple riding the top
    for sx in (-1, 1):
        stones.append(kit.add(P.hull_rock(f"ga_foot{sx}", (0.55, 0.5, 0.42), 430 + (sx > 0), P.M["rock"], loc=(sx * (span + 0.1), 0.05, -0.05),
                                          rotz=rnd.uniform(0, TAU), n=14)))
        stones.append(kit.add(P.hull_rock(f"ga_foot2{sx}", (0.3, 0.26, 0.24), 432 + (sx > 0), P.M["rock"], loc=(sx * (span + 0.55), -0.3, -0.03),
                                          rotz=rnd.uniform(0, TAU), n=11, seg=1)))
    for k, (x, r) in enumerate(((-0.55, 0.3), (0.35, 0.26))):
        z = math.sqrt(max(0.0, 1 - (x / span) ** 2)) * H + 0.12
        st = P.hull_rock(f"ga_top{k}", (r * 1.3, r, r * 0.6), 440 + k, P.M["rock"], loc=(x, 0.02, z - r * 0.3), rotz=rnd.uniform(-0.3, 0.3), n=11, seg=1)
        stones.append(kit.add(st))
    moss_on(kit, "ga_moss", stones, 470, (-2.4, 2.4, -0.7, 0.7), n_big=16, n_small=24, target=700)
    bvh = P.bvh_of(stones)
    # gems studding the arch, all four colours: on its outer curve, its faces and its feet
    k = 0
    for i in range(16):
        t = (i + 0.5) / 16
        a = math.pi * (1 - t)
        out = Vector((math.cos(a), 0, math.sin(a)))
        side = (-1, 1)[i % 2]
        d = (out * rnd.uniform(0.5, 1.0) + Vector((0, side * rnd.uniform(0.5, 1.0), 0))).normalized()
        o = Vector((math.cos(a) * span, 0, math.sin(a) * H)) + d * 2
        hit = bvh.ray_cast(o, -d, 3)
        if hit[0] is None:
            continue
        m = GEMS[k % 4]
        h = rnd.uniform(0.3, 0.5) * (1.35 if i in (3, 8, 12) else 1.0)
        gem(f"ga_g{k}", h, h * 0.24, P.M[m], 480 + k, hit[0] - d * 0.04, (d + hit[1]).normalized(), sides=5, kit=kit)
        k += 1
    for i, (x, y, h, m, az) in enumerate([(-2.05, -0.3, 0.55, "amethyst", math.pi + 0.2), (-1.85, -0.55, 0.32, "citrine", -2.2),
                                          (2.05, -0.25, 0.48, "aquamarine", -0.2), (1.9, 0.4, 0.32, "rose_quartz", 0.7)]):
        gem(f"ga_f{i}", h, h * 0.22, P.M[m], 500 + i, (x, y, P.surface_z(bvh, x, y) - 0.05), P.lean(az, 0.4), sides=6, kit=kit)
    # a lantern hung under the keystone
    kz = H - radii[n // 2] - 0.05
    kit.add(P.sweep("ga_chain", [(0, 0, kz + 0.1), (0, 0, kz - 0.18)], 0.012, seg=4, mat=P.M["iron"]))
    P.lantern(kit, "ga_lantern", (0, 0, kz - 0.18), 0.7)
    print("LANTERN_LIGHT gem_arch %.2f %.2f %.2f" % (0, 0, kz - 0.38))
    return P.finish(kit, dist=0.4, mottle=0.1)


# ---------------------------------------------------------------- 12. bats
BAT = {"body": (0.25, 0.2, 0.38), "wing": (0.34, 0.24, 0.52), "inner": (0.72, 0.42, 0.88), "eye": (0.02, 0.015, 0.03),
       "ear": (0.5, 0.3, 0.62), "fang": (1.0, 0.97, 0.92), "cheek": (0.95, 0.5, 0.78)}


def bat_wing(name, sx, span=0.46, chord=0.26):
    """one wing: a scalloped membrane (thin slab) with finger ridges, root at x = 0, spreading along sx * X."""
    # outline in x (out), y (back): a leading edge, then three scallops between finger tips
    tips = [(0.0, -0.05), (span * 0.55, -0.1), (span, 0.02), (span * 0.82, 0.16), (span * 0.55, 0.2), (span * 0.3, 0.22), (0.05, 0.14)]
    pts = []
    for (a, b) in zip(tips, tips[1:] + tips[:1]):
        pts.append(a)
        if b[1] > 0.05 and a[1] > 0.0:   # trailing edge between fingers: scallop inward
            mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.05
            pts.append((mx, my))
    bm = bmesh.new()
    th = 0.012
    top = [bm.verts.new((sx * x, y, th)) for x, y in pts]
    bot = [bm.verts.new((sx * x, y, -th)) for x, y in pts]
    bm.faces.new(top)
    bm.faces.new(bot[::-1])
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((top[i], top[j], bot[j], bot[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    ob = P.bm_object(name, bm, P.M["bat_felt"], smooth=False)
    # a gentle upward curl out to the tips
    for v in ob.data.vertices:
        v.co.z += 0.12 * (abs(v.co.x) / span) ** 2
    ribs = []
    for k, tip in enumerate(tips[1:4]):
        x, y = tip
        z = 0.12 * (x / span) ** 2
        ribs.append(P.sweep(f"{name}_rib{k}", [(sx * 0.02, 0.0, 0.0), (sx * x * 0.5, y * 0.4 - 0.02, z * 0.3 + 0.012), (sx * x, y, z + 0.012)],
                            0.011, seg=4, mat=P.M["bat_felt"]))
    return ob, ribs


def bat_body(name, hanging=False):
    """the body, head, ears, eyes and fangs; returns (objects, colour per object)."""
    objs = []
    body = uvsphere(f"{name}_body", 1.0, (12, 8), (0, 0.0, 0), (0.1, 0.15, 0.1), mat=P.M["bat_felt"])
    objs.append((body, "body"))
    belly = uvsphere(f"{name}_belly", 1.0, (10, 6), (0, -0.02, -0.035), (0.075, 0.11, 0.07), mat=P.M["bat_felt"])
    objs.append((belly, "inner"))
    head = uvsphere(f"{name}_head", 1.0, (12, 8), (0, -0.17, 0.03), (0.095, 0.085, 0.085), mat=P.M["bat_felt"])
    objs.append((head, "body"))
    for sx in (-1, 1):
        ear = lathe(f"{name}_ear{sx}", [(0.0, 0.0), (0.04, 0.0), (0.03, 0.06), (0.0, 0.11)], seg=6, mat=P.M["bat_felt"])
        P.xform(ear, Matrix.Translation((sx * 0.055, -0.18, 0.09)) @ P.aim((sx * 0.5, 0.15, 1)) @ Matrix.Diagonal((1, 0.45, 1, 1)))
        objs.append((ear, "ear"))
        eye = uvsphere(f"{name}_eye{sx}", 0.022, (8, 5), (sx * 0.04, -0.245, 0.045), mat=P.M["bat_felt"])
        objs.append((eye, "eye"))
        ch = uvsphere(f"{name}_ch{sx}", 0.018, (6, 4), (sx * 0.06, -0.235, 0.005), (1, 0.6, 0.7), mat=P.M["bat_felt"])
        objs.append((ch, "cheek"))
        fang = lathe(f"{name}_fang{sx}", [(0.0, 0.0), (0.008, 0.0), (0.0, -0.022)], seg=4, mat=P.M["bat_felt"])
        fang.data.transform(Matrix.Translation((sx * 0.018, -0.245, -0.012)))
        objs.append((fang, "fang"))
    return objs


def colour_join(pieces, name):
    """join (object, colour key) pieces; COLOR_0 = the piece's felt colour x baked AO."""
    keys = []
    for o, k in pieces:
        keys += [k] * len(o.data.vertices)
    ob = join([o for o, _ in pieces], name)
    ao = bake_ao(ob, rays=12, dist=0.08, strength=0.5)
    set_point_colors(ob, lambda i, co, n: tuple(c * (0.55 + 0.45 * ao[i]) for c in BAT[keys[i]]) + (1.0,))
    return ob


def build_bat():
    pieces = bat_body("bat")
    for sx in (-1, 1):
        w, ribs = bat_wing(f"bat_w{sx}", sx)
        P.xform(w, Matrix.Translation((sx * 0.07, -0.02, 0.01)))
        pieces.append((w, "wing"))
        for r in ribs:
            P.xform(r, Matrix.Translation((sx * 0.07, -0.02, 0.01)))
            pieces.append((r, "body"))
    feet = P.sweep("bat_tail", [(0, 0.12, -0.01), (0, 0.2, -0.02)], 0.02, seg=4, mat=P.M["bat_felt"])
    pieces.append((feet, "body"))
    return report(colour_join(pieces, "bat"))


def sleeping_bat(name, at, scale, seed):
    """a bat hanging upside down from `at` (its feet), wrapped in its wings."""
    rnd = random.Random(seed)
    s = scale
    pieces = []
    # the cocoon: a teardrop of folded wings, its point at the feet
    wrap = lathe(f"{name}_wrap", [(0.0, 0.0), (0.04, -0.03), (0.1, -0.12), (0.12, -0.22), (0.1, -0.3), (0.06, -0.34), (0.0, -0.35)],
                 seg=10, mat=P.M["bat_felt"],
                 radial_fn=lambda r, z, phi: (r * (1 + 0.12 * abs(math.sin(phi * 2.5))), z))
    pieces.append((wrap, "wing"))
    # the head peeking out at the bottom, ears pointing down
    head = uvsphere(f"{name}_head", 1.0, (10, 7), (0, -0.05, -0.36), (0.075, 0.07, 0.07), mat=P.M["bat_felt"])
    pieces.append((head, "body"))
    for sx in (-1, 1):
        ear = lathe(f"{name}_ear{sx}", [(0.0, 0.0), (0.03, 0.0), (0.022, 0.05), (0.0, 0.09)], seg=5, mat=P.M["bat_felt"])
        P.xform(ear, Matrix.Translation((sx * 0.04, -0.04, -0.4)) @ P.aim((sx * 0.45, 0.1, -1)) @ Matrix.Diagonal((1, 0.45, 1, 1)))
        pieces.append((ear, "ear"))
        # sleepy closed eyes: little dark arcs
        lid = P.sweep(f"{name}_lid{sx}", [(sx * 0.045, -0.115, -0.37), (sx * 0.03, -0.12, -0.38), (sx * 0.015, -0.115, -0.37)], 0.006, seg=4,
                      mat=P.M["bat_felt"])
        pieces.append((lid, "eye"))
    for sx in (-1, 1):
        claw = P.sweep(f"{name}_foot{sx}", [(sx * 0.02, 0, -0.02), (sx * 0.02, 0, 0.02), (sx * 0.02, 0.02, 0.035)], 0.008, seg=4, mat=P.M["bat_felt"])
        pieces.append((claw, "body"))
    for o, _ in pieces:
        P.xform(o, Matrix.Translation(at) @ Matrix.Rotation(rnd.uniform(-0.6, 0.6), 4, 'Z') @ Matrix.Diagonal((s, s, s, 1)))
    return pieces


def build_bat_roost():
    rnd = random.Random(521)
    pieces = []
    # a leaning crag with a ledge jutting out from it: the bats sleep under the ledge
    ck = P.Kit("br_crag")
    P.tiered_spire(ck, "br_crag", 2.15, 0.55, 522, base=(-0.62, 0.05), lean_v=(0.15, 0.0), tiers=3, sides=7)
    ledge = P.hull_rock("br_ledge", (1.0, 0.46, 0.3), 523, P.M["rock"], n=16)
    zs = [v.co.z for v in ledge.data.vertices]
    P.xform(ledge, Matrix.Translation((0.0, 0.0, 2.05)) @ Matrix.Rotation(0.1, 4, 'Y') @ Matrix.Translation((0, 0, -(min(zs) + max(zs)) / 2)))
    rocks = list(ck.objs) + [ledge]
    rocks.append(P.hull_rock("br_foot0", (0.42, 0.36, 0.3), 530, P.M["rock"], loc=(-0.45, -0.3, -0.04), rotz=0.6, n=12, seg=1))
    rocks.append(P.hull_rock("br_foot1", (0.26, 0.22, 0.18), 531, P.M["rock"], loc=(0.7, 0.1, -0.03), rotz=1.6, n=10, seg=1))
    mk = P.Kit("br_tmp")
    moss = moss_on(mk, "br_moss", rocks, 533, (-1.4, 1.4, -0.6, 0.6), n_big=12, n_small=16, target=460)
    for o in rocks:
        pieces.append((o, "rock"))
    if moss:
        pieces.append((moss, "moss"))
    lb = P.bvh_of([ledge])
    # three sleeping bats under the ledge
    for k, (x, y, s) in enumerate([(0.05, 0.0, 1.0), (0.38, 0.06, 0.85), (0.68, -0.04, 0.95)]):
        hit = lb.ray_cast(Vector((x, y, 0.5)), Vector((0, 0, 1)), 3)
        pieces += sleeping_bat(f"br_bat{k}", (x, y, (hit[0].z if hit[0] is not None else 1.8) + 0.04), s, 540 + k)
    # crystals at the feet
    crystals = []
    for i, (x, y, h, m, az) in enumerate([(-1.0, -0.35, 0.42, "amethyst", math.pi + 0.3), (-0.85, -0.5, 0.26, "aquamarine", -1.4),
                                          (0.9, -0.1, 0.36, "rose_quartz", -0.2), (0.75, 0.32, 0.24, "citrine", 0.8)]):
        ob, g = gem(f"br_c{i}", h, h * 0.24, P.M[m], 550 + i, (x, y, 0.06), P.lean(az, 0.45))
        crystals.append((ob, g))
    # COLOR_0: bats keep their felt colours, the rest takes AO (crystals darken at their roots)
    keys, grads = [], []
    for o, k in pieces:
        keys += [k] * len(o.data.vertices)
        grads += [1.0] * len(o.data.vertices)
    for o, g in crystals:
        keys += ["gem"] * len(o.data.vertices)
        grads += [0.5 + 0.5 * smoothstep(0, 0.85, x) for x in g]
    ob = join([o for o, _ in pieces] + [o for o, _ in crystals], "bat_roost")
    ao = bake_ao(ob, rays=14, dist=0.3, strength=0.6, others=[P.ground()])

    def col(i, co, n):
        k = keys[i]
        if k in BAT:
            return tuple(c * (0.55 + 0.45 * ao[i]) for c in BAT[k]) + (1.0,)
        g = clamp(ao[i] * grads[i])
        return (g, g, g, 1.0)
    set_point_colors(ob, col)
    return report(ob)


# ---------------------------------------------------------------- 13. glow-worm threads
def build_glow_threads():
    rnd = random.Random(601)
    parts = []
    # a tuft of roots and a lump of rock they hang from (it sits on a rim or under a ledge)
    parts.append(P.hull_rock("gt_lump", (0.42, 0.3, 0.14), 602, P.M["rock"], loc=(0, 0, -0.1), n=11, seg=1))
    import props_mushroom as MU
    for k in range(5):
        a = rnd.uniform(0, TAU)
        p0 = Vector((math.cos(a) * 0.2, math.sin(a) * 0.12, -0.04))
        p1 = p0 + Vector((math.cos(a) * 0.15, math.sin(a) * 0.08, -0.25 - rnd.uniform(0, 0.2)))
        parts.append(MU.sweep(f"gt_root{k}", MU.catmull([p0, (p0 + p1) / 2 + Vector((0, 0, 0.04)), p1], 3), lambda t: 0.03 * (1 - 0.7 * t),
                              P.M["bark"], sides=5))
    n = 16
    silk, beads = [], []
    for k in range(n):
        x, y = rnd.uniform(-0.38, 0.38), rnd.uniform(-0.22, 0.22)
        L = rnd.uniform(0.4, 2.4) * (1.0 if k % 3 else 0.6)
        z0 = -0.08
        silk.append(P.sweep(f"gt_s{k}", [(x, y, z0), (x, y, z0 - L)], 0.006, seg=3, mat=P.M["thread_silk"], caps=(False, False)))
        # beads of glow down the thread, bigger toward the bottom; a fat drop at the end
        m = int(L / 0.22)
        for j in range(1, m + 1):
            t = j / (m + 1)
            r = 0.012 + 0.012 * t
            beads.append(uvsphere(f"gt_b{k}_{j}", r, (4, 3), (x, y, z0 - L * t), (1, 1, 1.3), mat=P.M["thread_glow"]))
        beads.append(uvsphere(f"gt_d{k}", 0.034, (6, 4), (x, y, z0 - L), (1, 1, 1.35), mat=P.M["thread_glow"]))
    ob = join(parts + silk + beads, "glow_threads")
    for p in ob.data.polygons:
        if ob.data.materials[p.material_index].name == "thread_glow":
            p.use_smooth = False
    set_point_colors(ob, lambda i, co, nn: (1.0, 1.0, 1.0, 1.0) if co.z < -0.12 else (0.75, 0.75, 0.75, 1.0))
    return report(ob)


# ---------------------------------------------------------------- 14. gem pebbles
def build_gem_pebbles():
    kit = P.Kit("gem_pebbles")
    rnd = random.Random(651)
    for k in range(7):
        a, d = rnd.uniform(0, TAU), rnd.uniform(0.0, 0.5)
        s = rnd.uniform(0.06, 0.12)
        kit.add(P.hull_rock(f"gp_peb{k}", (s, s * 0.8, s * 0.55), 652 + k, P.M["rock"], loc=(math.cos(a) * d, math.sin(a) * d, -0.01),
                            rotz=rnd.uniform(0, TAU), n=8, seg=1))
    for k in range(9):
        a, d = TAU * k / 9 + rnd.uniform(-0.3, 0.3), rnd.uniform(0.12, 0.55)
        m = P.M[GEMS[k % 4]]
        x, y = math.cos(a) * d, math.sin(a) * d
        if k % 3 == 0:     # a little cut gem lying on its side
            g = cut_gem(f"gp_cut{k}", 0.05 + 0.02 * (k % 2), m)
            P.xform(g, Matrix.Translation((x, y, 0.035)) @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z') @ Matrix.Rotation(1.2, 4, 'X'))
            kit.add(g, [0.9] * len(g.data.vertices))
        else:
            P.shard(kit, f"gp_sh{k}", x, y, rnd.uniform(0.14, 0.24), m, 670 + k, rz=a + rnd.uniform(0.8, 1.6))
    ob = P.finish(kit, dist=0.12)
    return ob


# ---------------------------------------------------------------- 15. crystal flowers
def build_crystal_flowers():
    import props_mushroom as MU
    kit = P.Kit("crystal_flowers")
    rnd = random.Random(701)
    rock = kit.add(P.hull_rock("cf_mound", (0.26, 0.22, 0.07), 702, P.M["rock"], loc=(0, 0, -0.03), n=10, seg=1))
    moss_on(kit, "cf_moss", [rock], 703, (-0.3, 0.3, -0.26, 0.26), n_big=6, n_small=8, target=220)
    for k, (ang, dist, h, m) in enumerate([(0.3, 0.05, 0.42, "rose_quartz"), (2.2, 0.16, 0.32, "aquamarine"), (-1.4, 0.18, 0.26, "citrine"),
                                           (-2.6, 0.14, 0.36, "amethyst"), (1.2, 0.22, 0.22, "rose_quartz")]):
        d = Vector((math.cos(ang), math.sin(ang), 0))
        b = d * dist + Vector((0, 0, 0.03))
        top = b + d * 0.08 + Vector((0, 0, h))
        pts = MU.catmull([b, b + Vector((0, 0, h * 0.55)) + d * 0.02, top], 3)
        kit.add(MU.sweep(f"cf_stem{k}", pts, 0.011, P.M["fern_green"], sides=4))
        # two leaves
        for j, la in enumerate((ang + 1.6, ang - 1.4)):
            q = pts[2]
            e = Vector((math.cos(la), math.sin(la), 0))
            kit.add(MU.sweep(f"cf_leaf{k}{j}", [q, q + e * 0.06 + Vector((0, 0, 0.03)), q + e * 0.11 + Vector((0, 0, 0.02))],
                             lambda t: 0.025 * math.sin(math.pi * min(t * 1.1, 1)) + 0.002, P.M["fern_green"], sides=4))
        # crystal petals radiating from the head, tipped up; a glowing heart
        n = 5
        up = (top - pts[-2]).normalized()
        for j in range(n):
            a = TAU * j / n + k
            pd = (Vector((math.cos(a), math.sin(a), 0)) + up * 0.7).normalized()
            gem(f"cf_p{k}{j}", 0.1 + 0.02 * (k == 0), 0.028, P.M[m], 720 + k * 7 + j, top, pd, sides=4, tip=1.3, lo=0.8, kit=kit, root=0.2,
                bevel=None)
        kit.add(uvsphere(f"cf_heart{k}", 0.026, (6, 4), tuple(top + up * 0.012), mat=P.M["vein_glow"]))
    return P.finish(kit, dist=0.12)


# ---------------------------------------------------------------- 16. floating gems
def cut_gem(name, r, mat, crown=0.55, pav=1.2, sides=8):
    """a brilliant-ish cut: a girdle band, a crown with a flat table, a pointed pavilion (centre at the girdle)."""
    bm = bmesh.new()
    girdle_lo = [bm.verts.new((math.cos(TAU * j / sides) * r, math.sin(TAU * j / sides) * r, -r * 0.06)) for j in range(sides)]
    girdle_hi = [bm.verts.new((math.cos(TAU * j / sides) * r, math.sin(TAU * j / sides) * r, r * 0.06)) for j in range(sides)]
    table = [bm.verts.new((math.cos(TAU * (j + 0.5) / sides) * r * 0.55, math.sin(TAU * (j + 0.5) / sides) * r * 0.55, r * crown))
             for j in range(sides)]
    apex = bm.verts.new((0, 0, -r * pav))
    for j in range(sides):
        k = (j + 1) % sides
        bm.faces.new((girdle_lo[j], girdle_lo[k], girdle_hi[k], girdle_hi[j]))
        bm.faces.new((girdle_hi[j], girdle_hi[k], table[j]))
        bm.faces.new((table[j], girdle_hi[k], table[k]))
        bm.faces.new((girdle_lo[k], girdle_lo[j], apex))
    bm.faces.new(table)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return P.bm_object(name, bm, mat, smooth=False)


def floating_gem(name, mat, r):
    ob = cut_gem(name, r, P.M[mat])
    # the light from inside: brighter toward the table, a shade darker at the point
    set_point_colors(ob, lambda i, co, n: (0.7 + 0.3 * clamp((co.z + r) / (2 * r)),) * 3 + (1.0,))
    return report(ob)


def build_floating_gem_a():
    return floating_gem("floating_gem_a", "amethyst", 0.22)


def build_floating_gem_b():
    return floating_gem("floating_gem_b", "aquamarine", 0.19)


def build_floating_gem_c():
    return floating_gem("floating_gem_c", "citrine", 0.16)


BUILD = {
    "amethyst_cluster": build_amethyst_cluster, "aquamarine_cluster": build_aquamarine_cluster,
    "rose_quartz_cluster": build_rose_quartz_cluster, "citrine_cluster": build_citrine_cluster,
    "crystal_spire": build_crystal_spire, "geode_open": build_geode_open, "cave_mushrooms": build_cave_mushrooms,
    "glow_ferns": build_glow_ferns, "crystal_lantern": build_crystal_lantern, "ore_vein_rock": build_ore_vein_rock,
    "mossy_stalagmite": build_mossy_stalagmite, "crystal_pool": build_crystal_pool, "crystal_pool_glow": build_crystal_pool_glow,
    "light_fall": build_light_fall, "light_fall_glow": build_light_fall_glow, "gem_arch": build_gem_arch,
    "bat_roost": build_bat_roost, "bat": build_bat, "glow_threads": build_glow_threads, "gem_pebbles": build_gem_pebbles,
    "crystal_flowers": build_crystal_flowers, "floating_gem_a": build_floating_gem_a, "floating_gem_b": build_floating_gem_b,
    "floating_gem_c": build_floating_gem_c,
}


def register(mod):
    """called by props_crystal: share its helpers and materials, add these parts to its build table."""
    global P
    P = mod
    mod.BUILD.update(BUILD)
