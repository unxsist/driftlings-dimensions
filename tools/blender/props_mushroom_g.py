"""The Mushroom Forest's villages, lived in (built by props_mushroom.py into assets/mushroom.glb). Drawn with the
two shared materials of props_mushroom_f.py (vfelt, vglow: colour in COLOR_0.rgb, sway in COLOR_0.a).

  hollow_tree        ~6.5 tall: a gnarled old tree with a round door and lit windows, shelf fungi, a teal
                     canopy hung with lanterns and moss
  treehouse          ~5.8 tall: a plank deck on a trunk, a little mushroom-capped hut on it, a ladder, a rope rail
                     strung with lanterns
  market_stall       ~2.6 tall: a counter under a magenta-and-cream striped awning, crates of glowing caps,
                     jars, a basket of puffballs, a hanging lantern
  tea_table          ~1.0 tall: a toadstool table laid for tea (teapot, cups, a cake, a candle), three stools
  well               ~2.4 tall: a round stone well with glowing water, a crank and bucket, a sky-blue cap roof
  little_bridge      ~3.2 long along X: an arched plank footbridge, rope rails, posts with glowing caps
  lantern_garland    ~6 long along X (posts at x = ±3, like lantern_string): curly mushroom-stem posts and seven
                     paper lanterns in every colour (they sway)
  firefly_jar        ~0.8 tall: a jar of fireflies on a mossy stump, a smaller one beside it
  wind_bells         ~2.2 tall: a crook post with a hoop of glowing glass chimes and a bell (they sway)
  lily_pond          ~3.2 across: a glowing pond in a ring of stones and moss, lily pads, lotus flowers, reeds;
                     lily_pond_pad_hub marks the big pad (a frog sits there)
Pivots at the base centre on the ground, fronts face -Y (glTF +Z).
"""
import math
import random
from mathutils import Vector, Matrix, noise

TAU = 2 * math.pi
P = None
F = None

WOOD, WOOD_D, BARK, ROPE = "#d0904c", "#7a4a2e", "#6e4630", "#c8a06a"
STONE, MOSS, MOSS_D, STEM, CREAM, IRON = "#8a86c8", "#3fae4a", "#2f9a4a", "#f4e6d4", "#fff0d8", "#4a3a58"


def tm(h, glow=False):
    return F.tm(h, glow)


# ---------------------------------------------------------------- pieces
def lantern_t(name, top, drop, h, paper, r=None, seg=7, shape="round", sway_len=1.0, tassel="#e8344a"):
    """A paper lantern hanging `drop` below `top` on a cord: dark caps, ribbed glowing paper, a tassel. It sways."""
    top = Vector(top)
    r = r or h * 0.42
    c = top - Vector((0, 0, drop))
    parts = []
    if drop > 0.02:
        parts.append(P.sweep(name + "_cord", [top, c + Vector((0, 0, 0.01))], 0.012, tm(ROPE), sides=4, caps=False))
    bh = h * 0.8
    if shape == "round":
        prof = [(0, 0), (r * 0.55, -bh * 0.02), (r * 0.9, -bh * 0.2), (r, -bh * 0.5), (r * 0.9, -bh * 0.8), (r * 0.55, -bh * 0.98), (0, -bh)]
    else:
        prof = [(0, 0), (r * 0.62, -bh * 0.02), (r * 0.72, -bh * 0.12), (r * 0.76, -bh * 0.5), (r * 0.72, -bh * 0.88), (r * 0.62, -bh * 0.98), (0, -bh)]

    def rib(i, rr, z, phi):
        return rr * (1 - 0.07 * (0.5 + 0.5 * math.cos(phi * seg))), z
    body = P.lathe_m(name + "_b", prof, seg * 2, [tm(paper, True)], radial_fn=rib)
    body.data.transform(Matrix.Translation(c - Vector((0, 0, h * 0.1))))
    parts.append(body)
    w = r * (0.5 if shape == "round" else 0.66)
    parts.append(P.H.cyl(name + "_ct", w, h * 0.1, tuple(c - Vector((0, 0, h * 0.05))), tm(WOOD_D), seg=seg))
    parts.append(P.H.cyl(name + "_cb", w * 0.9, h * 0.1, tuple(c - Vector((0, 0, h * 0.1 + bh + h * 0.03))), tm(WOOD_D), seg=seg))
    if tassel:
        b = c - Vector((0, 0, h * 0.1 + bh + h * 0.08))
        parts.append(P.H.cyl(name + "_t", h * 0.05, h * 0.3, tuple(b - Vector((0, 0, h * 0.15))), tm(tassel), seg=5, r2=h * 0.02))
    ob = P.join(parts, name)
    return F.hang(ob, top.z, sway_len)


def post_t(name, base, h, r=0.09, seed=0, hexc=WOOD_D, knob=True):
    """A slightly crooked wooden post with a rounded top. Returns (parts, top)."""
    rnd = random.Random(seed)
    b = Vector(base)
    pts = [b + Vector((0.03 * math.sin(t * 3 + seed) + rnd.uniform(-0.01, 0.01), 0.025 * math.cos(t * 2.5 + seed), h * t)) for t in (0.0, 0.35, 0.7, 1.0)]
    parts = [P.sweep(name + "_p", P.catmull(pts, 3), lambda t: r * (1.12 - 0.2 * t), tm(hexc), sides=7, cap_round=0.6)]
    if knob:
        parts.append(P.uvsphere(name + "_k", r * 1.05, (8, 5), tuple(pts[-1] + Vector((0, 0, 0.02))), (1, 1, 0.7), mat=tm(WOOD_D)))
    return parts, pts[-1]


def door_t(name, r, M4, planks=3):
    """A round plank door facing -Y, centre at the origin, then moved by M4."""
    parts = []
    for k in range(planks):
        x0 = -r + 2 * r * k / planks + 0.012
        x1 = x0 + 2 * r / planks - 0.024
        ol = []
        for i in range(5):
            x = x1 + (x0 - x1) * i / 4
            ol.append((x, math.sqrt(max(r * r - x * x, 0.0004))))
        for i in range(5):
            x = x0 + (x1 - x0) * i / 4
            ol.append((x, -math.sqrt(max(r * r - x * x, 0.0004))))
        parts.append(P.prism(f"{name}_pl{k}", ol, -0.05 - 0.012 * (k % 2), 0.02, tm(WOOD if k % 2 else "#c08040")))
    parts.append(P.H.torus(name + "_fr", r + 0.02, r * 0.14, (0, 0, 0), tm(WOOD_D), rot=(math.pi / 2, 0, 0), seg=(20, 5)))
    for z in (-r * 0.45, r * 0.45):
        w = 2 * math.sqrt(max(r * r - z * z, 0)) * 0.9
        parts.append(P.H.box(name + "_st", (w, 0.025, r * 0.12), (0, -0.075, z), tm(IRON)))
    parts.append(P.uvsphere(name + "_kn", r * 0.1, (8, 5), (r * 0.55, -0.1, 0), mat=tm("#ffc23a", True)))
    ob = P.join(parts, name)
    ob.data.transform(M4)
    return ob


def window_t(name, r, M4, glass="#ffc04a"):
    """A round lit window facing -Y (glowing glass, a wooden frame and cross, a sill), moved by M4."""
    parts = [P.H.cyl(name + "_g", r, 0.03, (0, 0, 0), tm(glass, True), seg=14, rot=(math.pi / 2, 0, 0)),
             P.H.torus(name + "_f", r + 0.01, r * 0.2, (0, -0.02, 0), tm(WOOD_D), rot=(math.pi / 2, 0, 0), seg=(14, 4)),
             P.H.box(name + "_m1", (2 * r, 0.035, r * 0.12), (0, -0.03, 0), tm(WOOD_D)),
             P.H.box(name + "_m2", (r * 0.12, 0.035, 2 * r), (0, -0.03, 0), tm(WOOD_D)),
             P.H.box(name + "_s", (r * 1.5, r * 0.5, r * 0.18), (0, -r * 0.2, -r * 1.12), tm(WOOD), bevel=0.012)]
    ob = P.join(parts, name)
    ob.data.transform(M4)
    return ob


def sagging(a, b, sag, n=16, wob=0.0):
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, i / n) + Vector((0, wob * math.sin(i / n * math.pi), -sag * 4 * (i / n) * (1 - i / n))) for i in range(n + 1)]


# ---------------------------------------------------------------- heroes
def hollow_tree(M):
    rnd = random.Random(1001)
    spine = [(0, 0, -0.3), (0.06, 0.04, 1.2), (-0.05, 0.1, 2.4), (0.04, 0.05, 3.5), (0.1, 0.0, 4.2)]
    els = F.stem_els(spine, [1.15, 0.9, 0.78, 0.72, 0.66], roots=7, root_len=(1.5, 2.1), seed=9, root_r=0.34, clear=-math.pi / 2)
    branches = [((0.1, 0.0, 4.0), (1.3, 0.3, 5.0), (2.0, 0.2, 5.6)), ((0.0, 0.1, 4.1), (-1.0, 0.5, 5.2), (-1.7, 0.6, 5.7)),
                ((0.1, 0.0, 4.2), (0.2, -0.6, 5.3), (0.4, -0.9, 6.0)), ((0.0, 0.0, 4.2), (-0.2, 0.9, 5.4), (-0.1, 1.3, 6.1))]
    for a, b, c in branches:
        els += P.T.chain([a, b, c], [0.5, 0.32, 0.2])
    trunk = F.gnarl("ht_trunk", els, "#7a4a32", res=0.06, voxel=0.05, iters=4, faces=2100)
    F.fibres(trunk, 0.07, 7, 6.5)
    door_r, door_z = 0.55, 0.78
    dc, _ = P.surface_hit(trunk, (0, -6, door_z), (0, 1, 0))
    P.press(trunk, dc, (0, -1, 0), door_r + 0.08, depth=0.12, soft=0.12)
    parts = [trunk, door_t("ht_door", door_r, Matrix.Translation((0, dc.y + 0.07, door_z)), planks=4)]
    for k, (x, y, sx, sy, sz) in enumerate([(0.0, dc.y - 0.32, 0.5, 0.25, 0.12), (0.15, dc.y - 0.75, 0.38, 0.2, 0.08)]):
        parts.append(F.blob(f"ht_step{k}", (x, y, sz * 0.4), (sx, sy, sz), STONE, seg=(12, 5), lumpy=0.12, seed=k))
    for k, (ang, z, r) in enumerate([(0.6, 2.4, 0.3), (-1.2, 3.3, 0.26), (2.2, 2.0, 0.24)]):
        d = P.wall_dir(ang)
        wc, _ = P.surface_hit(trunk, Vector((0, 0, z)) + d * 6, -d)
        P.press(trunk, wc, d, r + 0.05, depth=0.08, soft=0.08)
        parts.append(window_t(f"ht_win{k}", r, Matrix.Translation(wc - d * 0.05) @ P.orient(-d, Vector((0, 1, 0)))))
    for k, (ang, z, R) in enumerate([(1.4, 1.4, 0.4), (1.6, 1.85, 0.3), (-2.4, 1.6, 0.36), (-2.7, 2.2, 0.28), (2.8, 3.0, 0.3)]):
        d = P.wall_dir(ang)
        hit, _ = P.surface_hit(trunk, Vector((0, 0, z)) + d * 6, -d)
        if hit is not None:
            top, under = [("#25b8c8", "#6af5ff"), ("#ff8a1f", "#ffcf4a")][k % 2]
            parts.append(F.stick_bracket(F.bracket_t(f"ht_br{k}", R, top, under, seed=k + 31, seg=12), hit, d, R))
    # the canopy: soft teal-green felt clouds round the branch ends
    for k, (hexc, blobs) in enumerate([("#20a87a", [(2.0, 0.2, 5.8, 1.0), (0.4, -0.9, 6.2, 0.9), (-1.0, -0.6, 6.0, 0.8)]),
                                        ("#38c48a", [(-1.7, 0.6, 5.9, 1.05), (0.2, 0.2, 6.7, 1.2)]),
                                        ("#1a9a86", [(-0.1, 1.3, 6.3, 0.95), (1.1, 0.9, 6.2, 0.8)])]):
        els = [P.T.ell((x, y, z), s * 1.05, s, s * 0.72) for x, y, z, s in blobs]
        can = F.gnarl(f"ht_can{k}", els, hexc, res=0.08, voxel=0.07, iters=3, faces=520)
        can.data.materials[0] = tm(hexc, "soft")
        for v in can.data.vertices:
            v.co += v.normal * noise.noise(v.co * 1.6 + Vector((k, 0, 0))) * 0.12
        parts.append(can)
    # glowing fruit and lanterns hanging under the canopy; moss strands from the low branch
    for k, (x, y, z, col, shp) in enumerate([(1.6, -0.4, 5.25, "#ffc23a", "round"), (-1.4, 0.0, 5.3, "#ff4fc8", "tall"),
                                              (0.6, -1.3, 5.6, "#3ff0e0", "round"), (-0.6, -0.9, 5.4, "#ff8a2a", "round")]):
        parts.append(lantern_t(f"ht_lan{k}", (x, y, z), 0.35 + 0.1 * (k % 2), 0.36, col, shape=shp, sway_len=1.2))
    for k in range(9):
        t = k / 8
        p = Vector((0.5 + 1.2 * t, 0.25 + 0.05 * math.sin(k), 4.75 + 0.55 * t - 0.1))
        L = rnd.uniform(0.5, 1.2)
        sp = [p + Vector((0.02 * math.sin(j + k), 0.02 * math.cos(j), -L * j / 5)) for j in range(6)]
        s = P.sweep(f"ht_moss{k}", sp, lambda tt: 0.03 * (1 - 0.6 * tt), tm(MOSS if k % 2 else MOSS_D), sides=5)
        parts.append(F.hang(s, p.z, 1.4))
        parts.append(F.hang(F.blob(f"ht_mt{k}", sp[-1], (0.035, 0.035, 0.045), ["#7af5ff", "#ffe07a"][k % 2], True, seg=(6, 4)), p.z, 1.4))
    for k, (x, y, h, cr, c, g) in enumerate([(-1.4, -0.9, 0.5, 0.2, "#ff3fa8", "#ff9ae8"), (1.5, -0.8, 0.4, 0.17, "#2fa8f5", "#7af5ff"),
                                              (1.0, 1.3, 0.34, 0.14, "#ffb21f", "#ffe07a"), (-1.2, 1.1, 0.42, 0.18, "#8a3cf0", "#c79aff")]):
        o = F.toadstool(f"ht_kid{k}", h, cr, c, g, spots=CREAM, seed=k + 130, seg=8, n_spots=2)
        o.data.transform(Matrix.Translation((x, y, 0.0)))
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "hollow_tree")
    return F.finish_t(ob, dist=1.0, strength=0.7)


def treehouse(M):
    rnd = random.Random(1002)
    deck_z, R = 3.0, 1.55
    spine = [(0, 0, -0.3), (0.05, 0.02, 1.2), (-0.04, 0.05, 2.3), (0.0, 0.0, 2.9)]
    els = F.stem_els(spine, [0.75, 0.56, 0.5, 0.62], roots=6, root_len=(1.1, 1.6), seed=12, root_r=0.26, clear=-math.pi / 2)
    trunk = F.gnarl("th_trunk", els, "#7a4a32", res=0.05, voxel=0.045, iters=3, faces=1100)
    F.fibres(trunk, 0.05, 7, 3.0)
    parts = [trunk]
    # the deck: planks across a round frame, a rim beam, struts under it
    for k in range(9):
        y = -R + (k + 0.5) * 2 * R / 9
        L = 2 * math.sqrt(max(R * R - y * y, 0.01)) * 0.98
        parts.append(P.H.box(f"th_pl{k}", (L, 2 * R / 9 - 0.03, 0.1), (rnd.uniform(-0.03, 0.03), y, deck_z), tm(WOOD if k % 2 else "#c08040"), bevel=0.02))
    parts.append(P.H.torus("th_rim", R, 0.07, (0, 0, deck_z - 0.04), tm(WOOD_D), seg=(36, 6)))
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(P.sweep(f"th_strut{k}", [d * 0.4 + Vector((0, 0, 1.9)), d * 0.9 + Vector((0, 0, 2.6)), d * 1.25 + Vector((0, 0, deck_z - 0.08))],
                             0.07, tm(WOOD_D), sides=6))
    # the hut: a little stem-walled house under a magenta cap
    hr = 0.8
    wprof = [(0, 0), (hr, 0), (hr * 1.03, 0.1), (hr, 0.6), (hr * 0.94, 1.15), (hr * 0.9, 1.3), (0, 1.3)]

    def wob(i, r, z, phi):
        return r * (1 + 0.03 * math.sin(3 * phi + 0.4) + 0.015 * math.sin(7 * phi + z * 3)), z
    walls = P.lathe_m("th_walls", wprof, 28, [tm(STEM)], radial_fn=wob)
    walls.data.transform(Matrix.Translation((0.15, 0.25, deck_z + 0.05)))
    parts.append(walls)
    parts.append(door_t("th_door", 0.34, Matrix.Translation((0.15, 0.25 - hr - 0.02, deck_z + 0.45)), planks=3))
    parts.append(window_t("th_win", 0.2, Matrix.Translation((0.15, 0.25, deck_z + 0.8)) @ P.orient(-P.wall_dir(1.3), Vector((0, 1, 0)))
                          @ Matrix.Translation((0, -hr * 0.97, 0))))
    cprof = [(0, 1.15), (0.4, 1.1), (0.8, 0.95), (1.1, 0.7), (1.28, 0.42), (1.32, 0.28), (1.24, 0.22), (0.9, 0.26), (0.5, 0.3), (0, 0.32)]
    roof = F.big_cap("th_roof", cprof, "#d43fbf", "#ff8ae0", 1.32, seg=36, seed=4, wob=0.6, rim_glow_from=6)
    roof.data.transform(Matrix.Translation((0.15, 0.25, deck_z + 1.1)) @ Matrix.Rotation(math.radians(-5), 4, 'X'))
    parts.append(roof)
    parts += P.scatter_spots(roof, "th_spot", 9, (0.08, 0.17), tm(CREAM, "soft"), 5, deck_z + 1.4, Vector((0.15, 0.25, deck_z + 1.4)), seg=(10, 3))
    # the rail: posts round the edge (open at the ladder), a sagging rope strung with lanterns
    rail = []
    angs = [a for a in [-math.pi / 2 + 0.45 + k * (TAU - 0.9) / 8 for k in range(9)]]
    tops = []
    for k, a in enumerate(angs):
        d = Vector((math.cos(a), math.sin(a), 0))
        ps, top = post_t(f"th_post{k}", d * (R - 0.08) + Vector((0, 0, deck_z)), 0.62, r=0.05, seed=k)
        rail += ps
        tops.append(top - Vector((0, 0, 0.08)))
    for k in range(len(tops) - 1):
        rail.append(P.sweep(f"th_rope{k}", sagging(tops[k], tops[k + 1], 0.08, 8), 0.018, tm(ROPE), sides=5))
    parts += rail
    for k, (i, col) in enumerate([(0, "#ffc23a"), (2, "#3ff0e0"), (4, "#ff4fc8"), (6, "#a46bff"), (7, "#ff8a2a")]):
        mid = sagging(tops[i], tops[i + 1], 0.08, 8)[4]
        parts.append(lantern_t(f"th_lan{k}", mid, 0.08, 0.26, col, sway_len=0.9))
    # the ladder up the front
    foot, head = Vector((0, -R - 0.55, 0.0)), Vector((0, -R + 0.05, deck_z + 0.35))
    for sx in (-1, 1):
        off = Vector((sx * 0.24, 0, 0))
        parts.append(P.sweep(f"th_rail{sx}", [foot + off, head + off], 0.045, tm(WOOD_D), sides=6))
    n = 10
    for k in range(1, n):
        p = foot.lerp(head, k / n)
        parts.append(P.H.cyl(f"th_rung{k}", 0.03, 0.5, tuple(p), tm(WOOD), seg=6, rot=(0, math.pi / 2, 0)))
    for k, (x, y) in enumerate([(0.9, 0.9), (-1.0, 0.6)]):
        parts.append(F.blob(f"th_moss{k}", (x, y, 0.05), (0.5, 0.4, 0.13), MOSS_D, seg=(12, 6), lumpy=0.3, seed=k + 4))
    P.dbg(parts)
    ob = P.join(parts, "treehouse")
    return F.finish_t(ob, dist=0.8, strength=0.7)


# ---------------------------------------------------------------- village
def market_stall(M):
    rnd = random.Random(1003)
    parts = []
    W, D = 2.2, 1.0
    # the counter: a plank box, a thick top board
    parts.append(P.H.box("ms_top", (W + 0.1, 0.62, 0.09), (0, -0.2, 0.95), tm(WOOD), bevel=0.025))
    for k in range(8):
        x = -W / 2 + (k + 0.5) * W / 8
        parts.append(P.H.box(f"ms_fr{k}", (W / 8 - 0.02, 0.06, 0.88), (x, -0.5, 0.46), tm(WOOD if k % 2 else "#c08040"), bevel=0.012))
    parts.append(P.H.box("ms_back", (W, 0.5, 0.86), (0, -0.15, 0.45), tm(WOOD_D)))
    # posts and the striped awning
    posts = []
    for sx in (-1, 1):
        for y, h in ((-0.52, 2.1), (0.52, 2.45)):
            ps, top = post_t(f"ms_post{sx}{y}", (sx * (W / 2 + 0.02), y, 0), h, r=0.06, seed=int(sx * 3 + y * 10), knob=False)
            posts += ps
    parts += posts
    stripes = 8
    z0, z1, y0, y1 = 2.5, 2.05, 0.62, -0.8
    slope = math.atan2(z0 - z1, y0 - y1)
    L = math.hypot(z0 - z1, y0 - y1)
    for k in range(stripes):
        x = -W / 2 - 0.15 + (k + 0.5) * (W + 0.3) / stripes
        col = "#e0409a" if k % 2 == 0 else CREAM
        s = P.H.box(f"ms_aw{k}", ((W + 0.3) / stripes + 0.005, L, 0.05), (0, 0, 0), tm(col), bevel=0.01)
        s.data.transform(Matrix.Translation((x, (y0 + y1) / 2, (z0 + z1) / 2)) @ Matrix.Rotation(-slope, 4, 'X'))
        # a little billow along each stripe
        for v in s.data.vertices:
            v.co.z += 0.04 * math.sin((v.co.y - y1) / (y0 - y1) * math.pi)
        parts.append(s)
        # a scalloped flap hanging off the front edge
        fl = P.H.cyl(f"ms_fl{k}", (W + 0.3) / stripes * 0.5, 0.04, (0, 0, 0), tm(col if k % 2 else "#ffc23a"), seg=10, rot=(math.pi / 2, 0, 0))
        for v in fl.data.vertices:
            if v.co.z > 0:
                v.co.z = 0
        fl.data.transform(Matrix.Translation((x, y1 - 0.01, z1 - 0.01)))
        parts.append(fl)
    # goods: crates of glowing caps, jars, a basket of puffballs
    for k, (x, col) in enumerate([(-0.7, "#ffc23a"), (0.05, "#3ff0e0"), (0.7, "#ff4fc8")]):
        parts.append(P.H.box(f"ms_crate{k}", (0.48, 0.38, 0.18), (x, -0.25, 1.08), tm(WOOD_D), bevel=0.015))
        for j in range(5):
            cx = x + (j % 3 - 1) * 0.13 + rnd.uniform(-0.02, 0.02)
            cy = -0.25 + (j // 3 - 0.5) * 0.13
            parts.append(F.blob(f"ms_cap{k}{j}", (cx, cy, 1.2), (0.08, 0.08, 0.05), col, True, seg=(8, 4)))
    for k, (x, col) in enumerate([(-0.95, "#a46bff"), (-0.98, "#7af5ff"), (0.98, "#ffe07a")]):
        y = -0.05 + 0.13 * (k % 2)
        parts.append(P.lathe_m(f"ms_jar{k}", [(0, 0), (0.06, 0), (0.075, 0.05), (0.075, 0.14), (0.05, 0.18), (0, 0.18)], 10, [tm(col, True)]))
        parts[-1].data.transform(Matrix.Translation((x, y, 0.995)))
        parts.append(P.H.cyl(f"ms_lid{k}", 0.055, 0.04, (x, y, 1.2), tm("#c89a6a"), seg=8))
    parts.append(P.H.torus("ms_basket", 0.24, 0.05, (0.45, -1.05, 0.12), tm("#c8a06a"), seg=(16, 5)))
    parts.append(P.H.cyl("ms_bbase", 0.22, 0.14, (0.45, -1.05, 0.06), tm("#b08850"), seg=12, r2=0.2))
    for j, (dx, dy, c) in enumerate([(0, 0, CREAM), (0.1, 0.07, "#ffc89a"), (-0.09, 0.05, "#e4ccff"), (0.02, -0.1, CREAM)]):
        parts.append(F.blob(f"ms_puff{j}", (0.45 + dx, -1.05 + dy, 0.2), (0.09, 0.09, 0.08), c, seg=(8, 6)))
    parts.append(F.blob("ms_sack", (-0.85, -0.95, 0.22), (0.24, 0.2, 0.25), "#c8a06a", seg=(10, 7), lumpy=0.15, seed=2))
    parts.append(F.blob("ms_sacktop", (-0.85, -0.95, 0.5), (0.08, 0.07, 0.07), "#c8a06a", seg=(6, 4)))
    # a sign on top and a lantern hanging off the awning
    parts.append(P.H.box("ms_sign", (0.8, 0.06, 0.3), (0, 0.55, 2.68), tm(WOOD), bevel=0.02))
    parts.append(F.blob("ms_signcap", (0, 0.5, 2.71), (0.13, 0.03, 0.07), "#e0409a", seg=(8, 4)))
    parts.append(P.H.box("ms_signstem", (0.05, 0.03, 0.08), (0, 0.5, 2.62), tm(CREAM)))
    parts.append(lantern_t("ms_lan", (0.85, -0.78, 2.04), 0.25, 0.34, "#ffc23a", sway_len=1.0))
    parts.append(lantern_t("ms_lan2", (-0.85, -0.78, 2.04), 0.18, 0.28, "#ff4fc8", shape="tall", sway_len=1.0))
    P.dbg(parts)
    ob = P.join(parts, "market_stall")
    return F.finish_t(ob, dist=0.4, strength=0.65)


def tea_table(M):
    parts = []
    # the table: a toadstool with a flat gold top
    parts.append(P.lathe_m("tt_stem", [(0, 0), (0.2, 0), (0.17, 0.08), (0.12, 0.35), (0.13, 0.62), (0, 0.64)], 14, [tm(STEM)]))
    top = F.big_cap("tt_top", [(0, 0.74), (0.3, 0.745), (0.5, 0.735), (0.6, 0.7), (0.62, 0.66), (0.58, 0.61), (0.4, 0.6), (0, 0.62)],
                    "#ffb21f", "#ffe07a", 0.62, seg=28, seed=2, wob=0.25, rim_glow_from=4)
    parts.append(top)
    for k in range(7):
        a = TAU * k / 7 + 0.3
        parts.append(F.blob(f"tt_spot{k}", (math.cos(a) * 0.55, math.sin(a) * 0.55, 0.69), (0.045, 0.045, 0.02), CREAM, seg=(6, 3)))
    z = 0.745
    # the teapot
    pot = P.lathe_m("tt_pot", [(0, 0), (0.08, 0), (0.12, 0.04), (0.13, 0.09), (0.11, 0.15), (0.06, 0.18), (0, 0.18)], 14, [tm("#d43fbf")])
    pot.data.transform(Matrix.Translation((0, 0.05, z)))
    parts.append(pot)
    parts.append(P.uvsphere("tt_knob", 0.025, (6, 4), (0, 0.05, z + 0.2), mat=tm("#ffc23a")))
    parts.append(P.sweep("tt_spout", [Vector((0.1, 0.05, z + 0.06)), Vector((0.17, 0.05, z + 0.1)), Vector((0.21, 0.05, z + 0.16))],
                         lambda t: 0.025 * (1 - 0.4 * t), tm("#d43fbf"), sides=6))
    parts.append(P.sweep("tt_handle", [Vector((-0.11, 0.05, z + 0.13)), Vector((-0.18, 0.05, z + 0.12)), Vector((-0.19, 0.05, z + 0.06)),
                                       Vector((-0.12, 0.05, z + 0.04))], 0.014, tm("#ffc23a"), sides=5))
    # cups and saucers round it
    for k, (a, col) in enumerate([(-1.9, "#2fa8f5"), (-0.6, "#5cc23a"), (0.9, "#ff8a2a"), (2.4, "#a46bff")]):
        x, y = math.cos(a) * 0.38, math.sin(a) * 0.38
        parts.append(P.H.cyl(f"tt_sau{k}", 0.075, 0.015, (x, y, z + 0.008), tm(CREAM), seg=10))
        cup = P.lathe_m(f"tt_cup{k}", [(0, 0.015), (0.035, 0.015), (0.05, 0.04), (0.055, 0.075), (0.045, 0.072), (0.04, 0.03), (0, 0.03)], 10,
                        [tm(col)])
        cup.data.transform(Matrix.Translation((x, y, z)))
        parts.append(cup)
        parts.append(P.H.cyl(f"tt_tea{k}", 0.042, 0.005, (x, y, z + 0.068), tm("#ffb050", True), seg=8))
    # a little cake with a glowing berry, and a candle
    cake = P.lathe_m("tt_cake", [(0, 0), (0.11, 0), (0.11, 0.06), (0.1, 0.07), (0.07, 0.07), (0.07, 0.11), (0, 0.115)], 12,
                     [tm("#ff7ab0"), tm(CREAM)], band=[0, 0, 1, 1, 0, 1])
    cake.data.transform(Matrix.Translation((0.18, -0.2, z)))
    parts.append(cake)
    parts.append(F.blob("tt_berry", (0.18, -0.2, z + 0.135), (0.025,) * 3, "#ff3f6a", True, seg=(6, 4)))
    parts.append(P.H.cyl("tt_candle", 0.022, 0.14, (-0.22, -0.18, z + 0.07), tm(CREAM), seg=6))
    flame = F.blob("tt_flame", (-0.22, -0.18, z + 0.17), (0.02, 0.02, 0.035), "#ffc23a", True, seg=(6, 4))
    parts.append(F.rise(flame, z + 0.14, 0.4, 0.4))
    # three toadstool stools
    for k, (a, c, g) in enumerate([(-2.6, "#2fa8f5", "#7af5ff"), (-0.5, "#8a3cf0", "#c79aff"), (1.6, "#ff6a1a", "#ffb050")]):
        st = F.toadstool(f"tt_stool{k}", 0.34, 0.2, c, g, spots=CREAM, seed=k + 150, seg=10, n_spots=3)
        st.data.transform(Matrix.Translation((math.cos(a) * 0.9, math.sin(a) * 0.9, 0)))
        parts.append(st)
    parts.append(F.blob("tt_moss", (0, 0, 0.02), (0.5, 0.45, 0.05), MOSS_D, seg=(12, 5), lumpy=0.3, seed=7))
    P.dbg(parts)
    ob = P.join(parts, "tea_table")
    return F.finish_t(ob, dist=0.2, strength=0.6)


def well(M):
    parts = []
    parts.append(P.lathe_m("wl_core", [(0.5, 0.7), (0.66, 0.7), (0.66, 0.0), (0.5, 0.0)], 20, [tm("#5a5890")]))
    for row in range(3):
        n = 11
        for k in range(n):
            a = TAU * (k + 0.5 * (row % 2)) / n
            st = P.stone_block(f"wl_st{row}_{k}", (0.36, 0.22, 0.22), (0, 0, 0), tm(STONE if (k + row) % 3 else "#9a96d8"), n=3.5,
                               wobble=0.015, seed=row * 11 + k, cuts=(2, 2, 2))
            st.data.transform(Matrix.Translation((math.cos(a) * 0.68, math.sin(a) * 0.68, row * 0.235)) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z'))
            parts.append(st)
    parts.append(P.H.torus("wl_lip", 0.62, 0.1, (0, 0, 0.74), tm("#9a96d8"), seg=(28, 6)))
    for k, a in enumerate((0.4, 2.2, 4.0)):
        parts.append(F.blob(f"wl_moss{k}", (math.cos(a) * 0.62, math.sin(a) * 0.62, 0.82), (0.2, 0.14, 0.06), MOSS, seg=(8, 4), lumpy=0.3, seed=k))
    parts.append(P.H.cyl("wl_water", 0.53, 0.02, (0, 0, 0.5), tm("#20c0e0", True), seg=20))
    # posts, crossbar, crank, rope and bucket
    for sx in (-1, 1):
        ps, top = post_t(f"wl_post{sx}", (sx * 0.68, 0, 0.0), 1.95, r=0.07, seed=sx + 5, knob=False)
        parts += ps
    parts.append(P.H.cyl("wl_bar", 0.06, 1.55, (0, 0, 1.62), tm(WOOD), seg=8, rot=(0, math.pi / 2, 0)))
    parts.append(P.sweep("wl_crank", [Vector((0.78, 0, 1.62)), Vector((0.86, 0, 1.62)), Vector((0.86, -0.18, 1.62)), Vector((0.95, -0.18, 1.62))],
                         0.022, tm(IRON), sides=5))
    parts.append(P.H.torus("wl_coil", 0.075, 0.02, (0.05, 0, 1.62), tm(ROPE), rot=(0, math.pi / 2, 0), seg=(10, 4)))
    rope = P.sweep("wl_rope", [Vector((0.05, 0, 1.56)), Vector((0.05, 0, 1.2))], 0.015, tm(ROPE), sides=4)
    bucket = P.lathe_m("wl_bucket", [(0, 0), (0.12, 0), (0.15, 0.2), (0.13, 0.2), (0.11, 0.03), (0, 0.03)], 12, [tm(WOOD)])
    bucket.data.transform(Matrix.Translation((0.05, 0, 0.98)))
    parts += [rope, bucket, P.H.torus("wl_band", 0.14, 0.012, (0.05, 0, 1.06), tm(IRON), seg=(12, 3)),
              P.sweep("wl_bail", [Vector((-0.08, 0, 1.17)), Vector((0.05, 0, 1.22)), Vector((0.18, 0, 1.17))], 0.01, tm(IRON), sides=4)]
    for o in (rope, bucket, parts[-2], parts[-1]):
        F.hang(o, 1.56, 1.2, 0.5)
    # the roof: a sky-blue cap with white spots and a glowing rim
    cprof = [(0, 2.62), (0.35, 2.58), (0.7, 2.45), (0.95, 2.25), (1.08, 2.04), (1.1, 1.94), (1.02, 1.9), (0.7, 1.95), (0.3, 2.0), (0, 2.02)]
    roof = F.big_cap("wl_roof", cprof, "#2fa8f5", "#7af5ff", 1.1, seg=32, seed=8, wob=0.6, rim_glow_from=6)
    parts.append(roof)
    parts += P.scatter_spots(roof, "wl_spot", 8, (0.07, 0.15), tm("#ffffff", "soft"), 9, 2.2, Vector((0, 0, 2.1)), seg=(10, 3))
    parts.append(F.blob("wl_step", (0.0, -0.95, 0.04), (0.35, 0.18, 0.07), STONE, seg=(10, 4), lumpy=0.15, seed=3))
    P.dbg(parts)
    ob = P.join(parts, "well")
    return F.finish_t(ob, dist=0.35, strength=0.65)


def little_bridge(M):
    parts = []
    L, H = 3.0, 0.42
    n = 10

    def arch(t):
        return Vector((-L / 2 + L * t, 0, 0.1 + H * math.sin(math.pi * t)))
    for k in range(n):
        t = (k + 0.5) / n
        p = arch(t)
        slope = math.atan(H * math.pi / L * math.cos(math.pi * t))
        pl = P.rounded_box(f"lb_pl{k}", (L / n - 0.025, 0.95 + 0.06 * (k % 2), 0.07), tm(WOOD if k % 2 else "#c08040"), n=4.0, cuts=(3, 3, 1))
        pl.data.transform(Matrix.Translation(p) @ Matrix.Rotation(-slope, 4, 'Y') @ Matrix.Rotation(0.03 * math.sin(k * 2.1), 4, 'Z'))
        parts.append(pl)
    for sy in (-1, 1):
        pts = [arch(i / 16) + Vector((0, sy * 0.36, -0.07)) for i in range(17)]
        parts.append(P.sweep(f"lb_beam{sy}", pts, 0.05, tm(WOOD_D), sides=6))
    tops = {}
    for sx in (-1, 1):
        for sy in (-1, 1):
            ps, top = post_t(f"lb_post{sx}{sy}", (sx * (L / 2 - 0.08), sy * 0.52, 0.0), 0.85, r=0.06, seed=sx * 2 + sy, knob=False)
            parts += ps
            tops[(sx, sy)] = top
            c = F.toadstool(f"lb_cap{sx}{sy}", 0.06, 0.1, "#25b8c8", "#7af5ff", seed=sx + sy + 160, seg=8)
            c.data.transform(Matrix.Translation(top - Vector((0, 0, 0.02))))
            parts.append(c)
    for sy in (-1, 1):
        a, b = tops[(-1, sy)] - Vector((0, 0, 0.12)), tops[(1, sy)] - Vector((0, 0, 0.12))
        pts = [a.lerp(b, i / 16) + Vector((0, 0, H * 0.75 * math.sin(math.pi * i / 16) - 0.04 * math.sin(math.pi * i / 8) ** 2)) for i in range(17)]
        parts.append(P.sweep(f"lb_rope{sy}", pts, 0.02, tm(ROPE), sides=5))
    for k, (x, y) in enumerate([(-1.45, 0.3), (1.5, -0.35), (-1.55, -0.45)]):
        parts.append(F.blob(f"lb_moss{k}", (x, y, 0.05), (0.26, 0.2, 0.08), MOSS_D, seg=(9, 5), lumpy=0.3, seed=k + 2))
    P.dbg(parts)
    ob = P.join(parts, "little_bridge")
    return F.finish_t(ob, dist=0.3, strength=0.6)


def lantern_garland(M):
    parts = []
    tops = []
    for k, (sx, cap, gill) in enumerate([(-1, "#8a3cf0", "#c79aff"), (1, "#ffb21f", "#ffe07a")]):
        b = Vector((sx * 3.0, 0, 0))
        ctrl = [b, b + Vector((sx * 0.08, 0.04, 0.8)), b + Vector((-sx * 0.1, -0.03, 1.6)), b + Vector((sx * 0.05, 0, 2.3))]
        parts.append(P.sweep(f"lg_stem{k}", P.catmull(ctrl, 4), lambda t: 0.17 * (1.3 - 0.4 * t), tm(STEM), sides=10, cap_round=0.4))
        c = F.toadstool(f"lg_cap{k}", 0.08, 0.5, cap, gill, spots=CREAM, seed=k + 170, seg=16, n_spots=5)
        c.data.transform(Matrix.Translation(ctrl[-1] - Vector((0, 0, 0.05))))
        parts.append(c)
        parts.append(F.blob(f"lg_moss{k}", b + Vector((0, 0, 0.04)), (0.28, 0.24, 0.09), MOSS_D, seg=(9, 5), lumpy=0.3, seed=k))
        for j, (h, cc, gg) in enumerate([(0.3, "#ff3fa8", "#ff9ae8"), (0.2, "#2fa8f5", "#7af5ff")]):
            o = F.toadstool(f"lg_kid{k}{j}", h, h * 0.45, cc, gg, seed=k * 3 + j + 175, seg=8)
            o.data.transform(Matrix.Translation(b + Vector((0.25 * (j * 2 - 1), -0.2, 0))))
            parts.append(o)
        tops.append(ctrl[-2] + Vector((-sx * 0.05, 0, 0.3)))
    a, b = tops[0] + Vector((0.08, 0, 0)), tops[1] - Vector((0.08, 0, 0))
    rope = sagging(a, b, 0.6, 30, wob=0.03)
    parts.append(P.sweep("lg_rope", rope, 0.022, tm(ROPE), sides=5))
    cols = ["#ff4fc8", "#ffc23a", "#3ff0e0", "#a46bff", "#4ab8ff", "#ff8a2a", "#ff7ab0"]
    for k in range(7):
        t = (k + 1) / 8
        p = rope[int(round(t * 30))]
        shape = "tall" if k % 3 == 1 else "round"
        h = 0.56 if k % 2 == 0 else 0.46
        parts.append(P.uvsphere(f"lg_knot{k}", 0.035, (5, 3), tuple(p), mat=tm(ROPE)))
        parts.append(lantern_t(f"lg_lan{k}", p, 0.1 + 0.06 * (k % 3), h, cols[k], shape=shape, sway_len=1.0,
                               tassel=["#e8344a", "#ffc23a", "#3a2fb4"][k % 3]))
    P.dbg(parts)
    ob = P.join(parts, "lantern_garland")
    return F.finish_t(ob, dist=0.3, strength=0.6)


def jar(name, base, h, glass, bugs, seed):
    """A glass jar of fireflies: glowing glass, brighter bugs on it, a cork, a string handle."""
    base = Vector(base)
    r = h * 0.42
    parts = [P.lathe_m(name + "_g", [(0, 0), (r * 0.85, 0), (r, h * 0.12), (r, h * 0.72), (r * 0.7, h * 0.86), (r * 0.62, h * 0.92), (0, h * 0.92)], 14,
                       [tm(glass, True)])]
    parts[0].data.transform(Matrix.Translation(base))
    parts.append(P.H.cyl(name + "_cork", r * 0.6, h * 0.16, tuple(base + Vector((0, 0, h * 0.98))), tm("#c89a6a"), seg=10))
    parts.append(P.sweep(name + "_handle", [base + Vector((-r * 0.62, 0, h * 0.88)), base + Vector((0, 0, h * 1.3)), base + Vector((r * 0.62, 0, h * 0.88))],
                         0.008, tm(ROPE), sides=4))
    rnd = random.Random(seed)
    for k in range(7):
        a, z = rnd.uniform(0, TAU), rnd.uniform(0.18, 0.7) * h
        parts.append(F.blob(f"{name}_bug{k}", base + Vector((math.cos(a) * r * 1.01, math.sin(a) * r * 1.01, z)), (h * 0.04,) * 3, bugs, True, seg=(5, 3)))
    return parts


def firefly_jar(M):
    parts = [P.sweep("fj_stump", [Vector((0, 0, 0)), Vector((0, 0, 0.36))], lambda t: 0.24 * (1.1 - 0.15 * t), tm(BARK), sides=12, cap_round=0.05)]
    for v in parts[0].data.vertices:
        v.co += v.normal * 0.02 * math.sin(math.atan2(v.co.y, v.co.x) * 11)
    parts.append(P.H.cyl("fj_ring", 0.22, 0.02, (0, 0, 0.37), tm("#d8a86a"), seg=12))
    parts.append(F.blob("fj_moss", (0.06, 0.08, 0.38), (0.13, 0.1, 0.04), MOSS, seg=(8, 4), lumpy=0.3, seed=1))
    parts += jar("fj_big", (0, -0.02, 0.38), 0.34, "#78c890", "#fff07a", 1)
    parts += jar("fj_small", (0.38, -0.2, 0.0), 0.22, "#6aa0e0", "#7af5ff", 2)
    parts.append(F.blob("fj_moss2", (0.2, 0.25, 0.03), (0.3, 0.2, 0.06), MOSS_D, seg=(9, 4), lumpy=0.3, seed=2))
    P.dbg(parts)
    ob = P.join(parts, "firefly_jar")
    return F.finish_t(ob, dist=0.15, strength=0.6)


def wind_bells(M):
    parts = []
    crook = [Vector((0, 0, 0)), Vector((0.03, 0.0, 0.9)), Vector((-0.02, 0.0, 1.7)), Vector((0.1, 0.0, 2.15)), Vector((0.35, 0.0, 2.25)),
             Vector((0.55, 0.0, 2.12)), Vector((0.58, 0.0, 2.0))]
    parts.append(P.sweep("wb_post", P.catmull(crook, 4), lambda t: 0.065 * (1.2 - 0.5 * t), tm(WOOD_D), sides=7))
    hub = Vector((0.58, 0, 1.98))
    parts.append(F.hang(P.sweep("wb_cord", [hub, hub - Vector((0, 0, 0.18))], 0.01, tm(ROPE), sides=4), hub.z, 1.0, 0.2))
    ring_c = hub - Vector((0, 0, 0.2))
    ring = P.H.torus("wb_hoop", 0.2, 0.018, tuple(ring_c), tm("#ffc23a"), seg=(18, 4))
    parts.append(F.hang(ring, hub.z, 1.0, 0.2))
    cols = ["#7af5ff", "#ff9ae8", "#ffe07a", "#b8ff7a", "#c79aff", "#4ab8ff"]
    for k in range(6):
        a = TAU * k / 6
        top = ring_c + Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, 0))
        L = 0.3 + 0.08 * ((k * 3) % 4)
        th = P.sweep(f"wb_th{k}", [top, top - Vector((0, 0, 0.1))], 0.005, tm(ROPE), sides=3)
        ch = P.H.cyl(f"wb_ch{k}", 0.028, L, tuple(top - Vector((0, 0, 0.1 + L / 2))), tm(cols[k], True), seg=8)
        for o in (th, ch):
            F.hang(o, hub.z, 0.8)
        parts += [th, ch]
    bell = P.lathe_m("wb_bell", [(0, 0.17), (0.05, 0.16), (0.08, 0.1), (0.11, 0.0), (0.1, -0.01), (0.07, 0.08), (0, 0.1)], 12, [tm("#ffb21f")])
    bell.data.transform(Matrix.Translation(ring_c - Vector((0, 0, 0.32))))
    clap = F.blob("wb_clap", ring_c - Vector((0, 0, 0.34)), (0.03,) * 3, "#ffe07a", True, seg=(6, 4))
    stem = P.sweep("wb_bstem", [ring_c, ring_c - Vector((0, 0, 0.16))], 0.006, tm(ROPE), sides=3)
    sail = F.blob("wb_sail", ring_c - Vector((0, 0, 0.62)), (0.06, 0.012, 0.12), "#3fae4a", seg=(8, 4))
    sails = P.sweep("wb_sstr", [ring_c - Vector((0, 0, 0.36)), ring_c - Vector((0, 0, 0.5))], 0.004, tm(ROPE), sides=3)
    for o in (bell, clap, stem, sail, sails):
        F.hang(o, hub.z, 0.8)
    parts += [bell, clap, stem, sail, sails]
    for k, (x, y, s) in enumerate([(0.15, -0.12, 0.1), (-0.14, 0.1, 0.08)]):
        parts.append(F.blob(f"wb_st{k}", (x, y, s * 0.4), (s, s * 0.85, s * 0.6), STONE, seg=(8, 5), lumpy=0.25, seed=k))
    parts.append(F.blob("wb_moss", (0, 0, 0.03), (0.22, 0.2, 0.06), MOSS_D, seg=(9, 5), lumpy=0.3, seed=3))
    P.dbg(parts)
    ob = P.join(parts, "wind_bells")
    return F.finish_t(ob, dist=0.2, strength=0.6)


def pad(name, c, r, hexc, rot, notch=0.5):
    """A lily pad: a flat disc with a notch cut in."""
    import bmesh
    import bpy
    bm = bmesh.new()
    n = 16
    top = [bm.verts.new((0, 0, 0.012))]
    bot = [bm.verts.new((0, 0, 0.0))]
    ring_t, ring_b = [], []
    for j in range(n + 1):
        a = notch / 2 + (TAU - notch) * j / n
        rr = r * (1 + 0.04 * math.sin(a * 3))
        ring_t.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, 0.012)))
        ring_b.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, 0.0)))
    for j in range(n):
        bm.faces.new((top[0], ring_t[j], ring_t[j + 1]))
        bm.faces.new((bot[0], ring_b[j + 1], ring_b[j]))
        bm.faces.new((ring_t[j], ring_b[j], ring_b[j + 1], ring_t[j + 1]))
    bm.faces.new((top[0], bot[0], ring_b[0], ring_t[0]))
    bm.faces.new((top[0], ring_t[n], ring_b[n], bot[0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(tm(hexc, "soft"))
    ob = P.mesh_object(name, me)
    ob.data.transform(Matrix.Translation(Vector(c)) @ Matrix.Rotation(rot, 4, 'Z'))
    return ob


def lily_pond(M):
    rnd = random.Random(1010)
    parts = []
    R = 1.35

    def shore(i, r, z, phi):
        return r * (1 + 0.12 * math.sin(2 * phi + 0.5) + 0.06 * math.sin(3 * phi + 1.7)), z
    water = P.lathe_m("lp_water", [(0, 0.05), (R * 0.55, 0.05), (R, 0.05), (R * 1.04, 0.0), (0, -0.02)], 40,
                      [tm("#1d4fd8", "soft"), tm("#1fa8e0", "soft"), tm("#0c3a6a")], band=[0, 1, 2, 2], radial_fn=shore)
    parts.append(water)
    # stones and moss round the shore
    for k in range(18):
        a = TAU * k / 18 + rnd.uniform(-0.08, 0.08)
        rr = R * (1 + 0.12 * math.sin(2 * a + 0.5) + 0.06 * math.sin(3 * a + 1.7)) + rnd.uniform(0.0, 0.08)
        s = rnd.uniform(0.12, 0.2)
        if k % 3 == 2:
            parts.append(F.blob(f"lp_moss{k}", (math.cos(a) * rr, math.sin(a) * rr, 0.04), (s * 1.4, s, s * 0.45), "#5cd83a" if k % 2 else MOSS,
                                "soft", seg=(9, 4), lumpy=0.3, seed=k))
        else:
            parts.append(F.blob(f"lp_st{k}", (math.cos(a) * rr, math.sin(a) * rr, s * 0.3), (s, s * 0.85, s * 0.6), "#a8a4f0", "soft", seg=(8, 5),
                                lumpy=0.25, seed=k))
    # pads and lotus flowers
    pads = [((0.45, -0.3), 0.32, 0.4), ((-0.5, 0.25), 0.26, 2.0), ((-0.2, -0.6), 0.2, 4.0), ((0.6, 0.45), 0.22, 3.1), ((-0.75, -0.2), 0.16, 1.1),
            ((0.05, 0.6), 0.18, 5.2)]
    for k, ((x, y), r, rot) in enumerate(pads):
        parts.append(pad(f"lp_pad{k}", (x, y, 0.055), r, "#5cd83a" if k % 2 else "#3fc23a", rot))
    for k, ((x, y), col, cen) in enumerate([((-0.5, 0.25), "#ff7ad8", "#ffe07a"), ((0.6, 0.45), "#ffd24a", "#ff8a2a")]):
        base = Vector((x + 0.04, y - 0.03, 0.07))
        for j in range(7):
            a = TAU * j / 7
            d = Vector((math.cos(a), math.sin(a), 0))
            p = F.blob(f"lp_pet{k}{j}", base + d * 0.06 + Vector((0, 0, 0.04)), (0.07, 0.035, 0.022), col, True, seg=(7, 4),
                       rot=Matrix.Rotation(a, 3, 'Z') @ Matrix.Rotation(-0.6, 3, 'Y'))
            parts.append(p)
        parts.append(F.blob(f"lp_cen{k}", base + Vector((0, 0, 0.05)), (0.035, 0.035, 0.025), cen, True, seg=(6, 4)))
    # reeds with glowing tips on the far side
    for k in range(8):
        a = 1.0 + k * 0.17 + rnd.uniform(-0.05, 0.05)
        rr = R * 0.95 + rnd.uniform(-0.05, 0.1)
        b = Vector((math.cos(a) * rr, math.sin(a) * rr, 0.02))
        h = rnd.uniform(0.6, 1.0)
        top = b + Vector((rnd.uniform(-0.08, 0.08), rnd.uniform(-0.05, 0.05), h))
        st = P.sweep(f"lp_reed{k}", [b, b.lerp(top, 0.5) + Vector((0.02, 0, 0)), top], lambda t: 0.014 * (1 - 0.5 * t), tm("#2a8a4a"), sides=4)
        tip = F.blob(f"lp_tip{k}", top - Vector((0, 0, 0.08)), (0.03, 0.03, 0.08), "#ff8a2a" if k % 3 else "#7af5ff", k % 3 == 0, seg=(6, 4))
        for o in (st, tip):
            F.rise(o, 0.05, 1.2, 0.6)
        parts += [st, tip]
    P.dbg(parts)
    ob = P.join(parts, "lily_pond")
    P.E.HUBS["lily_pond_pad_hub"] = Vector((0.45, -0.3, 0.07))
    return F.finish_t(ob, dist=0.2, strength=0.55)


PARTS_G = [
    ("hollow_tree", hollow_tree), ("treehouse", treehouse), ("market_stall", market_stall), ("tea_table", tea_table), ("well", well),
    ("little_bridge", little_bridge), ("lantern_garland", lantern_garland), ("firefly_jar", firefly_jar), ("wind_bells", wind_bells),
    ("lily_pond", lily_pond),
]
VIEWS_G = {
    "hollow_tree": ((0.55, -1.7, 0.35), 3.0), "treehouse": ((0.55, -1.7, 0.4), 2.8), "market_stall": ((0.5, -1.7, 0.5), 1.3),
    "tea_table": ((0.5, -1.7, 0.8), 0.6), "well": ((0.5, -1.7, 0.45), 1.2), "little_bridge": ((0.4, -1.7, 0.6), 1.4),
    "lantern_garland": ((0.25, -1.7, 0.35), 2.0), "firefly_jar": ((0.5, -1.7, 0.5), 0.4), "wind_bells": ((0.5, -1.7, 0.4), 1.0),
    "lily_pond": ((0.4, -1.7, 1.0), 1.4),
}


def register(mod, f):
    global P, F
    P, F = mod, f
    f.register(mod, PARTS_G, VIEWS_G)
