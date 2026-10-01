"""V5: the Driftling from the logo (docs/art/ref/logo-driftlings-dimensions.png).

  Blender -b --factory-startup -P tools/blender/driftling_v5.py -- [--model-preview] [--previews] [--sheet]
          [--faces] [--no-export] [--no-anim] [--only=walk,idle] [--out=file.glb]

Writes apps/game/public/assets/driftling.glb. Built with V4's machinery (lemming_v4.py): the same felt
shells, face morphs, rig (23 bones incl. `prop`, same names) and clips, so the game drives it exactly
like V4. What changes is the design, toward the two Driftlings peeking over the logo's sign:

  * a bigger, rounder head (scaled up about the neck, a touch wider than tall), so the head is about half
    the character, as in the logo;
  * a smooth, rounded bob of fresh-leaf green felt: broad panels from the crown, chunky soft bangs over the
    forehead, no flicked-out tips; and a little round sprout on top instead of V4's curled cowlick;
  * bigger, glossier black eyes set a little wider and lower, a tiny smile, rosy cheeks;
  * a cornflower-blue top and cream mitten hands (the logo's colours);
  * outfit slots for the per-world outfits (Gate E): `hat` (already in the rig), plus `slot_neck` and
    `slot_back` on the chest. All are non-deforming bones the game can hang gear on.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lemming_v4 as V4M                  # noqa: E402  (library import: its main() only runs as a script)
import lemming as L                       # noqa: E402
from lemming_variants import hairline     # noqa: E402
from common import ASSETS                 # noqa: E402
from mathutils import Vector              # noqa: E402

ARGS = V4M.ARGS

# The neck: the head grows about this point, so it stays on the shoulders.
NECK = 0.575
HEAD_K = 1.16          # head scale
HEAD_KX = 1.05         # and a little extra width: the logo's heads are rounder than tall
EYE_K = 1.2            # eyes a further step up on top of the head scale


def _sz(z):
    return NECK + (z - NECK) * HEAD_K


def _sx(x):
    return x * HEAD_K * HEAD_KX


def _v5_locks():
    """a smooth felt bob: broad panels from the crown down, then a hem of chunky rounded clumps.
    The front of the hem is the fringe: soft bangs, slightly uneven, ending above the eyes."""
    rnd = random.Random(55)
    hl = hairline(84, 104, 126)
    locks = []
    # (count, start fraction of the hairline angle, end fraction, width, thickness, lift)
    rows = [(8, 0.0, 0.55, 0.09, 0.022, 0.008),
            (12, 0.4, 0.86, 0.075, 0.022, 0.008),
            (16, 0.7, 1.0, 0.06, 0.026, 0.011)]
    for ri, (n, f0, f1, w, th, lift) in enumerate(rows):
        off = (ri % 2) * 0.5 + 0.17 * ri
        hem = ri == len(rows) - 1
        for i in range(n):
            az = -180 + (i + off) * 360.0 / n + rnd.uniform(-3, 3)
            h = hl(math.radians(az))
            front = hem and abs(az) < 70
            p0 = max(5.0, h * f0)
            p1 = h * f1 + rnd.uniform(-1.5, 1.5) + (rnd.uniform(-2.5, 1.0) if front else 0)
            sw = rnd.uniform(-4, 4)
            # the clump rounds back in at its tip (negative lift at the end), so the hem reads soft, not spiky
            path = [(az - sw * 0.3, p0, 0.002), (az, (p0 + p1) / 2, lift), (az + sw * 0.3, p1, lift * 0.35)]
            locks.append(dict(path=path, w=w * rnd.uniform(0.92, 1.08) * HEAD_K, th=th * HEAD_K, soft=True))
    return locks


def _scale_head(C):
    C["head_c"] = (0, 0, _sz(C["head_c"][2]))
    C["head"] = [(kind, (_sx(c[0]), c[1] * HEAD_K, _sz(c[2])), (r[0] * HEAD_K * HEAD_KX, r[1] * HEAD_K, r[2] * HEAD_K), *rest)
                 for (kind, c, r, *rest) in C["head"]]
    J = dict(C["joints"])
    ch = list(J["chain"])
    ch[4] = _sz(ch[4])
    J["chain"] = tuple(ch)
    J["hat_z"] = _sz(J["hat_z"])
    C["joints"] = J


V5 = dict(V4M.V4)
V5.update(
    key="v5",
    title="V5 Driftling (from the logo)",
    palette=dict(V4M.V4["palette"], blue="#3d77d6", green="#68b443", peach="#f5cfae", eye="#120d0c",
                 thread="#3b1a12", blush=(1.0, 0.62, 0.6)),
    eye_rough=0.18,                       # the logo's eyes are glossy toy eyes with a bright catch-light
)
_scale_head(V5)
_F = V4M.V4["face"]
V5["face"] = dict(_F,
                  eye_x=_sx(_F["eye_x"]) * 1.06, eye_z=_sz(_F["eye_z"]) - 0.006,
                  eye_rx=_F["eye_rx"] * HEAD_K * EYE_K, eye_rz=_F["eye_rz"] * HEAD_K * EYE_K,
                  eye_h=_F["eye_h"] * HEAD_K * EYE_K,
                  brow=dict(x=_sx(_F["brow"]["x"]) * 1.06, z=_sz(_F["brow"]["z"]) + 0.004, len=_F["brow"]["len"] * HEAD_K * 0.9),
                  brow_th=tuple(t * HEAD_K * 0.6 for t in _F["brow_th"]),
                  brow_morph={k: tuple(x * HEAD_K for x in v[:-1]) + (v[-1] if k == "determined" else v[-1] * HEAD_K,)
                              for k, v in _F["brow_morph"].items()},
                  # a small, content smile
                  mouth=dict(z=_sz(_F["mouth"]["z"]) - 0.004, hw=_F["mouth"]["hw"] * HEAD_K * 0.8,
                             curve=_F["mouth"]["curve"] * HEAD_K * 0.85, thick=_F["mouth"]["thick"] * HEAD_K * 0.9),
                  mouth_morph={k: tuple(x * HEAD_K for x in v) for k, v in _F["mouth_morph"].items()},
                  cheek=dict(x=_sx(_F["cheek"]["x"]) * 1.04, z=_sz(_F["cheek"]["z"]) - 0.006,
                             r=_F["cheek"]["r"] * HEAD_K, amount=0.36))
_H = V4M.V4["hair"]
V5["hair"] = dict(_H, cap=hairline(82, 102, 124), cap_thick=tuple(t * HEAD_K for t in _H["cap_thick"]),
                  locks=_v5_locks(), voxel=0.0042, smooth=4, closing=0.006, faces=1900,
                  # a little round sprout on the crown, leaning back a touch
                  tuft=[dict(path=[(180, 7, 0.0), (180, 4, 0.03), (160, 3, 0.05), (20, 3, 0.058)], w=0.036 * HEAD_K,
                             th=0.03 * HEAD_K)],
                  tuft_bone=(tuple(Vector((0, _H["tuft_bone"][0][1], _sz(_H["tuft_bone"][0][2])))),
                             tuple(Vector((0, _H["tuft_bone"][1][1], _sz(_H["tuft_bone"][1][2]))))))
# a rounder, chubbier middle (the logo's Driftlings are pudgy), arms and legs where they were
V5["torso"] = [(kind, c, tuple(r * 1.1 for r in rad) if isinstance(rad, tuple) else rad * 1.08, *rest)
               for (kind, c, rad, *rest) in V4M.V4["torso"]]
V5["tris"] = dict(V4M.V4["tris"], head=700, tuft=160)

# Outfit slots: non-deforming bones the game hangs per-world gear on (Gate E). `hat` is already in the rig.
SLOTS = [("slot_neck", (0, -0.02, 0.56), (0, -0.09, 0.56)),
         ("slot_back", (0, 0.1, 0.45), (0, 0.17, 0.45))]


def rig_table(C, anchors):
    t = V4M.rig_table(C, anchors)
    for name, h, tl in SLOTS:
        t.append((name, Vector(h), Vector(tl), "chest", False, False))
    return t


def main():
    from common import ensure_dirs, reset, tri_count, export_glb, clean_attrs, felt_preview_materials, preview_scene
    import lemming_anims as LA
    import lemming_variant_model as VM
    ensure_dirs()
    reset()
    C = V5
    out = os.path.join(ASSETS, "driftling.glb")
    for a in ARGS:
        if a.startswith("--out="):
            out = os.path.abspath(a.split("=", 1)[1])
    print("BUILD", C["title"], "->", out)
    L.VARIANT = "v5"
    L.FACE_Z = C["head_c"][2] - 0.02
    body, face, anchors = V4M.build_model(C)
    body.name = "driftling"
    print("TRIS body", tri_count([body]), "face", tri_count([face]))
    if "--model-preview" in ARGS:
        felt_preview_materials(skip=("eye_black", "eye_shine"))
        preview_scene()
        L.preview_static("model")
        return
    arm = L.build_rig([], None, rig_table(C, anchors))
    arm.name = "driftling_rig"
    V4M.skin(body, arm, C)
    L.bone_parent(face, arm, "head")
    clean_attrs(face, keep_colors=())
    clean_attrs(body)
    body.data.attributes.remove(body.data.attributes["part"])
    LA.configure(squash=C["squash"], walk=C["walk"], rig=VM.ik_rig(C))
    only = None
    for a in ARGS:
        if a.startswith("--only="):
            only = a.split("=", 1)[1].split(",")
    actions = {} if "--no-anim" in ARGS else V4M.bake(arm, face, C, only)
    print("TRIS driftling total", tri_count([body, face]))
    if "--no-export" not in ARGS:
        ad = face.data.shape_keys.animation_data
        if ad:
            for t in ad.nla_tracks:
                t.mute = True
            for kb in face.data.shape_keys.key_blocks:
                kb.value = 0.0
        kw = dict(L.EXPORT_KW, export_morph=True, export_morph_normal=True, export_morph_tangent=False,
                  export_morph_animation=True, export_meshopt_compression_enable=False)
        export_glb(out, [arm, body, face], animations=bool(actions), extra=kw)
    if "--previews" in ARGS or "--sheet" in ARGS or "--faces" in ARGS:
        felt_preview_materials(skip=("eye_black", "eye_shine"))
        preview_scene()
        if "--previews" in ARGS:
            L.preview_static("rest")
        if actions and "--sheet" in ARGS:
            V4M.preview_poses(arm, face, actions, L.POSE_SHEET, "v5_poses")
        if actions and ("--faces" in ARGS or "--sheet" in ARGS):
            V4M.preview_faces(arm, face, actions, C)


if __name__ == "__main__":
    main()
