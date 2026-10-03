"""UI sprites for the lantern-lit felt interface -> apps/game/public/ui/*.png

The reference mockups (docs/art/ref/ui-*.png) look rendered, not drawn: fuzzy felt with a
running stitch, weathered pale wood, hemp rope, glowing paper lanterns. So the UI's pieces are
rendered here, each on a transparent background, and the game lays them out with CSS
(border-image 9-slices for anything that stretches).

  felt_disc_<c>     round felt badges/buttons (per palette colour), stitched rim
  felt_pill_<c>     felt pills (menu tags, plaques, toggles): 9-slice
  felt_panel        a big cream felt board with a stitched inset border: 9-slice
  felt_tab_<c>      felt tabs (settings): 9-slice
  felt_tex_<c>      a square of plain felt (tileable-ish fill)
  plank_*           weathered boards: shelf, sign, tag, button (9-slice)
  log_*             a round log beam (top of the HUD) and log frame pieces
  branch            a pale birch branch with leaves
  rope_v, rope_h    twisted hemp rope, tileable along its length
  lantern           a glowing paper lantern
  lemming_head      a fuzzy felt lemming head (the saved counter)
  star_on/off       felt stars
  keycap, knob      a wooden keycap (9-slice) and a leaf-carved knob
  flowers, leaves   little corner decorations
  logo              a felt banner with felt letters (superseded by the Driftlings: Dimensions
                    logo in docs/art/ref; the menu uses /ui/logo_driftlings.webp)

Cycles, orthographic cameras, transparent film, Standard view transform (colours as picked).
Run: Blender -b --factory-startup -P tools/blender/ui_sprites.py -- [--only name,name] [--samples N]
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
OUT = os.path.join(REPO, "apps", "game", "public", "ui")
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", "Fredoka-700.ttf")
ONLY = None
SAMPLES = 64
for a in ARGS:
    if a.startswith("--only="):
        ONLY = set(a.split("=", 1)[1].split(","))
    if a.startswith("--samples="):
        SAMPLES = int(a.split("=", 1)[1])
TAU = 2 * math.pi

# The felt palette (docs/art/ART_DIRECTION.md §2, the Sunset Portal look): name -> hex.
PALETTE = {
    "cream": "#f7e4c2", "sage": "#8cc860", "moss": "#4e9a2c", "rose": "#f27c8c", "pink": "#ff8cc0",
    "sky": "#58b2f2", "lilac": "#a57cf2", "butter": "#ffc93c", "peach": "#ffa56c", "coral": "#ff6e58",
    "teal": "#3ecfc6", "stone": "#dcc8b0", "slate": "#8c9ed8", "gold": "#ffbf2a",
}


def honey(h):
    """Warm a birch colour to honey wood: the hue/saturation/value shift that takes birch
    #cdb48e to honey #dcaa6c, applied to every wood, bark and rope colour."""
    import colorsys
    rgb = lambda x: [int(x.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    hb, sb, vb = colorsys.rgb_to_hsv(*rgb("#cdb48e"))
    ht, st, vt = colorsys.rgb_to_hsv(*rgb("#dcaa6c"))
    hh, ss, vv = colorsys.rgb_to_hsv(*rgb(h))
    r, g, b = colorsys.hsv_to_rgb((hh + ht - hb) % 1, min(1, ss * min(st / sb, 4)), min(1, vv * vt / vb))
    return "#%02x%02x%02x" % tuple(round(x * 255) for x in (r, g, b))


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ---------------------------------------------------------------- scene
def new_scene():
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    # CPU: the Metal device hangs in background mode here.
    sc.cycles.device = 'CPU'
    sc.render.threads_mode = 'AUTO'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (1.0, 0.95, 0.88, 1)
    bg.inputs["Strength"].default_value = 0.3
    # Warm key from the upper left, a cooler fill from the right, a soft top light.
    def area(name, loc, energy, color, size):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        d = Vector((0, 0, 0)) - Vector(loc)
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        link(lo)
    area("key", (-4.5, 4.0, 4.5), 520, (1.0, 0.9, 0.76), 3.0)
    area("fill", (5.0, -3.0, 3.5), 110, (0.82, 0.88, 1.0), 5.0)
    area("top", (0, 0, 8.0), 90, (1.0, 1.0, 1.0), 8.0)
    return sc


def ortho_cam(w, h, px_per_unit=None, res=None, center=(0, 0), tilt=0.0):
    """A top-down orthographic camera framing w×h units around center; res = (px, px)."""
    cd = bpy.data.cameras.new("cam")
    cd.type = 'ORTHO'
    cd.ortho_scale = max(w, h)
    co = bpy.data.objects.new("cam", cd)
    co.location = (center[0], center[1] - math.sin(tilt) * 20, math.cos(tilt) * 20)
    co.rotation_euler = (tilt, 0, 0)
    link(co)
    sc = bpy.context.scene
    sc.camera = co
    if res is None:
        k = px_per_unit or 128
        res = (int(round(w * k)), int(round(h * k)))
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    cd.sensor_fit = 'HORIZONTAL' if w >= h else 'VERTICAL'
    return co


def render(name):
    path = os.path.join(OUT, f"{name}.png")
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("SPRITE", name, bpy.context.scene.render.resolution_x, "x", bpy.context.scene.render.resolution_y)


def wanted(name):
    return ONLY is None or name in ONLY or any(name.startswith(o.rstrip("*")) for o in ONLY if o.endswith("*"))


# ---------------------------------------------------------------- materials
def node(nt, kind, **kw):
    n = nt.nodes.new(kind)
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def felt_mat(name, hexcol, fuzz=1.0, dark=0.0):
    """Wool felt: a sheen-y rough surface with fibre bump and a little colour mottling."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    base = srgb(hexcol)
    base = tuple(c * (1 - dark) for c in base)
    tc = node(nt, "ShaderNodeTexCoord")
    n1 = node(nt, "ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 9.0
    n1.inputs["Detail"].default_value = 8.0
    n1.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    ramp = node(nt, "ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[0].color = (*[c * 0.78 for c in base], 1)
    ramp.color_ramp.elements[1].position = 0.7
    ramp.color_ramp.elements[1].color = (*[min(1, c * 1.12) for c in base], 1)
    nt.links.new(n1.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 1.0
    b.inputs["Sheen Weight"].default_value = 0.8 * fuzz
    b.inputs["Sheen Roughness"].default_value = 0.45
    b.inputs["Sheen Tint"].default_value = (1, 1, 1, 1)
    b.inputs["Subsurface Weight"].default_value = 0.15
    b.inputs["Subsurface Radius"].default_value = (0.05, 0.04, 0.03)
    # Fibres: fine voronoi scratches + noise.
    v = node(nt, "ShaderNodeTexVoronoi")
    v.feature = 'DISTANCE_TO_EDGE'
    v.inputs["Scale"].default_value = 90.0
    nt.links.new(tc.outputs["Object"], v.inputs["Vector"])
    n2 = node(nt, "ShaderNodeTexNoise")
    n2.inputs["Scale"].default_value = 160.0
    n2.inputs["Detail"].default_value = 12.0
    nt.links.new(tc.outputs["Object"], n2.inputs["Vector"])
    mx = node(nt, "ShaderNodeMath", operation='ADD')
    nt.links.new(v.outputs["Distance"], mx.inputs[0])
    nt.links.new(n2.outputs["Fac"], mx.inputs[1])
    bump = node(nt, "ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.7
    bump.inputs["Distance"].default_value = 0.012
    nt.links.new(mx.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def thread_mat(name, hexcol):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*srgb(hexcol), 1)
    b.inputs["Roughness"].default_value = 0.75
    b.inputs["Sheen Weight"].default_value = 0.5
    return m


def wood_mat(name, light="#e6d3b2", mid="#cdb28c", dark="#a3825d", grain_scale=1.0, weather=1.0, tint=True):
    """Honey-warm weathered wood: grain bands along X, knots, darker worn edges. `tint=False` takes
    the colours as they are (no honey shift)."""
    if tint:
        light, mid, dark = honey(light), honey(mid), honey(dark)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    tc = node(nt, "ShaderNodeTexCoord")
    mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.12, 2.4, 1.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    # Grain: noise stretched along the board (irregular streaks, not stripes), plus a few
    # darker fibres.
    wv = node(nt, "ShaderNodeTexNoise")
    wv.inputs["Scale"].default_value = 2.2 * grain_scale
    wv.inputs["Detail"].default_value = 12.0
    wv.inputs["Roughness"].default_value = 0.62
    wv.inputs["Distortion"].default_value = 0.4
    nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
    ramp = node(nt, "ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position = 0.28
    cr.elements[0].color = (*srgb(dark), 1)
    cr.elements[1].position = 0.46
    cr.elements[1].color = (*srgb(mid), 1)
    e = cr.elements.new(0.62)
    e.color = (*srgb(light), 1)
    nt.links.new(wv.outputs["Fac"], ramp.inputs["Fac"])
    # Mottling and scuffs.
    n1 = node(nt, "ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 1.2
    n1.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    gray = node(nt, "ShaderNodeValToRGB")
    gray.color_ramp.elements[0].position = 0.3
    gray.color_ramp.elements[0].color = (0.8, 0.78, 0.76, 1)
    gray.color_ramp.elements[1].position = 0.75
    gray.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1)
    nt.links.new(n1.outputs["Fac"], gray.inputs["Fac"])
    mix = node(nt, "ShaderNodeMix")
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs["Factor"].default_value = 1.0 * weather
    nt.links.new(ramp.outputs["Color"], mix.inputs[6])
    nt.links.new(gray.outputs["Color"], mix.inputs[7])
    # Edges and crevices darker (ambient occlusion), like weathered wood.
    ao = node(nt, "ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.15
    edge = node(nt, "ShaderNodeValToRGB")
    edge.color_ramp.elements[0].position = 0.35
    edge.color_ramp.elements[0].color = (0.55, 0.47, 0.4, 1)
    edge.color_ramp.elements[1].position = 0.9
    edge.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1)
    nt.links.new(ao.outputs["AO"], edge.inputs["Fac"])
    mix2 = node(nt, "ShaderNodeMix")
    mix2.data_type = 'RGBA'
    mix2.blend_type = 'MULTIPLY'
    mix2.inputs["Factor"].default_value = 0.8
    nt.links.new(mix.outputs[2], mix2.inputs[6])
    nt.links.new(edge.outputs["Color"], mix2.inputs[7])
    nt.links.new(mix2.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.78
    # Bump: grain + fine scratches.
    n2 = node(nt, "ShaderNodeTexNoise")
    n2.inputs["Scale"].default_value = 60.0
    n2.inputs["Detail"].default_value = 10.0
    nt.links.new(mp.outputs["Vector"], n2.inputs["Vector"])
    add = node(nt, "ShaderNodeMath", operation='ADD')
    nt.links.new(wv.outputs["Fac"], add.inputs[0])
    nt.links.new(n2.outputs["Fac"], add.inputs[1])
    bump = node(nt, "ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(add.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def rope_mat(name="rope"):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    tc = node(nt, "ShaderNodeTexCoord")
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 60.0
    n.inputs["Detail"].default_value = 6
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    ramp = node(nt, "ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*srgb(honey("#8f7248")), 1)
    ramp.color_ramp.elements[1].color = (*srgb(honey("#d6bd8c")), 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.9
    b.inputs["Sheen Weight"].default_value = 0.6
    bump = node(nt, "ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.5
    nt.links.new(n.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def emit_mat(name, hexcol, strength=4.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*srgb(hexcol), 1)
    b.inputs["Emission Color"].default_value = (*srgb(hexcol), 1)
    b.inputs["Emission Strength"].default_value = strength
    return m


# ---------------------------------------------------------------- geometry helpers
def outline_prism(name, pts2d, depth, mat, bevel=0.03, segs=3):
    """Extrude a closed 2D outline (x, y) into a slab of `depth`, bevelled all round."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0)) for x, y in pts2d]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
    for v in top:
        v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, affect='EDGES', clamp_overlap=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def poly_dist(p, poly):
    """Distance from 2D point p to the closed polyline poly."""
    best = 1e9
    px, py = p
    for i in range(len(poly)):
        ax, ay = poly[i]
        bx, by = poly[(i + 1) % len(poly)]
        vx, vy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy or 1e-9)))
        d = math.hypot(px - ax - vx * t, py - ay - vy * t)
        if d < best:
            best = d
    return best


def quilted(name, outline, depth, mat, puff=0.07, groove_at=0.15, groove=0.045, voxel=0.018, fuzz=None):
    """A felt piece: the outline extruded, remeshed, its top puffed up like padded felt and
    pinched into a groove where the stitches run (groove_at in from the edge)."""
    ob = outline_prism(name, outline, depth, mat, bevel=min(0.05, depth * 0.35), segs=3)
    mod = ob.modifiers.new("rm", 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = voxel
    apply_modifiers(ob)
    coarse = outline[::max(1, len(outline) // 160)]
    for v in ob.data.vertices:
        if v.co.z < depth * 0.6:
            continue
        d = poly_dist((v.co.x, v.co.y), coarse)
        lift = puff * smoothstep(0.0, 0.3, d) * (0.85 + 0.15 * noise.noise(Vector((v.co.x * 2, v.co.y * 2, 3))))
        dip = groove * math.exp(-((d - groove_at) / 0.035) ** 2)
        v.co.z += (lift - dip) * smoothstep(depth * 0.6, depth, v.co.z)
    ob.data.update()
    sm = ob.modifiers.new("sm", 'SMOOTH')
    sm.factor = 0.5
    sm.iterations = 2
    apply_modifiers(ob)
    shade_smooth(ob)
    if fuzz:
        add_fuzz(ob, count=fuzz[0], length=fuzz[1])
    return ob


def surface_z(ob, x, y):
    """Height of a mesh's top at (x, y) (nearest top vertex)."""
    best, bz = 1e9, 0.0
    for v in ob.data.vertices:
        d = (v.co.x - x) ** 2 + (v.co.y - y) ** 2
        if d < best:
            best, bz = d, v.co.z
    return bz


def stitch_on(name, ob, path, mat, length=0.07, gap=0.045, radius=0.014, closed=True, lift=0.004):
    """Stitches lying in the groove of a quilted piece (each dash follows the surface)."""
    from mathutils.kdtree import KDTree
    top = [v.co.copy() for v in ob.data.vertices if v.normal.z > 0.3]
    kd = KDTree(len(top))
    for i, c in enumerate(top):
        kd.insert(Vector((c.x, c.y, 0)), i)
    kd.balance()
    def z_at(x, y):
        co, i, d = kd.find(Vector((x, y, 0)))
        return top[i].z
    pts = [Vector((p[0], p[1], 0)) for p in path]
    if closed:
        pts.append(pts[0])
    seg = [(pts[i], pts[i + 1], (pts[i + 1] - pts[i]).length) for i in range(len(pts) - 1)]
    total = sum(s[2] for s in seg)
    parts, d, k = [], 0.0, 0
    while d + length < total:
        a = point_at(seg, d)
        b = point_at(seg, d + length)
        a.z = z_at(a.x, a.y) + lift
        b.z = z_at(b.x, b.y) + lift
        parts.append(capsule(f"{name}{k}", a, b, radius, mat))
        d += length + gap
        k += 1
    return join(parts, name) if parts else None


def rounded_rect(w, h, r, n=10, wobble=0.0, seed=0):
    """Outline of a w×h rounded rectangle (centred), r corner radius, optional edge wobble."""
    pts = []
    corners = [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]
    for cx, cy, a0 in corners:
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    if wobble:
        out = []
        for i, (x, y) in enumerate(pts):
            k = noise.noise(Vector((x * 1.7 + seed, y * 1.7, seed * 0.3))) * wobble
            ln = math.hypot(x, y) or 1
            out.append((x + x / ln * k, y + y / ln * k))
        pts = out
    return pts


def densify(pts, step):
    out = []
    for i in range(len(pts)):
        a, b = Vector(pts[i]), Vector(pts[(i + 1) % len(pts)])
        n = max(1, int((b - a).length / step))
        for k in range(n):
            p = a.lerp(b, k / n)
            out.append((p.x, p.y))
    return out


def stitches(name, path, z, mat, length=0.07, gap=0.05, radius=0.012, closed=True):
    """A running stitch along a polyline: short thread dashes lying on the surface."""
    parts = []
    pts = [Vector((p[0], p[1], z)) for p in path]
    if closed:
        pts.append(pts[0])
    # Walk the path at fixed spacing.
    seg = []
    for i in range(len(pts) - 1):
        seg.append((pts[i], pts[i + 1], (pts[i + 1] - pts[i]).length))
    total = sum(s[2] for s in seg)
    d = 0.0
    k = 0
    while d + length < total:
        a = point_at(seg, d)
        b = point_at(seg, d + length)
        parts.append(capsule(f"{name}{k}", a, b, radius, mat))
        d += length + gap
        k += 1
    return join(parts, name) if parts else None


def point_at(seg, d):
    for a, b, ln in seg:
        if d <= ln:
            return a.lerp(b, d / ln if ln else 0)
        d -= ln
    return seg[-1][1]


def capsule(name, a, b, r, mat):
    d = b - a
    ob = uvsphere(name, 1.0, (8, 6), mat=mat)
    ob.scale = (d.length / 2 + r, r, r * 0.9)
    ob.rotation_euler = (0, 0, math.atan2(d.y, d.x))
    ob.location = (a + b) / 2
    bpy.context.view_layer.update()
    me = ob.data
    me.transform(ob.matrix_basis)
    ob.matrix_basis = Matrix.Identity(4)
    return ob


def add_fuzz(ob, count=6000, length=0.025, mat=None):
    """Short hairs over a felt piece so its edges look fuzzy."""
    mod = ob.modifiers.new("fuzz", 'PARTICLE_SYSTEM')
    ps = mod.particle_system.settings
    ps.type = 'HAIR'
    ps.count = count
    ps.hair_length = length
    ps.use_advanced_hair = False
    ps.child_type = 'NONE'
    ps.display_step = 2
    ps.render_step = 3
    ps.radius_scale = 1.0
    ps.root_radius = 0.0035
    ps.tip_radius = 0.0008
    ps.material_slot = ob.material_slots[0].name if ob.material_slots else ""
    return mod


# ---------------------------------------------------------------- sprites
def felt_disc(name, hexcol, thread="#fbf3e2"):
    new_scene()
    fm = felt_mat("felt", hexcol)
    tm = thread_mat("thread", thread)
    circle = [(math.cos(a) * 1.0, math.sin(a) * 1.0) for a in [TAU * i / 160 for i in range(160)]]
    disc = quilted("disc", circle, 0.14, fm, puff=0.09, groove_at=0.17, groove=0.05, fuzz=(9000, 0.03))
    ring = [(math.cos(a) * 0.83, math.sin(a) * 0.83) for a in [TAU * i / 200 for i in range(200)]]
    stitch_on("st", disc, ring, tm, length=0.08, gap=0.05, radius=0.017)
    ortho_cam(2.24, 2.24, res=(256, 256))
    render(name)


def felt_pill(name, hexcol, thread="#fbf3e2", w=4.0, h=1.0):
    new_scene()
    fm = felt_mat("felt", hexcol)
    tm = thread_mat("thread", thread)
    r = h / 2 * 0.92
    pill = quilted("pill", densify(rounded_rect(w, h, r, 14), 0.02), 0.12, fm, puff=0.07, groove_at=0.13, groove=0.04, fuzz=(14000, 0.03))
    inset = rounded_rect(w - 0.26, h - 0.26, r - 0.13, 14)
    stitch_on("st", pill, densify(inset, 0.02), tm, length=0.075, gap=0.05, radius=0.015)
    ortho_cam(w + 0.2, h + 0.2, res=(int((w + 0.2) * 96), int((h + 0.2) * 96)))
    render(name)


def felt_panel(name, hexcol="#f9e6c8", thread="#c9ac84"):
    new_scene()
    fm = felt_mat("felt", hexcol, fuzz=0.7)
    tm = thread_mat("thread", thread)
    w = h = 4.0
    pan = quilted("panel", densify(rounded_rect(w, h, 0.45, 14), 0.03), 0.12, fm, puff=0.06, groove_at=0.17, groove=0.035, voxel=0.025, fuzz=(24000, 0.025))
    inset = rounded_rect(w - 0.34, h - 0.34, 0.3, 14)
    stitch_on("st", pan, densify(inset, 0.02), tm, length=0.08, gap=0.055, radius=0.014)
    ortho_cam(w + 0.1, h + 0.1, res=(512, 512))
    render(name)


def felt_tab(name, hexcol, thread="#fbf3e2"):
    new_scene()
    fm = felt_mat("felt", hexcol)
    tm = thread_mat("thread", thread)
    w, h, r = 2.4, 1.0, 0.32
    # Rounded top corners, square bottom.
    pts = []
    for cx, cy, a0 in [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90)]:
        for i in range(13):
            a = math.radians(a0 + 90 * i / 12)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    pts += [(-w / 2, -h / 2), (w / 2, -h / 2)]
    tab = outline_prism("tab", pts, 0.12, fm, bevel=0.05, segs=3)
    add_fuzz(tab, count=5000, length=0.022)
    inner = []
    ri = r - 0.12
    for cx, cy, a0 in [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90)]:
        for i in range(13):
            a = math.radians(a0 + 90 * i / 12)
            inner.append((cx + math.cos(a) * ri, cy + math.sin(a) * ri))
    inner += [(-w / 2 + 0.12, -h / 2 + 0.05), (w / 2 - 0.12, -h / 2 + 0.05)]
    stitches("st", densify(inner, 0.02)[:-40], 0.125, tm, length=0.07, gap=0.045, radius=0.013, closed=False)
    ortho_cam(w + 0.1, h + 0.1, res=(int((w + 0.1) * 110), int((h + 0.1) * 110)))
    render(name)


def felt_tex(name, hexcol):
    new_scene()
    fm = felt_mat("felt", hexcol, fuzz=0.6)
    sq = outline_prism("sq", [(-2, -2), (2, -2), (2, 2), (-2, 2)], 0.1, fm, bevel=0.0)
    add_fuzz(sq, count=12000, length=0.02)
    ortho_cam(3.6, 3.6, res=(512, 512))
    render(name)


def plank(name, w, h, seed=1, light="#e6d3b3", mid="#cdb48e", dark="#8f6e4c", res_k=110, depth=0.28, knots=2):
    """A weathered board: irregular rounded outline, grain along its length, a crack or two."""
    new_scene()
    wm = wood_mat("wood", light, mid, dark)
    r = min(h * 0.28, 0.35)
    out = rounded_rect(w, h, r, 10, wobble=0.045, seed=seed)
    # (Keep the outline under ~250 points: the bevel gets very slow on long n-gons.)
    out = densify(out, max(0.05, 2 * (w + h) / 250))
    rng = random.Random(seed)
    # Chip the corners a little.
    out = [(x + rng.uniform(-0.008, 0.008), y + rng.uniform(-0.008, 0.008)) for x, y in out]
    print("PLANK outline", len(out), flush=True)
    board = outline_prism("board", out, depth, wm, bevel=0.05, segs=3)
    print("PLANK prism", len(board.data.vertices), flush=True)
    # Subdivide the top face a little and dent it so light rakes across the grain.
    # Even topology for the dents (subsurf chokes on the long n-gon caps).
    mod = board.modifiers.new("rm", 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = max(0.018, w / 400)
    apply_modifiers(board)
    shade_smooth(board)
    print("PLANK subsurf", len(board.data.vertices), flush=True)
    for v in board.data.vertices:
        if v.co.z > depth * 0.5:
            v.co.z += noise.noise(Vector((v.co.x * 0.8, v.co.y * 3.0, seed))) * 0.035
    board.data.update()
    # Cracks: thin dark grooves along the grain near the ends.
    crack_m = bpy.data.materials.new("crack")
    crack_m.use_nodes = True
    cb = crack_m.node_tree.nodes.get("Principled BSDF")
    cb.inputs["Base Color"].default_value = (*srgb("#6b5238"), 1)
    cb.inputs["Roughness"].default_value = 1.0
    parts = []
    for k in range(2):
        x0 = (-1 if k == 0 else 1) * (w / 2 - rng.uniform(0.25, 0.55))
        y0 = rng.uniform(-h * 0.25, h * 0.25)
        pts = [Vector((x0 + (1 if k == 0 else -1) * i * 0.08, y0 + rng.uniform(-0.01, 0.01), depth + 0.012)) for i in range(rng.randint(3, 6))]
        for i in range(len(pts) - 1):
            parts.append(capsule(f"cr{k}{i}", pts[i], pts[i + 1], 0.008, crack_m))
    for k in range(knots):
        kx = rng.uniform(-w * 0.35, w * 0.35)
        ky = rng.uniform(-h * 0.2, h * 0.2)
        kn = uvsphere(f"knot{k}", 1.0, (16, 8), (kx, ky, depth + 0.002), (0.035, 0.018, 0.006), mat=crack_m)
        parts.append(kn)
    ortho_cam(w + 0.12, h + 0.12, res=(int((w + 0.12) * res_k), int((h + 0.12) * res_k)))
    render(name)


def log_beam(name, length=12.0, r=0.42, seed=3):
    """A round weathered log lying along X (end caps show rings), rope wraps."""
    new_scene()
    wm = wood_mat("wood", light="#dcc39c", mid="#b99a70", dark="#7e603f", grain_scale=2.2)
    prof = [(0.0, -length / 2), (r * 0.8, -length / 2), (r * 0.97, -length / 2 + 0.06)]
    prof += [(r, -length / 2 + 0.12 + (length - 0.24) * i / 60) for i in range(61)]
    prof += [(r * 0.97, length / 2 - 0.06), (r * 0.8, length / 2), (0.0, length / 2)]
    ob = lathe("log", prof, seg=40, mat=wm)
    ob.rotation_euler = (0, math.pi / 2, 0)
    apply_transform_(ob)
    for v in ob.data.vertices:
        v.co += v.normal * noise.noise(Vector((v.co.x * 0.6, v.co.y * 4, v.co.z * 4 + seed))) * 0.04
    ob.data.update()
    shade_smooth(ob)
    rm = rope_mat()
    for x in (-length / 2 + 1.2, length / 2 - 1.2):
        for k in range(5):
            t = tube(f"wrap{x}{k}", [Vector((x + k * 0.07 - 0.14, math.cos(a) * (r + 0.03), math.sin(a) * (r + 0.03))) for a in [TAU * i / 16 for i in range(17)]], 0.035, rm, res=4)
    ortho_cam(length + 0.2, r * 2 + 0.3, res=(int((length + 0.2) * 80), int((r * 2 + 0.3) * 80)))
    render(name)


def blob(name, loc, scale, rotz, mat, seg=(12, 8)):
    """A squashed sphere (petal, leaf) rotated about its own centre, then placed."""
    ob = uvsphere(name, 1.0, seg, (0, 0, 0), scale, mat=mat)
    ob.rotation_euler = (0, 0, rotz)
    ob.location = loc
    apply_transform_(ob)
    return ob


def apply_transform_(ob):
    me = ob.data
    me.transform(ob.matrix_basis)
    ob.matrix_basis = Matrix.Identity(4)


def rope(name, length=2.0, r=0.05, vertical=True):
    """Three twisted strands; the helix period divides the length so it tiles."""
    new_scene()
    rm = rope_mat()
    turns = 6
    for s in range(3):
        pts = []
        n = 120
        for i in range(n + 1):
            t = i / n
            a = TAU * turns * t + s * TAU / 3
            pts.append(Vector((math.cos(a) * r * 0.55, math.sin(a) * r * 0.55, -length / 2 - 0.2 + (length + 0.4) * t)))
        tube(f"strand{s}", pts, r * 0.5, rm, res=2, bevel_res=3)
    for o in bpy.data.objects:
        if o.type == 'MESH':
            if not vertical:
                o.rotation_euler = (0, math.pi / 2, 0)
            else:
                o.rotation_euler = (-math.pi / 2, 0, 0)
    bpy.context.view_layer.update()
    if vertical:
        ortho_cam(r * 3, length, res=(24, int(length * 120)))
    else:
        ortho_cam(length, r * 3, res=(int(length * 120), 24))
    render(name)


def lantern(name):
    new_scene()
    paper = bpy.data.materials.new("paper")
    paper.use_nodes = True
    nt = paper.node_tree
    b = nt.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*srgb("#ffd79a"), 1)
    b.inputs["Emission Color"].default_value = (*srgb("#ffb65c"), 1)
    b.inputs["Emission Strength"].default_value = 3.5
    b.inputs["Roughness"].default_value = 0.9
    b.inputs["Transmission Weight"].default_value = 0.3
    # Glow brightest in the middle (a gradient along the height).
    tc = node(nt, "ShaderNodeTexCoord")
    sep = node(nt, "ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    ramp = node(nt, "ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.25, 0.25, 0.25, 1)
    ramp.color_ramp.elements[1].position = 0.5
    ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    e = ramp.color_ramp.elements.new(1.0)
    e.color = (0.3, 0.3, 0.3, 1)
    mr = node(nt, "ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -0.75
    mr.inputs["From Max"].default_value = 0.75
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"])
    mul = node(nt, "ShaderNodeMath", operation='MULTIPLY')
    mul.inputs[1].default_value = 4.0
    nt.links.new(ramp.outputs["Color"], mul.inputs[0])
    nt.links.new(mul.outputs[0], b.inputs["Emission Strength"])
    # Body: a lathe with ribs.
    prof = [(0.34, 0.72), (0.52, 0.6), (0.62, 0.3), (0.64, 0.0), (0.62, -0.3), (0.52, -0.6), (0.34, -0.72)]
    body = lathe("body", prof, seg=48, mat=paper, radial_fn=lambda rr, zz, phi: (rr * (1 + 0.035 * abs(math.sin(phi * 6))), zz))
    rib = bpy.data.materials.new("rib")
    rib.use_nodes = True
    rb = rib.node_tree.nodes.get("Principled BSDF")
    rb.inputs["Base Color"].default_value = (*srgb("#b5652f"), 1)
    rb.inputs["Emission Color"].default_value = (*srgb("#c9702c"), 1)
    rb.inputs["Emission Strength"].default_value = 1.2
    for k in range(6):
        a = TAU * k / 6
        pts = [Vector((math.cos(a) * rr * 1.04, math.sin(a) * rr * 1.04, zz)) for rr, zz in prof]
        tube(f"rib{k}", pts, 0.012, rib, res=6)
    wood = pbr("capwood", srgb("#5a3d27"), rough=0.7)
    for z in (0.78, -0.78):
        c = lathe("cap", [(0.0, z + 0.07), (0.3, z + 0.07), (0.36, z), (0.3, z - 0.07), (0.0, z - 0.07)], seg=32, mat=wood)
    hook = tube("hook", [Vector((0, 0, 0.85)), Vector((0, 0, 1.0)), Vector((0.06, 0, 1.08)), Vector((0, 0, 1.14))], 0.02, wood)
    tas = bpy.data.materials.new("tassel")
    tas.use_nodes = True
    tb = tas.node_tree.nodes.get("Principled BSDF")
    tb.inputs["Base Color"].default_value = (*srgb("#c9443a"), 1)
    for k in range(7):
        a = TAU * k / 7
        tube(f"tas{k}", [Vector((math.cos(a) * 0.05, math.sin(a) * 0.05, -0.86)), Vector((math.cos(a) * 0.07, math.sin(a) * 0.07, -1.25))], 0.012, tas, res=3)
    for o in list(bpy.data.objects):
        if o.type == 'MESH':
            o.rotation_euler = (-math.pi / 2, 0, 0)
    bpy.context.view_layer.update()
    ortho_cam(1.6, 2.6, res=(160, 260))
    render(name)


def lemming_head(name, fur="#8fbf5a", face="#f3e6cc", ghost=False):
    new_scene()
    fm = felt_mat("fur", fur, fuzz=1.0)
    head = uvsphere("head", 1.0, (48, 32), (0, 0, 0), (1.0, 0.92, 0.92), mat=fm)
    # Tufty ears / hood bumps.
    for sx in (-1, 1):
        uvsphere("ear", 1.0, (24, 16), (sx * 0.72, 0.62, 0.3), (0.28, 0.24, 0.24), mat=fm)
    tuft = uvsphere("tuft", 1.0, (24, 16), (0.0, 0.92, 0.2), (0.22, 0.2, 0.2), mat=fm)
    add_fuzz(head, count=26000, length=0.09)
    cm = felt_mat("face", face, fuzz=0.6)
    fc = uvsphere("face", 1.0, (32, 24), (0, -0.14, 0.7), (0.62, 0.5, 0.3), mat=cm)
    eye = pbr("eye", srgb("#241c18"), rough=0.2)
    glint = emit_mat("glint", "#ffffff", 2.0)
    blush = felt_mat("blush", "#f0a495", fuzz=0.3)
    for sx in (-1, 1):
        uvsphere("eye", 1.0, (16, 12), (sx * 0.24, -0.06, 0.96), (0.1, 0.12, 0.06), mat=eye)
        uvsphere("glint", 1.0, (8, 6), (sx * 0.24 - 0.03, 0.0, 1.02), (0.03, 0.03, 0.02), mat=glint)
        uvsphere("blush", 1.0, (12, 8), (sx * 0.4, -0.3, 0.9), (0.1, 0.06, 0.03), mat=blush)
    nose = pbr("nose", srgb("#b0735b"), rough=0.6)
    uvsphere("nose", 1.0, (12, 8), (0, -0.22, 1.0), (0.05, 0.035, 0.03), mat=nose)
    for o in list(bpy.data.objects):
        if o.type == 'MESH':
            o.rotation_euler = (0.2, 0, 0)
    bpy.context.view_layer.update()
    ortho_cam(2.5, 2.5, res=(192, 192), center=(0, 0.1))
    render(name)


def felt_star(name, hexcol, thread="#fff3d6", glow=0.0, glow_col="#ffe680"):
    """A quilted felt star. `glow`: a warm light from within, brightest at its heart (the earned
    star, lit like the logo's stars)."""
    new_scene()
    fm = felt_mat("felt", hexcol)
    if glow:
        nt = fm.node_tree
        b = nt.nodes.get("Principled BSDF")
        tc = node(nt, "ShaderNodeTexCoord")
        dist = node(nt, "ShaderNodeVectorMath", operation='LENGTH')
        nt.links.new(tc.outputs["Object"], dist.inputs[0])
        fall = node(nt, "ShaderNodeMapRange")
        fall.inputs["From Min"].default_value = 0.0
        fall.inputs["From Max"].default_value = 0.85
        fall.inputs["To Min"].default_value = glow
        fall.inputs["To Max"].default_value = glow * 0.15
        nt.links.new(dist.outputs["Value"], fall.inputs["Value"])
        b.inputs["Emission Color"].default_value = (*srgb(glow_col), 1)
        nt.links.new(fall.outputs["Result"], b.inputs["Emission Strength"])
    tm = thread_mat("thread", thread)
    pts = []
    for k in range(10):
        a = TAU * k / 10 + math.pi / 2
        r = 1.0 if k % 2 == 0 else 0.46
        pts.append((math.cos(a) * r, math.sin(a) * r))
    # Round the points a touch.
    pts = densify(pts, 0.03)
    star = quilted("star", pts, 0.16, fm, puff=0.1, groove_at=0.13, groove=0.045, fuzz=(6000, 0.03))
    inner = [(x * 0.8, y * 0.8) for x, y in pts]
    stitch_on("st", star, inner, tm, length=0.07, gap=0.05, radius=0.016)
    ortho_cam(2.3, 2.3, res=(192, 192))
    render(name)


def keycap(name):
    new_scene()
    wm = wood_mat("wood", light="#eadbbf", mid="#d2b890", dark="#9a7a55", grain_scale=1.2)
    cap = outline_prism("cap", rounded_rect(1.0, 1.0, 0.22, 10), 0.35, wm, bevel=0.12, segs=4)
    ortho_cam(1.12, 1.12, res=(96, 96))
    render(name)


def knob(name):
    new_scene()
    wm = wood_mat("wood", light="#e7d2ae", mid="#c9a57a", dark="#8f6a45", grain_scale=1.4)
    k = outline_prism("knob", [(math.cos(a), math.sin(a)) for a in [TAU * i / 64 for i in range(64)]], 0.35, wm, bevel=0.18, segs=5)
    # An engraved leaf.
    dark = pbr("groove", srgb("#7a5534"), rough=0.9)
    leaf = [(math.cos(a) * 0.12 * (1 + math.cos(a)) * 1.2 + 0.0, math.sin(a) * 0.42) for a in [TAU * i / 40 for i in range(40)]]
    stitches("vein", [(0, -0.42), (0, 0.42)], 0.53, dark, length=0.8, gap=0.1, radius=0.018, closed=False)
    stitches("edge", densify([(y * 0.9, x * 2.2) for x, y in leaf], 0.02), 0.53, dark, length=0.05, gap=0.0, radius=0.014)
    ortho_cam(2.2, 2.2, res=(96, 96))
    render(name)


def branch(name, length=8.0):
    new_scene()
    bark = wood_mat("bark", light="#e4d4b8", mid="#c3ad8a", dark="#7f6a4e", grain_scale=2.2)
    rng = random.Random(4)
    pts = [Vector((-length / 2 + length * i / 10, math.sin(i * 0.7) * 0.08, 0)) for i in range(11)]
    tube("branch", pts, 0.28, bark, res=10, taper=(1.0, 0.7), bevel_res=4)
    # Knots and a stub.
    tube("stub", [Vector((length * 0.18, 0, 0)), Vector((length * 0.2 + 0.3, 0.35, 0.05))], 0.07, bark, res=4, taper=(1.0, 0.5))
    leafm = felt_mat("leaf", "#7fa84c", fuzz=0.3)
    for k in range(14):
        x = rng.uniform(-length / 2, length / 2)
        a = rng.uniform(0.6, 2.5) * (1 if k % 2 else -1)
        L = rng.uniform(0.28, 0.42)
        blob(f"leaf{k}", (x + math.cos(a) * L * 0.9, 0.16 * math.copysign(1, a) + math.sin(a) * L * 0.5, 0.1), (L, L * 0.42, 0.03), a, leafm)
    rm = rope_mat()
    ortho_cam(length + 0.6, 1.4, res=(int((length + 0.6) * 90), int(1.4 * 90)))
    render(name)


def flowers(name, cols=("#ffffff", "#f6c6d4", "#f1d173")):
    new_scene()
    rng = random.Random(7)
    leafm = felt_mat("leaf", "#86ad53", fuzz=0.3)
    for k in range(9):
        a = rng.uniform(0, TAU)
        L = rng.uniform(0.35, 0.6)
        blob(f"leaf{k}", (math.cos(a) * L * 0.8, math.sin(a) * L * 0.6, -0.05), (L * 0.6, L * 0.25, 0.03), a, leafm)
    centre = pbr("centre", srgb("#f2c14e"), rough=0.7)
    for f in range(4):
        cx, cy = rng.uniform(-0.45, 0.45), rng.uniform(-0.3, 0.3)
        pm = felt_mat(f"petal{f}", cols[f % len(cols)], fuzz=0.5)
        for p in range(6):
            a = TAU * p / 6 + f
            blob(f"p{f}{p}", (cx + math.cos(a) * 0.13, cy + math.sin(a) * 0.13, 0.05 + f * 0.01), (0.12, 0.07, 0.03), a, pm)
        uvsphere(f"c{f}", 1.0, (10, 8), (cx, cy, 0.09 + f * 0.01), (0.06, 0.06, 0.04), mat=centre)
    ortho_cam(1.8, 1.4, res=(180, 140))
    render(name)


def logo(name):
    """The felt banner: a cream felt cloth with 'Lemmings' in fluffy green felt letters and
    'Reignited' in rust, stitched, with vines and little flowers."""
    new_scene()
    cloth = felt_mat("cloth", "#f1e6cf", fuzz=0.8)
    tm = thread_mat("thread", "#b99a73")
    w, h = 8.0, 3.8
    ban = outline_prism("banner", densify(rounded_rect(w, h, 0.35, 10, wobble=0.04, seed=5), 0.08), 0.12, cloth, bevel=0.04)
    mod = ban.modifiers.new("rm", 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = 0.03
    apply_modifiers(ban)
    shade_smooth(ban)
    for v in ban.data.vertices:
        v.co.z += noise.noise(Vector((v.co.x * 0.5, v.co.y * 0.5, 1))) * 0.08
    ban.data.update()
    add_fuzz(ban, count=16000, length=0.022)
    stitches("st", densify(rounded_rect(w - 0.36, h - 0.36, 0.22, 10), 0.03), 0.2, tm, length=0.09, gap=0.06, radius=0.016)

    def felt_text(body, size, y, hexcol, edge_hex, seed):
        fnt = bpy.data.fonts.load(FONT) if os.path.exists(FONT) else None
        cu = bpy.data.curves.new(body, 'FONT')
        cu.body = body
        if fnt:
            cu.font = fnt
        cu.size = size
        cu.align_x = 'CENTER'
        cu.align_y = 'CENTER'
        cu.extrude = 0.1
        cu.bevel_depth = 0.035
        cu.bevel_resolution = 3
        ob = bpy.data.objects.new(body, cu)
        link(ob)
        ob.location = (0, y, 0.22)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        bpy.data.objects.remove(ob)
        m = felt_mat(f"{body}m", hexcol, fuzz=1.0)
        me.materials.clear()
        me.materials.append(m)
        tob = mesh_object(body, me)
        tob.location = (0, y, 0.22)
        mod = tob.modifiers.new("rm", 'REMESH')
        mod.mode = 'VOXEL'
        mod.voxel_size = 0.022
        apply_modifiers(tob)
        print("LOGO text verts", body, len(tob.data.vertices), flush=True)
        for v in tob.data.vertices:
            v.co += v.normal * noise.noise(v.co * 9 + Vector((seed, 0, 0))) * 0.012
        tob.data.update()
        shade_smooth(tob)
        add_fuzz(tob, count=16000, length=0.028)
        return tob

    felt_text("Driftlings", 1.62, 0.5, "#7fb04c", "#5b8a33", 1)
    felt_text("Dimensions", 1.15, -1.1, "#d8763c", "#a9552a", 2)
    # Vines at the corners, little felt flowers.
    vine = felt_mat("vine", "#6f9a45", fuzz=0.3)
    rng = random.Random(3)
    for side in (-1, 1):
        pts = [Vector((side * (w / 2 - 0.1 - i * 0.12), h / 2 - 0.25 - i * 0.28 + math.sin(i) * 0.1, 0.25)) for i in range(8)]
        tube(f"vine{side}", pts, 0.035, vine, res=6)
        for i, p in enumerate(pts[1:]):
            blob("lf", (p.x + rng.uniform(-0.15, 0.15), p.y + rng.uniform(-0.1, 0.1), 0.3), (0.2, 0.09, 0.025), rng.uniform(0, TAU), vine)
    for k, (x, y, c) in enumerate([(-w / 2 + 0.6, -h / 2 + 0.5, "#f3b9c9"), (w / 2 - 0.55, -h / 2 + 0.6, "#ffffff"), (w / 2 - 0.9, h / 2 - 0.55, "#f7d36e"), (-w / 2 + 1.1, h / 2 - 0.5, "#ffffff")]):
        pm = felt_mat(f"fl{k}", c, fuzz=0.5)
        for p in range(5):
            a = TAU * p / 5
            blob("pe", (x + math.cos(a) * 0.15, y + math.sin(a) * 0.15, 0.3), (0.15, 0.08, 0.03), a, pm)
        uvsphere("fc", 1.0, (8, 6), (x, y, 0.34), (0.06, 0.06, 0.04), mat=pbr("fcm", srgb("#f2c14e"), rough=0.7))
    ortho_cam(w + 0.3, h + 0.3, res=(int((w + 0.3) * 150), int((h + 0.3) * 150)))
    render(name)


def log_frame(name, w=9.0, h=6.0, r=0.28):
    """A frame of four weathered logs, overlapping and lashed with rope at the corners
    (the settings board's frame, as a 9-slice with an empty middle)."""
    new_scene()
    wm = wood_mat("wood", light="#dcc39c", mid="#b99a70", dark="#7e603f", grain_scale=2.2)
    rm = rope_mat()
    rng = random.Random(21)

    def log(a, b, rad, seed):
        d = (b - a)
        L = d.length
        prof = [(0.0, 0), (rad * 0.8, 0), (rad * 0.97, 0.05)] + [(rad * (1 + 0.04 * math.sin(i * 1.3 + seed)), 0.1 + (L - 0.2) * i / 30) for i in range(31)] + [(rad * 0.97, L - 0.05), (rad * 0.8, L), (0.0, L)]
        ob = lathe(f"log{seed}", prof, seg=24, mat=wm)
        rot = Vector((0, 0, 1)).rotation_difference(d.normalized())
        ob.matrix_basis = Matrix.Translation(a) @ rot.to_matrix().to_4x4()
        apply_transform_(ob)
        for v in ob.data.vertices:
            v.co += v.normal * noise.noise(v.co * 3 + Vector((seed, 0, 0))) * 0.025
        return ob
    ext = 0.45
    log(Vector((-w / 2 - ext, h / 2, 0)), Vector((w / 2 + ext, h / 2, 0)), r, 1)
    log(Vector((-w / 2 - ext * 0.6, -h / 2, 0)), Vector((w / 2 + ext * 0.6, -h / 2, 0)), r * 1.05, 2)
    log(Vector((-w / 2, h / 2 + ext * 0.6, -0.1)), Vector((-w / 2, -h / 2 - ext * 0.6, -0.1)), r * 0.92, 3)
    log(Vector((w / 2, h / 2 + ext * 0.6, -0.1)), Vector((w / 2, -h / 2 - ext * 0.6, -0.1)), r * 0.92, 4)
    # Rope lashings at the corners: a few X-wraps.
    for cx in (-w / 2, w / 2):
        for cy in (-h / 2, h / 2):
            for k in range(4):
                a = math.radians(45 + 90 * (k % 2)) + rng.uniform(-0.1, 0.1)
                R = r * 1.25
                pts = [Vector((cx + math.cos(a) * t * R * 1.6, cy + math.sin(a) * t * R * 1.6, (1 - t * t) * 0.08 + r * 0.9)) for t in [i / 8 * 2 - 1 for i in range(9)]]
                tube(f"lash{cx}{cy}{k}", pts, 0.045, rm, res=4)
    ortho_cam(w + 1.4, h + 1.4, res=(int((w + 1.4) * 110), int((h + 1.4) * 110)))
    render(name)


# ---------------------------------------------------------------- main
def main():
    os.makedirs(OUT, exist_ok=True)
    jobs = []
    for c, hx in PALETTE.items():
        jobs.append((f"felt_disc_{c}", lambda c=c, hx=hx: felt_disc(f"felt_disc_{c}", hx)))
    for c in ("cream", "peach", "pink", "lilac", "sky", "slate", "sage", "moss", "butter", "stone", "gold"):
        jobs.append((f"felt_pill_{c}", lambda c=c: felt_pill(f"felt_pill_{c}", PALETTE[c])))
    jobs.append(("felt_panel", lambda: felt_panel("felt_panel")))
    for c in ("stone", "moss"):
        jobs.append((f"felt_tab_{c}", lambda c=c: felt_tab(f"felt_tab_{c}", PALETTE[c])))
    for c in ("cream", "stone"):
        jobs.append((f"felt_tex_{c}", lambda c=c: felt_tex(f"felt_tex_{c}", "#f9e6c8" if c == "cream" else PALETTE[c])))
    jobs += [
        ("plank_shelf", lambda: plank("plank_shelf", 10.0, 1.7, seed=2, depth=0.35, knots=3)),
        ("plank_sign", lambda: plank("plank_sign", 5.0, 1.6, seed=5)),
        ("plank_tag", lambda: plank("plank_tag", 1.4, 0.95, seed=9, res_k=90, depth=0.22, knots=0)),
        ("plank_btn", lambda: plank("plank_btn", 3.0, 1.0, seed=11, res_k=100, depth=0.25, knots=1)),
        ("plank_rail", lambda: plank("plank_rail", 7.0, 1.2, seed=13, depth=0.3)),
        ("log_beam", lambda: log_beam("log_beam")),
        ("log_side", lambda: log_beam("log_side", length=6.0, r=0.36, seed=8)),
        ("branch", lambda: branch("branch")),
        ("rope_v", lambda: rope("rope_v")),
        ("rope_h", lambda: rope("rope_h", vertical=False)),
        ("lantern", lambda: lantern("lantern")),
        ("lemming_head", lambda: lemming_head("lemming_head")),
        ("star_on", lambda: felt_star("star_on", "#ffc81e", thread="#fff8e2", glow=0.55)),
        ("star_off", lambda: felt_star("star_off", "#d9ccb6", thread="#efe5d2")),
        ("keycap", lambda: keycap("keycap")),
        ("knob", lambda: knob("knob")),
        ("flowers", lambda: flowers("flowers")),
        ("logo", lambda: logo("logo")),
        ("log_frame", lambda: log_frame("log_frame")),
    ]
    for name, fn in jobs:
        if wanted(name):
            fn()


if __name__ == "__main__":
    main()
