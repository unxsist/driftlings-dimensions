"""Shared helpers for the Driftlings v2 Blender asset scripts.

Blender coordinates: Z up, characters face -Y. The glTF exporter converts to
+Y up / +Z forward, so "front" in Blender (-Y) becomes +Z in glTF.
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Matrix, Quaternion, Euler, noise

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
ASSETS = os.path.join(REPO, "apps", "game", "public", "assets")
TEX = os.path.join(ASSETS, "tex")
PREVIEWS = os.path.join(HERE, "previews")


def args():
    a = sys.argv
    return a[a.index("--") + 1:] if "--" in a else []


def ensure_dirs():
    for d in (ASSETS, TEX, PREVIEWS):
        os.makedirs(d, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = 30
    sc.unit_settings.system = 'METRIC'


def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


# ---------------------------------------------------------------- math utils
def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def seg_dist(p, a, b):
    ab = b - a
    t = clamp((p - a).dot(ab) / max(ab.length_squared, 1e-9))
    return (p - (a + ab * t)).length, t


# ---------------------------------------------------------------- mesh build
def metaball_mesh(name, elements, resolution=0.01, threshold=0.6):
    """elements: list of dicts {type, co, radius, size(x,y,z), rot(Quaternion), stiffness, negative}
    Returns a new Mesh datablock (the metaball object is removed)."""
    mb = bpy.data.metaballs.new(name + "_mb")
    mb.resolution = resolution
    mb.render_resolution = resolution
    mb.threshold = threshold
    for e in elements:
        el = mb.elements.new(type=e.get("type", "BALL"))
        el.co = Vector(e["co"])
        el.radius = e.get("radius", 0.1)
        el.stiffness = e.get("stiffness", 2.0)
        if "size" in e:
            sx, sy, sz = e["size"]
            el.size_x, el.size_y, el.size_z = sx, sy, sz
        if "rot" in e:
            el.rotation = e["rot"]
        el.use_negative = e.get("negative", False)
    ob = bpy.data.objects.new(name + "_mbob", mb)
    link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.name = name
    bpy.data.objects.remove(ob)
    bpy.data.metaballs.remove(mb)
    return me


def mesh_object(name, me):
    ob = bpy.data.objects.new(name, me)
    link(ob)
    return ob


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def soften(ob, voxel=0.006, smooth_iters=6, smooth_factor=0.6, target_faces=None, ratio=None):
    """Voxel remesh -> laplacian-ish smooth -> decimate. Produces soft organic shells."""
    if voxel:
        m = ob.modifiers.new("remesh", 'REMESH')
        m.mode = 'VOXEL'
        m.voxel_size = voxel
        m.adaptivity = 0.0
        m.use_smooth_shade = True
    if smooth_iters:
        m = ob.modifiers.new("smooth", 'SMOOTH')
        m.factor = smooth_factor
        m.iterations = smooth_iters
    apply_modifiers(ob)
    if target_faces or ratio:
        n = sum(len(p.vertices) - 2 for p in ob.data.polygons)  # triangles
        r = ratio if ratio else min(1.0, target_faces / max(n, 1))
        m = ob.modifiers.new("dec", 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = r
        m.use_collapse_triangulate = True
        apply_modifiers(ob)
    shade_smooth(ob)
    return ob


def shade_smooth(ob):
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True


def join(objs, name):
    """Join mesh objects without operators (keeps materials by slot name)."""
    bm = bmesh.new()
    mats = []
    for o in objs:
        me = o.data.copy()
        me.transform(o.matrix_world)
        # remap material indices
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for p in me.polygons:
            p.material_index = remap[p.material_index] if remap else 0
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    out = bpy.data.meshes.new(name)
    bm.to_mesh(out)
    bm.free()
    for m in mats:
        out.materials.append(m)
    for o in objs:
        bpy.data.objects.remove(o)
    ob = mesh_object(name, out)
    return ob


# ---------------------------------------------------------------- materials
def pbr(name, color, rough=0.9, metal=0.0, emissive=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emissive:
        bsdf.inputs["Emission Color"].default_value = (*emissive, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    m.diffuse_color = (*color, 1.0)
    m.use_backface_culling = True  # exported as doubleSided: false
    return m


def felt_preview_materials(color_attr="COLOR_0", seam_from_alpha=True, fuzz=0.25, skip=()):
    """After export: rewrite material node trees for nicer felt-like preview renders.
    base = material color * vertex color rgb; sheen for fuzz; seam mask (alpha) -> stitch groove."""
    for m in bpy.data.materials:
        if not m.use_nodes or m.name in skip:
            continue
        nt = m.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        if bsdf is None:
            continue
        base = tuple(bsdf.inputs["Base Color"].default_value)
        if bsdf.inputs["Metallic"].default_value > 0.5 or bsdf.inputs["Roughness"].default_value < 0.4:
            continue  # glossy things (eyes) stay as-is
        ca = nt.nodes.new("ShaderNodeVertexColor")
        ca.layer_name = color_attr
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1.0
        mix.inputs[6].default_value = base
        nt.links.new(ca.outputs["Color"], mix.inputs[7])
        # fibre noise to break up flat colour
        tc = nt.nodes.new("ShaderNodeTexCoord")
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 180.0
        nz.inputs["Detail"].default_value = 8.0
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        # subtle colour variation
        mix2 = nt.nodes.new("ShaderNodeMix")
        mix2.data_type = 'RGBA'
        mix2.blend_type = 'MULTIPLY'
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = 0.88
        mr.inputs["To Max"].default_value = 1.05
        nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
        mix2.inputs[0].default_value = 1.0
        nt.links.new(mix.outputs[2], mix2.inputs[6])
        nt.links.new(mr.outputs["Result"], mix2.inputs[7])
        seam_col = mix2.outputs[2]
        bump_h = nz.outputs["Fac"]
        if seam_from_alpha:
            # stitches: dashed pattern along seams using a wave texture, masked by alpha
            wave = nt.nodes.new("ShaderNodeTexWave")
            wave.inputs["Scale"].default_value = 60.0
            wave.wave_type = 'RINGS'
            nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = 'MULTIPLY'
            nt.links.new(ca.outputs["Alpha"], mul.inputs[0])
            nt.links.new(wave.outputs["Fac"], mul.inputs[1])
            dark = nt.nodes.new("ShaderNodeMix")
            dark.data_type = 'RGBA'
            dark.blend_type = 'MIX'
            nt.links.new(ca.outputs["Alpha"], dark.inputs[0])
            nt.links.new(seam_col, dark.inputs[6])
            dark.inputs[7].default_value = tuple(c * 0.55 for c in base[:3]) + (1,)
            gate = nt.nodes.new("ShaderNodeMath")
            gate.operation = 'MULTIPLY'
            nt.links.new(ca.outputs["Alpha"], gate.inputs[0])
            gate.inputs[1].default_value = 0.35
            nt.links.new(gate.outputs[0], dark.inputs[0])
            seam_col = dark.outputs[2]
            sub = nt.nodes.new("ShaderNodeMath")
            sub.operation = 'SUBTRACT'
            nt.links.new(nz.outputs["Fac"], sub.inputs[0])
            nt.links.new(ca.outputs["Alpha"], sub.inputs[1])
            bump_h = sub.outputs[0]
        nt.links.new(seam_col, bsdf.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = fuzz
        bump.inputs["Distance"].default_value = 0.004
        nt.links.new(bump_h, bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        bsdf.inputs["Sheen Weight"].default_value = 0.7
        bsdf.inputs["Sheen Roughness"].default_value = 0.35
        bsdf.inputs["Sheen Tint"].default_value = (1.0, 0.97, 0.92, 1)
        bsdf.inputs["Roughness"].default_value = 0.95
        try:
            bsdf.inputs["Subsurface Weight"].default_value = 0.08
            bsdf.inputs["Subsurface Radius"].default_value = (0.02, 0.012, 0.008)
            bsdf.inputs["Subsurface Scale"].default_value = 0.05
        except Exception:
            pass


# ---------------------------------------------------------------- color attrs
def set_point_colors(ob, fn, name="COLOR_0"):
    """fn(vertex_index, co(Vector), normal(Vector)) -> (r,g,b,a). Stored as FLOAT_COLOR point attribute."""
    me = ob.data
    if name in me.color_attributes:
        me.color_attributes.remove(me.color_attributes[name])
    attr = me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        attr.data[v.index].color = fn(v.index, v.co, v.normal)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.find(name)
    return attr


# ---------------------------------------------------------------- export
def export_glb(path, objects=None, animations=False, meshopt=False, extra=None):
    bpy.ops.object.select_all(action='DESELECT') if bpy.context.view_layer.objects.active else None
    for o in bpy.context.scene.objects:
        o.select_set(False)
    if objects:
        for o in objects:
            o.select_set(True)
            if o.type == 'MESH':
                # tidy glTF mesh names (node names == object names) and drop stray colour layers
                if o.data.users == 1:
                    o.data.name = o.name
                keep_uv = any(n.type == 'TEX_IMAGE' for m in o.data.materials if m and m.use_nodes
                              for n in m.node_tree.nodes)
                clean_attrs(o, keep_uv=keep_uv,
                            keep_colors=("COLOR_0",) if "COLOR_0" in o.data.color_attributes else ())
    kw = dict(
        filepath=path,
        export_format='GLB',
        use_selection=bool(objects),
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=True,
        export_active_vertex_color_when_no_material=True,
        export_materials='EXPORT',
        export_cameras=False,
        export_lights=False,
        export_animations=animations,
        export_extras=False,
    )
    if meshopt:
        kw["export_meshopt_compression_enable"] = True
    if extra:
        kw.update(extra)
    bpy.ops.export_scene.gltf(**kw)
    print("EXPORTED", path, os.path.getsize(path), "bytes")


def tri_count(objs):
    n = 0
    for o in objs:
        if o.type == 'MESH':
            for p in o.data.polygons:
                n += len(p.vertices) - 2
    return n


# ---------------------------------------------------------------- preview rendering
def preview_scene(floor_color=(0.4, 0.37, 0.32), world=(0.5, 0.52, 0.56), res=720, engine='BLENDER_EEVEE',
                  samples=48, floor=True, scale=1.0):
    sc = bpy.context.scene
    sc.render.engine = engine
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = False
    try:
        sc.eevee.taa_render_samples = samples
        sc.eevee.use_shadows = True
        sc.eevee.use_raytracing = True
        sc.eevee.use_fast_gi = True
    except Exception:
        pass
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.exposure = -0.55
    try:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    w = bpy.data.worlds.new("previewWorld")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*world, 1)
    bg.inputs["Strength"].default_value = 0.55

    def area(name, loc, energy, color, size, target=(0, 0, 0.4)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy * scale * scale
        ld.color = color
        ld.size = size * scale
        lo = bpy.data.objects.new(name, ld)
        loc = [c * scale for c in loc]
        target = [c * scale for c in target]
        lo.location = loc
        d = Vector(target) - Vector(loc)
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        link(lo)
        return lo
    area("key", (-2.2, -2.6, 3.0), 520, (1.0, 0.86, 0.68), 2.0)
    area("fill", (3.0, -1.6, 1.4), 170, (0.66, 0.78, 1.0), 3.0)
    area("rim", (0.8, 3.2, 2.4), 420, (1.0, 0.93, 0.8), 1.5)
    if floor:
        bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
        fl = bpy.context.active_object
        fl.name = "preview_floor"
        fm = pbr("preview_floor_mat", floor_color, rough=0.9)
        fl.data.materials.append(fm)
    return sc


def camera(name, loc, target, lens=50, ortho=None):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    if ortho:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho
    co = bpy.data.objects.new(name, cd)
    co.location = loc
    d = Vector(target) - Vector(loc)
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    link(co)
    return co


def render_to(path, cam):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)


def contact_sheet(paths, out, cols, labels=None, cell=None):
    """Tile PNGs into one sheet using bpy images + numpy (no PIL in Blender)."""
    import numpy as np
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
        imgs.append(a)
        bpy.data.images.remove(im)
    h, w = imgs[0].shape[:2]
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.ones((rows * h, cols * w, 4), dtype=np.float32)
    for i, a in enumerate(imgs):
        r, c = divmod(i, cols)
        # blender pixel rows start at bottom
        rr = rows - 1 - r
        sheet[rr * h:(rr + 1) * h, c * w:(c + 1) * w] = a
    img = bpy.data.images.new("sheet", cols * w, rows * h, alpha=True)
    img.pixels = sheet.ravel()
    img.filepath_raw = out
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)
    print("SHEET", out)


def clean_attrs(ob, keep_uv=False, keep_colors=("COLOR_0",)):
    """drop authoring leftovers: UV maps (unless wanted) and colour layers other than keep_colors."""
    me = ob.data
    if not keep_uv:
        while me.uv_layers:
            me.uv_layers.remove(me.uv_layers[0])
    for ca in list(me.color_attributes):
        if ca.name not in keep_colors:
            me.color_attributes.remove(ca)
    if me.color_attributes:
        me.color_attributes.active_color = me.color_attributes[0]
        me.color_attributes.render_color_index = 0


def frame_camera(objs, direction=(1.0, -1.7, 0.75), lens=50, margin=1.15, name="frame_cam", res=None):
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (lo + hi) / 2
    r = (hi - lo).length / 2
    fov = 2 * math.atan(18.0 / lens)
    d = Vector(direction).normalized() * (r * margin / math.sin(fov / 2))
    return camera(name, c + d, c, lens=lens)


def mask_preview_materials(mask_color=None, emit=False, skip=(), textured=(), sheen=0.3):
    """preview: base * COLOR_0.rgb, and COLOR_0.a mixes toward mask_color (moss) or emits (glow)."""
    for m in bpy.data.materials:
        if not m.use_nodes or m.name in skip or m.name.startswith("preview_"):
            continue
        nt = m.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        if bsdf is None:
            continue
        if bsdf.inputs["Base Color"].is_linked and m.name not in textured:
            continue
        ca = nt.nodes.new("ShaderNodeVertexColor")
        ca.layer_name = "COLOR_0"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1.0
        if bsdf.inputs["Base Color"].is_linked:
            src = bsdf.inputs["Base Color"].links[0].from_socket
            nt.links.new(src, mix.inputs[6])
        else:
            mix.inputs[6].default_value = tuple(bsdf.inputs["Base Color"].default_value)
        nt.links.new(ca.outputs["Color"], mix.inputs[7])
        out = mix.outputs[2]
        if mask_color is not None and not emit:
            mm = nt.nodes.new("ShaderNodeMix")
            mm.data_type = 'RGBA'
            nt.links.new(ca.outputs["Alpha"], mm.inputs[0])
            nt.links.new(out, mm.inputs[6])
            mm.inputs[7].default_value = (*mask_color, 1)
            out = mm.outputs[2]
        nt.links.new(out, bsdf.inputs["Base Color"])
        if emit and mask_color is not None:
            em = nt.nodes.new("ShaderNodeMath")
            em.operation = 'MULTIPLY'
            nt.links.new(ca.outputs["Alpha"], em.inputs[0])
            em.inputs[1].default_value = 2.0
            bsdf.inputs["Emission Color"].default_value = (*mask_color, 1)
            nt.links.new(em.outputs[0], bsdf.inputs["Emission Strength"])
        bsdf.inputs["Sheen Weight"].default_value = 0.0 if m.name in textured else sheen


def uvsphere(name, r=1.0, seg=(16, 10), loc=(0, 0, 0), scale=(1, 1, 1), mat=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg[0], v_segments=seg[1], radius=r)
    for v in bm.verts:
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + Vector(loc)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def lathe(name, profile, seg=24, mat=None, radial_fn=None):
    """revolve [(r, z), ...] around Z. radial_fn(r, z, phi) -> (r, z) lets you add ridges/wobble."""
    bm = bmesh.new()
    rings = []
    for (r, z) in profile:
        ring = []
        for j in range(seg):
            phi = 2 * math.pi * j / seg
            rr, zz = (radial_fn(r, z, phi) if radial_fn else (r, z))
            if r < 1e-6:
                ring = [bm.verts.new((0, 0, zz))]
                break
            ring.append(bm.verts.new((rr * math.cos(phi), rr * math.sin(phi), zz)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for j in range(seg):
                bm.faces.new((a[0], b[(j + 1) % seg], b[j]))
        elif len(b) == 1:
            for j in range(seg):
                bm.faces.new((a[j], a[(j + 1) % seg], b[0]))
        else:
            for j in range(seg):
                bm.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def bake_ao(ob, rays=16, dist=0.3, strength=0.6, others=()):
    """per-vertex ambient occlusion factor (1 = open) using a BVH of ob (+ others)."""
    from mathutils.bvhtree import BVHTree
    import random
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for o in others:
        me = o.data.copy()
        me.transform(ob.matrix_world.inverted() @ o.matrix_world)
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    rnd = random.Random(7)
    dirs = []
    while len(dirs) < rays * 2:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.1 < v.length <= 1:
            dirs.append(v.normalized())
    ao = []
    for v in ob.data.vertices:
        n = v.normal
        occ, cnt = 0.0, 0
        for d in dirs:
            if d.dot(n) <= 0.05:
                continue
            cnt += 1
            h = bvh.ray_cast(v.co + n * dist * 0.02, d, dist)
            if h[0] is not None:
                occ += 1 - h[3] / dist
        ao.append(1 - strength * occ / max(cnt, 1))
    return ao


def preview_row(objs, path, gap=0.2, direction=(0.9, -1.7, 0.8), lens=50, margin=1.1, res=900, light_scale=None):
    """lay objects out side by side along X (temporarily), frame them and render."""
    saved = [o.location.copy() for o in objs]
    x = 0.0
    widths = []
    for o in objs:
        xs = [(o.matrix_world @ Vector(c)).x - o.location.x for c in o.bound_box]
        widths.append((min(xs), max(xs)))
    total = sum(b - a for a, b in widths) + gap * (len(objs) - 1)
    x = -total / 2
    for o, (a, b) in zip(objs, widths):
        o.location.x = x - a
        x += (b - a) + gap
    bpy.context.view_layer.update()
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = int(res * 0.62)
    cam = frame_camera(objs, direction=direction, lens=lens, margin=margin)
    cam.data.sensor_fit = 'HORIZONTAL'
    render_to(path, cam)
    bpy.data.objects.remove(cam)
    for o, l in zip(objs, saved):
        o.location = l


def tube(name, pts, radius, mat=None, res=8, taper=None, bevel_res=2):
    """bezier tube through pts (auto handles). taper: (start_scale, end_scale)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = bevel_res
    cu.use_fill_caps = True
    cu.resolution_u = res
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        bp = sp.bezier_points[i]
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
        if taper:
            bp.radius = taper[0] + (taper[1] - taper[0]) * i / max(len(pts) - 1, 1)
    co = bpy.data.objects.new(name, cu)
    link(co)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(co.evaluated_get(dg))
    bpy.data.objects.remove(co)
    me.name = name
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    if mat:
        me.materials.append(mat)
    ob = mesh_object(name, me)
    shade_smooth(ob)
    return ob


def save_jpg(src, dst, quality=88):
    """Write a PNG (e.g. a contact sheet) out as a JPEG, for review pages."""
    im = bpy.data.images.load(src)
    sc = bpy.context.scene
    s = sc.render.image_settings
    old = (s.file_format, s.quality, s.color_mode)
    s.file_format = 'JPEG'
    s.quality = quality
    s.color_mode = 'RGB'
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save_render(dst, scene=sc)
    s.file_format, s.quality, s.color_mode = old
    bpy.data.images.remove(im)
    print("JPG", dst)
