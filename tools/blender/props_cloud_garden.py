"""Cloud Sea kit, art pass: garden parts (built by props_cloud.py into assets/cloud.glb).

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


PARTS = []
LIFT = {}
CAM = {}
