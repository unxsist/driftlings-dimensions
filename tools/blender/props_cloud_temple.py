"""Cloud Sea kit, art pass: the temple garden's architecture (built by props_cloud.py into assets/cloud.glb).
White marble with gold trim, sky-blue domes and tiles, magenta silk, flowering vines.

  rotunda           round domed temple (~5.3 tall, ~3.4 wide): three round steps, eight columns, an
                    entablature with a gold band, a sky-blue dome with gold ribs, a gold finial and star.
                    A warm lantern (glow) hangs under the dome at (0, 0, 2.72). Front (-Y) is the opening
                    between two columns.
  colonnade         four columns in a row along X (x = -2.25 / -0.75 / 0.75 / 2.25) on a two-step stylobate
                    (~6.2 x 1.3), an architrave with a gold band and a frieze of sky-blue and gold tiles;
                    the +X column is broken short, its architrave fallen and cracked at its foot. ~3.7 tall.
  temple_gate       an intact round marble arch gateway (~4.0 tall, opening 2.0 wide x 2.86 high, walk
                    through along Y), gold keystone with a sky-blue star, gold trim at the imposts and under
                    the cornice, a magenta silk swag across the front (flutters) with tails at the corners.
  bell_tower        square marble tower (~6.6 tall, 1.8 wide): plinth, a little wooden door, two glowing
                    arched windows on the front at z ~2.4, gold string courses, an open belfry (an arch on
                    each side with a gold edge, floor 3.99, ceiling 5.2) and a sky-blue dome with a gold finial.
                    Hub `bell_hub` at (0, 0, 4.92): the underside of the bell's beam.
  bell_tower_bell   gold bell (~0.66 tall) with a clapper, on a little wooden yoke. Pivot = the hanging point
                    (top of the yoke); everything hangs below z = 0. Place its pivot at bell_hub; it swings
                    about X (Blender) / X (glTF).
  statue_driftling  a marble Driftling holding a gold star over its head, on a square plinth with a gold
                    plaque, flowers at its foot (~2.6 tall).
  sundial           marble baluster (~1.0) with a dial: sky-blue enamel, gold ring, hour marks and gnomon
                    (the gnomon's tall end is at -Y).
  fountain          round basin (2.66 across, mosaic band of sky / gold / white / cyan tiles), a column with
                    a mid bowl and a top bowl, a gold finial with four little jets; water surfaces (material
                    `water`): the pool (z 0.37), the mid bowl (z 1.33), the top bowl (z 1.99), and curtains
                    falling from each bowl's lip (normals out). ~2.45 tall.
  reflecting_pool   rectangular pool (4.2 x 2.2) with a low marble rim and gold corner caps, a water surface
                    (z 0.16) over a sky-blue tiled floor, lily pads with magenta and pink lotus flowers.
  mosaic_floor      square floor (3.2 x 3.2, ~0.07 thick): a gold star, a ring of magenta and gold sun rays,
                    a sky-blue ring, a white field with magenta corner diamonds, an indigo and gold border;
                    a few tiles missing, grass and flowers in the gaps. Pivot at the centre of its base.
  marble_stairs     five crumbling marble steps rising 1.5 along +X (x = -1.25 at the ground to +1.25 at the
                    top), 1.6 wide; the top step's +Y end broken off and fallen beside, a crack, a vine.
  brazier           a gold bowl on a fluted marble column (~1.3 tall to the bowl's lip) with a glowing fire;
                    flame centre at (0, 0, 1.42).
  marble_bench      a gently curved marble bench (~1.8 long, seat at 0.56, ends curving toward -Y) with a
                    magenta cushion and gold bun feet.

Pivots at the base centre unless noted, fronts face -Y (glTF +Z). Colours: props_cloud_paint (PAL).
"""
import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, noise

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


# ---------------------------------------------------------------- helpers
def wob(seed, amp=0.012, f=2.2):
    """a lathe radial_fn: a gentle hand-made wobble round the axis."""
    return lambda rr, zz, phi: (rr * (1 + amp * noise.noise(Vector((math.cos(phi) * f, math.sin(phi) * f, zz * 3 + seed)))), zz)


def at(ob, x=0.0, y=0.0, z=0.0, rz=0.0):
    ob.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z'))
    return ob


def face(ob, up=True, out=False):
    """orient an open surface's normals: up (+Z) or out (away from the Z axis)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    flip = []
    for f in bm.faces:
        c = f.calc_center_median()
        n = f.normal
        d = n.dot(Vector((c.x, c.y, 0)).normalized()) if out else n.z
        if d < 0:
            flip.append(f)
    bmesh.ops.reverse_faces(bm, faces=flip)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def star_outline(n, r_out, r_in, cx=0.0, cz=0.0, a0=math.pi / 2):
    return [(cx + math.cos(a0 + math.pi * k / n) * (r_out if k % 2 == 0 else r_in),
             cz + math.sin(a0 + math.pi * k / n) * (r_out if k % 2 == 0 else r_in)) for k in range(2 * n)]


def star(name, c, r_out, r_in, th, mat, n=5, axis='Y', bevel=0.008):
    """a little star plate: axis 'Y' faces front (outline in x, z), axis 'Z' lies flat."""
    c = Vector(c)
    if axis == 'Y':
        return P.prism(name, star_outline(n, r_out, r_in, c.x, c.z), c.y - th / 2, c.y + th / 2, 'Y', mat, bevel=bevel, seg=1)
    return P.prism(name, star_outline(n, r_out, r_in, c.x, c.y), c.z - th / 2, c.z + th / 2, 'Z', mat, bevel=bevel, seg=1)


def col_base(M, z0, r, seg, name, w):
    return P.lathe(name + "_b", [(0.0, z0), (r * 1.5, z0), (r * 1.55, z0 + 0.045), (r * 1.42, z0 + 0.085), (r * 1.18, z0 + 0.115),
                                 (r * 1.06, z0 + 0.15), (0.0, z0 + 0.15)], seg=seg + 2, mat=M["marble"], radial_fn=w)


def column(M, x, y, z0, z1, r=0.18, seg=10, name="col", seed=0, abacus=True):
    """a lean marble column from z0 (floor) to z1 (top of the abacus): base, a shaft with a little
    entasis, a simple capital and a square abacus."""
    w = wob(seed, 0.014)
    hb = 0.15
    parts = [col_base(M, z0, r, seg, name, w)]
    za, zb = z0 + hb - 0.01, z1 - 0.24
    prof = []
    for i in range(5):
        t = i / 4
        prof.append((r * (1.0 + 0.035 * math.sin(math.pi * t * 0.8) - 0.09 * t), za + (zb - za) * t))
    parts.append(P.lathe(name + "_s", prof, seg=seg, mat=M["marble"], radial_fn=w))
    rt = prof[-1][0]
    if abacus:
        parts.append(P.lathe(name + "_c", [(rt * 0.96, zb - 0.02), (rt * 1.08, zb + 0.02), (rt * 1.38, zb + 0.1), (r * 1.48, zb + 0.14),
                                           (0.0, zb + 0.14)], seg=seg + 2, mat=M["marble"], radial_fn=w))
        parts.append(P.rbox(name + "_a", (r * 3.2, r * 3.2, z1 - zb - 0.13), (0, 0, (zb + 0.13 + z1) / 2), mat=M["marble"], bevel=0.025,
                            seg=1, jitter=0.01, seed=seed, freq=2.0))
    for p in parts:
        at(p, x, y)
    return parts


def broken_column(M, x, y, z0, z_top, r=0.18, seg=10, name="bcol", seed=0, amp=0.1):
    """a column snapped off at z_top: base and a shaft with a jagged top."""
    parts = [col_base(M, z0, r, seg, name, wob(seed, 0.014))]
    za = z0 + 0.14
    prof = [(r * (1.0 - 0.03 * i / 3), za + (z_top - za) * i / 3) for i in range(4)]
    rt = prof[-1][0]
    prof += [(rt * 0.6, z_top), (0.0, z_top)]
    sh = P.lathe(name + "_s", prof, seg=seg, mat=M["marble"], radial_fn=wob(seed, 0.014))
    off = Vector((seed * 3.1, seed * 1.7, 0))
    for v in sh.data.vertices:
        if v.co.z > z_top - 1e-4:
            q = Vector((v.co.x, v.co.y, 0))
            v.co.z += 0.6 * amp * v.co.x / r + amp * noise.noise(q * 6 + off) + 0.4 * amp * noise.noise(q * 15 + off)
    sh.data.update()
    parts.append(sh)
    for p in parts:
        at(p, x, y)
    return parts


def col_vine(B, M, rnd, cx, cy, r, z0, z1, turns=1.0, a0=-1.6, flowers=(), magenta=(), leaf=(0.15, 0.095)):
    """a flowering vine spiralling up a column at (cx, cy); magenta: fractions along it for magenta blooms."""
    pts = [Vector((cx + math.cos(a0 - 0.3) * (r + 0.2), cy + math.sin(a0 - 0.3) * (r + 0.2), z0 - 0.01)),
           Vector((cx + math.cos(a0 - 0.15) * (r + 0.07), cy + math.sin(a0 - 0.15) * (r + 0.07), z0 + 0.12))]
    n = max(4, int((z1 - z0) / 0.22))
    for k in range(n + 1):
        t = k / n
        a = a0 + t * TAU * turns
        rr = r * (1.03 - 0.08 * t) + 0.035 + 0.01 * math.sin(k * 1.7)
        pts.append(Vector((cx + math.cos(a) * rr, cy + math.sin(a) * rr, z0 + 0.2 + t * (z1 - z0 - 0.2))))

    def away(p):
        return (Vector((p.x - cx, p.y - cy, 0)).normalized() + Vector((0, 0, 0.25))).normalized()
    tb = P.vine(B, pts, 0.024, M, rnd, step=0.11, away=away, leaf=leaf, flowers=flowers, flower_r=0.075, leaf_rings=1)
    S = P.catmull(pts, 0.11)
    for fr in magenta:
        p = S[min(len(S) - 1, max(1, int(fr * (len(S) - 1))))]
        nn = away(p)
        B.flower(p + nn * 0.04, nn + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0.3)), 0.08 * rnd.uniform(0.9, 1.15),
                 M["p_magenta"], M["heart"], spin=rnd.uniform(0, 1))
    return tb


def bloom(B, M, rnd, c, n=(0, 0, 1), r=0.075, col="magenta"):
    B.flower(Vector(c), Vector(n), r * rnd.uniform(0.9, 1.12), M["p_" + col] if col not in ("white", "pinkish") else
             (M["petal"] if col == "white" else M["petal_peach"]), M["heart"], spin=rnd.uniform(0, 1))


def tufts(B, M, rnd, spots):
    """spots: (x, y, z, n, size, flowers, peach)."""
    for x, y, z, n, s, f, pe in spots:
        B.tuft((x, y, z), M, rnd, n=n, size=s, flowers=f, peach=pe)


# ================================================================ rotunda
def build_rotunda(M):
    rnd = random.Random(3101)
    parts = []
    mar = M["marble"]
    # three round steps
    prof = [(0.0, 0.0), (1.70, 0.0), (1.72, 0.02), (1.72, 0.13), (1.69, 0.16), (1.55, 0.16), (1.55, 0.29), (1.52, 0.32),
            (1.38, 0.32), (1.38, 0.45), (1.35, 0.48), (0.0, 0.48)]
    parts.append(P.lathe("ro_steps", prof, seg=32, mat=mar, radial_fn=wob(1, 0.01, 3.0)))
    # the floor's inlay: a sky-blue disc in a gold ring with a gold star
    parts.append(P.lathe("ro_inlay", [(0.0, 0.487), (0.58, 0.487), (0.59, 0.478)], seg=24, mat=M["p_sky"]))
    parts.append(P.lathe("ro_inring", [(0.58, 0.478), (0.585, 0.489), (0.65, 0.489), (0.655, 0.478)], seg=24, mat=M["gold"]))
    parts.append(star("ro_instar", (0, 0, 0.492), 0.36, 0.15, 0.012, M["gold"], n=8, axis='Z', bevel=0.0))
    # eight columns round the floor, an opening at the front (-Y)
    Z0, Z1, RC = 0.48, 3.15, 1.17
    cols = []
    for k in range(8):
        a = -math.pi / 2 + math.pi / 8 + TAU * k / 8
        cols.append((math.cos(a) * RC, math.sin(a) * RC))
        parts += column(M, cols[-1][0], cols[-1][1], Z0, Z1, r=0.165, seg=10, name=f"ro_c{k}", seed=k)
    # the entablature (a closed ring: its underside is the ceiling), a gold band round it
    parts.append(P.lathe("ro_ent", [(0.0, 3.2), (0.98, 3.2), (1.02, 3.15), (1.36, 3.15), (1.4, 3.19), (1.4, 3.42), (1.47, 3.46),
                                    (1.49, 3.52), (1.46, 3.58), (1.34, 3.58), (0.0, 3.58)], seg=32, mat=mar, radial_fn=wob(2, 0.008)))
    parts.append(P.lathe("ro_band", [(1.395, 3.255), (1.42, 3.265), (1.42, 3.345), (1.395, 3.355)], seg=32, mat=M["gold"]))
    # the sky-blue dome, gold ribs, the finial and its star
    RD, HD, ZD = 1.3, 1.05, 3.57
    dome = [(RD * math.cos(math.pi / 2 * i / 8), ZD + HD * math.sin(math.pi / 2 * i / 8)) for i in range(8)] + [(0.0, ZD + HD)]
    parts.append(P.lathe("ro_dome", dome, seg=28, mat=M["p_sky"], radial_fn=wob(3, 0.008)))
    for k in range(8):
        a = TAU * k / 8 + TAU / 16
        pts = []
        for t in (0.0, 0.18, 0.36, 0.54, 0.72, 0.86):
            th = math.pi / 2 * t
            rr, zz = RD * math.cos(th) + 0.012, ZD + HD * math.sin(th) + 0.012
            pts.append(Vector((math.cos(a) * rr, math.sin(a) * rr, zz)))
        parts.append(P.tube(f"ro_rib{k}", pts, 0.036, M["gold"], res=2, bevel_res=0, taper=(1.15, 0.7)))
    parts.append(P.lathe("ro_fin", [(0.0, 4.56), (0.2, 4.58), (0.22, 4.64), (0.15, 4.7), (0.07, 4.74), (0.11, 4.81), (0.11, 4.88),
                                    (0.06, 4.93), (0.035, 5.0), (0.0, 5.03)], seg=12, mat=M["gold"]))
    parts.append(star("ro_star", (0, 0, 5.17), 0.17, 0.075, 0.06, M["gold"], n=5))
    # the lantern hanging under the dome: a gold cap and cage round a glowing body
    parts.append(P.rope("ro_lrope", [(0, 0, 3.2), (0, 0, 2.94)], 0.012, M["rope"], sides=0))
    parts.append(P.lathe("ro_lcap", [(0.0, 2.98), (0.04, 2.97), (0.13, 2.9), (0.15, 2.87), (0.0, 2.87)], seg=10, mat=M["gold"]))
    parts.append(P.lathe("ro_lglow", [(0.0, 2.88), (0.1, 2.86), (0.13, 2.76), (0.12, 2.64), (0.08, 2.57), (0.0, 2.55)], seg=10,
                         mat=M["glow_warm"]))
    for z, rr in ((2.78, 0.135), (2.64, 0.125)):
        parts.append(P.torus("ro_lband", rr, 0.012, (0, 0, z), M["gold"], seg=(12, 4)))
    parts.append(P.lathe("ro_lfoot", [(0.0, 2.57), (0.06, 2.56), (0.03, 2.5), (0.0, 2.47)], seg=8, mat=M["gold"]))
    # flowering vines up the two columns either side of the opening, and a strand hanging off the front
    B = P.Batch()
    for k, (a0, tr, fl, mg) in ((0, (-2.2, 1.1, ((0.35, False), (0.7, True)), (0.2, 0.5, 0.85))),
                                (7, (-0.9, 0.9, ((0.45, True), (0.8, False)), (0.3, 0.62, 0.95)))):
        cx, cy = cols[k]
        parts.append(col_vine(B, M, rnd, cx, cy, 0.165, Z0, Z1 - 0.15, turns=tr, a0=a0, flowers=fl, magenta=mg))
    hang = [(0.55, -1.43, 3.52), (0.6, -1.5, 3.4), (0.62, -1.5, 3.15), (0.6, -1.48, 2.85), (0.64, -1.47, 2.6)]
    parts.append(P.vine(B, hang, 0.02, M, rnd, step=0.1, away=lambda p: Vector((0, -1, 0.1)).normalized(), leaf=(0.13, 0.085),
                        leaf_rings=1, flowers=((1.0, True),), flower_r=0.075))
    bloom(B, M, rnd, (0.62, -1.53, 3.05), (0, -1, 0.2), 0.075, "magenta")
    tufts(B, M, rnd, [(-1.25, -1.25, 0.0, 6, 0.22, 2, True), (1.5, -0.65, 0.0, 5, 0.2, 1, False), (0.2, 1.68, 0.0, 6, 0.2, 1, False),
                      (-0.9, -1.25, 0.32, 4, 0.14, 1, False)])
    for x, y, col in ((-1.45, -1.05, "magenta"), (1.25, -1.15, "gold"), (1.4, -0.9, "rose")):
        bloom(B, M, rnd, (x, y, 0.12), (0, -0.3, 1), 0.09, col)
    parts.append(B.to_obj("ro_bits"))
    ob = P.join(parts, "rotunda")
    return PT.finish(ob, dist=0.55, strength=0.55, tint=0.06, tint_mats=("marble",), mottle=0.04, seed=31)


# ================================================================ colonnade
def build_colonnade(M):
    rnd = random.Random(3201)
    parts = []
    mar = M["marble"]
    # the stylobate: two steps of cut stones
    for k, (xs, y, z0, h) in enumerate(((((-3.1, -1.0), (-1.0, 1.1), (1.1, 3.1)), 0.65, 0.0, 0.18),
                                        (((-2.95, -1.5), (-1.5, 0.0), (0.0, 1.5), (1.5, 2.95)), 0.52, 0.18, 0.18))):
        for i, (xa, xb) in enumerate(xs):
            parts.append(P.rbox(f"co_st{k}{i}", (xb - xa - 0.025, 2 * y + rnd.uniform(-0.02, 0.02), h - 0.01),
                                ((xa + xb) / 2 + rnd.uniform(-0.01, 0.01), rnd.uniform(-0.012, 0.012), z0 + h / 2),
                                rot=(0, 0, rnd.uniform(-0.012, 0.012)), mat=mar, bevel=0.035, seg=1 + k, jitter=0.014,
                                seed=10 * k + i, freq=1.4))
    Z0, Z1 = 0.36, 3.2
    for i, x in enumerate((-2.25, -0.75, 0.75)):
        parts += column(M, x, 0, Z0, Z1, r=0.2, seg=10, name=f"co_c{i}", seed=i + 4)
    parts += broken_column(M, 2.25, 0, Z0, 1.45, r=0.2, seg=10, name="co_cb", seed=9, amp=0.12)
    # the architrave, a cornice on it, a gold band and a frieze of diamond tiles along the front
    for i, (xa, xb) in enumerate(((-2.66, -0.75), (-0.75, 0.75), (0.75, 1.36))):
        blk = P.rbox(f"co_ar{i}", (xb - xa - 0.02, 0.72, 0.4), ((xa + xb) / 2, 0, Z1 + 0.2), mat=mar, bevel=0.035, seg=2, jitter=0.012,
                     seed=20 + i, freq=1.4)
        if i == 2:   # snapped off where the column below gave way
            P.chip(blk, (xb, -0.36, Z1 + 0.4), 0.42, 0.2)
            P.chip(blk, (xb, 0.36, Z1), 0.36, 0.16)
        parts.append(blk)
        cor = P.rbox(f"co_cor{i}", (xb - xa - 0.03 - (0.25 if i == 2 else 0), 0.84, 0.1),
                     ((xa + xb) / 2 - (0.12 if i == 2 else 0), 0, Z1 + 0.45), mat=mar, bevel=0.03, seg=1, jitter=0.01, seed=30 + i)
        parts.append(cor)
    parts.append(P.rbox("co_gold", (3.95, 0.76, 0.07), (-0.69, 0, Z1 + 0.1), mat=M["gold"], bevel=0.012, seg=1))
    B = P.Batch()
    u = Vector((1, 0, 1)).normalized()
    v = Vector((-1, 0, 1)).normalized()
    x = -2.5
    k = 0
    while x < 1.05:
        B.slab((x, -0.362, Z1 + 0.26), u, v, 0.11, 0.11, 0.018, M["p_sky"] if k % 2 == 0 else M["p_gold"])
        x += 0.2
        k += 1
    # the fallen architrave piece, cracked in two, and a drum at the broken column's foot
    a = P.rbox("co_fa", (0.72, 0.62, 0.38), (2.55, -1.0, 0.18), rot=(0.08, -0.05, 0.35), mat=mar, bevel=0.035, seg=2, jitter=0.02,
               seed=41)
    b = P.rbox("co_fb", (0.48, 0.6, 0.36), (3.08, -0.62, 0.16), rot=(-0.1, 0.12, 0.52), mat=mar, bevel=0.035, seg=2, jitter=0.02,
               seed=42)
    P.chip(a, (2.92, -0.95, 0.38), 0.3, 0.14)
    P.chip(b, (2.85, -0.75, 0.0), 0.28, 0.12)
    parts += [a, b]
    drum = P.lathe("co_drum", [(0.0, 0.0), (0.19, 0.0), (0.2, 0.03), (0.2, 0.42), (0.18, 0.45), (0.0, 0.45)], seg=10, mat=mar,
                   radial_fn=wob(5, 0.02))
    drum.data.transform(Matrix.Translation((1.85, 0.95, 0.19)) @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Rotation(0.5, 4, 'X')
                        @ Matrix.Translation((0, 0, -0.22)))
    parts.append(drum)
    parts.append(P.rbox("co_chip", (0.2, 0.16, 0.12), (1.95, -0.9, 0.05), rot=(0.3, 0.2, 0.8), mat=mar, bevel=0.03, seg=1, jitter=0.02,
                        seed=7, freq=4))
    # vines: up the first column and along the architrave's front, a strand hanging down
    parts.append(col_vine(B, M, rnd, -2.25, 0, 0.2, Z0, Z1 - 0.1, turns=1.2, a0=-2.0, flowers=((0.3, False), (0.66, True)),
                          magenta=(0.15, 0.45, 0.8)))
    drape = [(-2.4, -0.42, 3.05), (-1.9, -0.44, 3.12), (-1.5, -0.45, 2.95), (-1.1, -0.44, 3.1), (-0.75, -0.43, 3.14)]
    parts.append(P.vine(B, drape, 0.022, M, rnd, step=0.11, away=lambda p: Vector((0, -1, 0.15)).normalized(), leaf=(0.14, 0.09),
                        leaf_rings=1, flowers=((0.25, True), (0.6, False), (0.95, True)), flower_r=0.075))
    for x0, z0, col in ((-1.85, 3.16, "magenta"), (-1.1, 3.14, "gold"), (-0.42, 3.0, "rose")):
        bloom(B, M, rnd, (x0, -0.5, z0), (0, -1, 0.3), 0.08, col)
    # a vine across the broken stump, tufts on the steps and at the foot
    tufts(B, M, rnd, [(2.22, 0.02, 1.48, 6, 0.18, 1, False), (-3.0, -0.72, 0.0, 6, 0.22, 2, True), (3.2, 0.5, 0.0, 5, 0.2, 1, True)])
    # a sky-blue silk swag between the middle columns, gold knots where it's tied
    def swag(u, v):
        s4 = 4 * u * (1 - u)
        return Vector((-0.62 + 1.24 * u, -0.43 - 0.05 * s4 - 0.03 * v * s4, Z1 + 0.12 - 0.42 * s4 - v * (0.16 + 0.12 * s4)))
    parts.append(PT.silk_sheet("co_swag", swag, 10, 2, M["s_sky"], weight=lambda u, v: min(1.0, 4 * u * (1 - u) * 0.8 + v * 0.35)))
    for x0 in (-0.64, 0.64):
        parts.append(P.uvsphere("co_knot", 0.06, (8, 5), (x0, -0.44, Z1 + 0.12), mat=M["gold"]))
        parts.append(PT.silk_sheet("co_tail", lambda u, v, x0=x0: Vector((x0 - 0.05 + 0.1 * u, -0.45 - 0.03 * math.sin(v * 3) * v,
                                                                           Z1 + 0.1 - 0.62 * v)), 1, 4, M["s_sky"], weight=lambda u, v: v))
    for x0, y0, col in ((-2.9, -0.82, "magenta"), (0.45, -0.82, "gold")):
        bloom(B, M, rnd, (x0, y0, 0.13), (0, -0.3, 1), 0.09, col)
    parts.append(B.to_obj("co_bits"))
    ob = P.join(parts, "colonnade")
    return PT.finish(ob, dist=0.5, strength=0.55, tint=0.08, tint_mats=("marble",), mottle=0.04, seed=32)


# ================================================================ temple gate
def build_temple_gate(M):
    rnd = random.Random(3301)
    parts = []
    mar = M["marble"]
    PX, PW, PD = 1.35, 0.7, 0.8
    SPRING, RIN, ROUT = 1.86, 1.0, 1.55
    for side in (-1, 1):
        cx = side * PX
        parts.append(P.rbox("tg_pl", (PW + 0.18, PD + 0.16, 0.24), (cx, 0, 0.12), mat=mar, bevel=0.04, seg=1, jitter=0.015, seed=2 + side))
        z = 0.24
        for ci, h in enumerate((0.52, 0.5, 0.44)):
            parts.append(P.rbox("tg_c", (PW + rnd.uniform(-0.01, 0.02), PD + rnd.uniform(-0.01, 0.02), h - 0.02),
                                (cx + rnd.uniform(-0.015, 0.015), rnd.uniform(-0.01, 0.01), z + h / 2),
                                rot=(0, 0, rnd.uniform(-0.03, 0.03)), mat=mar, bevel=0.045, seg=1 if ci == 1 else 2, jitter=0.016,
                                seed=10 * side + ci, freq=1.4))
            z += h
        parts.append(P.rbox("tg_imp", (PW + 0.14, PD + 0.12, 0.16), (cx, 0, z + 0.08), mat=mar, bevel=0.035, seg=2, jitter=0.01,
                            seed=40 + side))
        parts.append(P.rbox("tg_impg", (PW + 0.17, PD + 0.15, 0.045), (cx, 0, z + 0.025), mat=M["gold"], bevel=0.012, seg=1))
    # voussoirs, the keystone gold with a sky-blue star on its face
    k = 9
    d_ang = math.pi / k
    for i in range(k):
        a0 = math.pi - i * d_ang - 0.012
        a1 = math.pi - (i + 1) * d_ang + 0.012
        key = i == 4
        ro = ROUT + (0.09 if key else rnd.uniform(-0.02, 0.02))
        dep = 0.86 if key else 0.76
        parts.append(P.prism("tg_v", P.arc_outline(a0, a1, RIN - (0.06 if key else 0.0), ro, 2, 0.0, SPRING), -dep / 2, dep / 2, 'Y',
                             M["gold"] if key else mar, bevel=0.04, seg=2, jitter=0.0 if key else 0.012, seed=100 + i, freq=1.4))
    parts.append(star("tg_kstar", (0, -0.435, SPRING + 1.25), 0.15, 0.065, 0.02, M["p_sky"], n=5))
    # spandrels and a cornice: the arch stands in a square frame
    for side in (-1, 1):
        # from the cornice's underside down the pier's outer edge, then up the extrados
        out = [(0.1, 3.5), (1.7, 3.5), (1.7, SPRING)] + [(math.cos(math.radians(84) * j / 8) * (ROUT - 0.02),
                                                          SPRING + math.sin(math.radians(84) * j / 8) * (ROUT - 0.02)) for j in range(9)]
        if side < 0:
            out = [(-x, z) for x, z in out][::-1]
        parts.append(P.prism("tg_sp", out, -0.33, 0.33, 'Y', mar, bevel=0.025, seg=1, jitter=0.008, seed=60 + side))
    parts.append(P.rbox("tg_cor", (3.72, 0.94, 0.18), (0, 0, 3.6), mat=mar, bevel=0.04, seg=2, jitter=0.01, seed=70))
    parts.append(P.rbox("tg_corg", (3.75, 0.97, 0.045), (0, 0, 3.525), mat=M["gold"], bevel=0.012, seg=1))
    # a gold star standing on the cornice, gold balls at its ends
    parts.append(star("tg_top", (0, 0, 3.92), 0.22, 0.095, 0.07, M["gold"], n=5))
    parts.append(P.lathe("tg_topst", [(0.0, 3.69), (0.07, 3.69), (0.05, 3.74), (0.03, 3.72), (0.0, 3.73)], seg=8, mat=M["gold"]))
    for x in (-1.7, 1.7):
        parts.append(P.uvsphere("tg_ball", 0.09, (10, 6), (x, 0, 3.77), mat=M["gold"]))
    # the magenta silk swag across the front, tied at the cornice's corners, with tails
    Y0, TIE = -0.5, 3.42

    def swag(u, v):
        s = 4 * u * (1 - u)
        x = -1.66 + 3.32 * u
        top = TIE - 0.62 * s
        z = top - v * (0.2 + 0.2 * s)
        y = Y0 - 0.05 * s - 0.06 * v * s + 0.012 * math.sin(u * 19) * v
        return Vector((x, y, z))
    parts.append(PT.silk_sheet("tg_swag", swag, 16, 3, M["s_magenta"], weight=lambda u, v: min(1.0, 4 * u * (1 - u) * 0.8 + v * 0.35)))
    for side in (-1, 1):
        def tail(u, v, side=side):
            return Vector((side * (1.69 - 0.12 * u + 0.03 * math.sin(v * 5) * v), Y0 - 0.02 - 0.05 * math.sin(v * 3.5) * v, TIE + 0.02 - 1.2 * v))
        parts.append(PT.silk_sheet(f"tg_tail{side}", tail, 2, 6, M["s_magenta"], weight=lambda u, v: v ** 0.9))
        parts.append(P.uvsphere("tg_knot", 0.075, (10, 6), (side * 1.67, Y0 - 0.02, TIE + 0.02), mat=M["gold"]))
    # flowers at its feet and in the spandrels
    B = P.Batch()
    tufts(B, M, rnd, [(-1.82, -0.5, 0.0, 6, 0.22, 2, True), (1.85, -0.46, 0.0, 6, 0.21, 2, False), (-0.95, -0.52, 0.0, 5, 0.17, 1, False),
                      (1.0, 0.5, 0.0, 5, 0.18, 1, True)])
    for x0, y0, col in ((-1.95, -0.62, "magenta"), (1.7, -0.62, "gold"), (-1.0, -0.66, "violet"), (2.0, -0.35, "rose")):
        bloom(B, M, rnd, (x0, y0, 0.14), (0, -0.4, 1), 0.09, col)
    # a vine climbing the left pier's front and over onto the cornice
    pts = [(-1.55, -0.52, 0.0), (-1.5, -0.44, 0.5), (-1.62, -0.43, 1.1), (-1.48, -0.44, 1.7), (-1.6, -0.5, 2.3), (-1.45, -0.36, 2.9),
           (-1.3, -0.36, 3.3)]
    parts.append(P.vine(B, pts, 0.026, M, rnd, step=0.12, away=lambda p: Vector((0, -1, 0.15)).normalized(), leaf=(0.16, 0.1),
                        leaf_rings=1, flowers=((0.3, False), (0.62, True)), flower_r=0.08))
    for fr, col in ((0.15, "magenta"), (0.45, "gold"), (0.8, "magenta")):
        p = Vector(pts[int(fr * (len(pts) - 1))]) + Vector((0.04, -0.08, 0.1))
        bloom(B, M, rnd, p, (0, -1, 0.3), 0.08, col)
    parts.append(B.to_obj("tg_bits"))
    ob = P.join(parts, "temple_gate")
    return PT.finish(ob, dist=0.5, strength=0.55, tint=0.08, tint_mats=("marble",), mottle=0.04, seed=33)


# ================================================================ bell tower
def arched(w, z0, zs, n=6, cx=0.0):
    """an arched opening's outline in (x, z): straight sides from z0 to zs, a half circle over."""
    r = w / 2
    pts = [(cx - r, z0), (cx + r, z0)]
    for j in range(n + 1):
        a = math.pi * j / n
        pts.append((cx + math.cos(a) * r, zs + math.sin(a) * r))
    return pts


def build_bell_tower(M):
    rnd = random.Random(3401)
    parts = []
    mar = M["marble"]
    W = 1.7
    H = W / 2
    # plinth, shaft in three courses, corner pilasters, gold string courses
    parts.append(P.rbox("bt_pl", (2.1, 2.1, 0.22), (0, 0, 0.11), mat=mar, bevel=0.04, seg=2, jitter=0.015, seed=1))
    parts.append(P.rbox("bt_pl2", (1.94, 1.94, 0.18), (0, 0, 0.31), mat=mar, bevel=0.035, seg=2, jitter=0.012, seed=2))
    for k, (z0, z1) in enumerate(((0.4, 1.6), (1.62, 2.86), (2.88, 3.85))):
        parts.append(P.rbox(f"bt_sh{k}", (W - 0.02 * k, W - 0.02 * k, z1 - z0 - 0.01), (rnd.uniform(-0.01, 0.01), 0, (z0 + z1) / 2),
                            mat=mar, bevel=0.035, seg=2, jitter=0.012, seed=10 + k, freq=1.2))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(P.rbox("bt_pil", (0.3, 0.3, 3.45), (sx * (H - 0.1), sy * (H - 0.1), 0.4 + 3.45 / 2), mat=mar, bevel=0.03, seg=1,
                                jitter=0.01, seed=20 + sx + 2 * sy, freq=1.5))
    for z in (1.6, 3.85):
        parts.append(P.rbox("bt_g", (W + 0.14, W + 0.14, 0.06), (0, 0, z), mat=M["gold"], bevel=0.015, seg=1))
    parts.append(P.rbox("bt_flr", (2.0, 2.0, 0.14), (0, 0, 3.92), mat=mar, bevel=0.035, seg=2, jitter=0.01, seed=30))
    # the front: a little arched wooden door with gold studs, two glowing arched windows over it
    FY = -H - 0.035
    parts.append(P.prism("bt_door", arched(0.62, 0.4, 1.12, 5), FY - 0.02, FY + 0.06, 'Y', M["p_wood"], bevel=0.02, seg=1))
    parts.append(P.tube("bt_dfr", [Vector(p) for p in
                                   [(-0.36, FY - 0.03, 0.4)] + [(math.cos(math.pi * (1 - j / 6)) * 0.36, FY - 0.03,
                                                                 1.12 + math.sin(math.pi * (1 - j / 6)) * 0.36) for j in range(7)]
                                   + [(0.36, FY - 0.03, 0.4)]], 0.045, mar, res=2, bevel_res=1))
    B = P.Batch()
    for x, z in ((-0.17, 0.62), (0.17, 0.62), (-0.17, 0.95), (0.17, 0.95)):
        B.gem((x, FY - 0.035, z), (0, -1, 0), (1, 0, 0), 0.02, 0.022, 0.022, M["gold"], sides=4)
    parts.append(P.torus("bt_ring", 0.05, 0.012, (0.16, FY - 0.04, 0.78), M["gold"], rot=(math.pi / 2, 0, 0), seg=(10, 4)))
    WZ0, WZS = 2.15, 2.5
    for x in (-0.33, 0.33):
        parts.append(P.prism("bt_win", arched(0.28, WZ0, WZS, 5, x), FY - 0.012, FY + 0.03, 'Y', M["glow_warm"], bevel=0.0, seg=1))
        fr = [(x - 0.17, FY - 0.03, WZ0 - 0.02)] + [(x + math.cos(math.pi * (1 - j / 6)) * 0.17, FY - 0.03,
                                                     WZS + math.sin(math.pi * (1 - j / 6)) * 0.17) for j in range(7)] + \
             [(x + 0.17, FY - 0.03, WZ0 - 0.02)]
        parts.append(P.tube("bt_wfr", [Vector(p) for p in fr], 0.032, mar, res=2, bevel_res=1))
        # a mullion cross in gold
        B.slab((x, FY - 0.015, WZ0 + 0.22), (0, 0, 1), (1, 0, 0), 0.44, 0.022, 0.02, M["gold"])
        B.slab((x, FY - 0.015, WZ0 + 0.2), (1, 0, 0), (0, 0, 1), 0.28, 0.022, 0.02, M["gold"])
    # a terracotta window box of magenta and gold flowers under the windows
    parts.append(P.rbox("bt_box", (1.0, 0.2, 0.16), (0, FY - 0.1, WZ0 - 0.12), mat=M["p_terracotta"], bevel=0.025, seg=1))
    parts.append(P.rbox("bt_sill", (1.08, 0.24, 0.04), (0, FY - 0.1, WZ0 - 0.02), mat=mar, bevel=0.012, seg=1))
    for j in range(7):
        x = -0.42 + 0.14 * j
        col = ("magenta", "gold", "rose", "magenta", "gold", "violet", "magenta")[j]
        B.leaf((x, FY - 0.1, WZ0 + 0.0), (rnd.uniform(-0.4, 0.4), -0.6, 0.7), (0, -1, 0.3), 0.1, 0.06, M["leaf"])
        bloom(B, M, rnd, (x + rnd.uniform(-0.02, 0.02), FY - 0.14, WZ0 + 0.06 + rnd.uniform(0, 0.04)), (0, -0.6, 1), 0.055, col)
    # the belfry: four corner piers, an arch on each side, the beam the bell hangs from
    BZ0, BZ1 = 3.99, 5.2
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(P.rbox("bt_bp", (0.42, 0.42, BZ1 - BZ0), (sx * (H - 0.21), sy * (H - 0.21), (BZ0 + BZ1) / 2), mat=mar, bevel=0.03,
                                seg=1, jitter=0.01, seed=40 + sx + 2 * sy))
    # each side: a panel between the piers with a round-headed opening, a gold edge round the arch
    AZ, AR = 4.6, 0.43
    panel = [(-AR - 0.02, BZ1 + 0.01), (AR + 0.02, BZ1 + 0.01), (AR + 0.02, AZ)] + \
            [(math.cos(math.pi * j / 8) * AR, AZ + math.sin(math.pi * j / 8) * AR) for j in range(9)] + [(-AR - 0.02, AZ)]
    for k in range(4):
        pn = P.prism("bt_pan", panel, -0.15, 0.15, 'Y', mar, bevel=0.02, seg=1, jitter=0.004, seed=50 + k)
        gt = P.tube("bt_aedge", [Vector((math.cos(math.pi * j / 8) * (AR - 0.01), -0.155, AZ + math.sin(math.pi * j / 8) * (AR - 0.01)))
                                 for j in range(9)], 0.022, M["gold"], res=2, bevel_res=0)
        for o in (pn, gt):
            o.data.transform(Matrix.Rotation(TAU * k / 4, 4, 'Z') @ Matrix.Translation((0, -H + 0.15, 0)))
            parts.append(o)
    parts.append(P.rbox("bt_top", (1.86, 1.86, 0.3), (0, 0, BZ1 + 0.15), mat=mar, bevel=0.035, seg=2, jitter=0.01, seed=60))
    parts.append(P.rbox("bt_cor", (2.02, 2.02, 0.13), (0, 0, BZ1 + 0.36), mat=mar, bevel=0.035, seg=2, jitter=0.008, seed=61))
    parts.append(P.rbox("bt_corg", (2.05, 2.05, 0.045), (0, 0, BZ1 + 0.3), mat=M["gold"], bevel=0.012, seg=1))
    # the beam the bell hangs from, low enough that the bell shows in the openings
    parts.append(P.rbox("bt_beam", (1.35, 0.14, 0.12), (0, 0, 4.98), mat=M["p_wood"], bevel=0.02, seg=1))
    PT.hub("bell_hub", (0.0, 0.0, 4.92))
    # the dome: a little drum, a sky-blue dome, gold ribs and finial
    ZT = BZ1 + 0.425
    parts.append(P.lathe("bt_drum", [(0.0, ZT), (0.74, ZT), (0.76, ZT + 0.03), (0.74, ZT + 0.12), (0.7, ZT + 0.14), (0.0, ZT + 0.14)],
                         seg=24, mat=mar, radial_fn=wob(4, 0.008)))
    RD, HD, ZD = 0.7, 0.62, ZT + 0.13
    dome = [(RD * math.cos(math.pi / 2 * i / 7), ZD + HD * math.sin(math.pi / 2 * i / 7)) for i in range(7)] + [(0.0, ZD + HD)]
    parts.append(P.lathe("bt_dome", dome, seg=24, mat=M["p_sky"], radial_fn=wob(5, 0.008)))
    for k in range(4):
        a = TAU * k / 4 + TAU / 8
        pts = []
        for t in (0.0, 0.25, 0.5, 0.72, 0.86):
            th = math.pi / 2 * t
            rr, zz = RD * math.cos(th) + 0.01, ZD + HD * math.sin(th) + 0.01
            pts.append(Vector((math.cos(a) * rr, math.sin(a) * rr, zz)))
        parts.append(P.tube(f"bt_rib{k}", pts, 0.03, M["gold"], res=2, bevel_res=0, taper=(1.1, 0.7)))
    zf = ZD + HD - 0.04
    parts.append(P.lathe("bt_fin", [(0.0, zf), (0.13, zf + 0.01), (0.14, zf + 0.06), (0.08, zf + 0.11), (0.05, zf + 0.16), (0.08, zf + 0.22),
                                    (0.05, zf + 0.27), (0.02, zf + 0.4), (0.0, zf + 0.42)], seg=10, mat=M["gold"]))
    # a flowering vine up the front-left corner, tufts at the foot
    vp = [(-1.02, -0.98, 0.0), (-0.92, -0.91, 0.4), (-0.95, -0.88, 1.0), (-0.88, -0.92, 1.55), (-0.96, -0.9, 2.1), (-0.9, -0.92, 2.7),
          (-0.94, -0.88, 3.1)]
    parts.append(P.vine(B, vp, 0.026, M, rnd, step=0.12, away=lambda p: Vector((-0.6, -0.8, 0.2)).normalized(), leaf=(0.16, 0.1),
                        leaf_rings=1, flowers=((0.25, False), (0.55, True), (0.9, False)), flower_r=0.08))
    for fr, col in ((0.4, "magenta"), (0.7, "gold"), (0.98, "magenta")):
        p = Vector(vp[int(fr * (len(vp) - 1))]) + Vector((-0.05, -0.06, 0.08))
        bloom(B, M, rnd, p, (-0.5, -1, 0.3), 0.08, col)
    tufts(B, M, rnd, [(-1.1, -1.1, 0.0, 6, 0.22, 2, True), (1.12, -1.0, 0.0, 6, 0.2, 1, False), (0.95, 1.12, 0.0, 5, 0.19, 1, True),
                      (-0.55, -1.08, 0.0, 4, 0.15, 1, False)])
    for x0, y0, col in ((-1.25, -0.95, "magenta"), (1.25, -1.2, "gold"), (0.55, -1.12, "violet")):
        bloom(B, M, rnd, (x0, y0, 0.13), (0, -0.4, 1), 0.09, col)
    parts.append(B.to_obj("bt_bits"))
    ob = P.join(parts, "bell_tower")
    return PT.finish(ob, dist=0.55, strength=0.55, tint=0.07, tint_mats=("marble",), mottle=0.04, seed=34)


def build_bell_tower_bell(M):
    parts = []
    # the yoke: a little wooden block with a gold strap; the pivot is its top
    parts.append(P.rbox("bb_yoke", (0.34, 0.12, 0.09), (0, 0, -0.045), mat=M["p_wood"], bevel=0.02, seg=1))
    parts.append(P.torus("bb_loop", 0.055, 0.016, (0, 0, -0.12), M["gold"], rot=(math.pi / 2, 0, 0), seg=(12, 4)))
    prof = [(0.0, -0.15), (0.07, -0.155), (0.12, -0.19), (0.15, -0.25), (0.165, -0.33), (0.18, -0.43), (0.22, -0.52), (0.27, -0.58),
            (0.3, -0.63), (0.31, -0.66), (0.28, -0.665), (0.24, -0.63), (0.19, -0.56), (0.15, -0.44), (0.12, -0.3), (0.08, -0.22),
            (0.0, -0.2)]
    parts.append(P.lathe("bb_bell", prof, seg=18, mat=M["gold"]))
    parts.append(P.torus("bb_band", 0.18, 0.014, (0, 0, -0.42), M["gold"], seg=(18, 4)))
    parts.append(P.torus("bb_lip", 0.29, 0.016, (0, 0, -0.6), M["gold"], seg=(20, 4)))
    # the clapper on its rod
    parts.append(P.tube("bb_rod", [Vector((0, 0, -0.2)), Vector((0, 0, -0.55))], 0.014, M["p_wood_dark"], res=1, bevel_res=0))
    parts.append(P.uvsphere("bb_clap", 0.055, (10, 6), (0, 0, -0.58), mat=M["p_wood_dark"]))
    ob = P.join(parts, "bell_tower_bell")
    return PT.finish(ob, dist=0.15, strength=0.4, ground=False, seed=35)


# ================================================================ statue
def build_statue_driftling(M):
    rnd = random.Random(3501)
    parts = []
    mar = M["marble"]
    # the plinth: a step, a die with a gold plaque, a cornice
    parts.append(P.rbox("sd_st", (1.0, 1.0, 0.16), (0, 0, 0.08), mat=mar, bevel=0.035, seg=2, jitter=0.012, seed=1))
    parts.append(P.rbox("sd_die", (0.76, 0.76, 0.5), (0, 0, 0.41), mat=mar, bevel=0.03, seg=2, jitter=0.01, seed=2))
    parts.append(P.rbox("sd_cap", (0.92, 0.92, 0.1), (0, 0, 0.71), mat=mar, bevel=0.03, seg=2, jitter=0.008, seed=3))
    parts.append(P.rbox("sd_plq", (0.46, 0.03, 0.24), (0, -0.385, 0.42), mat=M["gold"], bevel=0.012, seg=1))
    parts.append(star("sd_pstar", (0, -0.405, 0.42), 0.075, 0.032, 0.012, M["p_sky"], n=5, bevel=0.0))
    # the Driftling: a round body and a big round head under a mop of hair, stubby arms raised
    Z = 0.76
    parts.append(P.uvsphere("sd_body", 1.0, (14, 8), (0, 0, Z + 0.29), scale=(0.29, 0.26, 0.31), mat=mar))
    for sx in (-1, 1):
        parts.append(P.uvsphere("sd_foot", 1.0, (8, 5), (sx * 0.13, -0.12, Z + 0.06), scale=(0.1, 0.13, 0.07), mat=mar))
    HZ = Z + 0.86
    parts.append(P.uvsphere("sd_head", 0.36, (16, 10), (0, 0, HZ), scale=(1.0, 0.94, 0.95), mat=mar))
    # the hair: a cap over the crown and back, a fringe of round scallops over the brow, a sprout on top
    cap = P.uvsphere("sd_cap", 0.385, (16, 9), (0, 0.05, HZ + 0.06), scale=(1.0, 0.95, 0.92), mat=mar)
    for v in cap.data.vertices:          # keep it off the face: squash the front-lower part back
        if v.co.y < -0.1 and v.co.z < HZ + 0.1:
            v.co.y = -0.1 + (v.co.y + 0.1) * 0.25
    parts.append(cap)
    for k in range(7):
        t = (k - 3) / 3
        a = -math.pi / 2 + t * 1.05
        parts.append(P.uvsphere("sd_fr", 0.105 - 0.012 * abs(t), (8, 5), (math.cos(a) * 0.3, math.sin(a) * 0.29 + 0.0,
                                                                        HZ + 0.17 - 0.07 * abs(t) ** 1.5), mat=mar))
    parts.append(P.tube("sd_sprout", [Vector((0.0, 0.05, HZ + 0.4)), Vector((0.03, 0.03, HZ + 0.5)), Vector((0.1, 0.0, HZ + 0.55))], 0.03,
                        mar, res=2, bevel_res=1, taper=(1.0, 0.5)))
    for sx in (-1, 1):
        arm = [Vector((sx * 0.22, -0.03, Z + 0.42)), Vector((sx * 0.42, -0.06, Z + 0.78)), Vector((sx * 0.38, -0.08, Z + 1.14)),
               Vector((sx * 0.2, -0.09, Z + 1.32))]
        parts.append(P.tube("sd_arm", arm, 0.075, mar, res=2, bevel_res=1, taper=(1.0, 0.85)))
        parts.append(P.uvsphere("sd_hand", 0.085, (8, 6), (sx * 0.19, -0.09, Z + 1.36), mat=mar))
    # gold eyes and blushing cheeks (sky enamel)
    B = P.Batch()
    for sx in (-1, 1):
        parts.append(P.uvsphere("sd_eye", 1.0, (8, 5), (sx * 0.12, -0.325, HZ - 0.03), scale=(0.045, 0.03, 0.06), mat=M["gold"]))
    # the gold star held up over its head
    parts.append(star("sd_star", (0, -0.09, Z + 1.58), 0.26, 0.11, 0.1, M["gold"], n=5, bevel=0.012))
    # a wreath of flowers round the plinth's top, tufts at its foot
    for k in range(7):
        a = TAU * k / 7 - 0.3
        c = Vector((math.cos(a) * 0.43, math.sin(a) * 0.43, 0.77))
        bloom(B, M, rnd, c, (math.cos(a) * 0.4, math.sin(a) * 0.4, 1), 0.06, ("magenta", "gold", "white", "rose", "sky")[k % 5])
        B.leaf(c - Vector((0, 0, 0.02)), (math.cos(a + 0.5), math.sin(a + 0.5), 0.1), (0, 0, 1), 0.1, 0.06, M["leaf"])
    tufts(B, M, rnd, [(-0.55, -0.55, 0.0, 6, 0.2, 2, True), (0.58, -0.5, 0.0, 5, 0.18, 1, False)])
    for x0, y0, col in ((-0.62, -0.38, "magenta"), (0.35, -0.62, "gold")):
        bloom(B, M, rnd, (x0, y0, 0.12), (0, -0.3, 1), 0.085, col)
    parts.append(B.to_obj("sd_bits"))
    ob = P.join(parts, "statue_driftling")
    return PT.finish(ob, dist=0.4, strength=0.6, tint=0.05, tint_mats=("marble",), mottle=0.03, seed=36)


# ================================================================ sundial
def build_sundial(M):
    rnd = random.Random(3601)
    parts = []
    mar = M["marble"]
    parts.append(P.rbox("su_base", (0.62, 0.62, 0.12), (0, 0, 0.06), mat=mar, bevel=0.03, seg=2, jitter=0.01, seed=1))
    parts.append(P.lathe("su_bal", [(0.0, 0.12), (0.22, 0.12), (0.24, 0.16), (0.2, 0.21), (0.14, 0.28), (0.12, 0.42), (0.15, 0.56),
                                    (0.19, 0.66), (0.17, 0.76), (0.11, 0.84), (0.1, 0.87), (0.2, 0.92), (0.0, 0.92)], seg=16, mat=mar,
                         radial_fn=wob(2, 0.012)))
    parts.append(P.lathe("su_dial", [(0.0, 0.91), (0.36, 0.91), (0.39, 0.94), (0.385, 0.99), (0.36, 1.01), (0.0, 1.01)], seg=24, mat=mar,
                         radial_fn=wob(3, 0.008)))
    parts.append(P.lathe("su_inlay", [(0.0, 1.016), (0.3, 1.016), (0.305, 1.006)], seg=24, mat=M["p_sky"]))
    parts.append(P.lathe("su_ring", [(0.3, 1.006), (0.305, 1.02), (0.345, 1.02), (0.35, 1.006)], seg=24, mat=M["gold"]))
    B = P.Batch()
    for k in range(12):
        a = TAU * k / 12
        rad = Vector((math.cos(a), math.sin(a), 0))
        B.slab(rad * 0.235 + Vector((0, 0, 1.02)), rad, Vector((0, 0, 1)).cross(rad), 0.08 if k % 3 == 0 else 0.05, 0.018, 0.01, M["gold"])
    B.gem((0, 0, 1.025), (0, 0, 1), (1, 0, 0), 0.012, 0.06, 0.06, M["gold"], sides=8)
    # the gnomon: a gold triangle standing north-south, tall end at -Y
    gn = P.prism("su_gno", [(-0.24, 1.012), (0.2, 1.012), (0.1, 1.06), (-0.12, 1.2), (-0.24, 1.26)], -0.014, 0.014, 'Y', M["gold"],
                 bevel=0.006, seg=1)
    gn.data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
    parts.append(gn)
    tufts(B, M, rnd, [(0.35, -0.3, 0.0, 5, 0.17, 1, True), (-0.33, 0.32, 0.0, 5, 0.15, 1, False)])
    bloom(B, M, rnd, (-0.36, -0.3, 0.1), (0, -0.4, 1), 0.08, "magenta")
    parts.append(B.to_obj("su_bits"))
    ob = P.join(parts, "sundial")
    return PT.finish(ob, dist=0.3, strength=0.55, tint=0.05, tint_mats=("marble",), mottle=0.03, seed=37)


# ================================================================ fountain
def build_fountain(M):
    rnd = random.Random(3701)
    parts = []
    mar = M["marble"]
    # the basin: a thick marble wall round a pool
    parts.append(P.lathe("fo_basin", [(0.0, 0.0), (1.3, 0.0), (1.33, 0.04), (1.33, 0.42), (1.3, 0.47), (1.26, 0.5), (1.14, 0.5),
                                      (1.1, 0.46), (1.1, 0.12), (0.0, 0.12)], seg=40, mat=mar, radial_fn=wob(1, 0.008, 3.0)))
    parts.append(face(P.lathe("fo_pool", [(0.0, 0.37), (1.12, 0.37)], seg=32, mat=M["water"])))
    # a band of mosaic tiles round the basin's wall
    B = P.Batch()
    cols = ("sky", "gold", "white", "cyan")
    n = 36
    for k in range(n):
        a = TAU * k / n
        rad = Vector((math.cos(a), math.sin(a), 0))
        tan = Vector((-math.sin(a), math.cos(a), 0))
        for row, z in enumerate((0.19, 0.31)):
            cname = cols[(k + row * 2) % 4]
            B.slab(rad * 1.338 + Vector((0, 0, z)), tan, Vector((0, 0, 1)), 0.2, 0.1, 0.02, M["p_" + cname])
    # the column, the mid bowl and its water
    parts.append(P.lathe("fo_col", [(0.0, 0.1), (0.3, 0.1), (0.32, 0.16), (0.24, 0.24), (0.18, 0.32), (0.16, 0.6), (0.15, 0.9),
                                    (0.17, 1.0), (0.0, 1.0)], seg=16, mat=mar, radial_fn=wob(2, 0.012)))
    parts.append(P.lathe("fo_bowl", [(0.0, 0.98), (0.17, 0.98), (0.35, 1.04), (0.58, 1.15), (0.74, 1.27), (0.79, 1.33), (0.78, 1.37),
                                     (0.73, 1.37), (0.66, 1.3), (0.0, 1.3)], seg=32, mat=mar, radial_fn=wob(3, 0.008)))
    parts.append(P.torus("fo_bring", 0.785, 0.022, (0, 0, 1.335), M["gold"], seg=(32, 4)))
    parts.append(face(P.lathe("fo_bw", [(0.0, 1.33), (0.75, 1.33)], seg=24, mat=M["water"])))
    # the upper column, the top bowl and its water, the gold finial
    parts.append(P.lathe("fo_col2", [(0.0, 1.3), (0.14, 1.3), (0.1, 1.42), (0.085, 1.65), (0.11, 1.8), (0.0, 1.8)], seg=12, mat=mar))
    parts.append(P.lathe("fo_top", [(0.0, 1.78), (0.1, 1.78), (0.25, 1.86), (0.38, 1.96), (0.4, 2.0), (0.36, 2.02), (0.3, 1.97),
                                    (0.0, 1.97)], seg=24, mat=mar, radial_fn=wob(4, 0.008)))
    parts.append(face(P.lathe("fo_tw", [(0.0, 1.99), (0.37, 1.99)], seg=20, mat=M["water"])))
    parts.append(P.lathe("fo_fin", [(0.0, 1.98), (0.07, 1.98), (0.09, 2.05), (0.06, 2.12), (0.1, 2.2), (0.09, 2.28), (0.05, 2.33),
                                    (0.025, 2.42), (0.0, 2.45)], seg=12, mat=M["gold"]))
    # water: ribbons spilling from each bowl's lip (gaps between them show the marble), four little jets
    def streams(n, r0, z0, r1, z1, w0, w1, a_off, name, splash=False):
        for k in range(n):
            a = TAU * k / n + a_off
            rad = Vector((math.cos(a), math.sin(a), 0))
            tan = Vector((-math.sin(a), math.cos(a), 0))

            def S(u, v, rad=rad, tan=tan):
                # v runs down the fall: out over the lip, then curving down to the water below
                rr = r0 + (r1 - r0) * (1 - (1 - v) ** 2.2)
                zz = z0 + (z1 - z0) * v ** 1.5
                ww = w0 + (w1 - w0) * v
                return rad * rr + tan * (u - 0.5) * ww + Vector((0, 0, zz))
            parts.append(P.sheet(f"{name}{k}", S, 2, 6, M["water"], 0.03))
            if splash:     # a little dome of splash where it lands
                parts.append(P.uvsphere(f"{name}sp{k}", 1.0, (8, 4), tuple(rad * r1 + Vector((0, 0, z1))), scale=(0.15, 0.15, 0.05),
                                        mat=M["water"]))
    streams(8, 0.76, 1.36, 1.02, 0.37, 0.16, 0.22, 0.2, "fo_s1", splash=True)
    streams(6, 0.39, 2.01, 0.6, 1.33, 0.1, 0.15, 0.0, "fo_s2")
    for k in range(4):
        a = TAU * k / 4 + TAU / 8
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = [Vector((0, 0, 2.2)) + d * 0.08, Vector((0, 0, 2.27)) + d * 0.17, Vector((0, 0, 2.18)) + d * 0.25, Vector((0, 0, 2.0)) + d * 0.3]
        parts.append(P.tube(f"fo_jet{k}", pts, 0.022, M["water"], res=2, bevel_res=0, taper=(0.8, 1.0)))
    # flowers round its foot
    for k in range(6):
        a = TAU * k / 6 + 0.3
        c = Vector((math.cos(a) * 1.42, math.sin(a) * 1.42, 0.0))
        B.tuft(c, M, rnd, n=5, size=0.18, flowers=1, peach=(k % 2 == 0))
        bloom(B, M, rnd, c + Vector((math.cos(a) * 0.1, math.sin(a) * 0.1, 0.13)), (math.cos(a) * 0.4, math.sin(a) * 0.4, 1), 0.085,
              ("magenta", "gold", "violet", "magenta", "rose", "gold")[k])
    parts.append(B.to_obj("fo_bits"))
    ob = P.join(parts, "fountain")
    return PT.finish(ob, dist=0.45, strength=0.55, tint=0.05, tint_mats=("marble",), mottle=0.03, seed=38)


# ================================================================ reflecting pool
def build_reflecting_pool(M):
    rnd = random.Random(3801)
    parts = []
    mar = M["marble"]
    LX, LY, RH, T = 4.2, 2.2, 0.22, 0.28
    # rim: two stones along each long side, one at each end
    for sy in (-1, 1):
        for i, (xa, xb) in enumerate(((-LX / 2, -0.1), (-0.1, LX / 2))):
            xa2 = xa + (T if i == 0 else 0.01)
            xb2 = xb - (T if i == 1 else 0.01)
            parts.append(P.rbox("rp_l", (xb2 - xa2 - 0.01, T, RH), ((xa2 + xb2) / 2, sy * (LY / 2 - T / 2), RH / 2), mat=mar, bevel=0.04,
                                seg=2, jitter=0.012, seed=i + 3 * sy, freq=1.4))
    for sx in (-1, 1):
        parts.append(P.rbox("rp_e", (T, LY, RH), (sx * (LX / 2 - T / 2), 0, RH / 2), mat=mar, bevel=0.04, seg=2, jitter=0.012, seed=7 + sx))
        for sy in (-1, 1):
            c = (sx * (LX / 2 - T / 2), sy * (LY / 2 - T / 2))
            parts.append(P.lathe("rp_cap", [(0.0, RH - 0.01), (0.17, RH - 0.01), (0.18, RH + 0.03), (0.13, RH + 0.08), (0.06, RH + 0.12),
                                            (0.07, RH + 0.15), (0.0, RH + 0.19)], seg=12, mat=M["gold"]))
            at(parts[-1], c[0], c[1])
    # the floor: sky-blue and cyan tiles under the water
    B = P.Batch()
    nx, ny = 9, 4
    for i in range(nx):
        for j in range(ny):
            x = -LX / 2 + T + (LX - 2 * T) * (i + 0.5) / nx
            y = -LY / 2 + T + (LY - 2 * T) * (j + 0.5) / ny
            B.slab((x, y, 0.03), (1, 0, 0), (0, 1, 0), (LX - 2 * T) / nx - 0.025, (LY - 2 * T) / ny - 0.025, 0.04,
                   M["p_sky"] if (i + j) % 2 else M["p_cyan"])
    parts.append(P.rbox("rp_floor", (LX - 0.1, LY - 0.1, 0.02), (0, 0, 0.005), mat=mar, bevel=0.0, seg=1))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=4, y_segments=2, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * (LX / 2 - T + 0.02), v.co.y * (LY / 2 - T + 0.02), 0.16))
    parts.append(face(P.bm_obj(bm, "rp_water", M["water"], smooth=False)))
    # lily pads with lotus flowers
    for k, (x, y, s, col) in enumerate(((-1.2, -0.3, 1.0, "magenta"), (-0.85, 0.32, 0.8, None), (0.4, -0.25, 1.1, "pink"),
                                        (0.95, 0.3, 0.9, "magenta"), (1.35, -0.38, 0.75, None), (-0.3, 0.1, 0.7, "rose"))):
        r = 0.2 * s
        a0 = rnd.uniform(0, TAU)
        out = [(x + math.cos(a0 + 0.35 + (TAU - 0.7) * j / 10) * r, y + math.sin(a0 + 0.35 + (TAU - 0.7) * j / 10) * r) for j in range(11)]
        out.append((x, y))
        parts.append(P.prism(f"rp_pad{k}", out, 0.165, 0.18, 'Z', M["p_leaf"], bevel=0.0, seg=1))
        if col:
            c = Vector((x + rnd.uniform(-0.03, 0.03), y + rnd.uniform(-0.03, 0.03), 0.19))
            B.flower(c, (0, 0, 1), 0.13 * s, M["p_" + col], M["heart"], k=6, spin=rnd.uniform(0, 1))
            B.flower(c + Vector((0, 0, 0.03)), (0, 0, 1), 0.085 * s, M["p_pink" if col != "pink" else "p_white"], M["heart"], k=5,
                     spin=rnd.uniform(0, 1))
    tufts(B, M, rnd, [(-2.25, -1.2, 0.0, 6, 0.2, 2, True), (2.28, 1.18, 0.0, 6, 0.2, 1, False), (0.6, -1.22, 0.0, 5, 0.16, 1, False),
                      (-1.0, 1.23, 0.0, 5, 0.17, 1, True)])
    for x0, y0, col in ((-2.32, -0.98, "magenta"), (2.35, 0.95, "gold"), (0.85, -1.3, "violet")):
        bloom(B, M, rnd, (x0, y0, 0.12), (0, -0.3, 1), 0.085, col)
    parts.append(B.to_obj("rp_bits"))
    ob = P.join(parts, "reflecting_pool")
    return PT.finish(ob, dist=0.35, strength=0.5, tint=0.07, tint_mats=("marble",), mottle=0.03, seed=39)


# ================================================================ mosaic floor
def build_mosaic_floor(M):
    rnd = random.Random(3901)
    parts = []
    S = 3.2
    parts.append(P.rbox("mf_base", (S, S, 0.035), (0, 0, 0.0175), mat=M["marble"], bevel=0.012, seg=1, jitter=0.006, seed=1, freq=1.0))
    B = P.Batch()
    TZ = 0.035
    up = Vector((0, 0, 1))

    def tile(x, y, w, col, th=0.03):
        tilt = Vector((rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), 1)).normalized()
        u = Vector((1, 0, 0)) - tilt * tilt.x
        u.normalize()
        v = tilt.cross(u)
        B.slab((x, y, TZ + th / 2 + rnd.uniform(-0.004, 0.004)), u, v, w, w, th, M["p_" + col])
    # the field: a grid of tiles round the medallion
    n = 14
    pitch = S / n
    missing = {(0, 5), (1, 12), (12, 13), (13, 3), (6, 0), (10, 1)}
    holes = []
    for i in range(n):
        for j in range(n):
            x = -S / 2 + pitch * (i + 0.5)
            y = -S / 2 + pitch * (j + 0.5)
            if math.hypot(x, y) < 1.25:
                continue
            if (i, j) in missing:
                holes.append((x, y))
                continue
            edge = min(i, j, n - 1 - i, n - 1 - j)
            corner = min(math.hypot(abs(x) - 1.2, abs(y) - 1.2), 9)
            if edge == 0:
                col = "gold" if (i + j) % 2 == 0 else "indigo"
            elif abs(abs(x) - 1.2) + abs(abs(y) - 1.2) < 0.2:
                col = "gold"
            elif abs(abs(x) - 1.2) + abs(abs(y) - 1.2) < 0.5:
                col = "magenta"
            elif edge == 1 and (i + j) % 3 == 0:
                col = "sky"
            else:
                col = "white" if rnd.random() > 0.2 else "cream"
            tile(x, y, pitch - 0.028, col)
    # the medallion: a white disc, a sky-blue ring of arc tiles, sun rays, the gold star
    parts.append(P.lathe("mf_disc", [(0.0, TZ + 0.012), (1.24, TZ + 0.012), (1.25, TZ)], seg=40, mat=M["p_white"]))
    parts.append(P.lathe("mf_ring", [(1.15, TZ + 0.012), (1.15, TZ + 0.028), (1.23, TZ + 0.028), (1.23, TZ + 0.012)], seg=40,
                         mat=M["gold"]))
    k = 20
    for i in range(k):
        a0, a1 = TAU * i / k + 0.02, TAU * (i + 1) / k - 0.02
        parts.append(P.prism("mf_arc", P.arc_outline(a0, a1, 0.88, 1.12, 2), TZ + 0.012, TZ + 0.042 + rnd.uniform(-0.004, 0.004), 'Z',
                             M["p_cyan"] if i % 5 == 0 else M["p_sky"], bevel=0.0, seg=1))
    nr = 16
    for i in range(nr):
        a = TAU * i / nr
        rad = Vector((math.cos(a), math.sin(a)))
        tan = Vector((-math.sin(a), math.cos(a)))
        L = 0.84 if i % 2 == 0 else 0.74
        w = 0.09
        b0, b1, tip = rad * 0.56 + tan * w, rad * 0.56 - tan * w, rad * L
        parts.append(P.prism("mf_ray", [tuple(b0), tuple(tip), tuple(b1)], TZ + 0.012, TZ + 0.04, 'Z',
                             M["p_magenta"] if i % 2 == 0 else M["p_gold"], bevel=0.0, seg=1))
    parts.append(star("mf_star", (0, 0, TZ + 0.035), 0.54, 0.26, 0.04, M["gold"], n=8, axis='Z', bevel=0.006))
    parts.append(P.lathe("mf_eye", [(0.0, TZ + 0.06), (0.15, TZ + 0.06), (0.16, TZ + 0.04)], seg=16, mat=M["p_indigo"]))
    parts.append(star("mf_eyest", (0, 0, TZ + 0.065), 0.1, 0.045, 0.012, M["p_white"], n=4, axis='Z', bevel=0.0))
    # grass and a flower in the gaps where tiles are missing, and creeping in at two corners
    for x, y in holes:
        B.tuft((x, y, TZ - 0.01), M, rnd, n=4, size=0.11, flowers=1 if rnd.random() < 0.5 else 0, peach=rnd.random() < 0.5)
    tufts(B, M, rnd, [(-1.62, -1.62, 0.0, 5, 0.16, 1, True), (1.6, 1.62, 0.0, 5, 0.15, 1, False)])
    parts.append(B.to_obj("mf_bits"))
    ob = P.join(parts, "mosaic_floor")
    return PT.finish(ob, dist=0.15, strength=0.45, tint=0.04, tint_mats=("marble",), seed=40)


# ================================================================ marble stairs
def build_marble_stairs(M):
    rnd = random.Random(4001)
    parts = []
    mar = M["marble"]
    W, N, RISE, RUN = 1.6, 5, 0.3, 0.5
    for k in range(N):
        z0, z1 = RISE * k, RISE * (k + 1)
        xa = -1.25 + RUN * k
        # the +Y end of the top two courses has broken away
        ymax = W / 2 - (0.62 if k == N - 1 else 0.3 if k == N - 2 else 0.0)
        nb = 2 if k < 2 else (3 if k == 2 else 2)
        cuts = sorted(rnd.uniform(0.35, 0.65) for _ in range(nb - 1)) if nb == 2 else [rnd.uniform(0.28, 0.38), rnd.uniform(0.6, 0.7)]
        span = ymax + W / 2
        ys = [-W / 2] + [-W / 2 + span * c for c in cuts] + [ymax]
        for i in range(nb):
            ya, yb = ys[i] + 0.01, ys[i + 1] - 0.01
            blk = P.rbox("ms", (1.25 - xa - 0.02, yb - ya, z1 - z0 - 0.014), ((xa + 1.25) / 2 + rnd.uniform(-0.01, 0.01), (ya + yb) / 2,
                                                                              (z0 + z1) / 2 - 0.005),
                         rot=(rnd.uniform(-0.008, 0.008), rnd.uniform(-0.008, 0.008), rnd.uniform(-0.02, 0.02)), mat=mar, bevel=0.035,
                         seg=2, jitter=0.018, seed=k * 7 + i, freq=1.5, top_cuts=1)
            # worn tread noses, chipped corners on the broken end
            for v in blk.data.vertices:
                if v.co.z > z1 - 0.05 and v.co.x < xa + 0.07:
                    v.co.z -= 0.022 * (1 - (v.co.x - xa) / 0.07)
            if i == nb - 1 and k >= N - 2:
                P.chip(blk, (xa + 0.1, yb, z1), 0.3, 0.12)
                P.chip(blk, (1.25, yb, z1), 0.28, 0.1)
            parts.append(blk)
    # the broken-off piece lying beside, and rubble
    parts.append(P.rbox("ms_fall", (0.62, 0.55, 0.28), (0.85, 1.25, 0.12), rot=(0.18, -0.12, 0.6), mat=mar, bevel=0.035, seg=2,
                        jitter=0.025, seed=51))
    P.chip(parts[-1], (1.1, 1.05, 0.26), 0.25, 0.1)
    for j, (x, y, s) in enumerate(((1.35, 0.85, 0.18), (0.25, 1.05, 0.14), (1.45, 1.55, 0.12))):
        parts.append(P.rbox("ms_rub", (s * 1.3, s, s * 0.8), (x, y, s * 0.35), rot=(rnd.uniform(0, 1), rnd.uniform(0, 1), rnd.uniform(0, 3)),
                            mat=mar, bevel=0.02, seg=1, jitter=0.02, seed=60 + j, freq=4))
    B = P.Batch()
    # a vine creeping up the -Y side and over the treads
    vp = [(-1.15, -0.88, 0.0), (-0.75, -0.86, 0.32), (-0.3, -0.85, 0.62), (0.2, -0.86, 0.95), (0.6, -0.84, 1.22), (0.85, -0.7, 1.52),
          (1.0, -0.45, 1.52)]
    parts.append(P.vine(B, vp, 0.022, M, rnd, step=0.1, away=lambda p: Vector((0, -1, 0.35)).normalized(), leaf=(0.15, 0.095),
                        leaf_rings=1, flowers=((0.3, True), (0.7, False)), flower_r=0.08))
    for fr, col in ((0.15, "magenta"), (0.5, "gold"), (0.88, "magenta")):
        p = Vector(vp[int(fr * (len(vp) - 1))]) + Vector((0.03, -0.07, 0.07))
        bloom(B, M, rnd, p, (0, -1, 0.4), 0.08, col)
    # flowers growing where the steps broke, and at the foot
    tufts(B, M, rnd, [(0.55, 0.42, 1.2, 6, 0.18, 2, True), (0.9, 0.62, 0.9, 5, 0.16, 1, False), (-1.35, 0.6, 0.0, 6, 0.2, 1, False),
                      (1.4, -0.85, 0.0, 6, 0.2, 2, True), (-0.4, 0.86, 0.0, 4, 0.14, 1, False)])
    for x0, y0, z0, col in ((0.75, 0.5, 1.28, "magenta"), (-1.4, 0.75, 0.12, "gold"), (1.5, -0.7, 0.13, "violet")):
        bloom(B, M, rnd, (x0, y0, z0), (0, -0.3, 1), 0.085, col)
    parts.append(B.to_obj("ms_bits"))
    ob = P.join(parts, "marble_stairs")
    return PT.finish(ob, dist=0.4, strength=0.6, tint=0.1, tint_mats=("marble",), mottle=0.04, seed=41)


# ================================================================ brazier
def build_brazier(M):
    rnd = random.Random(4101)
    parts = []
    mar = M["marble"]
    parts.append(P.rbox("br_base", (0.56, 0.56, 0.14), (0, 0, 0.07), mat=mar, bevel=0.03, seg=2, jitter=0.01, seed=1))
    parts.append(P.lathe("br_foot", [(0.0, 0.14), (0.24, 0.14), (0.25, 0.18), (0.21, 0.22), (0.17, 0.24), (0.0, 0.24)], seg=16, mat=mar))
    parts.append(P.sharpen(P.lathe("br_shaft", [(0.155, 0.23), (0.15, 0.5), (0.145, 0.75), (0.15, 0.9)], seg=24, mat=mar,
                                   radial_fn=P.fluted(0.23, 0.9, flutes=8, depth=0.07))))
    parts.append(P.lathe("br_cap", [(0.15, 0.88), (0.2, 0.93), (0.26, 0.98), (0.26, 1.02), (0.0, 1.02)], seg=16, mat=mar))
    parts.append(P.torus("br_g1", 0.155, 0.014, (0, 0, 0.3), M["gold"], seg=(16, 4)))
    parts.append(P.torus("br_g2", 0.152, 0.014, (0, 0, 0.86), M["gold"], seg=(16, 4)))
    # the gold bowl (inside and out), three little feet on the capital
    parts.append(P.lathe("br_bowl", [(0.0, 1.03), (0.13, 1.03), (0.22, 1.07), (0.32, 1.15), (0.39, 1.24), (0.41, 1.28), (0.38, 1.3),
                                     (0.31, 1.22), (0.2, 1.15), (0.0, 1.13)], seg=20, mat=M["gold"]))
    for k in range(3):
        a = TAU * k / 3 + 0.4
        parts.append(P.uvsphere("br_foot", 0.05, (8, 5), (math.cos(a) * 0.17, math.sin(a) * 0.17, 1.045), mat=M["gold"]))
    # the fire: teardrop flames and embers
    flame = [(0.0, 0.0), (0.09, 0.04), (0.11, 0.11), (0.085, 0.2), (0.04, 0.29), (0.0, 0.36)]
    for k, (x, y, s, tilt) in enumerate(((0.0, 0.0, 1.35, 0.0), (0.13, 0.04, 0.95, 0.35), (-0.1, 0.1, 0.9, -0.3), (-0.04, -0.13, 0.85, 0.3),
                                         (0.08, -0.12, 0.7, -0.25))):
        f = P.lathe(f"br_fl{k}", flame, seg=8, mat=M["glow_warm"])
        f.data.transform(Matrix.Translation((x, y, 1.15)) @ Matrix.Rotation(tilt, 4, 'X' if k % 2 else 'Y') @
                         Matrix.Diagonal((s, s, s * 1.1, 1)))
        parts.append(f)
    B = P.Batch()
    for k in range(7):
        a = rnd.uniform(0, TAU)
        r = rnd.uniform(0.12, 0.28)
        B.gem((math.cos(a) * r, math.sin(a) * r, 1.2 + 0.03 * (r - 0.12)), (0, 0, 1), (1, 0, 0), 0.03, 0.04, 0.035, M["glow_warm"], sides=5)
    tufts(B, M, rnd, [(0.3, -0.3, 0.0, 5, 0.16, 1, True), (-0.32, 0.25, 0.0, 4, 0.14, 0, False)])
    parts.append(B.to_obj("br_bits"))
    ob = P.join(parts, "brazier")
    return PT.finish(ob, dist=0.3, strength=0.5, tint=0.04, tint_mats=("marble",), seed=42)


# ================================================================ marble bench
def build_marble_bench(M):
    rnd = random.Random(4201)
    parts = []
    mar = M["marble"]
    R, CY = 2.6, -2.55            # the arc's radius and centre: the ends curve toward -Y
    half = 0.37

    def arc_pts(r_in, r_out, n=8, a_pad=0.0):
        return P.arc_outline(math.pi / 2 - half + a_pad, math.pi / 2 + half - a_pad, r_in, r_out, n, 0.0, CY)
    parts.append(P.prism("mb_seat", arc_pts(R - 0.24, R + 0.24), 0.42, 0.56, 'Z', mar, bevel=0.035, seg=2, jitter=0.008, seed=1))
    cush = P.prism("mb_cush", arc_pts(R - 0.2, R + 0.2, 8, 0.02), 0.555, 0.64, 'Z', M["p_magenta"], bevel=0.035, seg=2)
    parts.append(cush)
    # a gold piping round the cushion's top edge… gold tassels at its ends
    B = P.Batch()
    for s in (-1, 1):
        a = math.pi / 2 + s * (half - 0.03)
        c = Vector((math.cos(a) * R, CY + math.sin(a) * R, 0.6))
        B.gem(c + Vector((0, 0, -0.08)), (0, 0, 1), (1, 0, 0), 0.06, 0.03, 0.03, M["gold"], sides=6)
    # two scrolled supports, each on gold bun feet
    for s in (-1, 1):
        a = math.pi / 2 + s * (half - 0.11)
        cx, cy = math.cos(a) * R, CY + math.sin(a) * R
        leg = P.prism("mb_leg", [(-0.17, 0.08), (0.17, 0.08), (0.12, 0.2), (0.1, 0.3), (0.15, 0.42), (-0.15, 0.42), (-0.1, 0.3),
                                 (-0.12, 0.2)], -0.2, 0.2, 'Y', mar, bevel=0.03, seg=2, jitter=0.006, seed=5 + s)
        leg.data.transform(Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(a - math.pi / 2 + math.pi / 2, 4, 'Z'))
        parts.append(leg)
        for f in (-1, 1):
            d = Vector((math.cos(a), math.sin(a), 0)) * 0.15 * f
            parts.append(P.uvsphere("mb_bun", 0.075, (8, 5), (cx + d.x, cy + d.y, 0.05), scale=(1, 1, 0.75), mat=M["gold"]))
    tufts(B, M, rnd, [(-0.85, -0.05, 0.0, 5, 0.17, 1, True), (0.9, 0.05, 0.0, 5, 0.16, 1, False)])
    bloom(B, M, rnd, (-0.95, -0.2, 0.12), (0, -0.3, 1), 0.08, "gold")
    parts.append(B.to_obj("mb_bits"))
    ob = P.join(parts, "marble_bench")
    # centre the footprint
    pts = [v.co for v in ob.data.vertices]
    cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2
    ob.data.transform(Matrix.Translation((0, -cy, 0)))
    return PT.finish(ob, dist=0.3, strength=0.55, tint=0.05, tint_mats=("marble",), mottle=0.03, seed=43)


PARTS = [
    ("rotunda", build_rotunda),
    ("colonnade", build_colonnade),
    ("temple_gate", build_temple_gate),
    ("bell_tower", build_bell_tower),
    ("bell_tower_bell", build_bell_tower_bell),
    ("statue_driftling", build_statue_driftling),
    ("sundial", build_sundial),
    ("fountain", build_fountain),
    ("reflecting_pool", build_reflecting_pool),
    ("mosaic_floor", build_mosaic_floor),
    ("marble_stairs", build_marble_stairs),
    ("brazier", build_brazier),
    ("marble_bench", build_marble_bench),
]
LIFT = {"bell_tower_bell": 0.8}
CAM = {"mosaic_floor": (0.5, -1.0, 1.4), "reflecting_pool": (0.6, -1.4, 1.0), "marble_stairs": (-1.0, -1.6, 0.9),
       "colonnade": (0.5, -1.8, 0.65), "marble_bench": (0.5, -1.7, 0.8), "bell_tower_bell": (0.6, -1.7, 0.5)}
