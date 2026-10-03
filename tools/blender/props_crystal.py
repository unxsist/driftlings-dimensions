"""Crystal Caverns prop kit -> assets/crystal.glb and assets/caverns.glb  (docs/art/ref/world-crystal-caverns.png)

crystal.glb holds the parts below and Gate E's (props_crystal_e.py); every world loads it for its signposts and
link props. caverns.glb holds the living cave (props_crystal_wild.py: gems in the logo's colours, glowing plants,
bats, glow-worms, a fall of light) and the miners' camp (props_crystal_camp.py); only the Crystal Caverns load it.
`--only=living` builds (and previews) just those.

Parts (one object each, pivot at the base centre on the ground unless noted, all at the origin):
  crystal_cluster_a/b/c   pink ~1.2 / teal ~1.6 / violet ~0.9 (wide) clusters on a dark rock base
  crystal_giant           ~5 tall centrepiece: one teal spire, violet + pink companions, rocky base
  geode                   a cracked-open round rock with glowing violet crystals inside (+ a broken half)
  glow_mushrooms          blue glowing mushrooms (emissive caps and gills, pale stems) on a mossy tuft
  glow_moss               a low rock mound under glowing teal moss, pink bulb sprouts and teal fronds
  mine_cart               wood-and-iron cart full of crystals, wheels on axles along Y (gauge = the rail's)
  rail                    straight mine rail, exactly 2.0 long along X, pivot at its centre (tiles end to end)
  crystal_signpost_post   a dark stacked-stone post with a glowing crystal on top
  crystal_signpost_arrow  a slate arrow board with a crystal rim and rune, pivot at its back end,
                          pointing +X, centred at z = 0 (the game hangs it on the post)
  lantern_post            wooden post with an arm, rope lashing and a hanging lantern (glowing glass)
  stalagmite_a/b          rocky spires ~1.5 / ~2.8 tall with a few small crystals
  rope_bridge             ~3.0 long along X, pivot at its centre, plank deck top at z = 0

COLOR_0: rgb = baked ambient occlusion (crystals also darken toward their roots), a = 1.
Materials: rock, crystal_pink, crystal_teal, crystal_violet, geode_rim, mushroom_cap, mushroom_gills,
mushroom_stem, moss, glow_pink, plant, wood, iron, rope, slate, lantern_glow (emissive ones glow in the game).
Units: 1 = one lemming height. Blender Z-up, fronts face -Y.
Run: Blender -b --factory-startup -P tools/blender/props_crystal.py -- [--previews] [--only=name,name]
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix, Euler, noise
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa
import props_tree as T
import props_home as H

ARGS = args()
TAU = 2 * math.pi
RAIL_GAUGE = 0.72        # rail centre to rail centre (y = +-0.36); the cart's wheels sit on it
RAIL_TOP = 0.17          # top of the rails above the ground

ORDER = ["crystal_cluster_a", "crystal_cluster_b", "crystal_cluster_c", "crystal_giant", "geode",
         "glow_mushrooms", "glow_moss", "mine_cart", "rail", "crystal_signpost_post",
         "crystal_signpost_arrow", "lantern_post", "stalagmite_a", "stalagmite_b", "rope_bridge"]


def opt(name, default=None):
    for a in ARGS:
        if a.startswith("--" + name + "="):
            return a.split("=", 1)[1]
    return default


def lin(h):
    return T.srgb(h)


def glow_of(h, k):
    return tuple(c * k for c in lin(h))


# ---------------------------------------------------------------- materials
M = {}


def make_materials():
    M["rock"] = pbr("rock", lin('#474d86'), rough=0.92)
    # deep, saturated gems like the logo's (a pale glow over a pale body washes out to pastel under bloom)
    M["crystal_pink"] = pbr("crystal_pink", lin('#ec3c98'), rough=0.26, emissive=glow_of('#ff48a8', 0.36))
    M["crystal_teal"] = pbr("crystal_teal", lin('#16bccc'), rough=0.26, emissive=glow_of('#1edce4', 0.34))
    M["crystal_violet"] = pbr("crystal_violet", lin('#7e3ee6'), rough=0.26, emissive=glow_of('#9a58ff', 0.38))
    M["geode_rim"] = pbr("geode_rim", lin('#c9b6e4'), rough=0.8)
    M["geode_inner"] = pbr("geode_inner", lin('#5a3aa8'), rough=0.5, emissive=glow_of('#6a44d0', 0.35))
    M["mushroom_cap"] = pbr("mushroom_cap", lin('#3f86e6'), rough=0.6, emissive=glow_of('#3b7fe8', 0.5))
    M["mushroom_gills"] = pbr("mushroom_gills", lin('#b8f1ff'), rough=0.6, emissive=glow_of('#8feaff', 0.9))
    M["mushroom_stem"] = pbr("mushroom_stem", lin('#e6e2f4'), rough=0.8)
    M["moss"] = pbr("moss", lin('#2fa7a8'), rough=0.95, emissive=glow_of('#2fb8b6', 0.38))
    M["moss_pink"] = pbr("moss_pink", lin('#c75a9e'), rough=0.95, emissive=glow_of('#d8559e', 0.34))
    M["glow_pink"] = pbr("glow_pink", lin('#ff86c8'), rough=0.5, emissive=glow_of('#ff72be', 0.85))
    M["plant"] = pbr("plant", lin('#3c8a86'), rough=0.85, emissive=glow_of('#2f9c95', 0.18))
    M["wood"] = pbr("wood", lin('#80553a'), rough=0.9)
    M["iron"] = pbr("iron", lin('#4a4d5e'), rough=0.55, metal=0.55)
    M["rope"] = pbr("rope", lin('#c9a46c'), rough=0.95)
    M["slate"] = pbr("slate", lin('#50589a'), rough=0.85)
    M["lantern_glow"] = pbr("lantern_glow", lin('#f7b84e'), rough=0.4, emissive=glow_of('#e8a23a', 1.0))
    return M


CRYSTAL_MATS = ("crystal_pink", "crystal_teal", "crystal_violet")


# ---------------------------------------------------------------- mesh helpers
def bm_object(name, bm, mat=None, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    if smooth is not None:
        for p in ob.data.polygons:
            p.use_smooth = smooth
    return ob


def xform(ob, M4):
    ob.data.transform(M4)
    return ob


def aim(direction, spin=0.0):
    """rotation matrix taking local +Z to direction, with a spin about it."""
    q = Vector(direction).normalized().to_track_quat('Z', 'Y')
    return q.to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, 'Z')


def hull_rock(name, size, seed, mat, loc=(0, 0, 0), rotz=0.0, n=16, bevel=None, flat=0.45, seg=2):
    """A chunky stone: convex hull of jittered points on an ellipsoid (half extents `size`), a flat
    underside, coplanar facets merged, then every edge bevelled so nothing is sharp. Bottom at loc.z."""
    rnd = random.Random(seed)
    sx, sy, sz = size
    ga = math.pi * (3 - math.sqrt(5))
    pts = []
    for i in range(n):
        u = 1 - 2 * (i + 0.5) / n
        a = i * ga + rnd.uniform(-0.35, 0.35)
        rr = math.sqrt(max(0.0, 1 - u * u))
        k = rnd.uniform(0.84, 1.08)
        p = Vector((rr * math.cos(a) * sx * k, rr * math.sin(a) * sy * k, u * sz * k))
        p.z = max(p.z, -sz * flat)
        pts.append(p)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    res = bmesh.ops.convex_hull(bm, input=vs)
    junk = list({g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)})
    if junk:
        bmesh.ops.delete(bm, geom=junk, context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(7), verts=bm.verts[:], edges=bm.edges[:])
    bv = bevel if bevel is not None else 0.16 * min(sx, sy, sz)
    res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bv, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    bev = set(res["faces"])
    for f in bm.faces:
        f.smooth = f in bev
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for v in bm.verts:
        v.co.z += sz * flat
    ob = bm_object(name, bm, mat, smooth=None)
    xform(ob, Matrix.Translation(loc) @ Matrix.Rotation(rotz, 4, 'Z'))
    return ob


def crystal(name, h, w, mat, seed, sides=6, tip=None, bevel=0.09, root=0.8, cap=True):
    """One faceted crystal along +Z: an irregular n-gon prism (buried `root`*w below 0) with a pointed,
    slightly off-centre tip. Edges chamfered so they catch light, facets flat-shaded.
    Returns (object, per-vertex 0..1 position along the crystal)."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    a0 = rnd.uniform(0, TAU)
    radii = [w * rnd.uniform(0.8, 1.14) for _ in range(sides)]
    angs = [a0 + TAU * j / sides + rnd.uniform(-0.12, 0.12) for j in range(sides)]
    tip_len = w * (tip if tip else rnd.uniform(1.1, 1.8))
    zt = max(h - tip_len, h * 0.3)
    taper = rnd.uniform(0.84, 1.0)
    z0 = -w * root
    bot = [bm.verts.new((math.cos(a) * r, math.sin(a) * r, z0)) for a, r in zip(angs, radii)]
    top = [bm.verts.new((math.cos(a) * r * taper, math.sin(a) * r * taper, zt + rnd.uniform(-0.12, 0.12) * tip_len))
           for a, r in zip(angs, radii)]
    apex = bm.verts.new((rnd.uniform(-0.18, 0.18) * w, rnd.uniform(-0.18, 0.18) * w, h))
    for j in range(sides):
        k = (j + 1) % sides
        bm.faces.new((bot[j], bot[k], top[k], top[j]))
        bm.faces.new((top[j], top[k], apex))
    if cap:
        bm.faces.new(bot[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=w * bevel, segments=1, affect='EDGES', clamp_overlap=True)
    ob = bm_object(name, bm, mat, smooth=False)
    grad = [clamp((v.co.z - z0) / (h - z0)) for v in ob.data.vertices]
    return ob, grad


def rbox(name, size, loc=(0, 0, 0), mat=None, bevel=0.015, seg=1, rot=(0, 0, 0), taper=None):
    """a chamfered box (size = full extents): flat faces, soft smooth-shaded chamfers.
    taper=(sx, sy): scale of the top face relative to the bottom."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        c = v.co
        if taper and c.z > 0:
            c.x *= taper[0]
            c.y *= taper[1]
        v.co = Vector((c.x * size[0], c.y * size[1], c.z * size[2]))
    if bevel > 0:
        res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        bev = set(res["faces"])
        for f in bm.faces:
            f.smooth = f in bev
    ob = bm_object(name, bm, mat, smooth=None)
    xform(ob, Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4())
    return ob


def sweep(name, pts, radii, seg=8, mat=None, caps=(True, True), smooth=True, squash=1.0, twist=0.0):
    """a tube: circles (radius per point) swept along a polyline, parallel-transported frames."""
    pts = [Vector(p) for p in pts]
    if not isinstance(radii, (list, tuple)):
        radii = [radii] * len(pts)
    bm = bmesh.new()
    rings = []
    t_prev = None
    ref = None
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        t = (b - a).normalized()
        if ref is None:
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            u = t.cross(ref).normalized()
        else:
            u = u - t * u.dot(t)
            u.normalize()
        v = t.cross(u)
        ring = []
        for j in range(seg):
            ang = TAU * j / seg + twist * i
            d = u * math.cos(ang) + v * math.sin(ang) * squash
            ring.append(bm.verts.new(p + d * radii[i]))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(seg):
            k = (j + 1) % seg
            bm.faces.new((a[j], a[k], b[k], b[j]))
    if caps[0]:
        bm.faces.new(rings[0][::-1])
    if caps[1]:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_object(name, bm, mat, smooth=smooth)


def bezier_pts(ctrl, n):
    """sample a Catmull-Rom spline through ctrl points into n points."""
    ctrl = [Vector(c) for c in ctrl]
    P = [ctrl[0] * 2 - ctrl[1]] + ctrl + [ctrl[-1] * 2 - ctrl[-2]]
    out = []
    segs = len(ctrl) - 1
    for k in range(n):
        u = k / (n - 1) * segs
        i = min(int(u), segs - 1)
        t = u - i
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        t2, t3 = t * t, t * t * t
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    return out


def blob_mesh(name, elements, mat, voxel, target, smooth_iters=4, bump=0.0, seed=0):
    """metaball blobs -> soft remeshed shell (moss cushions, mounds)."""
    me = metaball_mesh(name, elements, resolution=voxel, threshold=0.6)
    ob = mesh_object(name, me)
    soften(ob, voxel=voxel, smooth_iters=smooth_iters, smooth_factor=0.6, target_faces=target)
    if bump:
        off = Vector((seed * 3.1, seed * 1.3, 0.7))
        for v in ob.data.vertices:
            v.co += v.normal * (noise.noise(v.co * 9.0 + off) * bump + noise.noise(v.co * 23.0 + off) * bump * 0.35)
    ob.data.materials.append(mat)
    return ob


class Kit:
    """collects meshes for one part plus a per-vertex tint list (crystal root darkening)."""

    def __init__(self, name):
        self.name = name
        self.objs = []
        self.tint = []

    def add(self, ob, tint=None):
        n = len(ob.data.vertices)
        self.objs.append(ob)
        self.tint += (tint if tint is not None else [1.0] * n)
        return ob

    def add_tinted(self, ob, rnd, lo=0.8, hi=1.0):
        """one random shade per piece (planks, sleepers) so the wood isn't uniform."""
        return self.add(ob, [rnd.uniform(lo, hi)] * len(ob.data.vertices))

    def add_crystal(self, ob, grad, lo=0.55):
        return self.add(ob, [lo + (1 - lo) * smoothstep(0.0, 0.85, g) for g in grad])

    def join(self):
        if "--breakdown" in ARGS:
            agg = {}
            for o in self.objs:
                k = o.name.rstrip("0123456789_").split("_")[-1]
                agg[k] = agg.get(k, 0) + tri_count([o])
            print("BREAKDOWN", self.name, sorted(agg.items(), key=lambda kv: -kv[1]))
        return join(self.objs, self.name)


def bvh_of(objs):
    bm = bmesh.new()
    for o in objs:
        me = o.data.copy()
        me.transform(o.matrix_world)
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def surface_z(bvh, x, y, top=20.0, miss=0.0):
    hit = bvh.ray_cast(Vector((x, y, top)), Vector((0, 0, -1)), top * 2)
    return hit[0].z if hit[0] is not None else miss


_GROUND = []


def ground():
    if not _GROUND:
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
        for v in bm.verts:
            v.co.z = -0.003
        _GROUND.append(bm_object("_ao_ground", bm))
    return _GROUND[0]


def finish(kit_or_ob, dist=0.4, strength=0.62, rays=18, on_ground=True, mottle=0.0):
    """join, bake AO (+ ground contact), write COLOR_0 = (ao*tint, 1)."""
    if isinstance(kit_or_ob, Kit):
        tint = kit_or_ob.tint
        ob = kit_or_ob.join()
    else:
        ob = kit_or_ob
        tint = [1.0] * len(ob.data.vertices)
    ao = bake_ao(ob, rays=rays, dist=dist, strength=strength, others=[ground()] if on_ground else ())

    def col(i, co, n):
        m = 1.0
        if mottle:
            m = 1.0 - mottle * (0.5 + 0.5 * noise.noise(co * 2.7))
        up = 0.88 + 0.12 * clamp(n.z) if mottle else 1.0
        g = clamp(ao[i] * tint[i] * m * up)
        return (g, g, g, 1.0)
    set_point_colors(ob, col)
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
          "mats", ",".join(m.name for m in ob.data.materials))
    return ob


# ---------------------------------------------------------------- 1. crystal clusters
def rock_base(kit, radius, height, seed, count=4, spread=0.55):
    """a heap of chunky stones: a tall one in the middle (the crystals' root), lower ones round it."""
    rnd = random.Random(seed)
    rocks = []
    a0 = rnd.uniform(0, TAU)
    for k in range(count):
        if k == 0:
            a, d = 0.0, 0.0
            s = (radius * 0.66, radius * 0.58, height * 0.6)
        else:
            a = a0 + TAU * k / (count - 1) + rnd.uniform(-0.4, 0.4)
            d = radius * rnd.uniform(0.5, spread + 0.2)
            f = rnd.uniform(0.34, 0.5)
            s = (radius * f, radius * f * rnd.uniform(0.75, 1.0), height * rnd.uniform(0.3, 0.45))
        ob = hull_rock(f"{kit.name}_rock{k}", s, seed * 31 + k, M["rock"],
                       loc=(math.cos(a) * d, math.sin(a) * d, -s[2] * 0.15), rotz=rnd.uniform(0, TAU), n=14)
        rocks.append(kit.add(ob))
    return rocks


def lean(az, tilt):
    return Vector((math.cos(az) * math.sin(tilt), math.sin(az) * math.sin(tilt), math.cos(tilt)))


def bouquet(H, mat, seed, base_r, wmul=1.0, n_sec=2, n_ter=3, n_small=3, accents=(), tilt_mul=1.0, sec_h=(0.62, 0.76)):
    """crystal specs fanning out of one root, like the concept sheet: a tall one, two companions leaning
    out left and right, shorter ones splaying further, tiny ones on the rock. -> (x, y, h, w, dir, mat, sides)"""
    rnd = random.Random(seed)
    specs = []
    FRONT = -math.pi / 2

    def add(az, tilt, h, w, m, root_k=1.0, sides=None):
        d = lean(az, tilt * tilt_mul)
        r = base_r * (0.03 + 0.28 * min(tilt * tilt_mul, 1.2)) * root_k
        specs.append((math.cos(az) * r, math.sin(az) * r, h, w, d, m, sides or rnd.choice((5, 6, 6, 6))))
    add(math.pi / 2 + rnd.uniform(-0.6, 0.6), rnd.uniform(0.04, 0.1), H, H * 0.15 * wmul, mat, sides=6)
    sec_az = [math.pi + rnd.uniform(-0.25, 0.35), rnd.uniform(-0.35, 0.25), math.pi / 2 + rnd.uniform(-0.4, 0.4)]
    for i in range(n_sec):
        h = H * rnd.uniform(*sec_h)
        add(sec_az[i % 3], rnd.uniform(0.34, 0.5), h, h * 0.2 * wmul, mat)
    ter_az = [FRONT + 0.9, FRONT - 1.0, math.pi / 2 + 0.9, FRONT + 0.1, math.pi / 2 - 1.1]
    for i in range(n_ter):
        h = H * rnd.uniform(0.36, 0.5)
        add(ter_az[i % len(ter_az)] + rnd.uniform(-0.3, 0.3), rnd.uniform(0.58, 0.8), h, h * 0.22 * wmul, mat)
    for i in range(n_small):
        h = H * rnd.uniform(0.18, 0.28)
        add(FRONT + TAU * (i + 0.5) / n_small + rnd.uniform(-0.4, 0.4), rnd.uniform(0.85, 1.1), h, h * 0.25 * wmul, mat,
            root_k=1.6)
    for j, am in enumerate(accents):
        h = H * rnd.uniform(0.14, 0.2)
        add(FRONT + 0.6 + j * 2.6 + rnd.uniform(-0.3, 0.3), rnd.uniform(0.8, 1.05), h, h * 0.27, am, root_k=1.25, sides=5)
    return specs


def grow_crystals(kit, bvh, specs, seed):
    """crystals rooted just under the rock surface at (x, y)."""
    rnd = random.Random(seed)
    for i, (x, y, h, w, d, mat, sides) in enumerate(specs):
        ob, g = crystal(f"{kit.name}_c{i}", h, w, mat, seed * 97 + i, sides=sides, tip=rnd.uniform(1.4, 2.1))
        z = surface_z(bvh, x, y) - w * 0.35
        xform(ob, Matrix.Translation((x, y, z)) @ aim(d, rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.4)


def shard(kit, name, x, y, size, mat, seed, rz=0.0):
    """a small loose crystal lying on the ground."""
    ob, g = crystal(name, size, size * 0.24, mat, seed, sides=5, root=0.3)
    xform(ob, Matrix.Translation((x, y, size * 0.1)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(1.38, 4, 'Y'))
    kit.add_crystal(ob, g, lo=0.75)


def build_cluster(name, total_h, base_r, base_h, mat, accents, seed, shards=2, **kw):
    kit = Kit(name)
    rocks = rock_base(kit, base_r, base_h, seed, count=4)
    bvh = bvh_of(rocks)
    root_z = surface_z(bvh, 0, 0)
    H = total_h - root_z + 0.04
    grow_crystals(kit, bvh, bouquet(H, M[mat], seed, base_r, accents=[M[a] for a in accents], **kw), seed)
    rnd = random.Random(seed + 5)
    for s in range(shards):
        a = -math.pi / 2 + rnd.uniform(-1.3, 1.3)
        d = base_r * rnd.uniform(1.0, 1.2)
        shard(kit, f"{name}_shard{s}", math.cos(a) * d, math.sin(a) * d, H * rnd.uniform(0.1, 0.15), M[mat], seed + s,
              rz=a + rnd.uniform(0.9, 1.6))
    return finish(kit, dist=0.3 * total_h, mottle=0.1)


def build_crystal_cluster_a():
    return build_cluster("crystal_cluster_a", 1.2, 0.5, 0.36, "crystal_pink", ("crystal_violet",), 11)


def build_crystal_cluster_b():
    return build_cluster("crystal_cluster_b", 1.6, 0.52, 0.4, "crystal_teal", ("crystal_violet", "crystal_teal"), 23,
                         wmul=0.95, n_ter=3, n_small=3)


def build_crystal_cluster_c():
    return build_cluster("crystal_cluster_c", 0.9, 0.58, 0.3, "crystal_violet", ("crystal_pink", "crystal_teal"), 37,
                         shards=2, wmul=1.3, n_sec=3, n_ter=4, n_small=2, tilt_mul=1.4, sec_h=(0.66, 0.82))


# ---------------------------------------------------------------- 2. crystal giant
def build_crystal_giant():
    kit = Kit("crystal_giant")
    rocks = rock_base(kit, 1.6, 1.5, 71, count=7, spread=0.6)
    bvh = bvh_of(rocks)
    Tq, V, P = M["crystal_teal"], M["crystal_violet"], M["crystal_pink"]
    FR = -math.pi / 2
    rz = surface_z(bvh, 0, 0.12)
    # (azimuth, tilt, length, width, material, root distance / base radius, sides)
    specs = [
        (math.pi / 2, 0.04, 5.35 - rz, 0.58, Tq, 0.05, 7),     # the spire
        (math.pi + 0.15, 0.27, 3.0, 0.38, V, 0.24, 6),
        (-0.2, 0.33, 2.45, 0.32, P, 0.26, 6),
        (math.pi / 2 + 0.75, 0.42, 2.1, 0.28, Tq, 0.3, 6),
        (math.pi / 2 - 0.85, 0.46, 1.8, 0.24, V, 0.32, 6),
        (FR + 0.55, 0.62, 1.35, 0.2, Tq, 0.42, 6),
        (FR - 0.65, 0.66, 1.25, 0.19, P, 0.42, 6),
        (FR + 0.05, 0.8, 0.85, 0.15, V, 0.55, 5),
        (math.pi - 0.45, 0.85, 0.8, 0.14, Tq, 0.6, 5),
        (0.45, 0.9, 0.7, 0.13, V, 0.62, 5),
        (math.pi / 2 + 1.6, 0.8, 0.9, 0.15, P, 0.55, 6),
        (FR - 1.3, 0.95, 0.5, 0.1, Tq, 0.68, 5),
        (FR + 1.2, 0.95, 0.45, 0.1, P, 0.66, 5),
        (FR - 0.2, 1.0, 0.4, 0.09, Tq, 0.7, 5),
        (math.pi + 0.9, 0.95, 0.45, 0.1, V, 0.68, 5),
    ]
    rnd = random.Random(72)
    for i, (az, tilt, h, w, mat, rr, sides) in enumerate(specs):
        x, y = math.cos(az) * rr * 1.5, math.sin(az) * rr * 1.5
        ob, g = crystal(f"giant_c{i}", h, w, mat, 700 + i, sides=sides, tip=rnd.uniform(1.6, 2.2) if i else 2.4)
        z = surface_z(bvh, x, y) - w * 0.4
        xform(ob, Matrix.Translation((x, y, z)) @ aim(lean(az + rnd.uniform(-0.15, 0.15), tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.38)
    for s, (a, d, sz, m) in enumerate([(FR + 0.45, 1.75, 0.3, Tq)]):
        shard(kit, f"giant_shard{s}", math.cos(a) * d, math.sin(a) * d, sz, m, 90 + s, rz=a + 1.3)
    return finish(kit, dist=1.1, mottle=0.1)


# ---------------------------------------------------------------- 3. geode
def lathe_bm(profile, seg, radial_fn=None):
    """revolve [(r, z, mat_index_of_band_below)] around Z into a bmesh (closed at r == 0 poles)."""
    bm = bmesh.new()
    rings = []
    for i, (r, z, _) in enumerate(profile):
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
            continue
        ring = []
        for j in range(seg):
            phi = TAU * j / seg
            rr, zz = radial_fn(i, r, z, phi) if radial_fn else (r, z)
            ring.append(bm.verts.new((rr * math.cos(phi), rr * math.sin(phi), zz)))
        rings.append(ring)
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        mi = profile[i][2]
        fs = []
        if len(a) == 1:
            fs = [bm.faces.new((a[0], b[(j + 1) % seg], b[j])) for j in range(seg)]
        elif len(b) == 1:
            fs = [bm.faces.new((a[j], a[(j + 1) % seg], b[0])) for j in range(seg)]
        else:
            fs = [bm.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j])) for j in range(seg)]
        for f in fs:
            f.material_index = mi
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm, rings


def geode_half(kit, name, R, seed, axis, loc, n_small=40, n_big=6):
    """a round rock cut open: a chunky bevelled hull with a flat cut face (pale band), the face inset
    and pushed in step by step into a faceted cavity, the cavity lined with violet crystals."""
    rnd = random.Random(seed)
    zc = R * 0.28
    ga = math.pi * (3 - math.sqrt(5))
    pts = []
    n = 26
    for i in range(n):
        u = 1 - 2 * (i + 0.5) / n
        a = i * ga + rnd.uniform(-0.3, 0.3)
        rr = math.sqrt(max(0.0, 1 - u * u))
        k = rnd.uniform(0.88, 1.06)
        p = Vector((rr * math.cos(a) * R * k, rr * math.sin(a) * R * k * 0.95, u * R * k))
        p.z = min(p.z, zc)
        pts.append(p)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    res = bmesh.ops.convex_hull(bm, input=vs)
    junk = list({g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)})
    if junk:
        bmesh.ops.delete(bm, geom=junk, context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(6), verts=bm.verts[:], edges=bm.edges[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=R * 0.07, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    bev = set(res["faces"])
    for f in bm.faces:
        f.smooth = f in bev
        f.material_index = 0
    cut = max((f for f in bm.faces if f.normal.z > 0.97), key=lambda f: f.calc_area())
    cut.material_index = 1
    cut.smooth = False
    # the band: inset the cut face; its inner edge becomes the jagged crack line
    ins = bmesh.ops.inset_region(bm, faces=[cut], thickness=R * 0.075, depth=0.0, use_even_offset=True)
    band = set(ins["faces"])
    for f in band:
        f.material_index = 1
        f.smooth = False
    inner = cut
    # more points on the crack, then jitter them (in the face plane and a little up/down)
    sub = bmesh.ops.subdivide_edges(bm, edges=list(inner.edges), cuts=2, use_grid_fill=False)
    inner = max((f for f in bm.faces if f.material_index == 1 and f not in band), key=lambda f: f.calc_area())
    cen = inner.calc_center_median()
    for v in inner.verts:
        d = v.co - cen
        d.z = 0
        v.co += d * rnd.uniform(-0.16, 0.08)
        v.co.z += R * rnd.uniform(-0.06, 0.02)
    # push the cavity in: three extrusions, each deeper and narrower
    walls = []
    for depth, sc in ((R * 0.14, 0.92), (R * 0.2, 0.8), (R * 0.2, 0.55)):
        ex = bmesh.ops.extrude_face_region(bm, geom=[inner])
        bmesh.ops.delete(bm, geom=[inner], context='FACES_ONLY')
        new_f = [g for g in ex["geom"] if isinstance(g, bmesh.types.BMFace)]
        new_v = [g for g in ex["geom"] if isinstance(g, bmesh.types.BMVert)]
        c = sum((v.co for v in new_v), Vector()) / len(new_v)
        for v in new_v:
            d = v.co - c
            v.co = Vector((c.x + d.x * sc, c.y + d.y * sc, v.co.z - depth + rnd.uniform(-0.03, 0.03) * R))
        inner = new_f[0]
        walls = [f for f in bm.faces if f.material_index == 1 and f not in band]
    for f in walls:
        f.material_index = 2
        f.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = bm_object(name, bm, None, smooth=None)
    for m in (M["rock"], M["geode_rim"], M["geode_inner"]):
        ob.data.materials.append(m)
    # cavity faces: the extruded walls (material 2)
    cav = [p for p in ob.data.polygons if p.material_index == 2]
    for p in cav:
        p.use_smooth = False
    place = Matrix.Translation(loc) @ aim(axis, rnd.uniform(0, TAU))
    tris = []
    for p in cav:
        vs_ = [ob.data.vertices[i].co.copy() for i in p.vertices]
        for k in range(1, len(vs_) - 1):
            a, b, c = vs_[0], vs_[k], vs_[k + 1]
            tris.append((a, b, c, ((b - a).cross(c - a)).length / 2))
    xform(ob, place)
    kit.add(ob, [0.7 if False else 1.0] * len(ob.data.vertices))
    total = sum(t[3] for t in tris)
    up = Vector((0, 0, 1))

    def sample():
        x = rnd.uniform(0, total)
        for a, b, c, ar in tris:
            x -= ar
            if x <= 0:
                break
        u, v = rnd.random(), rnd.random()
        if u + v > 1:
            u, v = 1 - u, 1 - v
        p = a + (b - a) * u + (c - a) * v
        nrm = (b - a).cross(c - a).normalized()
        if nrm.dot(-p) < 0:
            nrm = -nrm
        return p, nrm
    for k in range(n_small + n_big):
        p, nrm = sample()
        big = k < n_big
        depth = clamp((zc - p.z) / (R * 0.6))
        d = (nrm * 0.8 + up * (0.5 + depth)).normalized()
        d = (d + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0))).normalized()
        if big:
            h = R * rnd.uniform(0.4, 0.58)
            p = Vector((p.x * 0.4, p.y * 0.4, p.z)) if depth > 0.5 else p
        else:
            h = R * rnd.uniform(0.12, 0.24) * (0.7 + 0.6 * depth)
        w = h * rnd.uniform(0.24, 0.32)
        c, g = crystal(f"{name}_c{k}", h, w, M["crystal_violet"], seed * 13 + k, sides=6 if big else rnd.choice((4, 5)),
                       tip=rnd.uniform(1.0, 1.5), bevel=0.08 if big else None, root=0.5, cap=False)
        xform(c, place @ Matrix.Translation(p) @ aim(d, rnd.uniform(0, TAU)))
        kit.add_crystal(c, g, lo=0.55)
    return ob


def build_geode():
    kit = Kit("geode")
    geode_half(kit, "geode_main", 0.77, 3, Vector((0, -1, 1.2)), (0, 0, 0), n_small=46, n_big=7)
    geode_half(kit, "geode_bit", 0.27, 8, Vector((-0.4, -0.7, 1.1)), (0.98, -0.36, 0), n_small=9, n_big=1)
    ob = kit.join()
    tint = kit.tint
    # sit it down: flatten a contact patch under each piece, bottoms at z = 0
    for (x0, x1), cut in (((-9, 0.66), 0.1), ((0.66, 9), 0.04)):
        vs = [v for v in ob.data.vertices if x0 <= v.co.x < x1]
        lo = min(v.co.z for v in vs)
        for v in vs:
            v.co.z = max(v.co.z, lo + cut)
    lo = min(v.co.z for v in ob.data.vertices)
    for v in ob.data.vertices:
        v.co.z -= lo
    ob.data.update()
    mats = [p.material_index for p in ob.data.polygons]
    vm = [0] * len(ob.data.vertices)
    for p in ob.data.polygons:
        for i in p.vertices:
            vm[i] = max(vm[i], 1 if p.material_index == 2 else 0)
    ao = bake_ao(ob, rays=20, dist=0.4, strength=0.7, others=[ground()])
    # the cavity lining is a shade darker than the crystals growing out of it
    set_point_colors(ob, lambda i, co, n: (clamp(ao[i] * tint[i]),) * 3 + (1.0,))
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
          "mats", ",".join(m.name for m in ob.data.materials))
    return ob



# ---------------------------------------------------------------- 4. glow mushrooms
def mushroom(kit, name, base, height, cap_r, lean_dir, seed, spots=6, bend=0.12):
    rnd = random.Random(seed)
    lean_dir = Vector(lean_dir)
    top = base + Vector((0, 0, height - cap_r * 0.35)) + lean_dir * height * 0.22
    side = Vector((-lean_dir.y, lean_dir.x, 0)) * bend * height
    ctrl = [base, base + Vector((0, 0, height * 0.35)) + side * 0.6, base + Vector((0, 0, height * 0.7)) - side * 0.3 + lean_dir * height * 0.1, top]
    pts = bezier_pts(ctrl, 7)
    r0 = cap_r * 0.2
    radii = [r0 * f for f in (1.55, 1.2, 1.0, 0.92, 0.86, 0.82, 0.8)]
    kit.add(sweep(f"{name}_stem", pts, radii, seg=7 if cap_r > 0.1 else 5, mat=M["mushroom_stem"], caps=(False, False)))
    # a little skirt under the big caps
    if cap_r > 0.2:
        p = pts[-2]
        sk = H.torus(f"{name}_skirt", r0 * 1.05, r0 * 0.35, (0, 0, 0), M["mushroom_stem"], seg=(10, 4))
        xform(sk, Matrix.Translation(p) @ aim(pts[-1] - pts[-3]) @ Matrix.Diagonal((1, 1, 0.55, 1)))
        kit.add(sk)
    # the cap: a plump dome, rim tucked under, glowing gills beneath
    t = cap_r * rnd.uniform(0.82, 0.95)
    prof = [(0.0, t, 0), (cap_r * 0.5, t * 0.9, 0), (cap_r * 0.84, t * 0.64, 0), (cap_r * 1.0, t * 0.3, 0),
            (cap_r * 0.98, t * 0.06, 1), (cap_r * 0.82, -t * 0.02, 1), (cap_r * 0.4, t * 0.08, 1), (0.0, t * 0.14, 1)]
    off = Vector((seed * 1.3, 0.4, seed * 0.7))

    def rf(i, r, z, phi):
        k = 1 + 0.05 * noise.noise(Vector((math.cos(phi), math.sin(phi), 0)) * 1.5 + off)
        return r * k, z + (0.04 * cap_r * math.sin(phi * 3 + seed) if 3 <= i <= 5 else 0)
    bm, _ = lathe_bm(prof, 16 if cap_r > 0.15 else 11, rf)
    cap = bm_object(f"{name}_cap", bm, None, smooth=True)
    cap.data.materials.append(M["mushroom_cap"])
    cap.data.materials.append(M["mushroom_gills"])
    axis = (pts[-1] - pts[-2]).normalized()
    axis = (axis + lean_dir * 0.25).normalized()
    place = Matrix.Translation(pts[-1] - axis * t * 0.05) @ aim(axis, rnd.uniform(0, TAU))
    xform(cap, place)
    kit.add(cap)
    # pale glowing spots on the dome
    for k in range(spots):
        u = rnd.uniform(0.2, 0.75)
        ph = TAU * k / spots + rnd.uniform(-0.4, 0.4)
        ang = u * math.pi / 2
        loc = Vector((math.cos(ph) * math.sin(ang) * cap_r * 0.99, math.sin(ph) * math.sin(ang) * cap_r * 0.99,
                      t * math.cos(ang) * 0.99))
        rr = cap_r * rnd.uniform(0.13, 0.2)
        sp = uvsphere(f"{name}_spot{k}", 1.0, (8, 3), (0, 0, 0), scale=(rr, rr, rr * 0.4), mat=M["mushroom_gills"])
        nrm = Vector((loc.x / cap_r ** 2, loc.y / cap_r ** 2, loc.z / t ** 2)).normalized()
        xform(sp, place @ Matrix.Translation(loc) @ aim(nrm))
        kit.add(sp)
    return cap


def moss_cushions(name, bvh, spots, seed, voxel=0.025, target=700, bump=0.012):
    """flattened blobs sitting on the surface below each (x, y, r) -> one soft moss shell."""
    els = []
    for (x, y, r) in spots:
        z = surface_z(bvh, x, y)
        m = r
        els.append(dict(type='ELLIPSOID', co=(x, y, z), radius=m * 1.7, size=(1.0, 1.0, 0.42), stiffness=2.0))
    return blob_mesh(name, els, M["moss"], voxel, target, bump=bump, seed=seed)


def build_glow_mushrooms():
    kit = Kit("glow_mushrooms")
    rocks = [hull_rock("gm_rock0", (0.36, 0.28, 0.12), 5, M["rock"], loc=(0.02, 0.06, -0.03), rotz=0.4, n=12, seg=1),
             hull_rock("gm_rock1", (0.2, 0.17, 0.09), 6, M["rock"], loc=(0.34, -0.12, -0.02), rotz=1.2, n=11, seg=1),
             hull_rock("gm_rock2", (0.16, 0.13, 0.07), 7, M["rock"], loc=(-0.34, -0.1, -0.02), rotz=2.0, n=10, seg=1)]
    for r in rocks:
        kit.add(r)
    bvh = bvh_of(rocks)
    kit.add(moss_cushions("gm_moss", bvh, [(0.0, 0.05, 0.2), (0.18, -0.05, 0.14), (-0.2, 0.0, 0.14), (0.34, -0.14, 0.1),
                                            (-0.36, -0.12, 0.08), (0.05, -0.2, 0.1), (-0.05, 0.25, 0.1)], 3,
                          target=420))
    specs = [  # (x, y, height, cap radius, lean)
        (0.0, 0.1, 0.74, 0.27, (-0.15, 0.1, 0)),
        (0.24, -0.02, 0.54, 0.2, (0.45, -0.1, 0)),
        (-0.22, -0.06, 0.42, 0.16, (-0.5, -0.2, 0)),
        (0.14, -0.26, 0.3, 0.12, (0.3, -0.5, 0)),
        (-0.08, -0.3, 0.2, 0.08, (-0.2, -0.6, 0)),
        (0.4, -0.2, 0.18, 0.07, (0.6, -0.1, 0)),
    ]
    for i, (x, y, h, cr, ld) in enumerate(specs):
        z = surface_z(bvh, x, y) - 0.03
        mushroom(kit, f"gm{i}", Vector((x, y, z)), h - z * 0.5, cr, ld, 40 + i, spots=(6, 5, 4, 3, 0, 0)[i])
    return finish(kit, dist=0.25)


# ---------------------------------------------------------------- 5. glow moss
def sprout(kit, name, base, height, lean_dir, seed, bulb_r=0.035):
    """a thin curling stem with a glowing pink bulb (a little bell) at its tip."""
    rnd = random.Random(seed)
    ld = Vector(lean_dir)
    ctrl = [base, base + Vector((0, 0, height * 0.5)) + ld * height * 0.12,
            base + Vector((0, 0, height * 0.9)) + ld * height * 0.35, base + Vector((0, 0, height * 0.95)) + ld * height * 0.5]
    pts = bezier_pts(ctrl, 6)
    kit.add(sweep(f"{name}_st", pts, [0.013, 0.012, 0.011, 0.01, 0.009, 0.008], seg=4, mat=M["plant"], caps=(False, False)))
    tip = pts[-1]
    d = (pts[-1] - pts[-2]).normalized()
    bell = lathe(f"{name}_bell", [(0.0, 0.0), (bulb_r * 0.55, 0.01), (bulb_r, bulb_r * 0.7), (bulb_r * 0.95, bulb_r * 1.35),
                                  (bulb_r * 0.45, bulb_r * 1.75), (0.0, bulb_r * 1.8)], seg=7, mat=M["glow_pink"])
    # bells hang: flip so they droop from the stem tip
    down = (d * 0.4 + Vector((0, 0, -1))).normalized()
    xform(bell, Matrix.Translation(tip) @ aim(-down) @ Matrix.Translation((0, 0, -bulb_r * 1.7)))
    kit.add(bell)


def frond(kit, name, base, length, az, seed, up=0.7):
    """a small curved leaf (flattened, pointed) in the plant material."""
    rnd = random.Random(seed)
    d = Vector((math.cos(az), math.sin(az), 0))
    pts = bezier_pts([base, base + d * length * 0.4 + Vector((0, 0, length * up * 0.8)),
                      base + d * length + Vector((0, 0, length * up * 0.5))], 6)
    radii = [0.004, length * 0.1, length * 0.13, length * 0.11, length * 0.06, 0.003]
    kit.add(sweep(name, pts, radii, seg=4, mat=M["plant"], squash=0.25, caps=(False, False)))


def lumps(bvh, rnd, n, box, r_rng, zsize=0.7, min_nz=0.35):
    """n round blobs on the upward-facing surface inside box (x0, x1, y0, y1)."""
    out = []
    tries = 0
    while len(out) < n and tries < n * 20:
        tries += 1
        x, y = rnd.uniform(box[0], box[1]), rnd.uniform(box[2], box[3])
        hit = bvh.ray_cast(Vector((x, y, 5)), Vector((0, 0, -1)), 10)
        if hit[0] is None or hit[1].z < min_nz:
            continue
        r = rnd.uniform(*r_rng)
        out.append(dict(type='ELLIPSOID', co=tuple(hit[0]), radius=r * 1.7, size=(1.0, 1.0, zsize), stiffness=2.0))
    return out


def build_glow_moss():
    kit = Kit("glow_moss")
    rocks = [hull_rock("mo_rock0", (0.5, 0.36, 0.21), 15, M["rock"], loc=(-0.1, 0.05, -0.04), rotz=0.3, n=13, seg=1),
             hull_rock("mo_rock1", (0.34, 0.28, 0.16), 16, M["rock"], loc=(0.42, -0.05, -0.03), rotz=1.3, n=12, seg=1),
             hull_rock("mo_rock2", (0.26, 0.22, 0.11), 17, M["rock"], loc=(-0.55, -0.12, -0.02), rotz=2.2, n=11, seg=1)]
    for r in rocks:
        kit.add(r)
    bvh = bvh_of(rocks)
    rnd = random.Random(19)
    # teal cushions: a few broad flat pads, many small round lumps on top (rock shows between them)
    els = lumps(bvh, rnd, 16, (-0.5, 0.55, -0.2, 0.25), (0.07, 0.11), zsize=0.75, min_nz=0.6)
    els += lumps(bvh, rnd, 22, (-0.66, 0.66, -0.32, 0.32), (0.035, 0.065), zsize=0.85, min_nz=0.5)
    moss = blob_mesh("mo_moss", els, M["moss"], 0.022, 950, smooth_iters=2, bump=0.006, seed=7)
    kit.add(moss)
    # rose moss patches
    mb = bvh_of([moss] + rocks)
    pink = lumps(mb, rnd, 6, (-0.35, 0.05, -0.3, 0.1), (0.04, 0.065), zsize=0.85)
    pink += lumps(mb, rnd, 4, (0.3, 0.6, -0.2, 0.2), (0.035, 0.06), zsize=0.85)
    kit.add(blob_mesh("mo_pink", pink, M["moss_pink"], 0.02, 320, smooth_iters=2, bump=0.004, seed=9))
    moss_bvh = bvh_of(kit.objs[-2:] + rocks)
    for i, (x, y, h, lx, ly) in enumerate([(-0.18, 0.02, 0.3, -0.3, 0.2), (-0.1, 0.1, 0.22, 0.3, 0.3),
                                           (-0.26, -0.06, 0.17, -0.2, -0.4), (0.42, 0.0, 0.22, 0.3, 0.1),
                                           (0.48, -0.1, 0.15, 0.4, -0.3), (0.34, 0.08, 0.14, -0.2, 0.4),
                                           (-0.55, -0.1, 0.14, -0.4, -0.2), (0.06, -0.16, 0.13, 0.1, -0.5)]):
        z = surface_z(moss_bvh, x, y) - 0.01
        sprout(kit, f"mo_sp{i}", Vector((x, y, z)), h, (lx, ly, 0), 60 + i, bulb_r=0.03 + 0.012 * (h > 0.18))
    for c, (x, y) in enumerate([(0.14, -0.1), (-0.4, 0.12)]):
        z = surface_z(moss_bvh, x, y) - 0.01
        for k in range(4):
            frond(kit, f"mo_fr{c}_{k}", Vector((x, y, z)), rnd.uniform(0.13, 0.19), k * TAU / 4 + rnd.uniform(-0.4, 0.4), 80 + k)
    # one small teal crystal peeking out of the moss
    ob, g = crystal("mo_cr", 0.24, 0.05, M["crystal_teal"], 5, sides=5)
    xform(ob, Matrix.Translation((0.5, 0.1, surface_z(bvh, 0.5, 0.1) - 0.03)) @ aim((0.35, 0.3, 1)))
    kit.add_crystal(ob, g)
    return finish(kit, dist=0.22)


# ---------------------------------------------------------------- 6/7. mine cart and rail
def wheel(name, r, w, mat, seg=12):
    """a flanged cart wheel around local Z (the axle): tread, a flange on the inner (-Z) side, recessed web, hub."""
    prof = [(0.0, w * 0.75, 0), (r * 0.22, w * 0.75, 0), (r * 0.3, w * 0.45, 0), (r * 0.72, w * 0.35, 0),
            (r * 0.8, w * 0.5, 0), (r, w * 0.5, 0), (r, -w * 0.3, 0), (r * 1.13, -w * 0.4, 0), (r * 1.13, -w * 0.5, 0),
            (r * 0.3, -w * 0.5, 0), (0.0, -w * 0.5, 0)]
    bm, _ = lathe_bm(prof, seg)
    ob = bm_object(name, bm, mat, smooth=True)
    return ob


def build_rail():
    kit = Kit("rail")
    rnd = random.Random(7)
    g = RAIL_GAUGE / 2
    sl_h = 0.075
    for i, x in enumerate((-0.75, -0.25, 0.25, 0.75)):
        L = 1.08 + rnd.uniform(-0.04, 0.04)
        kit.add_tinted(rbox(f"rl_sleeper{i}", (0.24 + rnd.uniform(-0.02, 0.02), L, sl_h + rnd.uniform(-0.008, 0.004)), (x + rnd.uniform(-0.02, 0.02), rnd.uniform(-0.03, 0.03), sl_h / 2 - 0.006),
                            M["wood"], bevel=0.02, rot=(rnd.uniform(-0.02, 0.02), 0, rnd.uniform(-0.06, 0.06))), rnd, 0.72, 1.0)
        for sy in (-1, 1):  # tie plate + two spike heads each side of the rail
            kit.add(rbox(f"rl_plate{i}{sy}", (0.11, 0.15, 0.012), (x, sy * g, sl_h + 0.005), M["iron"], bevel=0.004))
            for dy in (-0.05, 0.05):
                kit.add(rbox(f"rl_spike{i}{sy}{dy}", (0.03, 0.03, 0.025), (x + 0.028 * (1 if dy > 0 else -1), sy * g + dy, sl_h + 0.018), M["iron"], bevel=0.006))
    for sy in (-1, 1):  # the rails: foot, web, head; exactly 2.0 long
        y = sy * g
        base = sl_h + 0.011
        kit.add(rbox(f"rl_foot{sy}", (2.0, 0.085, 0.02), (0, y, base + 0.01), M["iron"], bevel=0.006))
        kit.add(rbox(f"rl_web{sy}", (2.0, 0.032, 0.05), (0, y, base + 0.04), M["iron"], bevel=0.005))
        kit.add(rbox(f"rl_head{sy}", (2.0, 0.066, 0.038), (0, y, RAIL_TOP - 0.019), M["iron"], bevel=0.012))
    # a few pebbles between the sleepers
    for k, (x, y) in enumerate([(-0.5, -0.12), (-0.46, 0.5), (0.02, 0.2), (0.05, -0.47), (0.5, -0.05), (0.54, 0.44)]):
        kit.add(hull_rock(f"rl_peb{k}", (0.055, 0.045, 0.03), 300 + k, M["rock"], loc=(x + rnd.uniform(-0.05, 0.05), y, -0.01),
                          rotz=rnd.uniform(0, TAU), n=8, seg=1))
    return finish(kit, dist=0.18)


def build_mine_cart():
    kit = Kit("mine_cart")
    rnd = random.Random(31)
    g = RAIL_GAUGE / 2
    wr = 0.135
    # wheels (axles along Y) and axles
    for sx in (-1, 1):
        x = sx * 0.34
        for sy in (-1, 1):
            w = wheel(f"mc_wheel{sx}{sy}", wr, 0.055, M["iron"], seg=12)
            # local Z (axle) -> +-Y, flange toward the cart's middle
            xform(w, Matrix.Translation((x, sy * g, wr * 1.13)) @ aim((0, sy, 0)))
            kit.add(w)
        kit.add(sweep(f"mc_axle{sx}", [(x, -g + 0.02, wr * 1.13), (x, g - 0.02, wr * 1.13)], 0.022, seg=6, mat=M["iron"]))
    # chassis: two iron beams and bearing blocks
    z_ch = wr * 1.13 + 0.05
    for sy in (-1, 1):
        kit.add(rbox(f"mc_beam{sy}", (1.0, 0.07, 0.06), (0, sy * (g - 0.08), z_ch), M["iron"], bevel=0.012))
    # the tub: planked, flaring toward the top
    zb, zt = z_ch + 0.03, 0.66
    bot = (0.94, 0.6)
    top = (1.18, 0.84)
    th = 0.05
    kit.add_tinted(rbox("mc_floor", (bot[0], bot[1], 0.05), (0, 0, zb + 0.025), M["wood"], bevel=0.012), rnd)
    rows = 3
    for side in range(4):
        along_x = side < 2
        s_ = 1 if side % 2 == 0 else -1
        for r in range(rows):
            f0, f1 = r / rows, (r + 1) / rows
            fm = (f0 + f1) / 2
            z = zb + (zt - zb) * fm
            half_w = (bot[1] + (top[1] - bot[1]) * fm) / 2 if along_x else (bot[0] + (top[0] - bot[0]) * fm) / 2
            length = (bot[0] + (top[0] - bot[0]) * fm) if along_x else (bot[1] + (top[1] - bot[1]) * fm)
            flare = math.atan2((top[1] - bot[1]) / 2 if along_x else (top[0] - bot[0]) / 2, zt - zb)
            hgt = (zt - zb) / rows / math.cos(flare) - 0.012
            jit = rnd.uniform(-0.008, 0.008)
            if along_x:
                ob = rbox(f"mc_plank{side}{r}", (length + 0.02, th, hgt), (0, 0, 0), M["wood"], bevel=0.014)
                xform(ob, Matrix.Translation((rnd.uniform(-0.01, 0.01), s_ * (half_w - th / 2 + 0.01), z + jit)) @ Matrix.Rotation(-s_ * flare, 4, 'X')
                      @ Matrix.Rotation(rnd.uniform(-0.015, 0.015), 4, 'Y'))
            else:
                ob = rbox(f"mc_plank{side}{r}", (th, length - 0.06, hgt), (0, 0, 0), M["wood"], bevel=0.014)
                xform(ob, Matrix.Translation((s_ * (half_w - th / 2 + 0.005), rnd.uniform(-0.01, 0.01), z + jit)) @ Matrix.Rotation(s_ * flare, 4, 'Y')
                      @ Matrix.Rotation(rnd.uniform(-0.015, 0.015), 4, 'X'))
            kit.add_tinted(ob, rnd, 0.74, 1.0)
    # iron: corner straps and a rim band round the top
    for sx in (-1, 1):
        for sy in (-1, 1):
            a = Vector((sx * (bot[0] / 2 + 0.005), sy * (bot[1] / 2 + 0.005), zb - 0.02))
            b = Vector((sx * (top[0] / 2 + 0.01), sy * (top[1] / 2 + 0.01), zt + 0.01))
            kit.add(sweep(f"mc_corner{sx}{sy}", [a, b], 0.03, seg=4, mat=M["iron"], twist=0.0))
    rim_z = zt + 0.005
    for sy in (-1, 1):
        kit.add(rbox(f"mc_rimx{sy}", (top[0] + 0.07, 0.07, 0.05), (0, sy * (top[1] / 2 + 0.0), rim_z), M["iron"], bevel=0.014))
    for sx in (-1, 1):
        kit.add(rbox(f"mc_rimy{sx}", (0.07, top[1] + 0.0, 0.05), (sx * (top[0] / 2 + 0.0), 0, rim_z), M["iron"], bevel=0.014))
    # a hitch loop at the front
    hk = H.torus("mc_hitch", 0.05, 0.014, (0, 0, 0), M["iron"], seg=(10, 4))
    xform(hk, Matrix.Translation((top[0] / 2 + 0.045, 0, zb + 0.12)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    kit.add(hk)
    # the load: a rubble heap and a crown of crystals
    rub = hull_rock("mc_rubble", (top[0] * 0.47, top[1] * 0.45, 0.2), 55, M["rock"], loc=(0, 0, zt - 0.17), n=12, seg=1)
    kit.add(rub)
    rb = bvh_of([rub])
    mats = [M["crystal_teal"], M["crystal_pink"], M["crystal_violet"]]
    load = [(0.02, 0.04, 0.36, 0.085, 0.08, 0), (-0.2, 0.08, 0.32, 0.075, 0.38, 1), (0.22, -0.04, 0.32, 0.075, 0.4, 2),
            (-0.06, -0.16, 0.27, 0.065, 0.5, 1), (0.1, 0.18, 0.27, 0.065, 0.48, 0), (-0.36, -0.08, 0.24, 0.06, 0.62, 2),
            (0.38, 0.1, 0.24, 0.06, 0.62, 0), (0.18, -0.2, 0.2, 0.055, 0.72, 2), (-0.2, 0.22, 0.2, 0.055, 0.72, 0),
            (0.36, -0.18, 0.16, 0.05, 0.85, 1), (-0.38, 0.18, 0.16, 0.05, 0.85, 1), (-0.36, -0.22, 0.15, 0.045, 0.9, 0),
            (0.4, 0.26, 0.14, 0.045, 0.9, 2), (-0.05, 0.28, 0.16, 0.05, 0.85, 2), (0.02, -0.3, 0.15, 0.05, 0.9, 0)]
    for i, (x, y, h, w, tilt, mi) in enumerate(load):
        az = math.atan2(y, x) if (x or y) else 0.0
        h, w = h * 0.85, w * 0.9
        ob, gr = crystal(f"mc_c{i}", h, w, mats[mi], 400 + i, sides=6 if h > 0.22 else 5, tip=rnd.uniform(1.3, 1.9),
                         bevel=0.09 if h > 0.17 else None, cap=False)
        z = surface_z(rb, x, y, miss=zt) - w * 0.4
        xform(ob, Matrix.Translation((x, y, z)) @ aim(lean(az + rnd.uniform(-0.3, 0.3), tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, gr, lo=0.5)
    return finish(kit, dist=0.3)


# ---------------------------------------------------------------- 8. crystal signpost
def build_crystal_signpost_post():
    kit = Kit("crystal_signpost_post")
    rnd = random.Random(88)
    z = 0.0
    # (half width, stone height): stacked by hand, a little off-centre each
    for k, (r, h) in enumerate([(0.36, 0.52), (0.26, 0.62), (0.22, 0.6), (0.21, 0.52), (0.24, 0.36)]):
        sz = h / 1.45
        st = hull_rock(f"sp_stone{k}", (r, r * rnd.uniform(0.85, 0.95), sz), 120 + k, M["rock"],
                       loc=(rnd.uniform(-0.025, 0.025), rnd.uniform(-0.025, 0.025), z - 0.02), rotz=rnd.uniform(0, TAU), n=13,
                       seg=2 if k in (0, 4) else 1)
        kit.add(st)
        z = max(v.co.z for v in st.data.vertices) - 0.06
    top = z
    # the beacon: a teal crystal seated in the top stone, two small companions
    for i, (h, w, az, tilt) in enumerate([(0.56, 0.1, 0.0, 0.05), (0.3, 0.065, 2.3, 0.5), (0.24, 0.055, -1.9, 0.6)]):
        ob, g = crystal(f"sp_c{i}", h, w, M["crystal_teal"], 130 + i, sides=6, tip=1.8)
        xform(ob, Matrix.Translation((math.cos(az) * 0.06 * (i > 0), math.sin(az) * 0.06 * (i > 0), top - 0.04))
              @ aim(lean(az, tilt), rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.5)
    # the foot: a few stones, a tuft of glowing moss, two little crystals
    foot = []
    for k, (x, y, r) in enumerate([(0.36, -0.12, 0.17), (-0.32, -0.2, 0.14), (0.05, 0.38, 0.15), (-0.3, 0.22, 0.1)]):
        foot.append(kit.add(hull_rock(f"sp_foot{k}", (r, r * 0.85, r * 0.6), 140 + k, M["rock"], loc=(x, y, -0.01),
                                      rotz=rnd.uniform(0, TAU), n=10, seg=1)))
    bvh = bvh_of(kit.objs[:5] + foot)
    els = lumps(bvh, rnd, 16, (-0.5, 0.5, -0.45, 0.45), (0.035, 0.065), zsize=0.8, min_nz=0.5)
    els = [e for e in els if e["co"][2] < 0.5]
    kit.add(blob_mesh("sp_moss", els, M["moss"], 0.02, 360, smooth_iters=2, bump=0.004, seed=4))
    for i, (x, y, h, az) in enumerate([(-0.33, -0.08, 0.2, math.pi + 0.3), (0.28, 0.2, 0.15, 0.6)]):
        ob, g = crystal(f"sp_fc{i}", h, h * 0.25, M["crystal_teal" if i else "crystal_violet"], 150 + i, sides=5)
        xform(ob, Matrix.Translation((x, y, surface_z(bvh, x, y) - 0.03)) @ aim(lean(az, 0.5)))
        kit.add_crystal(ob, g)
    return finish(kit, dist=0.35, mottle=0.1)


def slab(name, outline, y0, y1, mat, bevel=0.012, seg=1):
    """extrude an XZ outline between y0 and y1 (a flat board), all edges softened."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in outline]
    b = [bm.verts.new((x, y1, z)) for x, z in outline]
    n = len(outline)
    bm.faces.new(a[::-1])
    bm.faces.new(b)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        bev = set(res["faces"])
        for f in bm.faces:
            f.smooth = f in bev
    return bm_object(name, bm, mat, smooth=None)


def arrow_outline(L, Hh, head, grow=0.0, rnd=None, jit=0.0):
    """an arrow board pointing +X from x = 0: a slightly tapered plank, a pointed head."""
    body = L - head
    pts = [(0.0 - grow, -Hh * 0.46 - grow), (body * 0.5, -Hh * 0.5 - grow), (body, -Hh * 0.5 - grow),
           (L + grow * 1.6, 0.0), (body, Hh * 0.5 + grow), (body * 0.5, Hh * 0.52 + grow), (0.0 - grow, Hh * 0.48 + grow)]
    if rnd:
        pts = [(x + rnd.uniform(-jit, jit), z + rnd.uniform(-jit, jit)) for x, z in pts]
    return pts


def serrate(outline, step, amp, rnd):
    """split each edge into ~step pieces and push every other point outward: a crystalline, toothed rim."""
    cx = sum(p[0] for p in outline) / len(outline)
    cz = sum(p[1] for p in outline) / len(outline)
    out = []
    n = len(outline)
    for i in range(n):
        a = Vector(outline[i])
        b = Vector(outline[(i + 1) % n])
        e = b - a
        k = max(1, int(e.length / step))
        nrm = Vector((e.y, -e.x)).normalized()
        if nrm.dot(a - Vector((cx, cz))) < 0:
            nrm = -nrm
        for j in range(k):
            p = a + e * (j / k)
            if j % 2 == 1:
                p = p + nrm * amp * rnd.uniform(0.6, 1.2)
            out.append((p.x, p.y))
    return out


def build_crystal_signpost_arrow():
    kit = Kit("crystal_signpost_arrow")
    rnd = random.Random(99)
    L, Hh, head = 1.0, 0.34, 0.26
    # the crystal edge: a slightly bigger glowing core showing all round the slate faces
    core = slab("sa_core", arrow_outline(L, Hh, head, grow=0.006, rnd=rnd, jit=0.005), -0.03, 0.03, M["crystal_teal"], bevel=0.012)
    for p in core.data.polygons:
        p.use_smooth = False
    kit.add_crystal(core, [1.0] * len(core.data.vertices))
    inner = arrow_outline(L - 0.05, Hh - 0.07, head - 0.03, rnd=rnd, jit=0.008)
    inner = [(x + 0.012, z) for x, z in inner]
    for sy in (-1, 1):
        sl = slab(f"sa_slate{sy}", inner, 0.0, sy * 0.058, M["slate"], bevel=0.014, seg=2)
        kit.add(sl)
    # a glowing double chevron carved on both faces
    for sy in (-1, 1):
        for c, x0 in enumerate((0.36, 0.52)):
            for up in (-1, 1):
                ob = rbox(f"sa_rune{sy}{c}{up}", (0.13, 0.012, 0.03), (0, 0, 0), M["crystal_teal"], bevel=0.005)
                xform(ob, Matrix.Translation((x0, sy * 0.061, up * 0.04)) @ Matrix.Rotation(up * 0.72, 4, 'Y'))
                kit.add(ob)
    # a few crystal points breaking out of the edges
    for i, (x, z, az, h) in enumerate([(0.16, Hh * 0.47, 0.3, 0.14), (0.25, Hh * 0.47, -0.35, 0.1), (0.62, Hh * 0.49, 0.5, 0.08),
                                       (0.1, -Hh * 0.45, math.pi + 0.4, 0.09), (0.58, -Hh * 0.49, math.pi - 0.3, 0.11),
                                       (0.02, Hh * 0.2, -1.2, 0.08)]):
        ob, g = crystal(f"sa_pt{i}", h, h * 0.28, M["crystal_teal"], 170 + i, sides=5, root=0.8)
        d = Vector((math.sin(az) * 0.5, 0, math.cos(az) * (1 if z > 0 else -1)))
        xform(ob, Matrix.Translation((x, 0, z)) @ aim(d, rnd.uniform(0, TAU)))
        kit.add_crystal(ob, g, lo=0.7)
    return finish(kit, dist=0.12, on_ground=False)


# ---------------------------------------------------------------- 9. lantern post
def lantern(kit, name, top, scale=1.0):
    """a small iron lantern hanging from `top` (its ring): roof, frame, glowing glass, base."""
    s = scale
    x, y, z = top
    ring = H.torus(f"{name}_ring", 0.035 * s, 0.009 * s, (0, 0, 0), M["iron"], seg=(10, 4))
    xform(ring, Matrix.Translation((x, y, z - 0.03 * s)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    kit.add(ring)
    zr = z - 0.06 * s
    roof = lathe(f"{name}_roof", [(0.0, zr), (0.03 * s, zr - 0.01 * s), (0.13 * s, zr - 0.09 * s), (0.135 * s, zr - 0.11 * s),
                                  (0.0, zr - 0.11 * s)], seg=4, mat=M["iron"])
    xform(roof, Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.pi / 4, 4, 'Z'))
    for p in roof.data.polygons:
        p.use_smooth = False
    kit.add(roof)
    zg0, zg1 = zr - 0.37 * s, zr - 0.11 * s
    glass = rbox(f"{name}_glass", (0.15 * s, 0.15 * s, zg1 - zg0), (x, y, (zg0 + zg1) / 2), M["lantern_glow"], bevel=0.02 * s)
    kit.add(glass, [1.0] * len(glass.data.vertices))
    for sx in (-1, 1):
        for sy in (-1, 1):
            kit.add(rbox(f"{name}_bar{sx}{sy}", (0.025 * s, 0.025 * s, zg1 - zg0 + 0.02 * s),
                         (x + sx * 0.08 * s, y + sy * 0.08 * s, (zg0 + zg1) / 2), M["iron"], bevel=0.006 * s))
    kit.add(rbox(f"{name}_base", (0.2 * s, 0.2 * s, 0.04 * s), (x, y, zg0 - 0.015 * s), M["iron"], bevel=0.01 * s))
    kit.add(rbox(f"{name}_foot", (0.1 * s, 0.1 * s, 0.03 * s), (x, y, zg0 - 0.045 * s), M["iron"], bevel=0.008 * s))
    return (x, y, (zg0 + zg1) / 2)


def rope_wrap(kit, name, center, axis, r, turns=3, pitch=0.03, thick=0.016):
    """a few coils of rope round a post/beam (axis), as one swept helix."""
    axis = Vector(axis).normalized()
    M4 = Matrix.Translation(center) @ aim(axis)
    pts = []
    n = turns * 10
    for k in range(n + 1):
        a = TAU * k / 10
        pts.append(M4 @ Vector((math.cos(a) * r, math.sin(a) * r, (k / n - 0.5) * pitch * turns)))
    kit.add(sweep(name, pts, thick, seg=5, mat=M["rope"]))


def build_lantern_post():
    kit = Kit("lantern_post")
    rnd = random.Random(41)
    post_h = 2.36
    kit.add_tinted(rbox("lp_post", (0.17, 0.16, post_h), (0, 0, post_h / 2 - 0.02), M["wood"], bevel=0.03, seg=2,
                        taper=(0.86, 0.86), rot=(0.012, -0.01, 0.1)), rnd, 0.85, 0.95)
    arm_z = 2.12
    kit.add_tinted(rbox("lp_arm", (0.86, 0.12, 0.11), (0.3, 0, arm_z), M["wood"], bevel=0.025, seg=2, rot=(0, 0.02, 0)), rnd, 0.9, 1.0)
    # a diagonal brace, pegged at both ends
    a, b = Vector((0.05, 0, 1.64)), Vector((0.5, 0, arm_z - 0.05))
    d = b - a
    brace = rbox("lp_brace", (d.length + 0.06, 0.08, 0.07), (0, 0, 0), M["wood"], bevel=0.018)
    xform(brace, Matrix.Translation((a + b) / 2) @ Matrix.Rotation(-math.atan2(d.z, d.x), 4, 'Y'))
    kit.add_tinted(brace, rnd, 0.8, 0.9)
    rope_wrap(kit, "lp_wrap0", (0.0, 0, arm_z - 0.02), (0, 0, 1), 0.105, turns=3, pitch=0.035)
    rope_wrap(kit, "lp_wrap1", (0.52, 0, arm_z), (1, 0, 0), 0.078, turns=2, pitch=0.035, thick=0.014)
    # the hanging lantern
    hx = 0.64
    kit.add(sweep("lp_rope", [(hx, 0, arm_z - 0.05), (hx, 0, arm_z - 0.2), (hx, 0, arm_z - 0.3)], 0.012, seg=5, mat=M["rope"]))
    c = lantern(kit, "lp_lantern", (hx, 0, arm_z - 0.3), 1.0)
    print("LANTERN_LIGHT lantern_post %.2f %.2f %.2f" % c)
    # footing stones and a little moss
    foot = [kit.add(hull_rock(f"lp_stone{k}", (r, r * 0.85, r * 0.6), 60 + k, M["rock"], loc=(x, y, -0.01), rotz=rnd.uniform(0, TAU), n=10, seg=1))
            for k, (x, y, r) in enumerate([(0.22, -0.13, 0.19), (-0.2, -0.12, 0.16), (0.04, 0.24, 0.17), (-0.24, 0.18, 0.11), (0.3, 0.16, 0.1)])]
    bvh = bvh_of(foot)
    els = lumps(bvh, rnd, 9, (-0.35, 0.35, -0.3, 0.35), (0.03, 0.055), zsize=0.8, min_nz=0.5)
    kit.add(blob_mesh("lp_moss", els, M["moss"], 0.02, 260, smooth_iters=2, bump=0.004, seed=6))
    ob, g = crystal("lp_c", 0.2, 0.05, M["crystal_pink"], 61, sides=5)
    xform(ob, Matrix.Translation((0.3, 0.02, 0.06)) @ aim((0.6, -0.2, 1)))
    kit.add_crystal(ob, g)
    return finish(kit, dist=0.3)


# ---------------------------------------------------------------- 10. stalagmites
def spire_hull(name, H, R0, seed, mat, loc=(0, 0, 0), lean_v=(0.0, 0.0), sides=6, tip_r=0.05, bevel=None):
    """a chunky rock spire: convex hull of jittered rings narrowing to a blunt tip, bevelled soft."""
    rnd = random.Random(seed)
    pts = []
    ts = [0.0, 0.16, 0.38, 0.6, 0.8, 1.0]
    wob = Vector((0, 0, 0))
    for t in ts:
        r = R0 * (1 - t) ** 1.1 + tip_r
        wob += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * R0 * 0.06
        c = Vector((lean_v[0] * t * t, lean_v[1] * t * t, 0)) + wob * (t > 0)
        a0 = rnd.uniform(0, TAU)
        n = sides if t < 0.95 else 3
        for j in range(n):
            a = a0 + TAU * j / n + rnd.uniform(-0.3, 0.3)
            rr = r * rnd.uniform(0.7, 1.18)
            pts.append(Vector((c.x + math.cos(a) * rr, c.y + math.sin(a) * rr, H * t + (rnd.uniform(-0.04, 0.04) * H if 0 < t < 1 else 0))))
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    res = bmesh.ops.convex_hull(bm, input=vs)
    junk = list({g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)})
    if junk:
        bmesh.ops.delete(bm, geom=junk, context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(5), verts=bm.verts[:], edges=bm.edges[:])
    res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel or R0 * 0.12, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    bev = set(res["faces"])
    for f in bm.faces:
        f.smooth = f in bev
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = bm_object(name, bm, mat, smooth=None)
    xform(ob, Matrix.Translation(loc))
    return ob


def hull_from_points(name, pts, mat, bevel, seg=2, angle=5):
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    res = bmesh.ops.convex_hull(bm, input=vs)
    junk = list({g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)})
    if junk:
        bmesh.ops.delete(bm, geom=junk, context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(angle), verts=bm.verts[:], edges=bm.edges[:])
    res = bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    bev = set(res["faces"])
    for f in bm.faces:
        f.smooth = f in bev
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_object(name, bm, mat, smooth=None)


def tiered_spire(kit, name, H, R0, seed, base=(0, 0), lean_v=(0, 0), tiers=4, sides=7):
    """a rock pinnacle in tiers: each tier a rough frustum flaring a little at its top, the next one set
    in narrower (a ledge), the axis wandering, the last tier a blunt point. Returns ledge points."""
    rnd = random.Random(seed)

    def R(t):
        return R0 * max(0.0, 1 - t) ** 0.95 + R0 * 0.07
    fr = [0.0]
    w = [1.25 ** -k for k in range(tiers)]
    acc = 0.0
    for k in range(tiers):
        acc += w[k] / sum(w)
        fr.append(acc)
    ledges = []
    slant = [rnd.uniform(0, TAU) for _ in range(tiers + 1)]
    for k in range(tiers):
        t0, t1 = fr[k], fr[k + 1]
        z0, z1 = H * t0 - (0.03 if k == 0 else H * 0.02), H * t1
        c0 = Vector((base[0] + lean_v[0] * t0 * t0, base[1] + lean_v[1] * t0 * t0, 0))
        c1 = Vector((base[0] + lean_v[0] * t1 * t1, base[1] + lean_v[1] * t1 * t1, 0))
        c0 += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * R0 * 0.05 * (k > 0)
        pts = []
        last = k == tiers - 1
        # ledges are slanted: ring heights tip toward a random direction (shared by the ring above/below)
        rings = [(z0, c0, R(t0) * (0.9 if k else 1.08), slant[k] if k else None),
                 ((z0 + z1) / 2, (c0 + c1) / 2, R((t0 + t1) / 2) * 1.0, None)]
        if not last:
            rings.append((z1, c1, R(t1) * 1.14, slant[k + 1]))
        for (z, c, r, sl) in rings:
            a0 = rnd.uniform(0, TAU)
            for j in range(sides):
                a = a0 + TAU * j / sides + rnd.uniform(-0.3, 0.3)
                rr = r * rnd.uniform(0.78, 1.12)
                zz = z + rnd.uniform(-0.03, 0.03) * H / tiers
                if sl is not None:
                    zz += math.cos(a - sl) * r * 0.45
                pts.append(Vector((c.x + math.cos(a) * rr, c.y + math.sin(a) * rr, zz)))
        if last:
            tip = Vector((c1.x, c1.y, H))
            pts += [tip + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), -rnd.uniform(0, 0.5))) * R0 * 0.08 for _ in range(3)]
        ob = hull_from_points(f"{name}_tier{k}", pts, M["rock"], bevel=R(t1) * 0.14 + R0 * 0.02, seg=2 if k < 1 else 1)
        kit.add(ob)
        if not last:
            ledges.append((z1, c1, R(t1) * 1.14))
    return ledges


def stalagmite(name, H, R0, seed, tiers, twins, feet, clusters):
    """a knobbly rock spire with ledges, leaning twin spires, a few stones at its foot, and small crystal
    clusters growing out of its ledges and sides."""
    kit = Kit(name)
    rnd = random.Random(seed)
    lv = (rnd.uniform(-0.08, 0.08) * H, rnd.uniform(-0.04, 0.04) * H)
    ledges = tiered_spire(kit, name, H, R0, seed, lean_v=lv, tiers=tiers)
    for k, (x, y, h, r) in enumerate(twins):
        tiered_spire(kit, f"{name}_twin{k}", h, r, seed + 10 + k, base=(x, y), lean_v=(x * 0.5, y * 0.5), tiers=2, sides=6)
    for k, (x, y, rr) in enumerate(feet):
        kit.add(hull_rock(f"{name}_foot{k}", (rr, rr * 0.85, rr * 0.6), seed + 30 + k, M["rock"], loc=(x, y, -0.02),
                          rotz=rnd.uniform(0, TAU), n=10, seg=1))
    bvh = bvh_of(kit.objs)
    for k, (tier, az, sizes, m) in enumerate(clusters):
        # sit each cluster on a ledge top (tier index) or at the foot (-1): drop a ray onto it
        d = Vector((math.cos(az), math.sin(az), 0))
        if tier >= 0:
            z1, c1, rl = ledges[tier]
            o = c1 + d * rl * 0.9 + Vector((0, 0, z1 + 1.0))
        else:
            o = d * R0 * 1.3 + Vector((0, 0, 1.0))
        p = Vector((o.x, o.y, surface_z(bvh, o.x, o.y, top=o.z, miss=0.0)))
        for j, h in enumerate(sizes):
            a2 = az + (0.0, 0.65, -0.65, 1.2)[j] + rnd.uniform(-0.12, 0.12)
            ob, g = crystal(f"{name}_c{k}{j}", h, h * 0.25, M[m], seed * 7 + k * 5 + j, sides=5 if h < 0.25 else 6, tip=1.7)
            dd = lean(a2, 0.45 + 0.22 * j + rnd.uniform(-0.08, 0.08))
            q = p + Vector((math.cos(a2), math.sin(a2), 0)) * h * 0.12 * j - Vector((0, 0, h * 0.08))
            xform(ob, Matrix.Translation(q) @ aim(dd, rnd.uniform(0, TAU)))
            kit.add_crystal(ob, g, lo=0.45)
    ob = kit.join()
    tint = kit.tint
    ao = bake_ao(ob, rays=18, dist=0.45, strength=0.65, others=[ground()])
    off = Vector((seed * 0.37, 1.3, 0.2))

    def col(i, co, n):
        # soft horizontal strata on the rock (crystals only get their root darkening)
        band = 0.9 + 0.1 * math.sin(co.z * 8.0 + noise.noise(co * 1.5 + off) * 2.2) if tint[i] >= 1.0 else 1.0
        up = 0.86 + 0.14 * clamp(n.z) if tint[i] >= 1.0 else 1.0
        g = clamp(ao[i] * tint[i] * band * up)
        return (g, g, g, 1.0)
    set_point_colors(ob, col)
    d = ob.dimensions
    print("TRIS", ob.name, tri_count([ob]), "dims %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
          "mats", ",".join(m.name for m in ob.data.materials))
    return ob


def build_stalagmite_a():
    return stalagmite("stalagmite_a", 1.52, 0.34, 201, 3,
                      twins=[(0.3, -0.08, 0.62, 0.15)], feet=[(-0.32, -0.16, 0.12), (0.02, 0.34, 0.1)],
                      clusters=[(-1, -1.9, (0.4, 0.28, 0.2), "crystal_teal"), (0, 2.6, (0.24, 0.17), "crystal_violet")])


def build_stalagmite_b():
    return stalagmite("stalagmite_b", 2.82, 0.54, 202, 4,
                      twins=[(0.52, 0.1, 1.25, 0.22), (-0.46, -0.24, 0.8, 0.17)],
                      feet=[(0.3, -0.52, 0.16), (-0.58, 0.24, 0.14)],
                      clusters=[(-1, -1.35, (0.62, 0.44, 0.3), "crystal_violet"), (0, -2.3, (0.38, 0.26), "crystal_teal"),
                                (1, -0.4, (0.26, 0.18), "crystal_pink"), (0, 1.9, (0.3, 0.2), "crystal_teal")])


# ---------------------------------------------------------------- 11. rope bridge
def build_rope_bridge():
    kit = Kit("rope_bridge")
    rnd = random.Random(12)
    L = 3.0
    half = L / 2
    W = 1.5          # plank length (across the deck)
    py = 0.8         # posts / rails at y = +-py
    n = 14
    pitch = (L - 0.3) / (n - 1)
    for i in range(n):
        x = -half + 0.15 + i * pitch + rnd.uniform(-0.012, 0.012)
        wx = rnd.uniform(0.15, 0.175)
        ln = W + rnd.uniform(-0.06, 0.04)
        th = 0.06
        kit.add_tinted(rbox(f"rb_plank{i}", (wx, ln, th), (x, rnd.uniform(-0.03, 0.03), -th / 2 + rnd.uniform(-0.006, 0.0)),
                            M["wood"], bevel=0.014, rot=(rnd.uniform(-0.012, 0.012), rnd.uniform(-0.02, 0.02), rnd.uniform(-0.04, 0.04))),
                       rnd, 0.7, 1.0)
    # stringer ropes under the plank ends, posts at the four corners, sagging hand ropes, hangers
    for sy in (-1, 1):
        y = sy * 0.66
        kit.add(sweep(f"rb_string{sy}", [(-half - 0.02, y, -0.075), (0, y, -0.085), (half + 0.02, y, -0.075)], 0.028, seg=6, mat=M["rope"]))
    top_z = 1.0
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * half, sy * py
            h = top_z + 0.08 + rnd.uniform(-0.03, 0.03)
            post = lathe(f"rb_post{sx}{sy}", [(0.0, -0.5), (0.085, -0.5), (0.09, -0.1), (0.082, h - 0.08), (0.06, h - 0.01), (0.0, h + 0.01)],
                         seg=8, mat=M["wood"], radial_fn=lambda rr, zz, phi: (rr * (1 + 0.06 * math.sin(phi * 3 + zz * 4)), zz))
            xform(post, Matrix.Translation((x, y, 0)) @ Matrix.Rotation(rnd.uniform(-0.03, 0.03), 4, 'X') @ Matrix.Rotation(sx * 0.04, 4, 'Y'))
            kit.add_tinted(post, rnd, 0.8, 0.95)
            kit.add(H.torus(f"rb_wrap{sx}{sy}", 0.094, 0.024, (x, y, top_z - 0.1), M["rope"], seg=(9, 4)))
            kit.add(H.torus(f"rb_wrapb{sx}{sy}", 0.098, 0.024, (x, y, -0.07), M["rope"], seg=(9, 4)))

    def rail_z(x):
        return top_z - 0.1 - 0.34 * (1 - (x / half) ** 2)
    for sy in (-1, 1):
        y = sy * py
        pts = [(x, y + sy * 0.0, rail_z(x)) for x in [-half + L * k / 16 for k in range(17)]]
        kit.add(sweep(f"rb_rail{sy}", pts, 0.026, seg=6, mat=M["rope"]))
        for k in range(1, 6):
            x = -half + L * k / 6
            yy = sy * (py - 0.02)
            kit.add(sweep(f"rb_hang{sy}{k}", [(x, yy, rail_z(x) - 0.01), (x, sy * 0.68, -0.07)], 0.012, seg=4, mat=M["rope"],
                          caps=(False, False)))
    # little lanterns hung on two of the posts
    for sx, sy in ((-1, -1), (1, 1)):
        x, y = sx * half, sy * py
        c = lantern(kit, f"rb_lantern{sx}", (x + sx * 0.02, y - sy * 0.17, top_z + 0.02), 0.62)
        kit.add(rbox(f"rb_hook{sx}", (0.03, 0.2, 0.03), (x, y - sy * 0.09, top_z + 0.03), M["iron"], bevel=0.008))
        print("LANTERN_LIGHT rope_bridge %.2f %.2f %.2f" % c)
    return finish(kit, dist=0.3, on_ground=False)


BUILD = {
    "crystal_cluster_a": build_crystal_cluster_a,
    "crystal_cluster_b": build_crystal_cluster_b,
    "crystal_cluster_c": build_crystal_cluster_c,
    "crystal_giant": build_crystal_giant,
    "geode": build_geode,
    "glow_mushrooms": build_glow_mushrooms,
    "glow_moss": build_glow_moss,
    "mine_cart": build_mine_cart,
    "rail": build_rail,
    "crystal_signpost_post": build_crystal_signpost_post,
    "crystal_signpost_arrow": build_crystal_signpost_arrow,
    "lantern_post": build_lantern_post,
    "stalagmite_a": build_stalagmite_a,
    "stalagmite_b": build_stalagmite_b,
    "rope_bridge": build_rope_bridge,
}


# ---------------------------------------------------------------- previews
def setup_bloom():
    sc = bpy.context.scene
    try:
        ng = bpy.data.node_groups.new("crystal_comp", "CompositorNodeTree")
        ng.interface.new_socket("Image", in_out='OUTPUT', socket_type='NodeSocketColor')
        rl = ng.nodes.new("CompositorNodeRLayers")
        gl = ng.nodes.new("CompositorNodeGlare")
        gl.inputs["Type"].default_value = 'Bloom'
        gl.inputs["Threshold"].default_value = 0.7
        gl.inputs["Strength"].default_value = 0.6
        gl.inputs["Size"].default_value = 0.6
        out = ng.nodes.new("NodeGroupOutput")
        ng.links.new(rl.outputs["Image"], gl.inputs["Image"])
        ng.links.new(gl.outputs[0], out.inputs[0])
        sc.compositing_node_group = ng
    except Exception as e:  # previews still work without bloom
        print("BLOOM setup failed:", e)


def cavern_preview_scene():
    sc = preview_scene(floor_color=(0.014, 0.016, 0.04), world=(0.035, 0.045, 0.13), scale=1.0)
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
    sc.view_settings.exposure = -0.1
    try:
        sc.view_settings.look = 'AgX - Punchy'
    except Exception:
        pass
    # preview-only: base * COLOR_0, a touch more glow than the game's factor-1 emissive (the game adds bloom)
    mask_preview_materials(sheen=0.1)
    for m in bpy.data.materials:
        if m.use_nodes and m.node_tree.nodes.get("Principled BSDF") and not m.name.startswith("preview_"):
            b = m.node_tree.nodes["Principled BSDF"]
            if b.inputs["Emission Strength"].default_value > 0:
                b.inputs["Emission Strength"].default_value = 1.2
    setup_bloom()
    return sc


BASE_LIGHTS = {"key": ((-2.2, -2.6, 3.0), 520), "fill": ((3.0, -1.6, 1.4), 170), "rim": ((0.8, 3.2, 2.4), 420)}


def relight(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (lo + hi) / 2
    s = max((hi - lo).length / 1.6, 0.6)
    for nm, (loc, e) in BASE_LIGHTS.items():
        lo_ = bpy.data.objects.get(nm)
        if lo_ is None:
            continue
        p = Vector((c.x, c.y, 0)) + Vector(loc) * s
        lo_.location = p
        d = Vector((c.x, c.y, c.z * 0.6)) - p
        lo_.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        lo_.data.energy = e * s * s * 0.55
        lo_.data.size = 2.0 * s


VIEW = {"crystal_signpost_arrow": dict(direction=(0.35, -1.8, 0.45)),
        "rail": dict(direction=(0.9, -1.4, 1.1))}


def render_part(ob, parts, direction=(0.9, -1.7, 0.85), lens=50, margin=1.12, res=760):
    names = {o.name for o in parts}
    if (ob.name.endswith("_glow") and ob.name[:-5] in names) or (ob.name.endswith("_window") and ob.name[:-7] in names):
        return       # shown with its part
    mates = (ob.name + "_glow", ob.name + "_window")
    for o in parts:
        o.hide_render = o is not ob and o.name not in mates
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    lo_z = min((ob.matrix_world @ Vector(c)).z for c in ob.bound_box)
    lift = max(0.0, -lo_z) + (0.02 if lo_z < -0.01 else 0.0)
    shown = [o for o in parts if o is ob or o.name in mates]
    for o in shown:
        o.location.z += lift
    bpy.context.view_layer.update()
    relight([ob])
    cam = frame_camera([ob], direction=direction, lens=lens, margin=margin)
    nm = ob.name if ob.name.startswith("crystal_") else "crystal_" + ob.name
    render_to(os.path.join(PREVIEWS, nm + ".png"), cam)
    bpy.data.objects.remove(cam)
    for o in shown:
        o.location.z -= lift
    for o in parts:
        o.hide_render = False


def preview_grid(parts, path, rows, gap=0.45, row_gap=2.4, direction=(0.1, -1.6, 1.15), res=1800):
    """all parts in rows (back row first), lifted clear of the floor where they reach below z = 0."""
    saved = [(o.location.copy()) for o in parts]
    by = {o.name: o for o in parts}
    y = 0.0
    placed = []
    for r, names in enumerate(rows):
        objs = [by[n] for n in names if n in by]
        if not objs:
            continue
        ext = []
        for o in objs:
            xs = [c[0] for c in o.bound_box]
            ys = [c[1] for c in o.bound_box]
            zs = [c[2] for c in o.bound_box]
            ext.append((min(xs), max(xs), min(ys), max(ys), min(zs)))
        total = sum(e[1] - e[0] for e in ext) + gap * (len(objs) - 1)
        depth = max(e[3] - e[2] for e in ext)
        x = -total / 2
        y -= depth / 2
        for o, e in zip(objs, ext):
            o.location = (x - e[0], y - (e[2] + e[3]) / 2, max(0.0, -e[4]) + (0.02 if e[4] < -0.01 else 0.0))
            x += e[1] - e[0] + gap
            placed.append(o)
        y -= depth / 2 + row_gap
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = int(res * 0.6)
    relight(placed)
    cam = frame_camera(placed, direction=direction, lens=55, margin=0.97)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(path, cam)
    bpy.data.objects.remove(cam)
    for o, l in zip(parts, saved):
        o.location = l


def main():
    ensure_dirs()
    reset()
    make_materials()
    E.materials()
    WILD.materials()
    CAMP.materials()
    only = opt("only")
    if only == "living":     # just the living cave and the camp (previews of the new parts)
        only = ",".join(WILD.W_ORDER + CAMP.C_ORDER)
    names = [n for n in ORDER + E.E_ORDER + WILD.W_ORDER + CAMP.C_ORDER if n in BUILD and (not only or n in only.split(","))]
    parts = [BUILD[n]() for n in names]
    if _GROUND:
        bpy.data.objects.remove(_GROUND[0])
    for o in parts:
        o.location = (0, 0, 0)
    hubs = E.hub_objects()
    if not only:
        # the living cave and the camp go in their own kit (caverns.glb): only the Crystal Caverns load it,
        # while every world loads crystal.glb (its signposts and link props)
        living = set(WILD.W_ORDER + CAMP.C_ORDER)
        export_glb(os.path.join(ASSETS, "crystal.glb"), [o for o in parts if o.name not in living] + hubs)
        export_glb(os.path.join(ASSETS, "caverns.glb"), [o for o in parts if o.name in living])
    if "--previews" in ARGS:
        cavern_preview_scene()
        for o in parts:
            render_part(o, parts, **VIEW.get(o.name, {}))
        if not only:
            old = [o for o in parts if o.name in ORDER]
            preview_grid(old, os.path.join(PREVIEWS, "crystal_parts.png"), [ORDER[:7], ORDER[7:]])
            E.previews(parts, PREVIEWS, os.path.join(REPO, "docs", "gateE", "art"), save_jpg)
        new = [os.path.join(PREVIEWS, (o.name if o.name.startswith("crystal_") else "crystal_" + o.name) + ".png") for o in parts
               if o.name in WILD.W_ORDER + CAMP.C_ORDER and not o.name.endswith("_glow") and not o.name.endswith("_window")]
        if new:
            contact_sheet(new, os.path.join(PREVIEWS, "crystal_living_parts.png"), cols=6,
                          labels=[os.path.basename(p)[8:-4] for p in new])


import props_crystal_e as E      # noqa: E402  (Gate E: light mechanics, rune stones, grotto pieces)
E.register(sys.modules[__name__])
import props_crystal_wild as WILD    # noqa: E402  (the living cave: gems in the logo's colours, plants, bats, light)
WILD.register(sys.modules[__name__])
import props_crystal_camp as CAMP    # noqa: E402  (the miners' camp: tent, crates, barrels, campfire, dwarf door)
CAMP.register(sys.modules[__name__], WILD)


if __name__ == "__main__":
    main()
