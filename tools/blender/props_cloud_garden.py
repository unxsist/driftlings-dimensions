"""Cloud Sea kit, art pass: the temple gardens (built by props_cloud.py into assets/cloud.glb).

Chunky felt foliage on white marble with gold trim, flowers in the logo's colours. Foliage is built of
felt clumps (`pom`/`felt`: soft lumpy balls, one paint colour each, overlapping into a mass) and clipped
cushions (`cushion`); flowers are Batch.flower with paint petals.

  planter_urn      marble urn with a gold rim on a short pedestal (~1.3 tall, ~0.9 across), a felt bush
                   spilling over it, magenta, rose and gold flowers
  planter_box      long marble planter (~2.2 x 0.6 x 0.5, along X) with a gold trim line, two rows of
                   tulips (magenta, gold, sky, violet) among felt leaves (~0.9 tall with the flowers)
  topiary_cypress  flame-shaped felt cypress (~2.7 tall) in a terracotta pot with a gold band
  topiary_ball     three stacked felt balls on a wooden stem (~1.9 tall) in a marble pot with a gold band,
                   dotted with tiny white flowers
  pergola          4 marble posts on a 3.0 x 2.0 footprint (posts at x = +-1.4, y = +-0.9), wooden beams
                   and rafters on top (~3.0 tall), draped with felt foliage, long wisteria bunches, magenta
                   bougainvillea and hanging leafy strands; clear walk-under height >= 2.2 between the posts
  blossom_tree     small blossom tree (~3.75 tall, canopy ~2.2 across): twisty trunk, puffy pink felt
                   canopy dotted with white flowers, petals fallen round its foot
  cloud_bush       puffy cloud-like felt bush (~1.0 tall, ~1.5 across) with little white and gold flowers
  flower_bed       round low bed (~1.6 across) edged with marble stones, crowded with mixed flowers
  nest_pillar      broken marble column stump (~1.2 tall) with a big twig nest on top: three speckled
                   sky-blue eggs and a gold one, a little white bird on the rim; a vine (~1.6 tall)
  vine_wall        ruined marble wall (~3 long along X, ~1.75 tall, 0.5 thick) with a round-arched window,
                   a crumbling stepped top and flowering vines
  hedge            clipped felt hedge segment (~2.0 along X, 0.6 deep, 0.8 tall) with a leafy crown, a few flowers
  flower_pots      three terracotta pots (geraniums, marigolds, forget-me-nots), ~1.0 x 0.9 footprint

Pivots at the base centre (z = 0 on the ground), fronts face -Y (glTF +Z). Colours: props_cloud_paint (PAL).
"""
import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

import props_cloud_paint as PT

TAU = 2 * math.pi
P = None          # the props_cloud module (set by register())


def register(mod):
    global P
    P = mod
    names = [n for n, _ in P.PARTS]
    for n, fn in PARTS:
        if n not in names:
            P.PARTS.append((n, fn))
    P.LIFT.update(LIFT)
    P.CAM.update(CAM)


# ---------------------------------------------------------------- felt and flowers
def pom(name, c, r, mat, seg=None, squash=0.9, lump=0.13, seed=0, floor=None, stretch=(1.0, 1.0)):
    """one felt clump: a soft, slightly squashed ball with a few broad lumps (a pompom of felt)."""
    if seg is None:
        seg = (14, 9) if r > 0.3 else (12, 8) if r > 0.17 else (10, 7) if r > 0.09 else (8, 5)
    c = Vector(c)
    ob = P.uvsphere(name, r, seg, c, scale=(stretch[0], stretch[1], squash), mat=mat)
    off = Vector((seed * 1.7 + 0.3, seed * 2.9 + 1.1, seed * 0.7 + 2.3))
    for v in ob.data.vertices:
        n = (v.co - c).normalized()
        v.co += n * r * (lump * noise.noise(n * 1.5 + off) + 0.35 * lump * noise.noise(n * 3.5 + off * 2))
        if floor is not None and v.co.z < floor:
            v.co.z = floor
    ob.data.update()
    return ob


def felt(name, spec, seed=0, floor=None, lump=0.13, squash=0.9, seg=None, stretch=(1.0, 1.0)):
    """chunky felt foliage: spec = [(co, radius, mat), ...], one felt clump each, overlapping into a
    lumpy mass (each clump its own colour, so the patches meet in soft creases like sewn felt).
    floor: flatten anything below this height (bushes sitting on the ground)."""
    obs = [pom(f"{name}{k}", c, r, m, seg=seg, squash=squash, lump=lump, seed=seed * 31 + k, floor=floor, stretch=stretch)
           for k, (c, r, m) in enumerate(spec)]
    return P.join(obs, name)


def cushion(name, size, centre, mat, e=0.4, seg=(24, 12), lump=0.03, freq=3.5, seed=0, floor=None):
    """a clipped felt cushion: a rounded box (a superellipsoid, half-extents size) with a gently lumpy skin."""
    c = Vector(centre)
    ob = P.uvsphere(name, 1.0, seg, (0, 0, 0), mat=mat)
    off = Vector((seed * 2.1, seed * 0.7 + 3, seed * 1.3 + 5))
    for v in ob.data.vertices:
        n = v.co.normalized()
        q = Vector([math.copysign(abs(a) ** e, a) * h for a, h in zip(n, size)])
        q += n * lump * noise.noise((q + c) * freq + off)
        v.co = q + c
        if floor is not None and v.co.z < floor:
            v.co.z = floor
    ob.data.update()
    return ob


def sprinkle(ob, centre, n, rnd, zmin=-1e9, up=0.5, gap=0.1, nz=-0.3):
    """n points on ob's outer surface (rays in towards centre): [(location, normal), ...]."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    c = Vector(centre)
    out = []
    for _ in range(n * 40):
        if len(out) >= n:
            break
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if not 0.1 < d.length <= 1:
            continue
        d = (d.normalized() + Vector((0, 0, up))).normalized()
        loc, nor, _, _ = bvh.ray_cast(c + d * 10, -d, 20)
        if loc is None or loc.z < zmin or nor.z < nz:
            continue
        if any((loc - q).length < gap for q, _ in out):
            continue
        out.append((loc, nor))
    return out


def blooms(B, spots, r, petals, heart, rnd, k=5):
    """a flower on each spot, petal colours cycling through `petals`."""
    for i, (loc, nor) in enumerate(spots):
        B.flower(loc + nor * 0.012, nor + Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), 0.25)),
                 r * rnd.uniform(0.85, 1.15), petals[i % len(petals)], heart, k=k, spin=rnd.uniform(0, 1))


def pot(name, r0, r1, h, mat, seg=16, lip=0.045, soil=None, simple=False):
    """a flower pot: foot r0, mouth r1, a rolled lip, and (optionally) a soil disc a little below the rim."""
    if simple:
        prof = [(0.0, 0.0), (r0, 0.0), (r1, h - lip * 1.5), (r1 + lip, h - lip * 1.2), (r1 + lip * 0.8, h), (r1 - 0.03, h),
                (0.0, h - 0.07)]
    else:
        prof = [(0.0, 0.0), (r0 - 0.02, 0.0), (r0, 0.02), (r0 + (r1 - r0) * 0.5, h * 0.5), (r1, h - lip * 1.6),
                (r1 + lip * 0.6, h - lip * 1.4), (r1 + lip, h - lip * 0.8), (r1 + lip * 0.85, h), (r1 - 0.03, h),
                (r1 - 0.05, h - 0.06), (0.0, h - 0.07)]
    parts = [P.lathe(name, prof, seg=seg, mat=mat)]
    if soil:
        parts.append(P.lathe(name + "_soil", [(0.0, h - 0.04), (r1 - 0.03, h - 0.045), (r1 - 0.04, h - 0.075)], seg=seg,
                             mat=soil))
    return parts


def tulip(name, base, top, mat, M, rnd, lean=0.0):
    """a felt tulip on a stem (base -> top), with a leaf or two at its foot."""
    base, top = Vector(base), Vector(top)
    mid = base.lerp(top, 0.5) + Vector((rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), 0))
    parts = [P.tube(name + "_st", [base, mid, top], 0.013, M["vine"], res=1, bevel_res=0)]

    def tips(rr, zz, phi):
        k = max(0.0, math.cos(3 * phi))
        return rr * (1 + 0.1 * k), zz + (0.03 * k if zz > 0.08 else 0.0)
    head = P.lathe(name + "_h", [(0.0, 0.0), (0.038, 0.006), (0.056, 0.035), (0.058, 0.075), (0.048, 0.11), (0.0, 0.095)],
                   seg=6, mat=mat, radial_fn=tips)
    d = (top - mid).normalized()
    R = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    head.data.transform(Matrix.Translation(top) @ R @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z'))
    parts.append(head)
    return parts


# ---------------------------------------------------------------- planter_urn
def build_planter_urn(M):
    rnd = random.Random(3101)
    parts = [P.rbox("pu_plinth", (0.64, 0.64, 0.13), (0, 0, 0.065), (0, 0, 0.0), M["marble"], bevel=0.035, seg=1, jitter=0.012,
                    seed=1)]
    parts.append(P.lathe("pu_stem", [(0.0, 0.13), (0.23, 0.13), (0.22, 0.17), (0.14, 0.25), (0.14, 0.33), (0.2, 0.39), (0.0, 0.39)],
                         seg=14, mat=M["marble"]))
    urn = [(0.0, 0.39), (0.19, 0.39), (0.14, 0.46), (0.14, 0.5), (0.25, 0.57), (0.34, 0.66), (0.355, 0.73), (0.33, 0.8),
           (0.4, 0.87), (0.38, 0.9), (0.32, 0.86), (0.0, 0.85)]
    parts.append(P.lathe("pu_urn", urn, seg=16, mat=M["marble"]))
    # gold: the rolled rim and a band round the belly
    parts.append(P.torus("pu_rim", 0.392, 0.028, (0, 0, 0.885), M["gold"], seg=(18, 4)))
    parts.append(P.torus("pu_band", 0.352, 0.018, (0, 0, 0.72), M["gold"], seg=(18, 4)))
    # the bush: a dome of felt clumps, the outer ones spilling over the rim
    lf, ms, li = M["p_leaf"], M["p_moss"], M["p_lime"]
    spec = [((0, 0, 1.0), 0.29, lf), ((0.05, -0.04, 1.2), 0.17, li)]
    for k in range(5):
        a = TAU * k / 5 + 0.3
        spec.append(((math.cos(a) * 0.3, math.sin(a) * 0.3, 0.93 + 0.05 * (k % 2)), 0.2 + 0.025 * (k % 3), (ms, lf, lf, ms, lf)[k]))
    for a in (-1.2, 1.9):
        spec.append(((math.cos(a) * 0.38, math.sin(a) * 0.38, 0.8), 0.13, lf))
    bush = felt("pu_bush", spec, seed=3, seg=(10, 7))
    parts.append(bush)
    B = P.Batch()
    blooms(B, sprinkle(bush, (0, 0, 0.95), 9, rnd, zmin=0.82, up=0.4, gap=0.2), 0.09,
           (M["p_magenta"], M["p_rose"], M["p_gold"]), M["heart"], rnd)
    parts.append(B.to_obj("pu_bits"))
    ob = P.join(parts, "planter_urn")
    return PT.finish(ob, dist=0.3, strength=0.6, tint=0.06, tint_mats=("marble",), seed=31)


# ---------------------------------------------------------------- planter_box
def build_planter_box(M):
    rnd = random.Random(3201)
    L, W = 2.2, 0.6
    parts = [P.rbox("pb_body", (L, W, 0.4), (0, 0, 0.24), mat=M["marble"], bevel=0.04, seg=2, jitter=0.01, seed=2)]
    # feet and a rim round the top
    for sx in (-1, 1):
        parts.append(P.rbox(f"pb_foot{sx}", (0.3, W + 0.06, 0.08), (sx * (L / 2 - 0.2), 0, 0.04), mat=M["marble"], bevel=0.025,
                            seg=1, seed=3 + sx))
    for k, (sz, loc) in enumerate((((L + 0.08, 0.09, 0.08), (0, -W / 2 + 0.02, 0.47)), ((L + 0.08, 0.09, 0.08), (0, W / 2 - 0.02, 0.47)),
                                   ((0.09, W - 0.05, 0.08), (-L / 2 + 0.02, 0, 0.47)), ((0.09, W - 0.05, 0.08), (L / 2 - 0.02, 0, 0.47)))):
        parts.append(P.rbox(f"pb_rim{k}", sz, loc, mat=M["marble"], bevel=0.03, seg=1, jitter=0.006, seed=10 + k))
    parts.append(P.rbox("pb_soil", (L - 0.1, W - 0.12, 0.04), (0, 0, 0.45), mat=M["p_wood_dark"], bevel=0.0, seg=1))
    # the gold trim line along the front and back, and a gold medallion on the front
    for sy in (-1, 1):
        parts.append(P.rbox(f"pb_gold{sy}", (L - 0.12, 0.02, 0.035), (0, sy * (W / 2 + 0.004), 0.33), mat=M["gold"], bevel=0.008, seg=1))
    med = P.lathe("pb_med", [(0.0, 0.0), (0.075, 0.0), (0.085, 0.012), (0.07, 0.024), (0.0, 0.026)], seg=12, mat=M["gold"])
    med.data.transform(Matrix.Translation((0, -W / 2 - 0.004, 0.33)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    parts.append(med)
    # a low bank of felt leaves along the soil
    lf, ms = M["p_leaf"], M["p_moss"]
    spec = [((x, rnd.uniform(-0.06, 0.06), 0.5), rnd.uniform(0.14, 0.17), (lf, ms)[k % 2]) for k, x in enumerate(
        [-0.88, -0.6, -0.31, -0.03, 0.26, 0.55, 0.85])]
    parts.append(felt("pb_leaves", spec, seed=5, floor=0.46, squash=0.75, seg=(10, 6)))
    # two rows of tulips
    cols = (M["p_magenta"], M["p_gold"], M["p_sky"], M["p_violet"], M["p_rose"])
    B = P.Batch()
    k = 0
    for row, y in enumerate((-0.12, 0.13)):
        n = 7 if row == 0 else 6
        for i in range(n):
            x = -0.9 + 1.8 * (i + (0.0 if row == 0 else 0.5)) / 6 + rnd.uniform(-0.04, 0.04)
            h = rnd.uniform(0.3, 0.42) + 0.05 * row
            base = (x, y + rnd.uniform(-0.03, 0.03), 0.47)
            top = (x + rnd.uniform(-0.05, 0.05), y + rnd.uniform(-0.05, 0.05) - 0.03, 0.47 + h)
            parts += tulip(f"pb_t{k}", base, top, cols[k % len(cols)], M, rnd)
            if k % 2 == 0:
                a = rnd.uniform(0, TAU)
                B.leaf(Vector(base) + Vector((0, 0, 0.06)), (math.cos(a), math.sin(a), 1.6), (math.sin(a), -math.cos(a), 0), 0.22, 0.08,
                       M["leaf"], curl=0.35, droop=0.2)
            k += 1
    parts.append(B.to_obj("pb_bits"))
    ob = P.join(parts, "planter_box")
    return PT.finish(ob, dist=0.3, strength=0.6, tint=0.05, tint_mats=("marble",), seed=32)


# ---------------------------------------------------------------- topiary_cypress
def build_topiary_cypress(M):
    parts = pot("tc_pot", 0.24, 0.34, 0.5, M["p_terracotta"], seg=12, soil=M["p_wood_dark"])
    parts.append(P.torus("tc_band", 0.31, 0.022, (0, 0, 0.32), M["gold"], seg=(16, 4)))
    parts.append(P.tube("tc_trunk", [Vector((0, 0, 0.4)), Vector((0, 0, 0.7))], 0.05, M["wood"], res=1, bevel_res=1))
    # the flame: a dense moss-green core leaning a touch at the tip, felt clumps bulging out all over it
    ms, lf, li = M["p_moss"], M["p_leaf"], M["p_lime"]
    prof = [(0.0, 0.6), (0.25, 0.64), (0.36, 0.82), (0.38, 1.1), (0.35, 1.45), (0.29, 1.8), (0.21, 2.12), (0.13, 2.4), (0.06, 2.6),
            (0.0, 2.7)]

    def wob(rr, zz, phi):
        return rr * (1 + 0.1 * noise.noise(Vector((math.cos(phi) * 1.8, math.sin(phi) * 1.8, zz * 2.5)))), zz
    core = P.lathe("tc_core", prof, seg=12, mat=ms, radial_fn=wob)
    for v in core.data.vertices:
        t = max(0.0, (v.co.z - 0.6) / 2.1)
        v.co.x += 0.13 * t * t
    parts.append(core)

    def radius_at(z):
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            if z0 <= z <= z1:
                return r0 + (r1 - r0) * (z - z0) / max(z1 - z0, 1e-6)
        return 0.0
    spec = []
    n = 21
    for k in range(n):
        z = 0.78 + 1.78 * k / (n - 1)
        a = k * 2.4
        R = radius_at(z)
        t = (z - 0.6) / 2.1
        r = max(0.08, R * 0.68)
        mat = li if k in (n - 1, n - 3, 9, 14) else (ms, lf, ms)[k % 3]
        spec.append(((math.cos(a) * R * 0.62 + 0.13 * t * t, math.sin(a) * R * 0.62, z), r, mat))
    parts.append(felt("tc_felt", spec, seed=7, squash=1.15, seg=(8, 6), lump=0.14))
    ob = P.join(parts, "topiary_cypress")
    return PT.finish(ob, dist=0.35, strength=0.55, seed=33)


# ---------------------------------------------------------------- topiary_ball
def build_topiary_ball(M):
    rnd = random.Random(3401)
    parts = pot("tb_pot", 0.24, 0.3, 0.44, M["marble"], seg=14, soil=M["p_wood_dark"])
    parts.append(P.torus("tb_band", 0.275, 0.022, (0, 0, 0.24), M["gold"], seg=(18, 4)))
    stem = [Vector((0, 0, 0.36)), Vector((0.02, 0, 0.9)), Vector((-0.01, 0.01, 1.4)), Vector((0.0, 0, 1.7))]
    parts.append(P.tube("tb_stem", stem, 0.035, M["wood"], res=2, bevel_res=1, taper=(1.0, 0.7)))
    B = P.Batch()
    for k, (z, r, seg, mat) in enumerate(((0.8, 0.35, (16, 11), M["p_leaf"]), (1.3, 0.27, (14, 10), M["p_leaf"]),
                                          (1.69, 0.19, (12, 8), M["p_leaf"]))):
        ball = pom(f"tb_ball{k}", (0, 0, z), r, mat, seg=seg, squash=0.95, lump=0.06, seed=11 + k)
        parts.append(ball)
        blooms(B, sprinkle(ball, (0, 0, z), (8, 6, 4)[k], rnd, up=0.3, gap=0.13, nz=-0.6), 0.045, (M["petal"],), M["heart"], rnd)
    parts.append(B.to_obj("tb_bits"))
    ob = P.join(parts, "topiary_ball")
    return PT.finish(ob, dist=0.3, strength=0.55, tint=0.05, tint_mats=("marble",), seed=34)


# ---------------------------------------------------------------- pergola
def build_pergola(M):
    rnd = random.Random(3501)
    parts = []
    X, Y, TOP = 1.4, 0.9, 2.42
    posts = [(sx * X, sy * Y) for sx in (-1, 1) for sy in (-1, 1)]
    for k, (x, y) in enumerate(posts):
        parts.append(P.rbox(f"pg_plinth{k}", (0.42, 0.42, 0.16), (x, y, 0.08), mat=M["marble"], bevel=0.035, seg=1, jitter=0.012, seed=k))
        prof = [(0.0, 0.16), (0.17, 0.16), (0.17, 0.22), (0.13, 0.27), (0.12, TOP - 0.2), (0.15, TOP - 0.13), (0.175, TOP - 0.06),
                (0.0, TOP - 0.06)]
        post = P.lathe(f"pg_post{k}", prof, seg=10, mat=M["marble"])
        post.data.transform(Matrix.Translation((x, y, 0)))
        parts.append(post)
        parts.append(P.torus(f"pg_collar{k}", 0.125, 0.018, (x, y, TOP - 0.24), M["gold"], seg=(12, 4)))
        parts.append(P.rbox(f"pg_cap{k}", (0.38, 0.38, 0.08), (x, y, TOP - 0.02), mat=M["marble"], bevel=0.025, seg=1, seed=20 + k))
    # beams along X over the posts, rafters across them
    for sy in (-1, 1):
        parts.append(P.rbox(f"pg_beam{sy}", (3.55, 0.14, 0.2), (0, sy * Y, TOP + 0.12), mat=M["wood"], bevel=0.03, seg=1,
                            jitter=0.008, seed=30 + sy))
    for i in range(7):
        x = -1.5 + 3.0 * i / 6
        parts.append(P.rbox(f"pg_raft{i}", (0.1, 2.5, 0.13), (x, 0, TOP + 0.285), rot=(0, 0, rnd.uniform(-0.02, 0.02)),
                            mat=M["wood"], bevel=0.025, seg=1, jitter=0.006, seed=40 + i))
    # felt foliage draped along the beams (flattened clumps hugging them, a few hanging over the edges),
    # with clumps of magenta bougainvillea among the green
    lf, ms, li, mg, ro = M["p_leaf"], M["p_moss"], M["p_lime"], M["p_magenta"], M["p_rose"]
    spec = []
    for sy in (-1, 1):
        for i in range(4):
            x = -1.3 + 2.6 * i / 3 + rnd.uniform(-0.08, 0.08) + 0.15 * sy
            spec.append(((x, sy * (Y + 0.06), TOP + 0.31), rnd.uniform(0.27, 0.3), (lf, ms, mg, lf, li, ro, lf, ms)[(i * 3 + sy + 1) % 8]))
        for x in (-0.95 + 0.3 * sy, 0.65 + 0.25 * sy):
            spec.append(((x, sy * (Y + 0.2), TOP + 0.12), 0.18, (ms, lf)[int(x > 0)]))
    spec.append(((0.1, 0.05, TOP + 0.36), 0.24, lf))
    leaves = felt("pg_felt", spec, seed=13, seg=(10, 6), squash=0.66, lump=0.16, stretch=(1.85, 1.0))
    parts.append(leaves)
    B = P.Batch()
    # bougainvillea flowers dotted over the foliage
    blooms(B, sprinkle(leaves, (0, 0, TOP), 12, rnd, zmin=TOP + 0.25, up=0.6, gap=0.35, nz=-0.2), 0.095,
           (M["p_magenta"], M["p_rose"], M["p_magenta"]), M["petal"], rnd)
    # leafy strands hanging over the beams
    for k, (x, sy) in enumerate(((-1.05, -1), (0.6, -1), (-0.3, 1), (1.1, 1))):
        y = sy * (Y + 0.12)
        L = rnd.uniform(0.45, 0.75)
        pts = [(x, y, TOP + 0.3), (x + 0.04, y + sy * 0.12, TOP + 0.15), (x + 0.02, y + sy * 0.14, TOP + 0.15 - L * 0.5),
               (x - 0.03, y + sy * 0.12, TOP + 0.15 - L)]
        parts.append(P.vine(B, pts, 0.018, M, rnd, step=0.1, away=lambda p, sy=sy: Vector((0, sy, 0.2)).normalized(), leaf=(0.12, 0.08),
                            leaf_rings=1, name=f"pg_hang{k}"))
    # wisteria: long chunky clusters of stacked blossoms hanging off the beams (outside the walk-way)
    k = 0
    for sy in (-1, 1):
        for i in range(5 if sy < 0 else 4):
            x = -1.3 + 2.6 * i / (4 if sy < 0 else 3) + rnd.uniform(-0.1, 0.1) - 0.2 * sy
            y = sy * (Y + rnd.uniform(0.04, 0.16))
            L = rnd.uniform(0.5, 0.8)

            def lumpy(rr, zz, phi, k=k):
                return rr * (1 + 0.16 * noise.noise(Vector((math.cos(phi) * 1.6, math.sin(phi) * 1.6, zz * 10 + k)))), zz
            prof = [(0.0, 0.02)] + [(r, -f * L) for r, f in ((0.13, 0.02), (0.155, 0.12), (0.13, 0.24), (0.145, 0.34), (0.115, 0.48),
                                                             (0.12, 0.58), (0.09, 0.72), (0.085, 0.82), (0.05, 0.95))] + [(0.0, -L)]
            cone = P.lathe(f"pg_wis{k}", prof, seg=8, mat=M["p_violet"] if k % 3 else M["p_lilac"], radial_fn=lumpy)
            cone.data.transform(Matrix.Translation((x, y, TOP + 0.12)) @ Matrix.Rotation(rnd.uniform(-0.15, 0.15), 4, 'X') @
                                Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z'))
            parts.append(cone)
            k += 1
    # vines climbing two of the posts
    for (x, y), a0 in (((-X, -Y), 0.4), ((X, Y), 2.6)):
        pts = []
        for j in range(8):
            t = j / 7
            a = a0 + t * TAU * 1.0
            pts.append((x + math.cos(a) * 0.15, y + math.sin(a) * 0.15, 0.18 + t * (TOP - 0.1)))
        parts.append(P.vine(B, pts, 0.022, M, rnd, step=0.16, away=lambda p, x=x, y=y: (Vector((p.x - x, p.y - y, 0.3))).normalized(),
                            leaf=(0.14, 0.09), leaf_rings=1, flowers=((0.5, True),), flower_r=0.08))
    B.tuft((-X + 0.3, -Y - 0.2, 0.0), M, rnd, n=6, size=0.2, flowers=1, peach=True)
    B.tuft((X - 0.25, Y + 0.22, 0.0), M, rnd, n=5, size=0.18, flowers=1)
    parts.append(B.to_obj("pg_bits"))
    ob = P.join(parts, "pergola")
    return PT.finish(ob, dist=0.4, strength=0.6, tint=0.06, tint_mats=("marble", "wood"), seed=35)


# ---------------------------------------------------------------- blossom_tree
def build_blossom_tree(M):
    rnd = random.Random(3601)
    parts = []
    bark = M["p_wood_dark"]
    trunk = [Vector((0, 0, -0.05)), Vector((0.1, 0.03, 0.45)), Vector((-0.09, -0.05, 0.95)), Vector((0.1, 0.07, 1.4)),
             Vector((0.0, 0.0, 1.9))]
    parts.append(P.tube("bt_trunk", trunk, 0.15, bark, res=3, bevel_res=1, taper=(1.25, 0.65)))
    # roots flaring into the ground
    for k in range(4):
        a = TAU * k / 4 + 0.4
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(P.tube(f"bt_root{k}", [Vector((0, 0, 0.32)) + d * 0.05, Vector((0, 0, 0.1)) + d * 0.2, Vector((0, 0, -0.02)) + d * 0.38],
                            0.07, bark, res=2, bevel_res=1, taper=(1.0, 0.35)))
    # boughs: two reaching out to the side clumps (they show under the crown), one up the middle
    boughs = (((0.08, 0.04, 1.3), (0.45, -0.08, 1.6), (0.74, -0.2, 2.0)), ((-0.06, -0.02, 1.55), (-0.38, 0.18, 1.85), (-0.66, 0.32, 2.18)),
              ((0.0, 0.0, 1.8), (0.1, 0.15, 2.2), (0.05, 0.1, 2.6)))
    for k, pts in enumerate(boughs):
        parts.append(P.tube(f"bt_bough{k}", [Vector(p) for p in pts], 0.08, bark, res=2, bevel_res=1, taper=(1.0, 0.5)))
    # the canopy: overlapping puffs of pink felt (a magenta one or two), and two low side puffs on the boughs
    pk, ro, mg = M["p_pink"], M["p_rose"], M["p_magenta"]
    spec = [((0.0, 0.05, 2.85), 0.64, pk), ((0.12, -0.1, 3.28), 0.42, ro), ((-0.28, 0.24, 3.2), 0.38, pk),
            ((0.76, -0.2, 2.16), 0.34, pk), ((-0.68, 0.33, 2.32), 0.32, mg)]
    for k in range(6):
        a = TAU * k / 6 + 0.5
        spec.append(((math.cos(a) * 0.58, math.sin(a) * 0.58, 2.66 + 0.1 * (k % 2)), 0.46 + 0.04 * (k % 2), (pk, ro, pk, mg, pk, ro)[k]))
    crown = felt("bt_crown", spec, seed=17, seg=(12, 8), lump=0.17, squash=0.85)
    parts.append(crown)
    B = P.Batch()
    blooms(B, sprinkle(crown, (0, 0, 2.7), 24, rnd, zmin=1.9, up=0.25, gap=0.24, nz=-0.5), 0.085,
           (M["petal"], M["petal"], M["p_magenta"]), M["heart"], rnd)
    # petals fallen round its foot
    for k in range(12):
        a = rnd.uniform(0, TAU)
        r = rnd.uniform(0.4, 1.3)
        u = Vector((math.cos(a + 1.3), math.sin(a + 1.3), 0))
        B.slab((math.cos(a) * r, math.sin(a) * r, 0.008), u, Vector((0, 0, 1)).cross(u), 0.09, 0.06, 0.012, (pk, ro)[k % 2])
    B.tuft((0.3, -0.25, 0.0), M, rnd, n=6, size=0.2, flowers=1, peach=True)
    B.tuft((-0.32, 0.22, 0.0), M, rnd, n=5, size=0.18, flowers=1)
    parts.append(B.to_obj("bt_bits"))
    ob = P.join(parts, "blossom_tree")
    return PT.finish(ob, dist=0.45, strength=0.6, seed=36)


# ---------------------------------------------------------------- cloud_bush
def build_cloud_bush(M):
    rnd = random.Random(3701)
    lf, ms, li = M["p_leaf"], M["p_moss"], M["p_lime"]
    spec = [((0, 0, 0.38), 0.4, lf), ((0.46, 0.05, 0.27), 0.3, ms), ((-0.48, -0.04, 0.26), 0.29, lf), ((0.05, 0.38, 0.28), 0.28, ms),
            ((0.02, -0.36, 0.3), 0.29, lf), ((0.24, -0.12, 0.64), 0.27, li), ((-0.22, 0.13, 0.62), 0.26, lf), ((0.66, -0.2, 0.22), 0.17, lf),
            ((-0.6, 0.3, 0.2), 0.16, li)]
    bush = felt("cb_felt", spec, seed=19, floor=0.0, seg=(10, 7), squash=0.85)
    B = P.Batch()
    blooms(B, sprinkle(bush, (0, 0, 0.4), 8, rnd, zmin=0.25, up=0.6, gap=0.25), 0.075,
           (M["petal"], M["p_gold"], M["petal"]), M["heart"], rnd)
    ob = P.join([bush, B.to_obj("cb_bits")], "cloud_bush")
    return PT.finish(ob, dist=0.3, strength=0.55, seed=37)


# ---------------------------------------------------------------- flower_bed
def build_flower_bed(M):
    rnd = random.Random(3801)
    parts = []
    n = 11
    for k in range(n):
        a = TAU * k / n + rnd.uniform(-0.05, 0.05)
        r = 0.72 + rnd.uniform(-0.02, 0.03)
        parts.append(P.rbox(f"fb_st{k}", (0.3, 0.2, 0.15 + rnd.uniform(0, 0.05)), (math.cos(a) * r, math.sin(a) * r, 0.065),
                            (rnd.uniform(-0.08, 0.08), rnd.uniform(-0.08, 0.08), a + math.pi / 2), M["marble"], bevel=0.04, seg=1,
                            jitter=0.025, seed=k, freq=3))
    parts.append(P.lathe("fb_soil", [(0.0, 0.1), (0.4, 0.09), (0.62, 0.05), (0.66, 0.0)], seg=14, mat=M["p_wood_dark"]))
    lf, ms = M["p_leaf"], M["p_moss"]
    spec = [((0, 0, 0.12), 0.28, lf)]
    for k in range(6):
        a = TAU * k / 6
        spec.append(((math.cos(a) * 0.38, math.sin(a) * 0.38, 0.1), 0.19, (ms, lf)[k % 2]))
    mound = felt("fb_felt", spec, seed=23, floor=0.03, squash=0.6, seg=(10, 6))
    parts.append(mound)
    B = P.Batch()
    cols = (M["p_magenta"], M["p_gold"], M["p_sky"], M["petal"], M["p_violet"], M["p_rose"])
    spots = sprinkle(mound, (0, 0, 0.0), 17, rnd, zmin=0.08, up=0.9, gap=0.15)
    for i, (loc, nor) in enumerate(spots):
        h = rnd.uniform(0.1, 0.24)
        top = loc + Vector((rnd.uniform(-0.03, 0.03), rnd.uniform(-0.03, 0.03), h))
        parts.append(P.tube(f"fb_stem{i}", [loc - Vector((0, 0, 0.04)), top], 0.012, M["vine"], res=1, bevel_res=0))
        c = cols[i % len(cols)]
        B.flower(top, Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 1)), rnd.uniform(0.085, 0.11), c,
                 M["heart"] if c is not M["p_gold"] else M["p_orange"], spin=rnd.uniform(0, 1))
    parts.append(B.to_obj("fb_bits"))
    ob = P.join(parts, "flower_bed")
    return PT.finish(ob, dist=0.25, strength=0.55, tint=0.08, tint_mats=("marble",), seed=38)


# ---------------------------------------------------------------- nest_pillar
def build_nest_pillar(M):
    rnd = random.Random(3901)
    parts = P.column_base(M, 9)
    z0, zt = 0.42, 1.12
    prof = [(P.shaft_r(z0 + (zt - z0) * i / 3, z0, 3.08), z0 + (zt - z0) * i / 3) for i in range(4)]
    rt = prof[-1][0]
    prof += [(rt * 0.6, zt), (0.0, zt)]
    sh = P.lathe("np_shaft", prof, seg=27, mat=M["marble"], radial_fn=P.fluted(z0, zt + 1, flutes=9, fade_top=False, seed=9))
    off = Vector((2.3, 7.1, 0))
    for v in sh.data.vertices:
        if v.co.z > zt - 1e-4:
            q = Vector((v.co.x, v.co.y, 0))
            v.co.z += 0.08 * noise.noise(q * 5 + off) + 0.05 * v.co.x / rt
    sh.data.update()
    parts.append(P.sharpen(sh))
    # the nest: a woven bowl overhanging the break
    NZ = 1.1
    w = lambda rr, zz, phi: (rr * (1 + 0.08 * noise.noise(Vector((math.cos(phi) * 3, math.sin(phi) * 3, zz * 8)))), zz)
    bowl = P.lathe("np_bowl", [(0.0, 0.03), (0.2, 0.0), (0.34, 0.06), (0.43, 0.15), (0.44, 0.23), (0.4, 0.29), (0.34, 0.3),
                               (0.29, 0.26), (0.0, 0.2)], seg=16, mat=M["twig"], radial_fn=w)
    bowl.data.transform(Matrix.Translation((0, 0, NZ)))
    parts.append(bowl)
    for k in range(8):
        z = NZ + 0.05 + (k % 4) * 0.055 + rnd.uniform(-0.01, 0.01)
        a0 = rnd.uniform(0, TAU)
        span = rnd.uniform(1.8, 2.6)
        pts = []
        for j in range(5):
            a = a0 + span * j / 4
            rr = 0.38 + 0.06 * math.sin(min(1.0, (z - NZ) / 0.22) * math.pi / 2) + (0.035 if j in (0, 4) else 0.012)
            pts.append(Vector((math.cos(a) * rr, math.sin(a) * rr, z + rnd.uniform(-0.015, 0.015))))
        parts.append(P.tube(f"np_tw{k}", pts, rnd.uniform(0.013, 0.017), M["straw"] if k % 3 == 1 else M["twig"], res=1, bevel_res=0,
                            taper=(0.8, 0.6)))
    for k in range(5):
        a = rnd.uniform(0, TAU)
        p0 = Vector((math.cos(a) * 0.4, math.sin(a) * 0.4, NZ + rnd.uniform(0.12, 0.26)))
        d = Vector((math.cos(a + rnd.uniform(-1, 1)), math.sin(a + rnd.uniform(-1, 1)), rnd.uniform(-0.2, 0.5)))
        parts.append(P.tube(f"np_st{k}", [p0, p0 + d.normalized() * rnd.uniform(0.12, 0.2)], 0.009, M["twig"], res=1, bevel_res=0,
                            taper=(1.0, 0.5)))
    # eggs: three speckled sky-blue and one gold, nestled in
    B = P.Batch()
    for k, (x, y, rz, mat) in enumerate(((-0.1, -0.07, 0.4, M["egg"]), (0.1, -0.1, -0.5, M["egg"]), (0.02, 0.1, 1.2, M["egg"]),
                                         (0.15, 0.06, 0.2, M["gold"]))):
        X = Matrix.Translation((x, y, NZ + 0.27)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(0.7, 4, 'X')
        e = P.uvsphere(f"np_egg{k}", 1.0, (8, 6), (0, 0, 0), scale=(0.075, 0.075, 0.098), mat=mat)
        e.data.transform(X)
        parts.append(e)
        if mat is M["egg"]:
            for j in range(4):
                th, ph = rnd.uniform(0, TAU), rnd.uniform(0.3, 1.4)
                n = Vector((math.cos(th) * math.sin(ph), math.sin(th) * math.sin(ph), math.cos(ph)))
                c = X @ Vector((n.x * 0.075, n.y * 0.075, n.z * 0.098))
                nw = (c - Vector((x, y, NZ + 0.27))).normalized()
                B.gem(c, nw, nw.orthogonal(), 0.004, 0.013, 0.013, M["p_indigo"])
    parts.append(P.bird(M, Vector((-0.3, 0.2, NZ + 0.22)), 2.3, s=1.25, tilt=0.15, name="np_bird"))
    # a vine up the stump, a flower at the nest
    parts.append(P.column_vine(B, M, rnd, 1.0, turns=0.7, a0=-1.6, flowers=((0.6, True),)))
    B.leaf((0.36, -0.24, NZ + 0.22), (0.6, -0.8, 0.1), (0.3, -0.3, 1), 0.15, 0.09, M["leaf"], rings=1)
    B.flower((0.38, -0.26, NZ + 0.29), (0.3, -0.5, 1.0), 0.07, M["p_magenta"], M["heart"])
    B.tuft((0.5, 0.48, 0.0), M, rnd, n=5, size=0.19, flowers=1, peach=True)
    parts.append(B.to_obj("np_bits"))
    ob = P.join(parts, "nest_pillar")
    return PT.finish(ob, dist=0.35, strength=0.6, tint=0.06, tint_mats=("marble",), mottle=0.04, seed=39)


# ---------------------------------------------------------------- vine_wall
def build_vine_wall(M):
    rnd = random.Random(4001)
    parts = []
    L, T = 3.0, 0.5
    WX, RI, RO, SPR = -0.15, 0.3, 0.48, 1.12   # the window: centre x, arch radii, where the arch springs
    SILL = 0.835
    # the footing course
    parts.append(P.rbox("vw_foot", (L + 0.12, T + 0.1, 0.16), (0, 0, 0.08), mat=M["marble"], bevel=0.04, seg=1, jitter=0.012, seed=1))

    def top(x):          # the crumbling top steps down towards +X
        return 1.76 if x < 0.55 else 1.44 if x < 1.0 else 1.12

    def gap(c):          # where each course leaves room for the window (and the ruined arch over it)
        return (WX - RI, WX + RI) if c == 2 else (WX - RO, WX + RO) if c >= 3 else None
    course_h = 0.32
    for c in range(5):
        z0 = 0.16 + c * course_h
        x = -L / 2
        k = 0
        while x < L / 2 - 0.05:
            x1 = min(L / 2, x + rnd.uniform(0.5, 0.8))
            if L / 2 - x1 < 0.25:
                x1 = L / 2
            g = gap(c)
            pieces = [(x, x1)]
            if g and x < g[1] and x1 > g[0]:
                pieces = [(x, min(x1, g[0])), (max(x, g[1]), x1)]
            for (a, b) in pieces:
                if b - a < 0.1 or z0 + course_h > top((a + b) / 2) + 0.01:
                    continue
                blk = P.rbox(f"vw_b{c}_{k}", (b - a - 0.02, T + rnd.uniform(-0.02, 0.02), course_h - 0.02),
                             ((a + b) / 2, rnd.uniform(-0.01, 0.01), z0 + course_h / 2), rot=(0, 0, rnd.uniform(-0.015, 0.015)),
                             mat=M["marble"], bevel=0.035, seg=1, jitter=0.014, seed=c * 13 + k, freq=2)
                if top((a + b) / 2) - (z0 + course_h) < 0.3 and rnd.random() < 0.6:
                    P.chip(blk, ((a + b) / 2 + rnd.uniform(-0.2, 0.2), -T / 2, z0 + course_h), 0.2, 0.07)
                parts.append(blk)
                k += 1
            x = x1
    # the window's round arch (its voussoirs sit on the course under the spring line)
    ri, ro = RI, RO
    for j in range(5):
        a0, a1 = math.pi * j / 5 + 0.01, math.pi * (j + 1) / 5 - 0.01
        vs = P.prism(f"vw_arch{j}", P.arc_outline(a0, a1, ri, ro, 3, cx=WX, cz=SPR), -T / 2 - 0.02, T / 2 + 0.02, axis='Y',
                     mat=M["gold"] if j == 2 else M["marble"], bevel=0.025, seg=1, jitter=0.008, seed=50 + j)
        parts.append(vs)
    parts.append(P.rbox("vw_sill", (2 * RI + 0.16, T + 0.08, 0.07), (WX, 0, SILL), mat=M["marble"], bevel=0.02, seg=1, seed=60))
    # a fallen block at the foot of the broken end
    parts.append(P.rbox("vw_fallen", (0.48, 0.42, 0.28), (1.25, -0.62, 0.13), rot=(0.06, -0.08, 0.5), mat=M["marble"], bevel=0.04, seg=1,
                        jitter=0.03, seed=70, freq=3))
    # flowering vines climbing the front and spilling over the top
    B = P.Batch()
    away = lambda p: Vector((0, -1, 0.25)).normalized()
    fy = -T / 2 - 0.04
    for name, pts, fl in (("vw_vine0", [(-1.35, fy, 0.0), (-1.3, fy, 0.5), (-1.12, fy, 0.95), (-1.2, fy, 1.4), (-1.0, fy, 1.72), (-0.8, -0.05, 1.8)],
                           ((0.35, True), (0.7, False))),
                          ("vw_vine1", [(0.45, -0.05, 1.8), (0.48, fy, 1.6), (0.56, fy, 1.3), (0.5, fy, 1.0), (0.55, fy, 0.75)], ((0.5, False), (1.0, True))),
                          ("vw_vine2", [(0.95, fy, 0.0), (0.9, fy, 0.4), (1.02, fy, 0.75), (1.0, fy, 1.05), (0.85, -0.1, 1.16)],
                           ((0.4, True), (0.85, False)))):
        parts.append(P.vine(B, pts, 0.026, M, rnd, step=0.12, away=away, leaf=(0.15, 0.095), leaf_rings=1, flowers=fl, flower_r=0.075))
    # coloured flowers along the vines and the top
    for k, (x, z, mat) in enumerate(((-1.18, 0.7, M["p_magenta"]), (-1.05, 1.55, M["p_gold"]), (-0.86, 1.77, M["p_magenta"]),
                                     (0.52, 1.15, M["p_rose"]), (0.97, 0.55, M["p_gold"]), (0.94, 0.95, M["p_magenta"]),
                                     (-1.45, 1.1, M["p_rose"]), (0.5, 1.7, M["p_gold"]))):
        B.flower((x, fy - 0.03, z), (rnd.uniform(-0.2, 0.2), -1, 0.3), 0.075, mat, M["heart"] if mat is not M["p_gold"] else M["p_orange"],
                 spin=rnd.uniform(0, 1))
    ivy = felt("vw_ivy", [((-1.15, -0.05, 1.8), 0.24, M["p_leaf"]), ((-0.82, 0.08, 1.78), 0.2, M["p_moss"]),
                          ((-1.38, -0.2, 1.62), 0.16, M["p_leaf"]), ((0.78, -0.02, 1.47), 0.2, M["p_leaf"]),
                          ((0.98, -0.2, 1.36), 0.15, M["p_lime"])], seed=5, seg=(10, 7), squash=0.7, lump=0.15, stretch=(1.3, 1.0))
    parts.append(ivy)
    blooms(B, sprinkle(ivy, (-0.2, 0, 1.4), 6, rnd, zmin=1.5, up=0.7, gap=0.2), 0.08,
           (M["p_magenta"], M["petal"], M["p_gold"]), M["heart"], rnd)
    B.tuft((1.25, 0.05, 1.1), M, rnd, n=5, size=0.18, flowers=1, peach=True)
    B.tuft((-1.4, -0.4, 0.0), M, rnd, n=6, size=0.2, flowers=1)
    B.tuft((0.5, -0.38, 0.0), M, rnd, n=5, size=0.17, flowers=0)
    parts.append(B.to_obj("vw_bits"))
    ob = P.join(parts, "vine_wall")
    return PT.finish(ob, dist=0.35, strength=0.6, tint=0.1, tint_mats=("marble",), mottle=0.04, seed=40)


# ---------------------------------------------------------------- hedge
def build_hedge(M):
    rnd = random.Random(4101)
    lf, ms, li = M["p_leaf"], M["p_moss"], M["p_lime"]
    # a clipped cushion of felt with a crown of leafy clumps along both top edges
    core = cushion("hg_core", (1.0, 0.3, 0.36), (0, 0, 0.36), lf, e=0.3, seg=(28, 12), lump=0.02, freq=6, seed=4, floor=0.0)
    spec = []
    for sy in (-1, 1):
        for i in range(5):
            x = -0.76 + 1.52 * i / 4 + rnd.uniform(-0.05, 0.05) + 0.12 * sy
            spec.append(((x, sy * 0.13, 0.6), rnd.uniform(0.2, 0.22), (lf, lf, li, lf, ms)[(i + (sy > 0) * 2) % 5]))
    lumps = felt("hg_felt", spec, seed=29, seg=(9, 6), squash=0.75, lump=0.14, stretch=(1.25, 1.0))
    B = P.Batch()
    blooms(B, sprinkle(lumps, (0, 0, 0.3), 4, rnd, zmin=0.6, up=0.6, gap=0.3), 0.06,
           (M["petal"], M["p_pink"]), M["heart"], rnd)
    blooms(B, sprinkle(core, (0, 0, 0.38), 5, rnd, zmin=0.2, up=0.0, gap=0.4, nz=-0.1), 0.06,
           (M["petal"], M["p_pink"]), M["heart"], rnd)
    ob = P.join([core, lumps, B.to_obj("hg_bits")], "hedge")
    return PT.finish(ob, dist=0.3, strength=0.5, seed=41)


# ---------------------------------------------------------------- flower_pots
def build_flower_pots(M):
    rnd = random.Random(4201)
    parts = []
    B = P.Batch()
    lf, ms = M["p_leaf"], M["p_moss"]
    pots = (((-0.25, 0.12), 0.22, 0.29, 0.42, "geranium"), ((0.3, 0.0), 0.16, 0.21, 0.32, "marigold"),
            ((0.02, -0.3), 0.11, 0.15, 0.22, "forget"))
    for k, ((x, y), r0, r1, h, kind) in enumerate(pots):
        for o in pot(f"fp_pot{k}", r0, r1, h, M["p_terracotta"], seg=11, soil=M["p_wood_dark"], simple=True):
            o.data.transform(Matrix.Translation((x, y, 0)))
            parts.append(o)
        top = h - 0.02
        spec = [((x, y, top + r1 * 0.3), r1 * 0.75, lf)]
        for j in range(2 if k < 2 else 1):
            a = TAU * j / 2 + k
            spec.append(((x + math.cos(a) * r1 * 0.55, y + math.sin(a) * r1 * 0.55, top + r1 * 0.15), r1 * 0.5, ms))
        mound = felt(f"fp_felt{k}", spec, seed=31 + k, seg=(9, 6), squash=0.8)
        parts.append(mound)
        if kind == "geranium":
            # round heads of magenta florets on stalks above the leaves
            for j in range(4):
                a = TAU * j / 4 + 0.5
                base = Vector((x + math.cos(a) * 0.1, y + math.sin(a) * 0.1, top + 0.18))
                head = base + Vector((math.cos(a) * 0.07, math.sin(a) * 0.07, rnd.uniform(0.14, 0.22)))
                parts.append(P.tube(f"fp_gs{j}", [base, head], 0.011, M["vine"], res=1, bevel_res=0))
                parts.append(pom(f"fp_gh{j}", head, 0.075, M["p_magenta"] if j % 3 else M["p_rose"], seg=(7, 5), lump=0.25, seed=j))
        elif kind == "marigold":
            for j, (loc, nor) in enumerate(sprinkle(mound, (x, y, top), 4, rnd, zmin=top + 0.05, up=0.9, gap=0.1)):
                parts.append(pom(f"fp_mg{j}", loc + nor * 0.035, 0.06, M["p_orange"] if j % 2 else M["p_gold"], seg=(8, 5), squash=0.75,
                                 lump=0.2, seed=40 + j))
        else:
            blooms(B, sprinkle(mound, (x, y, top), 6, rnd, zmin=top, up=0.7, gap=0.06), 0.048, (M["p_sky"],), M["heart"], rnd)
    parts.append(B.to_obj("fp_bits"))
    ob = P.join(parts, "flower_pots")
    return PT.finish(ob, dist=0.25, strength=0.55, seed=42)


PARTS = [
    ("planter_urn", build_planter_urn),
    ("planter_box", build_planter_box),
    ("topiary_cypress", build_topiary_cypress),
    ("topiary_ball", build_topiary_ball),
    ("pergola", build_pergola),
    ("blossom_tree", build_blossom_tree),
    ("cloud_bush", build_cloud_bush),
    ("flower_bed", build_flower_bed),
    ("nest_pillar", build_nest_pillar),
    ("vine_wall", build_vine_wall),
    ("hedge", build_hedge),
    ("flower_pots", build_flower_pots),
]
LIFT = {}
CAM = {
    "planter_box": (0.5, -1.8, 0.8),
    "pergola": (0.9, -1.7, 0.75),
    "vine_wall": (0.45, -1.8, 0.55),
    "hedge": (0.5, -1.8, 0.8),
    "flower_bed": (0.6, -1.6, 1.1),
    "flower_pots": (0.6, -1.7, 0.9),
}
