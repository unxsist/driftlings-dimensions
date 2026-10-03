"""Icons for the felt discs, rendered (docs/art/ref/ui-hud-lantern-felt.png): the skills as little
3D objects in wood, steel and felt (a signpost, a plank bridge, a pickaxe, a shovel, an umbrella, a
bomb, a rope coil, a wisp, a lantern, a prism, a kite and a raft), and the buttons as sewn-on felt
appliqué (gear, map, pause, play, home, speed, rewind, restart, nuke, back, check, plus, minus,
planet, book, hammer).

The button icons sit on every felt in the kit (cream discs, and the vivid pills and wayplanks of
the menu, the cards and the HUD), next to cream labels outlined in brown. So they're made the same
way: cream felt (with gold where a touch of colour helps), sewn onto a backing of brown felt that
shows all round as an outline (`backing()`). That reads on any felt, like the logo's letters on
their felt border. The skills sit on twelve vivid felts (one each, ui/kit.ts SKILL_FELT), so they
get the same brown backing, a little thinner (`skill_shot()`): a green umbrella on teal felt or a
rope coil on butter then still stands clear.

Each renders on a transparent square, seen from the front and a little above, and is laid over a
disc by the CSS (`.ic` in sprites.css).

  apps/game/public/ui/kit/icon_<name>.webp

Run: Blender -b --factory-startup -P tools/blender/ui_icons.py -- [--only=icon_guide,icon_gear]
"""
import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ui_sprites as U                      # noqa: E402
from ui_sprites import (felt_mat, thread_mat, wood_mat, rope_mat, quilted, stitch_on, outline_prism, rounded_rect,
                        densify, blob, apply_transform_, srgb, node, TAU)  # noqa: E402
from common import args, uvsphere, lathe, tube, pbr, link, apply_modifiers, shade_smooth, join, mesh_object  # noqa: E402
from mathutils import Vector, Matrix, Euler, noise  # noqa: E402
from ui_out import staged, pack            # noqa: E402

ARGS = args()
ONLY = None
for a in ARGS:
    if a.startswith("--only="):
        ONLY = [o for o in a.split("=", 1)[1].split(",") if o]
RES = 256

# The button appliqué's colours: the labels' cream and brown ink (ui/lantern.css), the logo's gold.
CREAM = "#fffaf0"
INK = "#5a2c16"
GOLD = "#ffbf2a"
TAN = "#c4925e"          # thread on cream felt
BOMB = "#5b46d6"         # bombs: a vivid indigo felt (dark enough to be a bomb, never a smudge)


def wanted(name):
    return ONLY is None or any(name == o or (o.endswith("*") and name.startswith(o[:-1])) for o in ONLY)


def scene():
    sc = U.new_scene()
    sc.cycles.samples = 48
    return sc


def front_cam(size=2.3, elev=22, center=(0, 0, 0)):
    """Ortho camera looking along +Y (front), tipped down by `elev` degrees."""
    cd = bpy.data.cameras.new("cam")
    cd.type = 'ORTHO'
    cd.ortho_scale = size
    co = bpy.data.objects.new("cam", cd)
    e = math.radians(elev)
    c = Vector(center)
    co.location = c + Vector((0, -20 * math.cos(e), 20 * math.sin(e)))
    co.rotation_euler = (math.pi / 2 - e, 0, 0)
    link(co)
    sc = bpy.context.scene
    sc.camera = co
    sc.render.resolution_x = sc.render.resolution_y = RES
    sc.render.resolution_percentage = 100
    return co


def shoot(name):
    sc = bpy.context.scene
    sc.render.filepath = staged(name)
    bpy.ops.render.render(write_still=True)
    pack(name, q=88)


def backing(grow=0.11, elev=8, hexcol=INK, voxel=0.012, skip=()):
    """Brown felt behind everything in the scene, `grow` wider all round as the camera sees it: the
    outline that lifts a button's appliqué off whatever felt it sits on.

    Built from the icon's own silhouette, so it fits any shape: every mesh is copied, flattened along
    the view into a thin slab just behind the deepest part, voxel-remeshed into one piece, pushed out
    along its normals by `grow` (which also fills narrow gaps, so a pause sign's two bars share one
    backing), and remeshed again to tidy where the push folded over itself. Meshes whose names start
    with anything in `skip` (loose sparkles round an icon) get none."""
    e = math.radians(elev)
    f = Vector((0, math.cos(e), -math.sin(e)))        # the camera's forward (front_cam)
    bpy.context.view_layer.update()                    # (some parts were turned after placing)
    copies = []
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and not any(o.name.startswith(k) for k in skip)]:
        me = o.data.copy()
        me.transform(o.matrix_world)
        copies.append(mesh_object(o.name + "_bk", me))
    ob = join(copies, "backing")
    ob.data.materials.clear()
    ds = [v.co.dot(f) for v in ob.data.vertices]
    lo, hi = min(ds), max(ds)
    thick = voxel * 5
    for v, d in zip(ob.data.vertices, ds):
        v.co += f * (hi + 0.02 + thick * (d - lo) / max(hi - lo, 1e-6) - d)
    ob.data.update()
    m = ob.modifiers.new("rm", 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    apply_modifiers(ob)
    d = ob.modifiers.new("grow", 'DISPLACE')
    d.direction = 'NORMAL'
    d.mid_level = 0.0
    d.strength = grow
    apply_modifiers(ob)
    m = ob.modifiers.new("rm", 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    sm = ob.modifiers.new("sm", 'SMOOTH')
    sm.factor = 0.6
    sm.iterations = 4
    apply_modifiers(ob)
    shade_smooth(ob)
    ob.data.materials.append(felt_mat("backing", hexcol, fuzz=0.35))
    from ui_sprites import add_fuzz
    add_fuzz(ob, count=3000, length=0.016)
    return ob


def light_front():
    """Turn the sprite scene's lights (ui_sprites.new_scene, set up for cameras looking down) round
    to light a front view: the warm key from the upper left in front, the cool fill from the right.
    Lit from behind, the appliqué's faces only caught the fill and every colour went dusty."""
    at = {"key": (-4.0, -5.0, 4.5), "fill": (5.0, -4.0, 1.5), "top": (0.0, -2.0, 8.0)}
    energy = {"key": 760, "fill": 150, "top": 120}     # bright enough for cream to read as the labels' cream
    for o in bpy.data.objects:
        if o.type == 'LIGHT' and o.name in at:
            o.data.energy = energy[o.name]
            o.location = at[o.name]
            o.rotation_euler = (Vector((0, 0, 0)) - Vector(at[o.name])).to_track_quat('-Z', 'Y').to_euler()


def button_shot(name, size=2.2, elev=8, center=(0, 0, 0), grow=0.11):
    """A button icon: front light, its brown backing, the camera, the render."""
    light_front()
    backing(grow, elev)
    front_cam(size, elev, center)
    shoot(name)


def skill_shot(name, size=2.3, elev=18, center=(0, 0, 0), grow=0.085, skip=()):
    """A skill icon: front light, a thinner brown backing (the object's own shading carries it), the
    camera, the render."""
    light_front()
    backing(grow, elev, skip=skip)
    front_cam(size, elev, center)
    shoot(name)


def wood(name="wood", light="#e9c993", mid="#cf9f62", dark="#9a6a3c"):
    return wood_mat(name, light=light, mid=mid, dark=dark, grain_scale=1.6, weather=0.5)


def steel(name="steel"):
    return pbr(name, srgb("#a9b3bd"), rough=0.35, metal=0.9)


def box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.03):
    """A bevelled box (size = full extents)."""
    sx, sy, sz = size
    ob = outline_prism(name, [(-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2)], sz, mat, bevel=bevel, segs=2)
    ob.location = (0, 0, -sz / 2)
    apply_transform_(ob)
    ob.rotation_euler = rot
    ob.location = loc
    apply_transform_(ob)
    return ob


def slab(name, pts, depth, mat, rot=(math.pi / 2, 0, 0), loc=(0, 0, 0), bevel=0.03):
    """A 2D outline (x, y) extruded `depth`, stood up to face the front camera."""
    ob = outline_prism(name, pts, depth, mat, bevel=bevel, segs=2)
    ob.location = (0, 0, -depth / 2)
    apply_transform_(ob)
    ob.rotation_euler = rot
    ob.location = loc
    apply_transform_(ob)
    return ob


def felt_piece(name, pts, hexcol, depth=0.16, thread="#fff6e2", inset=0.1, stand=True, loc=(0, 0, 0), stitches=True, puff=0.07):
    """A sewn-on felt cut-out: padded, with a running stitch just inside its edge."""
    fm = felt_mat(f"{name}f", hexcol)
    p = quilted(name, densify(pts, 0.02), depth, fm, puff=puff, groove_at=inset, groove=0.035, voxel=0.014, fuzz=(2500, 0.02))
    parts = [p]
    if stitches:
        tm = thread_mat(f"{name}t", thread)
        inner = shrink(pts, inset)
        st = stitch_on(f"{name}s", p, densify(inner, 0.02), tm, length=0.06, gap=0.045, radius=0.013)
        if st:
            parts.append(st)
    for ob in parts:
        if stand:
            ob.rotation_euler = (math.pi / 2, 0, 0)
        ob.location = loc
        apply_transform_(ob)
    return p


def shrink(pts, d):
    """Offset a closed outline inwards by about d (via centroid scaling, good for convex-ish)."""
    cx = sum(p[0] for p in pts) / len(pts)
    cy = sum(p[1] for p in pts) / len(pts)
    out = []
    for x, y in pts:
        vx, vy = x - cx, y - cy
        ln = math.hypot(vx, vy) or 1
        k = max(0.0, (ln - d) / ln)
        out.append((cx + vx * k, cy + vy * k))
    return out


def circle(r, n=64, cx=0.0, cy=0.0):
    return [(cx + math.cos(TAU * i / n) * r, cy + math.sin(TAU * i / n) * r) for i in range(n)]


def round_poly(pts, r=0.06, n=5):
    """Round the corners of a polygon."""
    out = []
    m = len(pts)
    for i in range(m):
        p0, p1, p2 = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % m])
        a, b = (p0 - p1).normalized(), (p2 - p1).normalized()
        rr = min(r, (p0 - p1).length / 2.2, (p2 - p1).length / 2.2)
        s, e = p1 + a * rr, p1 + b * rr
        for k in range(n + 1):
            t = k / n
            q = s.lerp(p1, t).lerp(p1.lerp(e, t), t)
            out.append((q.x, q.y))
    return out


# ---------------------------------------------------------------- skills
def icon_guide():
    """A wooden signpost with two arrow boards, pointing both ways."""
    scene()
    wm = wood()
    pale = wood("pale", "#f3dcae", "#e2bf86", "#bb8f58")
    box("post", (0.2, 0.2, 2.0), (0, 0.05, -0.05), wm)
    box("cap", (0.26, 0.26, 0.08), (0, 0.05, 0.97), wm)
    a1 = [(-0.75, -0.2), (0.55, -0.2), (0.85, 0.0), (0.55, 0.2), (-0.75, 0.2)]
    a2 = [(0.75, -0.19), (-0.55, -0.19), (-0.85, 0.0), (-0.55, 0.19), (0.75, 0.19)]
    slab("b1", round_poly(a1, 0.05), 0.1, pale, loc=(0.1, -0.12, 0.55))
    slab("b2", round_poly(a2, 0.05), 0.1, pale, loc=(-0.1, -0.12, 0.05))
    ink = pbr("ink", srgb("#6a4326"), rough=0.9)
    for z, s in ((0.55, 1), (0.05, -1)):
        tube(f"ar{z}", [Vector((-0.35 * s, -0.18, z)), Vector((0.3 * s, -0.18, z))], 0.025, ink, res=2)
        tube(f"ah{z}", [Vector((0.15 * s, -0.18, z + 0.1)), Vector((0.3 * s, -0.18, z)), Vector((0.15 * s, -0.18, z - 0.1))], 0.025, ink, res=2)
    # A tuft of grass at the foot.
    gm = felt_mat("grass", "#6fa53e", fuzz=0.6)
    for i in range(7):
        a = TAU * i / 7
        blob(f"g{i}", (math.cos(a) * 0.22, math.sin(a) * 0.12, -0.98), (0.2, 0.08, 0.1), a, gm)
    skill_shot("icon_guide", 2.45, 18, (0, 0, 0))


def icon_builder():
    """A little arched plank bridge with rope rails."""
    scene()
    wm = wood()
    pale = wood("pale", "#f0d4a2", "#d9b07a", "#ad7f4b")
    rm = rope_mat()
    n = 9
    for i in range(n):
        t = i / (n - 1)
        x = -0.95 + 1.9 * t
        z = math.sin(t * math.pi) * 0.35 - 0.25
        ang = math.cos(t * math.pi) * 0.55
        box(f"pl{i}", (0.2, 0.75, 0.07), (x, 0, z), pale if i % 2 else wm, rot=(0, -ang * 0.7, 0), bevel=0.02)
    for y in (-0.36, 0.36):
        posts = []
        for i in (0, 2, 4, 6, 8):
            t = i / (n - 1)
            x = -0.95 + 1.9 * t
            z = math.sin(t * math.pi) * 0.35 - 0.25
            box(f"po{y}{i}", (0.09, 0.09, 0.42), (x, y, z + 0.2), wm, bevel=0.015)
            posts.append(Vector((x, y, z + 0.38)))
        tube(f"rail{y}", posts, 0.03, rm, res=6)
    skill_shot("icon_builder", 2.45, 30, (0, 0, 0.0))


def icon_basher():
    """A pickaxe: a honey wood handle, a curved steel head."""
    scene()
    wm = wood()
    st = steel()
    rot = Matrix.Rotation(math.radians(-38), 4, 'Y')
    h = tube("handle", [Vector((0, 0, -0.95)), Vector((0, 0, 0.75))], 0.075, wm, res=4)
    left = [Vector((-0.9 * t, 0, 0.74 + math.sin((1 - t) * math.pi / 2) * 0.0 - t * t * 0.22)) for t in [i / 8 for i in range(9)]]
    right = [Vector((0.9 * t, 0, 0.74 - t * t * 0.22)) for t in [i / 8 for i in range(9)]]
    head = tube("head", left, 0.13, st, res=8, taper=(1.0, 0.18))
    head2 = tube("head2", right, 0.13, st, res=8, taper=(1.0, 0.18))
    head2.data.transform(rot)
    collar = lathe("collar", [(0.0, 0.62), (0.13, 0.62), (0.13, 0.86), (0.0, 0.86)], seg=20, mat=st)
    band = pbr("band", srgb("#c4433a"), rough=0.8)
    lathe("grip", [(0.0, -0.9), (0.09, -0.9), (0.09, -0.5), (0.0, -0.5)], seg=16, mat=band)
    for ob in (h, head, collar, bpy.data.objects["grip"]):
        ob.data.transform(rot)
    skill_shot("icon_basher", 2.4, 12, (0, 0, -0.05))


def icon_digger():
    """A shovel: wooden shaft with a D-grip, a rounded steel blade."""
    scene()
    wm = wood()
    st = steel()
    rot = Matrix.Rotation(math.radians(28), 4, 'Y')
    parts = [tube("shaft", [Vector((0, 0, -0.35)), Vector((0, 0, 0.8))], 0.065, wm, res=4)]
    parts.append(tube("grip", [Vector((-0.16, 0, 0.82)), Vector((-0.17, 0, 1.0)), Vector((0, 0, 1.05)), Vector((0.17, 0, 1.0)), Vector((0.16, 0, 0.82))], 0.045, wm, res=6))
    blade = [(-0.32, 0.0), (0.32, 0.0), (0.33, -0.45), (0.2, -0.68), (0.0, -0.78), (-0.2, -0.68), (-0.33, -0.45)]
    b = slab("blade", round_poly(blade, 0.08), 0.06, st, loc=(0, 0, -0.32))
    # Dish the blade a little.
    for v in b.data.vertices:
        v.co.y += (v.co.x ** 2) * 0.35
    b.data.update()
    parts.append(b)
    parts.append(lathe("collar", [(0.0, -0.4), (0.1, -0.4), (0.09, -0.15), (0.0, -0.15)], seg=16, mat=st))
    for ob in parts:
        ob.data.transform(rot)
    skill_shot("icon_digger", 2.4, 14, (0, 0, 0.05))


def icon_floater():
    """A felt umbrella: a scalloped canopy with stitched panels, a wooden crook handle. Blue and
    cream panels, like the umbrella a Driftling carries (props_items.py), in the logo's brighter blue."""
    scene()
    fm = felt_mat("canopy", "#2f6fe0")
    fm2 = felt_mat("canopy2", "#fff3dc")
    wm = wood()
    prof = [(0.0, 0.72), (0.3, 0.66), (0.6, 0.48), (0.86, 0.22), (0.98, 0.02)]

    def scallop(r, z, phi):
        k = 1 - 0.08 * abs(math.sin(phi * 4)) if z < 0.1 else 1
        return r * k, z - (0.06 * (1 - abs(math.cos(phi * 4))) if z < 0.1 else 0)
    c = lathe("canopy", prof, seg=96, mat=fm, radial_fn=scallop)
    c.data.materials.append(fm2)
    for p in c.data.polygons:
        ang = math.atan2(p.center.y, p.center.x)
        p.material_index = int(((ang + math.pi) / (TAU / 8))) % 2
    tm = thread_mat("t", "#fff3d6")
    for k in range(8):
        a = TAU * k / 8
        tube(f"rib{k}", [Vector((math.cos(a) * r * 1.01, math.sin(a) * r * 1.01, z + 0.012)) for r, z in prof], 0.012, tm, res=3)
    tube("tip", [Vector((0, 0, 0.7)), Vector((0, 0, 0.88))], 0.035, wm, res=2)
    tube("shaft", [Vector((0, 0, 0.7)), Vector((0, 0, -0.62)), Vector((0.04, 0, -0.78)), Vector((0.2, 0, -0.84)), Vector((0.32, 0, -0.72))], 0.05, wm, res=8)
    skill_shot("icon_floater", 2.4, 20, (0, 0, 0.02))


def icon_bomber():
    """A round felt bomb with a cap, a fuse and a spark."""
    scene()
    fm = felt_mat("bomb", BOMB)
    b = uvsphere("bomb", 0.62, (48, 32), (0, 0, -0.15), mat=fm)
    from ui_sprites import add_fuzz
    add_fuzz(b, count=5000, length=0.02)
    tm = thread_mat("t", "#cdb8e0")
    st = steel("cap")
    lathe("cap", [(0.0, 0.42), (0.2, 0.42), (0.22, 0.47), (0.2, 0.6), (0.0, 0.6)], seg=24, mat=st)
    rm = rope_mat()
    tube("fuse", [Vector((0, 0, 0.58)), Vector((0.06, 0, 0.72)), Vector((0.22, 0, 0.8)), Vector((0.36, 0, 0.74))], 0.035, rm, res=6)
    spark = U.emit_mat("spark", "#ffd45a", 6.0)
    for i in range(8):
        a = TAU * i / 8
        L = 0.16 if i % 2 else 0.1
        tube(f"sp{i}", [Vector((0.4, -0.05, 0.76)), Vector((0.4 + math.cos(a) * L, -0.05, 0.76 + math.sin(a) * L))], 0.02, spark, res=2)
    # A shine and a stitched seam round the middle.
    shine = pbr("shine", srgb("#c9bcff"), rough=0.6)
    blob("shine", (-0.22, -0.52, 0.08), (0.12, 0.04, 0.07), 0.5, shine)
    from ui_sprites import stitches as stitch_line
    pts = [(math.cos(a) * 0.63, math.sin(a) * 0.63) for a in [TAU * i / 80 for i in range(80)]]
    s = stitch_line("seam", pts, 0, tm, length=0.06, gap=0.045, radius=0.014)
    if s:
        s.location = (0, 0, -0.15)
        s.rotation_euler = (math.radians(75), 0, 0)
    skill_shot("icon_bomber", 2.4, 16, (0, 0, 0.05))


def icon_climber():
    """A coil of rope with a steel grappling hook."""
    scene()
    rm = rope_mat()
    st = steel()
    for k in range(4):
        r = 0.55 - k * 0.07
        pts = [Vector((math.cos(a) * r, math.sin(a) * r * 0.55, -0.25 + k * 0.08 + math.sin(a) * 0.04)) for a in [TAU * i / 40 for i in range(41)]]
        tube(f"coil{k}", pts, 0.07, rm, res=4)
    tube("lead", [Vector((0.48, -0.1, -0.15)), Vector((0.6, -0.2, 0.15)), Vector((0.45, -0.2, 0.5)), Vector((0.2, -0.2, 0.6))], 0.06, rm, res=6)
    tube("shank", [Vector((0.2, -0.2, 0.6)), Vector((0.0, -0.2, 0.75))], 0.05, st, res=2)
    for s in (-1, 1):
        tube(f"prong{s}", [Vector((0.0, -0.2, 0.75)), Vector((s * 0.22, -0.2, 0.86)), Vector((s * 0.3, -0.2, 0.72)), Vector((s * 0.22, -0.2, 0.62))], 0.04, st, res=6, taper=(1, 0.4))
    skill_shot("icon_climber", 2.05, 30, (0.05, 0, 0.18))


def icon_wisp():
    """A wisp: a little white felt flame, glowing faintly blue, a spiral sewn into it."""
    scene()
    pts = []
    for i in range(40):
        t = i / 40
        a = TAU * t
        # A teardrop with its tip curling to the right.
        r = 0.5 * (1 - 0.55 * max(0.0, math.sin(a)) ** 3)
        x, y = math.cos(a) * r * 0.95, math.sin(a) * r - 0.15
        if math.sin(a) > 0.2:
            y += (math.sin(a) - 0.2) * 0.9
            x += (math.sin(a) - 0.2) ** 2 * 0.5
        pts.append((x, y))
    p = felt_piece("flame", pts, "#e2f4ff", depth=0.2, inset=0.08, thread="#7fc0e8", puff=0.1)
    m = p.active_material
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Emission Color"].default_value = (*srgb("#bfe8ff"), 1)
    bsdf.inputs["Emission Strength"].default_value = 0.5
    thread = U.emit_mat("spiral", "#5aa8dc", 0.6)
    sp = [Vector((math.cos(a) * 0.04 * a, -0.27, -0.12 + math.sin(a) * 0.04 * a)) for a in [i * 0.3 for i in range(28)]]
    tube("spiral", sp, 0.022, thread, res=4)
    core = U.emit_mat("core", "#ffffff", 4.0)
    for i, (x, z, r) in enumerate([(-0.66, 0.42, 0.05), (0.62, -0.3, 0.045), (-0.52, -0.55, 0.035), (0.6, 0.6, 0.04)]):
        uvsphere(f"mote{i}", r, (8, 6), (x, -0.3, z), mat=core)
    skill_shot("icon_wisp", 2.2, 8, (0, 0, 0.05), skip=("mote",))


def icon_lantern():
    """A little paper lantern (the Mushroom skill)."""
    scene()
    paper = U.emit_mat("paper", "#ffcf7a", 2.6)
    rib = pbr("rib", srgb("#b5652f"), rough=0.7)
    capw = pbr("capw", srgb("#5a3d27"), rough=0.7)
    prof = [(0.26, 0.55), (0.4, 0.46), (0.48, 0.22), (0.5, 0.0), (0.48, -0.22), (0.4, -0.46), (0.26, -0.55)]
    lathe("body", prof, seg=48, mat=paper, radial_fn=lambda rr, zz, phi: (rr * (1 + 0.04 * abs(math.sin(phi * 6))), zz))
    for k in range(6):
        a = TAU * k / 6 + 0.3
        tube(f"r{k}", [Vector((math.cos(a) * rr * 1.04, math.sin(a) * rr * 1.04, zz)) for rr, zz in prof], 0.014, rib, res=6)
    for z in (0.6, -0.6):
        lathe(f"cap{z}", [(0.0, z + 0.06), (0.24, z + 0.06), (0.28, z), (0.24, z - 0.06), (0.0, z - 0.06)], seg=24, mat=capw)
    tube("hook", [Vector((0, 0, 0.66)), Vector((0, 0, 0.82)), Vector((0.08, 0, 0.92)), Vector((0, 0, 1.0))], 0.025, capw, res=6)
    tas = pbr("tas", srgb("#c9443a"), rough=0.8)
    for k in range(6):
        a = TAU * k / 6
        tube(f"t{k}", [Vector((math.cos(a) * 0.04, math.sin(a) * 0.04, -0.66)), Vector((math.cos(a) * 0.06, math.sin(a) * 0.06, -0.95))], 0.014, tas, res=3)
    skill_shot("icon_lantern", 2.4, 10, (0, 0, 0.0))


def icon_prism():
    """A cut crystal prism (the Crystal skill): violet glass, a beam of light in, a rainbow out."""
    scene()
    glass = bpy.data.materials.new("glass")
    glass.use_nodes = True
    b = glass.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*srgb("#c7b0ff"), 1)
    b.inputs["Roughness"].default_value = 0.12
    b.inputs["Transmission Weight"].default_value = 0.55
    b.inputs["Emission Color"].default_value = (*srgb("#8f6cf5"), 1)
    b.inputs["Emission Strength"].default_value = 0.35
    b.inputs["IOR"].default_value = 1.45
    tri = [(0.0, 0.62), (-0.58, -0.4), (0.58, -0.4)]
    p = outline_prism("prism", tri, 0.6, glass, bevel=0.05, segs=2)
    p.location = (0, 0, -0.3)
    apply_transform_(p)
    p.rotation_euler = (math.radians(90), 0, math.radians(28))
    apply_transform_(p)
    edge = U.emit_mat("edge", "#e9ddff", 1.5)
    beam = U.emit_mat("beam", "#fff8e0", 2.5)
    tube("in", [Vector((-1.1, -0.3, 0.35)), Vector((-0.25, -0.3, 0.05))], 0.04, beam, res=2)
    for i, c in enumerate(["#ff6e8a", "#ffc93c", "#8cf06a", "#58b2f2", "#a57cf2"]):
        m = U.emit_mat(f"ray{i}", c, 2.2)
        a = math.radians(-8 - i * 8)
        tube(f"ray{i}", [Vector((0.28, -0.4, 0.0)), Vector((0.28 + math.cos(a) * 0.8, -0.4, math.sin(a) * 0.8))], 0.035, m, res=2)
    skill_shot("icon_prism", 2.4, 24, (0, 0, -0.05), skip=("in", "ray"))   # the light shines free


def icon_kite():
    """A diamond felt kite with stitched panels, a cross of sticks and a bowed tail."""
    scene()
    cols = ["#ff8a6c", "#ffc93c", "#58b2f2", "#a57cf2"]
    top, right, bot, left = (0, 0.82), (0.5, 0.22), (0, -0.5), (-0.5, 0.22)
    centre = (0, 0.22)
    quads = [(top, right, centre), (right, bot, centre), (bot, left, centre), (left, top, centre)]
    for i, q in enumerate(quads):
        felt_piece(f"k{i}", [q[0], q[1], q[2]], cols[i], depth=0.08, inset=0.07, stitches=False, puff=0.03)
    wm = wood()
    tube("s1", [Vector((0, -0.07, 0.82)), Vector((0, -0.07, -0.5))], 0.025, wm, res=2)
    tube("s2", [Vector((-0.5, -0.07, 0.22)), Vector((0.5, -0.07, 0.22))], 0.025, wm, res=2)
    rm = rope_mat()
    tail = [Vector((math.sin(t * 7) * 0.18 + t * 0.45, -0.07, -0.5 - t * 0.5)) for t in [i / 10 for i in range(11)]]
    tube("tail", tail, 0.02, rm, res=6)
    for i, t in enumerate((0.3, 0.6, 0.9)):
        p = tail[int(t * 10)]
        bm = felt_mat(f"bow{i}", cols[i])
        for s in (-1, 1):
            blob(f"bow{i}{s}", (p.x + s * 0.08, p.y - 0.02, p.z), (0.09, 0.03, 0.05), 0, bm)
    skill_shot("icon_kite", 2.1, 6, (0.08, 0, 0.1))


def icon_raft():
    """A little raft of lashed logs (the Raft skill): honey and bamboo logs bound with rope, a paddle laid across
    it with a coral tip, a tiny coral pennant on a stick at the back."""
    scene()
    w1 = wood()
    w2 = wood("pale", "#f3dcae", "#e2bf86", "#bb8f58")
    bam = wood("bamboo", "#f6d98a", "#e2b85c", "#b48c3e")
    rm = rope_mat()
    node_m = pbr("node", srgb("#b8893a"), rough=0.7)
    ys = [-0.5, -0.25, 0.0, 0.25, 0.5]
    for i, y in enumerate(ys):
        m = (w1, bam, w2, bam, w1)[i]
        L = 1.62 + (0.07 if i % 2 else -0.03)
        x0 = -L / 2 + (0.05 if i % 2 else -0.04)
        tube(f"log{i}", [Vector((x0, y, 0)), Vector((x0 + L, y, 0))], 0.122, m, res=2)
        if m is bam:   # bamboo nodes
            for k in range(1, 4):
                x = x0 + L * k / 4
                r = tube(f"node{i}{k}", [Vector((x - 0.012, y, 0)), Vector((x + 0.012, y, 0))], 0.132, node_m, res=2)
    # rope lashings woven over the logs, near each end
    for x in (-0.52, 0.52):
        pts = [Vector((x, -0.68, -0.02))]
        for i, y in enumerate(ys):
            pts.append(Vector((x, y, 0.13)))
            if i < 4:
                pts.append(Vector((x + (0.02 if i % 2 else -0.02), y + 0.125, 0.06)))
        pts.append(Vector((x, 0.68, -0.02)))
        tube(f"lash{x}", pts, 0.035, rm, res=4)
    # the paddle laid across the deck: a shaft with a T-grip, a broad blade with a coral-dipped tip
    wp = wood("paddle", "#f0d29c", "#dcb06e", "#a8773f")
    coral = felt_mat("tip", "#ff6e58")
    # the pennant on its stick at the back corner
    dw = wood("stick", "#c9955a", "#a8703e", "#7a4e2a")
    tube("stick", [Vector((-0.62, 0.45, 0.0)), Vector((-0.6, 0.45, 0.92))], 0.032, dw, res=2)
    flag = felt_mat("flag", "#ff6e58")
    slab("flag", round_poly([(-0.6, 0.9), (-0.6, 0.62), (-0.14, 0.76)], 0.03), 0.04, flag, loc=(0.0, 0.47, 0.0))
    for ob in [o for o in bpy.data.objects if o.type == 'MESH']:
        ob.data.transform(Matrix.Rotation(math.radians(-12), 4, 'Z'))
    # the paddle crossing in front, its blade turned to face us
    paddle = [tube("shaft", [Vector((-0.9, 0, 0)), Vector((0.22, 0, 0))], 0.05, wp, res=2),
              tube("tgrip", [Vector((-0.9, 0, -0.14)), Vector((-0.9, 0, 0.14))], 0.05, wp, res=2)]
    bl = [(0.14, -0.07), (0.36, -0.17), (0.64, -0.18), (0.84, -0.11), (0.9, 0.0), (0.84, 0.11), (0.64, 0.18), (0.36, 0.17), (0.14, 0.07)]
    paddle.append(slab("blade", round_poly(bl, 0.05), 0.06, wp))
    tip = [(0.68, -0.175), (0.84, -0.11), (0.9, 0.0), (0.84, 0.11), (0.68, 0.175)]
    paddle.append(slab("ptip", round_poly(tip, 0.04), 0.075, coral, loc=(0, -0.005, 0)))
    M = Matrix.Translation((0.02, -0.75, 0.1)) @ Matrix.Rotation(math.radians(-26), 4, 'Y')
    for ob in paddle:
        ob.data.transform(M)
    skill_shot("icon_raft", 2.25, 30, (0.0, 0, 0.12))


# ---------------------------------------------------------------- buttons (felt appliqué)
def gear_pts(r_out=0.8, r_in=0.62, teeth=8, n=12):
    pts = []
    for t in range(teeth):
        a0 = TAU * t / teeth
        w = TAU / teeth
        for k in range(n):
            a = a0 + w * k / n
            f = (k / n)
            r = r_out if 0.12 < f < 0.5 else r_in
            pts.append((math.cos(a) * r, math.sin(a) * r))
    return round_poly(pts, 0.04, 2)


def icon_gear():
    """A gold felt gear with a cream hub (Settings): gold so it reads on the cream disc too."""
    scene()
    felt_piece("gear", gear_pts(), GOLD, depth=0.18, inset=0.13)
    felt_piece("hub", circle(0.3), CREAM, depth=0.22, inset=0.07, thread=TAN, loc=(0, -0.02, 0))
    button_shot("icon_gear", 2.1)


def icon_map():
    """A folded cream paper map with a red dotted trail to an X (the galaxy map)."""
    scene()
    cols = [CREAM, "#f6e2b8", CREAM]
    for i, x in enumerate((-0.52, 0.0, 0.52)):
        pts = [(x - 0.26, -0.62 + (0.06 if i % 2 else 0)), (x + 0.26, -0.62 + (0 if i % 2 else 0.06)), (x + 0.26, 0.62 + (0 if i % 2 else 0.06)), (x - 0.26, 0.62 + (0.06 if i % 2 else 0))]
        felt_piece(f"m{i}", pts, cols[i], depth=0.08, inset=0.06, thread=TAN, loc=(0, -0.02 * (i % 2), 0), puff=0.03)
    trail = felt_mat("trail", "#e8402c", fuzz=0.4)
    pts = [Vector((-0.6 + 1.1 * t, -0.15, -0.35 + math.sin(t * 6) * 0.18 + t * 0.4)) for t in [i / 30 for i in range(31)]]
    for i in range(0, 28, 4):      # long, bold dashes: they must read on a 24 px button icon
        tube(f"tr{i}", [pts[i], pts[i + 1], pts[i + 2]], 0.06, trail, res=2)
    tube("x1", [Vector((0.38, -0.15, 0.26)), Vector((0.62, -0.15, 0.5))], 0.075, trail, res=2)
    tube("x2", [Vector((0.38, -0.15, 0.5)), Vector((0.62, -0.15, 0.26))], 0.075, trail, res=2)
    button_shot("icon_map", 2.0)


def icon_pause():
    scene()
    for x in (-0.3, 0.3):
        felt_piece(f"bar{x}", rounded_rect(0.34, 1.2, 0.14, 8), CREAM, depth=0.18, inset=0.08, thread=TAN, loc=(x, 0, 0))
    button_shot("icon_pause", 2.0)


def icon_play():
    scene()
    felt_piece("tri", round_poly([(-0.42, 0.62), (0.62, 0.0), (-0.42, -0.62)], 0.14), CREAM, depth=0.18, inset=0.1, thread=TAN, loc=(0.06, 0, 0))
    button_shot("icon_play", 2.0)


def icon_speed():
    scene()
    for i, x in enumerate((-0.36, 0.3)):
        felt_piece(f"tri{i}", round_poly([(-0.38, 0.5), (0.4, 0.0), (-0.38, -0.5)], 0.1), CREAM, depth=0.16, inset=0.08, thread=TAN, loc=(x, -0.01 * i, 0))
    button_shot("icon_speed", 2.0)


def icon_rewind():
    scene()
    for i, x in enumerate((0.36, -0.3)):
        felt_piece(f"tri{i}", round_poly([(0.38, 0.5), (-0.4, 0.0), (0.38, -0.5)], 0.1), CREAM, depth=0.16, inset=0.08, thread=TAN, loc=(x, -0.01 * i, 0))
    button_shot("icon_rewind", 2.0)


def icon_restart():
    """A circular arrow, open at the top right so it reads as 'go round again', not a ring."""
    scene()
    outer, inner = 0.64, 0.36
    a0, a1 = math.radians(112), math.radians(392)
    n = 50
    pts = [(math.cos(a0 + (a1 - a0) * i / n) * outer, math.sin(a0 + (a1 - a0) * i / n) * outer) for i in range(n + 1)]
    pts += [(math.cos(a1 - (a1 - a0) * i / n) * inner, math.sin(a1 - (a1 - a0) * i / n) * inner) for i in range(n + 1)]
    felt_piece("arc", pts, CREAM, depth=0.16, inset=0.07, thread=TAN)
    # The arrowhead at the arc's start, pointing on round (clockwise) into the gap.
    ah = a0
    c = Vector((math.cos(ah), math.sin(ah))) * ((outer + inner) / 2)
    t = Vector((-math.sin(ah), math.cos(ah)))
    nrm = Vector((math.cos(ah), math.sin(ah)))
    head = [tuple(c + nrm * 0.31 + t * 0.04), tuple(c - nrm * 0.31 + t * 0.04), tuple(c - t * 0.4)]
    felt_piece("head", round_poly(head, 0.05), CREAM, depth=0.16, inset=0.06, thread=TAN, loc=(0, -0.01, 0))
    button_shot("icon_restart", 2.1)


def icon_nuke():
    """Three little felt bombs: everyone pops at once."""
    scene()
    fm = felt_mat("bomb", BOMB)
    shine = felt_mat("shine", "#c9bcff", fuzz=0.5)
    rm = rope_mat()
    spark = U.emit_mat("spark", "#ffd45a", 6.0)
    for i, (x, z, r) in enumerate([(-0.42, -0.3, 0.36), (0.42, -0.3, 0.36), (0.0, 0.18, 0.4)]):
        y = -0.1 * (i == 2)
        uvsphere(f"b{i}", r, (32, 20), (x, y, z), mat=fm)
        blob(f"sh{i}", (x - r * 0.38, y - r * 0.86, z + r * 0.34), (r * 0.2, 0.03, r * 0.13), 0.5, shine)
        tube(f"f{i}", [Vector((x, -0.1, z + r * 0.9)), Vector((x + 0.08, -0.1, z + r * 1.25))], 0.03, rm, res=3)
        uvsphere(f"s{i}", 0.075, (8, 6), (x + 0.1, -0.12, z + r * 1.3), mat=spark)
    button_shot("icon_nuke", 2.1, 12, (0, 0, 0.05))


def icon_home():
    """A felt cottage: cream walls, a red roof, a little door and window."""
    scene()
    felt_piece("walls", rounded_rect(1.0, 0.72, 0.06, 4), CREAM, depth=0.14, inset=0.07, thread=TAN, loc=(0, 0, -0.3))
    felt_piece("roof", round_poly([(-0.72, 0.02), (0.0, 0.62), (0.72, 0.02)], 0.06), "#e2462e", depth=0.18, inset=0.08, loc=(0, -0.03, 0.08))
    felt_piece("door", rounded_rect(0.26, 0.42, 0.1, 6), "#8a4a26", depth=0.24, inset=0.05, stitches=False, loc=(-0.18, -0.03, -0.46))
    felt_piece("win", rounded_rect(0.24, 0.22, 0.05, 4), "#ffcf3a", depth=0.24, inset=0.04, stitches=False, loc=(0.24, -0.03, -0.24))
    felt_piece("chim", rounded_rect(0.14, 0.3, 0.03, 3), "#8a4a26", depth=0.12, inset=0.04, stitches=False, loc=(0.38, 0.03, 0.42))
    button_shot("icon_home", 2.0)


def icon_back():
    scene()
    pts = [(-0.7, 0.0), (-0.1, 0.55), (-0.1, 0.22), (0.66, 0.22), (0.66, -0.22), (-0.1, -0.22), (-0.1, -0.55)]
    felt_piece("arrow", round_poly(pts, 0.08), CREAM, depth=0.16, inset=0.07, thread=TAN)
    button_shot("icon_back", 2.0)


def icon_check():
    scene()
    pts = [(-0.66, 0.06), (-0.4, 0.3), (-0.16, 0.06), (0.44, 0.62), (0.7, 0.36), (-0.16, -0.48)]
    felt_piece("tick", round_poly(pts, 0.08), CREAM, depth=0.16, inset=0.07, thread=TAN)
    button_shot("icon_check", 2.0)


def icon_plus():
    """Brown ink on the stone discs (these two keep no backing: they only ever sit on stone)."""
    scene()
    pts = [(-0.18, 0.62), (0.18, 0.62), (0.18, 0.18), (0.62, 0.18), (0.62, -0.18), (0.18, -0.18), (0.18, -0.62), (-0.18, -0.62), (-0.18, -0.18), (-0.62, -0.18), (-0.62, 0.18), (-0.18, 0.18)]
    felt_piece("plus", round_poly(pts, 0.06), "#8a5a33", depth=0.16, inset=0.06)
    front_cam(2.0, 8)
    shoot("icon_plus")


def icon_minus():
    scene()
    felt_piece("minus", rounded_rect(1.24, 0.36, 0.16, 8), "#8a5a33", depth=0.16, inset=0.07)
    front_cam(2.0, 8)
    shoot("icon_minus")


def icon_planet():
    """A magenta felt planet with a thick golden ring and a few gold stars (Galaxy), like the
    planet in the logo: it stands out from the lilac felt it sits on."""
    scene()
    fm = felt_mat("planet", "#e03a9c")
    uvsphere("planet", 0.53, (48, 32), (0, 0, 0), mat=fm)
    gm = felt_mat("ring", "#ffc21e")
    pts = [Vector((math.cos(a) * 0.86, math.sin(a) * 0.86, 0)) for a in [TAU * i / 64 for i in range(65)]]
    r = tube("ring", pts, 0.095, gm, res=4)
    r.rotation_euler = (math.radians(14), math.radians(-20), 0)
    apply_transform_(r)
    # (The ring's back half is drawn as is: the sphere hides it.)
    sm = felt_mat("spot", "#ff8fcf")
    blob("spot", (-0.2, -0.43, 0.22), (0.14, 0.05, 0.1), 0.4, sm)
    star = U.emit_mat("star", "#ffe27a", 1.2)
    for i, (x, z) in enumerate([(0.18, 0.3), (0.3, -0.05), (-0.05, 0.4)]):
        uvsphere(f"st{i}", 0.045, (8, 6), (x, -0.52 + abs(x) * 0.3, z), mat=star)
    button_shot("icon_planet", 2.15, 22)


def icon_book():
    """An open book of felt pages in a gold cover (Credits, How it works)."""
    scene()
    cover = felt_mat("cover", GOLD)
    pages = felt_mat("pages", CREAM, fuzz=0.4)
    for s in (-1, 1):
        c = slab(f"cov{s}", rounded_rect(0.78, 1.1, 0.06, 4), 0.06, cover, loc=(s * 0.4, 0.04, 0))
        c.rotation_euler = (0, s * math.radians(-12), 0)
        p = slab(f"pg{s}", rounded_rect(0.7, 1.0, 0.04, 4), 0.1, pages, loc=(s * 0.37, -0.04, 0.0))
        p.rotation_euler = (0, s * math.radians(-12), 0)
    ink = pbr("ink", srgb("#a0683e"), rough=0.9)
    for s in (-1, 1):
        for k in range(4):
            z = 0.28 - k * 0.17
            tube(f"ln{s}{k}", [Vector((s * 0.14, -0.12, z)), Vector((s * 0.6, -0.12, z - 0.02 * s))], 0.016, ink, res=2)
    button_shot("icon_book", 2.1, 10)


def icon_hammer():
    """A wooden mallet (Create)."""
    scene()
    wm = wood()
    head = wood("head", "#d9a066", "#b57a43", "#82532c")
    rot = Matrix.Rotation(math.radians(-35), 4, 'Y')
    h = tube("handle", [Vector((0, 0, -0.85)), Vector((0, 0, 0.45))], 0.07, wm, res=4)
    m = lathe("mallet", [(0.0, -0.42), (0.26, -0.42), (0.28, -0.38), (0.28, 0.38), (0.26, 0.42), (0.0, 0.42)], seg=32, mat=head)
    m.rotation_euler = (0, math.pi / 2, 0)
    m.location = (0, 0, 0.55)
    apply_transform_(m)
    band = pbr("band", srgb("#e2462e"), rough=0.8)
    for x in (-0.28, 0.28):
        b = lathe(f"band{x}", [(0.0, -0.04), (0.29, -0.04), (0.29, 0.04), (0.0, 0.04)], seg=32, mat=band)
        b.rotation_euler = (0, math.pi / 2, 0)
        b.location = (x, 0, 0.55)
        apply_transform_(b)
    for ob in (h, m, bpy.data.objects[f"band{-0.28}"], bpy.data.objects[f"band{0.28}"]):
        ob.data.transform(rot)
    button_shot("icon_hammer", 2.3, 14, (0, 0, -0.05))


ICONS = [icon_guide, icon_builder, icon_basher, icon_digger, icon_floater, icon_bomber, icon_climber, icon_wisp, icon_lantern,
         icon_prism, icon_kite, icon_raft, icon_gear, icon_map, icon_pause, icon_play, icon_speed, icon_rewind, icon_restart, icon_nuke,
         icon_home, icon_back, icon_check, icon_plus, icon_minus, icon_planet, icon_book, icon_hammer]


def main():
    for fn in ICONS:
        if wanted(fn.__name__):
            print("BUILD", fn.__name__, flush=True)
            fn()


main()
