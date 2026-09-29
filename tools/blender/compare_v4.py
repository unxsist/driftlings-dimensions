"""V1 vs V4 comparison sheet, rendered from the exported GLBs (so it shows exactly what the game loads,
including the V4 face morph animation).

  previews/v4_sheet.png
    1  rest pose, 3/4 front            (V1 | V4)
    2  walk, mid-stride, side          (V1 | V4)
    3  face close-up                   (V1 | V4)
    4  V4 expressions straight from the clips: calm, blink, happy, determined, scared, shrug
    5  in-game read: ~80 px tall on grass (V1 | V4)
  Warm golden-hour light throughout. Also prints the measured walk travel per cycle (GAIT ... D) -> STRIDE = D / 2.

Run: Blender -b --factory-startup -P tools/blender/compare_v4.py
"""
import bpy
import math
import os
import sys
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import PREVIEWS, reset, link, camera, render_to, felt_preview_materials, pbr, ensure_dirs
from compare_variants import (import_variant, pose, bone_world, gait, meadow, text_strip, stack, base)

TMP = os.path.join(PREVIEWS, "_cmp4")
CELL = 600
EXPR = [("calm", "walk", 3), ("blink", "idle", 41), ("happy", "cheer", 20), ("determined", "dig", 8),
        ("scared", "poof", 5), ("shrug", "shrug", 12)]


def face_key(v):
    for o in v["objs"]:
        if o.type == 'MESH' and o.data.shape_keys and len(o.data.shape_keys.key_blocks) > 1:
            return o
    return None


def pose4(v, action=None, frame=0):
    """pose() + drive the face morphs from the same clip (KEY slot of the imported action)."""
    f = v.get("face")
    if f is not None:
        ad = f.data.shape_keys.animation_data_create()
        for t in list(ad.nla_tracks):
            ad.nla_tracks.remove(t)
        if action is None:
            ad.action = None
            for kb in f.data.shape_keys.key_blocks[1:]:
                kb.value = 0.0
        else:
            act = v["acts"][action]
            ad.action = act
            ks = [s for s in act.slots if s.target_id_type == 'KEY']
            if ks:
                ad.action_slot = ks[0]
    pose(v, action, frame)


def planted_travel(v):
    """travel per cycle from the planted foot: median ankle speed over the frames where that foot is flat on
    the ground (ankle at its lowest, no heel/toe roll). This is the D the IK walk is built on; STRIDE = D / 2."""
    speeds = []
    for side in ("L", "R"):
        track = []
        for f in range(31):
            pose(v, "walk", f)
            track.append(bone_world(v, "foot_" + side).copy())
        zmin = min(p.z for p in track)
        for f in range(30):
            a, b = track[f], track[f + 1]
            if a.z < zmin + 0.0015 and b.z < zmin + 0.0015:
                speeds.append((b.y - a.y) * 30)
    speeds.sort()
    return speeds[len(speeds) // 2] if speeds else 0.0


def golden_studio():
    """warm low sun, cool sky fill, warm bounce; a sun-warmed moss-coloured ground."""
    coll = bpy.data.collections.new("studio")
    bpy.context.scene.collection.children.link(coll)

    def sun(name, rot_from, energy, color, angle=4):
        d = bpy.data.lights.new(name, 'SUN')
        d.energy, d.color, d.angle = energy, color, math.radians(angle)
        o = bpy.data.objects.new(name, d)
        o.rotation_euler = (Vector((0, 0, 0)) - Vector(rot_from)).to_track_quat('-Z', 'Y').to_euler()
        coll.objects.link(o)

    sun("g_key", (-3.0, -2.2, 1.5), 4.2, (1.0, 0.74, 0.48))
    sun("g_sky", (2.5, -1.0, 3.0), 0.9, (0.6, 0.72, 1.0), 30)
    sun("g_rim", (1.2, 3.0, 1.1), 2.4, (1.0, 0.66, 0.38))
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    fl = bpy.context.active_object
    for c in fl.users_collection:
        c.objects.unlink(fl)
    coll.objects.link(fl)
    fl.data.materials.append(pbr("preview_golden_ground", (0.34, 0.35, 0.12), rough=0.95))
    w = bpy.data.worlds.new("golden_studio")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (1.0, 0.76, 0.5, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
    return coll, w


def show_only(vs, keep):
    for v in vs:
        for o in v["objs"]:
            o.hide_render = v is not keep


def main():
    ensure_dirs()
    os.makedirs(TMP, exist_ok=True)
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    try:
        sc.eevee.taa_render_samples = 48
        sc.eevee.use_raytracing = True
        sc.eevee.use_fast_gi = True
    except Exception:
        pass
    sc.view_settings.view_transform = 'AgX'
    try:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    sc.view_settings.exposure = -0.2
    vs = []
    for key, fname, title in (("v1", "lemming_v1.glb", "V1 Refined plush"), ("v4", "lemming_v4.glb", "V4 Crafted plush")):
        v = import_variant(key, fname)
        v["title"] = title
        v["face"] = face_key(v)
        vs.append(v)
    eye = tuple(m.name for m in bpy.data.materials if base(m.name) in ("eye_black", "eye_shine"))
    felt_preview_materials(color_attr="Color", skip=eye)
    scoll, sworld = golden_studio()
    mcoll, mworld = meadow()
    mcoll.hide_render = True
    sc.world = sworld
    info = {}
    for v in vs:
        pose4(v)
        info[v["key"]] = gait(v)
        D = planted_travel(v)
        print("GAIT %s mid-stride f%d, planted-foot travel D=%.3f units/cycle -> STRIDE=%.3f"
              % (v["key"], info[v["key"]][0], D, D / 2))
    rows = {r: [] for r in range(5)}
    sc.render.resolution_x = sc.render.resolution_y = CELL
    for v in vs:
        show_only(vs, v)
        k = v["key"]
        pose4(v)
        p = os.path.join(TMP, "r1_%s.png" % k)
        render_to(p, camera("c_rest", (1.25, -2.5, 1.05), (0, 0, 0.5), lens=58))
        rows[0].append(p)
        pose4(v, "walk", info[k][0])
        p = os.path.join(TMP, "r2_%s.png" % k)
        render_to(p, camera("c_side", (2.9, -0.02, 0.56), (0, 0, 0.5), lens=58))
        rows[1].append(p)
        pose4(v)
        e = (bone_world(v, "eye_L") + bone_world(v, "eye_R")) / 2 + Vector((0, 0, 0.035))
        p = os.path.join(TMP, "r3_%s.png" % k)
        render_to(p, camera("c_face", e + Vector((0.22, -0.95, 0.1)), e, lens=85))
        rows[2].append(p)
    # expressions (V4), camera locked to the face so head acting doesn't reframe it
    v4 = vs[1]
    show_only(vs, v4)
    face = v4["face"]
    pose4(v4)
    e = (bone_world(v4, "eye_L") + bone_world(v4, "eye_R")) / 2 + Vector((0, 0, 0.0))
    inv = face.matrix_world.inverted()
    t_loc, c_loc = inv @ e, inv @ (e + Vector((0.1, -0.78, 0.07)))
    sc.render.resolution_x = sc.render.resolution_y = 400
    for name, clip, f in EXPR:
        pose4(v4, clip, f)
        bpy.context.view_layer.update()
        M = face.matrix_world
        p = os.path.join(TMP, "r4_%s.png" % name)
        render_to(p, camera("c_expr", M @ c_loc, M @ t_loc, lens=85))
        rows[3].append(p)
    # in-game read
    sc.render.resolution_x = sc.render.resolution_y = CELL
    scoll.hide_render = True
    mcoll.hide_render = False
    sc.world = mworld
    sc.view_settings.exposure = 0.0
    for v in vs:
        show_only(vs, v)
        pose4(v, "walk", info[v["key"]][0])
        v["arm"].rotation_euler = (0, 0, math.radians(35))
        p = os.path.join(TMP, "r5_%s.png" % v["key"])
        render_to(p, camera("c_game", (3.0, -4.6, 4.2), (0, 0, 0.42), lens=40))
        rows[4].append(p)
        v["arm"].rotation_euler = (0, 0, 0)
    W = CELL * 2
    hdr = os.path.join(TMP, "hdr.png")
    text_strip(hdr, [(v["title"], CELL * i + CELL / 2, 'CENTER') for i, v in enumerate(vs)], W, 64, size=28)
    caps = ["1  rest pose, 3/4 front", "2  walk, mid-stride, side", "3  face close-up (rest)",
            "4  V4 expressions from the clips: calm (walk) / blink (idle) / happy (cheer) / determined (dig) / "
            "scared (poof) / shrug", "5  in-game read: ~80 px tall, grass, golden hour"]
    out = [[hdr]]
    for r in range(5):
        cp = os.path.join(TMP, "cap%d.png" % r)
        text_strip(cp, [(caps[r], 16, 'LEFT')], W, 40, size=17 if r == 3 else 19, bg=(0.9, 0.88, 0.84))
        out.append([cp])
        if r == 3:
            lab = os.path.join(TMP, "exprlab.png")
            text_strip(lab, [(n, 400 * (i % 3) + 200, 'CENTER') for i, (n, _c, _f) in enumerate(EXPR[:3])], W, 34,
                       size=17)
            lab2 = os.path.join(TMP, "exprlab2.png")
            text_strip(lab2, [(n, 400 * (i % 3) + 200, 'CENTER') for i, (n, _c, _f) in enumerate(EXPR[3:])], W, 34,
                       size=17)
            out += [[lab], rows[3][:3], [lab2], rows[3][3:]]
        else:
            out.append(rows[r])
    stack(out, os.path.join(PREVIEWS, "v4_sheet.png"))
    for f in os.listdir(TMP):
        os.remove(os.path.join(TMP, f))
    os.rmdir(TMP)


if __name__ == "__main__":
    main()
