"""Gate E additions to the Mushroom Forest kit (built by props_mushroom.py into assets/mushroom.glb):
mushroom villages.

  mushroom_house_a       ~2.7 tall: a cottage in a fat stem under a red spotted cap, round door, two round
                         windows, a crooked chimney, a paper lantern by the door
  mushroom_house_b       ~3.4 tall: a slim two-storey house under a teal bell cap with glowing gills, a little
                         balcony with a rail, windows on both floors
  mushroom_house_c       ~2.3 tall: a squat wide house under a magenta cap with a small teal-capped annex
  mushroom_house_*_window  each house's glowing glass (round windows and its lantern), its own part with the
                         same pivot as the house: place both at the same transform. Material window_glow.
  lantern_string_frame   the existing lantern_string without its glowing paper (posts, rope, caps, tassels)
  lantern_string_bulbs   the lanterns' glowing paper alone (materials glow, glow_rose), same pivot
  lantern_string_a_hub / lantern_string_b_hub   empties where the rope meets the left / right post
                         (lantern_string itself is unchanged: frame + bulbs in one part)
  glow_fence             a 2.0-long fence section along X (x = -1 .. 1): mushroom-stem posts with glowing
                         teal caps, a woven rail, little glowing bulbs; moss at the feet
Pivots at the base centre on the ground, fronts (doors) face -Y (glTF +Z).
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector, Matrix, noise

TAU = 2 * math.pi
P = None
HUBS = {}
E_PARTS = ["mushroom_house_a", "mushroom_house_a_window", "mushroom_house_b", "mushroom_house_b_window", "mushroom_house_c",
           "mushroom_house_c_window", "lantern_string_frame", "lantern_string_bulbs", "glow_fence"]


def materials(M):
    M["window_glow"] = P.pbr("window_glow", P.srgb('#ffc04a'), rough=0.4, emissive=(1.0, 0.62, 0.2))


def split_by_material(ob, names, new_name):
    """move the faces whose material is in `names` into a new object (same transform); drop unused slots."""
    me2 = ob.data.copy()
    me2.name = new_name
    bm = bmesh.new()
    bm.from_mesh(me2)
    keep = {i for i, m in enumerate(me2.materials) if m and m.name in names}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in keep], context='FACES')
    bm.to_mesh(me2)
    bm.free()
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in keep], context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    for me in (ob.data, me2):
        used = {p.material_index for p in me.polygons}
        for i in sorted(range(len(me.materials)), reverse=True):
            if i not in used:
                me.materials.pop(index=i)
    out = bpy.data.objects.new(new_name, me2)
    P.link(out)
    return out


def glow_white(ob):
    P.set_point_colors(ob, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    return ob


def window(name, r, M4, M):
    """a round window facing -Y at the origin, moved by M4: wooden frame, cross mullions, sill (house part)
    and the glowing glass disc (window part, material window_glow)."""
    H = P.H
    parts = [H.torus(name + "_f", r + 0.01, r * 0.2, (0, -0.02, 0), M["wood"], rot=(math.pi / 2, 0, 0), seg=(14, 4)),
             H.box(name + "_m1", (2 * r, 0.03, r * 0.12), (0, -0.03, 0), M["wood_dark"]),
             H.box(name + "_m2", (r * 0.12, 0.03, 2 * r), (0, -0.03, 0), M["wood_dark"]),
             H.box(name + "_s", (r * 1.5, r * 0.45, r * 0.16), (0, -r * 0.2, -r * 1.12), M["wood"], bevel=0.01)]
    glass = H.cyl(name + "_g", r, 0.03, (0, 0, 0), M["window_glow"], seg=14, rot=(math.pi / 2, 0, 0))
    for o in parts + [glass]:
        o.data.transform(M4)
    return parts, glass


def walls(name, prof, M, seed, target=640):
    def wob(i, r, z, phi):
        return r * (1 + 0.03 * math.sin(3 * phi + seed) + 0.02 * math.sin(5 * phi + z * 2)), z
    w = P.lathe_m(name, prof, 36, [M["stem"]], radial_fn=wob)
    w = P.soften(w, voxel=0.04, smooth_iters=3, target_faces=target)
    top = max(v.co.z for v in w.data.vertices)
    for v in w.data.vertices:
        c = v.co
        if 0.05 < c.z < top - 0.3:
            v.co += v.normal * (0.01 * math.cos(math.atan2(c.y, c.x) * 22 + noise.noise(c * 2) * 1.5) + noise.noise(c * 1.5 + Vector((seed, 0, 0))) * 0.02)
        if v.co.z < 0:
            v.co.z = 0.0
    w.data.materials.append(M["stem"])
    return w


def plinth(name, r, M, seed):
    nb = 11
    jit = [random.Random(seed * 13 + k).uniform(-0.03, 0.03) for k in range(nb)]

    def cob(i, rr, z, phi):
        u = (phi / TAU * nb) % nb
        k = int(u)
        f = u - k
        g = 1 - 0.08 * (1 - P.smoothstep(0.0, 0.3, min(f, 1 - f)))
        return rr * g + jit[k] * (1 if i in (1, 2, 3) else 0.3), z + (jit[k] * 0.6 if i == 3 else 0)
    return P.lathe_m(name, [(r - 0.04, 0.0), (r + 0.1, 0.0), (r + 0.14, 0.1), (r + 0.1, 0.2), (r - 0.02, 0.25)], nb * 3, [M["stone"]], radial_fn=cob)


def cap(name, prof, capm, underm, M, tilt=(0.0, 0.0), z0=0.0, seed=0):
    def crf(i, r, z, phi):
        R = prof[min(4, len(prof) - 1)][0]
        k = 1 + (0.04 * math.sin(3 * phi + seed) + 0.025 * math.sin(5 * phi + 0.2)) * (r / max(R, 1e-3))
        zz = z + (r / max(R, 1e-3)) ** 2 * (0.06 * math.sin(phi + 0.6 + seed))
        return r * k, zz
    n = len(prof)
    band = [0] * (n - 5) + [1] * 4
    c = P.lathe_m(name, prof, 28, [capm, underm], band=band, radial_fn=crf)
    c.data.transform(Matrix.Translation((0, 0, z0)) @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y'))
    return c


def finish_house(name, parts, glows, M):
    ob = P.join(parts, name)
    P.finish(ob, dist=0.6, strength=0.7)
    win = P.join(glows, name + "_window")
    glow_white(win)
    # the lantern's paper (material glow) moves to the window part too
    lit = split_by_material(ob, {"glow"}, "_lit")
    if len(lit.data.polygons):
        glow_white(lit)
        win = P.join([win, lit], name + "_window")
    else:
        bpy.data.objects.remove(lit)
    return ob, win


def door_and_windows(w, M, name, door, wins, parts, glows):
    door_r, door_z, door_a = door
    d = P.wall_dir(door_a)
    dc, _ = P.surface_hit(w, Vector((0, 0, door_z)) + d * 6, -d)
    P.press(w, dc, d, door_r + 0.05, depth=0.08, soft=0.08)
    parts.append(P.round_door(f"{name}_door", door_r, Matrix.Translation(dc - d * 0.07) @ P.orient(-d, Vector((0, 1, 0))), M["wood"],
                              M["wood_dark"], M["iron"], planks=3))
    for k, (ang, z, r) in enumerate(wins):
        dd = P.wall_dir(ang)
        wc, _ = P.surface_hit(w, Vector((0, 0, z)) + dd * 6, -dd)
        P.press(w, wc, dd, r + 0.035, depth=0.06, soft=0.07)
        fr, gl = window(f"{name}_w{k}", r, Matrix.Translation(wc - dd * 0.045) @ P.orient(-dd, Vector((0, 1, 0))), M)
        parts += fr
        glows.append(gl)
    return dc, d


def chimney(name, cap_ob, x, y, M, n=3):
    cb = P.bvh_of(cap_ob)
    hit = cb.ray_cast(Vector((x, y, 9)), Vector((0, 0, -1)))
    base = hit[0]
    out = []
    z = base.z - 0.15
    for k in range(n):
        s_ = 0.22 - k * 0.012
        out.append(P.blob(f"{name}_ch{k}", (base.x + 0.02 * math.sin(k * 1.7) + k * 0.012, base.y, z), (s_ / 2 * 1.15, s_ / 2 * 1.1, 0.09),
                          M["stone"], seg=(9, 5), lumpy=0.12, seed=k + 3))
        z += 0.15
    top = Vector((base.x + 0.05, base.y, z - 0.02))
    out.append(P.H.cyl(f"{name}_pot", 0.09, 0.16, tuple(top), M["wood_dark"], seg=9, r2=0.075))
    return out


def kids(name, specs, M):
    out = []
    for k, (ang, dist, h, cr, mat) in enumerate(specs):
        d = P.wall_dir(ang)
        gm = M["gills_teal"] if mat == "cap_teal" else M["gills_glow"]
        o = P.small_mushroom(f"{name}_kid{k}", h, cr, M[mat], gm, M["stem"], lean=(-d.y * 0.25, d.x * 0.25), seg=8, seed=k + 5,
                             spots=(2, M["cap_spots"]))
        o.data.transform(Matrix.Translation(d * dist))
        out.append(o)
    return out


def build_house_a(M):
    name = "mushroom_house_a"
    w = walls(name + "_walls", [(0, 0), (0.8, 0), (0.83, 0.1), (0.82, 0.5), (0.78, 1.0), (0.72, 1.45), (0.66, 1.75), (0, 1.75)], M, 1)
    parts, glows = [w], []
    dc, d = door_and_windows(w, M, name, (0.36, 0.52, 0.0), [(-1.1, 0.9, 0.2), (1.25, 1.0, 0.18)], parts, glows)
    parts.append(plinth(name + "_pl", 0.8, M, 1))
    parts.append(P.blob(name + "_step", (0.0, dc.y - 0.26, 0.05), (0.38, 0.2, 0.08), M["stone"], seg=(10, 5), lumpy=0.12, seed=2))
    c = cap(name + "_cap", [(0, 1.08), (0.4, 1.05), (0.78, 0.94), (1.08, 0.74), (1.26, 0.5), (1.31, 0.33), (1.27, 0.22), (1.1, 0.2),
                            (0.75, 0.3), (0.0, 0.38)], M["cap_red"], M["stem"], M, tilt=(math.radians(-3), math.radians(-4)), z0=1.6, seed=1)
    parts.append(c)
    parts += P.scatter_spots(c, name + "_spot", 8, (0.09, 0.18), M["cap_spots"], 21, 2.25, (0, 0, 1.75), seg=(8, 3))
    parts += chimney(name, c, 0.5, 0.45, M)
    lp = P.bvh_of(c).ray_cast(Vector((0.62, -1.05, 1.0)), Vector((0, 0, 1)))[0]
    if lp:
        parts.append(P.paper_lantern(name + "_lan", lp, 0.3, 0.3, M))
    parts += kids(name, [(-0.7, 1.0, 0.36, 0.14, "cap_teal"), (0.9, 0.95, 0.24, 0.1, "cap_magenta")], M)
    P.dbg(parts)
    return finish_house(name, parts, glows, M)


def build_house_b(M):
    name = "mushroom_house_b"
    w = walls(name + "_walls", [(0, 0), (0.62, 0), (0.65, 0.1), (0.62, 0.6), (0.58, 1.3), (0.56, 1.9), (0.52, 2.45), (0, 2.45)], M, 2, target=720)
    parts, glows = [w], []
    dc, d = door_and_windows(w, M, name, (0.32, 0.48, 0.15), [(-1.0, 0.85, 0.16), (0.3, 1.75, 0.17), (2.0, 1.8, 0.15), (-2.2, 1.0, 0.15)], parts, glows)
    parts.append(plinth(name + "_pl", 0.62, M, 2))
    parts.append(P.blob(name + "_step", (0.08, dc.y - 0.24, 0.05), (0.32, 0.18, 0.07), M["stone"], seg=(10, 5), lumpy=0.12, seed=4))
    # a balcony round the back half at the second floor: planks, posts and a rope rail
    zb = 1.42
    for k in range(9):
        a = math.radians(30 + 120 * k / 8)
        dd = Vector((math.cos(a), math.sin(a), 0))
        parts.append(P.H.box(f"{name}_pk{k}", (0.32, 0.12, 0.04), tuple(dd * 0.72 + Vector((0, 0, zb))), M["wood"], rot=(0, 0, a)))
    for k in range(5):
        a = math.radians(30 + 120 * k / 4)
        dd = Vector((math.cos(a), math.sin(a), 0))
        parts.append(P.H.cyl(f"{name}_po{k}", 0.025, 0.3, tuple(dd * 0.85 + Vector((0, 0, zb + 0.16))), M["wood_dark"], seg=6))
    rail = [Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0)) * 0.85 + Vector((0, 0, zb + 0.3)) for a in range(30, 151, 10)]
    parts.append(P.sweep(name + "_rail", rail, 0.02, M["rope"], sides=5))
    c = cap(name + "_cap", [(0, 1.15), (0.3, 1.12), (0.6, 1.0), (0.85, 0.75), (1.0, 0.42), (1.05, 0.2), (1.0, 0.1), (0.82, 0.12),
                            (0.55, 0.22), (0.0, 0.3)], M["cap_teal"], M["gills_teal"], M, tilt=(math.radians(4), math.radians(3)), z0=2.25, seed=2)
    parts.append(c)
    parts += P.scatter_spots(c, name + "_spot", 7, (0.07, 0.13), M["cap_spots"], 22, 2.6, (0, 0, 2.4), seg=(8, 3))
    parts += kids(name, [(-0.9, 0.8, 0.3, 0.12, "cap_magenta"), (2.6, 0.75, 0.42, 0.16, "cap_teal")], M)
    P.dbg(parts)
    return finish_house(name, parts, glows, M)


def build_house_c(M):
    name = "mushroom_house_c"
    w = walls(name + "_walls", [(0, 0), (0.92, 0), (0.95, 0.08), (0.93, 0.4), (0.88, 0.8), (0.82, 1.15), (0, 1.15)], M, 3)
    parts, glows = [w], []
    dc, d = door_and_windows(w, M, name, (0.33, 0.45, -0.2), [(0.75, 0.68, 0.18), (-1.4, 0.7, 0.17), (2.6, 0.7, 0.16)], parts, glows)
    parts.append(plinth(name + "_pl", 0.92, M, 3))
    c = cap(name + "_cap", [(0, 0.78), (0.5, 0.75), (0.95, 0.62), (1.3, 0.42), (1.48, 0.24), (1.52, 0.12), (1.45, 0.05), (1.2, 0.08),
                            (0.8, 0.15), (0.0, 0.22)], M["cap_magenta"], M["gills_glow"], M, tilt=(math.radians(-2), math.radians(5)), z0=1.05, seed=3)
    parts.append(c)
    parts += P.scatter_spots(c, name + "_spot", 8, (0.1, 0.18), M["cap_spots"], 23, 1.5, (0, 0, 1.15), seg=(8, 3))
    # the annex: a little teal-capped room on her right side, a window of its own
    ax = Vector((-1.05, 0.25, 0))
    wa = walls(name + "_annex", [(0, 0), (0.45, 0), (0.47, 0.06), (0.44, 0.4), (0.4, 0.7), (0, 0.7)], M, 4, target=360)
    wa.data.transform(Matrix.Translation(ax))
    parts.append(wa)
    dd = P.wall_dir(-1.2)
    wc, _ = P.surface_hit(wa, ax + Vector((0, 0, 0.38)) + dd * 6, -dd)
    fr, gl = window(f"{name}_wa", 0.12, Matrix.Translation(wc - dd * 0.04) @ P.orient(-dd, Vector((0, 1, 0))), M)
    parts += fr
    glows.append(gl)
    ca = cap(name + "_acap", [(0, 0.42), (0.25, 0.4), (0.48, 0.3), (0.62, 0.16), (0.66, 0.07), (0.62, 0.02), (0.5, 0.04), (0.3, 0.08),
                              (0.0, 0.12)], M["cap_teal"], M["gills_teal"], M, tilt=(0.0, math.radians(-10)), z0=0.62, seed=4)
    ca.data.transform(Matrix.Translation(ax))
    parts.append(ca)
    parts += chimney(name, c, 0.55, 0.5, M, n=2)
    parts += kids(name, [(0.95, 1.15, 0.3, 0.12, "cap_teal"), (2.0, 1.1, 0.22, 0.09, "cap_magenta")], M)
    P.dbg(parts)
    return finish_house(name, parts, glows, M)


# ---------------------------------------------------------------- lantern string split, glow fence
def build_lantern_string_split(M):
    ob = P.lantern_string(M)            # (records the rope ends in P.LS_ENDS)
    ob.name = "lantern_string_frame"
    ob.data.name = "lantern_string_frame"
    bulbs = split_by_material(ob, {"glow", "glow_rose"}, "lantern_string_bulbs")
    glow_white(bulbs)
    a, b = P.LS_ENDS["a"], P.LS_ENDS["b"]
    HUBS["lantern_string_a_hub"] = a
    HUBS["lantern_string_b_hub"] = b
    return ob, bulbs


def build_glow_fence(M):
    rnd = random.Random(1501)
    parts = []
    xs = [-0.96, -0.32, 0.32, 0.96]
    tops = []
    for k, x in enumerate(xs):
        h = 0.62 + 0.08 * math.sin(k * 2.1) + (0.1 if k in (0, 3) else 0.0)
        y = 0.04 * math.sin(k * 1.3)
        stem = P.lathe_m(f"gf_post{k}", [(0, 0), (0.09, 0), (0.085, 0.08), (0.065, h * 0.5), (0.06, h), (0, h)], 9, [M["stem"]])
        stem.data.transform(Matrix.Translation((x, y, 0)))
        parts.append(stem)
        cr = 0.15 if k in (0, 3) else 0.12
        c = P.small_mushroom(f"gf_cap{k}", 0.02, cr, M["cap_teal"], M["gills_teal"], M["stem"], seg=10, seed=k, spots=(3, M["cap_spots"]))
        c.data.transform(Matrix.Translation((x, y, h - 0.03)))
        parts.append(c)
        tops.append(Vector((x, y, h)))
    # two woven rails (twisted vines) between the posts, sagging a little
    for z in (0.24, 0.46):
        pts = []
        for k in range(len(xs) - 1):
            a = Vector((xs[k], 0.04 * math.sin(k * 1.3), z))
            b = Vector((xs[k + 1], 0.04 * math.sin((k + 1) * 1.3), z))
            for t in range(4):
                u = t / 4
                pts.append(a.lerp(b, u) - Vector((0, 0, 0.04 * math.sin(math.pi * u))))
        pts.append(Vector((xs[-1], 0.04 * math.sin(3 * 1.3), z)))
        parts.append(P.sweep(f"gf_rail{z}", pts, 0.028, M["bark"], sides=6, strands=3, depth=0.3, pitch=0.18))
    # little glowing bulbs hanging from the top rail, between the posts
    for k in range(len(xs) - 1):
        for j in range(2):
            x = xs[k] + (xs[k + 1] - xs[k]) * (0.33 + 0.34 * j)
            top = Vector((x, 0.04 * math.sin(k * 1.3) - 0.03, 0.42))
            parts.append(P.sweep(f"gf_str{k}{j}", [top, top - Vector((0, 0, 0.08))], 0.006, M["rope"], sides=4, caps=False))
            mat = M["bulb_teal"] if (k + j) % 2 == 0 else M["bulb_magenta"]
            parts.append(P.blob(f"gf_bulb{k}{j}", top - Vector((0, 0, 0.12)), (0.04, 0.04, 0.05), mat, seg=(8, 5)))
    for k, x in enumerate((-0.7, 0.1, 0.75)):
        parts.append(P.blob(f"gf_moss{k}", (x, 0.12 * (1 if k % 2 else -1), 0.02), (0.22, 0.13, 0.06), M["moss"], seg=(10, 5), lumpy=0.3, seed=k))
    P.dbg(parts)
    ob = P.join(parts, "glow_fence")
    return P.finish(ob, dist=0.3, strength=0.6)


def register(mod):
    global P
    P = mod
    names = [n for n, _ in P.PARTS]
    for n, fn in (("mushroom_house_a", build_house_a), ("mushroom_house_b", build_house_b), ("mushroom_house_c", build_house_c),
                  ("lantern_string_frame", build_lantern_string_split), ("glow_fence", build_glow_fence)):
        if n not in names:
            P.PARTS.append((n, fn))
    P.VIEWS.update({"mushroom_house_a": ((0.6, -1.7, 0.45), 1.6), "mushroom_house_b": ((0.6, -1.7, 0.4), 1.8),
                    "mushroom_house_c": ((0.6, -1.7, 0.5), 1.5), "lantern_string_frame": ((0.25, -1.7, 0.35), 2.0),
                    "glow_fence": ((0.4, -1.7, 0.6), 0.7)})


def hub_objects():
    out = []
    for name, loc in HUBS.items():
        e = bpy.data.objects.new(name, None)
        e.location = loc
        P.link(e)
        out.append(e)
        print("HUB", name, "glTF %.3f %.3f %.3f" % (loc.x, loc.z, -loc.y))
    return out


def village_preview(objs, path):
    """a little village at night: the three houses, lantern strings between them, fences, giant mushrooms."""
    by = {o.name: o for o in objs}
    saved = {o.name: (o.location.copy(), o.rotation_euler.copy(), o.hide_render) for o in objs}
    for o in objs:
        o.hide_render = True
    extra = []

    def put(name, loc, rz=0.0):
        e = bpy.data.objects.new(name + "_v", by[name].data)
        e.location = loc
        e.rotation_euler = (0, 0, rz)
        P.link(e)
        extra.append(e)
    for n, loc, rz in (("mushroom_house_a", (-3.2, 0.6, 0), 0.25), ("mushroom_house_b", (0.4, 2.2, 0), 0.0), ("mushroom_house_c", (3.6, 0.4, 0), -0.3),
                       ("giant_mushroom_a", (-1.4, 6.0, 0), 0.0), ("giant_mushroom_b", (5.8, 4.5, 0), 0.4), ("lantern_string_frame", (0.2, -1.4, 0), 0.0),
                       ("lantern_string_bulbs", (0.2, -1.4, 0), 0.0), ("glow_fence", (-3.0, -2.6, 0), 0.15), ("glow_fence", (-1.0, -2.85, 0), -0.05),
                       ("glow_fence", (3.6, -2.4, 0), -0.25), ("shelf_fungi", (-5.6, 2.6, 0), 0.5), ("glow_plants", (2.0, -0.6, 0), 0.0),
                       ("glow_plants", (-1.6, 0.3, 0), 1.0), ("moss_rock", (5.4, -1.2, 0), 0.0), ("spirit_post", (1.6, -3.0, 0), 0.0)):
        for suffix in ("", "_window"):
            if n + suffix in by:
                put(n + suffix, loc, rz)
    P.night_rig(6.0, target=(0, 1.0, 0.6))
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = 1800, 1000
    cam = P.camera("vcam", (1.0, -12.5, 6.2), (0.3, 1.0, 1.2), lens=34)
    cam.data.sensor_fit = 'HORIZONTAL'
    P.render_to(path, cam)
    bpy.data.objects.remove(cam)
    for e in extra:
        bpy.data.objects.remove(e)
    for o in objs:
        o.location, o.rotation_euler, o.hide_render = saved[o.name]
