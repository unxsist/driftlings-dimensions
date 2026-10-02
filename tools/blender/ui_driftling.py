"""UI pieces made from the V5 Driftling itself (tools/blender/driftling_v5.py), so the HUD's saved
counter and the menu's plush decorations are the same character the player sees on the island.

  head_home     the saved counter's filled head (front, a touch from above)
  head_lost     a Driftling that didn't make it: eyes shut, felt a little faded
  head_ghost    a Driftling still to bring home: a pale felt silhouette (post-processed from home)
  plush_sit     a plush V5 sitting, legs out (menu branch, settings books)
  plush_peek    a plush V5 with its arms up, to peek over a tab or a sign's edge

Run: Blender -b --factory-startup -P tools/blender/ui_driftling.py -- [--only=head_home,plush_sit]
Writes tools/blender/.ui_stage/*.png and packs apps/game/public/ui/kit/*.webp.
"""
import math
import os
import sys

import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import driftling_v5 as D5                 # noqa: E402
import lemming_v4 as V4M                  # noqa: E402
import lemming as L                       # noqa: E402
from common import reset, felt_preview_materials, link, args  # noqa: E402
from mathutils import Vector, Euler       # noqa: E402
from ui_out import staged, pack, magick   # noqa: E402

ARGS = args()
ONLY = None
for a in ARGS:
    if a.startswith("--only="):
        ONLY = set(a.split("=", 1)[1].split(","))


def wanted(n):
    return ONLY is None or n in ONLY


def build():
    reset()
    C = D5.V5
    L.VARIANT = "v5"
    L.FACE_Z = C["head_c"][2] - 0.02
    body, face, anchors = V4M.build_model(C)
    arm = L.build_rig([], None, D5.rig_table(C, anchors))
    V4M.skin(body, arm, C)
    L.bone_parent(face, arm, "head")
    felt_preview_materials(skip=("eye_black", "eye_shine"))
    return C, body, face, arm


def stage_setup(res):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.eevee.taa_render_samples = 64
    try:
        sc.eevee.use_raytracing = True
        sc.eevee.use_shadows = True
    except Exception:
        pass
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.exposure = -0.2
    try:
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (1.0, 0.93, 0.85, 1)
    bg.inputs["Strength"].default_value = 0.9

    def area(name, loc, energy, color, size):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        d = Vector((0, 0, 0.6)) - Vector(loc)
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        link(lo)
    # A warm lantern key from the upper left, a cool fill, a rim from behind.
    area("key", (-1.6, -2.2, 2.4), 260, (1.0, 0.88, 0.72), 1.6)
    area("fill", (2.0, -1.8, 1.0), 70, (0.85, 0.9, 1.0), 2.5)
    area("rim", (0.6, 2.2, 2.0), 120, (1.0, 0.95, 0.85), 1.5)


def cam(name, loc, target, ortho):
    cd = bpy.data.cameras.new(name)
    cd.type = 'ORTHO'
    cd.ortho_scale = ortho
    co = bpy.data.objects.new(name, cd)
    co.location = loc
    d = Vector(target) - Vector(loc)
    co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    link(co)
    bpy.context.scene.camera = co
    return co


def render(name):
    sc = bpy.context.scene
    sc.render.filepath = staged(name)
    bpy.ops.render.render(write_still=True)
    print("RENDER", name, flush=True)


def head_only(body, neck):
    """Cut the body mesh below the neck (the counter shows heads only)."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    gone = [v for v in bm.verts if v.co.z < neck]
    bmesh.ops.delete(bm, geom=gone, context='VERTS')
    bm.to_mesh(body.data)
    bm.free()
    # The armature deform would move what's left; it's at rest, so drop it.
    for m in list(body.modifiers):
        body.modifiers.remove(m)


def pose(arm, rots):
    """rots: bone -> (x, y, z) degrees, in the bone's local axes."""
    for b, r in rots.items():
        pb = arm.pose.bones.get(b)
        if pb is None:
            print("NO BONE", b)
            continue
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = Euler([math.radians(x) for x in r], 'XYZ')
    bpy.context.view_layer.update()


def main():
    if wanted("head_home") or wanted("head_lost") or wanted("head_ghost"):
        C, body, face, arm = build()
        hz = C["head_c"][2]
        head_only(body, D5.NECK + 0.01)
        stage_setup((256, 256))
        # Front, a little from above, so the bob's crown and the sprout read.
        cam("hc", (0, -3.0, hz + 0.75), (0, 0, hz - 0.035), 0.7)
        if wanted("head_home") or wanted("head_ghost"):
            render("head_home")
            pack("head_home", q=88)
        if wanted("head_ghost") or wanted("head_home"):
            # A pale felt silhouette with a hint of the bob's shape, as in the mockup's empty slots.
            magick(staged("head_home"), "-colorspace", "gray", "-level", "10%,92%", "+level-colors", "#8f7658,#e2cba6",
                   staged("head_home"), "-compose", "copy_opacity", "-composite", "-channel", "A", "-evaluate", "multiply", "0.88", "+channel", staged("head_ghost"))
            pack("head_ghost", q=86)
        if wanted("head_lost"):
            # Eyes shut: hide the eye/mouth mesh, sew two little closed-eye arcs.
            face.hide_render = True
            F = C["face"]
            ink = bpy.data.materials.new("ink")
            ink.use_nodes = True
            ink.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.06, 0.03, 0.02, 1)
            from common import tube
            for s in (-1, 1):
                x0 = s * F["eye_x"]
                pts = [Vector((x0 + (t - 0.5) * F["eye_rx"] * 2.0, -0.5, F["eye_z"] - abs(t - 0.5) ** 2 * 0.05)) for t in [i / 8 for i in range(9)]]
                # Push the arc onto the face surface (cast from the front).
                hit = []
                for p in pts:
                    ok, loc, _n, _i = body.ray_cast(Vector((p.x, -2, p.z)), Vector((0, 1, 0)))
                    hit.append(loc + Vector((0, -0.004, 0)) if ok else p)
                tube(f"shut{s}", hit, 0.0075, ink, res=6)
            render("head_lost")
            magick(staged("head_lost"), "-modulate", "96,45,100", staged("head_lost"))
            pack("head_lost", q=88)

    if wanted("plush_sit"):
        C, body, face, arm = build()
        stage_setup((512, 512))
        # Sitting: thighs swung forward, shins hanging down, hands resting on the knees.
        pose(arm, {
            "thigh_L": (-88, 0, 8), "thigh_R": (-88, 0, -8),
            "shin_L": (78, 0, 0), "shin_R": (78, 0, 0),
            "upperarm_L": (-30, 0, 18), "upperarm_R": (-30, 0, -18),
            "forearm_L": (-20, 0, 0), "forearm_R": (-20, 0, 0),
            "head": (6, 0, -8),
        })
        arm.location.z = 0.16
        bpy.context.view_layer.update()
        cam("sc", (2.3, -2.3, 1.2), (0, 0, 0.62), 1.4)
        render("plush_sit")
        magick(staged("plush_sit"), "-trim", "+repage", staged("plush_sit"))
        pack("plush_sit", q=86)

    if wanted("plush_peek"):
        C, body, face, arm = build()
        stage_setup((512, 512))
        # Arms up and forward, mittens resting on an edge at chin height; a curious head tilt.
        pose(arm, {
            "upperarm_L": (-75, 0, 35), "upperarm_R": (-75, 0, -35),
            "forearm_L": (-35, 0, 0), "forearm_R": (-35, 0, 0),
            "head": (8, 0, 10),
        })
        cam("pc", (0.35, -3.0, 1.2), (0, 0, 0.72), 0.9)
        render("plush_peek")
        magick(staged("plush_peek"), "-trim", "+repage", staged("plush_peek"))
        pack("plush_peek", q=86)


main()
