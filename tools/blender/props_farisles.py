"""Far islands kit -> assets/farisles.glb

The other floating islands far off in the sky round a level (world/backdrop.ts), after the
mockups' sky full of castle villages, cottages with lit windows and waterfalls
(docs/art/ref/ui-hud-lantern-felt.png, ui-main-menu-lantern-felt.png). Each island is light on
triangles but rich in silhouette: a grassy top on deep, craggy, stratified rock roots ending in
hanging tips, with what stands on it.

Heroes (mid-distance, <= 12k tris each):
  fi_castle     castle village: a keep and round towers with conical roofs and flags on a craggy
                hill, crenellated walls, cottages round it, trees, two waterfalls
  fi_windmill   windmill hamlet: a stone tower mill with sails, cottages, a barn, a golden field
  fi_temple     temple and ruins: a columned temple, a domed rotunda, broken columns, an arch, cypresses
  fi_spire      tall spire island: a narrow, deep crag with a slender tower and a needle roof
  fi_forest     forest island: felt pines and round trees round a cottage, lanterns
The lagoon (Coral Cove):
  fi_palms      a sandy islet with a grove of palms, a beach hut and a little lagoon
  fi_lighthouse a rocky islet with a striped lighthouse (its lamp lit) and the keeper's cottage
  fi_sandbar    a long, low sandbar with two palms, driftwood and a tide pool
Small ones (far, <= 2k tris each):
  fi_rock_tree  a tiny rock with a single tree and a lantern
  fi_hut        a small isle with a hut and two trees
  fi_pines      a small isle with three pines
  fi_watch      a small isle with a lone watchtower and a cottage (far castle silhouettes)
  fi_shard      a bare rock shard with a grassy cap
Each `<isle>_window` is that island's glowing glass (windows, lanterns), its own part with the same
pivot. Empties `<isle>_fall<k>` mark the lip a waterfall pours from (scale = its width).

Every island is authored at the origin: the top rim at z = 0, the roots hanging below.
COLOR_0: rgb = albedo (the Meadow look) x baked occlusion, a = what the surface is (the game
recolours by it per world): 0 rock, 0.2 grass, 0.4 foliage, 0.6 walls, 0.8 roofs, 1 wood/accents.
Units: 1 = one Driftling height. Blender Z-up (the exporter converts to glTF Y-up).
Run: Blender -b --factory-startup -P tools/blender/props_farisles.py -- [--previews]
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

ARGS = args()
TAU = 2 * math.pi
CLS = {"rock": 0.0, "grass": 0.2, "leaf": 0.4, "wall": 0.6, "roof": 0.8, "accent": 1.0}


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return Vector(tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c))


# The Meadow look (golden hour): the game recolours walls, roofs and stone for the Cloud Sea.
C = {
    "grass": "#86a83e", "grass2": "#a4b848", "grass3": "#5f8a34", "lip": "#6e9636",
    "soil": "#7e5038", "rockA": "#ae8672", "rockB": "#8c665a", "rockC": "#c89e82", "rockDeep": "#5c4054",
    "moss": "#5e8a3a", "vine": "#4a6e30",
    "plaster": "#f4dfb4", "plaster2": "#efd2a2", "stone": "#e2cca4", "stone2": "#cdb48c", "timber": "#6b4632",
    "terracotta": "#c4603e", "rust": "#a8483a", "slate": "#56679a", "teal": "#3f8c8c", "thatch": "#d4a24c", "plum": "#7c4a78",
    "leaf": "#6c9c3a", "leaf2": "#88ae46", "leaf3": "#4f7c34", "pine": "#3c6c46", "pine2": "#365f52", "trunk": "#6e4a32",
    "flag_red": "#d84a46", "flag_gold": "#f2b432", "flag_teal": "#36c0b8", "water": "#8adcec", "field": "#e0b850",
    "sail": "#f2e6cc", "wood": "#8a603e", "marble": "#f2ece2", "gold": "#e8b440",
    "sand": "#f0d49c", "sand2": "#f8e4b4", "sand3": "#e2bc80", "sand_lip": "#d8a874", "frond": "#4f9a3c", "frond2": "#6cb848",
    "palm_trunk": "#a87c52", "stripe_red": "#d8463e", "stripe_white": "#f6efe4", "lagoon": "#4fd8d0",
}
ROOFS = ["terracotta", "rust", "slate", "teal", "thatch", "plum"]

SOLID = None
GLASS = None


# ---------------------------------------------------------------- painting and assembly
def paint(ob, col, cls, var=0.06, seed=0.0, fn=None):
    """Remember each vertex's albedo (linear rgb) and class for the island's COLOR_0."""
    base = srgb(C.get(col, col)) if isinstance(col, str) else Vector(col)
    out = []
    for v in ob.data.vertices:
        c = fn(v.co, v.normal, base) if fn else base
        k = 1.0 + var * noise.noise(v.co * 0.7 + Vector((seed * 13.1, seed * 7.7, 0)))
        out += [c[0] * k, c[1] * k, c[2] * k]
    ob["vc"] = out
    ob["cls"] = CLS[cls]
    ob.data.materials.clear()
    ob.data.materials.append(SOLID)
    return ob


def flat(ob):
    for p in ob.data.polygons:
        p.use_smooth = False
    return ob


class Isle:
    """What one island is made of: solid parts, glowing glass, waterfall lips."""

    def __init__(self, name, body):
        self.name = name
        self.body = body
        self.parts = [body.ob]
        self.glass = []
        self.falls = []

    def add(self, *obs):
        self.parts += obs

    def glow(self, *obs):
        for o in obs:
            o.data.materials.clear()
            o.data.materials.append(GLASS)
        self.glass += obs

    def finish(self, ao_dist=1.4, ao_strength=0.55):
        cols, clss = [], []
        for o in self.parts:
            n = len(o.data.vertices)
            vc = list(o["vc"])
            assert len(vc) == 3 * n, (o.name, len(vc), n)
            cols += vc
            vcls = o.get("vcls")
            clss += list(vcls) if vcls is not None else [o["cls"]] * n
        ob = join(self.parts, self.name)
        ao = bake_ao(ob, rays=10, dist=ao_dist, strength=ao_strength)
        set_point_colors(ob, lambda i, co, n: (cols[3 * i] * ao[i], cols[3 * i + 1] * ao[i], cols[3 * i + 2] * ao[i], clss[i]))
        out = [ob]
        if self.glass:
            w = join(self.glass, self.name + "_window")
            set_point_colors(w, lambda i, co, n: (1.0, 1.0, 1.0, 1.0))
            out.append(w)
        for k, (p, width) in enumerate(self.falls):
            e = bpy.data.objects.new(f"{self.name}_fall{k}", None)
            e.empty_display_size = 0.5
            e.location = p
            e.scale = (width, width, width)
            link(e)
            out.append(e)
        return out


# ---------------------------------------------------------------- the island body
class Body:
    """A floating island: a gently domed grassy top with an overhanging lip, soil under it, then
    stratified, craggy rock narrowing down to hanging tips."""

    def __init__(self, name, R, depth, seed, dome=0.6, seg=40, rings=12, chunks=3, lumpy=1.0, tips=0.35, top=("grass", "grass2", "grass3", "lip")):
        self.R, self.depth, self.seed, self.dome, self.top = R, depth, seed, dome, top
        r = random.Random(seed)
        self.ph = [r.uniform(0, TAU) for _ in range(4)]
        self.amp = [r.uniform(0.06, 0.12) * lumpy, r.uniform(0.04, 0.08) * lumpy, r.uniform(0.02, 0.05) * lumpy, 0.025 * lumpy]
        self.off = Vector((r.uniform(-50, 50), r.uniform(-50, 50), r.uniform(-50, 50)))
        parts = [self.lathe(name + "_main", seg, rings, 1.0, depth, (0, 0), top=True)]
        # Secondary roots hanging off-centre: the mockups' several tips.
        a0 = r.uniform(0, TAU)
        for k in range(chunks):
            a = a0 + TAU * k / max(chunks, 1) + r.uniform(-0.5, 0.5)
            rho = r.uniform(0.38, 0.62)
            rc = r.uniform(0.26, 0.4) * (1 - 0.1 * k)
            dk = depth * r.uniform(0.4, 0.8) * (1 - 0.08 * k)
            parts.append(self.lathe(f"{name}_chunk{k}", max(10, seg // 2), max(5, rings // 2), rc, dk,
                                    (math.cos(a) * rho * R, math.sin(a) * rho * R), top=False, z0=-1.5 - r.uniform(0, depth * 0.25)))
        vcls = []
        for o in parts:
            for v in o.data.vertices:
                vcls.append(CLS["grass"] if v.co.z > -0.45 else CLS["rock"])
        self.ob = join(parts, name)
        cols = []
        for v in self.ob.data.vertices:
            c = self.colour(v.co)
            cols += [c[0], c[1], c[2]]
        self.ob["vc"] = cols
        self.ob["vcls"] = vcls
        self.ob["cls"] = 0.0
        self.ob.data.materials.clear()
        self.ob.data.materials.append(SOLID)
        # Smooth shaded (flat facets would split every vertex: four times the vertices for a
        # look the strata colours and the ragged silhouette already give, far off).
        shade_smooth(self.ob)

    def outline(self, phi):
        a, ph = self.amp, self.ph
        return 1 + a[0] * math.sin(2 * phi + ph[0]) + a[1] * math.sin(3 * phi + ph[1]) + a[2] * math.sin(5 * phi + ph[2]) + a[3] * math.sin(9 * phi + ph[3])

    def bump(self, x, y):
        return 0.12 * noise.noise(Vector((x * 0.25, y * 0.25, 0)) + self.off)

    def topz(self, x, y):
        """The height of the grassy top at (x, y)."""
        phi = math.atan2(y, x)
        rr = min(1.0, math.hypot(x, y) / (self.R * self.outline(phi)))
        return self.dome * (1 - rr * rr) + self.bump(x, y) * (1 - rr)

    def rim(self, phi, k=1.0):
        """A point on the top's rim (k < 1: that far in from it)."""
        rr = self.R * self.outline(phi) * k
        x, y = math.cos(phi) * rr, math.sin(phi) * rr
        return Vector((x, y, self.topz(x, y)))

    def crag(self, phi, z, s):
        p = Vector((math.cos(phi) * 1.7, math.sin(phi) * 1.7, z * 0.32)) + self.off
        n = noise.noise(p) * 0.22 + noise.noise(p * 2.7) * 0.09
        # Strata: ledges every ~1.6 units.
        st = ((-z) * 0.62 + 0.3 * noise.noise(p * 0.5)) % 1.0
        return 1 + (n - 0.12 * st) * s

    def lathe(self, name, seg, rings, rscale, depth, centre, top, z0=-1.2):
        R = self.R * rscale
        prof = []
        if top:
            for rs in (0.0, 0.3, 0.55, 0.78, 0.92, 1.0):
                prof.append((rs, None))
            prof += [(1.035, -0.22), (1.0, -0.55), (0.975, -1.1)]
        else:
            prof += [(0.9, z0)]
        for i in range(1, rings + 1):
            t = i / (rings + 1)
            # Bulgy at first, then narrowing quickly to a long point.
            rs = (1 - t) ** 1.05 * (0.98 + 0.09 * math.sin(i * 2.3 + self.seed))
            prof.append((rs * (0.95 if top else 0.9), z0 - t * (depth + z0)))
        prof.append((0.0, -depth))
        bm = bmesh.new()
        ringv = []
        for idx, (rs, z) in enumerate(prof):
            ring = []
            if rs < 1e-6:
                zz = self.topz(*centre) if z is None else z
                if z is not None:
                    zz += noise.noise(Vector((centre[0], centre[1], z)) * 0.3 + self.off) * 0.6
                ringv.append([bm.verts.new((centre[0], centre[1], zz))])
                continue
            for j in range(seg):
                phi = TAU * j / seg
                out = self.outline(phi) if rscale == 1.0 else (1 + 0.1 * math.sin(3 * phi + self.ph[1]))
                if z is None:
                    x = centre[0] + math.cos(phi) * R * rs * out
                    y = centre[1] + math.sin(phi) * R * rs * out
                    ring.append(bm.verts.new((x, y, self.topz(x, y))))
                else:
                    zz = z + (0.55 * noise.noise(Vector((phi * 2.5, z * 0.25, 3)) + self.off) if z < -1.5 else 0)
                    k = self.crag(phi, zz, 1.0 if z < -0.6 else 0.25)
                    x = centre[0] + math.cos(phi) * R * rs * out * k
                    y = centre[1] + math.sin(phi) * R * rs * out * k
                    ring.append(bm.verts.new((x, y, zz)))
            ringv.append(ring)
        for a, b in zip(ringv, ringv[1:]):
            if len(a) == 1:
                for j in range(seg):
                    bm.faces.new((a[0], b[j], b[(j + 1) % seg]))
            elif len(b) == 1:
                for j in range(seg):
                    bm.faces.new((a[j], b[0], a[(j + 1) % seg]))
            else:
                for j in range(seg):
                    bm.faces.new((a[j], b[j], b[(j + 1) % seg], a[(j + 1) % seg]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        return mesh_object(name, me)

    def colour(self, co):
        z = co.z
        p = co * 0.35 + self.off
        if z > -0.45:
            n = noise.noise(p * 1.4)
            g1, g2, g3, lip = self.top
            c = srgb(C[g1]).lerp(srgb(C[g2]), smoothstep(-0.2, 0.5, n))
            c = c.lerp(srgb(C[g3]), smoothstep(0.1, 0.6, -noise.noise(p * 3.1)) * 0.6)
            if z < -0.05:
                c = c.lerp(srgb(C[lip]), 0.6)
            return c
        if z > -1.15:
            return srgb(C["soil"]) * (0.9 + 0.15 * noise.noise(p * 4))
        band = math.sin(z * 1.9 + noise.noise(p) * 1.6)
        c = srgb(C["rockA"]).lerp(srgb(C["rockB"]), smoothstep(-0.3, 0.7, band))
        # Dark seams between the strata.
        c = c * (1 - 0.28 * smoothstep(0.8, 0.98, abs(math.sin(z * 0.95 + 0.4 + noise.noise(p * 0.7) * 0.8))))
        c = c.lerp(srgb(C["rockC"]), smoothstep(0.5, 0.95, math.sin(z * 0.9 + 1.3 + noise.noise(p * 0.6))) * 0.7)
        t = smoothstep(-1.2, -self.depth, z)
        c = c.lerp(srgb(C["rockDeep"]), t * 0.65)
        # Moss streaks running down from the lip.
        m = smoothstep(0.15, 0.55, noise.noise(Vector((math.atan2(co.y, co.x) * 3, 0, z * 0.12)) + self.off)) * smoothstep(-5.5, -1.3, z)
        return c.lerp(srgb(C["moss"]), m * 0.75)


# ---------------------------------------------------------------- shapes
def mesh_from(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    return mesh_object(name, me)


def place(ob, x, y, z, rot=0.0, s=1.0):
    ob.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Scale(s, 4))
    return ob


def bx(name, sx, sy, sz, cz=None):
    """A box sx x sy x sz standing on z = 0 (or centred on cz)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz + (sz / 2 if cz is None else cz)))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return flat(mesh_object(name, me))


def cone(name, r0, r1, h, seg=8, z0=0.0, smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=h)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for v in bm.verts:
        v.co.z += h / 2 + z0
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = mesh_object(name, me)
    for p in ob.data.polygons:
        p.use_smooth = smooth
    return ob


def gable(name, w, d, h, over=0.25):
    """A pitched roof along X: w long, d deep at the eaves, h high; closed underneath."""
    W, D = w / 2 + over * 0.6, d / 2 + over
    verts = [(-W, -D, 0), (W, -D, 0), (W, D, 0), (-W, D, 0), (-W, 0, h), (W, 0, h)]
    faces = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
    return flat(mesh_from(name, verts, faces))


def blob(name, r, sub=1, squash=1.0, seed=0, rough=0.18):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    off = Vector((seed * 3.1, seed * 1.7, seed * 0.9))
    for v in bm.verts:
        d = 1 + rough * noise.noise(v.co * (1.6 / r) + off)
        v.co = Vector((v.co.x * d, v.co.y * d, v.co.z * d * squash))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


# ---------------------------------------------------------------- dressing
def puff_tree(I, x, y, s=1.0, col="leaf", seed=0):
    z = I.body.topz(x, y) - 0.1
    t = place(paint(cone("trunk", 0.16, 0.1, 1.2, seg=5), "trunk", "accent"), x, y, z, s=s)
    c = place(paint(blob("crown", 0.95, sub=1, squash=0.9, seed=seed), col, "leaf", var=0.12, seed=seed,
                    fn=lambda co, n, b: b * (0.8 + 0.3 * smoothstep(-0.6, 0.9, co.z))), x, y, z + 1.65 * s, s=s)
    I.add(t, c)


def pine(I, x, y, s=1.0, col="pine", tiers=3):
    z = I.body.topz(x, y) - 0.1
    I.add(place(paint(cone("ptrunk", 0.12, 0.08, 0.7, seg=5), "trunk", "accent"), x, y, z, s=s))
    for k in range(tiers):
        r0 = (0.95 - 0.22 * k)
        o = cone("tier", r0, 0.05, 1.3 - 0.15 * k, seg=7, z0=0.5 + 0.62 * k)
        I.add(place(paint(o, col, "leaf", var=0.08, fn=lambda co, n, b: b * (0.8 + 0.35 * smoothstep(0, 2.4, co.z))), x, y, z, rot=k * 0.4, s=s))


def cypress(I, x, y, s=1.0):
    z = I.body.topz(x, y) - 0.1
    o = blob("cypress", 0.5, sub=1, squash=3.2, seed=x, rough=0.1)
    I.add(place(paint(o, "pine", "leaf", fn=lambda co, n, b: b * (0.8 + 0.3 * smoothstep(-1.4, 1.6, co.z))), x, y, z + 1.5 * s, s=s))


def bush(I, x, y, s=0.6, col="leaf3"):
    z = I.body.topz(x, y)
    I.add(place(paint(blob("bush", 0.6, sub=1, squash=0.7, seed=x + y), col, "leaf", var=0.12), x, y, z + 0.15, s=s))


def pane(name, sx, sy, sz):
    """A window pane centred on the origin: its two broad faces only (the thin axis is the
    smallest size), a third of a box's vertices."""
    ax = min(range(3), key=lambda i: (sx, sy, sz)[i])
    h = [sx / 2, sy / 2, sz / 2]
    u, v = [i for i in range(3) if i != ax]
    verts, faces = [], []
    for side in (-1, 1):
        base = len(verts)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p = [0.0, 0.0, 0.0]
            p[ax] = side * h[ax]
            p[u], p[v] = a * h[u], b * h[v]
            verts.append(p)
        q = (base, base + 1, base + 2, base + 3)
        # Each face looks out along its own side of the thin axis.
        faces.append(q if (side > 0) == ((ax + 1) % 3 == u) else q[::-1])
    return flat(mesh_from(name, verts, faces))


def window(I, x, y, z, rot, w=0.34, h=0.4, d=0.08):
    I.glow(place(pane("win", w, d, h), x, y, z, rot))


def cottage(I, x, y, rot, w=2.4, d=1.9, h=1.6, wall="plaster", roof="terracotta", chimney=True, z=None, s=1.0):
    """A little house: walls, a pitched roof, a chimney, a door and glowing windows (facing -Y at rot 0)."""
    z = (I.body.topz(x, y) if z is None else z) - 0.2
    M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Scale(s, 4)

    def put(o, local=None):
        o.data.transform(M @ local if local is not None else M)
        return o
    I.add(put(paint(bx("walls", w, d, h + 0.2), wall, "wall", var=0.05)))
    I.add(put(paint(gable("roof", w, d, 1.0 + d * 0.2, over=0.28), roof, "roof", var=0.1), Matrix.Translation((0, 0, h + 0.2))))
    if chimney:
        I.add(put(paint(bx("chim", 0.36, 0.36, 1.2, cz=h + 0.9), "stone2", "wall"), Matrix.Translation((w * 0.28, d * 0.12, 0))))
    I.add(put(paint(bx("door", 0.42, 0.06, 0.78, cz=0.6), "timber", "accent"), Matrix.Translation((-w * 0.08, -d / 2 - 0.02, 0))))
    for wx in (-w * 0.3, w * 0.28):
        I.glow(put(pane("win", 0.44, 0.08, 0.48), Matrix.Translation((wx, -d / 2 - 0.02, h * 0.62 + 0.2))))
    I.glow(put(pane("win", 0.44, 0.08, 0.48), Matrix.Translation((w * 0.1, d / 2 + 0.02, h * 0.62 + 0.2))))
    I.glow(put(pane("win", 0.08, 0.38, 0.42), Matrix.Translation((-w / 2 - 0.02, 0, h + 0.55))))
    I.glow(put(pane("win", 0.08, 0.38, 0.42), Matrix.Translation((w / 2 + 0.02, 0, h + 0.55))))


def round_tower(I, x, y, r, h, roof_h, wall="stone", roof="slate", seg=10, flag=None, wins=3, z=None, band=True):
    z = (I.body.topz(x, y) if z is None else z) - 0.3
    I.add(place(paint(cone("tower", r, r * 0.94, h, seg=seg, smooth=True), wall, "wall", var=0.06), x, y, z))
    top = z + h
    if band:
        I.add(place(paint(cone("band", r * 1.16, r * 1.16, 0.4, seg=seg, z0=-0.2), "stone2", "wall"), x, y, top))
        for k in range(seg // 2):
            a = TAU * (k + 0.25) / (seg // 2)
            I.add(place(paint(bx("merlon", 0.3, 0.3, 0.32), "stone2", "wall"), x + math.cos(a) * r * 1.08, y + math.sin(a) * r * 1.08, top + 0.2, a))
    I.add(place(paint(cone("roof", r * 1.28, 0.0, roof_h, seg=seg, z0=0.15 if band else 0.0, smooth=True), roof, "roof", var=0.06), x, y, top))
    if flag:
        peak = top + roof_h + 0.1
        I.add(place(paint(bx("pole", 0.06, 0.06, 1.0), "timber", "accent"), x, y, peak - 0.25))
        I.add(place(paint(bx("flag", 0.7, 0.05, 0.38, cz=0.55), flag, "accent"), x + 0.36, y, peak))
    for k in range(wins):
        a = TAU * (k / max(wins, 1)) + 0.4
        wz = z + h * (0.45 + 0.35 * ((k * 0.618) % 1))
        window(I, x + math.cos(a) * (r * 0.97), y + math.sin(a) * (r * 0.97), wz, a + math.pi / 2, w=0.24, h=0.48)


def square_tower(I, x, y, w, h, roof_h, wall="stone", roof="rust", flag=None, wins=4, rot=0.0, z=None):
    z = (I.body.topz(x, y) if z is None else z) - 0.3
    I.add(place(paint(bx("keep", w, w, h), wall, "wall", var=0.05), x, y, z, rot))
    rf = cone("kroof", w * 0.8, 0.0, roof_h, seg=4, z0=0.0)
    rf.data.transform(Matrix.Rotation(math.pi / 4, 4, 'Z'))
    I.add(place(paint(rf, roof, "roof", var=0.06), x, y, z + h, rot))
    if flag:
        peak = z + h + roof_h
        I.add(place(paint(bx("pole", 0.07, 0.07, 1.2), "timber", "accent"), x, y, peak - 0.2))
        I.add(place(paint(bx("flag", 0.9, 0.05, 0.45, cz=0.72), flag, "accent"), x + 0.45, y, peak))
    for k in range(wins):
        side = k % 4
        a = rot + side * math.pi / 2
        wz = z + h * (0.5 + 0.3 * (k // 4))
        nx, ny = math.sin(a), -math.cos(a)
        window(I, x + nx * (w / 2 + 0.02), y + ny * (w / 2 + 0.02), wz, a, w=0.3, h=0.55)


def wall(I, p0, p1, h=1.6, t=0.55, col="stone"):
    p0, p1 = Vector(p0), Vector(p1)
    L = (p1 - p0).length
    a = math.atan2(p1.y - p0.y, p1.x - p0.x)
    mid = (p0 + p1) / 2
    z = min(I.body.topz(p0.x, p0.y), I.body.topz(p1.x, p1.y), I.body.topz(mid.x, mid.y)) - 0.4
    I.add(place(paint(bx("wall", L, t, h + 0.4), col, "wall", var=0.05), mid.x, mid.y, z, a))
    n = max(2, int(L / 0.7))
    for k in range(n):
        f = (k + 0.5) / n
        q = p0.lerp(p1, f)
        I.add(place(paint(bx("merlon", 0.32, t * 1.05, 0.34), col, "wall"), q.x, q.y, z + h + 0.4, a))


def lantern(I, x, y, h=1.4):
    z = I.body.topz(x, y) - 0.1
    I.add(place(paint(bx("lpost", 0.1, 0.1, h), "timber", "accent"), x, y, z))
    I.glow(place(bx("lamp", 0.32, 0.32, 0.38, cz=0), x, y, z + h + 0.1))


def stream(I, phi, k0=0.35, width=0.55):
    """A brook running out to the rim at angle phi (its waterfall's source), and the lip marker."""
    B = I.body
    pts = []
    for i in range(9):
        f = k0 + (1.0 - k0) * i / 8
        wob = 0.25 * math.sin(i * 1.3 + phi * 3)
        p = B.rim(phi + wob / (B.R * f + 1e-3) * 2, f)
        p.z = B.topz(p.x, p.y) + 0.06
        pts.append(p)
    verts, faces = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
        d.z = 0
        d.normalize()
        sx = Vector((-d.y, d.x, 0)) * width * (0.6 + 0.4 * i / 8)
        verts += [p - sx, p + sx]
        if i:
            faces.append((2 * i, 2 * i + 1, 2 * i - 1, 2 * i - 2))
    I.add(paint(flat(mesh_from("brook", verts, faces)), "water", "accent", var=0.0))
    lip = B.rim(phi, 1.03)
    lip.z = -0.3
    I.falls.append((lip, width * 2.2))


def scatter(I, n, rmin, rmax, seed, fn, avoid=()):
    """Put n things at random spots on the top (between rmin and rmax of the radius), clear of `avoid` (x, y, r)."""
    r = random.Random(seed)
    B = I.body
    done, tries = 0, 0
    while done < n and tries < n * 40:
        tries += 1
        phi = r.uniform(0, TAU)
        k = math.sqrt(r.uniform(rmin * rmin, rmax * rmax))
        p = B.rim(phi, k)
        if any((p.x - ax) ** 2 + (p.y - ay) ** 2 < ar * ar for ax, ay, ar in avoid):
            continue
        fn(p.x, p.y, r)
        avoid = list(avoid) + [(p.x, p.y, 1.1)]
        done += 1


def vine(I, phi, z0, L, seed):
    B = I.body
    r = random.Random(seed)
    p = B.rim(phi, 0.98)
    pts = [Vector((p.x, p.y, z0))]
    for k in range(3):
        q = pts[-1] + Vector((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), -L / 3))
        q.x *= 0.97
        q.y *= 0.97
        pts.append(q)
    o = tube("vine", pts, 0.12, None, res=2, taper=(1.0, 0.3), bevel_res=0)
    I.add(paint(o, "vine", "leaf", var=0.1))


# ---------------------------------------------------------------- the heroes
def build_castle():
    B = Body("fi_castle", 11.0, 20.0, seed=3, dome=0.7, seg=44, rings=13, chunks=4)
    I = Isle("fi_castle", B)
    # The castle stands on a craggy hill in the middle of the village.
    hill = Body("hill", 5.4, 3.4, seed=17, dome=0.4, seg=28, rings=3, chunks=0, lumpy=0.8)
    hz = B.topz(0.6, 0.8) + 2.6
    hill.ob.data.transform(Matrix.Translation((0.6, 0.8, hz)))
    I.add(hill.ob)
    top = lambda x, y: hz + hill.topz(x - 0.6, y - 0.8)
    cx, cy = 0.6, 0.8
    square_tower(I, cx, cy, 3.2, 8.6, 5.4, wall="stone", roof="slate", flag="flag_red", wins=8, z=top(cx, cy))
    corners = [(-2.7, -2.4), (3.4, -2.0), (3.0, 3.4), (-2.4, 3.2)]
    hs = [6.4, 7.6, 5.6, 7.0]
    for (dx, dy), h, f in zip(corners, hs, ["flag_gold", None, "flag_teal", None]):
        round_tower(I, cx + dx, cy + dy, 1.05, h, 3.8, wall="stone", roof="slate", seg=10, flag=f, wins=4, z=top(cx + dx, cy + dy))
    for a, b in zip(corners, corners[1:] + corners[:1]):
        wall(I, (cx + a[0], cy + a[1]), (cx + b[0], cy + b[1]), h=2.0)
    # A tall slender turret beside the keep, and a gatehouse.
    round_tower(I, cx + 1.6, cy - 1.3, 0.6, 11.0, 3.4, wall="stone2", roof="rust", seg=8, flag="flag_red", wins=3, z=top(cx + 1.6, cy - 1.3), band=False)
    round_tower(I, cx - 1.7, cy + 1.2, 0.5, 9.5, 2.8, wall="stone2", roof="terracotta", seg=8, wins=2, z=top(cx - 1.7, cy + 1.2), band=False)
    square_tower(I, cx + 0.3, cy - 2.5, 1.6, 3.4, 1.8, wall="stone2", roof="rust", wins=2, z=top(cx + 0.3, cy - 2.5))
    # The village round the hill.
    r = random.Random(5)
    houses = 0
    for k in range(12):
        phi = TAU * k / 12 + r.uniform(-0.12, 0.12)
        p = B.rim(phi, r.uniform(0.64, 0.8))
        cottage(I, p.x, p.y, phi + math.pi / 2 + r.uniform(-0.4, 0.4), w=r.uniform(1.9, 2.5), d=r.uniform(1.6, 1.9), h=r.uniform(1.3, 1.8),
                wall=r.choice(["plaster", "plaster2", "stone"]), roof=ROOFS[k % len(ROOFS)], chimney=k % 3 != 1, s=1.2)
        houses += 1
    # Two waterfalls, trees, lanterns.
    stream(I, 4.1)
    stream(I, 5.6, k0=0.6, width=0.45)
    scatter(I, 14, 0.55, 0.96, 21, lambda x, y, r: (puff_tree if r.random() < 0.6 else pine)(I, x, y, r.uniform(1.0, 1.5)),
            avoid=[(cx, cy, 6.2)])
    scatter(I, 8, 0.85, 0.98, 22, lambda x, y, r: bush(I, x, y, r.uniform(0.7, 1.05)))
    for phi in (0.6, 2.4):
        p = B.rim(phi, 0.9)
        lantern(I, p.x, p.y)
    for k in range(5):
        vine(I, 0.7 + k * 1.3, -0.6, 3.5 + k % 3, 40 + k)
    return I.finish()


def build_windmill():
    B = Body("fi_windmill", 8.0, 14.0, seed=8, dome=0.5, seg=36, rings=11, chunks=3)
    I = Isle("fi_windmill", B)
    x, y = -1.2, 0.8
    z = B.topz(x, y) - 0.3
    I.add(place(paint(cone("mill", 1.75, 1.08, 7.6, seg=8), "stone", "wall", var=0.06), x, y, z))
    I.add(place(paint(cone("cap", 1.35, 0.0, 2.1, seg=8, smooth=True), "thatch", "roof"), x, y, z + 7.6))
    hub = Vector((x, y - 1.45, z + 7.1))
    I.add(place(paint(bx("hub", 0.35, 0.5, 0.35, cz=0), "timber", "accent"), hub.x, hub.y, hub.z))
    for k in range(4):
        a = k * math.pi / 2 + 0.35
        M = Matrix.Translation(hub + Vector((0, -0.2, 0))) @ Matrix.Rotation(a, 4, 'Y')
        arm = bx("arm", 0.18, 0.12, 4.6, cz=2.3)
        arm.data.transform(M)
        sail = bx("sail", 0.95, 0.06, 3.5, cz=2.7)
        sail.data.transform(M @ Matrix.Translation((0.56, 0, 0)))
        I.add(paint(arm, "wood", "accent"), paint(sail, "sail", "accent", var=0.04))
    window(I, x, y - 1.5, z + 4.2, 0.0, w=0.5, h=0.62)
    window(I, x + 1.5, y, z + 2.6, math.pi / 2, w=0.5, h=0.62)
    window(I, x - 1.42, y, z + 5.2, math.pi / 2, w=0.44, h=0.56)
    I.add(place(paint(bx("mdoor", 0.7, 0.1, 1.2), "timber", "accent"), x, y - 1.7, z))
    r = random.Random(9)
    for k, (phi, kk) in enumerate([(0.3, 0.55), (1.4, 0.62), (2.3, 0.5), (3.6, 0.66)]):
        p = B.rim(phi, kk)
        cottage(I, p.x, p.y, phi + math.pi / 2 + r.uniform(-0.3, 0.3), w=r.uniform(1.9, 2.4), d=1.7, h=r.uniform(1.3, 1.6),
                wall=r.choice(["plaster", "plaster2"]), roof=["thatch", "terracotta", "slate", "rust"][k])
    # A barn and a golden field.
    p = B.rim(4.6, 0.45)
    cottage(I, p.x, p.y, 4.6 + math.pi / 2, w=3.2, d=2.4, h=1.8, wall="rust", roof="slate", chimney=False)
    fx, fy = B.rim(5.5, 0.62).x, B.rim(5.5, 0.62).y
    for k in range(4):
        o = bx("field", 2.6, 0.62, 0.22)
        I.add(place(paint(o, "field" if k % 2 == 0 else "grass2", "accent", var=0.08), fx, fy + (k - 1.5) * 0.7, B.topz(fx, fy) - 0.06, 0.3))
    stream(I, 2.9, k0=0.55)
    scatter(I, 10, 0.55, 0.95, 31, lambda x, y, r: (puff_tree if r.random() < 0.7 else pine)(I, x, y, r.uniform(1.0, 1.45)),
            avoid=[(x, y, 2.8), (fx, fy, 2.0)])
    scatter(I, 7, 0.85, 0.98, 32, lambda x, y, r: bush(I, x, y, r.uniform(0.7, 1.0)))
    lantern(I, *B.rim(1.0, 0.85).xy)
    for k in range(3):
        vine(I, 1.0 + k * 2.1, -0.6, 3 + k, 50 + k)
    return I.finish()


def build_temple():
    B = Body("fi_temple", 8.5, 15.0, seed=12, dome=0.45, seg=36, rings=11, chunks=3)
    I = Isle("fi_temple", B)
    x, y = 0.8, -0.2
    z = B.topz(x, y) - 0.2
    for k, (w, d) in enumerate([(7.2, 5.0), (6.4, 4.2), (5.8, 3.6)]):
        I.add(place(paint(bx("step", w, d, 0.35), "marble", "wall", var=0.04), x, y, z + 0.35 * k))
    zc = z + 1.05
    cols = [(cx, cy) for cx in (-2.5, -1.25, 0, 1.25, 2.5) for cy in (-1.5, 1.5)] + [(-2.5, 0), (2.5, 0)]
    for (cx, cy) in cols:
        I.add(place(paint(cone("col", 0.26, 0.22, 3.0, seg=8, smooth=True), "marble", "wall", var=0.03), x + cx, y + cy, zc))
    I.add(place(paint(bx("entab", 5.9, 3.7, 0.5), "marble", "wall"), x, y, zc + 3.0))
    ped = gable("ped", 5.9, 3.7, 1.2, over=0.15)
    I.add(place(paint(ped, "gold", "roof", var=0.05), x, y, zc + 3.5))
    I.glow(place(bx("glow", 4.2, 2.0, 2.4), x, y, zc))  # the warm light inside
    # The rotunda: a ring of columns under a dome with a golden finial.
    rx, ry = B.rim(2.6, 0.55).xy
    rz = B.topz(rx, ry) - 0.2
    I.add(place(paint(cone("rbase", 2.2, 2.0, 0.5, seg=14), "marble", "wall"), rx, ry, rz))
    for k in range(8):
        a = TAU * k / 8
        I.add(place(paint(cone("rcol", 0.2, 0.18, 2.4, seg=6, smooth=True), "marble", "wall"), rx + math.cos(a) * 1.6, ry + math.sin(a) * 1.6, rz + 0.5))
    I.add(place(paint(cone("rring", 1.95, 1.95, 0.4, seg=14), "marble", "wall"), rx, ry, rz + 2.9))
    dome = uvsphere("dome", 1.8, (14, 7), (0, 0, 0))
    for v in dome.data.vertices:
        if v.co.z < 0:
            v.co.z = 0
    I.add(place(paint(dome, "teal", "roof", var=0.05), rx, ry, rz + 3.25))
    I.add(place(paint(cone("fin", 0.18, 0.0, 1.2, seg=6), "gold", "accent"), rx, ry, rz + 5.0))
    I.glow(place(cone("rglow", 1.2, 1.2, 2.0, seg=8), rx, ry, rz + 0.5))
    # Broken columns and an arch out on the lawn.
    r = random.Random(13)
    for k, phi in enumerate([4.2, 4.8, 5.4, 0.2]):
        p = B.rim(phi, 0.72)
        h = r.uniform(1.0, 2.6)
        I.add(place(paint(cone("bcol", 0.24, 0.22, h, seg=7, smooth=True), "marble", "wall"), p.x, p.y, B.topz(p.x, p.y) - 0.1))
    p = B.rim(3.6, 0.7)
    a = 3.6 + math.pi / 2
    for s in (-1, 1):
        I.add(place(paint(bx("apost", 0.5, 0.5, 2.8), "marble", "wall"), p.x + math.cos(a) * 1.0 * s, p.y + math.sin(a) * 1.0 * s, B.topz(p.x, p.y) - 0.1, a))
    I.add(place(paint(bx("alintel", 2.6, 0.55, 0.45), "marble", "wall"), p.x, p.y, B.topz(p.x, p.y) + 2.7, a))
    scatter(I, 8, 0.6, 0.95, 41, lambda x, y, r: cypress(I, x, y, r.uniform(1.1, 1.6)), avoid=[(x, y, 4.0), (rx, ry, 2.6), (p.x, p.y, 1.6)])
    scatter(I, 6, 0.8, 0.98, 42, lambda x, y, r: bush(I, x, y, r.uniform(0.7, 1.0), col="leaf2"))
    stream(I, 0.9, k0=0.5)
    for phi in (1.6, 5.0):
        q = B.rim(phi, 0.86)
        lantern(I, q.x, q.y, 1.2)
    for k in range(3):
        vine(I, 2 + k * 1.7, -0.6, 3 + k, 60 + k)
    return I.finish()


def build_spire():
    B = Body("fi_spire", 5.2, 24.0, seed=21, dome=0.5, seg=30, rings=13, chunks=3, lumpy=1.2)
    I = Isle("fi_spire", B)
    x, y = 0.3, 0.2
    z = B.topz(x, y) - 0.3
    I.add(place(paint(bx("sbase", 2.6, 2.6, 3.6), "stone", "wall", var=0.05), x, y, z, 0.3))
    I.add(place(paint(cone("shaft", 1.05, 0.8, 9.0, seg=8), "stone", "wall", var=0.06), x, y, z + 3.6))
    I.add(place(paint(cone("balc", 1.5, 1.5, 0.35, seg=10), "stone2", "wall"), x, y, z + 12.6))
    I.add(place(paint(cone("room", 1.1, 1.1, 1.8, seg=8), "plaster", "wall"), x, y, z + 12.95))
    I.add(place(paint(cone("needle", 1.45, 0.0, 6.0, seg=8, smooth=True), "slate", "roof", var=0.05), x, y, z + 14.75))
    I.add(place(paint(bx("pole", 0.07, 0.07, 1.4), "timber", "accent"), x, y, z + 20.5))
    I.add(place(paint(bx("flag", 1.0, 0.05, 0.45, cz=0.95), "flag_gold", "accent"), x + 0.5, y, z + 20.5))
    for k in range(4):
        a = TAU * k / 4 + 0.3
        window(I, x + math.cos(a) * 1.1, y + math.sin(a) * 1.1, z + 13.8, a + math.pi / 2, w=0.34, h=0.7)
    for k in range(5):
        a = TAU * k / 5 + 1.0
        window(I, x + math.cos(a) * 0.98, y + math.sin(a) * 0.98, z + 5.0 + k * 1.5, a + math.pi / 2, w=0.24, h=0.5)
    for k, phi in enumerate([2.2, 4.4]):
        p = B.rim(phi, 0.62)
        cottage(I, p.x, p.y, phi + math.pi / 2, w=1.8, d=1.5, h=1.3, wall="plaster2", roof=["terracotta", "teal"][k])
    scatter(I, 4, 0.6, 0.92, 51, lambda x, y, r: pine(I, x, y, r.uniform(0.95, 1.3)), avoid=[(x, y, 2.2)])
    scatter(I, 5, 0.8, 0.98, 52, lambda x, y, r: bush(I, x, y, r.uniform(0.6, 0.9)))
    stream(I, 0.6, k0=0.55, width=0.4)
    for k in range(3):
        vine(I, 1 + k * 2.0, -0.6, 3 + k, 70 + k)
    return I.finish()


def build_forest():
    B = Body("fi_forest", 7.0, 13.0, seed=27, dome=0.8, seg=34, rings=10, chunks=3)
    I = Isle("fi_forest", B)
    p = B.rim(5.0, 0.35)
    cottage(I, p.x, p.y, 5.0 + math.pi / 2, w=2.4, d=2.0, h=1.6, wall="plaster", roof="thatch")
    lantern(I, *B.rim(5.0, 0.65).xy)
    lantern(I, *B.rim(5.6, 0.55).xy, 1.2)
    scatter(I, 18, 0.25, 0.95, 61, lambda x, y, r: (pine(I, x, y, r.uniform(1.1, 1.8), col=r.choice(["pine", "pine2"]), tiers=3) if r.random() < 0.55
                                                   else puff_tree(I, x, y, r.uniform(1.1, 1.6), col=r.choice(["leaf", "leaf2", "leaf3"]), seed=r.random() * 9)),
            avoid=[(p.x, p.y, 2.2)])
    scatter(I, 7, 0.85, 0.98, 62, lambda x, y, r: bush(I, x, y, r.uniform(0.7, 1.0)))
    stream(I, 2.0, k0=0.5)
    for k in range(4):
        vine(I, 0.5 + k * 1.6, -0.6, 3 + k, 80 + k)
    return I.finish()


# ---------------------------------------------------------------- the small ones
# ---------------------------------------------------------------- the lagoon (Coral Cove)
SAND = ("sand", "sand2", "sand3", "sand_lip")


def palm(I, x, y, s=1.0, lean=0.0, seed=0):
    """A palm: a curving, ringed trunk and a crown of drooping fronds."""
    r = random.Random(seed)
    z = I.body.topz(x, y) - 0.1
    a = lean if lean else r.uniform(0, TAU)
    bend = r.uniform(0.35, 0.7)
    H = 3.4
    pts = [Vector((0, 0, 0)), Vector((math.cos(a) * bend * 0.3, math.sin(a) * bend * 0.3, H * 0.45)), Vector((math.cos(a) * bend, math.sin(a) * bend, H))]
    t = tube("ptrunk", pts, 0.13, None, res=3, taper=(1.25, 0.75), bevel_res=1)
    paint(t, "palm_trunk", "accent", var=0.12, fn=lambda co, n, b: b * (0.85 + 0.25 * (math.sin(co.z * 9) > 0)))
    top = pts[-1]
    parts = [t]
    for k in range(7):
        fa = TAU * k / 7 + r.uniform(-0.2, 0.2)
        L = r.uniform(1.5, 1.9)
        d = Vector((math.cos(fa), math.sin(fa), 0))
        side = Vector((-d.y, d.x, 0))
        verts, faces = [], []
        n = 4
        for i in range(n + 1):
            f = i / n
            # Up and out, then drooping: a felt frond.
            c = top + d * (L * f) + Vector((0, 0, 0.35 * math.sin(f * math.pi * 0.8) - 0.9 * f * f))
            w = 0.34 * math.sin(math.pi * min(1.0, f * 1.1 + 0.08))
            verts += [c - side * w, c + side * w]
            if i:
                faces.append((2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 1))
        fr = mesh_from("frond", verts, faces)
        # Two-sided: a back face too (fronds are seen from above and below).
        fr2 = mesh_from("frond_b", verts, [tuple(reversed(f_)) for f_ in faces])
        col = r.choice(["frond", "frond2"])
        for o in (fr, fr2):
            paint(o, col, "leaf", var=0.1)
        parts += [fr, fr2]
    coco = paint(blob("coco", 0.22, sub=1, squash=0.9, seed=seed), "palm_trunk", "accent")
    coco.data.transform(Matrix.Translation(top - Vector((0, 0, 0.15))))
    parts.append(coco)
    for o in parts:
        o.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Scale(s, 4))
    I.add(*parts)


def build_palms():
    """A sandy islet: a grove of palms, a beach hut, a little lagoon."""
    B = Body("fi_palms", 5.5, 9.0, seed=51, dome=0.35, seg=30, rings=9, chunks=3, top=SAND)
    I = Isle("fi_palms", B)
    cottage(I, -1.6, 0.9, 0.5, w=2.0, d=1.7, h=1.3, wall="wood", roof="thatch", chimney=False, s=1.1)
    lx, ly = B.rim(4.4, 0.45).xy
    I.add(place(paint(cone("pool", 1.4, 1.4, 0.06, seg=12), "lagoon", "accent", var=0.0), lx, ly, B.topz(lx, ly) - 0.01))
    r = random.Random(53)
    for k in range(5):
        phi = 0.4 + k * 1.15 + r.uniform(-0.2, 0.2)
        p = B.rim(phi, r.uniform(0.55, 0.85))
        palm(I, p.x, p.y, r.uniform(0.95, 1.35), lean=phi + r.uniform(-0.4, 0.4), seed=60 + k)
    scatter(I, 5, 0.75, 0.97, 54, lambda x, y, r: bush(I, x, y, r.uniform(0.5, 0.8), col="leaf2"), avoid=[(-1.6, 0.9, 2.0)])
    lantern(I, *B.rim(1.8, 0.7).xy, 1.1)
    stream(I, 4.4, k0=0.5, width=0.4)
    return I.finish()


def build_lighthouse():
    """A rocky islet with a striped lighthouse, its lamp lit, and the keeper's cottage."""
    B = Body("fi_lighthouse", 4.6, 13.0, seed=57, dome=0.9, seg=28, rings=10, chunks=3, lumpy=1.3, top=SAND)
    I = Isle("fi_lighthouse", B)
    x, y = 0.6, -0.4
    z = B.topz(x, y) - 0.3
    I.add(place(paint(cone("lbase", 1.7, 1.55, 0.9, seg=12), "stone2", "wall"), x, y, z))
    h0, bands = z + 0.9, 6
    for k in range(bands):
        r0 = 1.3 - 0.07 * k
        I.add(place(paint(cone("band", r0, r0 - 0.07, 1.25, seg=12, smooth=True), "stripe_red" if k % 2 else "stripe_white", "accent", var=0.03), x, y, h0 + 1.25 * k))
    top = h0 + 1.25 * bands
    I.add(place(paint(cone("gallery", 1.25, 1.25, 0.22, seg=12), "timber", "accent"), x, y, top))
    I.glow(place(cone("lamp", 0.62, 0.62, 1.0, seg=10), x, y, top + 0.22))
    I.add(place(paint(cone("lroof", 0.95, 0.0, 1.2, seg=12, smooth=True), "stripe_red", "accent"), x, y, top + 1.22))
    for k in range(3):
        a = TAU * k / 3 + 0.5
        window(I, x + math.cos(a) * 1.2, y + math.sin(a) * 1.2, h0 + 2.0 + k * 2.2, a + math.pi / 2, w=0.3, h=0.5)
    p = B.rim(3.6, 0.55)
    cottage(I, p.x, p.y, 3.6 + math.pi / 2, w=2.0, d=1.6, h=1.3, wall="plaster", roof="teal", s=0.95)
    palm(I, *B.rim(5.2, 0.6).xy, 1.0, seed=71)
    scatter(I, 4, 0.75, 0.97, 58, lambda x, y, r: bush(I, x, y, r.uniform(0.5, 0.75), col="leaf3"), avoid=[(x, y, 2.0), (p.x, p.y, 1.6)])
    return I.finish()


def build_sandbar():
    """A long, low sandbar: a palm or two, driftwood, a tide pool."""
    B = Body("fi_sandbar", 6.0, 6.0, seed=63, dome=0.18, seg=30, rings=7, chunks=2, lumpy=1.6, top=SAND)
    I = Isle("fi_sandbar", B)
    palm(I, -2.4, 0.2, 1.1, seed=81)
    palm(I, -1.4, -0.6, 0.85, seed=82)
    tx, ty = 2.2, 0.0
    I.add(place(paint(cone("tidepool", 1.1, 1.1, 0.05, seg=10), "lagoon", "accent", var=0.0), tx, ty, B.topz(tx, ty) - 0.01))
    I.add(place(paint(bx("drift", 1.6, 0.22, 0.22), "palm_trunk", "accent"), 0.4, 0.6, B.topz(0.4, 0.6), 0.5))
    bush(I, 0.6, -0.5, 0.55, col="leaf2")
    return I.finish(ao_dist=0.9)


def build_rock_tree():
    B = Body("fi_rock_tree", 2.3, 5.5, seed=31, dome=0.35, seg=16, rings=6, chunks=1)
    I = Isle("fi_rock_tree", B)
    puff_tree(I, 0.3, 0.2, 1.05, seed=3)
    lantern(I, -0.9, -0.6, 1.1)
    bush(I, 1.0, -0.8, 0.5)
    return I.finish(ao_dist=0.8)


def build_hut():
    B = Body("fi_hut", 3.6, 8.0, seed=33, dome=0.4, seg=20, rings=7, chunks=2)
    I = Isle("fi_hut", B)
    cottage(I, -0.4, 0.3, 0.4, w=2.2, d=1.8, h=1.4, wall="plaster", roof="terracotta")
    puff_tree(I, 1.9, -0.9, 0.95, seed=1)
    pine(I, -2.0, -1.2, 0.85)
    bush(I, 1.2, 1.7, 0.55)
    stream(I, 4.0, k0=0.5, width=0.35)
    return I.finish(ao_dist=0.9)


def build_pines():
    B = Body("fi_pines", 3.0, 7.0, seed=35, dome=0.5, seg=18, rings=7, chunks=2)
    I = Isle("fi_pines", B)
    pine(I, 0.2, 0.4, 1.2)
    pine(I, -1.3, -0.5, 0.9, col="pine2")
    pine(I, 1.2, -0.9, 0.8)
    bush(I, -0.6, 1.5, 0.5)
    return I.finish(ao_dist=0.9)


def build_watch():
    B = Body("fi_watch", 3.4, 8.5, seed=37, dome=0.45, seg=20, rings=7, chunks=2)
    I = Isle("fi_watch", B)
    round_tower(I, 0.4, 0.4, 0.85, 5.0, 2.6, wall="stone", roof="slate", seg=8, flag="flag_red", wins=3)
    cottage(I, -1.5, -0.7, 0.9, w=1.8, d=1.5, h=1.2, wall="plaster2", roof="rust")
    puff_tree(I, 1.7, -1.4, 0.8, seed=5)
    return I.finish(ao_dist=0.9)


def build_shards():
    """A loose cluster of bare rock shards drifting together (the galaxy's floating bits)."""
    B = Body("fi_shards", 1.3, 3.6, seed=41, dome=0.15, seg=10, rings=4, chunks=0, lumpy=1.8)
    I = Isle("fi_shards", B)
    r = random.Random(43)
    for k in range(4):
        b = Body(f"shard{k}", r.uniform(0.5, 0.95), r.uniform(1.6, 2.8), seed=44 + k, dome=0.1, seg=8, rings=3, chunks=0, lumpy=1.8)
        a = TAU * k / 4 + r.uniform(-0.4, 0.4)
        b.ob.data.transform(Matrix.Translation((math.cos(a) * r.uniform(2.4, 3.6), math.sin(a) * r.uniform(2.4, 3.6), r.uniform(-3.0, 1.6))) @ Matrix.Rotation(r.uniform(-0.3, 0.3), 4, 'X'))
        I.add(b.ob)
    return I.finish(ao_dist=0.5)


def build_shard():
    B = Body("fi_shard", 1.7, 4.5, seed=39, dome=0.25, seg=12, rings=5, chunks=1, lumpy=1.5)
    I = Isle("fi_shard", B)
    bush(I, 0.2, 0.1, 0.6)
    return I.finish(ao_dist=0.6)


# ---------------------------------------------------------------- main
BUILDERS = [build_castle, build_windmill, build_temple, build_spire, build_forest,
            build_rock_tree, build_hut, build_pines, build_watch, build_shard, build_shards,
            build_palms, build_lighthouse, build_sandbar]
CAPS = {"fi_castle": 12000, "fi_windmill": 12000, "fi_temple": 12000, "fi_spire": 12000, "fi_forest": 12000,
        "fi_palms": 12000, "fi_lighthouse": 12000, "fi_sandbar": 12000}


def main():
    global SOLID, GLASS
    ensure_dirs()
    reset()
    SOLID = pbr("farisle", (1.0, 1.0, 1.0), rough=0.95)
    GLASS = pbr("farisle_window", srgb("#ffc04a"), rough=0.4, emissive=tuple(srgb("#ffcf7c")))
    objs = []
    for b in BUILDERS:
        out = b()
        meshes = [o for o in out if o.type == 'MESH']
        n = tri_count(meshes)
        cap = CAPS.get(meshes[0].name, 2000)
        d = meshes[0].dimensions
        print("TRIS", meshes[0].name, n, "dims %.1f x %.1f x %.1f" % (d.x, d.y, d.z), "" if n <= cap else "OVER BUDGET %d" % cap)
        objs += out
    export_glb(os.path.join(ASSETS, "farisles.glb"), objs)
    if "--previews" in ARGS:
        mask_preview_materials(skip=("farisle_window",))
        preview_scene(scale=8.0, floor=False, world=(0.85, 0.62, 0.62), res=1400)
        heroes = [o for o in objs if o.type == 'MESH' and not o.name.endswith("_window")]
        wins = {o.name[:-7]: o for o in objs if o.name.endswith("_window")}
        for o in heroes:
            if o.name in wins:
                wins[o.name].parent = o
        for o in objs:
            if o.type == 'EMPTY':
                o.hide_render = True
        big = heroes[:5] + heroes[-3:]
        small = [o for o in heroes if o not in big]
        for o in small:
            o.location.x += 2000
        preview_row(big, os.path.join(PREVIEWS, "farisles_heroes.png"), gap=4.0, direction=(0.25, -1.8, 0.32), res=1600)
        for o in small:
            o.location.x -= 2000
        for o in big:
            o.location.x += 2000
        preview_row(small, os.path.join(PREVIEWS, "farisles_small.png"), gap=1.5, direction=(0.25, -1.8, 0.32), res=1400)


if __name__ == "__main__":
    main()
