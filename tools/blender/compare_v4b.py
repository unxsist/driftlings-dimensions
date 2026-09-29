"""Readability check: V4 as first shipped (V4a) vs the readable V4, rendered from the exported GLBs.

  previews/v4b_readability.png
    1  in-game size, 1:1 pixels: ~110 px tall, camera 35 deg down, fov 32 (a crop of a 1080p frame),
       grass, golden hour. Six expressions from the clips, old row then new row.
    2  the same renders, centre crop at 2x (nearest neighbour), old then new
    3  close-ups of the same six frames, old then new
  Also prints the measured stride of both (GAIT ... planted-foot travel D -> STRIDE = D / 2).

Needs tools/blender/build/lemming_v4a.glb (lemming_v4.py -- --v4a builds it; this script builds it if missing).
Run: Blender -b --factory-startup -P tools/blender/compare_v4b.py
"""
import bpy
import math
import os
import subprocess
import sys
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ASSETS, PREVIEWS, reset, camera, render_to, felt_preview_materials, ensure_dirs
from compare_variants import import_variant, bone_world, meadow, text_strip, stack, base
from compare_v4 import face_key, pose4, planted_travel, golden_studio, show_only

HERE = os.path.dirname(os.path.abspath(__file__))
OLD = os.path.join(HERE, "build", "lemming_v4a.glb")
TMP = os.path.join(PREVIEWS, "_cmp4b")
CELL = 240              # in-game cells (1:1)
CLOSE = 240             # close-up cells
TARGET_PX = 110         # lemming height on screen (feet to hair top, rest pose)
FULL_H = 1080           # the game frame the in-game cells are cropped from
FOV = 32.0              # game camera vertical fov (cameraRig.ts) and pitch (~35 deg at play zoom)
PITCH = 35.0
EXPR = [("calm", "walk", 3), ("happy", "cheer", 20), ("determined", "dig", 8), ("scared", "fall", 5),
        ("shrug", "shrug", 12), ("blink", "idle", 41)]


def ingame_camera(centre, dist, yaw_deg):
    """camera PITCH deg down at `centre`, `dist` away, a crop (CELL px) of a FULL_H px frame with FOV."""
    f_px = (FULL_H / 2) / math.tan(math.radians(FOV / 2))
    lens = f_px * 36.0 / CELL                         # sensor 36 mm spans the CELL px square
    p, y = math.radians(PITCH), math.radians(yaw_deg)
    off = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p))) * dist
    return camera("c_game", centre + off, centre, lens=lens)


def lemming_px(cam, lo, hi):
    sc = bpy.context.scene
    a, b = world_to_camera_view(sc, cam, lo), world_to_camera_view(sc, cam, hi)
    return abs(b.y - a.y) * CELL


def zoom_crop(src, dst, crop=CELL // 2, k=2):
    import numpy as np
    im = bpy.data.images.load(src)
    w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im)
    y0, x0 = (h - crop) // 2 + 6, (w - crop) // 2
    c = a[y0:y0 + crop, x0:x0 + crop]
    c = np.repeat(np.repeat(c, k, axis=0), k, axis=1)
    img = bpy.data.images.new("zoom", c.shape[1], c.shape[0], alpha=True)
    img.pixels = c.ravel()
    img.filepath_raw = dst
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def main():
    ensure_dirs()
    os.makedirs(TMP, exist_ok=True)
    if not os.path.exists(OLD):
        subprocess.check_call([bpy.app.binary_path, "-b", "--factory-startup", "-P",
                               os.path.join(HERE, "lemming_v4.py"), "--", "--v4a"])
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    try:
        sc.eevee.taa_render_samples = 64
        sc.eevee.use_raytracing = True
        sc.eevee.use_fast_gi = True
    except Exception:
        pass
    sc.view_settings.view_transform = 'AgX'
    try:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    vs = []
    for key, path, title in (("old", OLD, "V4 as shipped"), ("new", os.path.join(ASSETS, "lemming_v4.glb"),
                                                             "V4 readable")):
        v = import_variant(key, path)
        v["title"] = title
        v["face"] = face_key(v)
        vs.append(v)
    eye = tuple(m.name for m in bpy.data.materials if base(m.name) in ("eye_black", "eye_shine"))
    felt_preview_materials(color_attr="Color", skip=eye)
    for v in vs:
        pose4(v)
        D = planted_travel(v)
        print("GAIT %s planted-foot travel D=%.3f units/cycle -> STRIDE=%.3f" % (v["key"], D, D / 2))
    scoll, sworld = golden_studio()
    mcoll, mworld = meadow()
    rows = {"game": {}, "zoom": {}, "close": {}}
    # ---------------------------------------------------------------- 1+2 in-game size
    scoll.hide_render = True
    sc.world = mworld
    sc.view_settings.exposure = 0.0
    sc.render.resolution_x = sc.render.resolution_y = CELL
    yaw = 28.0                                   # camera azimuth; the lemming turns 3/4 toward it
    for v in vs:
        show_only(vs, v)
        rows["game"][v["key"]], rows["zoom"][v["key"]] = [], []
        v["arm"].rotation_euler = (0, 0, math.radians(yaw - 35))
        pose4(v)
        cam = ingame_camera(Vector((0, 0, 0.5)), 15.0, yaw)
        bpy.context.view_layer.update()
        px = lemming_px(cam, Vector((0, 0, 0)), Vector((0, 0, 0.99)))
        dist = 15.0 * px / TARGET_PX
        bpy.data.objects.remove(cam)
        for name, clip, f in EXPR:
            pose4(v, clip, f)
            c = v["arm"].matrix_world @ v["arm"].pose.bones["root"].head
            cam = ingame_camera(Vector((0, 0, 0.5 + max(0.0, c.z) * 0.5)), dist, yaw)
            bpy.context.view_layer.update()
            if name == "calm" and v is vs[0]:
                print("INGAME dist %.2f lens %.0f -> %.0f px tall" % (dist, cam.data.lens,
                      lemming_px(cam, Vector((0, 0, 0)), Vector((0, 0, 0.99)))))
            p = os.path.join(TMP, "g_%s_%s.png" % (v["key"], name))
            render_to(p, cam)
            bpy.data.objects.remove(cam)
            rows["game"][v["key"]].append(p)
            z = os.path.join(TMP, "z_%s_%s.png" % (v["key"], name))
            zoom_crop(p, z)
            rows["zoom"][v["key"]].append(z)
        v["arm"].rotation_euler = (0, 0, 0)
    # ---------------------------------------------------------------- 3 close-ups (camera locked to the face)
    mcoll.hide_render = True
    scoll.hide_render = False
    sc.world = sworld
    sc.view_settings.exposure = -0.2
    sc.render.resolution_x = sc.render.resolution_y = CLOSE
    for v in vs:
        show_only(vs, v)
        rows["close"][v["key"]] = []
        face = v["face"]
        pose4(v)
        e = (bone_world(v, "eye_L") + bone_world(v, "eye_R")) / 2
        inv = face.matrix_world.inverted()
        t_loc, c_loc = inv @ e, inv @ (e + Vector((0.1, -0.8, 0.07)))
        for name, clip, f in EXPR:
            pose4(v, clip, f)
            bpy.context.view_layer.update()
            M = face.matrix_world
            p = os.path.join(TMP, "c_%s_%s.png" % (v["key"], name))
            cam = camera("c_close", M @ c_loc, M @ t_loc, lens=85)
            render_to(p, cam)
            bpy.data.objects.remove(cam)
            rows["close"][v["key"]].append(p)
    # ---------------------------------------------------------------- sheet
    W = CELL * len(EXPR)

    def strip(name, text, h=36, size=17, bg=(0.9, 0.88, 0.84)):
        p = os.path.join(TMP, name + ".png")
        text_strip(p, [(text, 14, 'LEFT')], W, h, size=size, bg=bg)
        return [p]
    lab = os.path.join(TMP, "lab.png")
    text_strip(lab, [("%s (%s)" % (n, c), CELL * i + CELL / 2, 'CENTER') for i, (n, c, _f) in enumerate(EXPR)],
               W, 30, size=15)
    hdr = os.path.join(TMP, "hdr.png")
    text_strip(hdr, [("V4 readability: old (as shipped) vs new (readable)", W / 2, 'CENTER')], W, 56, size=24)
    out = [[hdr], [lab]]
    out += [strip("s1", "1  in-game size, 1:1 px: ~%d px tall, camera %d deg down, fov %d, grass, golden hour"
                  % (TARGET_PX, PITCH, FOV))]
    out += [strip("s1a", "old", 26, 15, (0.955, 0.935, 0.9)), rows["game"]["old"]]
    out += [strip("s1b", "new", 26, 15, (0.955, 0.935, 0.9)), rows["game"]["new"]]
    out += [strip("s2", "2  the same renders, centre crop at 2x (nearest neighbour)")]
    out += [strip("s2a", "old", 26, 15, (0.955, 0.935, 0.9)), rows["zoom"]["old"]]
    out += [strip("s2b", "new", 26, 15, (0.955, 0.935, 0.9)), rows["zoom"]["new"]]
    out += [strip("s3", "3  close-ups of the same frames")]
    out += [strip("s3a", "old", 26, 15, (0.955, 0.935, 0.9)), rows["close"]["old"]]
    out += [strip("s3b", "new", 26, 15, (0.955, 0.935, 0.9)), rows["close"]["new"]]
    stack(out, os.path.join(PREVIEWS, "v4b_readability.png"))
    for f in os.listdir(TMP):
        os.remove(os.path.join(TMP, f))
    os.rmdir(TMP)


if __name__ == "__main__":
    main()
