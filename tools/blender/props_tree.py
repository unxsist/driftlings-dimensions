"""Big fluffy broadleaf tree (Ghibli / Tiny Glade style) -> assets/tree.glb + assets/tex/leaf.png

Meshes: trunk (bark, gnarly roots), canopy (soft metaball blob cluster), leaves (alpha-card clusters).
COLOR_0.rgb = tint (canopy darker inside / lighter at the tips, bark darker at the roots),
COLOR_0.a   = wind weight (0 at the trunk base -> 1 at the canopy rim), for vertex-shader sway.
Run: Blender -b --factory-startup -P tools/blender/props_tree.py -- [--previews]
"""
import bpy
import bmesh
import math
import os
import random
import sys
import numpy as np
from mathutils import Vector, Matrix, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *  # noqa

ARGS = args()
K = 1.0 / 0.575
R = random.Random(11)


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def ell(co, rx, ry, rz, stiff=2.0):
    m = max(rx, ry, rz)
    return dict(type='ELLIPSOID', co=co, radius=m * K, size=(rx / m, ry / m, rz / m), stiffness=stiff)


def cap(a, b, r, stiff=2.0):
    a, b = Vector(a), Vector(b)
    d = b - a
    q = Vector((1, 0, 0)).rotation_difference(d.normalized())
    return dict(type='CAPSULE', co=(a + b) / 2, radius=r * K, size=(d.length / 2, 1, 1), rot=q, stiffness=stiff)


def chain(pts, radii, stiff=2.0):
    return [cap(pts[i], pts[i + 1], (radii[i] + radii[i + 1]) / 2, stiff) for i in range(len(pts) - 1)]


CANOPY_C = Vector((0.05, 0.0, 4.35))


# ---------------------------------------------------------------- leaf texture
def make_leaf_texture(path, size=256):
    H = W = size
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx = (xx + 0.5) / W
    yy = 1.0 - (yy + 0.5) / H  # y up
    rgba = np.zeros((H, W, 4), np.float32)
    rnd = np.random.default_rng(5)
    base = np.array([0.07, 0.2, 0.035])
    tip = np.array([0.17, 0.36, 0.05])
    # leaves radiating from a twig near the bottom centre
    leaves = []
    for i in range(7):
        ang = math.radians(-70 + i * 23 + rnd.uniform(-6, 6))
        L = rnd.uniform(0.36, 0.46)
        leaves.append((0.5 + 0.1 * math.sin(ang), 0.12 + 0.12 * (1 - abs(math.sin(ang))), ang, L, L * 0.34))
    leaves.sort(key=lambda l: -abs(l[2]))
    for (cx, cy, ang, L, Wd) in leaves:
        dx, dy = math.sin(ang), math.cos(ang)
        u = ((xx - cx) * dx + (yy - cy) * dy) / L          # along the leaf 0..1
        v = ((xx - cx) * dy - (yy - cy) * dx) / L          # across
        prof = np.clip(np.sin(np.pi * np.clip(u, 0, 1)) ** 0.75 * (1 - 0.35 * u), 0, 1) * (Wd / L)
        inside = (u > 0) & (u < 1) & (np.abs(v) < prof)
        edge = np.clip((prof - np.abs(v)) * L * W / 1.5, 0, 1) * ((u > 0) & (u < 1))
        t = np.clip(u, 0, 1)[..., None]
        col = base * (1 - t) + tip * t
        # midrib + side veins
        rib = np.exp(-(v * L * W / 1.4) ** 2)[..., None]
        veins = (0.5 + 0.5 * np.cos((u * 9 - np.abs(v) * 14) * np.pi * 2))[..., None] * 0.06
        shade = 0.85 + 0.25 * (v[..., None] > 0)  # two leaf halves catch light differently
        col = col * shade + rib * 0.05 + veins * 0.5
        col = col * (0.8 + 0.2 * np.clip(prof - np.abs(v), 0, 1)[..., None] / max(Wd / L, 1e-3))
        a = edge * (inside | (edge > 0))
        m = a[..., None]
        rgba[..., :3] = rgba[..., :3] * (1 - m) + col * m
        rgba[..., 3] = np.maximum(rgba[..., 3], a)
    # twig
    tw = np.exp(-((xx - 0.5) * W / 3.0) ** 2) * ((yy > 0.0) & (yy < 0.25))
    tcol = np.array([0.28, 0.2, 0.1])
    rgba[..., :3] = rgba[..., :3] * (1 - tw[..., None]) + tcol * tw[..., None]
    rgba[..., 3] = np.maximum(rgba[..., 3], tw)
    # bleed colour into transparent pixels (avoid dark fringes with mipmaps)
    rgb = rgba[..., :3]
    empty = rgba[..., 3] < 0.01
    rgb[empty] = np.array([0.1, 0.26, 0.04])
    img = bpy.data.images.new("leaf", W, H, alpha=True)
    # store sRGB-encoded values (the image is colour data)
    out = rgba.copy()
    out[..., :3] = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.clip(rgb, 0, 1), 1 / 2.4) - 0.055)
    img.pixels = out[::-1].ravel()  # blender rows bottom-up
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


# ---------------------------------------------------------------- trunk
def build_trunk():
    els = []
    trunk_pts = [(0, 0, -0.1), (0.12, 0.03, 0.9), (-0.06, 0.08, 1.8), (0.14, -0.02, 2.6), (0.08, -0.04, 3.3)]
    els += chain(trunk_pts, [0.46, 0.32, 0.28, 0.24, 0.18])
    els.append(ell((0, 0, 0.12), 0.58, 0.55, 0.32))
    # gnarly roots
    for i in range(7):
        a = TAU * i / 7 + R.uniform(-0.25, 0.25)
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0)) * R.uniform(-0.18, 0.18)
        L = R.uniform(0.9, 1.4)
        p0 = d * 0.15 + Vector((0, 0, 0.45))
        p1 = d * (L * 0.5) + side + Vector((0, 0, 0.12))
        p2 = d * L + side * 1.6 + Vector((0, 0, -0.04))
        els += chain([p0, p1, p2], [0.17, 0.12, 0.075])
    # branches up into the canopy
    for i, (az, el, L) in enumerate([(20, 40, 1.4), (140, 48, 1.3), (250, 42, 1.5), (320, 55, 1.1), (80, 60, 1.0)]):
        a = math.radians(az)
        e = math.radians(el)
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        p0 = Vector((0.08, 0, 2.5 + 0.15 * i))
        p1 = p0 + d * L * 0.55 + Vector((0, 0, 0.1))
        p2 = p0 + d * L + Vector((R.uniform(-0.1, 0.1), R.uniform(-0.1, 0.1), 0.25))
        els += chain([p0, p1, p2], [0.15, 0.11, 0.07])
    me = metaball_mesh("trunk", els, resolution=0.045)
    ob = soften(mesh_object("trunk", me), voxel=0.035, smooth_iters=4, target_faces=2600)
    # bark: gentle vertical grooves pushed into the surface
    for v in ob.data.vertices:
        c = v.co
        g = math.sin(math.atan2(c.y, c.x) * 11 + noise.noise(c * 1.5) * 3) * 0.5 + 0.5
        v.co -= v.normal * 0.035 * g * smoothstep(-0.1, 0.6, c.z) * (1 - smoothstep(2.6, 3.2, c.z))
    ao = bake_ao(ob, rays=12, dist=0.6, strength=0.7)

    def col(i, co, n):
        g = 0.85 + 0.25 * noise.noise(Vector((co.x * 3, co.y * 3, co.z * 0.6)))
        root = 1 - smoothstep(0.0, 0.7, co.z) * 0.25
        k = g * ao[i] * (0.8 + 0.2 * root)
        return (k * 1.02, k, k * 0.95, smoothstep(2.0, 4.0, co.z) * 0.5)
    set_point_colors(ob, col)
    return ob


# ---------------------------------------------------------------- canopy
def canopy_blobs():
    c = CANOPY_C
    blobs = [(c, (1.85, 1.75, 1.15))]
    # many medium clumps scattered over an ellipsoidal shell -> cumulus-like puffs
    rr = random.Random(21)
    for i in range(26):
        u = rr.uniform(-0.55, 1.0)
        a = rr.uniform(0, TAU)
        d = Vector((math.sqrt(1 - u * u) * math.cos(a), math.sqrt(1 - u * u) * math.sin(a), u))
        p = c + Vector((d.x * 2.0, d.y * 1.95, d.z * 1.3))
        s = rr.uniform(0.5, 0.78)
        blobs.append((p, (s, s, s * 0.9)))
    for i in range(8):
        a = TAU * i / 8 + R.uniform(-0.2, 0.2)
        r = R.uniform(1.35, 1.6)
        z = R.uniform(-0.45, 0.25)
        s = R.uniform(0.85, 1.05)
        blobs.append((c + Vector((math.cos(a) * r, math.sin(a) * r, z)), (s, s * 0.95, s * 0.82)))
    for i in range(4):
        a = TAU * i / 4 + 0.4 + R.uniform(-0.2, 0.2)
        r = R.uniform(0.6, 0.9)
        blobs.append((c + Vector((math.cos(a) * r, math.sin(a) * r, R.uniform(0.75, 1.0))), (0.9, 0.9, 0.78)))
    blobs.append((c + Vector((0.1, -0.1, 1.45)), (0.7, 0.7, 0.6)))
    # a few smaller lumps low on the underside for a lumpy silhouette
    for i in range(5):
        a = TAU * i / 5 + 0.7
        blobs.append((c + Vector((math.cos(a) * 1.1, math.sin(a) * 1.1, -0.85)), (0.7, 0.7, 0.5)))
    return blobs


def build_canopy():
    parts = [uvsphere("blob", 1.0, (20, 14), tuple(p), r) for p, r in canopy_blobs()]
    ob = join(parts, "canopy")
    ob = soften(ob, voxel=0.055, smooth_iters=4, smooth_factor=0.5, target_faces=3400)
    ao = bake_ao(ob, rays=16, dist=1.2, strength=0.75)
    maxr = 2.9

    def col(i, co, n):
        d = co - CANOPY_C
        t = smoothstep(0.5, 1.0, d.length / maxr)
        up = 0.5 + 0.5 * n.z
        light = clamp(0.45 * t + 0.35 * up + 0.2 * ao[i])
        light *= ao[i] ** 0.7
        hue = noise.noise(co * 0.8) * 0.08
        dark = Vector((0.42, 0.55, 0.5))
        lite = Vector((1.18, 1.12, 0.78))
        c = dark.lerp(lite, light)
        wind = clamp(0.35 + 0.65 * smoothstep(0.4, 1.0, d.length / maxr))
        return (c.x * (1 + hue), c.y, c.z * (1 - hue), wind)
    set_point_colors(ob, col)
    return ob


def build_leaves(canopy, leaf_mat):
    me = canopy.data
    rnd = random.Random(3)
    faces = [(p.area, p.index) for p in me.polygons]
    total = sum(a for a, _ in faces)
    col = me.color_attributes["COLOR_0"]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    ca = bm.verts.layers.float_color.new("COLOR_0")
    normals = []
    N = 520
    cum = []
    acc = 0
    for a, i in faces:
        acc += a
        cum.append((acc, i))
    import bisect
    keys = [c for c, _ in cum]
    for k in range(N):
        fi = cum[min(bisect.bisect(keys, rnd.random() * total), len(cum) - 1)][1]
        poly = me.polygons[fi]
        vs = [me.vertices[j].co for j in poly.vertices]
        w = [rnd.random() for _ in vs]
        s = sum(w)
        p = sum((v * (wi / s) for v, wi in zip(vs, w)), Vector())
        n = poly.normal
        # skip the dark underside mostly
        if n.z < -0.6 and rnd.random() < 0.7:
            continue
        cvals = [col.data[j].color for j in poly.vertices]
        c = [sum(cv[q] for cv in cvals) / len(cvals) for q in range(4)]
        size = rnd.uniform(0.38, 0.6)
        # card plane: tilted outward from the surface so it pokes out of the silhouette
        tilt = math.radians(rnd.uniform(25, 65))
        roll = rnd.uniform(0, TAU)
        t1 = n.orthogonal().normalized()
        t1 = Matrix.Rotation(roll, 3, n) @ t1
        t2 = n.cross(t1).normalized()
        up = (n * math.sin(tilt) + t2 * math.cos(tilt)).normalized()  # card 'up' axis (leaf tips)
        right = t1
        base = p - n * 0.05
        quad = [base - right * size * 0.5, base + right * size * 0.5,
                base + right * size * 0.5 + up * size, base - right * size * 0.5 + up * size]
        uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
        verts = [bm.verts.new(q) for q in quad]
        for v in verts:
            v[ca] = (c[0], c[1], c[2], min(1.0, c[3] + 0.1))
            normals.append((n + up * 0.3).normalized())
        f = bm.faces.new(verts)
        for l, t in zip(f.loops, uvs):
            l[uv].uv = t
    out = bpy.data.meshes.new("leaves")
    bm.to_mesh(out)
    bm.free()
    out.materials.append(leaf_mat)
    ob = mesh_object("leaves", out)
    shade_smooth(ob)
    out.normals_split_custom_set_from_vertices(normals)
    out.color_attributes.active_color = out.color_attributes["COLOR_0"]
    return ob


def leaf_material(img):
    m = bpy.data.materials.new("leaves")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = 'Linear'
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    rnd = nt.nodes.new("ShaderNodeMath")
    rnd.operation = 'ROUND'
    nt.links.new(tex.outputs["Alpha"], rnd.inputs[0])
    nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.75
    m.use_backface_culling = False
    try:
        m.surface_render_method = 'DITHERED'
    except Exception:
        pass
    return m


def main():
    ensure_dirs()
    reset()
    img = make_leaf_texture(os.path.join(TEX, "leaf.png"))
    trunk = build_trunk()
    trunk.data.materials.append(pbr("bark", srgb('#6e4a30'), rough=0.9))
    canopy = build_canopy()
    canopy.data.materials.append(pbr("canopy", srgb('#4a8a2c'), rough=0.85))
    leaves = build_leaves(canopy, leaf_material(img))
    for o in (trunk, canopy, leaves):
        print("TRIS", o.name, tri_count([o]))
    export_glb(os.path.join(ASSETS, "tree.glb"), [trunk, canopy, leaves])
    if "--previews" in ARGS:
        mask_preview_materials(textured=("leaves",))
        preview_scene(scale=3.0, floor_color=(0.55, 0.62, 0.4))
        cam = frame_camera([trunk, canopy, leaves], direction=(1.0, -1.8, 0.45), lens=45, margin=1.05)
        render_to(os.path.join(PREVIEWS, "tree.png"), cam)
        cam2 = camera("c2", (2.5, -4.2, 1.2), (0, 0, 1.4), lens=35)
        render_to(os.path.join(PREVIEWS, "tree_roots.png"), cam2)


TAU = 2 * math.pi
if __name__ == "__main__":
    main()
