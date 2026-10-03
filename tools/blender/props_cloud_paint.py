"""Shared helpers for the Cloud Sea kit's art pass (props_cloud_temple.py, props_cloud_garden.py,
props_cloud_sky.py, all built by props_cloud.py into assets/cloud.glb).

Paint: the new parts are coloured from the logo's palette (PAL) without a material per colour.
Model with M["p_<colour>"] (solid paint) and M["s_<colour>"] (silk: thin, double-sided cloth);
`finish()` bakes AO, then folds every p_* into one white `paint` material and every s_* into one
white `silk` material, with the colour baked into COLOR_0 (per face corner, so stripes stay crisp).
A whole multicoloured balloon is then one draw call, and every flag in a level shares one shader.

Silk flutters in the game (world/livingMaterials.ts): give each cloth piece a FLUTTER weight per
vertex (0 where it's tied on, 1 at the free edge) with `silk_sheet(..., weight=)` or `flutter()`;
it's exported as 1 - alpha of COLOR_0. Everything else has alpha 1 (still).

Water: M["water"] (material `fountain_water`) surfaces flow and ripple in the game (swapped by name).
Glow: M["glow_warm"] is a warm lantern glow (emissive, no AO), M["rune"] the violet-blue rune glow.
Gold: M["gold"] is the gold trim (metallic, so it keeps a material of its own).

Marker empties (`hub()`) are exported with the kit; their names must end in `_hub`.
"""
import math
import bpy
import bmesh
from mathutils import Vector

P = None          # the props_cloud module (set by props_cloud.py)
HUBS = {}

# The logo's colours (sRGB): saturated leaf green, violet-magenta, indigo, sky blue, gold, against
# white marble. Never dusty.
PAL = {
    "magenta": "#e2349c",
    "rose": "#ff74b6",
    "pink": "#ffa8d0",
    "violet": "#8f50ea",
    "lilac": "#b88cff",
    "indigo": "#4a4ed6",
    "sky": "#36a2f6",
    "cyan": "#2fd2dc",
    "teal": "#1fae9e",
    "leaf": "#56c03a",
    "moss": "#2f8c36",
    "lime": "#a6dc3a",
    "gold": "#ffc228",
    "orange": "#ff8a26",
    "coral": "#ff5c4c",
    "peach": "#ffb070",
    "cream": "#fff0d4",
    "white": "#fdfaf4",
    "marble": "#f4eee4",
    "terracotta": "#e0703e",
    "wicker": "#cf8e48",
    "wood": "#a86c38",
    "wood_dark": "#6c4224",
    "ink": "#4a2818",
}
FAMILY = {"p_": "paint", "s_": "silk"}


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def add_materials(M):
    """The art pass's materials: paint / silk carriers per colour, gold, warm glow, water."""
    pbr = P.pbr
    M["paint"] = pbr("paint", (1.0, 1.0, 1.0), rough=0.82)
    silk = pbr("silk", (1.0, 1.0, 1.0), rough=0.72)
    silk.use_backface_culling = False      # exported doubleSided: thin cloth shows both faces
    M["silk"] = silk
    for k, h in PAL.items():
        M["p_" + k] = pbr("p_" + k, srgb(h), rough=0.82)
        s = pbr("s_" + k, srgb(h), rough=0.72)
        s.use_backface_culling = False
        M["s_" + k] = s
    M["gold"] = pbr("gold", srgb("#f7b52c"), rough=0.3, metal=0.6)
    M["glow_warm"] = pbr("glow_warm", srgb("#ffd27a"), rough=0.5, emissive=srgb("#ffb444"))
    M["water"] = pbr("fountain_water", srgb("#3cb4f2"), rough=0.08)
    return M


def hub(name, loc):
    assert name.endswith("_hub"), name
    HUBS[name] = Vector(loc)


def hub_objects():
    out = []
    for name, loc in HUBS.items():
        e = bpy.data.objects.new(name, None)
        e.location = loc
        P.link(e)
        out.append(e)
        print("HUB", name, "glTF %.3f %.3f %.3f" % (loc.x, loc.z, -loc.y))
    return out


# ---------------------------------------------------------------- flutter
def flutter(ob, fn):
    """FLUTTER weight per vertex: fn(co: Vector) -> 0 (tied on) … 1 (free edge)."""
    me = ob.data
    a = me.attributes.get("FLUTTER") or me.attributes.new("FLUTTER", 'FLOAT', 'POINT')
    for v in me.vertices:
        a.data[v.index].value = max(0.0, min(1.0, fn(v.co)))
    return ob


def silk_sheet(name, S, nu, nv, mat, weight=lambda u, v: u):
    """A single-sided cloth sheet from S(u, v) (u, v in 0..1) with FLUTTER = weight(u, v).
    Use a silk material (double-sided in the game); don't solidify it (it flutters along its normal)."""
    bm = bmesh.new()
    g = [[bm.verts.new(S(i / nu, j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
    w = [weight(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    ob = P.bm_obj(bm, name, mat)
    me = ob.data
    a = me.attributes.new("FLUTTER", 'FLOAT', 'POINT')
    for k, x in enumerate(w):
        a.data[k].value = max(0.0, min(1.0, x))
    return ob


def tri_sheet(name, a, b, c, mat, weight, n=3):
    """A triangular pennant a-b-c (a, b on the string, c the tip), single-sided, subdivided n times
    along its length; weight(t) with t = 0 at the string … 1 at the tip."""
    a, b, c = Vector(a), Vector(b), Vector(c)

    def S(u, v):
        top = a.lerp(b, v)
        return top.lerp(c, u)
    return silk_sheet(name, S, n, 1, mat, weight=lambda u, v: weight(u))


# ---------------------------------------------------------------- finish
def finish(ob, **kw):
    """props_cloud.finish (AO into COLOR_0), then fold paint and silk colours into COLOR_0."""
    P.finish(ob, **kw)
    return collapse(ob)


def collapse(ob):
    me = ob.data
    pc = me.color_attributes.get("COLOR_0")
    n = len(me.vertices)
    ao = [tuple(pc.data[i].color) for i in range(n)] if pc else [(1.0, 1.0, 1.0, 1.0)] * n
    fl = me.attributes.get("FLUTTER")
    w = [d.value for d in fl.data] if fl else None
    mats = list(me.materials)
    targets, remap, cols = [], [], []
    for m in mats:
        name = m.name if m else ""
        fam = FAMILY.get(name[:2])
        if fam and name[2:] in PAL:
            t = bpy.data.materials[fam]
            c = srgb(PAL[name[2:]])
        else:
            t, c = m, (1.0, 1.0, 1.0)
        if t not in targets:
            targets.append(t)
        remap.append(targets.index(t))
        cols.append(c)
    if pc:
        me.color_attributes.remove(pc)
    cc = me.color_attributes.new("COLOR_0", 'FLOAT_COLOR', 'CORNER')
    loops = me.loops
    new_index = []
    for p in me.polygons:
        mi = p.material_index if mats else 0
        c = cols[mi] if cols else (1.0, 1.0, 1.0)
        for li in p.loop_indices:
            v = loops[li].vertex_index
            g = ao[v]
            alpha = 1.0 - w[v] if w else 1.0
            cc.data[li].color = (g[0] * c[0], g[1] * c[1], g[2] * c[2], alpha)
        new_index.append(remap[mi] if mats else 0)
    # (clearing the slots resets the faces' indices: set them after)
    me.materials.clear()
    for t in targets:
        me.materials.append(t)
    me.polygons.foreach_set("material_index", new_index)
    me.update()
    me.color_attributes.active_color = cc
    me.color_attributes.render_color_index = me.color_attributes.find("COLOR_0")
    if fl:
        me.attributes.remove(fl)
    return ob


# ---------------------------------------------------------------- little helpers the art modules share
def ring_of(n, r, z=0.0, a0=0.0):
    return [Vector((math.cos(a0 + 2 * math.pi * k / n) * r, math.sin(a0 + 2 * math.pi * k / n) * r, z)) for k in range(n)]
