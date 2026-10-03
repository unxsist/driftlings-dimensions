"""The Mushroom Forest come alive (built by props_mushroom.py into assets/mushroom.glb): new giants in the
logo's colours, and the forest floor's life.

Every part here is drawn with just three materials, so a whole island of them costs three draw calls:
  vfelt   white felt; COLOR_0.rgb is the colour (with baked occlusion)
  vsoft   felt that glows softly in its own colour, like the old caps (giant caps, toadstools, spots)
  vglow   glows in its own colour: the game reads COLOR_0.rgb as the emissive colour, and breathes it
COLOR_0.a is the sway weight, inverted: 1 = still, lower = sways more (lantern bottoms, moss strands, chimes,
flower heads). The game moves those vertices in its vertex shader (world/kitLife.ts), so swaying parts still
merge into the static batches.

  toadstool_indigo   ~5.6 tall: a deep indigo cap with glowing gold spots and gills, a lilac skirt, amber
                     shelf fungi up the stem, little toadstools at its foot
  toadstool_amber    ~4.6 tall: an orange toadstool and its leaning gold sibling, cream spots, peach glow
  toadstool_trio     ~4.2 tall: three bell caps (violet, sky blue, hot pink) on slender stems from one mound
  parasol_mushroom   ~5.2 tall: a leaf-green parasol with darker scales and a cyan-glowing underside
  shelf_trunk        ~2.2 tall: a broken mossy trunk with shelf fungi climbing round it
  puffballs          ~0.5 tall: a cluster of puffballs, one breathing out golden spores
  coral_fungi        ~0.9 tall: glowing coral fungus in cyan, magenta and gold
  fairy_ring         ~2.8 across: a ring of tiny glowing toadstools and lit pebbles (flat: stand it anywhere)
  mossy_log          ~2.4 long: a fallen hollow log under thick moss, glowing caps along it
  moss_curtain       ~2.8 tall: a gnarled root arch with glowing moss strands hanging (they sway)
  glow_flowers       ~0.9 tall: bellflowers, trumpets and star flowers glowing violet, sky and gold (sway)
  glow_vines         ~1.6 tall: a mossy stone and an old stake, vines curling up it with glowing buds
  cap_cluster        ~0.9 tall: six little toadstools in every colour from one moss mound
  frog, frog_sac     ~0.4: a chubby green felt frog; its glowing throat (the game puffs it), same pivot
  snail              ~0.35: a lilac snail with a magenta spiral shell striped in gold light (the game creeps it)
  moth_body, moth_wing  a fluffy moth and one glowing wing (its right; the game mirrors it and flaps)
Pivots at the base centre on the ground, fronts face -Y (glTF +Z).
"""
import math
import random
import bmesh
import bpy
from mathutils import Vector, Matrix, noise

TAU = 2 * math.pi
P = None  # props_mushroom, set by register()

# ---------------------------------------------------------------- tinted materials
SPECS = {}      # temporary material name -> (linear rgb, glow: False, "soft" or True)
_BY_KEY = {}
TARGET = {False: "vfelt", "soft": "vsoft", True: "vglow"}


def tm(hexc, glow=False):
    """A temporary per-colour material (glow: False, "soft" or True); finish_t() bakes it into COLOR_0 and
    swaps in vfelt / vsoft / vglow."""
    key = (hexc.lower(), glow)
    if key in _BY_KEY:
        return _BY_KEY[key]
    name = f"_t{len(SPECS)}"
    rgb = P.srgb(hexc)
    m = P.pbr(name, rgb, rough=0.8, emissive=rgb if glow else None)
    SPECS[name] = (rgb, glow)
    _BY_KEY[key] = m
    return m


def materials(M):
    M["vfelt"] = P.pbr("vfelt", (1.0, 1.0, 1.0), rough=0.82)
    M["vsoft"] = P.pbr("vsoft", (1.0, 1.0, 1.0), rough=0.7, emissive=(0.3, 0.3, 0.3))
    M["vglow"] = P.pbr("vglow", (1.0, 1.0, 1.0), rough=0.5, emissive=(1.0, 1.0, 1.0))


def set_sway(ob, fn):
    """Per-vertex sway weight (0 still … 1 sways most): fn(co) -> weight. Kept through join()."""
    me = ob.data
    at = me.attributes.get("SW") or me.attributes.new("SW", 'FLOAT', 'POINT')
    for v in me.vertices:
        at.data[v.index].value = max(0.0, min(1.0, fn(v.co)))
    return ob


def hang(ob, z_top, L, amt=1.0):
    """Things hanging from z_top sway more the lower they reach (full sway L below)."""
    return set_sway(ob, lambda c: (z_top - c.z) / L * amt)


def rise(ob, z0, L, amt=1.0):
    """Things standing up from z0 sway more the higher they reach."""
    return set_sway(ob, lambda c: (c.z - z0) / L * amt)


def split_seams(ob):
    """Cut the mesh where two tints meet, so colours stay crisp."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    names = [m.name if m else "" for m in me.materials]
    seams = [e for e in bm.edges if len(e.link_faces) == 2 and names[e.link_faces[0].material_index] != names[e.link_faces[1].material_index]]
    if seams:
        bmesh.ops.split_edges(bm, edges=seams)
    bm.to_mesh(me)
    bm.free()


def finish_t(ob, dist=0.3, strength=0.65, rays=22, ground=True, lift=1.0):
    """Bake occlusion and the temporary tints into COLOR_0 (rgb = tint × AO, glow unshaded; a = 1 − sway),
    then draw it all with vfelt and vglow."""
    split_seams(ob)
    me = ob.data
    others = []
    if ground:
        g = P.mesh_object("_gp", bpy.data.meshes.new("_gp"))
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=2, y_segments=2, size=30)
        bm.to_mesh(g.data)
        bm.free()
        others = [g]
    ao = P.blur_values(me, P.bake_ao(ob, rays=rays, dist=dist, strength=strength, others=others), 2)
    for o in others:
        bpy.data.objects.remove(o)
    names = [m.name if m else "" for m in me.materials]
    vmat = [None] * len(me.vertices)
    for p in me.polygons:
        for vi in p.vertices:
            vmat[vi] = names[p.material_index]
    sw = me.attributes.get("SW")
    sway = [d.value for d in sw.data] if sw else [0.0] * len(me.vertices)

    def col(i, co, n):
        spec = SPECS.get(vmat[i] or "")
        a = 1.0 - sway[i]
        if spec is None:
            k = min(1.0, ao[i] * lift)
            return (k, k, k, a)
        rgb, glow = spec
        k = 1.0 if glow is True else min(1.0, ao[i] * lift)
        return (rgb[0] * k, rgb[1] * k, rgb[2] * k, a)
    P.set_point_colors(ob, col)
    if sw:
        me.attributes.remove(me.attributes["SW"])
    # swap the temporary tints for the two shared materials
    M = P.MATS
    keep = []
    for m in me.materials:
        if m and m.name in SPECS:
            m = M[TARGET[SPECS[m.name][1]]]
        if m not in keep:
            keep.append(m)
    remap = []
    for m in me.materials:
        if m and m.name in SPECS:
            m = M[TARGET[SPECS[m.name][1]]]
        remap.append(keep.index(m))
    idx = [remap[p.material_index] for p in me.polygons]
    me.materials.clear()  # (this resets every face's slot: set them again after)
    for m in keep:
        me.materials.append(m)
    for p, i in zip(me.polygons, idx):
        p.material_index = i
    return ob


def preview_glow():
    """Previews: vglow and vsoft emit their vertex colour (the game does the same)."""
    for name, k in (("vglow", 2.4), ("vsoft", 0.45)):
        m = bpy.data.materials.get(name)
        if not m or not m.use_nodes:
            continue
        nt = m.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        ca = nt.nodes.new("ShaderNodeVertexColor")
        ca.layer_name = "COLOR_0"
        nt.links.new(ca.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = k


# ---------------------------------------------------------------- shared shapes
def blob(name, loc, size, hexc, glow=False, seg=(10, 6), lumpy=0.0, seed=0, rot=None):
    return P.blob(name, loc, size, tm(hexc, glow), seg=seg, lumpy=lumpy, seed=seed, rot=rot)


def toadstool(name, h, cr, cap, gill, stem="#f4e6d4", spots=None, lean=(0.0, 0.0), seed=0, seg=10, cap_glow="soft", n_spots=3):
    """A little toadstool with a glowing underside: cap colour, gill glow colour, spot colour (hex)."""
    sp = (n_spots, tm(spots, True if spots in GLOW_SPOTS else "soft")) if spots else None
    return P.small_mushroom(name, h, cr, tm(cap, cap_glow), tm(gill, True), tm(stem), lean=lean, seg=seg, spots=sp, seed=seed)


GLOW_SPOTS = {"#ffd24a", "#ffe07a", "#7af5ff", "#ff9ae8"}


def bracket_t(name, R, top, under, seed=0, seg=14):
    """A shelf fungus (axis +Z, centre at the origin): a lobed half-disc, rippled top, glowing rim and underside."""
    rnd = random.Random(seed)
    prof = [(0, 0.36), (0.36, 0.33), (0.66, 0.24), (0.87, 0.13), (1.0, 0.02), (0.95, -0.08), (0, -0.06)]
    ph = rnd.uniform(0, TAU)

    def rf(i, r, z, phi):
        lobe = 1 + 0.08 * math.sin(3 * phi + ph) + 0.04 * math.sin(7 * phi + ph * 2)
        ridge = 0.03 * math.sin(r * 14 + ph) if 1 <= i <= 3 else 0.0
        return r * R * lobe, (z + ridge) * R
    return P.lathe_m(name, prof, seg, [tm(top, "soft"), tm(under, True)], band=[0, 0, 0, 1, 1, 1], radial_fn=rf)


def stick_bracket(b, hit, d, R, tilt=-0.12):
    """Set a bracket on a surface point `hit` facing outward `d` (squashed into a half-disc, lip up)."""
    side = Vector((0, 0, 1)).cross(d).normalized()
    Mx = Matrix(((d.x, side.x, 0, 0), (d.y, side.y, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    S = Mx @ Matrix.Diagonal((0.85, 1.0, 1.0, 1.0)) @ Mx.inverted()
    b.data.transform(Matrix.Translation(hit - d * R * 0.2) @ Matrix.Rotation(tilt, 4, side) @ S)
    return b


def gnarl(name, els, hexc, res=0.05, voxel=0.045, iters=3, faces=1200):
    """A soft organic shell from metaball elements (stems, trunks, roots, mounds)."""
    ob = P.mesh_object(name, P.metaball_mesh(name, els, resolution=res))
    ob = P.soften(ob, voxel=voxel, smooth_iters=iters, target_faces=faces)
    ob.data.materials.append(tm(hexc))
    return ob


def ground_clip(ob, z=0.0):
    for v in ob.data.vertices:
        if v.co.z < z:
            v.co.z = z
    return ob


def moss_mound(name, r, h, hexc="#3fae4a", seed=0, seg=(12, 6)):
    return blob(name, (0, 0, h * 0.15), (r, r * 0.9, h), hexc, seg=seg, lumpy=0.3, seed=seed)


def big_cap(name, prof, cap, under, capR, seg=48, seed=0, wob=1.0, rim_glow_from=None):
    """A giant cap from a profile [(r, z)…] (top first, underside last): wobbly lobes, pleated gills.
    The bands from `rim_glow_from` on glow in `under`."""
    n = len(prof)
    gl = rim_glow_from if rim_glow_from is not None else n - 5
    band = [0 if i < gl else 1 for i in range(n - 1)]
    rnd = random.Random(seed)
    p1, p2 = rnd.uniform(0, TAU), rnd.uniform(0, TAU)

    def rf(i, r, z, phi):
        k = 1 + wob * (0.045 * math.sin(3 * phi + p1) + 0.03 * math.sin(5 * phi + p2) + 0.012 * math.sin(9 * phi)) * (r / capR) ** 2
        zz = z + wob * (r / capR) ** 2.5 * (0.16 * math.sin(2 * phi + p1) + 0.08 * math.sin(3 * phi + p2))
        zz += noise.noise(Vector((math.cos(phi) * r, math.sin(phi) * r, z + seed)) * 0.8) * 0.05 * (r / capR)
        if i >= n - 4 and i < n - 1:
            zz += 0.05 * capR / 2.8 * math.cos(phi * 28)
        return r * k, zz
    return P.lathe_m(name, prof, seg, [tm(cap, "soft"), tm(under, True)], band=band, radial_fn=rf)


def drips(name, cap_ob, centre, R, n, hexc, seed, z_from):
    """Little glowing drops hanging under a cap's lip."""
    rnd = random.Random(seed)
    cb = P.bvh_of(cap_ob)
    out = []
    for k in range(n):
        a = TAU * k / n + rnd.uniform(-0.25, 0.25)
        d = Vector((math.cos(a), math.sin(a), 0))
        hit = cb.ray_cast(Vector(centre) + d * R + Vector((0, 0, z_from)), Vector((0, 0, 1)))
        if hit[0] is None:
            continue
        L = rnd.uniform(0.1, 0.26) * R / 2.6
        o = blob(f"{name}{k}", hit[0] - Vector((0, 0, L * 0.55)), (0.05 * R / 2.6 + 0.02, 0.05 * R / 2.6 + 0.02, L * 0.7), hexc, True, seg=(6, 4))
        hang(o, hit[0].z, 1.4, 0.35)
        out.append(o)
    return out


def skirt(name, z, r0, r1, drop, hexc, rim, seg=28, seed=0):
    """A frilly ring (annulus) round a stem, drooping to a glowing scalloped edge."""
    prof = [(r0 * 0.96, z + 0.02), (r0 + (r1 - r0) * 0.4, z - drop * 0.15), (r1, z - drop), (r1 * 0.97, z - drop - 0.05),
            (r0 + (r1 - r0) * 0.4, z - drop * 0.25 - 0.06), (r0 * 0.96, z - 0.08)]

    def rf(i, r, zz, phi):
        f = 0.5 + 0.5 * math.cos(phi * 11 + seed)
        return r * (1 + 0.05 * f * (i in (2, 3))), zz - (0.07 * f if i in (2, 3) else 0)
    return P.lathe_m(name, prof, seg, [tm(hexc), tm(rim, True)], band=[0, 0, 1, 1, 0], radial_fn=rf)


def stem_els(spine, radii, roots=6, root_len=(1.4, 2.0), seed=0, root_r=0.3, clear=None):
    """Metaball elements for a giant stem flaring into roots (clear: a compass angle kept free for a door)."""
    rnd = random.Random(seed)
    els = P.T.chain(spine, radii)
    els.append(P.T.ell((0, 0, 0.2), radii[0] * 1.15, radii[0] * 1.1, 0.5))
    for i in range(roots):
        a = TAU * i / roots + rnd.uniform(-0.25, 0.25)
        if clear is not None and abs(math.atan2(math.sin(a - clear), math.cos(a - clear))) < 0.45:
            a += 0.55
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0)) * rnd.uniform(-0.3, 0.3)
        L = rnd.uniform(*root_len)
        p0 = d * radii[0] * 0.5 + Vector((0, 0, radii[0] * 1.1))
        p1 = d * (L * 0.55) + side + Vector((0, 0, 0.25))
        p2 = d * L + side * 1.6 + Vector((0, 0, -0.06))
        els += P.T.chain([p0, p1, p2], [root_r, root_r * 0.65, root_r * 0.3])
    return els


def fibres(ob, depth=0.06, freq=9, top=4.5):
    """Vertical grooves and fibres on a stem."""
    for v in ob.data.vertices:
        c = v.co
        tw = math.atan2(c.y, c.x) * freq + c.z * 0.9 + noise.noise(c * 0.9) * 2.5
        g = (0.5 + 0.5 * math.sin(tw)) ** 1.5
        v.co -= v.normal * depth * g * P.smoothstep(0.15, 0.9, c.z) * (1 - P.smoothstep(top - 0.4, top, c.z))
        v.co += v.normal * noise.noise(c * 1.6) * depth * 0.6
    return ground_clip(ob)


# ---------------------------------------------------------------- giants
def toadstool_indigo(M):
    rnd = random.Random(101)
    spine = [(0, 0, -0.3), (0.1, 0.05, 1.2), (-0.08, 0.1, 2.4), (0.06, 0.02, 3.5), (0.2, -0.02, 4.4), (0.26, 0.0, 4.9)]
    stem = gnarl("ti_stem", stem_els(spine, [1.0, 0.72, 0.6, 0.58, 0.62, 0.72], roots=7, seed=3), "#ece0fa", res=0.06, voxel=0.05, iters=4, faces=1700)
    fibres(stem, 0.07, 10, 4.7)
    parts = [stem]
    parts.append(skirt("ti_skirt", 3.75, 0.62, 1.05, 0.38, "#cdb8f4", "#ffd24a", seg=30, seed=1))
    cx = Vector((0.26, 0.0, 0.0))
    capR = 3.05
    prof = [(0, 6.0), (0.6, 5.97), (1.2, 5.86), (1.75, 5.66), (2.25, 5.38), (2.65, 5.04), (2.92, 4.72), (3.05, 4.5),
            (3.04, 4.36), (2.9, 4.28), (2.6, 4.3), (2.1, 4.42), (1.4, 4.6), (0.6, 4.74), (0, 4.78)]
    cap = big_cap("ti_cap", prof, "#3a2fb4", "#ffc23a", capR, seg=56, seed=5, rim_glow_from=8)
    cap.data.transform(Matrix.Translation(cx) @ Matrix.Rotation(math.radians(3), 4, 'X'))
    parts.append(cap)
    parts += P.scatter_spots(cap, "ti_spot", 17, (0.13, 0.33), tm("#ffd24a", True), 7, 4.9, cx + Vector((0, 0, 4.5)), seg=(12, 3))
    parts += drips("ti_drip", cap, cx, 2.85, 8, "#ffd24a", 4, 3.0)
    # amber shelf fungi stepping up the stem's back
    for k, (ang, z, R) in enumerate([(2.6, 1.3, 0.42), (2.9, 1.75, 0.34), (2.4, 2.15, 0.27), (-2.2, 2.7, 0.3), (-1.9, 1.05, 0.36)]):
        d = P.wall_dir(ang)
        hit, _ = P.surface_hit(stem, Vector((0, 0, z)) + d * 6, -d)
        if hit is None:
            continue
        parts.append(stick_bracket(bracket_t(f"ti_br{k}", R, "#ff8a1f", "#ffcf4a", seed=k + 3), hit, d, R))
    for k, (x, y, h, cr, cap_, gill, sp, lean) in enumerate([
            (-1.3, -0.95, 0.8, 0.32, "#2fa8f5", "#7af5ff", "#fff4e0", (0.12, -0.2)),
            (-1.65, -0.4, 0.46, 0.2, "#ff4fb0", "#ff9ae8", "#fff4e0", (-0.1, -0.35)),
            (1.4, -0.8, 0.62, 0.27, "#ffb21f", "#ffe07a", "#fff4e0", (0.15, 0.25)),
            (1.1, -1.25, 0.36, 0.16, "#3a2fb4", "#ffc23a", "#ffd24a", (0.2, 0.1))]):
        o = toadstool(f"ti_kid{k}", h, cr, cap_, gill, spots=sp, lean=lean, seed=k + 20, seg=9, n_spots=2)
        o.data.transform(Matrix.Translation((x, y, -0.02)))
        parts.append(o)
    for k, (x, y) in enumerate([(0.9, 1.0), (-1.1, 0.7)]):
        parts.append(blob(f"ti_moss{k}", (x, y, 0.05), (0.5, 0.4, 0.14), "#2f9a4a", seg=(12, 6), lumpy=0.3, seed=k + 9))
    P.dbg(parts)
    ob = P.join(parts, "toadstool_indigo")
    return finish_t(ob, dist=1.2, strength=0.7)


def toadstool_amber(M):
    parts = []
    # the big one: a slender curving stem, a domed orange cap
    spine = [(0, 0, -0.3), (0.05, 0.0, 1.2), (0.18, 0.05, 2.4), (0.36, 0.08, 3.3), (0.5, 0.08, 3.75)]
    stem = gnarl("ta_stem", stem_els(spine, [0.7, 0.48, 0.42, 0.42, 0.48], roots=5, root_len=(0.9, 1.3), seed=7, root_r=0.22),
                 "#fbe8d0", res=0.045, voxel=0.04, iters=4, faces=1100)
    fibres(stem, 0.05, 8, 3.6)
    parts.append(stem)
    parts.append(skirt("ta_skirt", 2.9, 0.44, 0.74, 0.28, "#ffe0b8", "#ffb050", seg=24, seed=2))
    c1 = Vector((0.5, 0.08, 0.0))
    prof = [(0, 4.75), (0.45, 4.7), (0.9, 4.55), (1.3, 4.3), (1.6, 4.0), (1.78, 3.72), (1.82, 3.56), (1.72, 3.5), (1.45, 3.52),
            (1.0, 3.6), (0.5, 3.68), (0, 3.7)]
    cap = big_cap("ta_cap", prof, "#ff6a1a", "#ffb050", 1.82, seg=44, seed=11, rim_glow_from=6)
    cap.data.transform(Matrix.Translation(c1) @ Matrix.Rotation(math.radians(-6), 4, 'Y'))
    parts.append(cap)
    parts += P.scatter_spots(cap, "ta_spot", 12, (0.09, 0.2), tm("#fff2dc", "soft"), 13, 3.9, c1 + Vector((0, 0, 3.6)), seg=(10, 3))
    # its sibling, leaning away, gold
    spine2 = [(0, 0, -0.2), (-0.12, -0.02, 0.9), (-0.38, -0.05, 1.8), (-0.62, -0.06, 2.3)]
    s2 = gnarl("ta_stem2", P.T.chain(spine2, [0.42, 0.3, 0.28, 0.3]) + [P.T.ell((0, 0, 0.12), 0.5, 0.48, 0.3)], "#fbe8d0",
               res=0.04, voxel=0.035, iters=3, faces=600)
    fibres(s2, 0.03, 7, 2.2)
    s2.data.transform(Matrix.Translation((-1.25, -0.55, 0)))
    parts.append(s2)
    c2 = Vector((-1.87, -0.61, 0))
    prof2 = [(0, 2.95), (0.3, 2.92), (0.62, 2.8), (0.9, 2.58), (1.06, 2.36), (1.1, 2.24), (1.02, 2.18), (0.8, 2.2), (0.4, 2.26), (0, 2.28)]
    cap2 = big_cap("ta_cap2", prof2, "#ffb21f", "#ffe07a", 1.1, seg=36, seed=12, rim_glow_from=5)
    cap2.data.transform(Matrix.Translation(c2) @ Matrix.Rotation(math.radians(-14), 4, 'Y') @ Matrix.Rotation(math.radians(5), 4, 'X'))
    parts.append(cap2)
    parts += P.scatter_spots(cap2, "ta_spot2", 8, (0.07, 0.14), tm("#fff2dc", "soft"), 14, 2.4, c2 + Vector((0, 0, 2.3)), seg=(10, 3))
    parts += drips("ta_drip", cap, c1, 1.7, 6, "#ffb050", 6, 2.0)
    parts.append(blob("ta_moss", (-0.4, -0.2, 0.05), (1.0, 0.7, 0.16), "#2f9a4a", seg=(14, 6), lumpy=0.3, seed=3))
    for k, (x, y, h, cr, c, g) in enumerate([(0.9, -0.8, 0.42, 0.18, "#ff6a1a", "#ffb050"), (-0.6, -1.2, 0.3, 0.13, "#ff4fb0", "#ff9ae8"),
                                              (0.5, 0.9, 0.36, 0.15, "#ffb21f", "#ffe07a")]):
        o = toadstool(f"ta_kid{k}", h, cr, c, g, spots="#fff4e0", seed=k + 30, seg=8, n_spots=2)
        o.data.transform(Matrix.Translation((x, y, 0)))
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "toadstool_amber")
    return finish_t(ob, dist=1.0, strength=0.7)


def bell_cap(name, base, R, H, cap, rim, tilt=(0.0, 0.0), seg=28, seed=0):
    """A bell / cone cap (like a Mycena), rim at `base`, gills glowing."""
    prof = [(0, H), (R * 0.22, H * 0.97), (R * 0.5, H * 0.82), (R * 0.75, H * 0.55), (R * 0.93, H * 0.22), (R, 0.0),
            (R * 0.94, -0.03), (R * 0.6, H * 0.1), (R * 0.25, H * 0.25), (0, H * 0.3)]
    ph = random.Random(seed).uniform(0, TAU)

    def rf(i, r, z, phi):
        f = 0.5 + 0.5 * math.cos(phi * 14 + ph)
        return r * (1 + 0.04 * math.sin(3 * phi + ph) + (0.025 * f if i in (4, 5) else 0)), z + (0.04 * f * R if i in (5, 6) else 0)
    c = P.lathe_m(name, prof, seg, [tm(cap, "soft"), tm(rim, True)], band=[0, 0, 0, 0, 1, 1, 1, 1, 1], radial_fn=rf)
    c.data.transform(Matrix.Translation(Vector(base)) @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y'))
    return c


def toadstool_trio(M):
    parts = [gnarl("tt_mound", [P.T.ell((0, 0, 0.0), 1.0, 0.85, 0.32), P.T.ell((0.35, 0.3, 0.05), 0.6, 0.5, 0.26),
                                P.T.ell((-0.4, -0.2, 0.05), 0.55, 0.5, 0.22)], "#2f9a4a", res=0.05, voxel=0.05, iters=2, faces=500)]
    ground_clip(parts[0])
    for v in parts[0].data.vertices:
        v.co += v.normal * noise.noise(v.co * 4) * 0.04
    specs = [  # base offset, height, lean (x, y), cap R, cap H, cap, rim
        ((0.15, 0.25), 4.1, (0.25, 0.3), 0.95, 1.05, "#8a3cf0", "#c79aff"),
        ((-0.45, -0.15), 3.1, (-0.55, -0.2), 0.75, 0.85, "#2fa8f5", "#7af5ff"),
        ((0.5, -0.35), 2.2, (0.55, -0.4), 0.6, 0.66, "#ff3fa8", "#ff9ae8"),
    ]
    for k, ((x, y), h, (lx, ly), R, Hh, cap, rim) in enumerate(specs):
        b = Vector((x, y, 0.1))
        top = Vector((x + lx, y + ly, h))
        mid = b.lerp(top, 0.55) + Vector((lx * -0.25, ly * -0.25, 0))
        pts = P.catmull([b, b.lerp(mid, 0.5), mid, top], 5)
        parts.append(P.sweep(f"tt_stem{k}", pts, lambda t, r=R: r * 0.2 * (1.25 - 0.45 * t), tm("#f6eaf8"), sides=10, cap_round=0.4))
        ax = (pts[-1] - pts[-3]).normalized()
        cap_o = bell_cap(f"tt_cap{k}", (0, 0, 0), R, Hh, cap, rim, seed=k)
        cap_o.data.transform(Matrix.Translation(top - ax * Hh * 0.25) @ P.orient(ax))
        parts.append(cap_o)
        parts += P.scatter_spots(cap_o, f"tt_dot{k}", 5, (0.04, 0.08), tm("#fff4ff", "soft"), k + 40, top.z - Hh * 0.1, top + ax * Hh * 0.3, seg=(8, 3))
    for k, (x, y, h, cr, c, g) in enumerate([(-0.9, 0.5, 0.4, 0.16, "#8a3cf0", "#c79aff"), (0.9, 0.55, 0.3, 0.12, "#2fa8f5", "#7af5ff"),
                                              (-0.2, -0.8, 0.26, 0.11, "#ff3fa8", "#ff9ae8")]):
        o = toadstool(f"tt_kid{k}", h, cr, c, g, seed=k + 50, seg=8)
        o.data.transform(Matrix.Translation((x, y, 0.08)))
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "toadstool_trio")
    return finish_t(ob, dist=0.8, strength=0.65)


def parasol_mushroom(M):
    parts = []
    spine = [(0, 0, -0.2), (0.04, 0.02, 1.4), (-0.04, 0.04, 2.8), (0.05, 0.0, 4.1), (0.08, 0.0, 4.5)]
    stem = gnarl("pm_stem", P.T.chain(spine, [0.36, 0.3, 0.27, 0.26, 0.3]) + [P.T.ell((0, 0, 0.15), 0.62, 0.6, 0.42)], "#f2ead8",
                 res=0.04, voxel=0.04, iters=3, faces=700)
    # snakeskin bands
    for v in stem.data.vertices:
        c = v.co
        v.co -= v.normal * 0.025 * (0.5 + 0.5 * math.sin(c.z * 7 + math.atan2(c.y, c.x) * 2 + noise.noise(c * 2) * 2))
    ground_clip(stem)
    parts.append(stem)
    parts.append(skirt("pm_ring", 3.3, 0.27, 0.5, 0.14, "#f2ead8", "#7af5ff", seg=22, seed=5))
    capR = 2.4
    prof = [(0, 5.15), (0.25, 5.12), (0.45, 4.98), (0.8, 4.9), (1.3, 4.78), (1.8, 4.58), (2.2, 4.36), (2.4, 4.2), (2.36, 4.1),
            (2.1, 4.12), (1.4, 4.3), (0.6, 4.44), (0, 4.5)]
    cap = big_cap("pm_cap", prof, "#5cc23a", "#5ff0d8", capR, seg=48, seed=21, wob=0.7, rim_glow_from=8)
    cap.data.transform(Matrix.Translation((0.08, 0, 0)))
    parts.append(cap)
    # darker felt scales in rough rings, a dark umbo
    cb = P.bvh_of(cap)
    rnd = random.Random(5)
    for ring, (r0, n) in enumerate([(0.75, 9), (1.25, 13), (1.7, 17), (2.05, 19)]):
        for k in range(n):
            a = TAU * k / n + rnd.uniform(-0.12, 0.12) + ring * 0.4
            p = Vector((0.08 + math.cos(a) * r0, math.sin(a) * r0, 8))
            hit = cb.ray_cast(p, Vector((0, 0, -1)))
            if hit[0] is None:
                continue
            s = 0.14 - ring * 0.018
            sc = blob(f"pm_sc{ring}_{k}", (0, 0, 0), (s * 1.1, s * 0.75, s * 0.28), "#2f8a1f", "soft", seg=(6, 3))
            sc.data.transform(Matrix.Translation(hit[0]) @ P.orient(hit[1]) @ Matrix.Rotation(a, 4, 'Z'))
            parts.append(sc)
    parts.append(blob("pm_umbo", (0.08, 0, 5.12), (0.36, 0.36, 0.14), "#7ad83a", "soft", seg=(12, 5)))
    parts.append(blob("pm_moss", (0.1, -0.1, 0.05), (0.8, 0.65, 0.13), "#2f9a4a", seg=(12, 6), lumpy=0.3, seed=8))
    for k, (x, y, h, cr, c, g) in enumerate([(0.75, -0.6, 0.5, 0.2, "#5cc23a", "#5ff0d8"), (-0.7, -0.45, 0.32, 0.14, "#ffb21f", "#ffe07a")]):
        o = toadstool(f"pm_kid{k}", h, cr, c, g, spots="#fff4e0", seed=k + 60, seg=8, n_spots=2)
        o.data.transform(Matrix.Translation((x, y, 0.02)))
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "parasol_mushroom")
    return finish_t(ob, dist=1.0, strength=0.65)


# ---------------------------------------------------------------- forest floor
def shelf_trunk(M):
    rnd = random.Random(202)
    els = P.T.chain([(0, 0, -0.2), (0.04, 0.02, 0.8), (-0.03, 0.0, 1.6), (0.02, 0.0, 2.05)], [0.5, 0.42, 0.38, 0.36])
    for i in range(6):
        a = TAU * i / 6 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0))
        L = rnd.uniform(0.7, 0.95)
        els += P.T.chain([d * 0.25 + Vector((0, 0, 0.45)), d * L * 0.6 + Vector((0, 0, 0.1)), d * L + Vector((0, 0, -0.04))], [0.18, 0.12, 0.06])
    trunk = gnarl("st_trunk", els, "#6e4630", res=0.03, voxel=0.028, iters=3, faces=800)
    for v in trunk.data.vertices:
        c = v.co
        g = 0.5 + 0.5 * math.sin(math.atan2(c.y, c.x) * 14 + c.z * 2 + noise.noise(c * 3) * 2.5)
        v.co -= v.normal * 0.045 * g * P.smoothstep(0.1, 0.4, c.z) * (1 - P.smoothstep(1.95, 2.1, c.z))
        if c.z > 1.95:
            a = math.atan2(c.y, c.x)
            c.z = min(c.z, 2.0 + 0.22 * max(0.0, math.sin(a * 2 + 0.5)) ** 2 + 0.06 * noise.noise(c * 6))
    ground_clip(trunk)
    parts = [trunk]
    parts.append(blob("st_moss0", (-0.02, 0.0, 2.02), (0.36, 0.34, 0.1), "#3fae4a", seg=(12, 6), lumpy=0.3, seed=1))
    parts.append(blob("st_moss1", (-0.36, 0.1, 1.7), (0.12, 0.22, 0.32), "#3fae4a", seg=(10, 6), lumpy=0.25, seed=2))
    parts.append(blob("st_moss2", (0.3, 0.38, 0.06), (0.36, 0.26, 0.11), "#2f9a4a", seg=(10, 5), lumpy=0.2, seed=3))
    parts.append(blob("st_moss3", (-0.4, -0.36, 0.05), (0.3, 0.24, 0.09), "#2f9a4a", seg=(10, 5), lumpy=0.2, seed=4))
    colours = [("#ff8a1f", "#ffcf4a"), ("#25b8c8", "#6af5ff"), ("#d43fbf", "#ff8ae0")]
    for k in range(9):
        ang = k * 2.4 + rnd.uniform(-0.2, 0.2)
        z = 0.3 + k * 0.19
        R = 0.32 - k * 0.012 + rnd.uniform(-0.03, 0.03)
        d = P.wall_dir(ang)
        hit, _ = P.surface_hit(trunk, Vector((0, 0, z)) + d * 3, -d)
        if hit is None:
            continue
        top, under = colours[(k // 2) % 3]
        parts.append(stick_bracket(bracket_t(f"st_b{k}", R, top, under, seed=k + 7, seg=12), hit, d, R))
    for k, (x, y, h, cr, c, g) in enumerate([(0.1, 0.05, 0.3, 0.12, "#ff3fa8", "#ff9ae8"), (-0.12, -0.1, 0.22, 0.09, "#2fa8f5", "#7af5ff"),
                                              (0.08, -0.16, 0.18, 0.07, "#ffb21f", "#ffe07a")]):
        o = toadstool(f"st_top{k}", h, cr, c, g, seed=k + 70, seg=8)
        o.data.transform(Matrix.Translation((x, y, 2.07)))
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "shelf_trunk")
    return finish_t(ob, dist=0.3, strength=0.7)


def puffballs(M):
    parts = [moss_mound("pb_moss", 0.42, 0.08, seed=1)]
    ground_clip(parts[0])
    spec = [((0, 0), 0.2, "#fff0d8"), ((0.28, 0.12), 0.14, "#ffc89a"), ((-0.24, 0.16), 0.15, "#e4ccff"), ((0.1, -0.26), 0.11, "#fff0d8"),
            ((-0.16, -0.2), 0.085, "#ffc89a"), ((0.36, -0.14), 0.07, "#e4ccff")]
    for k, ((x, y), r, c) in enumerate(spec):
        b = blob(f"pb_ball{k}", (x, y, r * 0.78), (r, r, r * 0.86), c, seg=(14, 9))
        for v in b.data.vertices:  # a pinched little stalk underneath, warty top
            if v.co.z < r * 0.3:
                q = Vector((x, y, 0))
                h = v.co - q
                k2 = P.smoothstep(r * 0.3, 0, v.co.z)
                v.co.x = x + h.x * (1 - 0.45 * k2)
                v.co.y = y + h.y * (1 - 0.45 * k2)
            v.co += (v.co - Vector((x, y, r * 0.78))).normalized() * noise.noise(v.co * 40 + Vector((k, 0, 0))) * r * 0.05
        parts.append(b)
        # warts
        rnd = random.Random(k + 80)
        for j in range(5 if r > 0.1 else 3):
            a, el = rnd.uniform(0, TAU), rnd.uniform(0.4, 1.3)
            n = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)))
            p = Vector((x, y, r * 0.78)) + Vector((n.x * r, n.y * r, n.z * r * 0.86))
            parts.append(blob(f"pb_w{k}_{j}", p, (r * 0.08,) * 3, "#ffffff" if c == "#fff0d8" else c, seg=(5, 3)))
    # the big one's opening, breathing out golden spores
    top = Vector((0, 0, 0.2 * 0.78 + 0.2 * 0.86))
    parts.append(P.lathe_m("pb_mouth", [(0.05, top.z - 0.01), (0.06, top.z + 0.02), (0.035, top.z + 0.03), (0, top.z - 0.02)], 10, [tm("#c89a6a")]))
    rnd = random.Random(3)
    for j in range(9):
        t = j / 9
        p = top + Vector((math.sin(j * 2.3) * 0.05 * (1 + t * 3), math.cos(j * 2.3) * 0.05 * (1 + t * 3), 0.05 + t * 0.4))
        s = 0.022 * (1 - t * 0.5)
        o = blob(f"pb_spore{j}", p, (s, s, s), "#ffd24a", True, seg=(5, 3))
        rise(o, top.z, 0.5, 0.6)
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "puffballs")
    return finish_t(ob, dist=0.15, strength=0.6)


def coral_branch(name, base, d, length, r, depth, rnd, hexc, out):
    """A coral fungus branch: a tapering tube that forks, with round glowing tips."""
    d = d.normalized()
    pts = [base]
    p = base.copy()
    for k in range(3):
        d = (d + Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.25, 0.25), 0.25))).normalized()
        p = p + d * length / 3
        pts.append(p.copy())
    out.append(P.sweep(name, P.catmull(pts, 1), lambda t: r * (1 - 0.4 * t), tm(hexc, True), sides=5, cap_round=0.9))
    if depth > 0:
        for j in range(2):
            side = Vector((-d.y, d.x, 0)) * (1 if j else -1) * 0.6
            coral_branch(f"{name}_{j}", p, d + side, length * 0.65, r * 0.62, depth - 1, rnd, hexc, out)
    else:
        out.append(P.blob(name + "_tip", tuple(p), (r * 1.35,) * 3, tm(hexc, True), seg=(6, 4)))


def coral_fungi(M):
    rnd = random.Random(303)
    parts = [moss_mound("cf_moss", 0.5, 0.09, seed=4)]
    ground_clip(parts[0])
    for c, (x, y, s, hexc) in enumerate([(0.05, 0.05, 1.0, "#3ff0e0"), (-0.3, -0.18, 0.7, "#ff5fd8"), (0.3, -0.22, 0.6, "#ffcc3a"),
                                          (-0.12, 0.3, 0.55, "#a46bff")]):
        out = []
        for k in range(3):
            a = TAU * k / 3 + rnd.uniform(-0.4, 0.4)
            d = Vector((math.cos(a) * 0.35, math.sin(a) * 0.35, 1))
            coral_branch(f"cf_{c}_{k}", Vector((x, y, 0.04)), d, 0.5 * s, 0.05 * s, 1, rnd, hexc, out)
        for o in out:
            rise(o, 0.05, 0.9, 0.35)
        parts += out
    P.dbg(parts)
    ob = P.join(parts, "coral_fungi")
    return finish_t(ob, dist=0.15, strength=0.5)


def fairy_ring(M):
    rnd = random.Random(404)
    parts = []
    R = 1.3
    caps = [("#ffb21f", "#ffe07a"), ("#ff3fa8", "#ff9ae8"), ("#ff8a2a", "#ffcf4a"), ("#8a3cf0", "#c79aff"), ("#2fa8f5", "#7af5ff")]
    n = 15
    for k in range(n):
        a = TAU * k / n + rnd.uniform(-0.08, 0.08)
        rr = R + rnd.uniform(-0.1, 0.1)
        h = rnd.uniform(0.2, 0.42)
        cr = h * rnd.uniform(0.42, 0.55)
        c, g = caps[k % len(caps)]
        o = toadstool(f"fr_m{k}", h, cr, c, g, seed=k + 90, seg=8, lean=(rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2)))
        o.data.transform(Matrix.Translation((math.cos(a) * rr, math.sin(a) * rr, 0)))
        parts.append(o)
        if k % 3 == 1:  # a tiny one leaning on it
            o2 = toadstool(f"fr_s{k}", h * 0.5, cr * 0.55, c, g, seed=k + 190, seg=6, lean=(0.3, -0.2))
            o2.data.transform(Matrix.Translation((math.cos(a + 0.09) * (rr + 0.12), math.sin(a + 0.09) * (rr + 0.12), 0)))
            parts.append(o2)
    for k in range(7):
        a = TAU * (k + 0.5) / 7 + rnd.uniform(-0.1, 0.1)
        rr = R + rnd.uniform(-0.05, 0.05)
        s = rnd.uniform(0.05, 0.08)
        parts.append(blob(f"fr_peb{k}", (math.cos(a) * rr, math.sin(a) * rr, s * 0.3), (s, s * 0.8, s * 0.55), "#c79aff", True, seg=(7, 4),
                          lumpy=0.2, seed=k))
    for k in range(6):
        a = TAU * k / 6 + 0.3
        parts.append(blob(f"fr_moss{k}", (math.cos(a) * (R + 0.15), math.sin(a) * (R + 0.15), 0.02), (0.22, 0.15, 0.05), "#2f9a4a", seg=(8, 4),
                          lumpy=0.3, seed=k + 3))
    P.dbg(parts)
    ob = P.join(parts, "fairy_ring")
    return finish_t(ob, dist=0.12, strength=0.5)


def mossy_log(M):
    rnd = random.Random(505)
    L = 2.3
    pts = [Vector((-L / 2 + L * t, 0.06 * math.sin(t * 5), 0.36 + 0.04 * math.sin(t * 3.5))) for t in [i / 8 for i in range(9)]]
    log = P.sweep("ml_log", pts, lambda t: 0.36 * (1.04 - 0.1 * t), tm("#6e4630"), sides=16, caps=False)
    for v in log.data.vertices:
        c = v.co
        a = math.atan2(c.z - 0.36, c.y)
        v.co += v.normal * (-0.03 * (0.5 + 0.5 * math.sin(a * 11 + c.x * 1.5 + noise.noise(c * 3) * 2)) + 0.02 * noise.noise(c * 4))
    parts = [log]
    # the ends: a hollow mouth at one end (dark inside, a pale ring of wood), a cut face at the other
    for k, (x, r) in enumerate([(-L / 2, 0.37), (L / 2, 0.34)]):
        ax = Matrix.Rotation(math.pi / 2, 4, 'Y')
        ring = P.H.torus(f"ml_ring{k}", r - 0.05, 0.06, (0, 0, 0), tm("#d8a86a"), seg=(16, 5))
        ring.data.transform(Matrix.Translation((x, pts[0 if k == 0 else -1].y, pts[0 if k == 0 else -1].z)) @ ax)
        parts.append(ring)
        inner = P.H.cyl(f"ml_in{k}", r - 0.08, 0.1, (0, 0, 0), tm("#2a1a24" if k == 0 else "#c08a50"), seg=14)
        inner.data.transform(Matrix.Translation((x + (0.05 if k == 0 else -0.02), pts[0 if k == 0 else -1].y, pts[0 if k == 0 else -1].z)) @ ax)
        parts.append(inner)
    # moss blanket over the top
    els = []
    for k in range(16):
        t = (k + 0.5) / 16
        x = -L / 2 + L * t
        els.append({"co": (x + rnd.uniform(-0.05, 0.05), rnd.uniform(-0.12, 0.12), 0.62 + rnd.uniform(-0.03, 0.02)), "radius": rnd.uniform(0.2, 0.28)})
    moss = P.mesh_object("ml_moss", P.metaball_mesh("ml_moss", els, resolution=0.03))
    moss = P.soften(moss, voxel=0.03, smooth_iters=2, target_faces=700)
    for v in moss.data.vertices:
        v.co += v.normal * noise.noise(v.co * 5) * 0.03
    moss.data.materials.append(tm("#4cb83a"))
    parts.append(moss)
    # glowing caps along its back, two brackets on the side, a fern at the foot
    for k in range(7):
        x = -L / 2 + 0.25 + k * 0.3 + rnd.uniform(-0.06, 0.06)
        c, g = [("#2fa8f5", "#7af5ff"), ("#ff3fa8", "#ff9ae8"), ("#ffb21f", "#ffe07a")][k % 3]
        h = rnd.uniform(0.16, 0.3)
        o = toadstool(f"ml_cap{k}", h, h * 0.45, c, g, seed=k + 100, seg=8, lean=(rnd.uniform(-0.3, 0.3), 0))
        o.data.transform(Matrix.Translation((x, rnd.uniform(-0.14, 0.1), 0.66)))
        parts.append(o)
    for k, x in enumerate((-0.4, 0.3)):
        d = Vector((0, -1, 0))
        hit, _ = P.surface_hit(log, (x, -3, 0.34), (0, 1, 0))
        if hit is not None:
            parts.append(stick_bracket(bracket_t(f"ml_br{k}", 0.2 - 0.03 * k, "#25b8c8", "#6af5ff", seed=k + 11), hit, d, 0.2))
    for k in range(3):
        ang = -1.9 + k * 0.6
        parts.append(P.frond(f"ml_fern{k}", (0.7 + k * 0.1, 0.38, 0.0), ang + math.pi, 0.6, tm("#2f9c86", True), k, lobes=8, width=0.11, rise=0.6))
    P.dbg(parts)
    ob = P.join(parts, "mossy_log")
    return finish_t(ob, dist=0.35, strength=0.7)


def moss_curtain(M):
    rnd = random.Random(606)
    # a gnarled root arch: two feet, one bending trunk over the top
    ctrl = [Vector((-1.25, 0.1, -0.1)), Vector((-1.2, 0.0, 1.2)), Vector((-0.8, -0.05, 2.35)), Vector((0.0, 0.05, 2.75)),
            Vector((0.85, 0.0, 2.4)), Vector((1.2, 0.05, 1.3)), Vector((1.3, 0.12, -0.1))]
    pts = P.catmull(ctrl, 5)
    arch = P.sweep("mc_arch", pts, lambda t: 0.2 * (1.25 - 0.55 * math.sin(t * math.pi)), tm("#6e4630"), sides=10)
    for v in arch.data.vertices:
        v.co += v.normal * (0.04 * noise.noise(v.co * 3) - 0.025 * (0.5 + 0.5 * math.sin(v.co.z * 9 + v.co.x * 4)))
    ground_clip(arch)
    parts = [arch]
    for k, x in enumerate((-1.25, 1.3)):
        parts.append(blob(f"mc_foot{k}", (x, 0.1, 0.06), (0.4, 0.34, 0.16), "#2f9a4a", seg=(10, 5), lumpy=0.3, seed=k))
    # moss on the top of the arch
    els = []
    for k in range(14):
        t = 0.12 + 0.76 * k / 13
        p = P.catmull(ctrl, 5)[int(t * (len(pts) - 1))]
        els.append({"co": tuple(p + Vector((0, 0, 0.15))), "radius": 0.24})
    moss = P.mesh_object("mc_moss", P.metaball_mesh("mc_moss", els, resolution=0.03))
    moss = P.soften(moss, voxel=0.025, smooth_iters=3, target_faces=650)
    moss.data.materials.append(tm("#4cb83a"))
    parts.append(moss)
    # the curtain: strands hanging from under the arch, beaded with glowing tips
    for k in range(17):
        t = 0.18 + 0.64 * k / 16 + rnd.uniform(-0.015, 0.015)
        p = pts[int(t * (len(pts) - 1))] + Vector((0, rnd.uniform(-0.08, 0.08), -0.12))
        L = rnd.uniform(0.6, 1.5) * (0.6 + 0.6 * math.sin(t * math.pi))
        sp = [p + Vector((0.03 * math.sin(j * 1.3 + k), 0.03 * math.cos(j + k), -L * j / 6)) for j in range(7)]
        s = P.sweep(f"mc_str{k}", sp, lambda tt: 0.035 * (1 - 0.6 * tt), tm("#3fae4a" if k % 2 else "#2f9a4a"), sides=5)
        hang(s, p.z, 1.6, 1.0)
        parts.append(s)
        tip = blob(f"mc_tip{k}", sp[-1] - Vector((0, 0, 0.03)), (0.04, 0.04, 0.05), ["#7af5ff", "#ff9ae8", "#ffe07a"][k % 3], True, seg=(6, 4))
        hang(tip, p.z, 1.6, 1.0)
        parts.append(tip)
    P.dbg(parts)
    ob = P.join(parts, "moss_curtain")
    return finish_t(ob, dist=0.3, strength=0.6)


def petal_cup(name, base, ax, r, depth, n, hexc, glow, open_=0.5):
    """A cup or bell of n soft petals round axis ax (a lathe with scalloped rim)."""
    prof = [(0, 0), (r * 0.35, depth * 0.15), (r * 0.75, depth * 0.55), (r, depth), (r * 0.9, depth * 0.98), (r * 0.6, depth * 0.6), (0, depth * 0.2)]

    def rf(i, rr, z, phi):
        f = abs(math.cos(phi * n / 2))
        return rr * (1 + open_ * 0.3 * f * (i >= 3)), z + (depth * 0.25 * f if i in (3, 4) else 0)
    c = P.lathe_m(name, prof, n * 3, [tm(hexc), tm(glow, True)], band=[0, 0, 0, 1, 1, 1], radial_fn=rf)
    c.data.transform(Matrix.Translation(Vector(base)) @ P.orient(ax))
    return c


def glow_flowers(M):
    rnd = random.Random(707)
    parts = [moss_mound("gf_moss", 0.36, 0.08, "#1f6e3a", seed=2)]
    ground_clip(parts[0])
    stems = []
    # bellflowers: nodding violet bells, glowing gold inside
    for k in range(3):
        a = TAU * k / 3 + 0.3
        b = Vector((math.cos(a) * 0.1, math.sin(a) * 0.1, 0.03))
        h = 0.7 + 0.12 * k
        top = b + Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, h))
        pts = P.catmull([b, b + Vector((0, 0, h * 0.6)), top], 4)
        stems.append(P.sweep(f"gf_bs{k}", pts, 0.012, tm("#2a8a4a"), sides=5))
        for j in range(2):
            q = pts[-1 - j * 3] + Vector((math.cos(a + j) * 0.06, math.sin(a + j) * 0.06, -0.05))
            stems.append(petal_cup(f"gf_bell{k}_{j}", q, Vector((math.cos(a) * 0.4, math.sin(a) * 0.4, -1)), 0.06, 0.1, 5, "#8a3cf0", "#ffd24a"))
    # trumpets: upright sky-blue funnels
    for k in range(2):
        a = TAU * k / 2 + 1.4
        b = Vector((math.cos(a) * 0.14, math.sin(a) * 0.14, 0.03))
        top = b + Vector((math.cos(a) * 0.08, math.sin(a) * 0.08, 0.55 + 0.1 * k))
        stems.append(P.sweep(f"gf_ts{k}", [b, b.lerp(top, 0.5) + Vector((0.02, 0, 0)), top], 0.013, tm("#2a8a4a"), sides=5))
        stems.append(petal_cup(f"gf_tr{k}", top, Vector((math.cos(a) * 0.3, math.sin(a) * 0.3, 1)), 0.085, 0.16, 6, "#2fa8f5", "#7af5ff", open_=0.8))
    # star flowers: low gold stars
    for k in range(4):
        a = TAU * k / 4 + rnd.uniform(-0.3, 0.3)
        d = rnd.uniform(0.18, 0.3)
        b = Vector((math.cos(a) * d, math.sin(a) * d, 0.02))
        top = b + Vector((0, 0, rnd.uniform(0.18, 0.32)))
        stems.append(P.sweep(f"gf_ss{k}", [b, top], 0.01, tm("#2a8a4a"), sides=4))
        for j in range(5):
            pa = TAU * j / 5
            stems.append(P.blob(f"gf_st{k}_{j}", tuple(top + Vector((math.cos(pa) * 0.035, math.sin(pa) * 0.035, 0))), (0.035, 0.016, 0.01),
                                tm("#ffc23a", True), seg=(5, 3), rot=Matrix.Rotation(pa, 3, 'Z')))
        stems.append(P.blob(f"gf_sc{k}", tuple(top + Vector((0, 0, 0.008))), (0.018,) * 3, tm("#ff8a2a", True), seg=(5, 3)))
    # leaves: soft blades round the foot
    for k in range(6):
        a = TAU * k / 6 + rnd.uniform(-0.2, 0.2)
        stems.append(P.frond(f"gf_leaf{k}", (0, 0, 0.03), a, rnd.uniform(0.28, 0.4), tm("#2a9a4a"), k + 5, lobes=1, width=0.07, rise=0.45, samples=3))
    for o in stems:
        rise(o, 0.05, 1.0, 0.5)
    parts += stems
    P.dbg(parts)
    ob = P.join(parts, "glow_flowers")
    return finish_t(ob, dist=0.12, strength=0.5)


def glow_vines(M):
    rnd = random.Random(808)
    rock = gnarl("gv_rock", [P.T.ell((0, 0, 0.2), 0.42, 0.36, 0.34), P.T.ell((0.25, 0.1, 0.12), 0.28, 0.26, 0.22)], "#5a5c9a",
                 res=0.03, voxel=0.03, iters=2, faces=420)
    ground_clip(rock)
    P.facet(rock, 8, 2, keep=0.85, el_range=(-0.2, 0.6))
    parts = [rock]
    parts.append(blob("gv_moss", (0.0, 0.0, 0.42), (0.3, 0.26, 0.1), "#3fae4a", seg=(10, 5), lumpy=0.3, seed=4))
    # an old stake, leaning
    stake = P.sweep("gv_stake", [Vector((-0.28, 0.05, 0.0)), Vector((-0.3, 0.06, 0.8)), Vector((-0.36, 0.08, 1.55))], lambda t: 0.06 * (1 - 0.3 * t),
                    tm("#8a5a3a"), sides=7, cap_round=0.5)
    parts.append(stake)
    # vines: helices round the stake, sprigs with leaves and glowing buds
    for vk, (ph, col) in enumerate([(0.0, "#ff3fa8"), (2.6, "#ffc23a")]):
        pts = []
        for j in range(26):
            t = j / 25
            z = 0.05 + t * 1.5
            a = ph + t * 9.0
            r = 0.09 + 0.02 * math.sin(t * 7)
            base = Vector((-0.28 - 0.08 * t, 0.05 + 0.03 * t, z))
            pts.append(base + Vector((math.cos(a) * r, math.sin(a) * r, 0)))
        vine = P.sweep(f"gv_vine{vk}", pts, lambda t: 0.018 * (1 - 0.5 * t), tm("#2a8a4a"), sides=5)
        parts.append(vine)
        for j in range(4, 26, 4):
            p = pts[j]
            out = (p - Vector((-0.28 - 0.08 * j / 25, 0.05, p.z))).normalized()
            leaf = P.blob(f"gv_lf{vk}_{j}", tuple(p + out * 0.06), (0.07, 0.035, 0.012), tm("#3fae4a"), seg=(6, 3),
                          rot=P.orient(Vector((out.x, out.y, 0.6))).to_3x3() @ Matrix.Rotation(rnd.uniform(0, 1), 3, 'Z'))
            parts.append(rise(leaf, 0.1, 2.0, 0.4))
            bud = blob(f"gv_bud{vk}_{j}", p + out * 0.04 + Vector((0, 0, -0.04)), (0.03, 0.03, 0.045), col, True, seg=(6, 4))
            parts.append(rise(bud, 0.1, 2.0, 0.4))
        # a trumpet flower at the top of each vine
        parts.append(rise(petal_cup(f"gv_tr{vk}", pts[-1], Vector((0.5 - vk, 0.3, 0.6)), 0.07, 0.12, 5, col, "#fff0a0", open_=0.7), 0.1, 2.0, 0.5))
    # a vine trailing over the rock
    tr = [Vector((-0.2, 0.0, 0.05)), Vector((0.0, -0.2, 0.32)), Vector((0.25, -0.15, 0.4)), Vector((0.45, 0.0, 0.2)), Vector((0.55, 0.1, 0.02))]
    parts.append(P.sweep("gv_trail", P.catmull(tr, 4), 0.014, tm("#2a8a4a"), sides=5))
    for j, p in enumerate(P.catmull(tr, 2)[1:-1]):
        parts.append(blob(f"gv_tb{j}", p + Vector((0, 0, 0.03)), (0.026,) * 3, ["#7af5ff", "#ff9ae8"][j % 2], True, seg=(5, 3)))
    P.dbg(parts)
    ob = P.join(parts, "glow_vines")
    return finish_t(ob, dist=0.2, strength=0.6)


def cap_cluster(M):
    parts = [moss_mound("cc_moss", 0.45, 0.09, seed=6)]
    ground_clip(parts[0])
    for k, (x, y, h, cr, c, g, sp, lean) in enumerate([
            (0.0, 0.05, 0.85, 0.32, "#3a2fb4", "#ffc23a", "#ffd24a", (0.05, 0.08)),
            (0.3, -0.2, 0.55, 0.24, "#ff6a1a", "#ffb050", "#fff4e0", (0.2, 0.25)),
            (-0.3, -0.12, 0.62, 0.26, "#2fa8f5", "#7af5ff", "#ffffff", (-0.15, -0.3)),
            (-0.15, 0.32, 0.45, 0.2, "#8a3cf0", "#c79aff", "#fff4ff", (0.25, -0.2)),
            (0.32, 0.25, 0.38, 0.17, "#ff3fa8", "#ff9ae8", "#fff4e0", (-0.25, 0.3)),
            (0.05, -0.38, 0.26, 0.12, "#ffb21f", "#ffe07a", "#fff4e0", (0.3, 0.0))]):
        o = toadstool(f"cc_m{k}", h, cr, c, g, spots=sp, lean=lean, seed=k + 110, seg=10, n_spots=3)
        o.data.transform(Matrix.Translation((x, y, 0.02)))
        parts.append(o)
    P.dbg(parts)
    ob = P.join(parts, "cap_cluster")
    return finish_t(ob, dist=0.2, strength=0.6)


# ---------------------------------------------------------------- creatures
def eye(name, c, r, look, glow=False):
    """A glossy button eye: a dark dome and a cream catch-light."""
    look = Vector(look).normalized()
    e = P.blob(name, tuple(c), (r, r, r), tm("#2a1830", glow), seg=(10, 7))
    s = P.blob(name + "_s", tuple(c + look * r * 0.85 + Vector((0, 0, r * 0.4)) + look.cross(Vector((0, 0, 1))) * r * 0.3), (r * 0.28,) * 3,
               tm("#fff8f0", glow), seg=(5, 3))
    return [e, s]


def frog(M):
    G, B, D = "#4cd83a", "#ffd04a", "#2aa82a"
    parts = []
    body = P.blob("fg_body", (0, 0.02, 0.15), (0.17, 0.2, 0.14), tm(G, "soft"), seg=(16, 10))
    for v in body.data.vertices:  # a sitting pear: heavier at the back and bottom
        c = v.co
        if c.y > 0.02:
            v.co.z -= 0.04 * (c.y - 0.02) / 0.2
        v.co.z = max(v.co.z, 0.01)
    parts.append(body)
    parts.append(P.blob("fg_belly", (0, -0.1, 0.12), (0.12, 0.08, 0.09), tm(B, "soft"), seg=(12, 7)))
    parts.append(P.blob("fg_head", (0, -0.1, 0.25), (0.15, 0.12, 0.09), tm(G, "soft"), seg=(14, 8)))
    for sx in (-1, 1):
        parts.append(P.blob(f"fg_lid{sx}", (sx * 0.075, -0.1, 0.31), (0.06, 0.06, 0.055), tm(G, "soft"), seg=(10, 6)))
        parts += eye(f"fg_eye{sx}", Vector((sx * 0.08, -0.135, 0.325)), 0.04, (sx * 0.3, -1, 0.2), glow="soft")
        parts.append(P.blob(f"fg_cheek{sx}", (sx * 0.1, -0.19, 0.235), (0.025, 0.012, 0.016), tm("#ff7aa0", "soft"), seg=(6, 4)))
        # hind leg folded at the side, front leg and splayed toes
        parts.append(P.blob(f"fg_thigh{sx}", (sx * 0.15, 0.06, 0.08), (0.06, 0.11, 0.07), tm(G, "soft"), seg=(10, 6)))
        parts.append(P.blob(f"fg_foot{sx}", (sx * 0.16, -0.05, 0.015), (0.05, 0.08, 0.018), tm(D, "soft"), seg=(8, 4)))
        parts.append(P.sweep(f"fg_arm{sx}", [Vector((sx * 0.09, -0.13, 0.13)), Vector((sx * 0.11, -0.17, 0.06)), Vector((sx * 0.11, -0.19, 0.015))],
                             0.022, tm(G, "soft"), sides=6))
        for t in (-1, 0, 1):
            parts.append(P.blob(f"fg_toe{sx}{t}", (sx * 0.11 + t * 0.022, -0.215, 0.012), (0.014, 0.018, 0.01), tm(D, "soft"), seg=(5, 3)))
    # spots on the back, a smile
    for k, (x, y, s) in enumerate([(0.05, 0.08, 0.03), (-0.06, 0.12, 0.025), (0.0, 0.0, 0.022), (0.08, -0.02, 0.018)]):
        parts.append(P.blob(f"fg_spot{k}", (x, y, 0.27 - y * 0.35), (s, s, s * 0.4), tm(D, "soft"), seg=(6, 3)))
    sm = [Vector((math.sin(a) * 0.08, -0.2 + 0.03 * (1 - math.cos(a)), 0.215 - 0.008 * math.cos(a * 2))) for a in [(-0.9 + 1.8 * i / 8) for i in range(9)]]
    parts.append(P.sweep("fg_smile", sm, 0.006, tm("#1f5a1f", "soft"), sides=4))
    P.dbg(parts)
    ob = P.join(parts, "frog")
    finish_t(ob, dist=0.08, strength=0.55)
    sac = P.blob("frog_sac", (0, -0.19, 0.16), (0.07, 0.06, 0.06), tm("#ffb0e0", True), seg=(10, 7))
    finish_t(sac, dist=0.01, strength=0.0, ground=False)
    return ob, sac


def snail(M):
    parts = []
    # the body: a soft slug lying along Y, head raised at the front (-Y)
    ctrl = [Vector((0, 0.3, 0.02)), Vector((0, 0.12, 0.04)), Vector((0, -0.08, 0.05)), Vector((0, -0.2, 0.09)), Vector((0, -0.25, 0.15))]
    pts = P.catmull(ctrl, 4)
    body = P.sweep("sn_body", pts, lambda t: 0.055 * math.sin(min(1, 0.15 + t) * math.pi * 0.85) + 0.012, tm("#c8b0ff"), sides=10, cap_round=1.0)
    for v in body.data.vertices:
        v.co.z = max(v.co.z * 0.85, 0.005)
        if v.co.z < 0.03:
            v.co.x *= 1.25
    parts.append(body)
    # eye stalks with glowing tips
    for sx in (-1, 1):
        base = Vector((sx * 0.025, -0.25, 0.18))
        tip = base + Vector((sx * 0.04, -0.04, 0.12))
        parts.append(P.sweep(f"sn_stalk{sx}", [base, base.lerp(tip, 0.5) + Vector((sx * 0.005, 0, 0.01)), tip], 0.008, tm("#c8b0ff"), sides=5))
        parts.append(P.blob(f"sn_eye{sx}", tuple(tip), (0.018,) * 3, tm("#7af5ff", True), seg=(6, 4)))
    # the shell: a growing tube wound in a flat spiral standing up on the back
    turns, n = 2.6, 40
    c = Vector((0, 0.06, 0.2))
    sp = []
    for j in range(n + 1):
        th = j / n * turns * TAU
        R = 0.012 + 0.125 * (th / (turns * TAU)) ** 1.3
        sp.append(c + Vector((0.008 * math.sin(th), -math.cos(th) * R, math.sin(th) * R)))
    shell = P.sweep("sn_shell", sp, lambda t: 0.01 + 0.075 * t ** 1.25, tm("#d43fbf"), sides=9, cap_round=0.4)
    parts.append(shell)
    # the glowing stripe along the spiral seam
    stripe = [p + Vector((0.0, 0.0, 0.0)) for p in sp]
    ss = []
    for j, p in enumerate(stripe):
        t = j / n
        d = (p - c)
        d = d.normalized() if d.length > 1e-6 else Vector((0, 0, 1))
        ss.append(p + d * (0.01 + 0.075 * t ** 1.25) * 0.95 + Vector((0.03 * t, 0, 0)))
    parts.append(P.sweep("sn_stripe", ss[6:], lambda t: 0.006 + 0.008 * t, tm("#ffd24a", True), sides=5))
    ss2 = [s - Vector((0.06 * (j + 6) / n, 0, 0)) for j, s in enumerate(ss[6:])]
    parts.append(P.sweep("sn_stripe2", ss2, lambda t: 0.005 + 0.006 * t, tm("#7af5ff", True), sides=5))
    P.dbg(parts)
    ob = P.join(parts, "snail")
    return finish_t(ob, dist=0.06, strength=0.5)


def moth(M):
    parts = [P.blob("mo_thorax", (0, 0, 0), (0.035, 0.045, 0.035), tm("#f5e6c8"), seg=(10, 6)),
             P.blob("mo_abd", (0, 0.07, -0.005), (0.026, 0.06, 0.026), tm("#e8c89a"), seg=(10, 6)),
             P.blob("mo_head", (0, -0.045, 0.008), (0.025, 0.022, 0.022), tm("#f5e6c8"), seg=(8, 5))]
    for sx in (-1, 1):
        parts += eye(f"mo_eye{sx}", Vector((sx * 0.018, -0.058, 0.012)), 0.009, (sx, -1, 0))
        a = [Vector((sx * 0.01, -0.06, 0.02)), Vector((sx * 0.03, -0.09, 0.05)), Vector((sx * 0.05, -0.1, 0.07))]
        parts.append(P.sweep(f"mo_ant{sx}", a, 0.004, tm("#c89a6a"), sides=4))
        parts.append(P.blob(f"mo_feather{sx}", tuple(a[-1]), (0.012, 0.006, 0.016), tm("#e8c89a"), seg=(6, 3)))
    body = P.join(parts, "moth_body")
    finish_t(body, dist=0.02, strength=0.3, ground=False)
    # one wing (the right, +X), hinged on the X axis: a soft rounded fan
    bm = bmesh.new()
    rim = []
    for j in range(13):
        a = -1.2 + 2.3 * j / 12
        r = 0.15 * (0.75 + 0.25 * math.cos(a * 2.2 + 0.4)) * (1 - 0.18 * max(0.0, a))
        rim.append(Vector((math.cos(a) * r, math.sin(a) * r * 1.15, 0)))
    centre = Vector((0.0, 0.0, 0))
    for sgn in (1, -1):
        cv = bm.verts.new(centre + Vector((0, 0, 0.003 * sgn)))
        ring = [bm.verts.new(p + Vector((0, 0, 0.003 * sgn))) for p in rim]
        mid = [bm.verts.new((p * 0.55) + Vector((0, 0, 0.004 * sgn))) for p in rim]
        for j in range(12):
            f1 = (cv, mid[j], mid[j + 1])
            f2 = (mid[j], ring[j], ring[j + 1], mid[j + 1])
            bm.faces.new(f1 if sgn > 0 else f1[::-1])
            bm.faces.new(f2 if sgn > 0 else f2[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("moth_wing")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M["vglow"])
    wing = P.mesh_object("moth_wing", me)
    P.shade_smooth(wing)

    def wcol(i, co, n):
        r = co.xy.length / 0.15
        a = math.atan2(co.y, co.x)
        base = P.srgb("#9a5cff")
        tipc = P.srgb("#4ff0ff")
        spot = P.srgb("#ffd24a")
        k = min(1.0, r)
        c = [base[q] * (1 - k) + tipc[q] * k for q in range(3)]
        # an eyespot near the middle of the wing
        es = max(0.0, 1 - (Vector((co.x - 0.07, co.y + 0.01)).length / 0.04))
        c = [c[q] * (1 - es) + spot[q] * es for q in range(3)]
        return (*c, 1.0)
    P.set_point_colors(wing, wcol)
    return body, wing


# ---------------------------------------------------------------- registry
PARTS_F = [
    ("toadstool_indigo", toadstool_indigo), ("toadstool_amber", toadstool_amber), ("toadstool_trio", toadstool_trio),
    ("parasol_mushroom", parasol_mushroom), ("shelf_trunk", shelf_trunk), ("puffballs", puffballs), ("coral_fungi", coral_fungi),
    ("fairy_ring", fairy_ring), ("mossy_log", mossy_log), ("moss_curtain", moss_curtain), ("glow_flowers", glow_flowers),
    ("glow_vines", glow_vines), ("cap_cluster", cap_cluster), ("frog", frog), ("snail", snail), ("moth_body", moth),
]
VIEWS_F = {
    "toadstool_indigo": ((0.55, -1.7, 0.3), 3.0), "toadstool_amber": ((0.55, -1.7, 0.3), 2.4), "toadstool_trio": ((0.55, -1.7, 0.3), 2.2),
    "parasol_mushroom": ((0.55, -1.7, 0.3), 2.6), "shelf_trunk": ((0.6, -1.7, 0.5), 1.1), "puffballs": ((0.6, -1.7, 0.7), 0.35),
    "coral_fungi": ((0.6, -1.7, 0.6), 0.5), "fairy_ring": ((0.4, -1.7, 1.4), 1.3), "mossy_log": ((0.5, -1.7, 0.7), 1.2),
    "moss_curtain": ((0.3, -1.7, 0.35), 1.5), "glow_flowers": ((0.6, -1.7, 0.6), 0.5), "glow_vines": ((0.6, -1.7, 0.5), 0.8),
    "cap_cluster": ((0.6, -1.7, 0.6), 0.5), "frog": ((0.5, -1.7, 0.6), 0.25), "frog_sac": ((0.5, -1.7, 0.6), 0.25),
    "snail": ((-1.0, -1.4, 0.6), 0.25), "moth_body": ((0.5, -1.7, 0.9), 0.12), "moth_wing": ((0.2, -0.4, 1.7), 0.12),
}


def register(mod, parts=PARTS_F, views=VIEWS_F):
    global P
    P = mod
    names = [n for n, _ in P.PARTS]
    for n, fn in parts:
        if n not in names:
            P.PARTS.append((n, fn))
    P.VIEWS.update(views)
