"""Cloud Sea kit, art pass: sky life, cloth and mechanisms (built by props_cloud.py into assets/cloud.glb).

  pennant_string     two wooden posts 5.6 apart (x = -2.8 / +2.8, ~2.3 tall) with a sagging rope of
                     rainbow silk pennants between them (they flutter in the game). Pivot at the middle.
  balloon            hot-air balloon (~4.3 tall, envelope ~2.4 across): 12 bold gores (magenta, gold, sky,
                     leaf), a gold crown, a scalloped cream band round the skirt, a wicker basket with
                     sandbags, a burner with a warm flame. Pivot = the basket's bottom centre.
  balloon_small      a smaller balloon (~2.2 tall), sky / white / violet gores. Pivot = basket bottom centre.
  balloon_tether     a gold-capped mooring stake with rope coils and sandbags; a taut rope rises to z = 3.
                     Empty `tether_hub` at the rope's top (a balloon's basket bottom goes there).
  kite_diamond       a flying diamond kite (~1.1 tall, magenta and gold) with two silk ribbon tails, its
                     face and string toward +Y and down: the string ends at (0, 3, -4). Pivot = its centre.
  kite_box           a box kite (sky and leaf cells) with two silk streamers, string like kite_diamond's.
  airship            a little airship (~5 long, nose at +X): a sky-blue felt envelope with gold bands and a
                     white nose, magenta fins, a wooden gondola on ropes with a lantern at the bow and a silk
                     flag at the stern. Pivot = the envelope's centre. Empty `airship_hub` at the tail.
  airship_prop       its propeller (gold spinner, three blades); spins about X. Pivot = the hub's centre.
  turbine            a wind turbine (~4.6 tall): a tapered marble tower with gold bands, a wooden door and a
                     round lit window, a sky-blue dome cap, a gold nacelle out front, a magenta tail fin.
                     Empty `turbine_hub` at the nacelle's front (-Y), where the rotor's centre goes.
  turbine_rotor      six spars with sail blades in six colours, rope rigging and a gold nose cone; the disc
                     lies in XZ facing -Y and spins about Y. Pivot = its centre (radius ~1.6).
  weather_vane       a marble pedestal and a gold pole (~2.4) with N / E / S / W on a cross (N toward +Y).
                     Empty `vane_hub` at the pole's top.
  weather_vane_arrow a gold arrow with a Driftling-head silhouette and a swallowtail fin; turns about Z.
                     Pivot = its turning point (on the pole axis).
  prayer_flags       a tall pole (~3.2) and a peg 4.5 away along +X; a sagging line of square silk flags.
  banner_silk        a gold-capped pole (~4) with a crossbar; a long magenta swallowtail banner with a gold
                     sun and a gold fringe hangs in front of the pole (-Y).
  banner_sky         the same in sky blue with a white star, a gold border and a gold pennant on top.
  chime_post         a shepherd's-crook post (~2.6) on a marble footing, a little bird on the crook.
                     Empty `chime_hub` under the crook's tip (x = +0.5).
  chime_post_chimes  gold chime tubes on a wooden ring, a crystal drop, a silk tail. Pivot = the hanging
                     point; everything hangs below z = 0.
  rope_bridge        a short rope bridge, 6 long along X: posts at x = +-3, sagging planks (deck at z = 0 at
                     the ends, ~-0.3 mid-span), rope hand-rails. Posts reach down to z = -0.6.
  dock_crates        crates, a barrel, a sky-blue canvas cover, a magenta sack, a coil of rope, a lantern.
  dock_lamp_post     a mooring post (~2.4) with an arm and a hanging lantern in a gold frame.

Pivots at the base centre unless noted, fronts face -Y (glTF +Z). Colours: props_cloud_paint (PAL).
Glow (warm) is M["glow_warm"]; silk flutters in the game (weights: props_cloud_paint).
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


RAINBOW = ("magenta", "gold", "sky", "leaf", "violet", "orange", "cyan", "rose")


# ---------------------------------------------------------------- helpers
def paint_faces(ob, mats, fn):
    """Give ob the materials `mats` and pick one per face: fn(face centre) -> index."""
    me = ob.data
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", [fn(p.center) for p in me.polygons])
    me.update()
    return ob


def gore_lathe(name, profile, gores, spg, mats, bulge=0.035, fade=None, extra=None, ncol=None):
    """A lathe split into `gores` lobes (spg segments each), each lobe a colour from mats in turn.
    fade(z) scales the lobes' bulge (0 at the mouth and the crown); extra(face centre) may return a
    material index to override the gore colour (bands, caps). The gores cycle through the first ncol mats."""
    seg = gores * spg

    def lobes(rr, zz, phi):
        u = (phi / TAU * gores) % 1.0
        k = fade(zz) if fade else 1.0
        return rr * (1 + bulge * k * math.sin(math.pi * u) ** 0.8), zz
    ob = P.lathe(name, profile, seg=seg, radial_fn=lobes)

    def pick(c):
        if extra:
            e = extra(c)
            if e is not None:
                return e
        g = int((math.atan2(c.y, c.x) % TAU) / TAU * gores) % gores
        return g % (ncol or len(mats))
    return paint_faces(ob, mats, pick)


def slab_quad(name, corners, thick, mat, belly=0.0, nu=3, nv=2):
    """A thin cloth-like slab on four corners (a, b, c, d in order), bellied along its normal."""
    a, b, c, d = [Vector(x) for x in corners]
    n = (b - a).cross(d - a).normalized()

    def S(u, v):
        p = (a.lerp(b, u)).lerp(d.lerp(c, u), v)
        return p + n * belly * math.sin(math.pi * u) * math.sin(math.pi * v)
    ob = P.sheet(name, S, nu, nv, mat, thick)
    return ob


def rounded_rect(cx, cy, z, hx, hy, r, n=3):
    """Points round a rounded rectangle (closed: the first point repeated at the end)."""
    pts = []
    for (sx, sy, a0) in ((1, 1, 0.0), (-1, 1, math.pi / 2), (-1, -1, math.pi), (1, -1, 1.5 * math.pi)):
        ox, oy = cx + sx * (hx - r), cy + sy * (hy - r)
        for k in range(n + 1):
            a = a0 + (math.pi / 2) * k / n
            pts.append(Vector((ox + r * math.cos(a), oy + r * math.sin(a), z)))
    pts.append(pts[0].copy())
    return pts


def lantern(parts, B, M, c, s=1.0, frame="gold", name="lan"):
    """A little lantern: a frame round a warm glowing core, centred at c, with a ring on top."""
    c = Vector(c)
    fm = M[frame]
    parts.append(P.lathe(name + "_base", [(0.0, -0.13 * s), (0.085 * s, -0.13 * s), (0.095 * s, -0.11 * s), (0.08 * s, -0.095 * s),
                                          (0.0, -0.095 * s)], seg=8, mat=fm))
    parts.append(P.lathe(name + "_cap", [(0.0, 0.1 * s), (0.1 * s, 0.1 * s), (0.105 * s, 0.115 * s), (0.05 * s, 0.17 * s),
                                         (0.0, 0.19 * s)], seg=8, mat=fm))
    for o in parts[-2:]:
        o.data.transform(Matrix.Translation(c))
    parts.append(P.torus(name + "_ring", 0.025 * s, 0.007 * s, c + Vector((0, 0, 0.205 * s)), fm, rot=(math.pi / 2, 0, 0), seg=(8, 3)))
    for k in range(4):
        a = TAU * k / 4 + TAU / 8
        x, y = math.cos(a) * 0.075 * s, math.sin(a) * 0.075 * s
        parts.append(P.rope(f"{name}_bar{k}", [c + Vector((x, y, -0.1 * s)), c + Vector((x, y, 0.1 * s))], 0.009 * s, fm, sides=0))
    glow = P.lathe(name + "_glow", [(0.0, -0.095 * s), (0.055 * s, -0.09 * s), (0.068 * s, -0.02 * s), (0.06 * s, 0.06 * s),
                                    (0.035 * s, 0.1 * s), (0.0, 0.105 * s)], seg=8, mat=M["glow_warm"])
    glow.data.transform(Matrix.Translation(c))
    parts.append(glow)
    return c


def stones(parts, M, spots, seed=0):
    for k, (x, y, s) in enumerate(spots):
        parts.append(P.rbox("stone", (0.2 * s, 0.17 * s, 0.1 * s), (x, y, 0.03 * s), rot=(0.1, 0.05, 0.6 + k), mat=M["marble"],
                            bevel=0.035 * s, seg=1, jitter=0.02 * s, seed=seed + k, freq=3))


def post(name, x, h, M, rnd):
    """a wooden pole on a marble footing stone, with a gold knob and rope lashings."""
    parts = [P.rbox(name + "_st", (0.36, 0.32, 0.16), (x, 0, 0.07), (0, 0, rnd.uniform(-0.4, 0.4)), M["marble"], bevel=0.04, jitter=0.015,
                    seed=int(x * 10) % 97)]
    pts = [Vector((x, 0, 0.1)), Vector((x + rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), h * 0.5)), Vector((x, 0, h))]
    parts.append(P.tube(name + "_pole", P.catmull(pts, 0.3), 0.045, M["wood"], res=1, bevel_res=1, taper=(1.0, 0.8)))
    parts.append(P.uvsphere(name + "_knob", 0.065, (10, 6), (x, 0, h + 0.03), mat=M["gold"]))
    for j in range(3):
        parts.append(P.torus(f"{name}_lash{j}", 0.047, 0.011, (x, 0, h - 0.2 + j * 0.022), M["rope"], seg=(12, 4)))
    return parts


# ---------------------------------------------------------------- pennant string
def build_pennant_string(M):
    rnd = random.Random(2101)
    parts = []
    H, X = 2.3, 2.8
    parts += post("ps_a", -X, H, M, rnd)
    parts += post("ps_b", X, H, M, rnd)
    a, b = Vector((-X + 0.03, 0, H - 0.1)), Vector((X - 0.03, 0, H - 0.1))
    line = P.sag(a, b, 0.38, n=15)
    parts.append(P.rope("ps_rope", line, 0.012, M["rope"], sides=0, res=3))

    def on_line(t):
        return a.lerp(b, t) - Vector((0, 0, 0.38 * 4 * t * (1 - t)))
    n = 13
    for k in range(n):
        t0 = 0.06 + 0.88 * k / n
        t1 = t0 + 0.88 / n * 0.78
        p0, p1 = on_line(t0), on_line(t1)
        mid = (p0 + p1) / 2
        tip = mid + Vector((rnd.uniform(-0.03, 0.03), rnd.uniform(-0.06, 0.06), -0.44 - rnd.uniform(0, 0.06)))
        col = RAINBOW[k % len(RAINBOW)]
        parts.append(PT.tri_sheet(f"ps_flag{k}", p0 - Vector((0, 0, 0.012)), p1 - Vector((0, 0, 0.012)), tip, M["s_" + col],
                                  weight=lambda u: u ** 1.2, n=4))
    B = P.Batch()
    B.tuft((-X + 0.05, -0.18, 0.0), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    B.tuft((X - 0.05, 0.16, 0.0), M, rnd, n=5, size=0.18, flowers=1)
    parts.append(B.to_obj("ps_bits"))
    ob = P.join(parts, "pennant_string")
    return PT.finish(ob, dist=0.3, strength=0.5, seed=21)


def sack(parts, M, at, s, rz, name, mat="p_cream"):
    """a plump tied sack sitting at `at`, s its size, turned rz."""
    x, y, z = at
    body = P.lathe(name, [(0.0, 0.0), (0.13, 0.008), (0.165, 0.08), (0.13, 0.17), (0.05, 0.215), (0.06, 0.26), (0.0, 0.28)], seg=8,
                   mat=M[mat])
    body.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Diagonal((s * 1.15, s * 0.9, s * 0.8, 1)))
    parts.append(body)
    parts.append(P.torus(name + "_tie", 0.05 * s, 0.012 * s, (x, y, z + 0.215 * s * 0.8), M["rope"], seg=(6, 3)))


# ---------------------------------------------------------------- balloons
def balloon(M, name, s, colours, gores, spg, sandbags=2, scallops=True, lean=False):
    """A hot-air balloon s times the big one's size (4.3 tall), basket bottom at the origin."""
    rnd = random.Random(2200 + gores)
    parts = []
    gm = [M["p_" + c] for c in colours]
    # the envelope: an upside-down teardrop, lobed gores, the mouth at the bottom
    prof = [(0.27, 1.62), (0.33, 1.72), (0.45, 1.86), (0.62, 2.06), (0.8, 2.3), (0.97, 2.58), (1.1, 2.88), (1.18, 3.17),
            (1.205, 3.42), (1.18, 3.64), (1.11, 3.82), (1.0, 3.98), (0.86, 4.1), (0.68, 4.2), (0.47, 4.27), (0.25, 4.305), (0.0, 4.315)]
    if lean:
        prof = [prof[i] for i in (0, 2, 3, 4, 5, 6, 7, 8, 9, 11, 13, 15, 16)]
    prof = [(r * s, z * s) for r, z in prof]
    env = gore_lathe(name + "_env", prof, gores, spg, gm, bulge=0.05,
                     fade=lambda z: P.smoothstep(1.7 * s, 2.2 * s, z) * (1 - P.smoothstep(4.0 * s, 4.3 * s, z)))
    parts.append(env)

    def r_env(z):
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            if z0 <= z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return prof[-1][0]
    # the scalloped band round the skirt
    if scallops:
        zb, zt = 2.08 * s, 2.3 * s
        o = 0.045 * s
        band = [(r_env(zb) + o, zb), (r_env(zt) + o, zt), (r_env(zt) + 0.01 * s, zt + 0.01 * s), (r_env(zb) + 0.004 * s, zb), (r_env(zb) + o, zb)]
        nsc = gores

        def scallop(rr, zz, phi):
            if abs(zz - zb) < 1e-4:
                u = (phi / TAU * nsc) % 1.0
                d = 0.13 * s * math.sin(math.pi * u) ** 0.7
                return rr - d * 0.62, zz - d
            return rr, zz
        parts.append(P.lathe(name + "_band", band, seg=gores * spg, mat=M["p_cream"], radial_fn=scallop))
        parts.append(P.torus(name + "_bandtop", r_env(zt) + o * 0.8, 0.022 * s, (0, 0, zt), M["gold"], seg=(gores * spg // 2, 4)))
    # the gold crown on top, and the mouth ring
    parts.append(P.torus(name + "_crown", 0.36 * s, 0.045 * s, (0, 0, 4.26 * s), M["gold"], seg=(16, 4) if lean else (24, 6)))
    parts.append(P.lathe(name + "_cap", [(0.0, 4.36 * s), (0.2 * s, 4.335 * s), (0.34 * s, 4.29 * s), (0.3 * s, 4.27 * s), (0.0, 4.29 * s)],
                         seg=10 if lean else 16, mat=M["gold"]))
    parts.append(P.torus(name + "_mouth", 0.28 * s, 0.03 * s, (0, 0, 1.62 * s), M["gold"], seg=(16, 4)))
    parts.append(P.lathe(name + "_inner", [(0.0, 1.8 * s), (0.27 * s, 1.66 * s), (0.26 * s, 1.64 * s), (0.0, 1.77 * s)], seg=16,
                         mat=M["p_wood_dark"]))
    # the basket: wicker with wooden hoops and a rim
    hb, bw = 0.55 * s, 0.36 * s
    parts.append(P.rbox(name + "_basket", (2 * bw, 2 * bw, hb), (0, 0, hb / 2), mat=M["p_wicker"], bevel=0.06 * s, seg=2,
                        jitter=0.01 * s, seed=3))
    for k, z in enumerate((0.14 * s, 0.32 * s)):
        parts.append(P.tube(f"{name}_hoop{k}", rounded_rect(0, 0, z, bw + 0.008 * s, bw + 0.008 * s, 0.07 * s), 0.016 * s,
                            M["p_wood"], res=1, bevel_res=0))
    parts.append(P.tube(name + "_rim", rounded_rect(0, 0, hb + 0.01 * s, bw + 0.01 * s, bw + 0.01 * s, 0.08 * s), 0.035 * s,
                        M["p_wood"], res=1, bevel_res=1))
    # ropes from the envelope down to the basket's corners (two each)
    corners = [Vector((sx * (bw - 0.03 * s), sy * (bw - 0.03 * s), hb + 0.03 * s)) for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    for k in range(8):
        a = TAU * (k + 0.5) / 8
        top = Vector((math.cos(a) * r_env(1.95 * s) * 0.97, math.sin(a) * r_env(1.95 * s) * 0.97, 1.95 * s))
        c = corners[int(((a % TAU) / (TAU / 4))) % 4]
        parts.append(P.rope(f"{name}_r{k}", [c, top], 0.011 * s, M["rope"], sides=0))
    # the burner on four rods, its warm flame up into the mouth
    zb0 = 1.18 * s
    parts.append(P.lathe(name + "_burner", [(0.0, zb0), (0.1 * s, zb0), (0.12 * s, zb0 + 0.04 * s), (0.12 * s, zb0 + 0.12 * s),
                                            (0.08 * s, zb0 + 0.16 * s), (0.0, zb0 + 0.16 * s)], seg=12, mat=M["gold"]))
    for c in corners:
        parts.append(P.rope(name + "_rod", [c, Vector((c.x * 0.28, c.y * 0.28, zb0 + 0.04 * s))], 0.012 * s, M["gold"], sides=0))
    parts.append(P.lathe(name + "_flame", [(0.0, zb0 + 0.16 * s), (0.075 * s, zb0 + 0.22 * s), (0.068 * s, zb0 + 0.32 * s),
                                           (0.035 * s, zb0 + 0.42 * s), (0.0, zb0 + 0.48 * s)], seg=10, mat=M["glow_warm"]))
    # sandbags off the rim
    for k in range(sandbags):
        x = (1 if k % 2 == 0 else -1) * (bw + 0.075 * s)
        y = (0.12 if k < 2 else -0.12) * s
        z = hb * 0.52
        parts.append(P.uvsphere(f"{name}_bag{k}", 1.0, (10, 7), (x, y, z), scale=(0.075 * s, 0.07 * s, 0.1 * s), mat=M["p_cream"]))
        parts.append(P.torus(f"{name}_tie{k}", 0.03 * s, 0.01 * s, (x, y, z + 0.09 * s), M["rope"], seg=(8, 3)))
        parts.append(P.rope(f"{name}_bs{k}", [Vector((x * 0.95, y, z + 0.1 * s)), Vector((x * 0.9, y, hb + 0.02 * s))], 0.007 * s, M["rope"],
                            sides=0))
    ob = P.join(parts, name)
    return PT.finish(ob, dist=0.35 * s, strength=0.5, ground=False, seed=22)


def build_balloon(M):
    return balloon(M, "balloon", 1.0, ("magenta", "gold", "sky", "leaf"), 12, 4)


def build_balloon_small(M):
    return balloon(M, "balloon_small", 0.51, ("sky", "white", "violet"), 9, 3, sandbags=1, lean=True)


def build_balloon_tether(M):
    rnd = random.Random(2301)
    parts = []
    parts.append(P.log("bt_stake", 0.0, 0.0, -0.05, 0.85, 0.085, M["wood"], seed=3, lean=(0.03, 0.02)))
    parts.append(P.lathe("bt_cap", [(0.0, 0.84), (0.1, 0.84), (0.105, 0.88), (0.07, 0.94), (0.0, 0.97)], seg=10, mat=M["gold"]))
    parts[-1].data.transform(Matrix.Translation((0.03, 0.02, 0)))
    for j in range(3):
        parts.append(P.torus(f"bt_lash{j}", 0.092, 0.016, (0.025, 0.017, 0.6 + j * 0.032), M["rope"], seg=(12, 4)))
    # the taut rope up to the balloon, tied off round the stake
    parts.append(P.rope("bt_line", [(0.05, 0.0, 0.66), (0.03, 0.0, 1.6), (0.0, 0.0, 3.0)], 0.014, M["rope"], sides=1, res=2))
    parts.append(P.torus("bt_knot", 0.03, 0.014, (0.0, 0.0, 2.97), M["rope"], seg=(8, 4)))
    # coils of rope at its foot, the end trailing to the stake
    coil = []
    for k in range(26):
        a = TAU * k / 10
        r = 0.22 - 0.012 * (k // 10)
        coil.append(Vector((0.42 + r * math.cos(a), -0.12 + r * math.sin(a), 0.026 + 0.024 * (k / 10))))
    coil += [Vector((0.24, -0.02, 0.03)), Vector((0.1, 0.0, 0.08)), Vector((0.06, 0.0, 0.2))]
    parts.append(P.tube("bt_coil", coil, 0.026, M["rope"], res=1, bevel_res=0))
    # sandbags slumped round the stake
    for k, (x, y, rz) in enumerate(((-0.3, -0.22, 0.4), (-0.36, 0.14, -0.3), (0.12, 0.34, 0.9))):
        sack(parts, M, (x, y, 0), 1.0 - 0.12 * k, rz, "bt_sack%d" % k)
    stones(parts, M, [(0.16, -0.28, 1.0), (-0.12, 0.3, 0.8)], seed=5)
    B = P.Batch()
    B.tuft((-0.08, -0.42, 0.0), M, rnd, n=6, size=0.18, flowers=2, peach=True)
    B.tuft((0.38, 0.28, 0.0), M, rnd, n=5, size=0.15, flowers=1)
    parts.append(B.to_obj("bt_bits"))
    PT.hub("tether_hub", (0.0, 0.0, 3.0))
    ob = P.join(parts, "balloon_tether")
    return PT.finish(ob, dist=0.3, strength=0.55, seed=23)


# ---------------------------------------------------------------- kites
# Kites face their flier: the face and the string point +Y and down; the string ends at (0, 3, -4).
STRING_END = Vector((0.0, 3.0, -4.0))
KITE_TILT = Matrix.Rotation(math.radians(-35), 4, 'X') @ Matrix.Rotation(math.pi, 4, 'Z')


def ribbon_tail(name, start, direction, length, width, cols, M, phase=0.0, w0=0.0):
    """A silk ribbon streaming from `start` along `direction` in a lazy S, in colour segments.
    Its flutter weight runs from w0 at the start to 1 at the end."""
    d = Vector(direction).normalized()
    side0 = d.cross(Vector((0, 0, 1)))
    if side0.length < 1e-4:
        side0 = Vector((1, 0, 0))
    side0.normalize()
    up = side0.cross(d).normalized()
    n = len(cols)
    out = []

    def C(t):
        return start + d * length * t + side0 * math.sin(t * 5.0 + phase) * 0.12 * t + up * math.sin(t * 3.2 + phase) * 0.08 * t

    def Wv(t):
        th = 0.35 * math.sin(t * 4.0 + phase)
        return side0 * math.cos(th) + up * math.sin(th)
    for k, col in enumerate(cols):
        ta, tb = k / n, (k + 1) / n

        def S(u, v, ta=ta, tb=tb):
            t = ta + (tb - ta) * u
            w = width * (1 - 0.35 * t)
            return C(t) + Wv(t) * (v - 0.5) * w
        out.append(PT.silk_sheet(f"{name}{k}", S, 4, 1, M["s_" + col],
                                 weight=lambda u, v, ta=ta, tb=tb: w0 + (1 - w0) * (ta + (tb - ta) * u)))
    return out


def kite_string(name, a, M):
    pts = P.sag(Vector(a), STRING_END, 0.35, n=11)
    return P.rope(name, pts, 0.008, M["rope"], sides=0, res=2)


def build_kite_diamond(M):
    import props_items as PI
    parts = []
    mats = dict(panel_a=M["p_magenta"], panel_b=M["p_gold"], patch=M["p_sky"], hem=M["p_white"], spar=M["p_wood"],
                tail_a=M["p_sky"], tail_b=M["p_magenta"], string=M["rope"])
    k, bot, bridle = PI.kite_shape("kd_kite", None, mats, 2.1)
    k.data.transform(KITE_TILT)
    parts.append(k)
    bot, bridle = KITE_TILT @ bot, KITE_TILT @ bridle
    # two silk tails off the bottom tip, streaming downwind (-Y) and down
    parts += ribbon_tail("kd_tailA", bot + Vector((0.03, 0, 0)), (0.12, -0.75, -0.65), 1.6, 0.12, ("gold", "sky", "magenta", "leaf"), M, 0.0)
    parts += ribbon_tail("kd_tailB", bot + Vector((-0.03, 0, 0)), (-0.2, -0.7, -0.68), 1.25, 0.1, ("sky", "magenta", "gold"), M, 1.7)
    parts.append(P.uvsphere("kd_knot", 0.03, (8, 5), tuple(bot), mat=M["p_gold"]))
    parts.append(kite_string("kd_string", bridle, M))
    ob = P.join(parts, "kite_diamond")
    return PT.finish(ob, dist=0.1, strength=0.45, ground=False, seed=24)


def build_kite_box(M):
    parts = []
    W, Lc = 0.2, 0.36          # half the cell's width; a cell's length
    cells = ((0.17, 0.53, "sky", "cyan"), (-0.53, -0.17, "leaf", "lime"))
    for ci, (z0, z1, ca, cb) in enumerate(cells):
        for f in range(4):
            a = TAU * f / 4
            cx, cy = math.cos(a) * W, math.sin(a) * W
            tx, ty = -math.sin(a), math.cos(a)
            mat = M["p_" + (ca if f % 2 == 0 else cb)]
            q = [(cx - tx * W * 0.98, cy - ty * W * 0.98, z0), (cx + tx * W * 0.98, cy + ty * W * 0.98, z0),
                 (cx + tx * W * 0.98, cy + ty * W * 0.98, z1), (cx - tx * W * 0.98, cy - ty * W * 0.98, z1)]
            parts.append(slab_quad(f"kb_panel{ci}{f}", q, 0.012, mat, belly=-0.012, nu=2, nv=2))
        for z in (z0, z1):   # a hem round each end of a cell
            parts.append(P.tube(f"kb_hem{ci}{z}", rounded_rect(0, 0, z, W + 0.006, W + 0.006, 0.02, n=1), 0.009, M["p_white"], res=1,
                                bevel_res=0))
    # the longerons at the corners, cross braces inside
    for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        parts.append(P.rope("kb_lon", [(sx * W * 1.0, sy * W * 1.0, -0.58), (sx * W * 1.0, sy * W * 1.0, 0.58)], 0.013, M["p_wood"], sides=0))
    for z in (0.35, -0.35):
        for sx in (1, -1):
            parts.append(P.rope("kb_brace", [(sx * W, W, z), (-sx * W, -W, z)], 0.009, M["p_wood"], sides=0))
    for p in parts:
        p.data.transform(Matrix.Rotation(math.pi / 4, 4, 'Z'))   # an edge toward the flier
    ob_parts = [p for p in parts]
    for p in ob_parts:
        p.data.transform(KITE_TILT)
    bridle = KITE_TILT @ (Matrix.Rotation(math.pi / 4, 4, 'Z') @ Vector((-W, -W, 0.2)))
    bot = KITE_TILT @ Vector((0, 0, -0.58))
    parts += ribbon_tail("kb_strA", bot + Vector((0.08, 0, 0)), (0.2, -0.75, -0.6), 1.3, 0.1, ("magenta", "gold", "magenta"), M, 0.5)
    parts += ribbon_tail("kb_strB", bot + Vector((-0.08, 0, 0)), (-0.2, -0.7, -0.66), 1.1, 0.1, ("gold", "violet", "gold"), M, 2.2)
    parts.append(kite_string("kb_string", bridle, M))
    ob = P.join(parts, "kite_box")
    return PT.finish(ob, dist=0.1, strength=0.45, ground=False, seed=25)


# ---------------------------------------------------------------- airship
def build_airship(M):
    rnd = random.Random(2401)
    parts = []
    prof = [(0.0, -2.55), (0.16, -2.47), (0.4, -2.18), (0.64, -1.65), (0.84, -0.95), (0.95, -0.25), (0.97, 0.35), (0.94, 0.95),
            (0.85, 1.5), (0.68, 1.98), (0.46, 2.3), (0.24, 2.48), (0.0, 2.55)]

    def r_env(z):
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            if z0 <= z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return 0.0
    mats = [M["p_sky"], M["p_cyan"], M["p_white"]]
    env = gore_lathe("as_env", prof, 12, 3, mats, bulge=0.03, ncol=2,
                     fade=lambda z: P.smoothstep(-2.5, -1.9, z) * (1 - P.smoothstep(2.0, 2.5, z)),
                     extra=lambda c: 2 if c.z > 2.02 else None)
    R = Matrix.Rotation(math.pi / 2, 4, 'Y')       # its axis along X, the nose at +X
    env.data.transform(R)
    parts.append(env)
    # gold bands round it
    for k, z in enumerate((-1.55, 0.05, 1.62)):
        h = 0.07
        r0, r1 = r_env(z - h), r_env(z + h)
        b = P.lathe(f"as_band{k}", [(r0 + 0.01, z - h), (r0 + 0.045, z - h + 0.02), (r1 + 0.045, z + h - 0.02), (r1 + 0.01, z + h),
                                    (r0 + 0.01, z - h)], seg=36, mat=M["gold"])
        b.data.transform(R)
        parts.append(b)
    parts.append(P.uvsphere("as_nosebolt", 0.07, (10, 6), (2.56, 0, 0), mat=M["gold"]))
    # four magenta fins at the tail, gold-edged
    fin = [(-1.45, 0.55), (-1.9, 1.22), (-2.5, 1.36), (-2.62, 1.06), (-2.42, 0.08)]
    for k in range(4):
        f = P.prism(f"as_fin{k}", fin, -0.035, 0.035, axis='Y', mat=M["p_magenta"], bevel=0.025, seg=2)
        edge = P.rope(f"as_finedge{k}", [Vector((-1.9, 0, 1.24)), Vector((-2.5, 0, 1.38)), Vector((-2.63, 0, 1.07))], 0.025, M["gold"],
                      sides=0, res=2)
        rot = Matrix.Rotation(TAU * k / 4, 4, 'X')
        f.data.transform(rot)
        edge.data.transform(rot)
        parts += [f, edge]
    # the propeller's shaft at the tail
    parts.append(P.rope("as_shaft", [(-2.48, 0, 0), (-2.66, 0, 0)], 0.035, M["gold"], sides=1))
    PT.hub("airship_hub", (-2.68, 0.0, 0.0))
    # the gondola: a little wooden boat under it, on ropes
    G = Vector((0.15, 0.0, -1.62))
    hull = P.lathe("as_hull", [(0.0, -0.3), (0.2, -0.28), (0.31, -0.19), (0.36, -0.04), (0.37, 0.06), (0.33, 0.07), (0.31, -0.03),
                               (0.0, -0.03)], seg=16)
    for v in hull.data.vertices:
        x, y = v.co.x * 2.5, v.co.y
        t = min(1.0, abs(x) / 0.92)
        v.co.x = x
        v.co.y = y * (1 - 0.55 * t ** 2.2)
        v.co.z += 0.08 * t ** 2       # the ends sweep up
    paint_faces(hull, [M["p_wood"], M["p_gold"], M["p_wood_dark"]],
                lambda c: 1 if (c.z > -0.035 and (c.x * c.x / 0.85 + c.y * c.y / 0.13) > 0.99) else (2 if c.z > -0.04 else 0))
    hull.data.transform(Matrix.Translation(G))
    parts.append(hull)
    rail_pts = []
    for k in range(20):
        a = TAU * k / 20
        x, y = math.cos(a) * 0.86, math.sin(a) * 0.36
        t = min(1.0, abs(x) / 0.92)
        rail_pts.append(G + Vector((x, y * (1 - 0.55 * t ** 2.2) * 0.96, 0.27 + 0.08 * t ** 2)))
    rail_pts.append(rail_pts[0].copy())
    parts.append(P.tube("as_rail", rail_pts, 0.022, M["p_wood"], res=1, bevel_res=0))
    for k in range(0, 20, 2):
        p = rail_pts[k]
        parts.append(P.rope(f"as_bal{k}", [p - Vector((0, 0, 0.21)), p], 0.014, M["p_wood"], sides=0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            a = G + Vector((sx * 0.55, sy * 0.24, 0.26))
            b = Vector((sx * 0.8 + 0.1, sy * 0.3, -r_env(sx * 0.8 + 0.1) + 0.06))
            parts.append(P.rope(f"as_hang{sx}{sy}", [a, b], 0.013, M["rope"], sides=0))
    # a lantern at the bow on a curved pole
    parts.append(P.tube("as_lpole", P.catmull([G + Vector((0.82, 0, 0.2)), G + Vector((1.0, 0, 0.5)), G + Vector((1.18, 0, 0.56))], 0.06),
                        0.02, M["p_wood"], res=1, bevel_res=0))
    B = P.Batch()
    lan = lantern(parts, B, M, G + Vector((1.2, 0, 0.3)), s=0.9, name="as_lan")
    parts.append(P.rope("as_lstr", [G + Vector((1.18, 0, 0.56)), lan + Vector((0, 0, 0.19))], 0.006, M["rope"], sides=0))
    # a flag at the stern
    fp0 = G + Vector((-0.78, 0, 0.25))
    parts.append(P.rope("as_fpole", [fp0, fp0 + Vector((0, 0, 0.62))], 0.016, M["p_wood"], sides=0))
    parts.append(P.uvsphere("as_fknob", 0.03, (8, 5), tuple(fp0 + Vector((0, 0, 0.64))), mat=M["gold"]))

    def F(u, v):
        h = 0.2 * (1 - 0.45 * u)
        return fp0 + Vector((-0.02 - 0.5 * u, 0.04 * math.sin(u * 4.5) * u, 0.58 - (v - 0.5) * h - 0.1 - 0.05 * u))
    parts.append(PT.silk_sheet("as_flag", F, 6, 2, M["s_magenta"], weight=lambda u, v: u ** 1.1))
    # crates and a coil of rope aboard
    parts.append(P.rbox("as_crate", (0.22, 0.2, 0.18), tuple(G + Vector((-0.35, 0.05, 0.05))), (0, 0, 0.3), M["p_wood"], bevel=0.02, seg=1))
    parts.append(P.rbox("as_crate2", (0.18, 0.18, 0.16), tuple(G + Vector((0.3, -0.04, 0.05))), (0, 0, -0.2), M["p_magenta"], bevel=0.03, seg=1))
    ob = P.join(parts, "airship")
    return PT.finish(ob, dist=0.35, strength=0.5, ground=False, seed=26)


def build_airship_prop(M):
    parts = []
    sp = P.lathe("ap_spin", [(0.0, -0.06), (0.07, -0.05), (0.08, 0.0), (0.06, 0.07), (0.03, 0.12), (0.0, 0.14)], seg=12, mat=M["gold"])
    sp.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'Y'))     # the spinner's tip toward -X
    parts.append(sp)
    for k in range(3):
        a = TAU * k / 3
        blade = P.prism(f"ap_blade{k}", [(0.07, -0.05), (0.32, -0.08), (0.52, -0.06), (0.56, 0.0), (0.52, 0.06), (0.3, 0.07),
                                        (0.07, 0.04)], -0.018, 0.018, axis='Y', mat=M["p_wood"], bevel=0.012, seg=1)
        # blade along +X in XZ; tip painted gold
        paint_faces(blade, [M["p_wood"], M["p_gold"]], lambda c: 1 if c.x > 0.42 else 0)
        blade.data.transform(Matrix.Rotation(a, 4, 'X') @ Matrix.Rotation(-math.pi / 2, 4, 'Y') @ Matrix.Rotation(math.radians(22), 4, 'X'))
        parts.append(blade)
    ob = P.join(parts, "airship_prop")
    return PT.finish(ob, dist=0.1, strength=0.4, ground=False, seed=27)


# ---------------------------------------------------------------- turbine
def build_turbine(M):
    rnd = random.Random(2501)
    parts = []
    prof = [(0.0, 0.0), (0.66, 0.0), (0.68, 0.1), (0.6, 0.18), (0.56, 0.24), (0.52, 1.2), (0.47, 2.3), (0.42, 3.45), (0.47, 3.5),
            (0.48, 3.62), (0.0, 3.62)]

    def courses(rr, zz, phi):          # gently uneven stone courses
        k = int(zz / 0.45)
        return rr * (1 + 0.012 * noise.noise(Vector((math.cos(phi) * 2, math.sin(phi) * 2, k * 1.7)))), zz
    parts.append(P.lathe("tb_tower", prof, seg=18, mat=M["marble"], radial_fn=courses))

    def r_at(z):
        for (r0, z0), (r1, z1) in zip(prof[4:], prof[5:]):
            if z0 <= z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return 0.5
    for k, z in enumerate((1.25, 2.4, 3.42)):
        parts.append(P.torus(f"tb_band{k}", r_at(z) + 0.012, 0.035, (0, 0, z), M["gold"], seg=(24, 4)))
    # the little arched door, its frame, a gold knob, a step
    door = [(-0.2, 0.18), (0.2, 0.18), (0.2, 0.62)] + [(0.2 * math.cos(a), 0.62 + 0.2 * math.sin(a)) for a in
                                                         [math.pi * k / 6 for k in range(1, 6)]] + [(-0.2, 0.62)]
    parts.append(P.prism("tb_door", door, -0.6, -0.48, axis='Y', mat=M["p_wood"], bevel=0.02, seg=1))
    frame = [(-0.26, 0.16), (0.26, 0.16), (0.26, 0.62)] + [(0.26 * math.cos(a), 0.62 + 0.26 * math.sin(a)) for a in
                                                           [math.pi * k / 6 for k in range(1, 6)]] + [(-0.26, 0.62)]
    parts.append(P.prism("tb_frame", frame, -0.565, -0.46, axis='Y', mat=M["marble"], bevel=0.02, seg=1))
    parts.append(P.uvsphere("tb_knob", 0.03, (8, 5), (0.12, -0.61, 0.42), mat=M["gold"]))
    parts.append(P.rbox("tb_step", (0.6, 0.3, 0.1), (0, -0.74, 0.05), mat=M["marble"], bevel=0.03, seg=1, jitter=0.01, seed=4))
    # a round lit window halfway up, with a gold rim
    wz = 2.0
    wy = -r_at(wz) - 0.005
    win = P.lathe("tb_win", [(0.0, 0.0), (0.13, 0.0), (0.13, 0.02), (0.0, 0.03)], seg=14, mat=M["glow_warm"])
    win.data.transform(Matrix.Translation((0, wy, wz)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    parts.append(win)
    parts.append(P.torus("tb_winrim", 0.14, 0.03, (0, wy - 0.005, wz), M["gold"], rot=(math.pi / 2, 0, 0), seg=(16, 4)))
    # a flower box under it, spilling magenta and gold blooms
    parts.append(P.rbox("tb_box", (0.42, 0.16, 0.12), (0, wy - 0.07, wz - 0.24), mat=M["p_terracotta"], bevel=0.025, seg=1))
    parts.append(P.rbox("tb_soil", (0.38, 0.12, 0.02), (0, wy - 0.07, wz - 0.175), mat=M["p_wood_dark"], bevel=0.005, seg=1))
    Bf = P.Batch()
    for k in range(5):
        x = -0.15 + 0.075 * k
        c = Vector((x, wy - 0.07 + rnd.uniform(-0.02, 0.02), wz - 0.15))
        Bf.leaf(c, (0.3 * (k - 2), -1, 0.6), (0, -0.3, 1), 0.1, 0.06, M["leaf"], curl=0.4, droop=0.3)
        Bf.flower(c + Vector((0, -0.02, 0.06)), (0, -0.6, 1), 0.05, M["p_magenta"] if k % 2 == 0 else M["p_gold"], M["heart"],
                  spin=rnd.uniform(0, 1))
    parts.append(Bf.to_obj("tb_flowers"))
    # the cap house, a sky-blue dome and a gold finial
    parts.append(P.lathe("tb_house", [(0.0, 3.6), (0.44, 3.6), (0.44, 3.9), (0.48, 3.92), (0.48, 3.97), (0.0, 3.97)], seg=16, mat=M["marble"]))
    parts.append(P.lathe("tb_dome", [(0.45, 3.96), (0.44, 4.08), (0.38, 4.22), (0.26, 4.34), (0.1, 4.4), (0.0, 4.41)], seg=16,
                         mat=M["p_sky"]))
    parts.append(P.torus("tb_domerim", 0.465, 0.03, (0, 0, 3.97), M["gold"], seg=(20, 4)))
    parts.append(P.uvsphere("tb_ball", 0.07, (10, 6), (0, 0, 4.47), mat=M["gold"]))
    parts.append(P.lathe("tb_spike", [(0.0, 4.5), (0.03, 4.52), (0.0, 4.68)], seg=6, mat=M["gold"]))
    # the gold nacelle out front, and a magenta tail fin behind
    nac = P.lathe("tb_nac", [(0.0, -0.2), (0.17, -0.2), (0.19, 0.1), (0.18, 0.5), (0.14, 0.7), (0.06, 0.78), (0.0, 0.79)], seg=14,
                  mat=M["gold"])
    nac.data.transform(Matrix.Translation((0, 0, 3.78)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))   # along -Y
    parts.append(nac)
    parts.append(P.prism("tb_tailboom", [(0.25, 3.74), (1.05, 3.8), (1.05, 3.86), (0.25, 3.84)], -0.03, 0.03, axis='Y', mat=M["p_wood"],
                         bevel=0.01, seg=1))
    parts[-1].data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))     # the boom runs back (+Y)
    tail = P.prism("tb_tail", [(0.8, 3.62), (1.3, 3.55), (1.42, 4.12), (0.95, 4.02)], -0.025, 0.025, axis='Y', mat=M["p_magenta"],
                   bevel=0.02, seg=1)
    tail.data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
    parts.append(tail)
    PT.hub("turbine_hub", (0.0, -0.84, 3.78))
    # vines and flowers at its foot
    B = P.Batch()
    a0 = 0.9
    vp = [Vector((math.cos(a0 + 0.3 * t) * (r_at(0.25 + 1.5 * t) + 0.02), math.sin(a0 + 0.3 * t) * (r_at(0.25 + 1.5 * t) + 0.02),
                  0.2 + 1.5 * t)) for t in (0, 0.25, 0.5, 0.75, 1.0)]
    parts.append(P.vine(B, vp, 0.022, M, rnd, step=0.11, away=lambda p: Vector((p.x, p.y, 0.15)).normalized(), leaf=(0.15, 0.09),
                        flowers=((0.4, True), (0.8, False))))
    B.tuft((0.5, -0.55, 0.0), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    B.tuft((-0.66, -0.2, 0.0), M, rnd, n=5, size=0.18, flowers=1)
    B.tuft((-0.3, 0.62, 0.0), M, rnd, n=5, size=0.17, flowers=1)
    parts.append(B.to_obj("tb_bits"))
    ob = P.join(parts, "turbine")
    return PT.finish(ob, dist=0.35, strength=0.55, tint=0.06, tint_mats=("marble",), seed=28)


def build_turbine_rotor(M):
    parts = []
    cols = ("magenta", "gold", "sky", "leaf", "violet", "coral")
    tips = []
    for k in range(6):
        a = TAU * k / 6 + math.pi / 2
        d = Vector((math.cos(a), 0, math.sin(a)))
        s = Vector((-d.z, 0, d.x))                    # trailing side, in the disc
        n = Vector((0, -1, 0))
        parts.append(P.rope(f"tr_spar{k}", [d * 0.1, d * 1.62], 0.034, M["p_wood"], sides=1))
        tips.append(d * 1.6)
        pitch = math.radians(16)
        s2 = s * math.cos(pitch) + n * math.sin(pitch)
        r0, r1 = 0.36, 1.5
        q = [d * r0 + s2 * 0.035, d * r1 + s2 * 0.035, d * r1 + s2 * 0.46, d * r0 + s2 * 0.22]
        q = [p + Vector((0, 0.012, 0)) for p in q]
        blade = slab_quad(f"tr_blade{k}", q, 0.022, M["p_" + cols[k]], belly=0.03, nu=4, nv=2)
        parts.append(blade)
        # a cream hem along the blade's outer edge
        parts.append(P.rope(f"tr_hem{k}", [q[1], q[2]], 0.016, M["p_cream"], sides=0))
    # rope rigging: a ring round the tips, and stays to the bowsprit
    ring = tips + [tips[0]]
    parts.append(P.rope("tr_ring", ring, 0.012, M["rope"], sides=0))
    bow = Vector((0, -0.62, 0))
    parts.append(P.rope("tr_bow", [Vector((0, -0.05, 0)), bow], 0.03, M["p_wood"], sides=1))
    for k, t in enumerate(tips):
        parts.append(P.rope(f"tr_stay{k}", [bow, t], 0.008, M["rope"], sides=0))
    # the hub and its gold nose cone
    hub = P.lathe("tr_hub", [(0.0, -0.05), (0.16, -0.05), (0.18, 0.0), (0.16, 0.06), (0.0, 0.06)], seg=14, mat=M["p_wood"])
    hub.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'X'))
    parts.append(hub)
    cone = P.lathe("tr_cone", [(0.0, 0.04), (0.13, 0.04), (0.12, 0.12), (0.07, 0.24), (0.0, 0.3)], seg=12, mat=M["gold"])
    cone.data.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))     # its tip toward -Y
    parts.append(cone)
    ob = P.join(parts, "turbine_rotor")
    return PT.finish(ob, dist=0.15, strength=0.4, ground=False, seed=29)


# ---------------------------------------------------------------- weather vane
LETTERS = {      # strokes (polylines in a -1..1 box)
    "N": [((-0.5, -1), (-0.5, 1), (0.5, -1), (0.5, 1))],
    "E": [((0.5, 1), (-0.45, 1), (-0.45, -1), (0.5, -1)), ((-0.45, 0), (0.3, 0))],
    "S": [((0.55, 0.7), (0.15, 1.0), (-0.35, 0.92), (-0.55, 0.55), (-0.3, 0.12), (0.3, -0.12), (0.55, -0.55), (0.35, -0.92),
           (-0.15, -1.0), (-0.55, -0.7))],
    "W": [((-0.65, 1), (-0.32, -1), (0, 0.35), (0.32, -1), (0.65, 1))],
}


def letter(parts, ch, at, facing, size, mat, r=0.018):
    """A rounded gold capital standing upright at `at`, read from the `facing` side."""
    f = Vector(facing).normalized()
    right = Vector((0, 0, 1)).cross(f).normalized()
    up = Vector((0, 0, 1))
    for k, stroke in enumerate(LETTERS[ch]):
        pts = [at + right * x * size * 0.5 + up * y * size * 0.5 for x, y in stroke]
        if ch == "S":
            pts = P.catmull(pts, 0.03)
        parts.append(P.tube(f"lt_{ch}{k}", pts, r, mat, res=1 if ch != "S" else 1, bevel_res=1))


def build_weather_vane(M):
    rnd = random.Random(2601)
    parts = []
    parts.append(P.rbox("wv_base", (0.56, 0.56, 0.16), (0, 0, 0.08), mat=M["marble"], bevel=0.04, seg=2, jitter=0.012, seed=3))
    parts.append(P.lathe("wv_body", [(0.0, 0.15), (0.2, 0.15), (0.2, 0.2), (0.14, 0.26), (0.12, 0.4), (0.15, 0.55), (0.12, 0.7),
                                     (0.18, 0.78), (0.0, 0.78)], seg=12, mat=M["marble"]))
    parts.append(P.rbox("wv_cap", (0.44, 0.44, 0.1), (0, 0, 0.83), mat=M["marble"], bevel=0.035, seg=2, jitter=0.01, seed=4))
    parts.append(P.torus("wv_gband", 0.135, 0.02, (0, 0, 0.55), M["gold"], seg=(16, 4)))
    TOP = 2.4
    parts.append(P.rope("wv_pole", [(0, 0, 0.86), (0, 0, TOP)], 0.03, M["gold"], sides=1))
    parts.append(P.uvsphere("wv_ball", 0.075, (12, 8), (0, 0, 1.55), mat=M["gold"]))
    parts.append(P.lathe("wv_collar", [(0.0, 0.86), (0.07, 0.86), (0.05, 0.94), (0.0, 0.95)], seg=10, mat=M["gold"]))
    # the compass cross and its letters (N toward +Y)
    CZ = 1.9
    for ax in ((1, 0), (0, 1)):
        parts.append(P.rope("wv_arm", [(-0.42 * ax[0], -0.42 * ax[1], CZ), (0.42 * ax[0], 0.42 * ax[1], CZ)], 0.016, M["gold"], sides=0))
    B = P.Batch()
    for ch, d in (("N", (0, 1, 0)), ("S", (0, -1, 0)), ("E", (1, 0, 0)), ("W", (-1, 0, 0))):
        dv = Vector(d)
        letter(parts, ch, Vector((0, 0, CZ + 0.14)) + dv * 0.5, dv, 0.2, M["gold"])
        B.gem(Vector((0, 0, CZ)) + dv * 0.44, dv, Vector((0, 0, 1)), 0.05, 0.025, 0.025, M["gold"])
    parts.append(B.to_obj("wv_tips"))
    parts.append(P.uvsphere("wv_hubball", 0.05, (10, 6), (0, 0, CZ), mat=M["p_sky"]))
    PT.hub("vane_hub", (0.0, 0.0, TOP))
    B2 = P.Batch()
    B2.tuft((0.32, -0.3, 0.0), M, rnd, n=6, size=0.18, flowers=2, peach=True)
    B2.tuft((-0.34, 0.26, 0.0), M, rnd, n=5, size=0.16, flowers=1)
    parts.append(B2.to_obj("wv_bits"))
    ob = P.join(parts, "weather_vane")
    return PT.finish(ob, dist=0.3, strength=0.5, tint=0.06, tint_mats=("marble",), seed=30)


def build_weather_vane_arrow(M):
    parts = []
    Z = 0.06
    parts.append(P.lathe("wa_sleeve", [(0.0, -0.1), (0.045, -0.1), (0.05, -0.08), (0.04, 0.06), (0.03, 0.1), (0.0, 0.11)], seg=10, mat=M["gold"]))
    parts.append(P.rope("wa_shaft", [(-0.5, 0, Z), (0.5, 0, Z)], 0.02, M["gold"], sides=1))
    parts.append(P.prism("wa_head", [(0.42, Z - 0.11), (0.74, Z), (0.42, Z + 0.11), (0.48, Z)], -0.016, 0.016, axis='Y', mat=M["gold"],
                         bevel=0.012, seg=1))
    parts.append(P.prism("wa_fin", [(-0.32, Z), (-0.46, Z + 0.2), (-0.7, Z + 0.22), (-0.6, Z), (-0.7, Z - 0.22), (-0.46, Z - 0.2)],
                         -0.014, 0.014, axis='Y', mat=M["gold"], bevel=0.012, seg=1))
    # a Driftling's head in silhouette: round, with three tufts on top
    head = []
    for k in range(28):
        a = TAU * k / 28
        r = 0.13
        for ac in (1.15, 1.57, 2.0):
            r += 0.045 * max(0.0, 1 - abs(a - ac) / 0.2)
        head.append((0.12 + math.cos(a) * r, Z + 0.17 + math.sin(a) * r))
    parts.append(P.prism("wa_head_s", head, -0.014, 0.014, axis='Y', mat=M["gold"], bevel=0.01, seg=1))
    parts.append(P.rope("wa_neck", [(0.12, 0, Z), (0.12, 0, Z + 0.06)], 0.02, M["gold"], sides=0))
    ob = P.join(parts, "weather_vane_arrow")
    return PT.finish(ob, dist=0.08, strength=0.35, ground=False, seed=31)


# ---------------------------------------------------------------- prayer flags
def build_prayer_flags(M):
    rnd = random.Random(2701)
    parts = []
    parts += post("pf_pole", 0.0, 3.2, M, rnd)
    peg = Vector((4.5, 0, 0))
    parts.append(P.rope("pf_peg", [peg + Vector((-0.04, 0, -0.05)), peg + Vector((0.05, 0, 0.3))], 0.035, M["wood"], sides=1))
    parts.append(P.torus("pf_pegring", 0.04, 0.012, peg + Vector((0.045, 0, 0.27)), M["rope"], seg=(10, 3)))
    stones(parts, M, [(4.3, -0.15, 0.9), (4.66, 0.12, 0.7)], seed=9)
    a, b = Vector((0.05, 0, 3.0)), peg + Vector((0.04, 0, 0.27))
    SAG = 0.32

    def on_line(t):
        return a.lerp(b, t) - Vector((0, 0, SAG * 4 * t * (1 - t)))
    parts.append(P.rope("pf_line", P.sag(a, b, SAG, n=15), 0.011, M["rope"], sides=0, res=3))
    cols = ("sky", "white", "magenta", "leaf", "gold")
    n = 11
    L = (b - a).length
    for k in range(n):
        t0 = 0.06 + 0.78 * k / n
        t1 = t0 + 0.3 / L
        h = 0.36 + rnd.uniform(-0.02, 0.02)
        ph = rnd.uniform(0, TAU)

        def S(u, v, t0=t0, t1=t1, h=h, ph=ph):
            top = on_line(t0 + (t1 - t0) * u) - Vector((0, 0, 0.01))
            return top + Vector((0.03 * v * v, 0.04 * math.sin(u * 3 + ph) * v, -h * v))
        parts.append(PT.silk_sheet(f"pf_flag{k}", S, 3, 3, M["s_" + cols[k % len(cols)]], weight=lambda u, v: v ** 1.1))
    B = P.Batch()
    B.tuft((0.22, -0.2, 0.0), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    B.tuft((4.4, 0.24, 0.0), M, rnd, n=5, size=0.16, flowers=1)
    parts.append(B.to_obj("pf_bits"))
    ob = P.join(parts, "prayer_flags")
    return PT.finish(ob, dist=0.3, strength=0.5, seed=32)


# ---------------------------------------------------------------- banners (the standard kind: hung in front of the pole)
def standard(M, name, cloth, trim, emblem, fringe=False, border=False, pennant=None, seed=0):
    rnd = random.Random(2800 + seed)
    parts = []
    parts.append(P.rbox(name + "_foot", (0.5, 0.46, 0.18), (0, 0, 0.08), mat=M["marble"], bevel=0.05, seg=2, jitter=0.015, seed=seed))
    parts.append(P.rbox(name + "_foot2", (0.34, 0.32, 0.1), (0, 0, 0.21), mat=M["marble"], bevel=0.035, seg=1, jitter=0.01, seed=seed + 1))
    parts.append(P.tube(name + "_pole", [Vector((0, 0, 0.2)), Vector((0, 0, 2.0)), Vector((0, 0, 3.82))], 0.05, M["wood"], res=1,
                        bevel_res=2, taper=(1.15, 0.85)))
    parts.append(P.torus(name + "_collar", 0.055, 0.016, (0, 0, 0.36), M["gold"], seg=(12, 4)))
    parts.append(P.uvsphere(name + "_ball", 0.075, (12, 8), (0, 0, 3.88), mat=M["gold"]))
    parts.append(P.lathe(name + "_spike", [(0.0, 3.93), (0.035, 3.94), (0.0, 4.1)], seg=8, mat=M["gold"]))
    TOP, W, L, Y0 = 3.5, 0.86, 2.05, -0.085
    parts.append(P.rope(name + "_bar", [(-W / 2 - 0.09, 0, TOP), (W / 2 + 0.09, 0, TOP)], 0.026, M["gold"], sides=1))
    for x in (-W / 2 - 0.11, W / 2 + 0.11):
        parts.append(P.uvsphere(name + "_knob", 0.045, (10, 6), (x, 0, TOP), mat=M["gold"]))
    lash = [Vector((0.06 * math.cos(a), 0.06 * math.sin(a), TOP - 0.06 + 0.12 * a / (3 * TAU))) for a in [i * TAU / 6 for i in range(19)]]
    parts.append(P.tube(name + "_lash", lash, 0.012, M["rope"], res=1, bevel_res=0))
    # the cloth hangs from the bar on little rings, in front of the pole, swallowtailed
    for k in range(5):
        x = -W / 2 + 0.06 + (W - 0.12) * k / 4
        parts.append(P.torus(f"{name}_ring{k}", 0.04, 0.009, (x, Y0 * 0.5, TOP - 0.02), M["gold"], rot=(0, math.pi / 2, 0), seg=(10, 3)))

    def vmax(u):
        return 1 - 0.22 * max(0.0, 1 - abs(2 * u - 1)) ** 1.2

    def S(u, v):
        vv = v * vmax(u)
        x = (u - 0.5) * W * (1 - 0.05 * vv)
        y = Y0 - 0.035 * math.sin(vv * math.pi * 1.1) * (0.4 + vv) + 0.03 * math.sin(u * TAU + vv * 3.0) * vv
        z = TOP - 0.06 - L * vv
        return Vector((x, y, z))

    def Nrm(u, v):
        e = 1e-3
        du = S(min(u + e, 1), v) - S(max(u - e, 0), v)
        dv = S(u, min(v + e, 1)) - S(u, max(v - e, 0))
        n = du.cross(dv).normalized()
        return n if n.y < 0 else -n                  # the front (-Y) side

    def wt(u, v):
        return (v * vmax(u)) ** 1.15
    parts.append(PT.silk_sheet(name + "_cloth", S, 8, 14, M["s_" + cloth], weight=wt))

    def on(u, v, lift=0.006):
        return S(u, v) + Nrm(u, v) * lift

    def uv_of(x, d):
        """cloth (u, v) of a point given by its x and its drop below the bar."""
        u = 0.5 + x / W
        return u, d / (L * vmax(u))
    if emblem == "sun":
        cx, cz, R = 0.0, 0.62, 0.15

        def disc(a, b):
            ang = TAU * a
            u, v = uv_of(cx + math.cos(ang) * R * b, cz + math.sin(ang) * R * b)
            return on(u, v)
        parts.append(PT.silk_sheet(name + "_sun", disc, 16, 2, M["s_" + trim], weight=lambda a, b: wt(*uv_of(cx + math.cos(TAU * a) * R * b,
                                                                                                        cz + math.sin(TAU * a) * R * b))))
        for k in range(12):
            ang = TAU * k / 12
            r0, r1, hw = R + 0.035, R + 0.13 + 0.03 * (k % 2), 0.12

            def ray(a, b, ang=ang, r0=r0, r1=r1, hw=hw):
                r = r0 + (r1 - r0) * a
                da = hw * (1 - a) * (b - 0.5) * 2 * (r0 / r)
                u, v = uv_of(cx + math.cos(ang + da) * r, cz + math.sin(ang + da) * r)
                return on(u, v)
            parts.append(PT.silk_sheet(f"{name}_ray{k}", ray, 2, 1, M["s_" + trim],
                                       weight=lambda a, b, ang=ang, r0=r0, r1=r1: wt(*uv_of(cx + math.cos(ang) * (r0 + (r1 - r0) * a),
                                                                                       cz + math.sin(ang) * (r0 + (r1 - r0) * a)))))
    elif emblem == "star":
        cx, cz = 0.0, 0.66

        def star_pt(t):
            k = t * 10
            i = int(math.floor(k)) % 10
            f = k - math.floor(k)
            def corner(j):
                ang = math.pi / 2 + TAU * j / 10
                r = 0.21 if j % 2 == 0 else 0.085
                return Vector((math.cos(ang) * r, math.sin(ang) * r))
            return corner(i).lerp(corner((i + 1) % 10), f)

        def star(a, b):
            p = star_pt(a) * b
            u, v = uv_of(cx + p.x, cz - p.y)
            return on(u, v)
        parts.append(PT.silk_sheet(name + "_star", star, 10, 1, M["s_white"],
                                   weight=lambda a, b: wt(*uv_of(cx + (star_pt(a) * b).x, cz - (star_pt(a) * b).y))))
    if border:      # a gold border down both sides and along the swallowtail
        for side in (0, 1):
            def strip(a, b, side=side):
                u = (0.015 + 0.05 * b) if side == 0 else (0.985 - 0.05 * b)
                return on(u, 0.02 + 0.97 * a)
            parts.append(PT.silk_sheet(f"{name}_bs{side}", strip, 10, 1, M["s_" + trim],
                                       weight=lambda a, b, side=side: wt(0.04 if side == 0 else 0.96, 0.02 + 0.97 * a)))
        for half in (0, 1):
            def hem(a, b, half=half):
                u = (0.02 + 0.48 * a) if half == 0 else (0.5 + 0.48 * a)
                return on(u, 0.985 - 0.05 * b)
            parts.append(PT.silk_sheet(f"{name}_bh{half}", hem, 6, 1, M["s_" + trim],
                                       weight=lambda a, b, half=half: wt((0.02 + 0.48 * a) if half == 0 else (0.5 + 0.48 * a), 0.96)))
    if fringe:      # gold tassels along the swallowtail
        n = 14
        for k in range(n):
            u0 = 0.03 + 0.94 * k / n
            u1 = u0 + 0.94 / n * 0.75
            a, b = S(u0, 1.0), S(u1, 1.0)
            tip = (a + b) / 2 + Vector((0, -0.005, -0.1))
            parts.append(PT.tri_sheet(f"{name}_fr{k}", a + Vector((0, -0.004, 0.012)), b + Vector((0, -0.004, 0.012)), tip, M["s_" + trim],
                                      weight=lambda t: 1.0, n=1))
    # a sleeve over the bar's middle where the cloth wraps it
    parts.append(P.rope(name + "_sleeve", [(-W / 2 + 0.02, Y0 * 0.6, TOP - 0.05), (W / 2 - 0.02, Y0 * 0.6, TOP - 0.05)], 0.03,
                        M["p_" + cloth], sides=1))
    if pennant:
        def Q(u, v):
            h = 0.075 * (1 - u * 0.92)
            return Vector((0.045 + 0.52 * u, 0.04 * math.sin(u * 5.5) * u, 3.74 + (v - 0.5) * 2 * h - 0.05 * u * u))
        parts.append(PT.silk_sheet(name + "_pennant", Q, 6, 2, M["s_" + pennant], weight=lambda u, v: u))
    B = P.Batch()
    B.tuft((0.3, -0.24, 0.0), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    B.tuft((-0.3, 0.22, 0.0), M, rnd, n=5, size=0.17, flowers=1)
    parts.append(B.to_obj(name + "_tufts"))
    ob = P.join(parts, name)
    return PT.finish(ob, dist=0.3, strength=0.5, seed=33 + seed)


def build_banner_silk(M):
    return standard(M, "banner_silk", "magenta", "gold", "sun", fringe=True, seed=1)


def build_banner_sky(M):
    return standard(M, "banner_sky", "sky", "gold", "star", border=True, pennant="gold", seed=2)


# ---------------------------------------------------------------- chime post
def build_chime_post(M):
    rnd = random.Random(2901)
    parts = []
    parts.append(P.rbox("cp_foot", (0.42, 0.38, 0.16), (0, 0, 0.07), mat=M["marble"], bevel=0.04, seg=2, jitter=0.015, seed=5))
    path = [Vector((0, 0, 0.1)), Vector((0.01, 0, 1.2)), Vector((0.0, 0, 2.15)), Vector((0.07, 0, 2.48)), Vector((0.26, 0, 2.6)),
            Vector((0.44, 0, 2.52)), Vector((0.52, 0, 2.36)), Vector((0.5, 0, 2.28))]
    parts.append(P.tube("cp_post", P.catmull(path, 0.13), 0.05, M["wood"], res=1, bevel_res=1, taper=(1.15, 0.7)))
    for z in (0.55, 1.75):
        for j in range(3):
            parts.append(P.torus(f"cp_lash{z}{j}", 0.054, 0.012, (0.003, 0, z + j * 0.024), M["rope"], seg=(10, 3)))
    tip = Vector((0.5, 0, 2.24))
    parts.append(P.torus("cp_eye", 0.03, 0.009, tuple(tip + Vector((0, 0, 0.01))), M["gold"], rot=(math.pi / 2, 0, 0), seg=(10, 3)))
    PT.hub("chime_hub", tuple(tip - Vector((0, 0, 0.02))))
    # a little bird on the crook
    parts.append(P.bird(M, Vector((0.2, 0.0, 2.6)), math.radians(-30), s=0.75, name="cp_bird"))
    B = P.Batch()
    B.tuft((0.22, -0.18, 0.0), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    B.tuft((-0.2, 0.18, 0.0), M, rnd, n=5, size=0.16, flowers=1)
    parts.append(P.vine(B, [Vector((0.04, -0.05, 0.12)), Vector((0.06, -0.02, 0.6)), Vector((-0.05, -0.03, 1.0)),
                            Vector((0.05, -0.02, 1.4))], 0.018, M, rnd, step=0.15, away=lambda p: Vector((p.x, -0.6, 0.2)).normalized(),
                        leaf=(0.13, 0.08), flowers=((0.5, True), (0.9, False))))
    parts.append(B.to_obj("cp_bits"))
    ob = P.join(parts, "chime_post")
    return PT.finish(ob, dist=0.3, strength=0.5, seed=34)


def build_chime_post_chimes(M):
    rnd = random.Random(2951)
    parts = []
    RZ = -0.14
    parts.append(P.rope("cc_top", [(0, 0, 0.0), (0, 0, -0.05)], 0.006, M["rope"], sides=0))
    for k in range(3):
        a = TAU * k / 3
        parts.append(P.rope(f"cc_spoke{k}", [(0, 0, -0.05), (math.cos(a) * 0.12, math.sin(a) * 0.12, RZ)], 0.005, M["rope"], sides=0))
    parts.append(P.torus("cc_ring", 0.13, 0.022, (0, 0, RZ), M["p_wood"], seg=(18, 5)))
    lens = (0.42, 0.3, 0.38, 0.26, 0.34)
    for k, L in enumerate(lens):
        a = TAU * k / 5 + 0.3
        x, y = math.cos(a) * 0.12, math.sin(a) * 0.12
        top = RZ - 0.05 - rnd.uniform(0, 0.02)
        parts.append(P.rope(f"cc_s{k}", [(x, y, RZ - 0.01), (x, y, top)], 0.004, M["rope"], sides=0))
        ch = P.lathe(f"cc_tube{k}", [(0.0, top - 0.004), (0.019, top - 0.008), (0.022, top - 0.03), (0.022, top - L + 0.01),
                                    (0.017, top - L), (0.0, top - L)], seg=8, mat=M["gold"])
        ch.data.transform(Matrix.Translation((x, y, 0)))
        parts.append(ch)
    # the striker, a crystal drop and a silk tail on the centre string
    parts.append(P.rope("cc_mid", [(0, 0, -0.05), (0, 0, -0.7)], 0.005, M["rope"], sides=0))
    parts.append(P.lathe("cc_striker", [(0.0, -0.3), (0.06, -0.3), (0.065, -0.315), (0.06, -0.33), (0.0, -0.33)], seg=10, mat=M["p_wood"]))
    B = P.Batch()
    B.gem((0, 0, -0.6), (0, 0, 1), (1, 0, 0), 0.09, 0.045, 0.045, M["crystal"], sides=6)
    parts.append(B.to_obj("cc_gem"))

    def T(u, v):
        w = 0.065 * (1 - 0.3 * v)
        vv = v * (1 - 0.2 * max(0.0, 1 - abs(2 * u - 1)))
        return Vector(((u - 0.5) * w * 2 + 0.03 * vv * vv, 0.03 * math.sin(vv * 3.0) * vv, -0.71 - 0.3 * vv))
    parts.append(PT.silk_sheet("cc_tail", T, 2, 5, M["s_magenta"], weight=lambda u, v: 0.25 + 0.75 * v))
    ob = P.join(parts, "chime_post_chimes")
    return PT.finish(ob, dist=0.1, strength=0.4, ground=False, seed=35)


# ---------------------------------------------------------------- rope bridge
def build_rope_bridge(M):
    rnd = random.Random(3001)
    parts = []
    X, HW, SAG = 3.0, 0.5, 0.3

    def deck_z(x):
        return -SAG * (1 - (x / X) ** 2)
    # rope-wrapped posts at both ends
    tops = {}
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (X + 0.05), sy * (HW + 0.12)
            parts.append(P.log("rb_post", x, y, -0.6, 0.85, 0.08, M["wood"], seed=int(3 + sx + sy * 2), lean=(sx * 0.03, sy * 0.02)))
            tops[(sx, sy)] = Vector((x + sx * 0.03, y + sy * 0.02, 0.85))
            wrap = [Vector((x + 0.093 * math.cos(a), y + 0.093 * math.sin(a), 0.58 + 0.08 * a / (2 * TAU))) for a in
                    [k * TAU / 4 for k in range(9)]]
            parts.append(P.tube("rb_wrap", wrap, 0.018, M["rope"], res=1, bevel_res=0))
            parts.append(P.lathe("rb_cap", [(0.0, 0.86), (0.085, 0.86), (0.07, 0.92), (0.0, 0.95)], seg=8, mat=M["gold"]))
            parts[-1].data.transform(Matrix.Translation((x + sx * 0.03, y + sy * 0.02, 0)))
    # the planks, on two foot ropes, with small gaps
    n = 17
    w = 2 * X / n
    for k in range(n):
        xc = -X + w * (k + 0.5)
        z = deck_z(xc) - 0.035
        slope = math.atan2(deck_z(xc + 0.05) - deck_z(xc - 0.05), 0.1)
        L = 2 * HW + rnd.uniform(-0.05, 0.08)
        mat = M["wood_dark"] if k in (4, 11) else M["wood"]
        parts.append(P.rbox("rb_plank", (w - 0.06, L, 0.065), (xc, rnd.uniform(-0.03, 0.03), z),
                            rot=(rnd.uniform(-0.02, 0.02), -slope, rnd.uniform(-0.04, 0.04)), mat=mat, bevel=0.018, seg=1,
                            jitter=0.01, seed=k))
    for sy in (-1, 1):
        foot = [Vector((x, sy * (HW - 0.08), deck_z(x) - 0.075)) for x in [-X - 0.05 + (2 * X + 0.1) * t / 12 for t in range(13)]]
        parts.append(P.rope(f"rb_foot{sy}", foot, 0.02, M["rope"], sides=0, res=2))
        # the hand-rail, sagging less than the deck
        a, b = tops[(-1, sy)] - Vector((0, 0, 0.06)), tops[(1, sy)] - Vector((0, 0, 0.06))
        rail = P.sag(a, b, 0.2, n=13)
        parts.append(P.rope(f"rb_rail{sy}", rail, 0.024, M["rope"], sides=1, res=2))
        # ties from the rail down to the deck's edge
        for t in range(1, 12, 2):
            p = rail[t]
            parts.append(P.rope(f"rb_tie{sy}{t}", [p, Vector((p.x, sy * (HW - 0.06), deck_z(p.x) - 0.02))], 0.009, M["rope"], sides=0))
    ob = P.join(parts, "rope_bridge")
    return PT.finish(ob, dist=0.3, strength=0.55, ground=False, tint=0.12, tint_mats=("wood", "wood_dark"), seed=36)


# ---------------------------------------------------------------- dock odds and ends
def build_dock_crates(M):
    rnd = random.Random(3101)
    parts = []

    def crate(name, c, s, rz, mat="p_wood"):
        parts.append(P.rbox(name, (s, s, s * 0.9), (c[0], c[1], c[2] + s * 0.45), (0, 0, rz), M[mat], bevel=0.03, seg=1, jitter=0.012,
                            seed=len(parts)))
        R = Matrix.Translation((c[0], c[1], c[2] + s * 0.45)) @ Matrix.Rotation(rz, 4, 'Z')
        # an X brace and a band on the front and the side
        for f, (nx, ny) in enumerate(((0, -1), (1, 0))):
            for sgn in (1, -1):
                d = P.rbox(f"{name}_x{f}{sgn}", (s * 1.08, 0.025, 0.06), (0, 0, 0), (0, sgn * 0.73, 0), M["p_wood_dark"], bevel=0.01, seg=1)
                face = Matrix.Translation((nx * s * 0.51, ny * s * 0.51, 0)) @ Matrix.Rotation(math.atan2(ny, nx) + math.pi / 2, 4, 'Z')
                d.data.transform(R @ face)
                parts.append(d)
    crate("dc_a", (-0.25, 0.05, 0.0), 0.68, 0.12)
    crate("dc_b", (-0.28, 0.08, 0.612), 0.46, -0.35)
    crate("dc_c", (0.52, 0.32, 0.0), 0.5, 0.5)
    # a barrel with brass hoops
    bx, by = 0.55, -0.4
    parts.append(P.lathe("dc_barrel", [(0.0, 0.0), (0.2, 0.0), (0.24, 0.12), (0.26, 0.3), (0.24, 0.48), (0.2, 0.6), (0.0, 0.6)], seg=12,
                         mat=M["p_wood"]))
    parts[-1].data.transform(Matrix.Translation((bx, by, 0)))
    for z, r in ((0.1, 0.235), (0.5, 0.235), (0.3, 0.263)):
        parts.append(P.torus("dc_hoop", r, 0.016, (bx, by, z), M["brass"], seg=(12, 3)))
    # a sky-blue canvas thrown over crate c, tied with rope
    cx, cy, s = 0.52, 0.32, 0.5

    def drape(u, v):
        x, y = (u - 0.5) * 0.9, (v - 0.5) * 0.9
        ex = max(abs(x), abs(y))
        if ex < 0.26:
            z = 0.47
        else:   # over the edge and down the sides, flaring a little
            k = (ex - 0.26) / 0.19
            z = 0.47 - 0.42 * k
            f = (0.27 + 0.03 * k) / ex
            x, y = x * f, y * f
        z += 0.025 * math.sin(u * 17) * math.sin(v * 13) * (1 if ex > 0.26 else 0.3)
        return Vector((x, y, z))
    cv = P.sheet("dc_canvas", drape, 10, 10, M["p_sky"], 0.02)
    cv.data.transform(Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(0.5, 4, 'Z'))
    parts.append(cv)
    tie = P.tube("dc_cvtie", rounded_rect(0, 0, 0.3, 0.275, 0.275, 0.06, n=2), 0.014, M["rope"], res=1, bevel_res=0)
    tie.data.transform(Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(0.5, 4, 'Z'))
    parts.append(tie)
    # a magenta sack slumped against it, a coil of rope
    parts.append(P.uvsphere("dc_sack", 1.0, (12, 8), (0.05, -0.55, 0.2), scale=(0.2, 0.17, 0.22), mat=M["p_magenta"]))
    parts.append(P.lathe("dc_neck", [(0.0, 0.38), (0.07, 0.38), (0.05, 0.45), (0.08, 0.5), (0.0, 0.51)], seg=8, mat=M["p_magenta"]))
    parts[-1].data.transform(Matrix.Translation((0.05, -0.55, 0)))
    parts.append(P.torus("dc_sacktie", 0.055, 0.013, (0.05, -0.55, 0.41), M["rope"], seg=(10, 3)))
    coil = []
    for k in range(24):
        a = TAU * k / 10
        coil.append(Vector((-0.75 + 0.18 * math.cos(a), -0.42 + 0.18 * math.sin(a), 0.025 + 0.024 * k / 10)))
    parts.append(P.tube("dc_coil", coil, 0.025, M["rope"], res=1, bevel_res=0))
    # a little lantern on top of the stack
    B = P.Batch()
    lantern(parts, B, M, (-0.32, 0.05, 1.21), s=1.0, frame="brass", name="dc_lan")
    stones(parts, M, [(0.15, 0.62, 0.8)], seed=12)
    B.tuft((-0.75, 0.3, 0.0), M, rnd, n=6, size=0.18, flowers=1, peach=True)
    parts.append(B.to_obj("dc_bits"))
    ob = P.join(parts, "dock_crates")
    return PT.finish(ob, dist=0.3, strength=0.55, tint=0.1, tint_mats=("wood",), seed=37)


def build_dock_lamp_post(M):
    rnd = random.Random(3201)
    parts = []
    parts.append(P.log("dl_post", 0.0, 0.0, 0.0, 2.3, 0.095, M["wood"], seed=7, lean=(0.02, 0.0)))
    parts.append(P.lathe("dl_cap", [(0.0, 2.3), (0.11, 2.3), (0.115, 2.34), (0.07, 2.42), (0.0, 2.45)], seg=10, mat=M["gold"]))
    parts[-1].data.transform(Matrix.Translation((0.02, 0, 0)))
    parts.append(P.torus("dl_moor", 0.09, 0.018, (0.0, -0.12, 0.72), M["gold"], rot=(math.pi / 2, 0, 0), seg=(14, 4)))
    wrap = [Vector((0.105 * math.cos(a), 0.105 * math.sin(a), 1.1 + 0.08 * a / (2 * TAU))) for a in [k * TAU / 4 for k in range(9)]]
    parts.append(P.tube("dl_wrap", wrap, 0.02, M["rope"], res=1, bevel_res=0))
    # the arm and its brace
    parts.append(P.rbox("dl_arm", (0.72, 0.08, 0.1), (0.36, 0, 2.12), mat=M["p_wood"], bevel=0.02, seg=1, jitter=0.006, seed=2))
    parts.append(P.rope("dl_brace", [(0.07, 0, 1.75), (0.36, 0, 2.08)], 0.028, M["p_wood"], sides=0))
    parts.append(P.uvsphere("dl_armknob", 0.04, (8, 5), (0.73, 0, 2.12), mat=M["gold"]))
    # the lantern hanging off its end
    B = P.Batch()
    lan = lantern(parts, B, M, (0.62, 0, 1.73), s=1.25, frame="gold", name="dl_lan")
    parts.append(P.rope("dl_chain", [Vector((0.62, 0, 2.07)), lan + Vector((0, 0, 0.26))], 0.008, M["rope"], sides=0))
    stones(parts, M, [(0.2, -0.2, 1.0), (-0.18, 0.16, 0.8)], seed=14)
    B.tuft((-0.16, -0.2, 0.0), M, rnd, n=6, size=0.18, flowers=2, peach=True)
    parts.append(B.to_obj("dl_bits"))
    ob = P.join(parts, "dock_lamp_post")
    return PT.finish(ob, dist=0.3, strength=0.5, seed=38)


PARTS = [
    ("pennant_string", build_pennant_string),
    ("balloon", build_balloon),
    ("balloon_small", build_balloon_small),
    ("balloon_tether", build_balloon_tether),
    ("kite_diamond", build_kite_diamond),
    ("kite_box", build_kite_box),
    ("airship", build_airship),
    ("airship_prop", build_airship_prop),
    ("turbine", build_turbine),
    ("turbine_rotor", build_turbine_rotor),
    ("weather_vane", build_weather_vane),
    ("weather_vane_arrow", build_weather_vane_arrow),
    ("prayer_flags", build_prayer_flags),
    ("banner_silk", build_banner_silk),
    ("banner_sky", build_banner_sky),
    ("chime_post", build_chime_post),
    ("chime_post_chimes", build_chime_post_chimes),
    ("rope_bridge", build_rope_bridge),
    ("dock_crates", build_dock_crates),
    ("dock_lamp_post", build_dock_lamp_post),
]
LIFT = {"kite_diamond": 4.4, "kite_box": 4.4, "airship": 2.1, "airship_prop": 0.7, "turbine_rotor": 1.7, "weather_vane_arrow": 0.4,
        "chime_post_chimes": 1.1, "rope_bridge": 0.65}
CAM = {"pennant_string": (0.4, -1.8, 0.6), "kite_diamond": (0.9, 1.6, 0.2), "kite_box": (0.9, 1.6, 0.2), "airship": (0.6, -1.8, 0.45),
       "turbine_rotor": (0.4, -1.8, 0.4), "prayer_flags": (0.3, -1.8, 0.55), "rope_bridge": (0.5, -1.8, 0.8),
       "airship_prop": (1.2, -1.2, 0.4), "weather_vane_arrow": (0.3, -1.8, 0.6)}
