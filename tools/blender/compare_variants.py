"""Side-by-side comparison of the shipped lemming GLBs (current lemming.glb + lemming_v1/v2/v3.glb).

Imports the exported files (so this checks what the game actually loads) and renders
  previews/variants_compare.png     4 rows x 4 columns:
      1 rest pose, 3/4 front   2 walk mid-stride, side   3 face close-up
      4 in-game read: ~80 px tall on grass under golden-hour light
  previews/variants_walk_strip.png  6 frames of `walk` per variant (side view, 1/6 cycle apart)

Run: Blender -b --factory-startup -P tools/blender/compare_variants.py
"""
import bpy
import json
import math
import os
import random
import struct
import sys
import bmesh
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (ASSETS, PREVIEWS, reset, link, camera, render_to, preview_scene, felt_preview_materials,
                    pbr, ensure_dirs)

VARIANTS = [("v0", "lemming.glb", "Current"), ("v1", "lemming_v1.glb", "V1 Refined plush"),
            ("v2", "lemming_v2.glb", "V2 Woodland spirit"), ("v3", "lemming_v3.glb", "V3 Classic crafted")]
CELL = 480
TMP = os.path.join(PREVIEWS, "_cmp")


# ------------------------------------------------------------------------------------------ import
def glb_json(path):
    with open(path, "rb") as f:
        buf = f.read()
    n = struct.unpack_from("<I", buf, 12)[0]
    return json.loads(buf[20:20 + n])


def base(name):
    return name.split(".")[0]


def import_variant(key, fname):
    path = os.path.join(ASSETS, fname)
    gj = glb_json(path)
    mats = {m["name"]: m for m in gj.get("materials", [])}
    b_obj, b_act, b_mat = set(bpy.data.objects), set(bpy.data.actions), set(bpy.data.materials)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in b_obj]
    for o in list(new):
        if o.type == 'MESH' and o.parent is None:          # importer's bone-shape icospheres
            new.remove(o)
            bpy.data.objects.remove(o)
    arm = next(o for o in new if o.type == 'ARMATURE')
    acts = {}
    for a in bpy.data.actions:
        if a not in b_act:
            nm = base(a.name)
            a.name = "%s:%s" % (key, nm)
            acts[nm] = a
    ad = arm.animation_data
    for t in list(ad.nla_tracks):
        ad.nla_tracks.remove(t)
    ad.action = None
    # plain PBR from the file's own factors (the preview felt shader is layered on later)
    for m in bpy.data.materials:
        if m in b_mat:
            continue
        g = mats.get(base(m.name), {})
        pb = g.get("pbrMetallicRoughness", {})
        col = pb.get("baseColorFactor", [0.8, 0.8, 0.8, 1])[:3]
        nt = m.node_tree
        nt.nodes.clear()
        bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bs.name = "Principled BSDF"
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bs.outputs[0], out.inputs[0])
        bs.inputs["Base Color"].default_value = (*col, 1)
        bs.inputs["Roughness"].default_value = pb.get("roughnessFactor", 0.9)
        bs.inputs["Metallic"].default_value = pb.get("metallicFactor", 0.0)
        em = g.get("emissiveFactor")
        if em and max(em) > 0:
            bs.inputs["Emission Color"].default_value = (*em, 1)
            bs.inputs["Emission Strength"].default_value = 1.0
    return dict(key=key, arm=arm, objs=new, acts=acts)


def show_only(vs, keep):
    for v in vs:
        for o in v["objs"]:
            o.hide_render = v is not keep


def pose(v, action=None, frame=0):
    arm = v["arm"]
    ad = arm.animation_data
    if action is None:
        ad.action = None
        for pb in arm.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.rotation_euler = (0, 0, 0)
            pb.scale = (1, 1, 1)
    else:
        act = v["acts"][action]
        ad.action = act
        if len(act.slots):
            ad.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()


def bone_world(v, name):
    arm = v["arm"]
    return arm.matrix_world @ arm.pose.bones[name].head


def gait(v):
    """mid-stride frame (feet furthest apart) and the travel per cycle implied by the planted foot."""
    best, bf = -1, 0
    speed = []
    prev = None
    for f in range(31):
        pose(v, "walk", f)
        a, b = bone_world(v, "foot_L"), bone_world(v, "foot_R")
        d = abs(a.y - b.y)
        if d > best:
            best, bf = d, f
        low = a if a.z < b.z else b
        side = "L" if a.z < b.z else "R"
        if prev and prev[0] == side:
            speed.append(low.y - prev[1].y)   # stance foot slides back (+Y) as the body travels
        prev = (side, low)
    D = max(0.0, sum(speed) / max(len(speed), 1) * 30)
    return bf, D


# ------------------------------------------------------------------------------------------ meadow
def meadow():
    """a patch of lush grass with a mown path, golden-hour sun + cool sky fill."""
    coll = bpy.data.collections.new("meadow")
    bpy.context.scene.collection.children.link(coll)
    rnd = random.Random(11)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    for i in range(42000):
        r = 7.5 * math.sqrt(rnd.random())
        a = rnd.random() * 2 * math.pi
        x, y = r * math.cos(a), r * math.sin(a)
        on_path = abs(y + 0.25 * math.sin(x * 0.6)) < 0.55
        h = rnd.uniform(0.03, 0.08) if on_path else rnd.uniform(0.18, 0.42)
        w = rnd.uniform(0.018, 0.03)
        yaw = rnd.random() * math.pi
        lean = Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 1)).normalized()
        side = Vector((math.cos(yaw), math.sin(yaw), 0)) * w
        p = Vector((x, y, 0))
        v0 = bm.verts.new(p - side)
        v1 = bm.verts.new(p + side)
        v2 = bm.verts.new(p + lean * h + side * 0.1)
        f = bm.faces.new((v0, v1, v2))
        t = rnd.random()
        g = (0.2 + 0.14 * t, 0.5 + 0.16 * t, 0.07 + 0.05 * t, 1) if rnd.random() > 0.12 else (0.62, 0.6, 0.18, 1)
        for lp in f.loops:
            k = 0.55 if lp.vert is not v2 else 1.25
            lp[col] = (g[0] * k, g[1] * k, g[2] * k, 1)
    me = bpy.data.meshes.new("grass")
    bm.to_mesh(me)
    bm.free()
    gm = bpy.data.materials.new("preview_grass")
    gm.use_nodes = True
    nt = gm.node_tree
    bs = nt.nodes["Principled BSDF"]
    at = nt.nodes.new("ShaderNodeVertexColor")
    at.layer_name = "Col"
    nt.links.new(at.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.7
    try:
        bs.inputs["Subsurface Weight"].default_value = 0.0
        bs.inputs["Transmission Weight"].default_value = 0.0
    except Exception:
        pass
    me.materials.append(gm)
    gob = bpy.data.objects.new("grass", me)
    coll.objects.link(gob)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    gp = bpy.context.active_object
    for c in gp.users_collection:
        c.objects.unlink(gp)
    coll.objects.link(gp)
    gp.data.materials.append(pbr("preview_meadow_ground", (0.2, 0.34, 0.07), rough=0.95))
    sd = bpy.data.lights.new("sun", 'SUN')
    sd.energy = 4.5
    sd.color = (1.0, 0.76, 0.5)
    sd.angle = math.radians(3)
    so = bpy.data.objects.new("sun", sd)
    so.rotation_euler = (Vector((0, 0, 0)) - Vector((-3.2, -2.4, 1.6))).to_track_quat('-Z', 'Y').to_euler()
    coll.objects.link(so)
    fd = bpy.data.lights.new("skyfill", 'SUN')
    fd.energy = 0.9
    fd.color = (0.62, 0.72, 1.0)
    fo = bpy.data.objects.new("skyfill", fd)
    fo.rotation_euler = (math.radians(25), 0, math.radians(60))
    coll.objects.link(fo)
    w = bpy.data.worlds.new("golden")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.95, 0.72, 0.5, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7
    return coll, w


# ------------------------------------------------------------------------------------------ labels
def text_strip(path, items, width, height, size=22, bg=(0.955, 0.935, 0.9), fg=(0.16, 0.12, 0.1)):
    """render [(text, x_px (centre), align)] as a flat strip image."""
    sc = bpy.context.scene
    saved = (sc.render.resolution_x, sc.render.resolution_y, sc.view_settings.view_transform,
             sc.view_settings.look, sc.view_settings.exposure, sc.world)
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0
    upp = 0.01
    Z = -60.0
    objs = []
    cam = camera("lbl_cam", (width * upp / 2, height * upp / 2, Z + 5), (width * upp / 2, height * upp / 2, Z),
                 ortho=max(width, height) * upp)
    objs.append(cam)
    em_bg = emission_mat("lbl_bg", bg)
    em_fg = emission_mat("lbl_fg", fg)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(width * upp / 2, height * upp / 2, Z - 0.1))
    pl = bpy.context.active_object
    pl.scale = (width * upp * 1.2, height * upp * 1.2, 1)
    pl.data.materials.append(em_bg)
    objs.append(pl)
    for text, x, align in items:
        cu = bpy.data.curves.new("t", 'FONT')
        cu.body = text
        cu.size = size * upp
        cu.align_x = align
        cu.align_y = 'CENTER'
        cu.materials.append(em_fg)
        ob = bpy.data.objects.new("t", cu)
        ob.location = (x * upp, height * upp / 2, Z)
        link(ob)
        objs.append(ob)
    render_to(path, cam)
    for o in objs:
        bpy.data.objects.remove(o)
    (sc.render.resolution_x, sc.render.resolution_y, sc.view_settings.view_transform,
     sc.view_settings.look, sc.view_settings.exposure, sc.world) = saved


def emission_mat(name, c):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*c, 1)
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(e.outputs[0], o.inputs[0])
    return m


def stack(rows, out):
    """rows: list of lists of image paths; each row is hstacked, rows vstacked (top first)."""
    import numpy as np

    def load(p):
        im = bpy.data.images.load(p)
        w, h = im.size
        a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
        bpy.data.images.remove(im)
        return a
    rimgs = []
    for r in rows:
        ims = [load(p) for p in r]
        h = max(i.shape[0] for i in ims)
        rimgs.append(np.concatenate(ims, axis=1))
    W = max(r.shape[1] for r in rimgs)
    rimgs = [np.pad(r, ((0, 0), (0, W - r.shape[1]), (0, 0)), constant_values=1.0) for r in rimgs]
    sheet = np.concatenate(rimgs[::-1], axis=0)   # blender images are bottom-up
    img = bpy.data.images.new("sheet", sheet.shape[1], sheet.shape[0], alpha=True)
    img.pixels = sheet.ravel()
    img.filepath_raw = out
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)
    print("SHEET", out)


# ------------------------------------------------------------------------------------------ main
def main():
    ensure_dirs()
    os.makedirs(TMP, exist_ok=True)
    reset()
    vs = []
    for key, fname, title in VARIANTS:
        if os.path.exists(os.path.join(ASSETS, fname)):
            v = import_variant(key, fname)
            v["title"] = title
            vs.append(v)
    eye = tuple(m.name for m in bpy.data.materials if base(m.name) in ("eye_black", "eye_shine"))
    felt_preview_materials(color_attr="Color", skip=eye)
    sc = preview_scene(res=CELL, world=(0.52, 0.52, 0.54))
    studio_world = sc.world
    studio = [o for o in bpy.data.objects if o.type == 'LIGHT' or o.name == "preview_floor"]
    mcoll, golden = meadow()
    mcoll.hide_render = True
    info = {}
    for v in vs:
        info[v["key"]] = gait(v)
    cells = {r: [] for r in range(4)}
    for v in vs:
        show_only(vs, v)
        k = v["key"]
        # 1 rest, 3/4 front
        pose(v)
        c = camera("c_rest", (1.25, -2.5, 1.05), (0, 0, 0.5), lens=58)
        p = os.path.join(TMP, "r1_%s.png" % k)
        render_to(p, c)
        cells[0].append(p)
        # 2 walk mid-stride, side
        bf, _ = info[k]
        pose(v, "walk", bf)
        c = camera("c_side", (2.9, -0.02, 0.56), (0, 0, 0.5), lens=58)
        p = os.path.join(TMP, "r2_%s.png" % k)
        render_to(p, c)
        cells[1].append(p)
        # 3 face close-up (framed on the eyes)
        pose(v)
        e = (bone_world(v, "eye_L") + bone_world(v, "eye_R")) / 2 + Vector((0, 0, 0.035))
        c = camera("c_face", e + Vector((0.22, -0.95, 0.1)), e, lens=85)
        p = os.path.join(TMP, "r3_%s.png" % k)
        render_to(p, c)
        cells[2].append(p)
    # 4 in-game read
    for o in studio:
        o.hide_render = True
    mcoll.hide_render = False
    sc.world = golden
    sc.view_settings.exposure = 0.0
    for v in vs:
        show_only(vs, v)
        bf, _ = info[v["key"]]
        pose(v, "walk", bf)
        v["arm"].rotation_euler = (0, 0, math.radians(35))
        c = camera("c_game", (3.0, -4.6, 4.2), (0, 0, 0.42), lens=50)
        p = os.path.join(TMP, "r4_%s.png" % v["key"])
        render_to(p, c)
        cells[3].append(p)
        v["arm"].rotation_euler = (0, 0, 0)
    for o in studio:
        o.hide_render = False
    mcoll.hide_render = True
    sc.world = studio_world
    sc.view_settings.exposure = -0.55
    W = CELL * len(vs)
    hdr = os.path.join(TMP, "hdr.png")
    text_strip(hdr, [(v["title"], CELL * i + CELL / 2, 'CENTER') for i, v in enumerate(vs)], W, 64, size=28)
    captions = ["1  rest pose, 3/4 front", "2  walk, mid-stride, side", "3  face close-up",
                "4  in-game read: ~80 px tall, grass, golden hour"]
    rows = [[hdr]]
    for r in range(4):
        cp = os.path.join(TMP, "cap%d.png" % r)
        text_strip(cp, [(captions[r], 16, 'LEFT')], W, 40, size=19, bg=(0.9, 0.88, 0.84))
        rows += [[cp], cells[r]]
    stack(rows, os.path.join(PREVIEWS, "variants_compare.png"))

    # walk strip: 6 frames per variant, side view
    sc.render.resolution_x, sc.render.resolution_y = 300, 360
    srows = []
    for v in vs:
        show_only(vs, v)
        bf, D = info[v["key"]]
        lab = os.path.join(TMP, "sl_%s.png" % v["key"])
        text_strip(lab, [(v["title"], 110, 'CENTER')], 220, 360, size=19)
        row = [lab]
        for i in range(6):
            f = i * 5
            pose(v, "walk", f)
            c = camera("c_strip", (2.6, -0.02, 0.52), (0, 0, 0.47), lens=52)
            p = os.path.join(TMP, "s_%s_%d.png" % (v["key"], i))
            render_to(p, c)
            row.append(p)
        srows.append(row)
        print("GAIT %s mid-stride f%d, measured stance-foot travel ~%.3f units/cycle" % (v["key"], bf, D))
    hdr2 = os.path.join(TMP, "hdr2.png")
    text_strip(hdr2, [("walk frame %d  (%.2f of the cycle)" % (i * 5, i / 6), 220 + 300 * i + 150, 'CENTER')
                      for i in range(6)], 220 + 300 * 6, 50, size=16)
    stack([[hdr2]] + srows, os.path.join(PREVIEWS, "variants_walk_strip.png"))
    for f in os.listdir(TMP):
        os.remove(os.path.join(TMP, f))
    os.rmdir(TMP)


if __name__ == "__main__":  # compare_v4.py imports the helpers
    main()
