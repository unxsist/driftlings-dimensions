"""Crystal Caverns, the miners' camp (built by props_crystal.py into assets/crystal.glb).

Honey wood, patchwork felt in the logo's colours, warm lantern light:
  miner_tent              an A-frame tent (~1.7 tall, 1.9 wide, 2.2 deep) of patchwork felt on honey-wood poles, its
                          door flap rolled back (the door faces glTF +Z), a lantern on the front pole, guy ropes, a pennant
  crate_stack             three wooden crates, the top one open and full of crystals, its lid leaning on the stack
  barrels                 two barrels standing, one lying wedged by a stone, a sack of gold ore spilling
  pickaxe_rack            an A-frame rack: two pickaxes (one with a ribbon), a shovel, a miner's helmet with a lamp
  rail_buffer             a 1.0 rail stub along X (pivot at its centre, like `rail`) ending in a buffer stop at x = +0.5
  lantern_line            two posts 4.6 apart along X (pivot between them) with a sagging rope, felt bunting and five
                          hanging lanterns (warm, aqua and violet)
  campfire_kettle         a ring of stones, crossed logs, a tripod with a copper kettle, two log seats
  campfire_kettle_glow    its flames and embers (same pivot), materials fire_glow, ember: the game flickers them
  dwarf_door              a mossy rock mound (~2.2 tall, 3 wide) with a round wooden door, a round window, a lamp,
                          a chimney, crystals and mushrooms on top; the door faces glTF +Z
  dwarf_door_window       the window's glowing glass and the lamp's (same pivot), material window_glow
Blender Z-up, fronts face -Y; pivots at the base centre on the ground unless noted.
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector, Matrix, noise

from common import set_point_colors, bake_ao, tri_count, uvsphere, clamp, join, lathe

TAU = 2 * math.pi
P = None          # the props_crystal module (passed in by register())
W = None          # props_crystal_wild (its helpers: gem, moss_on, report, glow_part)

C_ORDER = ["miner_tent", "crate_stack", "barrels", "pickaxe_rack", "rail_buffer", "lantern_line", "campfire_kettle",
           "campfire_kettle_glow", "dwarf_door", "dwarf_door_window"]

LINE_SPAN = 4.6
FELTS = ("felt_violet", "felt_gold", "felt_leaf", "felt_rose", "felt_sky", "felt_cream")


def materials():
    M, pbr, lin, glow = P.M, P.pbr, P.lin, P.glow_of
    M["wood_honey"] = pbr("wood_honey", lin('#d08c4a'), rough=0.85)
    M["wood_dark"] = pbr("wood_dark", lin('#8c5632'), rough=0.9)
    M["felt_violet"] = pbr("felt_violet", lin('#8446e0'), rough=0.95)
    M["felt_gold"] = pbr("felt_gold", lin('#ffb92a'), rough=0.95)
    M["felt_leaf"] = pbr("felt_leaf", lin('#5cbc2c'), rough=0.95)
    M["felt_rose"] = pbr("felt_rose", lin('#ff5f9e'), rough=0.95)
    M["felt_sky"] = pbr("felt_sky", lin('#3fa6f2'), rough=0.95)
    M["felt_cream"] = pbr("felt_cream", lin('#f6e0b8'), rough=0.95)
    M["felt_shade"] = pbr("felt_shade", lin('#2a1f48'), rough=1.0)
    M["copper"] = pbr("copper", lin('#d9733a'), rough=0.38, metal=0.6)
    M["brass"] = pbr("brass", lin('#f2b640'), rough=0.3, metal=0.7)
    M["fire_glow"] = pbr("fire_glow", lin('#ffb53a'), rough=0.5, emissive=glow('#ff9a26', 1.0))
    M["ember"] = pbr("ember", lin('#ff6a2a'), rough=0.5, emissive=glow('#ff4a1a', 1.0))
    M["window_glow"] = pbr("window_glow", lin('#ffc65a'), rough=0.4, emissive=glow('#ffb03a', 1.0))
    M["ash"] = pbr("ash", lin('#3a3046'), rough=1.0)


def mat(n):
    return P.M[n]


def bevel_cyl(name, r, h, loc, m, seg=10, rot=None, r2=None):
    """a capped cylinder along Z (bottom at loc.z), optionally tapered to r2, then turned by rot (a matrix)."""
    r2 = r if r2 is None else r2
    ob = lathe(name, [(0.0, 0.0), (r * 0.92, 0.0), (r, h * 0.04), (r2, h * 0.96), (r2 * 0.92, h), (0.0, h)], seg=seg, mat=m)
    M4 = Matrix.Translation(loc) @ (rot if rot is not None else Matrix())
    ob.data.transform(M4)
    return ob


# ---------------------------------------------------------------- 1. miner's tent
def canvas_panel(name, side, L, ridge_z, eave_x, eave_z, rnd, nx=4, ny=6):
    """one sloped side of the tent: a grid from the ridge down to the eave, sagging between the poles.
    Faces are assigned patchwork materials. Returns a double-sided object."""
    bm = bmesh.new()
    grid = []
    for i in range(nx + 1):
        u = i / nx               # 0 at the ridge, 1 at the eave
        row = []
        for j in range(ny + 1):
            v = j / ny           # along the ridge, -L/2 .. L/2
            y = -L / 2 + L * v
            x = side * eave_x * u
            z = ridge_z + (eave_z - ridge_z) * u
            # sag: inward between the front and back frames, most at mid-slope
            sag = 0.09 * math.sin(math.pi * v) * math.sin(math.pi * u) * (1.0 if 0 < v < 1 else 0)
            x -= side * sag * 0.5
            z -= sag
            x += side * 0.02 * noise.noise(Vector((x * 3, y * 3, 0.5)))
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    patches = []
    for i in range(nx):
        for j in range(ny):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
            patches.append((f, (i // 2) * 3 + j // 2))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = P.bm_object(name, bm, None, smooth=True)
    pal = ["felt_violet", "felt_gold", "felt_leaf", "felt_rose", "felt_sky", "felt_violet"] if side < 0 else \
          ["felt_gold", "felt_leaf", "felt_violet", "felt_sky", "felt_rose", "felt_gold"]
    used = []
    for m in pal:
        if mat(m) not in used:
            used.append(mat(m))
    for m in used:
        ob.data.materials.append(m)
    for (f, k), p in zip(patches, ob.data.polygons):
        p.material_index = used.index(mat(pal[k % len(pal)]))
    # normals out; a thin inner skin (the shade of the inside)
    me = ob.data
    out = Vector((side, 0, 0.6))
    if sum(p.normal.dot(out) for p in me.polygons) < 0:
        me.flip_normals()
    inner = ob.copy()
    inner.data = me.copy()
    P.link(inner)
    inner.data.flip_normals()
    for v in inner.data.vertices:
        v.co += Vector((-side * 0.025, 0, -0.02))
    inner.data.materials.clear()
    inner.data.materials.append(mat("felt_shade"))
    for p in inner.data.polygons:
        p.material_index = 0
    return [ob, inner]


def build_miner_tent():
    import props_mushroom as MU
    kit = P.Kit("miner_tent")
    rnd = random.Random(801)
    L, RZ, EX, EZ = 2.1, 1.62, 1.0, 0.06
    for o in canvas_panel("mt_left", -1, L, RZ, EX, EZ, rnd) + canvas_panel("mt_right", 1, L, RZ, EX, EZ, rnd):
        kit.add(o)
    # stitched seams along the patch borders
    for side in (-1, 1):
        for v in (-L / 6, L / 6):
            kit.add(P.sweep(f"mt_seam{side}{v:.1f}", [(0, v, RZ + 0.012), (side * EX * 0.5, v, (RZ + EZ) / 2 - 0.05), (side * EX, v, EZ + 0.01)],
                            0.009, seg=3, mat=mat("felt_cream")))
        kit.add(P.sweep(f"mt_seamh{side}", [(side * EX * 0.5, -L / 2, (RZ + EZ) / 2), (side * EX * 0.47, 0, (RZ + EZ) / 2 - 0.08),
                                            (side * EX * 0.5, L / 2, (RZ + EZ) / 2)], 0.009, seg=3, mat=mat("felt_cream")))
    # the back: a closed triangle; the front: one flap down, the other rolled back and tied
    bm = bmesh.new()
    a, b, c = bm.verts.new((-EX, L / 2, EZ)), bm.verts.new((EX, L / 2, EZ)), bm.verts.new((0, L / 2, RZ))
    bm.faces.new((a, b, c))
    back = P.bm_object("mt_back", bm, mat("felt_violet"), smooth=False)
    kit.add(back)
    bk2 = back.copy()
    bk2.data = back.data.copy()
    P.link(bk2)
    bk2.data.flip_normals()
    kit.add(bk2)
    bm = bmesh.new()
    a, b, c = bm.verts.new((-EX, -L / 2, EZ)), bm.verts.new((-0.08, -L / 2 - 0.02, EZ)), bm.verts.new((0, -L / 2, RZ - 0.02))
    bm.faces.new((a, b, c))
    flap = P.bm_object("mt_flap", bm, mat("felt_rose"), smooth=False)
    kit.add(flap)
    fl2 = flap.copy()
    fl2.data = flap.data.copy()
    P.link(fl2)
    fl2.data.flip_normals()
    kit.add(fl2)
    roll = P.sweep("mt_roll", [(0.08, -L / 2 - 0.05, RZ - 0.12), (EX * 0.55, -L / 2 - 0.06, (RZ + EZ) / 2 - 0.1), (EX * 0.95, -L / 2 - 0.04, EZ + 0.12)],
                   [0.05, 0.075, 0.06], seg=8, mat=mat("felt_gold"))
    kit.add(roll)
    kit.add(P.sweep("mt_tie", [(EX * 0.55 - 0.04, -L / 2 - 0.14, (RZ + EZ) / 2 - 0.02), (EX * 0.55 + 0.02, -L / 2 + 0.02, (RZ + EZ) / 2 - 0.2)],
                    0.014, seg=4, mat=P.M["rope"]))
    # the inside: a floor of dark felt and a rolled bedroll
    kit.add(P.rbox("mt_floor", (EX * 1.8, L * 0.95, 0.03), (0, 0, 0.015), mat("felt_shade"), bevel=0.01))
    kit.add(P.sweep("mt_bed", [(-0.45, 0.1, 0.12), (0.35, 0.1, 0.12)], 0.1, seg=10, mat=mat("felt_rose")))
    # poles: two A-frames and a ridge pole
    for y in (-L / 2 - 0.04, L / 2 + 0.04):
        for sx in (-1, 1):
            kit.add_tinted(P.sweep(f"mt_pole{sx}{y:.1f}", [(sx * (EX + 0.05), y, -0.05), (sx * 0.02, y, RZ + 0.08)], 0.045, seg=7, mat=mat("wood_honey")), rnd)
        kit.add(P.sweep(f"mt_lash{y:.1f}", [(-0.06, y, RZ + 0.02), (0.06, y, RZ + 0.02)], 0.055, seg=6, mat=P.M["rope"]))
    kit.add_tinted(P.sweep("mt_ridge", [(0, -L / 2 - 0.2, RZ + 0.07), (0, L / 2 + 0.2, RZ + 0.07)], 0.04, seg=7, mat=mat("wood_honey")), rnd)
    # a pennant on the front peak
    kit.add(P.sweep("mt_mast", [(0.0, -L / 2 - 0.04, RZ + 0.05), (0.0, -L / 2 - 0.04, RZ + 0.5)], 0.016, seg=5, mat=mat("wood_dark")))
    bm = bmesh.new()
    a, b, c = bm.verts.new((0, -L / 2 - 0.04, RZ + 0.48)), bm.verts.new((0, -L / 2 - 0.04, RZ + 0.3)), bm.verts.new((0.0, -L / 2 - 0.36, RZ + 0.38))
    bm.faces.new((a, b, c))
    pen = P.bm_object("mt_pennant", bm, mat("felt_gold"), smooth=False)
    pen2 = pen.copy()
    pen2.data = pen.data.copy()
    P.link(pen2)
    pen2.data.flip_normals()
    for p in (pen, pen2):
        for v in p.data.vertices:
            v.co.x += 0.04 * math.sin((v.co.y + L / 2) * 12)
        kit.add(p)
    # guy ropes and pegs
    for y, dy in ((-L / 2 - 0.2, -1), (L / 2 + 0.2, 1)):
        peg = (0, y + dy * 0.8, 0.0)
        kit.add(P.sweep(f"mt_guy{dy}", [(0, y, RZ + 0.07), (0, y + dy * 0.4, RZ * 0.55), peg], 0.01, seg=3, mat=P.M["rope"]))
        kit.add(P.rbox(f"mt_peg{dy}", (0.05, 0.05, 0.2), (peg[0], peg[1], 0.05), mat("wood_dark"), bevel=0.01, rot=(dy * 0.35, 0, 0)))
    # a lantern on the front pole, at the open side
    kit.add(P.rbox("mt_hook", (0.22, 0.03, 0.03), (0.45, -L / 2 - 0.08, 1.12), P.M["iron"], bevel=0.008))
    c = P.lantern(kit, "mt_lantern", (0.54, -L / 2 - 0.08, 1.1), 0.55)
    print("LANTERN_LIGHT miner_tent %.2f %.2f %.2f" % c)
    return P.finish(kit, dist=0.35)


# ---------------------------------------------------------------- 2. crates
def crate(kit, name, s, loc, rotz, rnd, lid=True):
    """a slatted crate: a core box, corner battens and two bands of slats round it."""
    M4 = Matrix.Translation(loc) @ Matrix.Rotation(rotz, 4, 'Z')
    objs = []
    objs.append(P.rbox(f"{name}_core", (s * 0.94, s * 0.94, s * 0.94 if lid else s * 0.9), (0, 0, s * 0.47), mat("wood_honey"), bevel=0.012))
    for sx in (-1, 1):
        for sy in (-1, 1):
            objs.append(P.rbox(f"{name}_bat{sx}{sy}", (s * 0.12, s * 0.12, s), (sx * s * 0.45, sy * s * 0.45, s * 0.5), mat("wood_dark"), bevel=0.012))
    for k, z in enumerate((0.22, 0.72)):
        for ax in range(2):
            for sg in (-1, 1):
                size = (s * 0.92, s * 0.06, s * 0.22) if ax == 0 else (s * 0.06, s * 0.92, s * 0.22)
                at = (0, sg * s * 0.47, s * z) if ax == 0 else (sg * s * 0.47, 0, s * z)
                objs.append(P.rbox(f"{name}_slat{k}{ax}{sg}", size, at, mat("wood_honey"), bevel=0.01))
    for o in objs:
        P.xform(o, M4)
        kit.add_tinted(o, rnd, 0.8, 1.0)


def build_crate_stack():
    kit = P.Kit("crate_stack")
    rnd = random.Random(821)
    crate(kit, "cs_a", 0.62, (-0.36, 0.05, 0.0), 0.08, rnd)
    crate(kit, "cs_b", 0.56, (0.34, 0.1, 0.0), -0.15, rnd)
    crate(kit, "cs_c", 0.5, (-0.3, 0.06, 0.62), 0.35, rnd, lid=False)
    # crystals in the open top crate
    top = 0.62 + 0.5 * 0.9
    for i, (x, y, h, m, az, tilt) in enumerate([(-0.3, 0.06, 0.34, "citrine", 0.4, 0.15), (-0.4, 0.0, 0.26, "aquamarine", 2.6, 0.5),
                                                (-0.2, 0.14, 0.24, "amethyst", 1.0, 0.55), (-0.34, 0.18, 0.2, "rose_quartz", 2.0, 0.6),
                                                (-0.22, -0.06, 0.22, "aquamarine", -0.8, 0.55)]):
        W.gem(f"cs_g{i}", h, h * 0.25, P.M[m], 830 + i, (x, y, top - 0.08), P.lean(az, tilt), sides=6, kit=kit, lo=0.6)
    # its lid leaning on the stack, a crowbar on top of the other crate
    lid = []
    for k in range(4):
        lid.append(P.rbox(f"cs_lid{k}", (0.5, 0.115, 0.03), (0, -0.19 + k * 0.127, 0), mat("wood_honey"), bevel=0.008))
    for k in (-1, 1):
        lid.append(P.rbox(f"cs_lidb{k}", (0.06, 0.48, 0.025), (k * 0.17, 0, 0.025), mat("wood_dark"), bevel=0.006))
    for o in lid:
        P.xform(o, Matrix.Translation((0.72, -0.25, 0.25)) @ Matrix.Rotation(0.3, 4, 'Z') @ Matrix.Rotation(-1.2, 4, 'Y'))
        kit.add_tinted(o, rnd, 0.85, 1.0)
    kit.add(P.sweep("cs_bar", [(0.15, -0.02, 0.575), (0.5, 0.18, 0.575), (0.56, 0.24, 0.6)], 0.018, seg=5, mat=P.M["iron"]))
    return P.finish(kit, dist=0.3)


# ---------------------------------------------------------------- 3. barrels
def barrel(kit, name, r, h, M4, rnd):
    prof = [(0.0, 0.02), (r * 0.82, 0.0), (r * 0.95, h * 0.25), (r, h * 0.5), (r * 0.95, h * 0.75), (r * 0.82, h), (r * 0.72, h - 0.015),
            (0.0, h - 0.015)]
    body = lathe(f"{name}_body", prof, seg=14, mat=mat("wood_honey"),
                 radial_fn=lambda rr, z, phi: (rr * (1 - 0.018 * (math.cos(phi * 14) > 0.85)), z))
    P.xform(body, M4)
    kit.add_tinted(body, rnd, 0.82, 1.0)
    for k, f in enumerate((0.12, 0.88)):
        rr = (r * 0.88 + r * 0.95) / 2 + 0.01
        z = h * f
        hoop = lathe(f"{name}_hoop{k}", [(rr - 0.01, z - 0.035), (rr + 0.012, z - 0.03), (rr + 0.012, z + 0.03), (rr - 0.01, z + 0.035)], seg=14, mat=P.M["iron"])
        P.xform(hoop, M4)
        kit.add(hoop)
    mid = lathe(f"{name}_hoopm", [(r - 0.004, h * 0.46), (r + 0.014, h * 0.47), (r + 0.014, h * 0.53), (r - 0.004, h * 0.54)], seg=14, mat=P.M["iron"])
    P.xform(mid, M4)
    kit.add(mid)


def build_barrels():
    kit = P.Kit("barrels")
    rnd = random.Random(851)
    barrel(kit, "br_a", 0.3, 0.74, Matrix.Translation((-0.32, 0.12, 0)), rnd)
    barrel(kit, "br_b", 0.26, 0.62, Matrix.Translation((0.26, 0.3, 0)), rnd)
    # one lying on its side, wedged by a stone
    barrel(kit, "br_c", 0.26, 0.62, Matrix.Translation((0.28, -0.32, 0.26)) @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Translation((0, 0, -0.31)), rnd)
    kit.add(P.hull_rock("br_wedge", (0.1, 0.08, 0.06), 852, P.M["rock"], loc=(0.25, -0.62, -0.01), n=8, seg=1))
    # a felt sack slumped against the standing barrel, gold ore spilling from its mouth
    els = [dict(type='ELLIPSOID', co=(-0.55, -0.32, 0.18), radius=0.3, size=(1.0, 0.9, 0.85), stiffness=2.0),
           dict(type='ELLIPSOID', co=(-0.6, -0.3, 0.36), radius=0.2, size=(0.9, 0.8, 0.9), stiffness=2.0),
           dict(type='ELLIPSOID', co=(-0.62, -0.28, 0.48), radius=0.1, size=(0.8, 0.8, 1.0), stiffness=2.0)]
    kit.add(P.blob_mesh("br_sack", els, mat("felt_sky"), 0.025, 500, smooth_iters=3, bump=0.006, seed=3))
    kit.add(P.sweep("br_sack_tie", [(-0.7, -0.28, 0.46), (-0.6, -0.4, 0.47), (-0.5, -0.28, 0.46), (-0.6, -0.17, 0.46), (-0.7, -0.28, 0.46)],
                    0.016, seg=4, mat=P.M["rope"]))
    for k in range(7):
        a = rnd.uniform(-0.9, 0.9) - math.pi / 2
        d = rnd.uniform(0.3, 0.55)
        s = rnd.uniform(0.04, 0.07)
        nug = W.nugget(f"br_ore{k}", s, P.M["gold_ore"], 860 + k)
        P.xform(nug, Matrix.Translation((-0.55 + math.cos(a) * d * 0.5, -0.32 + math.sin(a) * d, s * 0.4)))
        kit.add(nug)
    return P.finish(kit, dist=0.3)


# ---------------------------------------------------------------- 4. pickaxe rack
def pickaxe(name, M4, ribbon=None):
    import props_mushroom as MU
    objs = [P.sweep(f"{name}_handle", [(0, 0, 0), (0, 0.01, 0.55), (0, 0, 1.05)], 0.03, seg=6, mat=mat("wood_honey"))]
    head = MU.catmull([(-0.3, 0, 0.92), (-0.12, 0, 1.03), (0.0, 0, 1.05), (0.12, 0, 1.03), (0.3, 0, 0.92)], 2)
    objs.append(MU.sweep(f"{name}_head", head, lambda t: 0.03 + 0.03 * math.sin(math.pi * t) ** 0.6, P.M["iron"], sides=6, cap_round=0.3))
    objs.append(P.rbox(f"{name}_collar", (0.08, 0.08, 0.1), (0, 0, 1.02), P.M["iron"], bevel=0.012))
    if ribbon:
        objs.append(P.sweep(f"{name}_rib", [(0.0, -0.03, 0.88), (0.06, -0.06, 0.82), (0.1, -0.04, 0.68)], [0.025, 0.02, 0.012], seg=4,
                            mat=mat(ribbon), squash=0.35))
        objs.append(P.sweep(f"{name}_rib2", [(0.0, -0.03, 0.88), (-0.04, -0.06, 0.8), (-0.05, -0.04, 0.7)], [0.025, 0.02, 0.012], seg=4,
                            mat=mat(ribbon), squash=0.35))
    for o in objs:
        P.xform(o, M4)
    return objs


def build_pickaxe_rack():
    kit = P.Kit("pickaxe_rack")
    rnd = random.Random(871)
    # the A-frame: two legs each end, a top bar and a low bar
    for x in (-0.62, 0.62):
        for dy in (-1, 1):
            kit.add_tinted(P.sweep(f"pr_leg{x}{dy}", [(x, dy * 0.32, -0.03), (x, dy * 0.03, 1.12)], 0.04, seg=6, mat=mat("wood_dark")), rnd)
    kit.add_tinted(P.sweep("pr_top", [(-0.72, 0, 1.08), (0.72, 0, 1.08)], 0.04, seg=6, mat=mat("wood_honey")), rnd)
    kit.add_tinted(P.sweep("pr_low", [(-0.66, -0.2, 0.38), (0.66, -0.2, 0.38)], 0.032, seg=6, mat=mat("wood_honey")), rnd)
    for x in (-0.62, 0.62):
        kit.add(P.sweep(f"pr_lash{x}", [(x - 0.06, 0, 1.08), (x + 0.06, 0, 1.08)], 0.05, seg=6, mat=P.M["rope"]))
    # tools leaning on the front of the top bar
    for o in pickaxe("pr_pick_a", Matrix.Translation((-0.38, -0.36, 0.0)) @ Matrix.Rotation(-0.3, 4, 'X') @ Matrix.Rotation(0.1, 4, 'Z'), ribbon="felt_rose"):
        kit.add(o)
    for o in pickaxe("pr_pick_b", Matrix.Translation((0.1, -0.36, 0.0)) @ Matrix.Rotation(-0.3, 4, 'X') @ Matrix.Rotation(-0.25, 4, 'Z')):
        kit.add(o)
    # a shovel
    sh = [P.sweep("pr_sh_handle", [(0, 0, 0.25), (0, 0, 1.18)], 0.028, seg=6, mat=mat("wood_honey")),
          P.rbox("pr_sh_grip", (0.16, 0.035, 0.035), (0, 0, 1.18), mat("wood_honey"), bevel=0.01)]
    blade = lathe("pr_sh_blade", [(0.0, 0.0), (0.06, 0.02), (0.11, 0.12), (0.11, 0.28), (0.04, 0.3), (0.0, 0.3)], seg=10, mat=P.M["iron"])
    blade.data.transform(Matrix.Diagonal((1, 0.22, 1, 1)))
    sh.append(blade)
    for o in sh:
        P.xform(o, Matrix.Translation((0.45, -0.36, 0.0)) @ Matrix.Rotation(-0.3, 4, 'X') @ Matrix.Rotation(0.12, 4, 'Y'))
        kit.add(o)
    # a miner's helmet on a peg at the end, its lamp lit
    kit.add(P.sweep("pr_peg", [(-0.62, 0.0, 0.8), (-0.62, -0.18, 0.8)], 0.02, seg=5, mat=mat("wood_dark")))
    hm = [lathe("pr_helm", [(0.0, 0.2), (0.08, 0.195), (0.15, 0.15), (0.18, 0.06), (0.19, 0.0), (0.0, 0.0)], seg=12, mat=mat("felt_gold")),
          lathe("pr_brim", [(0.17, 0.0), (0.25, -0.005), (0.25, 0.02), (0.17, 0.03)], seg=12, mat=mat("felt_gold"))]
    lamp = bevel_cyl("pr_lamp", 0.05, 0.05, (0, 0, 0), P.M["brass"], seg=8, rot=Matrix.Rotation(math.pi / 2, 4, 'X'))
    lens = uvsphere("pr_lens", 0.04, (8, 4), (0, -0.052, 0), (1, 0.4, 1), mat=P.M["lantern_glow"])
    for o in (lamp, lens):
        P.xform(o, Matrix.Translation((0, -0.15, 0.1)))
    hm += [lamp, lens]
    for o in hm:
        P.xform(o, Matrix.Translation((-0.62, -0.24, 0.62)) @ Matrix.Rotation(0.25, 4, 'X'))
        kit.add(o)
    # a coil of rope at the foot
    import props_mushroom as MU
    pts = [Vector((0.6 + math.cos(t) * (0.16 - 0.012 * t / TAU), 0.2 + math.sin(t) * (0.16 - 0.012 * t / TAU), 0.03 + 0.03 * t / TAU))
           for t in [k * 0.4 for k in range(48)]]
    kit.add(P.sweep("pr_coil", pts, 0.025, seg=5, mat=P.M["rope"]))
    return P.finish(kit, dist=0.3)


# ---------------------------------------------------------------- 5. rail buffer
def build_rail_buffer():
    kit = P.Kit("rail_buffer")
    rnd = random.Random(891)
    g = P.RAIL_GAUGE / 2
    sl_h = 0.075
    for i, x in enumerate((-0.25, 0.25)):
        kit.add_tinted(P.rbox(f"rbf_sleeper{i}", (0.24, 1.08, sl_h), (x, 0, sl_h / 2 - 0.006), P.M["wood"], bevel=0.02), rnd, 0.72, 1.0)
    for sy in (-1, 1):
        y = sy * g
        base = sl_h + 0.011
        kit.add(P.rbox(f"rbf_foot{sy}", (1.0, 0.085, 0.02), (0, y, base + 0.01), P.M["iron"], bevel=0.006))
        kit.add(P.rbox(f"rbf_web{sy}", (1.0, 0.032, 0.05), (0, y, base + 0.04), P.M["iron"], bevel=0.005))
        kit.add(P.rbox(f"rbf_head{sy}", (1.0, 0.066, 0.038), (0, y, P.RAIL_TOP - 0.019), P.M["iron"], bevel=0.012))
    # the stop: two stout posts, a heavy beam across, two round buffers facing the line (-X), stones behind
    for sy in (-1, 1):
        kit.add_tinted(P.rbox(f"rbf_post{sy}", (0.2, 0.2, 0.7), (0.62, sy * 0.48, 0.33), mat("wood_dark"), bevel=0.03, seg=2), rnd, 0.85, 1.0)
        kit.add_tinted(P.sweep(f"rbf_brace{sy}", [(0.62, sy * 0.48, 0.5), (0.98, sy * 0.48, 0.0)], 0.05, seg=6, mat=mat("wood_dark")), rnd)
    kit.add_tinted(P.rbox("rbf_beam", (0.22, 1.25, 0.22), (0.55, 0, 0.42), mat("wood_honey"), bevel=0.035, seg=2), rnd, 0.9, 1.0)
    for sy in (-1, 1):
        pad = bevel_cyl(f"rbf_pad{sy}", 0.09, 0.12, (0, 0, 0), P.M["iron"], seg=10, rot=Matrix.Rotation(-math.pi / 2, 4, 'Y'), r2=0.1)
        P.xform(pad, Matrix.Translation((0.44, sy * 0.3, 0.42)))
        kit.add(pad)
        cap = uvsphere(f"rbf_padc{sy}", 1.0, (10, 5), (0.32, sy * 0.3, 0.42), (0.04, 0.1, 0.1), mat=mat("felt_rose"))
        kit.add(cap)
    # a warning lamp on the beam
    kit.add(P.sweep("rbf_lamp_post", [(0.55, 0.5, 0.53), (0.55, 0.5, 0.72)], 0.02, seg=5, mat=P.M["iron"]))
    c = P.lantern(kit, "rbf_lamp", (0.55, 0.5, 0.95), 0.5)
    for k, (x, y, r) in enumerate([(0.95, -0.3, 0.16), (0.98, 0.25, 0.14), (0.85, 0.65, 0.11)]):
        kit.add(P.hull_rock(f"rbf_st{k}", (r, r * 0.85, r * 0.6), 893 + k, P.M["rock"], loc=(x, y, -0.01), rotz=rnd.uniform(0, TAU), n=10, seg=1))
    return P.finish(kit, dist=0.25)


# ---------------------------------------------------------------- 6. lantern line
def build_lantern_line():
    kit = P.Kit("lantern_line")
    rnd = random.Random(911)
    half = LINE_SPAN / 2
    top = 2.15
    for sx in (-1, 1):
        x = sx * half
        kit.add_tinted(P.rbox(f"ll_post{sx}", (0.15, 0.15, top + 0.1), (x, 0, (top + 0.1) / 2 - 0.05), mat("wood_honey"), bevel=0.03, seg=2,
                              taper=(0.85, 0.85), rot=(0, sx * 0.04, 0)), rnd, 0.85, 1.0)
        kit.add(P.sweep(f"ll_cap{sx}", [(x, 0, top + 0.02), (x, 0, top + 0.12)], 0.1, seg=7, mat=mat("wood_dark")))
        P.rope_wrap(kit, f"ll_wrap{sx}", (x, 0, top - 0.12), (0, 0, 1), 0.095, turns=2, pitch=0.04)
        for k, (dx, dy, r) in enumerate([(0.18, -0.12, 0.15), (-0.16, 0.12, 0.13), (0.05, 0.2, 0.1)]):
            kit.add(P.hull_rock(f"ll_st{sx}{k}", (r, r * 0.85, r * 0.6), 920 + k + (sx > 0) * 5, P.M["rock"], loc=(x + dx, dy, -0.01),
                                rotz=rnd.uniform(0, TAU), n=10, seg=1))

    def sag(t):
        x = -half + 0.05 + (LINE_SPAN - 0.1) * t
        return Vector((x, 0, top - 0.14 - 0.55 * (1 - (2 * t - 1) ** 2)))
    rope = [sag(k / 24) for k in range(25)]
    kit.add(P.sweep("ll_rope", rope, 0.016, seg=5, mat=P.M["rope"]))
    # felt bunting between the lanterns
    k = 0
    for i in range(1, 24, 2):
        a, b = sag((i - 0.75) / 24), sag((i + 0.75) / 24)
        tip = (a + b) / 2 - Vector((0, 0, 0.26))
        bm = bmesh.new()
        va, vb, vt = bm.verts.new(a - Vector((0, 0, 0.01))), bm.verts.new(b - Vector((0, 0, 0.01))), bm.verts.new(tip)
        bm.faces.new((va, vb, vt))
        f = P.bm_object(f"ll_flag{i}", bm, mat(FELTS[k % 5]), smooth=False)
        f2 = f.copy()
        f2.data = f.data.copy()
        P.link(f2)
        f2.data.flip_normals()
        kit.add(f)
        kit.add(f2)
        k += 1
    # five lanterns: warm iron ones and two crystal cages
    for j, t in enumerate((0.17, 0.33, 0.5, 0.67, 0.83)):
        p = sag(t)
        drop = 0.12
        kit.add(P.sweep(f"ll_cord{j}", [p, p - Vector((0, 0, drop))], 0.008, seg=4, mat=P.M["rope"]))
        if j in (1, 3):
            hz = p.z - drop
            for b in range(4):
                a = TAU * b / 4 + 0.4
                kit.add(P.sweep(f"ll_cage{j}{b}", [(p.x, 0, hz), (p.x + math.cos(a) * 0.08, math.sin(a) * 0.08, hz - 0.12), (p.x, 0, hz - 0.3)],
                                0.008, seg=3, mat=P.M["iron"]))
            W.gem(f"ll_gem{j}", 0.24, 0.055, P.M["aquamarine" if j == 1 else "amethyst"], 940 + j, (p.x, 0, hz - 0.28), (0, 0, 1), sides=6,
                  kit=kit, lo=0.9, root=0.2)
        else:
            P.lantern(kit, f"ll_lan{j}", (p.x, 0, p.z - drop), 0.55)
    print("LANTERN_LIGHT lantern_line %.2f %.2f %.2f" % (0, 0, top - 0.9))
    return P.finish(kit, dist=0.3)


# ---------------------------------------------------------------- 7. campfire with a kettle
def build_campfire_kettle():
    kit = P.Kit("campfire_kettle")
    rnd = random.Random(951)
    # the ash bed and the ring of stones
    kit.add(P.hull_rock("cf_ash", (0.42, 0.4, 0.04), 952, mat("ash"), loc=(0, 0, -0.02), n=12, seg=1))
    for k in range(9):
        a = TAU * k / 9 + rnd.uniform(-0.1, 0.1)
        r = rnd.uniform(0.12, 0.16)
        kit.add(P.hull_rock(f"cf_st{k}", (r, r * 0.85, r * 0.7), 953 + k, P.M["rock"], loc=(math.cos(a) * 0.52, math.sin(a) * 0.52, -0.02),
                            rotz=a, n=10, seg=1))
    # crossed logs
    for k in range(4):
        a = TAU * k / 4 + 0.4
        d = Vector((math.cos(a), math.sin(a), 0))
        lg = P.sweep(f"cf_log{k}", [d * 0.42 + Vector((0, 0, 0.06)), d * 0.04 + Vector((0, 0, 0.26))], 0.055, seg=7, mat=P.M["bark"])
        kit.add_tinted(lg, rnd, 0.6, 0.85)
        end = uvsphere(f"cf_end{k}", 1.0, (8, 3), tuple(d * 0.43 + Vector((0, 0, 0.055))), (0.055, 0.055, 0.055), mat=P.M["ember"])
        kit.add(end)
    # the tripod and the kettle hanging over the fire
    apex = Vector((0, 0, 1.25))
    for k in range(3):
        a = TAU * k / 3 + 0.5
        foot = Vector((math.cos(a) * 0.68, math.sin(a) * 0.68, -0.04))
        kit.add_tinted(P.sweep(f"cf_leg{k}", [foot, apex + Vector((math.cos(a), math.sin(a), 0)) * -0.08 + Vector((0, 0, 0.12))], 0.03, seg=6,
                               mat=mat("wood_dark")), rnd)
    kit.add(P.sweep("cf_lash", [apex + Vector((0, 0, -0.04)), apex + Vector((0, 0, 0.08))], 0.05, seg=6, mat=P.M["rope"]))
    kz = 0.62
    kit.add(P.sweep("cf_chain", [apex, Vector((0, 0, kz + 0.42))], 0.012, seg=4, mat=P.M["iron"]))
    kettle = lathe("cf_kettle", [(0.0, 0.0), (0.12, 0.0), (0.17, 0.06), (0.18, 0.13), (0.14, 0.21), (0.07, 0.24), (0.07, 0.26), (0.0, 0.26)],
                   seg=12, mat=mat("copper"))
    kettle.data.transform(Matrix.Translation((0, 0, kz)))
    kit.add(kettle)
    kit.add(uvsphere("cf_knob", 0.025, (6, 4), (0, 0, kz + 0.28), mat=mat("wood_dark")))
    kit.add(P.sweep("cf_spout", [(0.15, 0, kz + 0.08), (0.24, 0, kz + 0.16), (0.3, 0, kz + 0.22)], [0.035, 0.025, 0.018], seg=6, mat=mat("copper")))
    handle = [Vector((math.cos(a) * 0.17, 0, kz + 0.24 + math.sin(a) * 0.17)) for a in [k / 10 * math.pi for k in range(11)]]
    kit.add(P.sweep("cf_handle", handle, 0.011, seg=4, mat=P.M["iron"]))
    # two log seats, a mug on a stone
    for k, (a, L) in enumerate(((math.pi * 0.85, 1.0), (math.pi * 1.55, 0.85))):
        c = Vector((math.cos(a), math.sin(a), 0)) * 1.25
        t = Vector((-math.sin(a), math.cos(a), 0))
        lg = bevel_cyl(f"cf_seat{k}", 0.16, L, (0, 0, 0), P.M["bark"], seg=9)
        P.xform(lg, Matrix.Translation(c - t * L / 2 + Vector((0, 0, 0.13))) @ P.aim(t))
        kit.add_tinted(lg, rnd, 0.7, 0.9)
        for e in (-1, 1):
            ring = uvsphere(f"cf_ring{k}{e}", 1.0, (9, 2), tuple(c + t * e * (L / 2 + 0.003) + Vector((0, 0, 0.13))), (0.145, 0.145, 0.01),
                            mat=mat("wood_honey"))
            P.xform(ring, Matrix.Translation(c + t * e * (L / 2 + 0.003) + Vector((0, 0, 0.13))) @ P.aim(t) @
                    Matrix.Translation(-(c + t * e * (L / 2 + 0.003) + Vector((0, 0, 0.13)))))
            kit.add(ring)
    st = P.hull_rock("cf_mugstone", (0.13, 0.11, 0.09), 970, P.M["rock"], loc=(0.85, -0.55, -0.01), n=10, seg=1)
    kit.add(st)
    mz = max(v.co.z for v in st.data.vertices) - 0.01
    kit.add(bevel_cyl("cf_mug", 0.045, 0.09, (0.85, -0.55, mz), mat("felt_sky"), seg=9))
    kit.add(P.sweep("cf_mug_h", [(0.89, -0.55, mz + 0.07), (0.93, -0.55, mz + 0.05), (0.89, -0.55, mz + 0.02)], 0.009, seg=4, mat=mat("felt_sky")))
    print("LANTERN_LIGHT campfire_kettle 0.00 0.00 0.50")
    return P.finish(kit, dist=0.3)


def flame(name, h, r, seed, at, twist=0.6):
    """a stylised felt flame: a teardrop that narrows to a curling tip."""
    rnd = random.Random(seed)
    prof = [(0.0, 0.0), (r * 0.7, 0.02), (r, h * 0.2), (r * 0.82, h * 0.45), (r * 0.45, h * 0.72), (r * 0.15, h * 0.92), (0.0, h)]
    ob = lathe(name, prof, seg=8, mat=mat("fire_glow"))
    ph = rnd.uniform(0, TAU)
    for v in ob.data.vertices:
        t = v.co.z / h
        v.co.x += math.sin(ph + t * 2.5) * twist * r * t * t
        v.co.y += math.cos(ph + t * 2.0) * twist * r * 0.6 * t * t
    ob.data.transform(Matrix.Translation(at))
    return ob


def build_campfire_kettle_glow():
    parts = [flame("cfg_f0", 0.62, 0.17, 1, (0.0, 0.0, 0.1)), flame("cfg_f1", 0.46, 0.12, 2, (0.09, -0.05, 0.1)),
             flame("cfg_f2", 0.4, 0.11, 3, (-0.08, 0.06, 0.1)), flame("cfg_f3", 0.3, 0.09, 4, (0.02, 0.1, 0.1))]
    rnd = random.Random(980)
    for k in range(7):
        a, d = rnd.uniform(0, TAU), rnd.uniform(0.05, 0.3)
        parts.append(uvsphere(f"cfg_e{k}", rnd.uniform(0.03, 0.05), (6, 3), (math.cos(a) * d, math.sin(a) * d, 0.05), (1, 1, 0.6), mat=mat("ember")))
    return W.glow_part(join(parts, "campfire_kettle_glow"))


# ---------------------------------------------------------------- 8. dwarf door
DOOR = {"y": -0.62, "z": 0.62, "r": 0.56}
WIN = {"x": 1.02, "z": 1.02, "r": 0.22}


def press_flat(ob, centre, radius, y_face, soft=0.18):
    """push the rock's surface back to the plane y = y_face round `centre` (x, z): a flat seat for a door."""
    for v in ob.data.vertices:
        d = math.hypot(v.co.x - centre[0], v.co.z - centre[1])
        if v.co.y < y_face and d < radius + soft:
            k = 1.0 if d < radius else 1 - (d - radius) / soft
            v.co.y = v.co.y + (y_face - v.co.y) * k


def build_dwarf_door():
    import props_mushroom as MU
    kit = P.Kit("dwarf_door")
    rnd = random.Random(1001)
    # the mound: a big rounded rock and shoulders, pressed flat where the door and window sit
    mound = P.hull_rock("dd_mound", (1.45, 1.05, 1.5), 1002, P.M["rock"], loc=(0, 0.42, -0.25), rotz=0.05, n=26, bevel=0.22)
    yf = DOOR["y"] + 0.06
    press_flat(mound, (0, DOOR["z"]), DOOR["r"] + 0.12, yf)
    press_flat(mound, (WIN["x"], WIN["z"]), WIN["r"] + 0.1, yf + 0.06)
    kit.add(mound)
    sh = [kit.add(P.hull_rock("dd_sh0", (0.6, 0.5, 0.55), 1003, P.M["rock"], loc=(-1.25, 0.25, -0.05), rotz=0.6, n=14)),
          kit.add(P.hull_rock("dd_sh1", (0.5, 0.45, 0.42), 1004, P.M["rock"], loc=(1.35, 0.55, -0.05), rotz=1.6, n=14))]
    # the door: honey planks in a disc, iron straps, a brass knob in the middle
    r, zc, y = DOOR["r"], DOOR["z"], DOOR["y"]
    for k in range(5):
        x0 = -r + (k + 0.5) * (2 * r / 5)
        hh = 2 * math.sqrt(max(0.0, r * r - x0 * x0)) * 0.98
        z0 = max(zc - hh / 2, 0.02)
        z1 = zc + hh / 2
        pl = P.rbox(f"dd_plank{k}", (2 * r / 5 - 0.012, 0.06, z1 - z0), (x0, y, (z0 + z1) / 2), mat("wood_honey"), bevel=0.012)
        kit.add_tinted(pl, rnd, 0.82, 1.0)
    for k, dz in enumerate((-0.22, 0.22)):
        w = 2 * math.sqrt(max(0.0, r * r - dz * dz)) * 0.94
        kit.add(P.rbox(f"dd_strap{k}", (w, 0.025, 0.07), (0, y - 0.04, zc + dz), P.M["iron"], bevel=0.01))
        for sx in (-1, 1):
            kit.add(uvsphere(f"dd_rivet{k}{sx}", 0.018, (6, 3), (sx * w * 0.42, y - 0.055, zc + dz), mat=P.M["iron"]))
    kit.add(uvsphere("dd_knob", 0.055, (10, 6), (0, y - 0.07, zc), (1, 0.7, 1), mat=P.M["brass"]))
    # a ring of stones framing it
    n = 11
    for k in range(n):
        a = -0.25 + (math.pi + 0.5) * k / (n - 1)
        x, z = math.cos(a) * (r + 0.1), zc + math.sin(a) * (r + 0.1)
        if z < 0.05:
            z = 0.06
        s = 0.13 if k % 2 else 0.15
        st = P.hull_rock(f"dd_frame{k}", (s, s * 0.7, s * 0.8), 1010 + k, P.M["slate"], n=10, seg=1)
        zs = [v.co.z for v in st.data.vertices]
        P.xform(st, Matrix.Translation((x, y + 0.02, z)) @ Matrix.Rotation(-a + math.pi / 2, 4, 'Y') @ Matrix.Translation((0, 0, -(min(zs) + max(zs)) / 2)))
        kit.add(st)
    # the round window: a wooden ring and cross (the glass is dwarf_door_window)
    wr, wx, wz, wy = WIN["r"], WIN["x"], WIN["z"], yf + 0.02
    ring = P.H.torus("dd_wring", wr, 0.035, (0, 0, 0), mat("wood_honey"), seg=(16, 5))
    P.xform(ring, Matrix.Translation((wx, wy - 0.02, wz)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    kit.add(ring)
    kit.add(P.rbox("dd_wbar0", (2 * wr, 0.03, 0.03), (wx, wy - 0.02, wz), mat("wood_honey"), bevel=0.008))
    kit.add(P.rbox("dd_wbar1", (0.03, 0.03, 2 * wr), (wx, wy - 0.02, wz), mat("wood_honey"), bevel=0.008))
    kit.add(P.rbox("dd_sill", (2 * wr + 0.12, 0.12, 0.05), (wx, wy - 0.06, wz - wr - 0.03), mat("wood_dark"), bevel=0.012))
    # a flower box under it in the logo's colours
    kit.add(P.rbox("dd_box", (2 * wr + 0.06, 0.14, 0.12), (wx, wy - 0.12, wz - wr - 0.12), mat("felt_violet"), bevel=0.02))
    for k in range(5):
        fx = wx - wr + k * (2 * wr) / 4
        kit.add(uvsphere(f"dd_bloom{k}", 0.045, (6, 4), (fx, wy - 0.13, wz - wr - 0.03), mat=mat(("felt_gold", "felt_rose", "felt_sky")[k % 3])))
    # a lamp on a bracket beside the door
    kit.add(P.sweep("dd_bracket", [(-r - 0.25, yf, 1.25), (-r - 0.25, yf - 0.2, 1.3)], 0.018, seg=4, mat=P.M["iron"]))
    lc = P.lantern(kit, "dd_lamp", (-r - 0.25, yf - 0.2, 1.28), 0.5)
    # doorstep stones and a little path of them
    for k, (x, yy, s) in enumerate([(0.0, -0.9, 0.24), (0.15, -1.32, 0.18), (-0.1, -1.66, 0.16)]):
        kit.add(P.hull_rock(f"dd_step{k}", (s * 1.3, s, 0.06), 1030 + k, P.M["slate"], loc=(x, yy, -0.02), rotz=rnd.uniform(0, TAU), n=9, seg=1))
    # the chimney on top
    bvh = P.bvh_of([mound])
    cx, cy = 0.55, 0.65
    cz = P.surface_z(bvh, cx, cy) - 0.1
    for k in range(3):
        kit.add(P.rbox(f"dd_chim{k}", (0.3 - 0.02 * k, 0.3 - 0.02 * k, 0.16), (cx, cy, cz + 0.08 + k * 0.15), P.M["slate"], bevel=0.03, rot=(0, 0, k * 0.3)))
    kit.add(P.rbox("dd_chimcap", (0.36, 0.36, 0.05), (cx, cy, cz + 0.52), P.M["iron"], bevel=0.012))
    # moss on top, crystals and mushrooms
    moss_box = (-2.0, 2.0, -0.3, 1.6)
    moss = W.moss_on(kit, "dd_moss", [mound] + sh, 1040, moss_box, n_big=18, n_small=26, min_nz=0.55, target=900, big=(0.08, 0.14))
    surf = P.bvh_of([mound] + sh + ([moss] if moss else []))
    for i, (x, yy, h, m, az, tilt) in enumerate([(-0.7, 0.5, 0.7, "amethyst", math.pi * 0.8, 0.35), (-0.55, 0.65, 0.45, "amethyst", 2.0, 0.6),
                                                 (-0.85, 0.35, 0.38, "rose_quartz", math.pi + 0.6, 0.6), (1.25, 0.6, 0.5, "aquamarine", 0.3, 0.4),
                                                 (1.4, 0.45, 0.3, "citrine", -0.4, 0.6), (-1.35, 0.15, 0.4, "aquamarine", math.pi + 0.2, 0.5)]):
        W.gem(f"dd_c{i}", h, h * 0.2, P.M[m], 1050 + i, (x, yy, P.surface_z(surf, x, yy) - 0.05), P.lean(az, tilt), sides=6, kit=kit)
    with W.swap(mushroom_cap="cap_magenta", mushroom_gills="gills_gold", mushroom_stem="stem_cream"):
        for i, (x, yy, h, cr) in enumerate([(0.15, 0.2, 0.42, 0.13), (0.3, 0.12, 0.28, 0.09), (-1.1, -0.1, 0.3, 0.1)]):
            P.mushroom(kit, f"dd_m{i}", Vector((x, yy, P.surface_z(surf, x, yy) - 0.03)), h, cr, (0.2, -0.3, 0), 1060 + i, spots=4)
    print("LANTERN_LIGHT dwarf_door %.2f %.2f %.2f" % lc)
    return P.finish(kit, dist=0.45, mottle=0.1)


def build_dwarf_door_window():
    wr, wx, wz = WIN["r"], WIN["x"], WIN["z"]
    yf = DOOR["y"] + 0.06 + 0.06
    glass = uvsphere("ddw_glass", 1.0, (16, 3), (0, 0, 0), (wr * 0.98, wr * 0.98, 0.02), mat=mat("window_glow"))
    P.xform(glass, Matrix.Translation((wx, yf, wz)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    # the lamp's glass by the door, matching the kit lantern's glass at scale 0.5
    r = DOOR["r"]
    lx, ly, lz = -r - 0.25, DOOR["y"] + 0.06 - 0.2, 1.28
    s = 0.5
    zr = lz - 0.06 * s
    zg0, zg1 = zr - 0.37 * s, zr - 0.11 * s
    lamp = P.rbox("ddw_lamp", (0.155 * s, 0.155 * s, zg1 - zg0 + 0.004), (lx, ly, (zg0 + zg1) / 2), mat("window_glow"), bevel=0.02 * s)
    return W.glow_part(join([glass, lamp], "dwarf_door_window"))


BUILD = {
    "miner_tent": build_miner_tent, "crate_stack": build_crate_stack, "barrels": build_barrels, "pickaxe_rack": build_pickaxe_rack,
    "rail_buffer": build_rail_buffer, "lantern_line": build_lantern_line, "campfire_kettle": build_campfire_kettle,
    "campfire_kettle_glow": build_campfire_kettle_glow, "dwarf_door": build_dwarf_door, "dwarf_door_window": build_dwarf_door_window,
}


def register(mod, wild):
    """called by props_crystal: share its helpers and materials, add these parts to its build table."""
    global P, W
    P, W = mod, wild
    mod.BUILD.update(BUILD)
