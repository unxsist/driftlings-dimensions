"""Gate E additions to the Crystal Caverns kit (built by props_crystal.py into assets/crystal.glb).

Light mechanics (the Crystal signature skill, the Prism) and teleport runes:
  prism_pedestal        a carved octagonal slate plinth (~0.55 tall, ~0.9 wide) for a facet junction, teal rune
                        inlays and three claws on top. Marker empty `prism_hub` = where the prism stands
                        (glTF y = 0.55): put the prism's pivot there.
  prism                 a faceted triangular crystal prism (~0.46 tall, low points at both ends), pivot at its
                        bottom tip; its optical centre is 0.23 above the pivot. Material prism_glow (emissive: drive its intensity).
  crystal_door          an arched stone door frame grown over with crystals; the passage runs along the
                        part's local Z (glTF; Blender Y), opening 1.3 wide (x = +-0.65) and 2.0 high.
  crystal_door_leaf     the faceted crystal slab that closes the opening, same pivot as the frame (place both
                        at the same transform). Open it by sliding it down (glTF -y) by 2.05 into the ground,
                        or up. Material door_crystal (emissive).
  light_source          a stone light-well with a glowing gold-white crystal heart. Marker empty `beam_hub`
                        (glTF y = 0.8) = where the beam leaves. Material source_glow (emissive).
  light_receiver        a carved slate post with a stone ring (an eye) on top. Marker empty `receiver_hub`
                        (glTF y = 1.0) = the gem's centre, where a beam lands.
  light_receiver_glow   the eye's gem alone (same pivot as light_receiver), material receiver_glow: dark-ish
                        until powered, then turn its emissive up.
  rune_stone            a standing teleport menhir (~1.5 tall) with moss and crystals at its foot.
  rune_glyph            the glowing swirl rune on both faces of the stone (same pivot), material rune_glyph.
Hollow caverns (grotto dressing):
  stalactite_a/b/c      hanging rock spires ~1.2 / ~2.0 / ~3.0 long with crystals near their tips. Pivot at the
                        ROOT (the ceiling, y = 0); they hang down to negative y.
  floating_shard_a/b    floating rock chunks (~1.1 / ~1.8 across) with crystals on top, pivot at the centre.
  cave_shell            a half-dome cavern wall (~32 wide, ~14 high, ~13 deep, reaching 7 below y = 0) open
                        toward the front (glTF +Z): sits behind an island centred on its pivot. Inward-facing,
                        single-sided, low poly, crystal veins (emissive crystal_* materials) on its inner face.
All pivots at the origin; hubs are top-level empties (kits.ts keeps their position).
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector, Matrix, noise

from common import lathe, set_point_colors, bake_ao, tri_count, uvsphere, link, clamp, smoothstep
import props_home as HM

TAU = 2 * math.pi
P = None          # the props_crystal module (passed in by register(), so its materials dict is shared)

E_ORDER = ["prism_pedestal", "prism", "crystal_door", "crystal_door_leaf", "light_source", "light_receiver",
           "light_receiver_glow", "rune_stone", "rune_glyph", "stalactite_a", "stalactite_b", "stalactite_c",
           "floating_shard_a", "floating_shard_b", "cave_shell"]
HUBS = {}         # hub name -> Blender location, filled as the parts are built


def materials():
    M, pbr, lin, glow = P.M, P.pbr, P.lin, P.glow_of
    M["prism_glow"] = pbr("prism_glow", lin('#b49cff'), rough=0.12, emissive=glow('#9c84ff', 0.55))
    M["door_crystal"] = pbr("door_crystal", lin('#9a7cf0'), rough=0.2, emissive=glow('#8f6ae0', 0.55))
    M["source_glow"] = pbr("source_glow", lin('#ffe7a8'), rough=0.2, emissive=glow('#ffd47a', 1.0))
    M["receiver_glow"] = pbr("receiver_glow", lin('#ffd27a'), rough=0.2, emissive=glow('#f0b040', 0.7))
    M["rune_glyph"] = pbr("rune_glyph", lin('#8ff0ff'), rough=0.3, emissive=glow('#62e6ff', 1.0))


def hub(name, loc):
    HUBS[name] = Vector(loc)


def solid(ob, grad_lo=None):
    """flat-shade a crystal piece"""
    for p in ob.data.polygons:
        p.use_smooth = False
    return ob


def glow_part(ob):
    """COLOR_0 = white (glowing parts carry no AO)."""
    set_point_colors(ob, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
          "mats", ",".join(m.name for m in ob.data.materials))
    return ob


def moss_at(kit, name, pts, seed, target=260):
    bvh = P.bvh_of(kit.objs)
    els = []
    for (x, y, r) in pts:
        z = P.surface_z(bvh, x, y)
        els.append(dict(type='ELLIPSOID', co=(x, y, z), radius=r * 1.7, size=(1.0, 1.0, 0.45), stiffness=2.0))
    kit.add(P.blob_mesh(name, els, P.M["moss"], 0.022, target, smooth_iters=2, bump=0.006, seed=seed))


def foot_crystals(kit, name, specs, seed):
    """small crystals (x, y, h, material, azimuth, tilt) sitting on whatever is below."""
    bvh = P.bvh_of(kit.objs)
    rnd = random.Random(seed)
    for i, (x, y, h, m, az, tilt) in enumerate(specs):
        ob, g = P.crystal(f"{name}{i}", h, h * 0.24, P.M[m], seed * 13 + i, sides=5, tip=1.6)
        z = P.surface_z(bvh, x, y) - h * 0.06
        P.xform(ob, Matrix.Translation((x, y, z)) @ P.aim(P.lean(az, tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.5)


# ---------------------------------------------------------------- prism pedestal + prism
def octa(name, r0, r1, z0, z1, mat, rot=math.pi / 8, sides=8, bevel=0.02):
    """an octagonal frustum, soft-chamfered."""
    bm = bmesh.new()
    lo = [bm.verts.new((math.cos(rot + TAU * j / sides) * r0, math.sin(rot + TAU * j / sides) * r0, z0)) for j in range(sides)]
    hi = [bm.verts.new((math.cos(rot + TAU * j / sides) * r1, math.sin(rot + TAU * j / sides) * r1, z1)) for j in range(sides)]
    bm.faces.new(lo[::-1])
    bm.faces.new(hi)
    for j in range(sides):
        k = (j + 1) % sides
        bm.faces.new((lo[j], lo[k], hi[k], hi[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    bev = set(res["faces"])
    for f in bm.faces:
        f.smooth = f in bev
    return P.bm_object(name, bm, mat, smooth=None)


def build_prism_pedestal():
    M = P.M
    kit = P.Kit("prism_pedestal")
    rnd = random.Random(301)
    kit.add_tinted(octa("pp_step", 0.46, 0.44, -0.02, 0.08, M["rock"], bevel=0.025), rnd, 0.85, 0.9)
    kit.add_tinted(octa("pp_foot", 0.36, 0.33, 0.07, 0.14, M["slate"], bevel=0.018), rnd, 0.95, 1.0)
    kit.add_tinted(octa("pp_shaft", 0.27, 0.24, 0.13, 0.44, M["slate"], bevel=0.02), rnd, 0.9, 1.0)
    kit.add_tinted(octa("pp_cap", 0.34, 0.36, 0.43, 0.51, M["slate"], bevel=0.02), rnd, 0.95, 1.0)
    kit.add_tinted(octa("pp_seat", 0.2, 0.17, 0.5, 0.55, M["rock"], bevel=0.012), rnd, 0.8, 0.85)
    # teal rune inlays down every other face of the shaft
    for j in range(4):
        a = math.pi / 8 + TAU * (2 * j) / 8 + TAU / 16
        d = Vector((math.cos(a), math.sin(a), 0))
        r = 0.255 * math.cos(math.pi / 8)
        for k, (z, ln) in enumerate(((0.33, 0.12), (0.22, 0.05))):
            bar = P.rbox(f"pp_rune{j}{k}", (0.03, 0.02, ln), (0, 0, 0), M["crystal_teal"], bevel=0.006)
            P.xform(bar, Matrix.Translation(d * (r + 0.005) + Vector((0, 0, z))) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z'))
            kit.add(bar, [1.0] * len(bar.data.vertices))
        dot = P.rbox(f"pp_dot{j}", (0.045, 0.02, 0.045), (0, 0, 0), M["crystal_teal"], bevel=0.008)
        P.xform(dot, Matrix.Translation(d * (r + 0.005) + Vector((0, 0, 0.16))) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z')
                @ Matrix.Rotation(math.pi / 4, 4, 'Y'))
        kit.add(dot, [1.0] * len(dot.data.vertices))
    # three claws rising round the seat, curling in to cradle the prism
    for j in range(3):
        a = math.pi / 2 + TAU * j / 3
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = [d * 0.2 + Vector((0, 0, 0.5)), d * 0.22 + Vector((0, 0, 0.6)), d * 0.19 + Vector((0, 0, 0.68)),
               d * 0.15 + Vector((0, 0, 0.71))]
        kit.add(P.sweep(f"pp_claw{j}", pts, [0.045, 0.036, 0.026, 0.012], seg=6, mat=M["slate"]))
    # moss and little crystals round the step
    moss_at(kit, "pp_moss", [(0.3, -0.28, 0.07), (-0.36, 0.12, 0.06), (0.1, 0.38, 0.05)], 3)
    foot_crystals(kit, "pp_c", [(0.4, 0.22, 0.2, "crystal_violet", 0.5, 0.5), (0.45, 0.12, 0.13, "crystal_teal", -0.2, 0.7),
                                (-0.3, -0.35, 0.16, "crystal_pink", -2.2, 0.6)], 31)
    hub("prism_hub", (0, 0, 0.55))
    return P.finish(kit, dist=0.3, mottle=0.08)


def build_prism():
    """a triangular crystal prism standing on end, its ends cut to low points (pivot at the bottom tip)."""
    M = P.M
    R, Hh, tip = 0.13, 0.46, 0.09
    bm = bmesh.new()
    ring = lambda z, r, rot: [bm.verts.new((math.cos(rot + TAU * j / 3) * r, math.sin(rot + TAU * j / 3) * r, z)) for j in range(3)]
    bot = bm.verts.new((0, 0, 0.0))
    b1 = ring(tip, R, math.pi / 2)
    m1 = ring(Hh / 2, R * 1.04, math.pi / 2 + 0.12)
    t1 = ring(Hh - tip, R, math.pi / 2)
    top = bm.verts.new((0, 0, Hh))
    for j in range(3):
        k = (j + 1) % 3
        bm.faces.new((bot, b1[k], b1[j]))
        bm.faces.new((top, t1[j], t1[k]))
        for a, b in ((b1, m1), (m1, t1)):
            bm.faces.new((a[j], a[k], b[k]))
            bm.faces.new((a[j], b[k], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 0.5], offset=0.01, segments=1, affect='EDGES',
                    clamp_overlap=True)
    ob = P.bm_object("prism", bm, M["prism_glow"], smooth=False)
    return glow_part(ob)


# ---------------------------------------------------------------- crystal door
W_IN, H_IN = 0.65, 2.0       # half width and height of the opening
def door_outline(hw, h, n=12):
    pts = [(-hw, 0.0), (hw, 0.0)]
    zc = h - hw
    for i in range(n + 1):
        a = math.pi * i / n
        pts.append((hw * math.cos(a), zc + hw * math.sin(a)))
    return pts


def build_crystal_door():
    M = P.M
    kit = P.Kit("crystal_door")
    rnd = random.Random(401)
    D = 0.44
    # jambs: stacked blocks either side, each a little different in size and set
    z = 0.0
    for k, hh in enumerate((0.44, 0.34, 0.42, 0.36)):
        for sx in (-1, 1):
            w = rnd.uniform(0.3, 0.4)
            b = P.rbox(f"cd_j{sx}{k}", (w, D + rnd.uniform(-0.04, 0.05), hh - 0.025),
                       (sx * (W_IN + w / 2 - 0.015) + rnd.uniform(-0.02, 0.02), rnd.uniform(-0.025, 0.025), z + hh / 2),
                       M["slate"] if (k + (sx > 0)) % 2 == 0 else M["rock"], bevel=0.045, seg=1,
                       rot=(rnd.uniform(-0.04, 0.04), rnd.uniform(-0.05, 0.05), rnd.uniform(-0.06, 0.06)), taper=(rnd.uniform(0.9, 1.0), 1.0))
            kit.add_tinted(b, rnd, 0.8, 1.0)
        z += hh
    zc = H_IN - W_IN
    # the arch: wedge stones round the top
    n = 7
    for i in range(n):
        a0 = math.pi * i / n + 0.012
        a1 = math.pi * (i + 1) / n - 0.012
        ro = W_IN + 0.34 + (0.06 if i == n // 2 else 0.0)
        ol = []
        for t in range(4):
            a = a0 + (a1 - a0) * t / 3
            ol.append((math.cos(a) * W_IN, zc + math.sin(a) * W_IN))
        for t in range(3, -1, -1):
            a = a0 + (a1 - a0) * t / 3
            ol.append((math.cos(a) * ro, zc + math.sin(a) * ro))
        st = HM.prism(f"cd_v{i}", ol, -D / 2, D / 2, M["slate"] if i % 2 else M["rock"])
        for v in st.data.vertices:
            v.co += noise.noise_vector(v.co * 2.3 + Vector((i, 0, 0))) * 0.035
        bm = bmesh.new()
        bm.from_mesh(st.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.03, segments=1, affect='EDGES', clamp_overlap=True)
        bev = set(res["faces"])
        for f in bm.faces:
            f.smooth = f in bev
        bm.to_mesh(st.data)
        bm.free()
        kit.add_tinted(st, rnd, 0.84, 1.0)
    # the threshold slab
    kit.add_tinted(P.rbox("cd_sill", (2 * W_IN + 0.5, D + 0.14, 0.06), (0, 0, 0.0), M["rock"], bevel=0.02), rnd, 0.8, 0.85)
    # a crown of crystals on the keystone, clusters at the jamb feet, a few on the shoulders
    top = Vector((0, 0, zc + W_IN + 0.38))
    for i, (az, tilt, h, w, m) in enumerate([(math.pi / 2, 0.08, 0.75, 0.13, "crystal_violet"), (math.pi + 0.3, 0.55, 0.5, 0.1, "crystal_teal"),
                                              (-0.25, 0.6, 0.46, 0.09, "crystal_pink"), (math.pi / 2 + 0.9, 0.7, 0.32, 0.08, "crystal_teal"),
                                              (-0.9, 0.75, 0.3, 0.07, "crystal_violet")]):
        ob, g = P.crystal(f"cd_k{i}", h, w, M[m], 410 + i, sides=6, tip=1.8)
        P.xform(ob, Matrix.Translation(top - Vector((0, 0, 0.05))) @ P.aim(P.lean(az, tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.45)
    for sx, m1, m2 in ((-1, "crystal_teal", "crystal_violet"), (1, "crystal_pink", "crystal_teal")):
        base = Vector((sx * (W_IN + 0.38), -0.26, 0.02))
        for i, (h, az, tilt, m) in enumerate(((0.5, 0.0, 0.25, m1), (0.34, 1.4, 0.55, m2), (0.26, -1.4, 0.6, m1))):
            ob, g = P.crystal(f"cd_f{sx}{i}", h, h * 0.22, M[m], 430 + i + (sx > 0) * 10, sides=5, tip=1.7)
            azz = (math.pi / 2 if sx < 0 else -math.pi / 2) * 0.0 + az + (math.pi if sx < 0 else 0)
            P.xform(ob, Matrix.Translation(base) @ P.aim(P.lean(azz, tilt), rnd.uniform(0, TAU)))
            kit.add_crystal(ob, g, lo=0.5)
    # crystals climbing the left jamb and spilling over the right shoulder
    for i, (x, z_, az, tilt, h, m) in enumerate([(-W_IN - 0.36, 0.55, math.pi, 0.7, 0.42, "crystal_teal"), (-W_IN - 0.33, 0.95, math.pi + 0.4, 0.8, 0.32, "crystal_violet"),
                                                  (-W_IN - 0.3, 1.25, math.pi - 0.3, 0.75, 0.26, "crystal_teal"), (-W_IN - 0.2, 0.75, -1.5, 0.9, 0.22, "crystal_pink"),
                                                  (W_IN + 0.3, zc + 0.5, 0.3, 0.6, 0.36, "crystal_pink"), (W_IN + 0.2, zc + 0.68, 0.9, 0.5, 0.26, "crystal_violet")]):
        ob, g = P.crystal(f"cd_cl{i}", h, h * 0.23, M[m], 460 + i, sides=5, tip=1.7)
        P.xform(ob, Matrix.Translation((x, -0.05 + 0.1 * (i % 2), z_)) @ P.aim(P.lean(az, tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.5)
    for sx in (-1, 1):
        sh = Vector((sx * (W_IN + 0.2), 0.0, zc + 0.2))
        ob, g = P.crystal(f"cd_s{sx}", 0.36, 0.08, M["crystal_violet"], 450 + sx, sides=5, tip=1.6)
        P.xform(ob, Matrix.Translation(sh + Vector((sx * 0.1, 0.0, 0.25))) @ P.aim(P.lean(0 if sx > 0 else math.pi, 0.75), 0.3))
        kit.add_crystal(ob, g, lo=0.5)
    moss_at(kit, "cd_moss", [(-W_IN - 0.25, 0.2, 0.09), (W_IN + 0.3, 0.18, 0.08), (-0.4, -0.3, 0.05)], 5)
    return P.finish(kit, dist=0.45, mottle=0.08)


def build_crystal_door_leaf():
    M = P.M
    ol = door_outline(W_IN - 0.035, H_IN - 0.03, n=10)
    T = 0.05
    ob = HM.prism("crystal_door_leaf", ol, -T, T, M["door_crystal"])
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    faces = [f for f in bm.faces if abs(f.normal.y) > 0.9]
    bmesh.ops.triangulate(bm, faces=faces)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if all(abs(abs(v.co.y) - T) < 1e-4 for v in e.verts)
                                         and e.calc_length() > 0.25], cuts=2, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    # facets: a low gem cut, highest along the centre line, with a few creases
    for v in bm.verts:
        if abs(abs(v.co.y) - T) > 1e-4:
            continue
        x, z = v.co.x, v.co.z
        f = max(0.0, 1 - abs(x) / (W_IN - 0.03)) * 0.05 + 0.02 * noise.noise(Vector((x * 3.1, z * 2.3, 0.4)))
        v.co.y += math.copysign(f, v.co.y)
    bm.to_mesh(ob.data)
    bm.free()
    solid(ob)
    return glow_part(ob)


# ---------------------------------------------------------------- light source + receiver
def build_light_source():
    M = P.M
    kit = P.Kit("light_source")
    rnd = random.Random(501)
    nb = 9
    jit = [random.Random(k * 5 + 2).uniform(-0.03, 0.03) for k in range(nb)]

    def blocks(r, z, phi):
        u = (phi / TAU * nb) % nb
        k = int(u)
        fr = u - k
        groove = 1 - 0.07 * (1 - smoothstep(0.0, 0.25, min(fr, 1 - fr)))
        return r * groove + jit[k] * 0.6, z + (jit[k] if z > 0.3 else 0.0)
    well = lathe("ls_well", [(0.0, 0.02), (0.5, 0.0), (0.56, 0.05), (0.55, 0.36), (0.5, 0.44), (0.4, 0.45), (0.37, 0.4), (0.36, 0.24),
                             (0.0, 0.24)], seg=36, mat=M["slate"], radial_fn=blocks)
    kit.add_tinted(well, rnd, 0.9, 1.0)
    kit.add(P.sweep("ls_band", [Vector((math.cos(TAU * k / 24) * 0.565, math.sin(TAU * k / 24) * 0.565, 0.2)) for k in range(25)],
                    0.025, seg=5, mat=M["rock"]))
    # four standing fins round the rim, leaning out (they focus the light upward)
    for j in range(4):
        a = math.pi / 4 + TAU * j / 4
        d = Vector((math.cos(a), math.sin(a), 0))
        fin = P.rbox(f"ls_fin{j}", (0.09, 0.16, 0.36), (0, 0, 0), M["slate"], bevel=0.03, taper=(0.6, 0.7))
        P.xform(fin, Matrix.Translation(d * 0.46 + Vector((0, 0, 0.5))) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(0.25, 4, 'Y'))
        kit.add_tinted(fin, rnd, 0.85, 0.95)
    # the glowing heart: a tall gold-white crystal and companions
    for i, (az, tilt, h, w) in enumerate([(0.3, 0.03, 0.7, 0.12), (2.0, 0.42, 0.42, 0.08), (-1.3, 0.48, 0.36, 0.075), (3.6, 0.55, 0.3, 0.07),
                                           (-0.2, 0.62, 0.24, 0.06)]):
        ob, g = P.crystal(f"ls_c{i}", h, w, M["source_glow"], 510 + i, sides=6, tip=1.7)
        P.xform(ob, Matrix.Translation((math.cos(az) * 0.04 * (i > 0), math.sin(az) * 0.04 * (i > 0), 0.22)) @
                P.aim(P.lean(az, tilt), rnd.uniform(0, TAU)))
        kit.add(ob, [1.0] * len(ob.data.vertices))
    moss_at(kit, "ls_moss", [(0.45, -0.38, 0.07), (-0.5, 0.25, 0.06)], 7, target=200)
    foot_crystals(kit, "ls_f", [(-0.52, -0.35, 0.22, "crystal_teal", -2.4, 0.5), (0.58, 0.25, 0.18, "crystal_violet", 0.4, 0.6)], 52)
    hub("beam_hub", (0, 0, 0.8))
    return P.finish(kit, dist=0.3, mottle=0.08)


def build_light_receiver():
    M = P.M
    kit = P.Kit("light_receiver")
    rnd = random.Random(601)
    kit.add_tinted(octa("lr_base", 0.3, 0.27, -0.02, 0.09, M["rock"], bevel=0.02), rnd, 0.85, 0.9)
    kit.add_tinted(P.rbox("lr_post", (0.24, 0.22, 0.62), (0, 0, 0.39), M["slate"], bevel=0.03, seg=2, taper=(0.8, 0.8)), rnd, 0.9, 1.0)
    kit.add_tinted(P.rbox("lr_neck", (0.2, 0.18, 0.08), (0, 0, 0.72), M["rock"], bevel=0.02), rnd, 0.85, 0.9)
    # the eye: a stone ring standing on the post, facing front/back, with crystal studs round it
    ring = HM.torus("lr_ring", 0.2, 0.05, (0, 0, 1.0), M["slate"], rot=(math.pi / 2, 0, 0), seg=(20, 6))
    kit.add_tinted(ring, rnd, 0.95, 1.0)
    for j in range(4):
        a = math.pi / 4 + TAU * j / 4
        d = Vector((math.cos(a), 0, math.sin(a)))
        ob, g = P.crystal(f"lr_stud{j}", 0.1, 0.035, M["crystal_teal"], 610 + j, sides=4, tip=1.2, root=0.3)
        P.xform(ob, Matrix.Translation(Vector((0, 0, 1.0)) + d * 0.24) @ P.aim(d, 0.4))
        kit.add_crystal(ob, g, lo=0.7)
    # rune lines down the post's front and back
    for sy in (-1, 1):
        for k, (z, ln) in enumerate(((0.52, 0.16), (0.32, 0.08))):
            bar = P.rbox(f"lr_rune{sy}{k}", (0.03, 0.02, ln), (0, sy * 0.1, z), M["crystal_teal"], bevel=0.006)
            kit.add(bar, [1.0] * len(bar.data.vertices))
    moss_at(kit, "lr_moss", [(0.2, -0.2, 0.06), (-0.22, 0.14, 0.05)], 9, target=160)
    hub("receiver_hub", (0, 0, 1.0))
    return P.finish(kit, dist=0.25, mottle=0.08)


def build_light_receiver_glow():
    M = P.M
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.155)
    for v in bm.verts:
        v.co.y *= 0.72
        v.co.z += 1.0
    ob = P.bm_object("light_receiver_glow", bm, M["receiver_glow"], smooth=False)
    return glow_part(ob)


# ---------------------------------------------------------------- rune stone + glyph
def stone_slab():
    rnd = random.Random(701)
    pts = []
    for k, (z, w, d) in enumerate([(0.0, 0.42, 0.22), (0.3, 0.44, 0.22), (0.75, 0.4, 0.2), (1.15, 0.32, 0.17), (1.42, 0.18, 0.12),
                                   (1.52, 0.06, 0.06)]):
        lean = 0.06 * (z / 1.5) ** 2
        for j in range(10):
            a = TAU * j / 10 + rnd.uniform(-0.1, 0.1)
            x, y = math.cos(a), math.sin(a)
            x = math.copysign(abs(x) ** 0.5, x) * w * rnd.uniform(0.93, 1.05)
            y = math.copysign(abs(y) ** 0.8, y) * d * rnd.uniform(0.93, 1.05)
            pts.append(Vector((x + lean, y, z + rnd.uniform(-0.02, 0.02) * (0 < z < 1.5))))
    return P.hull_from_points("rs_slab", pts, P.M["slate"], bevel=0.05, seg=2, angle=6)


def glyph_strokes():
    """the swirl rune as 2D strokes (x, z) on the stone face: a ring, a spiral, three rays."""
    S = []
    cz = 0.82
    S.append([(math.cos(TAU * k / 20) * 0.24, cz + math.sin(TAU * k / 20) * 0.24) for k in range(21)])
    sp = []
    for k in range(16):
        t = k / 15
        a = math.pi / 2 + t * 2.2 * math.pi
        r = 0.02 + 0.15 * t
        sp.append((math.cos(a) * r, cz + math.sin(a) * r))
    S.append(sp)
    for a in (math.pi / 2, math.pi / 2 + TAU / 3, math.pi / 2 - TAU / 3):
        S.append([(math.cos(a) * 0.28, cz + math.sin(a) * 0.28), (math.cos(a) * 0.38, cz + math.sin(a) * 0.38)])
    S.append([(-0.08, 0.32), (0.0, 0.4), (0.08, 0.32)])
    return S


def build_rune_stone():
    kit = P.Kit("rune_stone")
    kit.add(stone_slab())
    moss_at(kit, "rs_moss", [(-0.3, -0.18, 0.09), (0.35, 0.12, 0.08), (0.1, 0.25, 0.07), (-0.38, 0.1, 0.06)], 11, target=300)
    foot_crystals(kit, "rs_c", [(0.42, -0.18, 0.3, "crystal_violet", -0.6, 0.5), (0.5, -0.06, 0.2, "crystal_teal", 0.2, 0.7),
                                (-0.46, 0.22, 0.24, "crystal_pink", 2.6, 0.6)], 71)
    return P.finish(kit, dist=0.4, mottle=0.1)


def build_rune_glyph():
    slab = stone_slab()
    bvh = P.bvh_of([slab])
    parts = []
    for side in (-1, 1):
        for si, st in enumerate(glyph_strokes()):
            pts = []
            for (x, z) in st:
                xx = x * side
                h = bvh.ray_cast(Vector((xx, side * 2.0, z)), Vector((0, -side, 0)), 4)
                y = h[0].y if h[0] is not None else side * 0.2
                pts.append(Vector((xx, y + side * 0.004, z)))
            parts.append(P.sweep(f"rg_{side}_{si}", pts, 0.022, seg=4, mat=P.M["rune_glyph"], squash=0.6))
    bpy.data.objects.remove(slab)
    from common import join
    ob = join(parts, "rune_glyph")
    return glow_part(ob)


# ---------------------------------------------------------------- stalactites, floating shards
def hanging(name, H, R0, seed, crystals):
    kit = P.Kit(name)
    P.tiered_spire(kit, name, H, R0, seed, tiers=3 if H > 1.5 else 2, sides=6)
    rnd = random.Random(seed)
    # a rough root boss (it disappears into the ceiling)
    kit.add(P.hull_rock(f"{name}_root", (R0 * 1.4, R0 * 1.25, R0 * 0.5), seed + 3, P.M["rock"], loc=(0, 0, -R0 * 0.25), n=12, seg=1))
    bvh = P.bvh_of(kit.objs)
    for i, (zf, az, h, m) in enumerate(crystals):
        d = Vector((math.cos(az), math.sin(az), 0))
        z = H * zf
        hit = bvh.ray_cast(Vector((0, 0, z)) + d * 3, -d, 4)
        p = hit[0] if hit[0] is not None else d * R0 * 0.3 + Vector((0, 0, z))
        ob, g = P.crystal(f"{name}_c{i}", h, h * 0.24, P.M[m], seed * 5 + i, sides=5, tip=1.7)
        # (they will hang: grow them "up" along the spire, pointing away from the root)
        P.xform(ob, Matrix.Translation(p - d * h * 0.05) @ P.aim((d * 0.8 + Vector((0, 0, 0.6))).normalized(), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.5)
    ob = kit.join()
    tint = kit.tint
    # flip: the spire hangs from z = 0 downward
    ob.data.transform(Matrix.Diagonal((1, 1, -1, 1)))
    ob.data.flip_normals()
    ao = bake_ao(ob, rays=16, dist=0.4, strength=0.6)

    def col(i, co, n):
        band = 0.9 + 0.1 * math.sin(co.z * 7.0 + noise.noise(co * 1.5) * 2.0) if tint[i] >= 1.0 else 1.0
        g = clamp(ao[i] * tint[i] * band)
        return (g, g, g, 1.0)
    set_point_colors(ob, col)
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "mats", ",".join(m.name for m in ob.data.materials))
    return ob


def build_stalactite_a():
    return hanging("stalactite_a", 1.2, 0.26, 801, [(0.55, 0.4, 0.22, "crystal_teal"), (0.75, 2.6, 0.16, "crystal_violet")])


def build_stalactite_b():
    return hanging("stalactite_b", 2.0, 0.38, 802, [(0.5, -0.8, 0.32, "crystal_violet"), (0.7, 1.6, 0.24, "crystal_pink"),
                                                    (0.3, 2.8, 0.2, "crystal_teal")])


def build_stalactite_c():
    return hanging("stalactite_c", 3.0, 0.55, 803, [(0.45, -1.2, 0.45, "crystal_teal"), (0.62, 0.9, 0.34, "crystal_violet"),
                                                    (0.3, 2.2, 0.3, "crystal_pink"), (0.78, -2.6, 0.22, "crystal_teal")])


def shard_island(name, R, Hd, seed, mat, accents):
    M = P.M
    kit = P.Kit(name)
    rnd = random.Random(seed)
    # the underside: an upside-down spire; the top: a chunky, nearly flat stone
    bottom = P.spire_hull(f"{name}_under", Hd, R, seed, M["rock"], sides=7)
    bottom.data.transform(Matrix.Diagonal((1, 1, -1, 1)))
    bottom.data.flip_normals()
    kit.add(bottom)
    top = kit.add(P.hull_rock(f"{name}_top", (R * 1.08, R, R * 0.36), seed + 1, M["rock"], loc=(0, 0, -R * 0.12), n=16))
    bvh = P.bvh_of([top])
    P.grow_crystals(kit, bvh, P.bouquet(R * 1.2, M[mat], seed, R * 0.9, accents=[M[a] for a in accents], n_ter=2, n_small=2), seed)
    moss_at(kit, f"{name}_moss", [(R * 0.5, -R * 0.4, R * 0.18), (-R * 0.55, R * 0.2, R * 0.15)], seed, target=220)
    # a couple of crystals hanging under it
    for i, (az, h) in enumerate(((0.6, R * 0.5), (2.9, R * 0.38))):
        d = Vector((math.cos(az), math.sin(az), 0))
        ob, g = P.crystal(f"{name}_h{i}", h, h * 0.24, M[accents[0]], seed + 40 + i, sides=5, tip=1.6)
        P.xform(ob, Matrix.Translation(d * R * 0.45 + Vector((0, 0, -Hd * 0.35))) @ P.aim((d * 0.5 + Vector((0, 0, -1))).normalized(), 0.3))
        kit.add_crystal(ob, g, lo=0.55)
    ob = P.finish(kit, dist=0.35 * R * 2, on_ground=False, mottle=0.1)
    # pivot at the centre of its bounds
    zs = [v.co.z for v in ob.data.vertices]
    ob.data.transform(Matrix.Translation((0, 0, -(min(zs) + max(zs)) / 2)))
    return ob


def build_floating_shard_a():
    return shard_island("floating_shard_a", 0.55, 0.9, 901, "crystal_teal", ("crystal_violet",))


def build_floating_shard_b():
    return shard_island("floating_shard_b", 0.85, 1.3, 902, "crystal_violet", ("crystal_pink", "crystal_teal"))


# ---------------------------------------------------------------- cave shell
def build_cave_shell():
    M = P.M
    RX, RY, RZ, ZB = 16.0, 13.0, 14.0, -7.0
    NA, NE = 30, 14
    rnd = random.Random(1001)
    bm = bmesh.new()
    grid = []
    a0, a1 = math.radians(-12), math.radians(192)    # round the back (+Y), a little past the sides
    for i in range(NA + 1):
        a = a0 + (a1 - a0) * i / NA
        col = []
        for j in range(NE + 1):
            e = math.radians(-90 + 178 * j / NE) * 0.5 + math.radians(1)    # -44 .. 90 degrees
            e = math.radians(-44) + (math.radians(89) - math.radians(-44)) * j / NE
            c = math.cos(e)
            z = math.sin(e) * RZ if e > 0 else math.sin(e) * -ZB / math.sin(math.radians(44))
            p = Vector((math.cos(a) * c * RX, math.sin(a) * c * RY, z))
            # rocky relief: big lumps, horizontal strata, pushed toward/away from the centre
            dirv = Vector((p.x / RX, p.y / RY, p.z / RZ)).normalized()
            n1 = noise.noise(p * 0.16 + Vector((3.1, 0.2, 1.7)))
            n2 = noise.noise(p * 0.45 + Vector((0.5, 7.2, 2.2)))
            strata = 0.35 * math.sin(p.z * 1.3 + n1 * 2.5)
            p += dirv * (n1 * 1.6 + n2 * 0.5 + strata)
            col.append(bm.verts.new(p))
        grid.append(col)
    for i in range(NA):
        for j in range(NE):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    shell = P.bm_object("cs_wall", bm, M["rock"], smooth=False)
    me = shell.data
    # normals face the centre (we look at the inside)
    if sum((p.center - Vector((0, 0, 3))).dot(p.normal) for p in me.polygons) > 0:
        me.flip_normals()
    kit = P.Kit("cave_shell")
    kit.add(shell)
    sb = P.bvh_of([shell])
    # crystal veins: clusters on the inner face, pointing into the cave
    placed = 0
    tries = 0
    while placed < 18 and tries < 400:
        tries += 1
        a = rnd.uniform(a0 + 0.2, a1 - 0.2)
        e = rnd.uniform(math.radians(-25), math.radians(70))
        target = Vector((math.cos(a) * math.cos(e) * RX, math.sin(a) * math.cos(e) * RY, math.sin(e) * RZ))
        o = Vector((0, 0, 2.0))
        hit = sb.ray_cast(o, (target - o).normalized(), 60)
        if hit[0] is None:
            continue
        p, n = hit[0], hit[1]
        if n.dot(o - p) < 0:
            n = -n
        mats = rnd.choice((("crystal_teal", "crystal_violet"), ("crystal_violet", "crystal_pink"), ("crystal_pink", "crystal_teal"),
                           ("crystal_teal", "crystal_teal")))
        big = rnd.uniform(1.0, 2.0)
        for k in range(rnd.randint(4, 5)):
            h = big * (1.0 if k == 0 else rnd.uniform(0.45, 0.75))
            ob, g = P.crystal(f"cs_c{placed}_{k}", h, h * 0.2, M[mats[k % 2]], 1100 + placed * 7 + k, sides=5, tip=1.6, bevel=0)
            jit = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.75
            d = (n + jit).normalized()
            off = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.45 * (k > 0)
            P.xform(ob, Matrix.Translation(p + off - n * 0.45) @ P.aim(d, rnd.uniform(0, TAU)))
            kit.add_crystal(ob, g, lo=0.5)
        placed += 1
    ob = kit.join()
    tint = kit.tint
    ao = bake_ao(ob, rays=12, dist=2.5, strength=0.5)

    def col(i, co, nn):
        if tint[i] < 1.0 or tint[i] > 1.0:
            g = clamp(tint[i])
        else:
            band = 0.85 + 0.15 * math.sin(co.z * 1.1 + noise.noise(co * 0.3) * 2.0)
            g = clamp(ao[i] * band * (0.8 + 0.2 * smoothstep(-7, 6, co.z)))
        return (g, g, g, 1.0)
    set_point_colors(ob, col)
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z), "mats", ",".join(m.name for m in ob.data.materials))
    return ob


BUILD = {
    "prism_pedestal": build_prism_pedestal, "prism": build_prism, "crystal_door": build_crystal_door,
    "crystal_door_leaf": build_crystal_door_leaf, "light_source": build_light_source, "light_receiver": build_light_receiver,
    "light_receiver_glow": build_light_receiver_glow, "rune_stone": build_rune_stone, "rune_glyph": build_rune_glyph,
    "stalactite_a": build_stalactite_a, "stalactite_b": build_stalactite_b, "stalactite_c": build_stalactite_c,
    "floating_shard_a": build_floating_shard_a, "floating_shard_b": build_floating_shard_b, "cave_shell": build_cave_shell,
}


def register(mod):
    """called by props_crystal: share its helpers and materials, add the Gate E parts to its build table."""
    global P
    P = mod
    mod.BUILD.update(BUILD)


def hub_objects():
    out = []
    for name, loc in HUBS.items():
        e = bpy.data.objects.new(name, None)
        e.location = loc
        link(e)
        out.append(e)
        print("HUB", name, "glTF %.3f %.3f %.3f" % (loc.x, loc.z, -loc.y))
    return out


# ---------------------------------------------------------------- previews
def previews(parts, previews_dir, docs_dir, jpg):
    import os
    by = {o.name: o for o in parts}
    sc = bpy.context.scene
    for o in parts:
        o.hide_render = True
    saved = {o.name: (o.location.copy(), o.rotation_euler.copy()) for o in parts}

    def show(names):
        for o in parts:
            o.hide_render = o.name not in names

    # 1. mechanics: pedestal + prism, door closed, door open, light source, receiver (lit), rune stone
    lay = [("prism_pedestal", (-3.3, 0, 0)), ("prism", (-3.3, 0, 0.55)), ("light_source", (-1.9, 0, 0)),
           ("crystal_door", (0.0, 0, 0)), ("crystal_door_leaf", (0.0, 0, -1.2)),
           ("light_receiver", (1.8, 0, 0)), ("light_receiver_glow", (1.8, 0, 0)), ("rune_stone", (3.2, 0, 0)), ("rune_glyph", (3.2, 0, 0))]
    for n, loc in lay:
        by[n].location = loc
    show([n for n, _ in lay])
    bpy.context.view_layer.update()
    sc.render.resolution_x, sc.render.resolution_y = 1800, 900
    P.relight([by[n] for n, _ in lay])
    cam = P.camera("cam_mech", (0.4, -9.6, 3.4), (0.0, 0.0, 1.15), lens=40)
    cam.data.sensor_fit = 'HORIZONTAL'
    P.render_to(os.path.join(previews_dir, "crystal_gateE_mechanics.png"), cam)
    bpy.data.objects.remove(cam)
    # 2. a 3/4 close look at each mechanic piece
    shots = []
    for names, tgt, dist in ((["prism_pedestal", "prism"], (0, 0, 0.45), 2.4), (["crystal_door", "crystal_door_leaf"], (0, 0, 1.2), 5.4),
                             (["light_source"], (0, 0, 0.5), 2.6), (["light_receiver", "light_receiver_glow"], (0, 0, 0.6), 2.6),
                             (["rune_stone", "rune_glyph"], (0, 0, 0.75), 3.2), (["stalactite_c", "stalactite_b", "stalactite_a"], (0, 0, -1.3), 6.5)):
        for o in parts:
            o.location = (0, 0, 0)
        if names[0] == "prism_pedestal":
            by["prism"].location = (0, 0, 0.55)
        if names[0] == "stalactite_c":
            under = bpy.data.lights.new("under", 'AREA')
            under.energy, under.size, under.color = 260, 3.0, (0.6, 0.75, 1.0)
            uo = bpy.data.objects.new("under", under)
            uo.location = (0.5, -1.5, -4.5)
            uo.rotation_euler = (Vector((0, 0, -1.2)) - uo.location).to_track_quat('-Z', 'Y').to_euler()
            link(uo)
            by["stalactite_c"].location = (0, 0, 0.6)
            by["stalactite_b"].location = (-1.5, 0.4, 0.6)
            by["stalactite_a"].location = (1.3, -0.3, 0.6)
        show(names)
        bpy.context.view_layer.update()
        P.relight([by[n] for n in names])
        sc.render.resolution_x = sc.render.resolution_y = 640
        d = Vector((0.8, -1.7, 0.75 if names[0] != "stalactite_c" else -0.1)).normalized()
        cam = P.camera("cam_cu", Vector(tgt) + d * dist, tgt, lens=50)
        p = os.path.join(previews_dir, f"crystal_gateE_{names[0]}.png")
        P.render_to(p, cam)
        bpy.data.objects.remove(cam)
        if bpy.data.objects.get("under"):
            bpy.data.objects.remove(bpy.data.objects["under"])
        shots.append(p)
    from common import contact_sheet
    contact_sheet(shots, os.path.join(previews_dir, "crystal_gateE_parts.png"), cols=3)
    # 3. the grotto: the shell behind a stand-in island, stalactites from its roof, floating shards
    for o in parts:
        o.location = (0, 0, 0)
    floor = bpy.data.objects.get("preview_floor")
    if floor:
        floor.hide_render = True
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=5.5, depth=1.2, location=(0, 0, -0.6))
    isle = bpy.context.active_object
    isle.name = "isle_standin"
    isle.data.materials.append(P.M["rock"])
    set_point_colors(isle, lambda i, co, n: (0.9, 0.9, 0.9, 1.0))
    glow_lights = []
    for k, (loc, e, c) in enumerate((((0, -2, 9), 9000, (0.75, 0.8, 1.0)), ((-9, 6, 4), 4000, (0.6, 0.9, 1.0)),
                                      ((9, 6, 5), 4000, (0.9, 0.6, 1.0)), ((0, 9, 2), 3000, (0.7, 0.7, 1.0)))):
        ld = bpy.data.lights.new(f"gl{k}", 'POINT')
        ld.energy, ld.color, ld.shadow_soft_size = e, c, 2.0
        lo = bpy.data.objects.new(f"gl{k}", ld)
        lo.location = loc
        link(lo)
        glow_lights.append(lo)
    extra = []

    def inst(name, loc, rz=0.0, s=1.0):
        e = bpy.data.objects.new(name + "_i", by[name].data)
        e.location = loc
        e.rotation_euler = (0, 0, rz)
        e.scale = (s, s, s)
        link(e)
        extra.append(e)
    for k, (n, x, y, s) in enumerate([("stalactite_c", -5.0, 8.5, 1.4), ("stalactite_b", -1.5, 9.5, 1.3), ("stalactite_a", 1.0, 8.0, 1.6),
                                      ("stalactite_c", 4.0, 7.0, 1.2), ("stalactite_b", 7.0, 6.0, 1.4), ("stalactite_a", -8.0, 5.5, 1.5),
                                      ("stalactite_b", 2.5, 4.0, 1.0)]):
        h = P.bvh_of([by["cave_shell"]]).ray_cast(Vector((x, y, 0)), Vector((0, 0, 1)), 40)
        z = h[0].z + 0.4 if h[0] is not None else 12
        inst(n, (x, y, z), rz=k, s=s)
    for n, loc, s in (("floating_shard_b", (-8.5, -1.0, 3.2), 1.4), ("floating_shard_a", (8.0, 1.5, 4.0), 1.5),
                      ("floating_shard_a", (-5.5, 4.5, 6.5), 1.0), ("floating_shard_b", (6.0, 5.0, 7.0), 0.9)):
        inst(n, loc, s=s)
    for n, loc in (("crystal_cluster_b", (-2.5, 1.5, 0)), ("crystal_giant", (2.5, 2.5, 0)), ("prism_pedestal", (0.5, -2.0, 0)),
                   ("rune_stone", (-3.5, -2.0, 0)), ("light_source", (3.5, -1.5, 0))):
        if n in by:
            inst(n, loc)
    show(["cave_shell"])
    if "prism" in by:
        inst("prism", (0.5, -2.0, 0.55))
    if "rune_glyph" in by:
        inst("rune_glyph", (-3.5, -2.0, 0))
    sc.render.resolution_x, sc.render.resolution_y = 1800, 1000
    P.relight([by["cave_shell"]])
    cam = P.camera("cam_grotto", (0.0, -24.0, 13.0), (0.0, 2.0, 2.5), lens=30)
    cam.data.sensor_fit = 'HORIZONTAL'
    P.render_to(os.path.join(previews_dir, "crystal_gateE_grotto.png"), cam)
    bpy.data.objects.remove(cam)
    for e in extra + glow_lights:
        bpy.data.objects.remove(e)
    bpy.data.objects.remove(isle)
    if floor:
        floor.hide_render = False
    for o in parts:
        o.location, o.rotation_euler = saved[o.name]
        o.hide_render = False
    jpg(os.path.join(previews_dir, "crystal_gateE_mechanics.png"), os.path.join(docs_dir, "crystal_mechanics.jpg"))
    jpg(os.path.join(previews_dir, "crystal_gateE_parts.png"), os.path.join(docs_dir, "crystal_parts.jpg"))
    jpg(os.path.join(previews_dir, "crystal_gateE_grotto.png"), os.path.join(docs_dir, "crystal_grotto.jpg"))
