"""The lantern-felt UI kit, second pass (docs/ui-pass/gaps.md): chunkier felt, paler honey wood,
bark-and-moss logs, and the pieces the hanging system needs (eyelets, rope knots). Built on the
helpers in ui_sprites.py, rendered with Cycles on the CPU (a few seconds a piece; `--engine=eevee` is faster but its felt
fuzz sparkles).

Pieces (apps/game/public/ui/kit/<name>.webp; see the CSS in src/v2/ui/sprites.css):
  disc_<c>        chunky felt discs: a fat cushioned rim, a stitch in the groove, a domed centre
  ring_gold       the golden felt ring behind a selected skill
  pill_<c>        felt pills (9-slice), puffier than v1
  tab_<stone|moss> felt folder tabs (9-slice)
  beam            the long bark-and-moss log across the top of the screen (3-slice)
  perch           a short log the HUD's buttons sit on
  knot            a rope wrapped round a log (where a rope ties onto a beam or branch)
  eyelet          a brass grommet (where a rope ties onto a sign or button)
  rope            twisted hemp, tileable along its length
  tag             a wooden number tag
  keycap          a chunky wooden keycap (9-slice)
  knob            a round wooden knob with a burned-in leaf
  shelf, sign, plank  boards in paler honey wood (9-slice)
  frame           a frame of thick logs lashed with rope, moss and flowers at the corners (9-slice)
  panel           cream felt board with a stitched border (9-slice)
  banner          the cream felt banner for the logo, eyelets at its corners
  branch          a leafy birch branch (menu, loading screen, menu cards)
  lantern         a glowing paper lantern with a ring at the top
  bloom, sprig, books   decoration

Run: Blender -b --factory-startup -P tools/blender/ui_scenes.py -- [--only=disc_*,beam] [--engine=eevee]
"""
import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ui_sprites as U                      # noqa: E402  (a library here: its main() only runs as a script)
from ui_sprites import (felt_mat, thread_mat, wood_mat, rope_mat, emit_mat, quilted, stitch_on, stitches, outline_prism,
                        rounded_rect, densify, capsule, add_fuzz, blob, apply_transform_, srgb, honey, node, TAU)  # noqa: E402
from common import args, uvsphere, lathe, tube, pbr, link, apply_modifiers, shade_smooth, join  # noqa: E402
from mathutils import Vector, Matrix, noise  # noqa: E402
from ui_out import staged, pack, magick      # noqa: E402

ARGS = args()
ONLY = None
for a in ARGS:
    if a.startswith("--only="):
        ONLY = [o for o in a.split("=", 1)[1].split(",") if o]
CYCLES = "--engine=eevee" not in ARGS


def wanted(name):
    return ONLY is None or any(name == o or (o.endswith("*") and name.startswith(o[:-1])) for o in ONLY)


# The felt palette: the CSS tokens in src/v2/ui/lantern.css (--lf-*), plus a few felt-only tints.
# Fourth pass: as vivid as the logo (apps/game/public/ui/logo_driftlings.webp): leaf green,
# violet-magenta, indigo, sky blue, gold — saturated felt that pops against the wood.
PAL = {
    "cream": "#fbe5bd", "sage": "#86cc3e", "moss": "#3f9a22", "rose": "#ff5d7a", "pink": "#ff6fc4",
    "sky": "#3eabff", "lilac": "#a65cf2", "butter": "#ffcc22", "peach": "#ff9a45", "coral": "#ff5638",
    "teal": "#14c9b8", "stone": "#e6d0ae", "slate": "#6c78f0", "gold": "#ffbe12",
    # Felt-only: a deep blue so each of the twelve skills has a felt of its own (the kite's).
    "cobalt": "#2f66e0",
}
# Felt reads lighter than its swatch under the key light: a touch deeper so it lands on the token.
DEEPEN = {"cream": 0.0, "stone": 0.02}


_NEW_SCENE = U.new_scene


def scene():
    sc = _NEW_SCENE()
    if not CYCLES:
        sc.render.engine = 'BLENDER_EEVEE'
        sc.eevee.taa_render_samples = 96
        for k, v in (("use_raytracing", True), ("use_shadows", True), ("use_fast_gi", True)):
            try:
                setattr(sc.eevee, k, v)
            except Exception:
                pass
    return sc


def cam(w, h, k, center=(0, 0), tilt=0.0):
    """Ortho camera framing w×h units, k px per unit."""
    return U.ortho_cam(w, h, res=(int(round(w * k)), int(round(h * k))), center=center, tilt=tilt)


def shoot(name, q=86, trim=False):
    sc = bpy.context.scene
    sc.render.filepath = staged(name)
    bpy.ops.render.render(write_still=True)
    if trim:
        magick(staged(name), "-trim", "+repage", staged(name))
    pack(name, q=q)


def pale_wood(name="wood", grain=1.0, warm=False):
    """Pale honey wood with soft grain (the mockups' wood is light and creamy, not orange);
    `warm` for the boards that carry text (signs, the shelf), a touch more honey so they don't wash out."""
    # Third pass: the mockups' warm tan (no honey shift), deeper for the boards that carry text.
    if warm:
        m = wood_mat(name, light="#e4c39c", mid="#d0a274", dark="#b07c50", grain_scale=grain, weather=0.55, tint=False)
    else:
        m = wood_mat(name, light="#ecd2ae", mid="#dbb486", dark="#c0915f", grain_scale=grain, weather=0.5, tint=False)
    # Calmer grain: stretch the streaks longer and thinner.
    mp = next(n for n in m.node_tree.nodes if n.bl_idname == "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.07, 3.2, 1.0)
    return m


def carved_wood(name="wood", grain=1.0):
    """The mockups' board wood: a warm tan, a little rosy, soft low-contrast grain, darker worn edges."""
    m = wood_mat(name, light="#e4c39c", mid="#d0a274", dark="#b07c50", grain_scale=grain, weather=0.55, tint=False)
    mp = next(n for n in m.node_tree.nodes if n.bl_idname == "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.05, 2.6, 1.0)
    return m


def bark_mat(name="bark"):
    """Weathered bark over honey wood: rough brown patches, a few cracks (noise-masked)."""
    m = pale_wood(name, grain=2.0, warm=True)
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    base_link = b.inputs["Base Color"].links[0]
    base = base_link.from_socket
    tc = node(nt, "ShaderNodeTexCoord")
    mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.35, 1.6, 1.6)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 2.4
    n.inputs["Detail"].default_value = 6.0
    nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
    mask = node(nt, "ShaderNodeValToRGB")
    mask.color_ramp.elements[0].position = 0.6
    mask.color_ramp.elements[1].position = 0.64
    nt.links.new(n.outputs["Fac"], mask.inputs["Fac"])
    v = node(nt, "ShaderNodeTexVoronoi")
    v.feature = 'DISTANCE_TO_EDGE'
    v.inputs["Scale"].default_value = 9.0
    nt.links.new(mp.outputs["Vector"], v.inputs["Vector"])
    bark = node(nt, "ShaderNodeValToRGB")
    bark.color_ramp.elements[0].position = 0.0
    bark.color_ramp.elements[0].color = (*srgb("#6e4a2c"), 1)
    bark.color_ramp.elements[1].position = 0.1
    bark.color_ramp.elements[1].color = (*srgb("#a98256"), 1)
    nt.links.new(v.outputs["Distance"], bark.inputs["Fac"])
    mix = node(nt, "ShaderNodeMix")
    mix.data_type = 'RGBA'
    nt.links.new(mask.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(base, mix.inputs[6])
    nt.links.new(bark.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    return m


def log_moss(a, b, r, up=Vector((0, 1, 0)), amount=0.4, seed=1, count=6000, n=900):
    """Clumps of fuzzy moss on a log from a to b (radius r), on the side facing `up` (for a log
    seen from the front: its top edge). Random points on the surface, noise-clustered."""
    mm = felt_mat("moss", "#5f8f32", fuzz=1.0)
    mm2 = felt_mat("moss2", "#7aa845", fuzz=1.0)
    rng = random.Random(seed)
    n *= 3
    axis = (b - a).normalized()
    u = (up - axis * up.dot(axis)).normalized()
    v = axis.cross(u)
    parts = []
    for _ in range(n):
        t = rng.random()
        ang = rng.gauss(0, 0.75)
        p = a.lerp(b, t)
        if noise.noise(Vector((p.x * 0.5 + seed, p.y * 0.5, p.z * 0.5))) < 1 - amount * 2.4:
            continue
        nrm = u * math.cos(ang) + v * math.sin(ang)
        s = rng.uniform(0.02, 0.045)
        parts.append(uvsphere("mo", s, (8, 6), tuple(p + nrm * (r + s * 0.1)), mat=mm if rng.random() < 0.7 else mm2))
    if parts:
        mo = join(parts, "moss")
        add_fuzz(mo, count=count, length=0.028)
        return mo
    return None


def lash(name, centre, axis, r, rm, turns=4, pitch=0.11, rope_r=0.065):
    """Rope wound round a log (axis) at `centre`: a few tight turns."""
    axis = axis.normalized()
    u = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = (u - axis * u.dot(axis)).normalized()
    v = axis.cross(u)
    n = 20 * turns
    rr = r + rope_r * 0.7
    pts = [centre + axis * (-pitch * turns / 2 + pitch * turns * i / n) + (u * math.cos(TAU * i / 20) + v * math.sin(TAU * i / 20)) * rr for i in range(n + 1)]
    return tube(name, pts, rope_r, rm, res=4)


# ---------------------------------------------------------------- felt
def disc(name, hexcol, thread="#fbf3e2"):
    scene()
    fm = felt_mat("felt", hexcol, dark=DEEPEN.get(name.split("_")[-1], 0.0))
    tm = thread_mat("thread", thread)
    circle = [(math.cos(a), math.sin(a)) for a in [TAU * i / 180 for i in range(180)]]
    d = quilted("disc", circle, 0.24, fm, puff=0.2, groove_at=0.21, groove=0.11, voxel=0.014, fuzz=(12000, 0.03))
    ring = [(math.cos(a) * 0.8, math.sin(a) * 0.8) for a in [TAU * i / 220 for i in range(220)]]
    stitch_on("st", d, ring, tm, length=0.085, gap=0.055, radius=0.019)
    cam(2.24, 2.24, 256 / 2.24)
    shoot(name)


def ring_gold(name="ring_gold"):
    scene()
    fm = felt_mat("felt", "#ffcf4a")
    tm = thread_mat("thread", "#fff6d8")
    outer = [(math.cos(a) * 1.0, math.sin(a) * 1.0) for a in [TAU * i / 180 for i in range(180)]]
    inner = [(math.cos(a) * 0.84, math.sin(a) * 0.84) for a in [TAU * i / 180 for i in range(180)]]
    # A ring: the outer disc with the middle cut away (a boolean on the quilted piece).
    r = quilted("ring", outer, 0.16, fm, puff=0.08, groove_at=0.08, groove=0.03, voxel=0.012)
    hole = outline_prism("hole", inner, 1.0, None, bevel=0.0)
    hole.location.z = -0.3
    bo = r.modifiers.new("cut", 'BOOLEAN')
    bo.object = hole
    bo.operation = 'DIFFERENCE'
    apply_modifiers(r)
    bpy.data.objects.remove(hole)
    add_fuzz(r, count=5000, length=0.025)
    mid = [(math.cos(a) * 0.92, math.sin(a) * 0.92) for a in [TAU * i / 200 for i in range(200)]]
    stitch_on("st", r, mid, tm, length=0.07, gap=0.05, radius=0.015)
    cam(2.12, 2.12, 256 / 2.12)
    shoot(name)


def pill(name, hexcol, thread="#fbf3e2", w=4.0, h=1.0, k=140):
    scene()
    fm = felt_mat("felt", hexcol, dark=DEEPEN.get(name.split("_")[-1], 0.0))
    tm = thread_mat("thread", thread)
    r = h / 2 * 0.94
    p = quilted("pill", densify(rounded_rect(w, h, r, 16), 0.02), 0.16, fm, puff=0.1, groove_at=0.14, groove=0.05, voxel=0.016, fuzz=(15000, 0.028))
    inset = rounded_rect(w - 0.28, h - 0.28, r - 0.14, 16)
    stitch_on("st", p, densify(inset, 0.02), tm, length=0.075, gap=0.05, radius=0.016)
    cam(w + 0.16, h + 0.16, k)
    shoot(name)


def tab(name, hexcol, thread="#fbf3e2"):
    """A felt folder tab: rounded top corners, flat bottom (it tucks under the frame)."""
    scene()
    fm = felt_mat("felt", hexcol)
    tm = thread_mat("thread", thread)
    w, h, r = 2.6, 1.0, 0.36
    pts = []
    for cx, cy, a0 in [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90)]:
        for i in range(17):
            a = math.radians(a0 + 90 * i / 16)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    pts += [(-w / 2 - 0.08, -h / 2), (w / 2 + 0.08, -h / 2)]
    t = quilted("tab", densify(pts, 0.02), 0.16, fm, puff=0.1, groove_at=0.13, groove=0.045, voxel=0.016, fuzz=(9000, 0.028))
    inner = []
    ri = r - 0.13
    for cx, cy, a0 in [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90)]:
        for i in range(17):
            a = math.radians(a0 + 90 * i / 16)
            inner.append((cx + math.cos(a) * ri, cy + math.sin(a) * ri))
    path = [(w / 2 - 0.13, -h / 2 + 0.02)] + inner + [(-w / 2 + 0.13, -h / 2 + 0.02)]
    stitch_on("st", t, densify(path, 0.02), tm, length=0.072, gap=0.05, radius=0.016, closed=False)
    cam(w + 0.3, h + 0.12, 140, center=(0, 0.04))
    shoot(name)


def panel(name="panel", hexcol="#f4dcba", thread="#c49f78"):
    scene()
    fm = felt_mat("felt", hexcol, fuzz=0.7)
    tm = thread_mat("thread", thread)
    w = h = 4.0
    p = quilted("panel", densify(rounded_rect(w, h, 0.42, 14), 0.03), 0.12, fm, puff=0.05, groove_at=0.2, groove=0.03, voxel=0.025, fuzz=(26000, 0.022))
    inset = rounded_rect(w - 0.4, h - 0.4, 0.26, 14)
    stitch_on("st", p, densify(inset, 0.02), tm, length=0.085, gap=0.06, radius=0.014)
    cam(w + 0.08, h + 0.08, 128)
    shoot(name)


# ---------------------------------------------------------------- wood and rope
def log_mesh(name, a, b, rad, mat, seed=1, caps=True, seg=32, wobble=0.035):
    """A round log from a to b: slightly irregular, bevelled end caps."""
    d = b - a
    L = d.length
    prof = [(0.0, 0), (rad * 0.82, 0), (rad * 0.97, 0.05)] if caps else [(rad, 0)]
    n = max(12, int(L * 6))
    prof += [(rad * (1 + 0.05 * math.sin(i * 0.9 + seed) + 0.03 * math.sin(i * 2.3 + seed * 2)), 0.1 + (L - 0.2) * i / n) for i in range(n + 1)]
    prof += [(rad * 0.97, L - 0.05), (rad * 0.82, L), (0.0, L)] if caps else [(rad, L)]
    ob = lathe(name, prof, seg=seg, mat=mat)
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized())
    ob.matrix_basis = Matrix.Translation(a) @ rot.to_matrix().to_4x4()
    apply_transform_(ob)
    for v in ob.data.vertices:
        v.co += v.normal * noise.noise(v.co * 2.2 + Vector((seed, 0, 0))) * wobble
    ob.data.update()
    shade_smooth(ob)
    return ob


def end_rings(name, centre, axis, rad, mat_hex="#e8cfa2"):
    """Growth rings on a log's cut end (a flat disc with a ring texture)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    tc = node(nt, "ShaderNodeTexCoord")
    w = node(nt, "ShaderNodeTexWave")
    w.wave_type = 'RINGS'
    w.inputs["Scale"].default_value = 3.0
    w.inputs["Distortion"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], w.inputs["Vector"])
    r = node(nt, "ShaderNodeValToRGB")
    r.color_ramp.elements[0].color = (*srgb("#c49a68"), 1)
    r.color_ramp.elements[1].color = (*srgb(mat_hex), 1)
    nt.links.new(w.outputs["Fac"], r.inputs["Fac"])
    nt.links.new(r.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.8
    ob = lathe(name, [(0.0, 0.0), (rad * 0.86, 0.0), (rad * 0.86, 0.01)], seg=32, mat=m)
    rot = Vector((0, 0, 1)).rotation_difference(axis.normalized())
    ob.matrix_basis = Matrix.Translation(centre) @ rot.to_matrix().to_4x4()
    apply_transform_(ob)
    return ob


def beam(name="beam", length=26.0, r=0.5, k=140):
    """The long log across the top of the HUD: bark patches, moss on top, rings at the ends."""
    scene()
    bm = bark_mat()
    a, b = Vector((-length / 2, 0, 0)), Vector((length / 2, 0, 0))
    lg = log_mesh("log", a, b, r, bm, seed=3, seg=40)
    end_rings("ringL", a + Vector((-0.002, 0, 0)), Vector((-1, 0, 0)), r)
    end_rings("ringR", b + Vector((0.002, 0, 0)), Vector((1, 0, 0)), r)
    # The camera looks straight down at the log's side (Y is up on screen): moss grows on +Y.
    log_moss(a, b, r, amount=0.34, seed=5, count=9000, n=2600)
    cam(length + 0.2, r * 2 + 0.36, k, center=(0, 0.06))
    shoot(name, q=84)


def perch(name="perch", length=6.2, r=0.34, k=140):
    """A short log the HUD's buttons sit on (hung from the beam on two ropes)."""
    scene()
    bm = bark_mat()
    a, b = Vector((-length / 2, 0, 0)), Vector((length / 2, 0, 0))
    lg = log_mesh("log", a, b, r, bm, seed=8, seg=32)
    end_rings("ringL", a + Vector((-0.002, 0, 0)), Vector((-1, 0, 0)), r)
    end_rings("ringR", b + Vector((0.002, 0, 0)), Vector((1, 0, 0)), r)
    log_moss(a, b, r, amount=0.3, seed=9, count=3000, n=700)
    # A leafy sprig at one end.
    leafm = felt_mat("leaf", "#78a646", fuzz=0.4)
    for i, (x, y, ang, s) in enumerate([(-length / 2 + 0.2, r * 0.8, 2.2, 0.32), (-length / 2 + 0.45, r * 1.0, 1.6, 0.28), (-length / 2 - 0.05, r * 0.4, 2.8, 0.26)]):
        blob(f"lf{i}", (x, y, r + 0.05), (s, s * 0.42, 0.03), ang, leafm)
    cam(length + 0.7, r * 2 + 0.7, k, center=(0, 0.12))
    shoot(name)


def rope_tile(name="rope", length=2.0, r=0.06, k=160):
    """Twisted hemp along Y (screen up), tiling seamlessly along its length."""
    scene()
    rm = rope_mat()
    turns = 5
    for s in range(3):
        pts = []
        n = 140
        for i in range(n + 1):
            t = i / n
            a = TAU * turns * t + s * TAU / 3
            pts.append(Vector((math.cos(a) * r * 0.55, -length / 2 - 0.2 + (length + 0.4) * t, math.sin(a) * r * 0.55)))
        tube(f"strand{s}", pts, r * 0.52, rm, res=2, bevel_res=3)
    cam(r * 3.2, length, k)
    shoot(name, q=90)


def knot(name="knot", r=0.5, k=140):
    """Rope wound three times round a log of radius r, the log itself a holdout (so only the rope's
    front shows): laid over the beam where a rope ties on. The hanging end leaves from the bottom."""
    scene()
    rm = rope_mat()
    rope_r = 0.075
    rr = r + rope_r * 0.8
    turns, pitch = 3, 0.17
    n = 48 * turns
    # The helix the rope follows, then three strands twisted round it (so it reads as rope, not rods).
    path = [Vector((-pitch * turns / 2 + pitch * turns * i / n, math.sin(TAU * i / 48) * rr, math.cos(TAU * i / 48) * rr)) for i in range(n + 1)]
    for strand in range(3):
        pts = []
        for i, p in enumerate(path):
            t = (path[min(i + 1, n)] - path[max(i - 1, 0)]).normalized()
            nrm = Vector((0, p.y, p.z)).normalized()
            b = t.cross(nrm)
            ph = i * 0.55 + strand * TAU / 3
            pts.append(p + (nrm * math.cos(ph) + b * math.sin(ph)) * rope_r * 0.55)
        tube(f"strand{strand}", pts, rope_r * 0.52, rm, res=2, bevel_res=3)
    hold = bpy.data.materials.new("hold")
    hold.use_nodes = True
    nt = hold.node_tree
    out = nt.nodes.get("Material Output")
    ho = nt.nodes.new("ShaderNodeHoldout")
    nt.links.new(ho.outputs[0], out.inputs["Surface"])
    log_mesh("log", Vector((-1.5, 0, 0)), Vector((1.5, 0, 0)), r, hold, seed=1, caps=False, wobble=0.0)
    cam(0.9, 2 * rr + 0.5, k, center=(0, -0.12))
    shoot(name, q=90)


def eyelet(name="eyelet", k=200):
    """A brass grommet with a short rope loop through it: where a rope ties onto a sign."""
    scene()
    brass = pbr("brass", srgb("#b8893e"), rough=0.55, metal=0.85)
    lathe("ring", [(0.08, 0.0), (0.17, 0.0), (0.2, 0.02), (0.2, 0.04), (0.17, 0.055), (0.08, 0.055), (0.06, 0.03)], seg=40, mat=brass)
    dark = pbr("hole", srgb("#3a2414"), rough=1.0)
    lathe("hole", [(0.0, 0.02), (0.075, 0.02)], seg=24, mat=dark)
    cam(0.46, 0.46, k)
    shoot(name, q=90)


def tag(name="tag", k=150):
    scene()
    wm = pale_wood("wood", grain=1.6, warm=True)
    w, h = 1.3, 0.92
    board = outline_prism("tag", densify(rounded_rect(w, h, 0.22, 10, wobble=0.02, seed=4), 0.04), 0.24, wm, bevel=0.08, segs=4)
    cam(w + 0.12, h + 0.12, k)
    shoot(name)


def keycap(name="keycap", k=150):
    scene()
    wm = pale_wood("wood", grain=1.3)
    cap = outline_prism("cap", densify(rounded_rect(1.0, 1.0, 0.24, 12), 0.03), 0.4, wm, bevel=0.14, segs=5)
    # A shallow dish in the top.
    for v in cap.data.vertices:
        if v.co.z > 0.3:
            d = math.hypot(v.co.x, v.co.y)
            v.co.z -= 0.05 * max(0.0, 1 - (d / 0.42) ** 2)
    cap.data.update()
    cam(1.14, 1.14, k, center=(0, -0.02))
    shoot(name)


def knob(name="knob", k=150):
    """A round wooden slider knob with a leaf burned into its face."""
    scene()
    wm = wood_mat("wood", light="#f0d6a8", mid="#d9b27a", dark="#b08350", grain_scale=1.4, weather=0.5)
    circle = [(math.cos(a), math.sin(a)) for a in [TAU * i / 72 for i in range(72)]]
    kn = outline_prism("knob", circle, 0.4, wm, bevel=0.2, segs=6)
    burn = pbr("burn", srgb("#7a4a26"), rough=0.9)
    leafg = felt_mat("leaf", "#86b04e", fuzz=0.2)
    # Leaf outline (two arcs) and its midrib, lying on the top.
    z = 0.42
    left = [Vector((math.sin(t * math.pi) * -0.24, -0.46 + t * 0.92, z)) for t in [i / 14 for i in range(15)]]
    right = [Vector((math.sin(t * math.pi) * 0.24, -0.46 + t * 0.92, z)) for t in [i / 14 for i in range(15)]]
    for i, pts in enumerate((left, right)):
        tube(f"edge{i}", pts, 0.022, burn, res=3)
    tube("rib", [Vector((0, -0.6, z)), Vector((0, 0.42, z))], 0.018, burn, res=2)
    for s in (-1, 1):
        for j in range(3):
            y = -0.25 + j * 0.22
            tube(f"v{s}{j}", [Vector((0, y, z)), Vector((s * 0.15, y + 0.13, z))], 0.012, burn, res=2)
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith(("edge", "rib", "v")):
            o.rotation_euler = (0, 0, math.radians(-35))
    cam(2.25, 2.25, k * 0.6)
    shoot(name)


def board(name, w, h, seed=1, k=140, depth=0.3, tilt=0.42):
    """A chunky board of carved wood (shelf, sign, plank buttons): a soft irregular outline, a
    rounded bevel, seen from a little below the top so its front edge shows (the mockups' depth)."""
    scene()
    wm = carved_wood("wood")
    out = densify(rounded_rect(w, h, min(h * 0.3, 0.42), 12, wobble=0.04, seed=seed), max(0.05, 2 * (w + h) / 260))
    b = outline_prism("board", out, depth, wm, bevel=min(0.16, depth * 0.45), segs=6)
    mod = b.modifiers.new("rm", 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = max(0.02, w / 380)
    apply_modifiers(b)
    shade_smooth(b)
    for v in b.data.vertices:
        if v.co.z > depth * 0.5:
            v.co.z += noise.noise(Vector((v.co.x * 0.7, v.co.y * 2.6, seed))) * 0.03
    b.data.update()
    # Tilted towards the viewer: the board's front edge shows as a darker band along the bottom.
    edge = depth * math.sin(tilt)
    hh = h * math.cos(tilt) + edge
    U.ortho_cam(w + 0.14, hh + 0.14, res=(int(round((w + 0.14) * k)), int(round((hh + 0.14) * k))), center=(0, edge / (2 * math.cos(tilt))), tilt=tilt)
    shoot(name, q=84)


def frame(name="frame", w=9.0, h=6.4, r=0.42, k=120):
    """Thick logs lashed with rope at the corners; moss and little flowers on the corners."""
    scene()
    bm = bark_mat()
    rm = rope_mat()
    rng = random.Random(21)
    ext = 0.55
    logs = [
        log_mesh("top", Vector((-w / 2 - ext, h / 2, 0.1)), Vector((w / 2 + ext, h / 2, 0.1)), r, bm, seed=1),
        log_mesh("bot", Vector((-w / 2 - ext * 0.7, -h / 2, 0.1)), Vector((w / 2 + ext * 0.7, -h / 2, 0.1)), r * 1.05, bm, seed=2),
        log_mesh("lft", Vector((-w / 2, h / 2 + ext * 0.5, -0.12)), Vector((-w / 2, -h / 2 - ext * 0.5, -0.12)), r * 0.92, bm, seed=3),
        log_mesh("rgt", Vector((w / 2, h / 2 + ext * 0.5, -0.12)), Vector((w / 2, -h / 2 - ext * 0.5, -0.12)), r * 0.92, bm, seed=4),
    ]
    log_moss(Vector((-w / 2 - ext, h / 2, 0.1)), Vector((w / 2 + ext, h / 2, 0.1)), r, amount=0.22, seed=3, count=5000, n=1600)
    log_moss(Vector((-w / 2, -h / 2, 0.1)), Vector((w / 2, -h / 2, 0.1)), r * 1.05, amount=0.18, seed=7, count=3000, n=1200)
    # Lashings: rope wound round the top and bottom logs either side of each crossing.
    for cx in (-w / 2, w / 2):
        for cy, rad in ((h / 2, r), (-h / 2, r * 1.05)):
            for side in (-1, 1):
                lash(f"lash{cx}{cy}{side}", Vector((cx + side * (r * 1.35), cy, 0.1)), Vector((1, 0, 0)), rad, rm, turns=3)
            # and a diagonal binding across the joint
            for k2 in (-1, 1):
                pts = [Vector((cx + k2 * t * r * 1.2, cy + t * r * 1.2, r * 1.05 + (1 - t * t) * 0.12)) for t in [i / 6 * 2 - 1 for i in range(7)]]
                tube(f"x{cx}{cy}{k2}", pts, 0.07, rm, res=6)
    # Corner flowers (felt), sitting on the lashings.
    cols = ["#ffffff", "#f6b8cc", "#ffd66b", "#ffffff"]
    centre = pbr("centre", srgb("#f2c14e"), rough=0.7)
    leafm = felt_mat("leaf", "#78a646", fuzz=0.3)
    for i, (cx, cy) in enumerate([(-w / 2, h / 2), (w / 2, h / 2), (-w / 2, -h / 2), (w / 2, -h / 2)]):
        for j in range(4):
            a = rng.uniform(0, TAU)
            L = rng.uniform(0.28, 0.42)
            blob(f"lf{i}{j}", (cx + math.cos(a) * L * 0.9, cy + math.sin(a) * L * 0.9, r + 0.25), (L * 0.55, L * 0.22, 0.03), a, leafm)
        for f in range(2):
            fx, fy = cx + rng.uniform(-0.3, 0.3), cy + rng.uniform(-0.3, 0.3)
            pm = felt_mat(f"pet{i}{f}", cols[(i + f) % 4], fuzz=0.4)
            for p in range(5):
                a = TAU * p / 5 + f
                blob(f"p{i}{f}{p}", (fx + math.cos(a) * 0.12, fy + math.sin(a) * 0.12, r + 0.32), (0.12, 0.07, 0.03), a, pm)
            uvsphere(f"c{i}{f}", 1.0, (10, 8), (fx, fy, r + 0.36), (0.055, 0.055, 0.035), mat=centre)
    cam(w + 2 * ext + 0.4, h + 2 * ext * 0.5 + 1.0, k)
    shoot(name, q=82)


def banner(name="banner", w=7.6, h=5.0, k=140):
    """The cream felt banner the logo sits on: stitched border, a gentle sag, brass eyelets at the
    top corners (where it hangs) and the bottom corners (where the menu's chain hangs)."""
    scene()
    cloth = felt_mat("cloth", "#f3dfbf", fuzz=0.8)
    tm = thread_mat("thread", "#b08c66")
    # Cloth, not a board: a straight top where it hangs, a hem that waves, soft folds falling from
    # the hanging points (the mockup's banner).
    out = []
    for x, y in densify(rounded_rect(w, h, 0.4, 12, wobble=0.03, seed=5), 0.04):
        if y < -h / 2 + 0.45:
            y += math.sin(x * 2.1 + 0.6) * 0.09 + math.sin(x * 4.7) * 0.03
        out.append((x, y))
    ban = quilted("banner", out, 0.14, cloth, puff=0.06, groove_at=0.24, groove=0.035, voxel=0.03, fuzz=(30000, 0.024))
    for v in ban.data.vertices:
        fall = (h / 2 - v.co.y) / h  # 0 at the top, 1 at the hem: folds deepen as the cloth falls
        v.co.z += noise.noise(Vector((v.co.x * 0.35, v.co.y * 0.35, 1))) * 0.08 - (1 - abs(v.co.x) / (w / 2)) * 0.06
        v.co.z += math.sin(v.co.x * 2.1 + 0.6) * 0.07 * fall + math.sin(v.co.x * 4.7) * 0.025 * fall
    ban.data.update()
    stitch_on("st", ban, densify(rounded_rect(w - 0.5, h - 0.5, 0.25, 12), 0.03), tm, length=0.1, gap=0.065, radius=0.017)
    brass = pbr("brass", srgb("#b8893e"), rough=0.55, metal=0.85)
    dark = pbr("hole", srgb("#3a2414"), rough=1.0)
    for x in (-w / 2 + 0.55, w / 2 - 0.55):
        for y in (h / 2 - 0.42, -h / 2 + 0.42):
            ring = lathe("eye", [(0.07, 0.0), (0.15, 0.0), (0.18, 0.03), (0.18, 0.05), (0.15, 0.08), (0.07, 0.08), (0.05, 0.04)], seg=32, mat=brass)
            ring.location = (x, y, 0.2)
            hole = lathe("eh", [(0.0, 0.0), (0.07, 0.0)], seg=24, mat=dark)
            hole.location = (x, y, 0.22)
    cam(w + 0.2, h + 0.2, k)
    shoot(name, q=84)


def branch(name="branch", length=11.0, k=120):
    """A leafy birch branch: pale bark with dark marks, a fork, leaves hanging, a few flowers."""
    scene()
    birch = bpy.data.materials.new("birch")
    birch.use_nodes = True
    nt = birch.node_tree
    b = nt.nodes.get("Principled BSDF")
    tc = node(nt, "ShaderNodeTexCoord")
    mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.8, 6.0, 6.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 3.0
    n.inputs["Detail"].default_value = 4.0
    nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
    ramp = node(nt, "ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.36
    ramp.color_ramp.elements[0].color = (*srgb("#5d4a3a"), 1)
    ramp.color_ramp.elements[1].position = 0.42
    ramp.color_ramp.elements[1].color = (*srgb("#efe6d6"), 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.85
    rng = random.Random(4)
    pts = [Vector((-length / 2 + length * i / 12, math.sin(i * 0.6) * 0.12 - (i / 12) * 0.25, 0)) for i in range(13)]
    tube("branch", pts, 0.3, birch, res=12, taper=(1.0, 0.45), bevel_res=5)
    # A fork rising at the right and a stub.
    tube("fork", [Vector((length * 0.22, -0.1, 0)), Vector((length * 0.3, 0.45, 0.05)), Vector((length * 0.38, 0.75, 0.05))], 0.14, birch, res=8, taper=(1.0, 0.4))
    tube("stub", [Vector((-length * 0.25, 0.1, 0)), Vector((-length * 0.23, 0.5, 0.05))], 0.08, birch, res=4, taper=(1.0, 0.5))
    leafs = [felt_mat("leaf1", "#7fae45", fuzz=0.4), felt_mat("leaf2", "#5f9136", fuzz=0.4), felt_mat("leaf3", "#9cc45a", fuzz=0.4)]
    stem = pbr("stem", srgb("#6d7a3a"), rough=0.8)
    for kk in range(46):
        x = rng.uniform(-length / 2 + 0.3, length / 2 - 0.2)
        down = rng.random() < 0.6
        a = (-math.pi / 2 + rng.uniform(-0.9, 0.9)) if down else (math.pi / 2 + rng.uniform(-1.0, 1.0))
        L = rng.uniform(0.32, 0.5)
        y0 = -0.15 if down else 0.15
        cx, cy = x + math.cos(a) * L * 0.95, y0 + math.sin(a) * L * 0.95
        blob(f"leaf{kk}", (cx, cy, rng.uniform(0.05, 0.35)), (L, L * 0.42, 0.035), a, leafs[kk % 3])
    cols = ["#ffffff", "#f7bfd0", "#ffd66b"]
    centre = pbr("centre", srgb("#f2c14e"), rough=0.7)
    for f in range(5):
        fx = rng.uniform(-length / 2 + 1, length / 2 - 1)
        fy = rng.uniform(-0.45, 0.35)
        pm = felt_mat(f"pet{f}", cols[f % 3], fuzz=0.4)
        for p in range(5):
            a = TAU * p / 5 + f
            blob(f"p{f}{p}", (fx + math.cos(a) * 0.13, fy + math.sin(a) * 0.13, 0.42), (0.13, 0.075, 0.03), a, pm)
        uvsphere(f"c{f}", 1.0, (10, 8), (fx, fy, 0.46), (0.06, 0.06, 0.035), mat=centre)
    cam(length + 0.6, 2.4, k, center=(0, 0.05))
    shoot(name, q=84)


def lantern(name="lantern", k=150):
    """U.lantern's paper lantern, re-rendered larger, with a ring at the top for the rope."""
    U.new_scene = scene  # same build, our engine

    def bigger(n):
        sc = bpy.context.scene
        sc.render.resolution_x = int(sc.render.resolution_x * 1.5)
        sc.render.resolution_y = int(sc.render.resolution_y * 1.5)
        shoot(name, q=88)
    U.render = bigger
    U.lantern(name)


def bloom(name="bloom", k=150):
    """A cluster of felt flowers and leaves (frame corners, shelf ends, menu foreground)."""
    scene()
    rng = random.Random(11)
    leafs = [felt_mat("leaf1", "#7fae45", fuzz=0.4), felt_mat("leaf2", "#5f9136", fuzz=0.4)]
    for kk in range(14):
        a = rng.uniform(0, TAU)
        L = rng.uniform(0.4, 0.7)
        blob(f"leaf{kk}", (math.cos(a) * L * 0.75, math.sin(a) * L * 0.5, -0.05 + rng.uniform(0, 0.05)), (L * 0.6, L * 0.24, 0.035), a, leafs[kk % 2])
    cols = ["#ffffff", "#f7bfd0", "#ffd66b", "#c9a4f5", "#ffffff"]
    centre = pbr("centre", srgb("#f2c14e"), rough=0.7)
    for f in range(7):
        cx, cy = rng.uniform(-0.6, 0.6), rng.uniform(-0.35, 0.35)
        s = rng.uniform(0.85, 1.25)
        pm = felt_mat(f"pet{f}", cols[f % len(cols)], fuzz=0.5)
        for p in range(6):
            a = TAU * p / 6 + f
            blob(f"p{f}{p}", (cx + math.cos(a) * 0.15 * s, cy + math.sin(a) * 0.15 * s, 0.08 + f * 0.015), (0.15 * s, 0.085 * s, 0.035), a, pm)
        uvsphere(f"c{f}", 1.0, (10, 8), (cx, cy, 0.13 + f * 0.015), (0.07 * s, 0.07 * s, 0.045), mat=centre)
    cam(2.4, 1.7, k)
    shoot(name, trim=True)


def sprig(name="sprig", k=150):
    """A leaf sprig: a curving stem with felt leaves, for board corners and header plaques."""
    scene()
    stem = pbr("stem", srgb("#5d7a33"), rough=0.8)
    leafs = [felt_mat("leaf1", "#7fae45", fuzz=0.4), felt_mat("leaf2", "#5f9136", fuzz=0.4)]
    pts = [Vector((-0.9 + i * 0.18, math.sin(i * 0.35) * 0.25 - 0.2, 0)) for i in range(11)]
    tube("stem", pts, 0.025, stem, res=6)
    for i, p in enumerate(pts[1:]):
        for s in (-1, 1):
            if (i + (s > 0)) % 2:
                continue
            a = math.radians(70 * s + 20)
            L = 0.22 + 0.1 * math.sin(i)
            blob(f"l{i}{s}", (p.x + math.cos(a) * L * 0.9, p.y + math.sin(a) * L * 0.9, 0.04), (L, L * 0.42, 0.03), a, leafs[i % 2])
    blob("tip", (pts[-1].x + 0.2, pts[-1].y + 0.05, 0.04), (0.26, 0.11, 0.03), 0.2, leafs[0])
    cam(2.4, 1.4, k)
    shoot(name, trim=True)


def books(name="books", k=140):
    """A little stack of cloth-bound books (settings decoration: the plush sits on it)."""
    scene()
    rng = random.Random(3)
    covers = ["#b5523d", "#4f7fb3", "#6b9a45"]
    pages = pbr("pages", srgb("#f6ecd6"), rough=0.9)
    z = 0.0
    for i, c in enumerate(covers):
        w, d, t = 2.2 - i * 0.2, 1.5 - i * 0.12, 0.34
        cm = felt_mat(f"cover{i}", c, fuzz=0.4)
        rot = rng.uniform(-0.18, 0.18)
        x = rng.uniform(-0.12, 0.12)
        cover = outline_prism(f"b{i}", rounded_rect(w, d, 0.06, 4), t, cm, bevel=0.035, segs=2)
        cover.location = (x, 0, z)
        cover.rotation_euler = (0, 0, rot)
        # Pages showing on the three open sides.
        pg = outline_prism(f"pg{i}", rounded_rect(w - 0.06, d - 0.1, 0.03, 4), t - 0.1, pages, bevel=0.01, segs=1)
        pg.location = (x + 0.06, -0.0, z + 0.05)
        pg.rotation_euler = (0, 0, rot)
        z += t
    # Look from the front and above (Y is depth here).
    cd = bpy.data.cameras.new("cam")
    cd.type = 'ORTHO'
    cd.ortho_scale = 3.0
    co = bpy.data.objects.new("cam", cd)
    e = math.radians(28)
    co.location = (0.6, -20 * math.cos(e), z / 2 + 20 * math.sin(e))
    co.rotation_euler = (math.pi / 2 - e, 0, math.radians(1.7))
    link(co)
    sc = bpy.context.scene
    sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = 420, 420
    shoot(name, trim=True)


# ---------------------------------------------------------------- the main menu's wayfinder
# The menu is a signpost on a little floating islet (the game's own guide sign): the post with a
# lantern on a bracket (wayfinder), the arrow planks the menu items sit on (wayplank) and the rope
# that lashes each plank to the post (waylash). Y is up on screen, Z toward the viewer.
# Layout numbers the CSS relies on (menu.css): see WAY below.
WAY = {"k": 195, "x0": -1.95, "x1": 1.95, "y0": -2.45, "y1": 7.55, "top_cut": 5.4, "bottom_cut": 2.5, "islet_top": 0.3}


def vertical_wood(name="vwood"):
    """The carved wood with its grain running up and down (posts)."""
    m = carved_wood(name)
    mp = next(n for n in m.node_tree.nodes if n.bl_idname == "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (2.6, 0.05, 1.0)
    return m


def displace(ob, amp, freq, seed=0.0):
    """Push every vertex along its normal by noise: lumpy rock, a hand-made wobble."""
    ob.data.update()
    for v in ob.data.vertices:
        v.co += v.normal * (noise.noise(v.co * freq + Vector((seed, seed * 0.7, 0.3))) * amp)
    ob.data.update()
    return ob


def stone_mat(name="islet_rock"):
    """Warm grey-brown stone in soft noise bands (the menu islet's root)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    tc = node(nt, "ShaderNodeTexCoord")
    n = node(nt, "ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 2.4
    n.inputs["Detail"].default_value = 8.0
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    r = node(nt, "ShaderNodeValToRGB")
    r.color_ramp.elements[0].position = 0.35
    r.color_ramp.elements[0].color = (*srgb("#6c5c56"), 1)
    r.color_ramp.elements[1].position = 0.7
    r.color_ramp.elements[1].color = (*srgb("#a38d7c"), 1)
    nt.links.new(n.outputs["Fac"], r.inputs["Fac"])
    nt.links.new(r.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.92
    return m


def paper_lantern(centre, h=0.62):
    """A small glowing paper lantern hanging on its axis (Y up), wooden caps, a red tassel."""
    paper = emit_mat("lantern_paper", "#ffad4a", strength=2.2)
    paper.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (*srgb("#ffd08a"), 1)
    wood = pbr("lantern_wood", srgb("#5a3d27"), rough=0.7)
    rib = pbr("lantern_rib", srgb("#b5652f"), rough=0.8)
    tas = pbr("lantern_tassel", srgb("#c9443a"), rough=0.9)
    s = h / 1.44
    prof = [(0.34 * s, 0.72 * s), (0.52 * s, 0.6 * s), (0.62 * s, 0.3 * s), (0.64 * s, 0.0), (0.62 * s, -0.3 * s), (0.52 * s, -0.6 * s), (0.34 * s, -0.72 * s)]
    objs = [lathe("lbody", prof, seg=40, mat=paper, radial_fn=lambda rr, zz, phi: (rr * (1 + 0.035 * abs(math.sin(phi * 6))), zz))]
    for k in range(6):
        a = TAU * k / 6
        objs.append(tube(f"lrib{k}", [Vector((math.cos(a) * rr * 1.04, math.sin(a) * rr * 1.04, zz)) for rr, zz in prof], 0.008, rib, res=5))
    for z in (0.78 * s, -0.78 * s):
        objs.append(lathe("lcap", [(0.0, z + 0.05 * s), (0.3 * s, z + 0.05 * s), (0.36 * s, z), (0.3 * s, z - 0.05 * s), (0.0, z - 0.05 * s)], seg=28, mat=wood))
    for k in range(7):
        a = TAU * k / 7
        objs.append(tube(f"ltas{k}", [Vector((math.cos(a) * 0.035, math.sin(a) * 0.035, -0.84 * s)), Vector((math.cos(a) * 0.05, math.sin(a) * 0.05, -1.15 * s))], 0.009, tas, res=3))
    for o in objs:
        # Lathe axis (Z) → screen up (Y), then into place.
        o.data.transform(Matrix.Translation(centre) @ Matrix.Rotation(-math.pi / 2, 4, 'X'))
        o.data.update()
    return objs


def flower_head(at, r, col, rng, centre_mat):
    pm = felt_mat(f"wf_pet_{col}", col, fuzz=0.4)
    out = []
    for p in range(5):
        a = TAU * p / 5 + rng.uniform(0, 1)
        out.append(blob("wfp", (at[0] + math.cos(a) * r, at[1] + math.sin(a) * r, at[2]), (r, r * 0.55, r * 0.22), a, pm))
    out.append(uvsphere("wfc", 1.0, (10, 8), (at[0], at[1], at[2] + r * 0.15), (r * 0.45, r * 0.45, r * 0.3), mat=centre_mat))
    return out


def wayfinder(name="wayfinder"):
    """The menu's signpost: a post on a mossy floating islet, a lantern on a bracket, ivy."""
    scene()
    W = WAY
    rng = random.Random(17)
    before = set(bpy.data.objects)
    # ── The islet: a felt-grass cushion on a craggy rock root that narrows to a point. ──
    rk = stone_mat()
    grass = felt_mat("islet_grass", "#6f9c38", fuzz=1.0)
    grass2 = felt_mat("islet_grass2", "#8db44a", fuzz=1.0)
    mossm = felt_mat("islet_moss", "#5f8f32", fuzz=1.0)
    lobes = [((0.0, -0.36, 0.0), (1.52, 0.52, 0.98)), ((0.14, -0.86, 0.02), (1.14, 0.56, 0.8)), ((-0.1, -1.32, 0.04), (0.76, 0.52, 0.58)),
             ((0.08, -1.74, 0.0), (0.42, 0.42, 0.34)), ((-0.02, -2.08, 0.0), (0.16, 0.3, 0.14))]
    for i, (c, sc) in enumerate(lobes):
        displace(uvsphere(f"lobe{i}", 1.0, (32, 20), c, sc, mat=rk), 0.07 + 0.02 * (i < 2), 2.4, i * 3.1)
    # Moss on the ledges: little fuzzy clumps on the upward faces of the lobes.
    clumps = []
    for i, (c, sc) in enumerate(lobes[:4]):
        for k in range(26):
            a = rng.uniform(0.15 * math.pi, 0.85 * math.pi) if rng.random() < 0.5 else rng.uniform(-0.2, 0.2) + (0 if rng.random() < 0.5 else math.pi)
            x, z = math.cos(a) * sc[0] * 0.98, math.sin(a) * sc[2] * 0.98
            clumps.append(uvsphere("mc", rng.uniform(0.035, 0.07), (8, 6), (c[0] + x, c[1] + sc[1] * 0.25, c[2] + z), mat=mossm))
    if clumps:
        mc = join(clumps, "ledge_moss")
        add_fuzz(mc, count=3000, length=0.026)
    top = uvsphere("cushion", 1.0, (40, 14), (0, -0.04, 0), (1.62, 0.21, 1.0), mat=grass)
    displace(top, 0.025, 3.0, 2.0)
    add_fuzz(top, count=12000, length=0.035)
    # The rim: grass drooping over the edge in uneven tufts (front half: the back is hidden).
    for k in range(70):
        a = rng.uniform(-0.15, math.pi + 0.15)
        x, z = math.cos(a) * 1.58, math.sin(a) * 0.97
        out = Vector((math.cos(a), 0, math.sin(a) * 0.6)).normalized()
        L = rng.uniform(0.12, 0.3)
        for b in range(3):
            j = Vector((rng.uniform(-0.04, 0.04), 0, rng.uniform(-0.03, 0.03)))
            p0 = Vector((x, -0.06, z)) + j
            tube("rim", [p0, p0 + out * 0.08 + Vector((0, 0.02, 0)), p0 + out * 0.13 + Vector((0, -L * 0.6, 0)), p0 + out * 0.14 + Vector((0, -L, 0))], 0.02, grass if (k + b) % 3 else grass2, res=3, taper=(1.0, 0.25))
    # Grass tufts and flowers on top; a few pebbles and two little red mushrooms.
    blade = felt_mat("blade", "#7fae45", fuzz=0.3)
    for k in range(34):
        a, rr = rng.uniform(0, TAU), math.sqrt(rng.random()) * 0.95
        x, z = math.cos(a) * rr * 1.5, math.sin(a) * rr * 0.9
        if abs(x) < 0.32 and abs(z) < 0.3:
            continue
        for b in range(4):
            lean = rng.uniform(-0.35, 0.35)
            tube("bl", [Vector((x, 0.12, z)), Vector((x + lean * 0.08, 0.22 + rng.uniform(0, 0.08), z)), Vector((x + lean * 0.18, 0.3 + rng.uniform(0, 0.12), z + 0.02))], 0.012, blade, res=3, taper=(1.0, 0.2))
    centre = pbr("wf_centre", srgb("#f2c14e"), rough=0.7)
    for k in range(16):
        a, rr = rng.uniform(0, TAU), 0.35 + math.sqrt(rng.random()) * 0.6
        x, z = math.cos(a) * rr * 1.5, math.sin(a) * rr * 0.92
        flower_head((x, 0.28 + rng.uniform(0, 0.08), z), rng.uniform(0.045, 0.07), ["#ffffff", "#f7a8c4", "#ffd66b", "#c9a4f5"][k % 4], rng, centre)
    stone = pbr("pebble", srgb("#9a8c84"), rough=0.9)
    for k in range(5):
        a = rng.uniform(0, TAU)
        displace(uvsphere("peb", 1.0, (12, 8), (math.cos(a) * 1.1, 0.14, math.sin(a) * 0.62), (rng.uniform(0.08, 0.14), 0.06, 0.08), mat=stone), 0.01, 6, k)
    cap = pbr("mush_cap", srgb("#d8463a"), rough=0.6)
    stem = pbr("mush_stem", srgb("#f3e6cf"), rough=0.8)
    for k, (x, z, s) in enumerate([(-1.18, 0.42, 1.0), (-1.02, 0.6, 0.7)]):
        lathe(f"ms{k}", [(0.0, 0.0), (0.035 * s, 0.0), (0.03 * s, 0.14 * s), (0.0, 0.14 * s)], seg=12, mat=stem).data.transform(Matrix.Translation((x, 0.1, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'X'))
        lathe(f"mc{k}", [(0.0, 0.2 * s), (0.08 * s, 0.17 * s), (0.11 * s, 0.12 * s), (0.0, 0.12 * s)], seg=16, mat=cap).data.transform(Matrix.Translation((x, 0.1, z)) @ Matrix.Rotation(-math.pi / 2, 4, 'X'))
    # Roots and ivy hanging from under the rim.
    root = pbr("root", srgb("#6b4a2e"), rough=0.85)
    leaf = felt_mat("ivy", "#5f9136", fuzz=0.4)
    leaf2 = felt_mat("ivy2", "#7fae45", fuzz=0.4)
    for k in range(11):
        a = rng.uniform(0.1, math.pi - 0.1)
        x0, z0 = math.cos(a) * 1.2, math.sin(a) * 0.72
        y0 = -0.45 - rng.uniform(0, 0.5)
        L = rng.uniform(0.5, 1.3)
        pts = [Vector((x0 + math.sin(t * 5 + k) * 0.05, y0 - t * L, z0 + 0.06)) for t in [i / 6 for i in range(7)]]
        if k % 3:
            tube(f"root{k}", pts, 0.022, root, res=5, taper=(1.0, 0.15))
        else:
            tube(f"ivy{k}", pts, 0.01, root, res=4)
            for i, p in enumerate(pts[1:]):
                blob(f"iv{k}{i}", (p.x + (0.05 if i % 2 else -0.05), p.y, p.z + 0.03), (0.07, 0.045, 0.015), rng.uniform(0, 6), leaf if i % 2 else leaf2)
    # Tilt the islet toward the viewer so its grassy top shows.
    tilt = Matrix.Rotation(0.33, 4, 'X')
    for o in set(bpy.data.objects) - before:
        if o.type == 'MESH':
            o.data.transform(tilt)
            o.data.update()
    # ── The post, its cap, the bracket arm and the lantern. ──
    bk = bark_mat("post_bark")
    # Its grain runs up the post (the bark material streaks along X): swap the mappings' axes.
    for n in bk.node_tree.nodes:
        if n.bl_idname == "ShaderNodeMapping":
            sx, sy, sz = n.inputs["Scale"].default_value
            n.inputs["Scale"].default_value = (sy, sx, sz)
    # A little deeper and warmer than the HUD's logs: it stands in front of the bright sky.
    bsdf = bk.node_tree.nodes.get("Principled BSDF")
    lk = bsdf.inputs["Base Color"].links
    if lk:
        mul = node(bk.node_tree, "ShaderNodeMix")
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs["Factor"].default_value = 1.0
        mul.inputs[7].default_value = (*srgb("#c9a283"), 1)
        bk.node_tree.links.new(lk[0].from_socket, mul.inputs[6])
        bk.node_tree.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    hw = bark_mat("arm_bark")
    log_mesh("post", Vector((0, -0.25, 0)), Vector((0, 7.02, 0)), 0.23, bk, seed=5, seg=32, wobble=0.03)
    end_rings("post_rings", Vector((0, 7.025, 0)), Vector((0, 1, 0)), 0.23)
    # Two knots and a shallow carved notch, so the post reads as an old timber.
    for k, y in enumerate((2.9, 4.6)):
        displace(uvsphere(f"knot{k}", 1.0, (12, 8), (0.21 * (1 if k else -1), y, 0.08), (0.07, 0.1, 0.06), mat=bk), 0.01, 8, k)
    roof = pbr("cap_wood", srgb("#6b4429"), rough=0.8)
    capo = outline_prism("cap", [(-0.46, 0.0), (0.46, 0.0), (0.0, 0.4)], 0.62, roof, bevel=0.05, segs=3)
    capo.location = (0, 7.0, -0.31)
    uvsphere("finial", 0.08, (12, 8), (0, 7.44, 0.0), mat=roof)
    mt = []
    for k in range(40):
        t = rng.random()
        x = -0.44 + 0.88 * t
        y = 7.0 + 0.4 * (1 - abs(x) / 0.46)
        mt.append(uvsphere("cm", rng.uniform(0.03, 0.05), (8, 6), (x, y + 0.01, rng.uniform(-0.2, 0.26)), mat=mossm))
    cmoss = join(mt, "cap_moss")
    add_fuzz(cmoss, count=1500, length=0.022)
    log_mesh("arm", Vector((0.1, 6.62, 0)), Vector((1.86, 6.62, 0)), 0.085, hw, seed=7, seg=16, wobble=0.012)
    log_mesh("brace", Vector((0.15, 6.0, 0)), Vector((0.85, 6.6, 0)), 0.06, hw, seed=9, seg=12, wobble=0.01)
    rmat = rope_mat("arm_rope")
    lash("arm_lash", Vector((0.26, 6.62, 0)), Vector((1, 0, 0)), 0.085, rmat, turns=3, pitch=0.05, rope_r=0.02)
    iron = pbr("iron", srgb("#4a3b33"), rough=0.6, metal=0.6)
    # A hook and a short chain down to the lantern.
    hx = 1.72
    for i in range(4):
        cy = 6.5 - i * 0.07
        pts = [Vector((hx + math.cos(a) * 0.025 * (1 if i % 2 else 0.25), cy + math.sin(a) * 0.04, math.cos(a) * 0.025 * (0.25 if i % 2 else 1))) for a in [TAU * j / 12 for j in range(13)]]
        tube(f"link{i}", pts, 0.008, iron, res=3)
    paper_lantern(Vector((hx, 6.0, 0.0)))
    # Ivy climbing the post's foot.
    stemm = pbr("ivy_stem", srgb("#56602c"), rough=0.8)
    hel = [Vector((math.sin(t) * 0.27, 0.15 + t * 0.21, math.cos(t) * 0.25)) for t in [i * 0.35 for i in range(32)]]
    tube("ivy_stem", hel, 0.014, stemm, res=4)
    for i, p in enumerate(hel[1:]):
        if p.z < -0.05:
            continue
        for s in (-1, 1):
            blob(f"pl{i}{s}", (p.x + s * 0.07, p.y + 0.02, p.z + 0.05), (0.085, 0.055, 0.016), rng.uniform(0, 6), leaf if (i + (s > 0)) % 2 else leaf2)
    cam(W["x1"] - W["x0"], W["y1"] - W["y0"], W["k"], center=((W["x0"] + W["x1"]) / 2, (W["y0"] + W["y1"]) / 2))
    shoot(name, q=88)


def wayplank(name="wayplank", seed=1):
    """An arrow-shaped sign plank, pointing right (CSS mirrors it to point left): carved edges, a
    squared-off back end; 3.0 × 0.56 units, the tip the last 0.45."""
    scene()
    wm = carved_wood("wood", grain=1.1)
    L, H, tip = 3.0, 0.56, 0.45
    x0, x1 = -L / 2, L / 2
    out = [(x0 + 0.06, -H / 2), (x1 - tip, -H / 2), (x1 - 0.04, -0.035), (x1, 0.0), (x1 - 0.04, 0.035), (x1 - tip, H / 2), (x0 + 0.06, H / 2), (x0, H / 2 - 0.06), (x0 + 0.02, 0.05), (x0, -H / 2 + 0.06)]
    rngw = random.Random(seed)
    pts = []
    for (ax, ay), (bx, by) in zip(out, out[1:] + out[:1]):
        n = max(2, int(math.hypot(bx - ax, by - ay) / 0.05))
        for i in range(n):
            t = i / n
            pts.append((ax + (bx - ax) * t + rngw.uniform(-0.006, 0.006), ay + (by - ay) * t + rngw.uniform(-0.006, 0.006)))
    b = outline_prism("plank", pts, 0.2, wm, bevel=0.07, segs=5)
    b.data.update()
    # A carved line inset along the face (the sign-maker's groove), darker in the cut.
    cut = pbr("groove", srgb("#7a5234"), rough=0.9)
    ins = [(x0 + 0.17, -H / 2 + 0.11), (x1 - tip - 0.02, -H / 2 + 0.11), (x1 - 0.17, 0.0), (x1 - tip - 0.02, H / 2 - 0.11), (x0 + 0.17, H / 2 - 0.11)]
    # Many points per side, so the curve follows the straight cuts (no overshoot at the corners).
    gp = []
    for (ax, ay), (bx, by) in zip(ins, ins[1:] + ins[:1]):
        n = max(2, int(math.hypot(bx - ax, by - ay) / 0.03))
        gp += [Vector((ax + (bx - ax) * i / n, ay + (by - ay) * i / n, 0.205)) for i in range(n)]
    tube("groove", gp + gp[:1], 0.012, cut, res=1)
    for v in b.data.vertices:
        if v.co.z > 0.1:
            v.co.z += noise.noise(Vector((v.co.x * 0.8, v.co.y * 3.0, seed))) * 0.02
    b.data.update()
    shade_smooth(b)
    tilt = 0.38
    edge = 0.2 * math.sin(tilt)
    hh = H * math.cos(tilt) + edge
    U.ortho_cam(L + 0.14, hh + 0.14, res=(int(round((L + 0.14) * 200)), int(round((hh + 0.14) * 200))), center=(0, edge / (2 * math.cos(tilt))), tilt=tilt)
    shoot(name, q=88)


def paint_mat(name, hexcol, seed=1):
    """Sign paint on wood: the colour with brush streaks along the plank, worn through to the
    wood along the bevelled edges in patches (object-space masks; the plank is 3.0 × 0.56)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    tc = node(nt, "ShaderNodeTexCoord")
    sep = node(nt, "ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    # Brush streaks: noise stretched along X.
    mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (0.6, 9.0, 1.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    st = node(nt, "ShaderNodeTexNoise")
    st.inputs["Scale"].default_value = 3.0
    st.inputs["Detail"].default_value = 6.0
    nt.links.new(mp.outputs["Vector"], st.inputs["Vector"])
    paint = node(nt, "ShaderNodeValToRGB")
    c = srgb(hexcol)
    paint.color_ramp.elements[0].color = (c[0] * 0.86, c[1] * 0.86, c[2] * 0.86, 1)
    paint.color_ramp.elements[1].color = (*c, 1)
    nt.links.new(st.outputs["Fac"], paint.inputs["Fac"])
    # The wood underneath.
    wn = node(nt, "ShaderNodeTexNoise")
    wn.inputs["Scale"].default_value = 2.0
    wn.inputs["Detail"].default_value = 10.0
    mp2 = node(nt, "ShaderNodeMapping")
    mp2.inputs["Scale"].default_value = (0.08, 3.0, 1.0)
    nt.links.new(tc.outputs["Object"], mp2.inputs["Vector"])
    nt.links.new(mp2.outputs["Vector"], wn.inputs["Vector"])
    wood = node(nt, "ShaderNodeValToRGB")
    wood.color_ramp.elements[0].color = (*srgb("#a86a3a"), 1)
    wood.color_ramp.elements[1].color = (*srgb("#e2b27a"), 1)
    nt.links.new(wn.outputs["Fac"], wood.inputs["Fac"])
    # Wear: near the long edges (|y| → 0.28) and on the top of the bevel (z), patchy.
    ay = node(nt, "ShaderNodeMath", operation='ABSOLUTE')
    nt.links.new(sep.outputs["Y"], ay.inputs[0])
    edge = node(nt, "ShaderNodeMapRange")
    edge.inputs["From Min"].default_value = 0.2
    edge.inputs["From Max"].default_value = 0.27
    nt.links.new(ay.outputs[0], edge.inputs["Value"])
    pn = node(nt, "ShaderNodeTexNoise")
    pn.inputs["Scale"].default_value = 7.0
    pn.noise_dimensions = '4D'
    pn.inputs["W"].default_value = seed
    nt.links.new(tc.outputs["Object"], pn.inputs["Vector"])
    patch = node(nt, "ShaderNodeMapRange")
    patch.inputs["From Min"].default_value = 0.5
    patch.inputs["From Max"].default_value = 0.64
    nt.links.new(pn.outputs["Fac"], patch.inputs["Value"])
    wear = node(nt, "ShaderNodeMath", operation='MULTIPLY')
    nt.links.new(edge.outputs["Result"], wear.inputs[0])
    nt.links.new(patch.outputs["Result"], wear.inputs[1])
    mix = node(nt, "ShaderNodeMix")
    mix.data_type = 'RGBA'
    nt.links.new(wear.outputs[0], mix.inputs["Factor"])
    nt.links.new(paint.outputs["Color"], mix.inputs[6])
    nt.links.new(wood.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.58
    return m


def wayplank_paint(name, hexcol, seed=1):
    """wayplank, painted (the menu's planks): the colour of its item, a cream inlay line."""
    scene()
    pm = paint_mat("paint", hexcol, seed)
    L, H, tip = 3.0, 0.56, 0.45
    x0, x1 = -L / 2, L / 2
    out = [(x0 + 0.06, -H / 2), (x1 - tip, -H / 2), (x1 - 0.04, -0.035), (x1, 0.0), (x1 - 0.04, 0.035), (x1 - tip, H / 2), (x0 + 0.06, H / 2), (x0, H / 2 - 0.06), (x0 + 0.02, 0.05), (x0, -H / 2 + 0.06)]
    rngw = random.Random(seed)
    pts = []
    for (ax, ay), (bx, by) in zip(out, out[1:] + out[:1]):
        n = max(2, int(math.hypot(bx - ax, by - ay) / 0.05))
        for i in range(n):
            t = i / n
            pts.append((ax + (bx - ax) * t + rngw.uniform(-0.006, 0.006), ay + (by - ay) * t + rngw.uniform(-0.006, 0.006)))
    b = outline_prism("plank", pts, 0.2, pm, bevel=0.07, segs=5)
    b.data.update()
    for v in b.data.vertices:
        if v.co.z > 0.1:
            v.co.z += noise.noise(Vector((v.co.x * 0.8, v.co.y * 3.0, seed))) * 0.02
    b.data.update()
    shade_smooth(b)
    cream = pbr("inlay", srgb("#fff3d6"), rough=0.5)
    ins = [(x0 + 0.17, -H / 2 + 0.11), (x1 - tip - 0.02, -H / 2 + 0.11), (x1 - 0.17, 0.0), (x1 - tip - 0.02, H / 2 - 0.11), (x0 + 0.17, H / 2 - 0.11)]
    gp = []
    for (ax, ay), (bx, by) in zip(ins, ins[1:] + ins[:1]):
        n = max(2, int(math.hypot(bx - ax, by - ay) / 0.03))
        gp += [Vector((ax + (bx - ax) * i / n, ay + (by - ay) * i / n, 0.205)) for i in range(n)]
    tube("inlay", gp + gp[:1], 0.011, cream, res=1)
    tilt = 0.38
    edge = 0.2 * math.sin(tilt)
    hh = H * math.cos(tilt) + edge
    U.ortho_cam(L + 0.14, hh + 0.14, res=(int(round((L + 0.14) * 200)), int(round((hh + 0.14) * 200))), center=(0, edge / (2 * math.cos(tilt))), tilt=tilt)
    shoot(name, q=88)


def waylash(name="waylash"):
    """Rope wound round a plank where it crosses the post: three tight turns and a crossing."""
    scene()
    rm = rope_mat()
    # Three turns, each slanting across the plank's face (a helix), bulging toward the viewer.
    for k, x in enumerate((-0.085, 0.0, 0.085)):
        pts = [Vector((x + 0.1 * math.sin(a), math.sin(a) * 0.37, 0.05 + max(0.0, math.cos(a)) * 0.12)) for a in [-math.pi / 2 + math.pi * j / 16 for j in range(17)]]
        tube(f"turn{k}", pts, 0.036, rm, res=6)
    # The rope's end tucked under, with a frayed tail.
    tube("tail", [Vector((0.13, -0.3, 0.12)), Vector((0.18, -0.42, 0.1)), Vector((0.2, -0.5, 0.06))], 0.024, rm, res=4, taper=(1.0, 0.3))
    U.ortho_cam(0.6, 1.1, res=(120, 220), center=(0.02, -0.03), tilt=0.25)
    shoot(name, q=90, trim=True)


def main():
    jobs = []
    for c, hx in PAL.items():
        jobs.append((f"disc_{c}", lambda c=c, hx=hx: disc(f"disc_{c}", hx)))
    jobs.append(("ring_gold", ring_gold))
    for c in ("cream", "peach", "pink", "lilac", "sky", "slate", "sage", "moss", "butter", "stone", "gold", "rose", "coral", "teal"):
        jobs.append((f"pill_{c}", lambda c=c: pill(f"pill_{c}", PAL[c])))
    for c in ("stone", "moss", "sky", "pink", "lilac", "butter", "teal", "coral", "peach"):
        jobs.append((f"tab_{c}", lambda c=c: tab(f"tab_{c}", PAL[c] if c != "stone" else "#e3d1b6")))
    jobs += [
        ("panel", panel),
        ("beam", beam),
        ("perch", perch),
        ("rope", rope_tile),
        ("knot", knot),
        ("eyelet", eyelet),
        ("tag", tag),
        ("keycap", keycap),
        ("knob", knob),
        ("shelf", lambda: board("shelf", 10.0, 1.8, seed=2, depth=0.36)),
        ("sign", lambda: board("sign", 5.0, 1.7, seed=5)),
        ("plank", lambda: board("plank", 3.2, 1.0, seed=11, depth=0.26)),
        ("frame", frame),
        ("banner", banner),
        ("branch", branch),
        ("lantern", lantern),
        ("bloom", bloom),
        ("sprig", sprig),
        ("books", books),
        ("wayfinder", wayfinder),
        ("wayplank", lambda: wayplank("wayplank", 1)),
        ("wayplank_b", lambda: wayplank("wayplank_b", 7)),
        ("waylash", waylash),
    ]
    for i, c in enumerate(("moss", "sky", "lilac", "butter", "pink", "teal", "coral", "cream", "stone")):
        jobs.append((f"wayplank_{c}", lambda c=c, i=i: wayplank_paint(f"wayplank_{c}", PAL[c], i + 1)))
    for name, fn in jobs:
        if wanted(name):
            print("BUILD", name, flush=True)
            fn()


main()
