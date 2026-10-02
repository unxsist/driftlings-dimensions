"""Cloud Sea kit, art pass: sky life, cloth and mechanisms (built by props_cloud.py into assets/cloud.glb).

  pennant_string   two wooden posts 5.6 apart (x = -2.8 / +2.8, ~2.3 tall) with a sagging rope of
                   rainbow silk pennants between them (they flutter in the game). Pivot at the middle.

Pivots at the base centre unless noted, fronts face -Y (glTF +Z). Colours: props_cloud_paint (PAL).
"""
import math
import random
import bpy
from mathutils import Vector, Matrix

import props_cloud_paint as PT

TAU = 2 * math.pi
P = None          # the props_cloud module (set by register())


def register(mod):
    global P
    P = mod
    names = [n for n, _ in P.PARTS]
    for n, fn in PARTS:
        if n not in names:
            P.PARTS.append((n, fn))
    P.LIFT.update(LIFT)
    P.CAM.update(CAM)


RAINBOW = ("magenta", "gold", "sky", "leaf", "violet", "orange", "cyan", "rose")


def post(name, x, h, M, rnd):
    """a wooden pole on a marble footing stone, with a gold knob and rope lashings."""
    parts = [P.rbox(name + "_st", (0.36, 0.32, 0.16), (x, 0, 0.07), (0, 0, rnd.uniform(-0.4, 0.4)), M["marble"], bevel=0.04, jitter=0.015,
                    seed=int(x * 10) % 97)]
    pts = [Vector((x, 0, 0.1)), Vector((x + rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), h * 0.5)), Vector((x, 0, h))]
    parts.append(P.tube(name + "_pole", P.catmull(pts, 0.3), 0.045, M["wood"], res=1, bevel_res=1, taper=(1.0, 0.8)))
    parts.append(P.uvsphere(name + "_knob", 0.065, (10, 6), (x, 0, h + 0.03), mat=M["gold"]))
    for j in range(3):
        parts.append(P.torus(f"{name}_lash{j}", 0.047, 0.011, (x, 0, h - 0.2 + j * 0.022), M["rope"], seg=(12, 4)))
    return parts


def build_pennant_string(M):
    rnd = random.Random(2101)
    parts = []
    H, X = 2.3, 2.8
    parts += post("ps_a", -X, H, M, rnd)
    parts += post("ps_b", X, H, M, rnd)
    a, b = Vector((-X + 0.03, 0, H - 0.1)), Vector((X - 0.03, 0, H - 0.1))
    line = P.sag(a, b, 0.38, n=15)
    parts.append(P.rope("ps_rope", line, 0.012, M["rope"], sides=0, res=3))

    def on_line(t):
        return a.lerp(b, t) - Vector((0, 0, 0.38 * 4 * t * (1 - t)))
    n = 13
    for k in range(n):
        t0 = 0.06 + 0.88 * k / n
        t1 = t0 + 0.88 / n * 0.78
        p0, p1 = on_line(t0), on_line(t1)
        mid = (p0 + p1) / 2
        tip = mid + Vector((rnd.uniform(-0.03, 0.03), rnd.uniform(-0.06, 0.06), -0.44 - rnd.uniform(0, 0.06)))
        col = RAINBOW[k % len(RAINBOW)]
        parts.append(PT.tri_sheet(f"ps_flag{k}", p0 - Vector((0, 0, 0.012)), p1 - Vector((0, 0, 0.012)), tip, M["s_" + col],
                                  weight=lambda u: u ** 1.2, n=4))
    B = P.Batch()
    B.tuft((-X + 0.05, -0.18, 0.0), M, rnd, n=6, size=0.2, flowers=2, peach=True)
    B.tuft((X - 0.05, 0.16, 0.0), M, rnd, n=5, size=0.18, flowers=1)
    parts.append(B.to_obj("ps_bits"))
    ob = P.join(parts, "pennant_string")
    return PT.finish(ob, dist=0.3, strength=0.5, seed=21)


PARTS = [
    ("pennant_string", build_pennant_string),
]
LIFT = {}
CAM = {"pennant_string": (0.4, -1.8, 0.6)}
