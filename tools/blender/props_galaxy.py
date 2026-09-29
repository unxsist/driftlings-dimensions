"""The galaxy map kit -> assets/galaxy.glb

Built part by part (docs/art/ref/map-galaxy-full.png, map-world-cluster.png):
  isle_0..2     floating islands: a soft grassy top on a tapering rock underside, strata and
                hanging stones. Vertex colour: rgb = occlusion, alpha = 1 on the grassy top
                (the game tints top and rock per world).
  roots_0..2    roots and vines trailing under each island
  shrine        a stone lantern shrine (plinth, post, lantern box, curved roof, finial)
  shrine_light  the lantern's glowing heart (lit / unlit in the game)
  crystal       a cluster of crystals (Crystal Caverns)
  mush_stem, mush_cap   a giant mushroom (Mushroom Forest), cap spots in vertex alpha
  temple        a ring of columns under a broken arch (Cloud Sea Ruins)
  spire         a slender star spire (Cloud Sea Ruins)
  castle        the mystery castle: towers, walls, a keep, on a jagged crag
  puff_tree     a small round tree (the Meadow)
Units: 1 = one lemming height. Run: Blender -b --factory-startup -P tools/blender/props_galaxy.py -- [--previews]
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
import props_tree as T
import props_home as H

ARGS = args()
TAU = 2 * math.pi


def isle(k, rock, grass):
    """A floating island: a flattish top that bulges over a rock cone narrowing to a point."""
    r = random.Random(40 + k)
    R = 3.0 + k * 0.4
    els = []
    # The top: a ring of flattened balls.
    for i in range(9):
        a = TAU * i / 9 + r.uniform(-0.2, 0.2)
        d = R * r.uniform(0.35, 0.75)
        els.append({"co": (math.cos(a) * d, math.sin(a) * d, -0.2), "radius": R * 0.5, "size": (1, 1, 0.6), "type": "ELLIPSOID"})
    els.append({"co": (0, 0, -0.2), "radius": R * 0.8, "type": "ELLIPSOID", "size": (1, 1, 0.55)})
    # The underside: a stack of shrinking, wandering balls down to a tip.
    x = y = 0.0
    for j in range(7):
        t = j / 6
        x += r.uniform(-0.25, 0.25)
        y += r.uniform(-0.25, 0.25)
        els.append({"co": (x * t, y * t, -0.9 - t * R * 1.2), "radius": R * (0.88 - t * 0.74)})
    # A couple of lumps hanging off the sides.
    for j in range(3):
        a = r.uniform(0, TAU)
        els.append({"co": (math.cos(a) * R * 0.55, math.sin(a) * R * 0.55, -R * 0.45), "radius": R * 0.3})
    me = metaball_mesh(f"isle_{k}", els, resolution=0.18, threshold=0.6)
    ob = mesh_object(f"isle_{k}", me)
    ob = soften(ob, voxel=0.12, smooth_iters=4, target_faces=4200)
    # Flatten the top, rough up the sides with strata.
    for v in ob.data.vertices:
        c = v.co
        if c.z > 0.0:
            # A gently rolling meadow on top (not a flat plate).
            c.z = c.z * 0.35 + noise.noise(c * 0.6) * 0.12
        else:
            strata = math.sin(c.z * 5.5 + noise.noise(c * 0.8) * 1.5) * 0.06
            c.x += c.x * strata * 0.35 + noise.noise(c * 1.3) * 0.12
            c.y += c.y * strata * 0.35 + noise.noise(c * 1.3 + Vector((5, 0, 0))) * 0.12
    ob.data.update()
    ob.data.materials.append(rock)
    ao = bake_ao(ob, rays=12, dist=1.2, strength=0.55)

    def col(i, co, n):
        top = smoothstep(0.35, 0.7, n.z) * smoothstep(-0.35, 0.0, co.z)
        band = 0.86 + 0.14 * math.sin(co.z * 5.5 + noise.noise(co * 0.8) * 1.5)
        g = ao[i] * (1 if top > 0.5 else band)
        return (g, g, g, top)
    set_point_colors(ob, col)
    return ob, R


def roots(k, R, mat):
    r = random.Random(70 + k)
    parts = []
    for i in range(7):
        a = r.uniform(0, TAU)
        d = R * r.uniform(0.25, 0.6)
        p0 = Vector((math.cos(a) * d, math.sin(a) * d, -R * 0.35 - r.uniform(0, R * 0.4)))
        pts = [p0]
        for j in range(4):
            q = pts[-1] + Vector((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), -r.uniform(0.5, 0.9)))
            pts.append(q)
        parts.append(tube(f"root{i}", pts, 0.08, mat, res=6, taper=(1.0, 0.2)))
    return join(parts, f"roots_{k}")


def shrine(stone, roofm):
    parts = [
        H.box("plinth", (0.9, 0.9, 0.22), (0, 0, 0.11), stone, bevel=0.04),
        H.box("step", (0.7, 0.7, 0.14), (0, 0, 0.29), stone, bevel=0.03),
        H.cyl("post", 0.14, 0.7, (0, 0, 0.71), stone, seg=10),
        H.box("seat", (0.62, 0.62, 0.1), (0, 0, 1.1), stone, bevel=0.03),
    ]
    # The lantern box: four corner pillars (its heart glows between them).
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(H.box("pillar", (0.09, 0.09, 0.42), (sx * 0.22, sy * 0.22, 1.36), stone, bevel=0.015))
    parts.append(H.box("lintel", (0.6, 0.6, 0.08), (0, 0, 1.6), stone, bevel=0.02))
    base = join(parts, "shrine_base")
    # A curved pagoda roof, turned on a lathe with its corners lifted.
    prof = [(0.0, 2.05), (0.12, 1.98), (0.3, 1.82), (0.52, 1.7), (0.62, 1.66), (0.64, 1.62), (0.0, 1.62)]
    roof = lathe("roof", prof, seg=4, mat=roofm, radial_fn=lambda rr, zz, phi: (rr * 1.25, zz))
    roof.rotation_euler = (0, 0, math.pi / 4)
    H.apply_transform(roof)
    fin = uvsphere("finial", 0.07, (10, 8), (0, 0, 2.1), mat=roofm)
    ob = join([base, roof, fin], "shrine")
    ao = bake_ao(ob, rays=10, dist=0.3, strength=0.5)
    set_point_colors(ob, lambda i, co, n: (ao[i], ao[i], ao[i], smoothstep(0.4, 0.9, n.z) * (1 if co.z < 1.2 else 0)))
    light = H.box("shrine_light", (0.34, 0.34, 0.36), (0, 0, 1.36), None, bevel=0.05)
    return ob, light


def crystal(mat):
    r = random.Random(11)
    parts = []
    for i in range(9):
        h = r.uniform(0.8, 2.2) * (1.4 if i == 0 else 1)
        w = h * r.uniform(0.18, 0.26)
        bm = bmesh.new()
        ring = [bm.verts.new((math.cos(TAU * j / 6) * w, math.sin(TAU * j / 6) * w, 0)) for j in range(6)]
        top = bm.verts.new((0, 0, h))
        mid = [bm.verts.new((math.cos(TAU * j / 6) * w * 1.05, math.sin(TAU * j / 6) * w * 1.05, h * 0.72)) for j in range(6)]
        bot = bm.verts.new((0, 0, -0.1))
        for j in range(6):
            a, b = j, (j + 1) % 6
            bm.faces.new((ring[a], ring[b], mid[b], mid[a]))
            bm.faces.new((mid[a], mid[b], top))
            bm.faces.new((ring[b], ring[a], bot))
        me = bpy.data.meshes.new("c")
        bm.to_mesh(me)
        bm.free()
        ob = mesh_object(f"c{i}", me)
        tilt = 0 if i == 0 else r.uniform(0.25, 0.7)
        a = r.uniform(0, TAU)
        ob.rotation_euler = (math.cos(a) * tilt, math.sin(a) * tilt, r.uniform(0, 1))
        ob.location = (math.cos(a) * 0.25 * (i > 0), math.sin(a) * 0.25 * (i > 0), 0)
        H.apply_transform(ob)
        parts.append(ob)
    ob = join(parts, "crystal")
    ob.data.materials.append(mat)
    # Flat facets read as cut crystal.
    for p in ob.data.polygons:
        p.use_smooth = False
    set_point_colors(ob, lambda i, co, n: (1, 1, 1, smoothstep(0.3, 2.0, co.z)))
    return ob


def mushroom(stemm, capm):
    stem = lathe("mush_stem", [(0.0, 0.0), (0.42, 0.0), (0.34, 0.3), (0.26, 1.2), (0.24, 2.0), (0.3, 2.3), (0.0, 2.3)], seg=16, mat=stemm,
                 radial_fn=lambda rr, zz, phi: (rr * (1 + 0.06 * math.sin(phi * 3 + zz * 2)), zz))
    cap = lathe("mush_cap", [(0.0, 3.25), (0.5, 3.18), (1.05, 2.92), (1.4, 2.5), (1.48, 2.3), (1.3, 2.22), (0.6, 2.25), (0.0, 2.3)], seg=28, mat=capm)
    r = random.Random(3)
    spots = []
    for v in cap.data.vertices:
        pass

    def spot(i, co, n):
        s = 0.0
        for k in range(10):
            a = k * 2.39996
            c = Vector((math.cos(a) * (0.3 + 0.95 * ((k * 0.37) % 1)), math.sin(a) * (0.3 + 0.95 * ((k * 0.37) % 1)), 0))
            d = math.hypot(co.x - c.x, co.y - c.y)
            s = max(s, 1 - smoothstep(0.12, 0.2, d))
        return (1, 1, 1, s if n.z > 0.2 else 0)
    set_point_colors(cap, spot)
    set_point_colors(stem, lambda i, co, n: (0.85 + 0.15 * smoothstep(0, 2.3, co.z), 0.85 + 0.15 * smoothstep(0, 2.3, co.z), 0.85 + 0.15 * smoothstep(0, 2.3, co.z), 0))
    return stem, cap


def temple(stone):
    parts = [lathe("floor", [(0.0, 0.0), (1.6, 0.0), (1.7, 0.12), (1.6, 0.24), (0.0, 0.24)], seg=24, mat=stone)]
    r = random.Random(5)
    for i in range(8):
        a = TAU * i / 8
        h = 2.2 if i % 3 else r.uniform(0.9, 1.5)  # a few broken columns
        c = lathe("col", [(0.0, 0.24), (0.2, 0.24), (0.16, 0.36), (0.15, h - 0.12), (0.2, h), (0.0, h)], seg=12, mat=stone,
                  radial_fn=lambda rr, zz, phi: (rr * (1 + 0.05 * math.cos(phi * 8)), zz))
        c.location = (math.cos(a) * 1.3, math.sin(a) * 1.3, 0)
        H.apply_transform(c)
        parts.append(c)
    # A broken arch over the top.
    pts = [Vector((-1.3, 0, 2.2)), Vector((-1.0, 0, 2.9)), Vector((0, 0, 3.25)), Vector((0.8, 0, 3.0))]
    parts.append(tube("arch", pts, 0.16, stone, res=8))
    ob = join(parts, "temple")
    ao = bake_ao(ob, rays=10, dist=0.5, strength=0.5)
    set_point_colors(ob, lambda i, co, n: (ao[i], ao[i], ao[i], smoothstep(0.5, 0.9, n.z) * 0.6))
    return ob


def spire(stone):
    ob = lathe("spire", [(0.0, 0.0), (0.5, 0.0), (0.42, 0.4), (0.22, 2.5), (0.14, 4.6), (0.06, 5.6), (0.0, 6.0)], seg=12, mat=stone,
               radial_fn=lambda rr, zz, phi: (rr * (1 + 0.1 * math.cos(phi * 4)), zz))
    set_point_colors(ob, lambda i, co, n: (1, 1, 1, smoothstep(4.0, 6.0, co.z)))
    return ob


def castle(dark):
    parts = []
    r = random.Random(13)
    # The crag it stands on.
    els = [{"co": (0, 0, -0.4 - j * 0.9), "radius": 2.2 - j * 0.45} for j in range(5)]
    els += [{"co": (r.uniform(-1.2, 1.2), r.uniform(-1.2, 1.2), -1.2), "radius": 0.9} for _ in range(4)]
    crag = mesh_object("crag", metaball_mesh("crag", els, resolution=0.15))
    crag = soften(crag, voxel=0.1, smooth_iters=2, target_faces=2200)
    for v in crag.data.vertices:
        v.co += v.normal * noise.noise(v.co * 1.4) * 0.35
    crag.data.materials.append(dark)
    parts.append(crag)
    # Towers: tall and thin, pointed roofs, one great keep.
    towers = [(0, 0, 0.55, 4.2), (-1.1, 0.4, 0.34, 2.8), (1.0, 0.5, 0.36, 3.2), (0.4, -1.0, 0.3, 2.4), (-0.6, -0.9, 0.28, 2.0), (1.3, -0.5, 0.22, 3.6)]
    for (x, y, rr, h) in towers:
        body = lathe("tower", [(0.0, 0.0), (rr, 0.0), (rr * 0.92, h), (rr * 1.15, h), (rr * 1.15, h + 0.15), (0.0, h + 0.15)], seg=10, mat=dark)
        roof = lathe("troof", [(0.0, h + 0.15), (rr * 1.25, h + 0.15), (0.0, h + 0.15 + rr * 3.2)], seg=10, mat=dark)
        for o in (body, roof):
            o.location = (x, y, 0)
            H.apply_transform(o)
            parts.append(o)
    parts.append(H.box("wall", (2.6, 0.3, 1.0), (0, 0.5, 0.5), dark))
    parts.append(H.box("wall2", (0.3, 2.0, 0.9), (1.2, 0, 0.45), dark))
    ob = join(parts, "castle")
    # Windows: a few glowing slits (vertex alpha) up the towers.
    set_point_colors(ob, lambda i, co, n: (1, 1, 1, 1.0 if (co.z > 1.2 and abs(n.z) < 0.3 and (math.sin(co.z * 7) > 0.92) and noise.noise(co * 3) > 0.1) else 0))
    return ob


def puff_tree(bark, leaf):
    trunk = tube("trunk", [Vector((0, 0, 0)), Vector((0.05, 0, 0.6)), Vector((-0.05, 0.05, 1.1))], 0.12, bark, res=6, taper=(1.2, 0.6))
    els = [{"co": (0, 0, 1.6), "radius": 0.8}, {"co": (0.45, 0.1, 1.35), "radius": 0.55}, {"co": (-0.4, -0.2, 1.4), "radius": 0.55}, {"co": (0.05, 0.4, 1.9), "radius": 0.5}]
    crown = mesh_object("crown", metaball_mesh("crown", els, resolution=0.08))
    crown = soften(crown, voxel=0.07, smooth_iters=3, target_faces=700)
    crown.data.materials.append(leaf)
    ob = join([trunk, crown], "puff_tree")
    set_point_colors(ob, lambda i, co, n: (0.75 + 0.25 * smoothstep(1.0, 2.2, co.z), 0.75 + 0.25 * smoothstep(1.0, 2.2, co.z), 0.75 + 0.25 * smoothstep(1.0, 2.2, co.z), 1.0 if co.z > 0.95 else 0.0))
    return ob


def main():
    ensure_dirs()
    reset()
    rock = pbr("isle", T.srgb('#b08a66'), rough=0.95)
    rootm = pbr("root", T.srgb('#6b4a2e'), rough=0.9)
    stone = pbr("stone", T.srgb('#c9bfae'), rough=0.9)
    roofm = pbr("roof", T.srgb('#8a7a6a'), rough=0.85)
    cryst = pbr("crystal", T.srgb('#7fd6e0'), rough=0.2, emissive=(0.3, 0.8, 0.9))
    stemm = pbr("stem", T.srgb('#efe3cf'), rough=0.8)
    capm = pbr("cap", T.srgb('#d24fb4'), rough=0.6, emissive=(0.8, 0.2, 0.7))
    marble = pbr("marble", T.srgb('#f2ede4'), rough=0.7)
    dark = pbr("castle", T.srgb('#3a2d52'), rough=0.85)
    bark = pbr("bark", T.srgb('#7a5436'), rough=0.9)
    leaf = pbr("leaf", T.srgb('#86b552'), rough=0.85)
    light = pbr("light", T.srgb('#ffd27a'), rough=0.5, emissive=(1.0, 0.8, 0.4))
    objs = []
    for k in range(3):
        ob, R = isle(k, rock, None)
        rt = roots(k, R, rootm)
        objs += [ob, rt]
    sh, sl = shrine(stone, roofm)
    sl.data.materials.append(light)
    objs += [sh, sl]
    objs.append(crystal(cryst))
    objs += list(mushroom(stemm, capm))
    objs.append(temple(marble))
    objs.append(spire(marble))
    objs.append(castle(dark))
    objs.append(puff_tree(bark, leaf))
    for o in objs:
        print("TRIS", o.name, tri_count([o]))
    export_glb(os.path.join(ASSETS, "galaxy.glb"), objs)
    if "--previews" in ARGS:
        mask_preview_materials(skip=("crystal", "cap", "light"))
        preview_scene(scale=3.0, floor_color=(0.55, 0.5, 0.62))
        # Islands float: lift them clear of the floor, roots along; park the rest out of view.
        isles = [o for o in objs if o.name.startswith("isle")]
        for o in objs:
            if o.name.startswith("roots"):
                o.parent = bpy.data.objects[o.name.replace("roots", "isle")]
            elif o not in isles:
                o.location.x += 1000
        for o in isles:
            o.location.z = 5.5
        preview_row(isles, os.path.join(PREVIEWS, "galaxy_isles.png"), gap=1.0, direction=(0.4, -1.8, 0.1))
        for o in objs:
            if not o.name.startswith(("isle", "roots")):
                o.location.x -= 1000
            if o.name.startswith("isle"):
                o.location.x += 1000
        bpy.data.objects["mush_cap"].parent = bpy.data.objects["mush_stem"]
        bpy.data.objects["shrine_light"].parent = sh
        preview_row([sh, bpy.data.objects["crystal"], bpy.data.objects["mush_stem"], bpy.data.objects["temple"], bpy.data.objects["spire"], bpy.data.objects["castle"], bpy.data.objects["puff_tree"]],
                    os.path.join(PREVIEWS, "galaxy_props.png"), gap=0.8, direction=(0.4, -1.8, 0.5))


if __name__ == "__main__":
    main()
