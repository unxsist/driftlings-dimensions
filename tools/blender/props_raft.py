"""Raft skill gear -> assets/raft.glb  (its own small file, so any level can load it without the Coral Cove kit)

Built with the Coral Cove kit's materials and helpers (props_cove.py). Parts:
  raft       a small raft (~0.75 wide in X, ~0.95 long in Y) of five lashed logs (driftwood and bamboo), two rope
             bindings woven across the top, cross-poles underneath, a coral pennant on a stick at the back (+Y).
             Pivot = the TOP CENTRE of the deck: a Driftling's feet stand at the origin; the logs hang below
             z = 0 (~0.15 deep, ~0.19 with the cross-poles). Long axis along Y, forward = -Y like every other part.
  raft_back  the raft carried on the back: a compact bundle of three short logs (~0.46 wide) bound with rope, on
             two rope straps crossing the chest. NOT a hand item: like kite_back (props_items.py) its origin is
             the head of the V5 `slot_back` bone and its geometry is in the Driftling's rest space (glTF: +Y up,
             +Z forward). Parent it to `chest` at (0, -0.005, -0.10) with an identity rotation, or to slot_back
             with quaternion (0.7071068, 0, 0, 0.7071068). The node's glTF extras say so too
             ({slot: "slot_back", attach_quaternion, chest_offset}).
  paddle     a wooden single-blade paddle (~0.97 long) with a coral-painted blade tip, held like `shovel`
             (props_items.py): the pivot is the grip, the shaft runs along +Z (glTF +Y), the blade at the +Z end
             (its face in the XZ plane, thin along Y), a T-grip below the hand.
Materials are plain glTF PBR. COLOR_0: rgb = baked AO, a = 1.
Run: Blender -b --factory-startup -P tools/blender/props_raft.py -- [--previews] [--only=raft,paddle]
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
import props_cove as CV
from props_cove import mat, sweep, rbox, prism, tint, xform, assemble, rope_wrap, assign_material

ARGS = args()
TAU = 2 * math.pi
ONLY = next((a.split("=", 1)[1].split(",") for a in ARGS if a.startswith("--only=")), None)
SLOT_BACK = Vector((0.0, 0.1, 0.45))          # V5's slot_back bone head (Blender coords)
BACK_Q = (0.7071068, 0.0, 0.0, 0.7071068)     # glTF (x, y, z, w): the inverse of slot_back's rest rotation


def grain(axis=1, k=1.0, off=Vector((1.0, 2.0, 0.0))):
    """Driftwood grain: streaks running along the given axis."""
    def f(co):
        s = [30.0, 30.0, 30.0]
        s[axis] = 2.0
        return k * (0.84 + 0.16 * noise.noise(Vector((co.x * s[0], co.y * s[1], co.z * s[2])) + off))
    return f


def log_y(x, y0, L, r, z, kind, seed):
    """One raft log lying along Y from y0, centre height z."""
    if kind == "bamboo":
        lg = CV.bamboo("log", 0.0, L, r * 0.95, node=0.3, seg=9)
        xform(lg, Matrix.Translation((x, y0, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'X'))
        return lg
    rnd = random.Random(seed)
    lg = sweep("log", [(x, y0, z), (x + rnd.uniform(-0.01, 0.01), y0 + L * 0.5, z + rnd.uniform(-0.006, 0.006)), (x, y0 + L, z)],
               [r, r * 1.03, r * 0.96], mat("wood_light" if kind == "honey" else "driftwood"), sides=9, seg=2, caps=('flat', 'flat'),
               wob=0.08, wob_f=6.0, seed=seed)

    tint(lg, lambda co: grain(1, 1.0, Vector((seed, 0, 0)))(co) * (1.1 if abs(co.y - y0) < 0.01 or abs(co.y - y0 - L) < 0.01 else 1.0))
    return lg


def pennant(base, length, height, m="coral", wave=0.02, along=Vector((1, 0, 0))):
    """A little triangular felt flag (a thin closed slab) flying from `base` along `along`, with a ripple."""
    base = Vector(base)
    along = Vector(along).normalized()
    side = Vector((0, 0, 1)).cross(along).normalized()
    bm = bmesh.new()
    rows = []
    n = 6
    for i in range(n + 1):
        u = i / n
        h = height * (1 - u)
        w = wave * math.sin(u * 5.5)
        c = base + along * length * u + side * w
        rows.append([bm.verts.new(c + Vector((0, 0, h)) - side * 0.005), bm.verts.new(c - Vector((0, 0, h)) - side * 0.005),
                     bm.verts.new(c - Vector((0, 0, h)) + side * 0.005), bm.verts.new(c + Vector((0, 0, h)) + side * 0.005)])
    for a, b in zip(rows, rows[1:]):
        for j in range(4):
            bm.faces.new((a[j], b[j], b[(j + 1) % 4], a[(j + 1) % 4]))
    bm.faces.new(rows[0])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("pennant")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat(m))
    ob = mesh_object("pennant", me)
    shade_smooth(ob)
    return ob


def build_raft():
    rnd = random.Random(2001)
    parts = []
    r = 0.072
    kinds = ["driftwood", "bamboo", "honey", "bamboo", "driftwood"]
    for k, (x, kind) in enumerate(zip((-0.3, -0.15, 0.0, 0.15, 0.3), kinds)):
        L = 0.95 * rnd.uniform(0.93, 1.0)
        y0 = -L / 2 + rnd.uniform(-0.02, 0.02)
        parts.append(log_y(x, y0, L, r, -r, kind, 2010 + k))
    # cross-poles underneath
    for y in (-0.3, 0.3):
        parts.append(tint(sweep("pole", [(-0.4, y, -2 * r - 0.012), (0.4, y + 0.01, -2 * r - 0.012)], 0.026, mat("wood_dark"), sides=6, seg=1), 0.85))
    # rope bindings: woven over the top of each log, down the sides, under the poles
    for y in (-0.3, 0.3):
        pts = []
        for k, x in enumerate((-0.3, -0.15, 0.0, 0.15, 0.3)):
            if k == 0:
                pts.append(Vector((x - 0.07, y, -0.012)))
            pts.append(Vector((x, y, 0.013)))
            if k < 4:
                pts.append(Vector((x + 0.075, y + 0.008 * (1 if k % 2 else -1), -0.03)))
        pts.append(Vector((0.37, y, -0.012)))
        pts += [Vector((0.39, y, -0.09)), Vector((0.36, y, -2 * r - 0.045)), Vector((-0.36, y, -2 * r - 0.045)), Vector((-0.39, y, -0.09))]
        parts.append(sweep("binding", pts, 0.015, mat("rope"), sides=4, seg=1, closed=True))
        parts.append(rope_wrap((0.37, y, -0.05), (0, 0, 1), 0.02, 0.02, 1.2, r=0.01))
    # the pennant on a stick at the back corner, lashed to the outer log
    sb = Vector((0.31, 0.38, -0.02))
    st = sweep("stick", [sb, sb + Vector((0.01, 0.015, 0.6))], [0.016, 0.012], mat("wood_dark"), sides=5, seg=1, caps=('flat', 'round'))
    parts.append(tint(st, 0.9))
    parts.append(rope_wrap(sb + Vector((0, 0, 0.04)), (0, 0, 1), 0.02, 0.04, 2.0, r=0.009))
    parts.append(pennant(sb + Vector((0.012, 0.015, 0.5)), 0.3, 0.08, along=Vector((-1.0, 0.2, 0)), wave=0.03))
    return assemble("raft", parts, rays=12, dist=0.12, strength=0.5, ground=False)


def build_raft_back():
    import outfits as OF
    V = OF.v5_model()
    h, _ = OF.hit_towards(V["torso"], (0, 0.8, 0.45), (0, 0, 0.45))
    yb = h.y if h else 0.15
    r = 0.046
    parts = []
    # the bundle: two logs stacked against the back, a third nestled behind them
    for k, (dy, z, kind, L) in enumerate(((r + 0.012, 0.405, "driftwood", 0.46), (r + 0.012, 0.405 + 2 * r, "bamboo", 0.44),
                                          (r + 0.012 + 1.72 * r, 0.405 + r, "driftwood", 0.42))):
        y = yb + dy
        if kind == "bamboo":
            lg = CV.bamboo("blog", 0.0, L, r * 0.95, node=0.21, seg=8)
            xform(lg, Matrix.Translation((-L / 2, y, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
        else:
            lg = sweep("blog", [(-L / 2, y, z), (0.0, y + 0.004, z), (L / 2, y, z)], [r, r * 1.03, r * 0.96], mat("driftwood"), sides=8, seg=1,
                       caps=('flat', 'flat'), wob=0.07, wob_f=7.0, seed=30 + k)
            tint(lg, grain(0, 1.0, Vector((k, 3, 0))))
        parts.append(lg)
    # rope bound round the bundle twice
    cy, cz = yb + r + 0.012 + 0.6 * r, 0.405 + r
    for x in (-0.13, 0.13):
        pts = []
        for i in range(12):
            a = TAU * i / 12
            pts.append(Vector((x, cy + math.cos(a) * (r * 1.95), cz + math.sin(a) * (r * 2.05))))
        parts.append(sweep("bind", pts, 0.011, mat("rope"), sides=4, seg=1, closed=True))
    # two rope straps crossing the chest, passing behind the bundle
    for A, B in (((-0.085, 0.0, 0.6), (0.2, 0.0, 0.3)), ((0.085, 0.0, 0.6), (-0.2, 0.0, 0.3))):
        pts, nrm = OF.sash_points(V, A, B, off=0.008, n=20)
        ob, vc = OF.band("strap", pts, [nrm] * len(pts), 0.016, 0.007, [(1, 1, 1)], mat("rope"), cs=4, closed=True)
        parts.append(ob)
    for o in (V["body"], V["face"]):
        bpy.data.objects.remove(o)
    ob = assemble("raft_back", parts, rays=12, dist=0.06, strength=0.5, ground=False)
    ob.data.transform(Matrix.Translation(-SLOT_BACK))   # origin = slot_back head
    ob["slot"] = "slot_back"
    ob["attach_quaternion"] = list(BACK_Q)
    ob["chest_offset"] = [0.0, -0.005, -0.10]
    return ob


def build_paddle():
    parts = []
    # the T-grip below the hand, the shaft up to the blade, twine at the throat
    parts.append(tint(sweep("tgrip", [(-0.075, 0, -0.2), (0.0, 0, -0.205), (0.075, 0, -0.2)], 0.022, mat("wood"), sides=7, seg=2), 0.92))
    parts.append(tint(sweep("shaft", [(0, 0, -0.21), (0.002, 0, 0.12), (0, 0, 0.42)], 0.02, mat("wood_light"), sides=8, seg=1, caps=(None, None)),
                      grain(2, 1.0)))
    parts.append(rope_wrap((0, 0, 0.33), (0, 0, 1), 0.022, 0.06, 4.0, r=0.006))
    # the blade: a rounded leaf shape, thin, with a spine and a coral-painted tip
    Z0, Z1, W = 0.36, 0.76, 0.088
    ol = []
    n = 12
    for k in range(n + 1):
        t = k / n
        w = 0.022 + (W - 0.022) * math.sin(min(1.0, t * 1.6) * math.pi / 2) ** 0.8 * (1 - t ** 3.2) ** 0.55
        ol.append((w, Z0 + (Z1 - Z0) * t))
    ol[-1] = (0.0, Z1)
    outline = ol + [(-x, z) for x, z in reversed(ol[:-1])]
    blade = prism("blade", outline, 0.022, mat("wood_light"))
    bm = bmesh.new()
    bm.from_mesh(blade.data)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.007, segments=1, affect='EDGES', clamp_overlap=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(blade.data)
    bm.free()
    for v in blade.data.vertices:   # a soft spine down the middle, the edges thinner
        v.co.y *= 0.55 + 0.45 * (1 - smoothstep(0.0, W, abs(v.co.x)))
    shade_smooth(blade)
    assign_material(blade, mat("coral"), lambda c, n_: c.z > 0.655)
    tint(blade, lambda co: (0.9 + 0.1 * noise.noise(Vector((co.x * 30, co.y * 30, co.z * 3)))) * (1.0 if co.z > 0.655 else 0.97))
    parts.append(blade)
    parts.append(tint(rbox("stripe", (2 * W * 0.92, 0.026, 0.018), (0, 0, 0.64), mat("cream"), 0.004, seg=1), 1.0))
    return assemble("paddle", parts, rays=12, dist=0.06, strength=0.5, ground=False)


PARTS = [("raft", build_raft), ("raft_back", build_raft_back), ("paddle", build_paddle)]


# ---------------------------------------------------------------- previews
def previews(objs):
    import outfits as OF
    by = {o.name: o for o in objs}
    mask_preview_materials(sheen=0.0)
    preview_scene(world=(0.55, 0.46, 0.6), floor_color=(0.5, 0.33, 0.16), res=700, scale=0.6)
    sc = bpy.context.scene
    sc.view_settings.exposure = -0.7
    shots = []
    for name in ("raft", "paddle"):
        if name not in by:
            continue
        ob = by[name]
        for o in objs:
            o.hide_render = o is not ob
        zs = [(ob.matrix_world @ Vector(c)).z for c in ob.bound_box]
        ob.location.z -= min(zs) - 0.002
        cam = frame_camera([ob], direction=(0.8, -1.7, 0.8) if name == "raft" else (1.0, -1.6, 0.5), lens=50, margin=1.1)
        sc.render.resolution_x = sc.render.resolution_y = 560
        p = os.path.join(PREVIEWS, f"raft_{name}.png")
        render_to(p, cam)
        bpy.data.objects.remove(cam)
        ob.location = (0, 0, 0)
        shots.append(p)
    # on the V5 Driftling: standing on the raft, carrying it on the back, holding the paddle
    V = OF.v5_model()
    felt_preview_materials(skip=("eye_black", "eye_shine"))
    for o in objs:
        o.hide_render = True
    sc.render.resolution_x = sc.render.resolution_y = 560
    v5 = []
    setups = []
    if "raft" in by:
        setups.append(("standing", [(by["raft"], (0, 0, 0.17))], [("three_quarter", (0.8, -0.8, 0.6), (0, 0, 0.45), 3.4)]))
    if "raft_back" in by:
        setups.append(("back", [(by["raft_back"], tuple(SLOT_BACK + Vector((0, 0, 0.17))))],
                       [("front", (0.2, -1.0, 0.25), (0, 0, 0.75), 3.2), ("three_quarter_back", (-0.8, 0.8, 0.45), (0, 0, 0.75), 3.2),
                        ("side", (1.0, 0.1, 0.2), (0, 0, 0.75), 3.2)]))
    if "paddle" in by:
        setups.append(("paddle", [(by["paddle"], (-0.24, -0.018, 0.266 + 0.17))], [("front", (0.4, -1.0, 0.3), (0, 0, 0.7), 3.6)]))
    for body in (V["body"], V["face"]):
        body.location.z += 0.17      # stand her on a box so the raft can hang below the floor line
    for tag, placed, views in setups:
        for ob, loc in placed:
            ob.hide_render = False
            ob.location = loc
        for vn, d, tgt, dist in views:
            tgt = Vector(tgt) + Vector((0, 0, 0.17))
            cam = camera("vc", tgt + Vector(d).normalized() * dist, tgt, lens=50)
            p = os.path.join(PREVIEWS, f"raft_v5_{tag}_{vn}.png")
            render_to(p, cam)
            bpy.data.objects.remove(cam)
            v5.append(p)
        for ob, loc in placed:
            ob.hide_render = True
            ob.location = (0, 0, 0)
    contact_sheet(shots + v5, os.path.join(PREVIEWS, "raft_sheet.png"), cols=4)


def main():
    ensure_dirs()
    reset()
    objs = []
    for name, fn in PARTS:
        if ONLY and name not in ONLY:
            continue
        ob = fn()
        assert ob.name == name, ob.name
        objs.append(ob)
        d = ob.dimensions
        lo = [min((ob.matrix_world @ Vector(c))[i] for c in ob.bound_box) for i in range(3)]
        hi = [max((ob.matrix_world @ Vector(c))[i] for c in ob.bound_box) for i in range(3)]
        print("TRIS", name, tri_count([ob]), "size %.2f x %.2f x %.2f" % (d.x, d.y, d.z),
              "x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f" % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]),
              "mats", ",".join(m.name for m in ob.data.materials))
    if not ONLY:
        export_glb(os.path.join(ASSETS, "raft.glb"), objs, extra=dict(export_extras=True))
    if "--previews" in ARGS:
        previews(objs)


if __name__ == "__main__":
    main()
