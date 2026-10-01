"""Gate E additions to the Cloud Sea kit (built by props_cloud.py into assets/cloud.glb), for the Kite skill.

  updraft_vent   a low round sandstone vent (~1.7 wide, ~0.24 tall) where an updraft starts: a marble rim
                 with six glowing wind-swirl runes, a brass turbine grille sunk in its throat, leaves and a
                 flower at its foot. Marker empty `vent_hub` (glTF y = 0.24) = the centre of the throat,
                 where the updraft column starts.
  kite_post      a marker pole for updraft paths (~2.3 tall): a stone footing, a crooked wooden pole with
                 rope lashings and a glowing rune diamond, blue and orange streamers on a crossbar, a little
                 brass bell, and a small felt kite flying from the top on a short string.
Pivots at the base centre, fronts face -Y (glTF +Z). Materials are the cloud kit's (rune = emissive).
"""
import math
import random
import bpy
from mathutils import Vector, Matrix, noise

TAU = 2 * math.pi
P = None          # the props_cloud module (passed in by register())
HUBS = {}


def register(mod):
    global P
    P = mod
    names = [n for n, _ in P.PARTS]
    for n, fn in (("updraft_vent", build_updraft_vent), ("kite_post", build_kite_post)):
        if n not in names:
            P.PARTS.append((n, fn))
    P.LIFT.setdefault("updraft_vent", 0.0)
    P.CAM.setdefault("updraft_vent", (0.6, -1.4, 1.1))


def build_updraft_vent(M):
    rnd = random.Random(1201)
    parts = []
    nb = 12
    jit = [random.Random(k * 3 + 1).uniform(-0.012, 0.012) for k in range(nb)]

    def blocks(rr, zz, phi):
        u = (phi / TAU * nb) % nb
        k = int(u)
        fr = u - k
        groove = 1 - 0.022 * (1 - P.smoothstep(0.0, 0.12, min(fr, 1 - fr)))
        return rr * groove + jit[k] * (1 if rr > 0.6 else 0.3), zz + (jit[k] * 0.5 if zz > 0.15 else 0.0)
    parts.append(P.lathe("uv_ring", [(0.44, 0.02), (0.44, 0.0), (0.84, 0.0), (0.88, 0.05), (0.865, 0.15), (0.82, 0.19), (0.62, 0.19),
                                     (0.6, 0.17), (0.46, 0.17), (0.44, 0.12)], seg=48, mat=M["sandstone"], radial_fn=blocks))
    # the marble rim (a raised lip round the throat)
    nl = 16

    def lip_blocks(rr, zz, phi):
        u = (phi / TAU * nl) % nl
        fr = u - int(u)
        return rr, zz - 0.012 * (1 - P.smoothstep(0.0, 0.08, min(fr, 1 - fr))) * (zz > 0.2)
    parts.append(P.lathe("uv_lip", [(0.44, 0.15), (0.45, 0.2), (0.48, 0.228), (0.56, 0.232), (0.6, 0.215), (0.61, 0.17)], seg=64,
                         mat=M["marble"], radial_fn=lip_blocks))
    parts.append(P.lathe("uv_throat", [(0.0, 0.03), (0.45, 0.03), (0.47, 0.06), (0.47, 0.16), (0.45, 0.17)], seg=32, mat=M["marble"]))
    # the turbine grille: a brass hub and eight swept vanes
    parts.append(P.lathe("uv_hub", [(0.0, 0.16), (0.06, 0.155), (0.085, 0.13), (0.085, 0.06), (0.0, 0.06)], seg=14, mat=M["brass"]))
    for k in range(8):
        a = TAU * k / 8
        pts = []
        for t in range(5):
            u = t / 4
            ang = a + 0.6 * u
            r = 0.08 + 0.37 * u
            pts.append(Vector((math.cos(ang) * r, math.sin(ang) * r, 0.11 + 0.01 * math.sin(u * math.pi))))
        vane = P.tube(f"uv_vane{k}", pts, 0.022, M["brass"], res=1, bevel_res=1)
        for v in vane.data.vertices:      # flatten into a blade, pitched like a fan
            c = Vector((v.co.x, v.co.y, 0))
            ang = math.atan2(c.y, c.x)
            tan = Vector((-math.sin(ang), math.cos(ang), 0))
            off = v.co - Vector((v.co.x, v.co.y, 0.11))
            d = off.dot(tan)
            v.co.z = 0.11 + (v.co.z - 0.11) * 0.25 + d * 0.6
        parts.append(vane)
    parts.append(P.torus("uv_band", 0.455, 0.018, (0, 0, 0.11), M["brass"], seg=(32, 4)))
    # six glowing wind-swirl runes on the rim
    B = P.Batch()
    for k in range(6):
        a = TAU * k / 6 + TAU / 12
        rad = Vector((math.cos(a), math.sin(a), 0))
        tan = Vector((-math.sin(a), math.cos(a), 0))
        c = rad * 0.72 + Vector((0, 0, 0.192))
        sp = []
        for j in range(9):
            t = j / 8
            th = t * 1.7 * math.pi
            r = 0.014 + 0.065 * t
            sp.append(c + (tan * math.cos(th) + rad * math.sin(th)) * r)
        swirl = P.tube(f"uv_rune{k}", sp, 0.014, M["rune"], res=1, bevel_res=0, taper=(0.7, 1.0))
        for v in swirl.data.vertices:
            v.co.z = 0.19 + (v.co.z - 0.192) * 0.4 + 0.004
        parts.append(swirl)
        B.gem(c - tan * 0.075 + Vector((0, 0, 0.002)), (0, 0, 1), rad, 0.008, 0.016, 0.016, M["rune"])
    B.tuft((math.cos(-1.2) * 0.9, math.sin(-1.2) * 0.9, 0.0), M, rnd, n=6, size=0.2, flowers=2)
    B.tuft((math.cos(2.3) * 0.92, math.sin(2.3) * 0.92, 0.0), M, rnd, n=5, size=0.16, flowers=1, peach=True)
    parts.append(B.to_obj("uv_bits"))
    ob = P.join(parts, "updraft_vent")
    HUBS["vent_hub"] = Vector((0, 0, 0.24))
    return P.finish(ob, dist=0.3, strength=0.55, tint=0.1, tint_mats=("sandstone",), seed=12)


def build_kite_post(M):
    import props_items as PI
    rnd = random.Random(1301)
    parts = []
    # stone footing
    for k, (x, y, sx, sy, sz, rz) in enumerate([(0.0, 0.0, 0.42, 0.38, 0.16, 0.2), (0.02, 0.01, 0.3, 0.28, 0.12, -0.5)]):
        parts.append(P.rbox(f"kp_st{k}", (sx, sy, sz), (x, y, 0.08 + k * 0.12), (0, 0, rz), M["sandstone"], bevel=0.04, jitter=0.02, seed=k))
    # the pole, a touch crooked
    pts = [Vector((0, 0, 0.15)), Vector((0.02, -0.01, 0.8)), Vector((-0.01, 0.01, 1.4)), Vector((0.01, 0.0, 2.0))]
    parts.append(P.tube("kp_pole", P.catmull(pts, 0.25), 0.04, M["wood"], res=1, bevel_res=1, taper=(1.0, 0.75)))
    parts.append(P.uvsphere("kp_knob", 0.05, (10, 6), (0.01, 0.0, 2.03), mat=M["brass"]))
    for z in (0.42, 1.55):
        for j in range(3):
            parts.append(P.torus(f"kp_lash{z}{j}", 0.043, 0.012, (0.01, 0, z + j * 0.024), M["rope"], seg=(12, 4)))
    # a glowing rune diamond on the front of the pole
    B = P.Batch()
    B.gem((0.012, -0.045, 1.05), (0, 0, 1), (1, 0, 0), 0.075, 0.045, 0.012, M["rune"])
    B.gem((0.012, 0.045, 1.05), (0, 0, 1), (1, 0, 0), 0.075, 0.045, 0.012, M["rune"])
    parts.append(B.to_obj("kp_bits"))
    # the crossbar with two streamers flying out to +X
    parts.append(P.tube("kp_bar", [Vector((-0.2, 0, 1.72)), Vector((0.24, 0, 1.72))], 0.022, M["wood_dark"], res=1, bevel_res=1))
    for k, (x, mat, L) in enumerate(((0.2, "cloth_blue", 0.62), (-0.16, "cloth_orange", 0.5))):
        def S(u, v, x=x, L=L, k=k):
            w = 0.075 * (1 - 0.55 * u)
            return Vector((x + 0.015 + u * L, 0.05 * math.sin(u * 5 + k) * u, 1.715 - v * w - 0.06 * u - 0.03 * k * u + 0.03 * math.sin(u * 4 + k) * u))
        parts.append(P.sheet(f"kp_streamer{k}", S, 8, 2, M[mat], 0.008))
    # the little bell under the bar
    parts.append(P.rope("kp_bstr", [(-0.12, 0, 1.7), (-0.12, 0, 1.6)], 0.005, M["rope"], sides=0))
    parts.append(P.lathe("kp_bell", [(0.0, 1.6), (0.02, 1.598), (0.034, 1.58), (0.042, 1.54), (0.052, 1.515), (0.045, 1.51), (0.0, 1.512)],
                         seg=12, mat=M["brass"]))
    # a small kite flying from the top on a short string
    mats = dict(panel_a=M["cloth_orange"], panel_b=M["cloth_cream"], patch=M["cloth_blue"], hem=M["cloth_cream"], spar=M["wood_dark"],
                tail_a=M["cloth_blue"], tail_b=M["cloth_orange"], string=M["rope"])
    k, bot, bridle = PI.kite_shape("kp_kite", None, mats, 0.6)
    R = Matrix.Translation((0.42, -0.05, 2.28)) @ Matrix.Rotation(math.radians(-20), 4, 'Z') @ Matrix.Rotation(math.radians(-30), 4, 'X') @ \
        Matrix.Rotation(math.radians(-25), 4, 'Y')
    k.data.transform(R)
    parts.append(k)
    a = Vector((0.03, 0.0, 2.04))
    b = R @ bridle
    parts.append(P.rope("kp_string", [a, a.lerp(b, 0.5) + Vector((0, 0, -0.06)), b], 0.004, M["rope"], sides=0, res=4))
    parts.append(PI.kite_tail("kp_tail", R @ bot, mats, 0.6, sway=(0.1, 0.05), length=0.4, bows=3))
    ob = P.join(parts, "kite_post")
    return P.finish(ob, dist=0.3, strength=0.55, tint=0.08, tint_mats=("sandstone", "wood"), seed=13)


def hub_objects():
    out = []
    for name, loc in HUBS.items():
        e = bpy.data.objects.new(name, None)
        e.location = loc
        P.link(e)
        out.append(e)
        print("HUB", name, "glTF %.3f %.3f %.3f" % (loc.x, loc.z, -loc.y))
    return out
