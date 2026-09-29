"""Design data for the lemming variants (v1 / v2 / v3).

Pure data + tiny helpers: lemming.py -- --variant v1 reads one of these and hands it to
lemming_variant_model.py (geometry, skin, colours) and lemming_anims.py (walk style).
v0 (the original lemming.glb) is still built by the legacy code in lemming.py.

Blender coords: Z up, the lemming faces -Y, +X = the lemming's own left. Height ~1.0, feet at z=0.
Metaball elements (left side only for arms/legs/hands/feet; mirrored automatically):
  ("ell", centre, (rx, ry, rz), stiffness, group)
  ("cap", a, b, radius, stiffness, group)
  ("ball", centre, radius, stiffness, group)
Higher stiffness = a tighter field = less webbing between neighbouring blobs.
Groups drive the field-based skinning: torso / arm / leg.
Hair locks: path = [(azimuth deg, polar deg from the top, lift), ...] over the head (azimuth 0 = front,
+ = the lemming's left); w = max half-width, th = half-thickness.
"""
import math


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def _ss(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def hairline(front, side, back, fringe=None):
    """polar angle (deg from the top) of the hair rim as a function of azimuth (rad).
    fringe: (amplitude deg, lobes, phase rad) soft scallops over the forehead only."""
    def f(a):
        aa = abs(math.atan2(math.sin(a), math.cos(a)))
        s = _ss(0.0, math.radians(95), aa)
        b = _ss(math.radians(80), math.radians(170), aa)
        v = front + (side - front) * s + (back - side) * b
        if fringe:
            amp, n, ph = fringe
            w = 1.0 - _ss(math.radians(40), math.radians(80), aa)
            v += w * amp * (0.5 + 0.5 * math.cos((a - ph) * n))
        return v
    return f


# ---------------------------------------------------------------------------------------------- V1
def _v1_locks():
    """fat, rounded felt clumps radiating from a whorl just behind the crown (deep grooves between
    them); the fringe clumps sweep a little to the lemming's right."""
    hl = hairline(60, 86, 112)
    locks = []
    whorl = (180, 14, 0.0)
    for i, az in enumerate(range(-180, 180, 30)):
        a = math.radians(az)
        front = abs(az) < 60
        end = hl(a) + 3
        sweep = -12 if front else 0
        locks.append(dict(
            path=[whorl, (az + sweep * 0.4, end * 0.5, 0.004), (az + sweep, end, -0.002)],
            w=0.056 * (0.94 + 0.12 * ((i * 37) % 5) / 4), th=0.03))
    for i, az in enumerate(range(-165, 195, 60)):
        a = math.radians(az)
        end = hl(a) * 0.6
        locks.append(dict(path=[whorl, (az - 8, end * 0.5, 0.012), (az - 14, end, 0.008)], w=0.05, th=0.028))
    return locks


V1 = dict(
    key="v1",
    title="V1 Refined plush",
    palette=dict(blue="#3462c2", green="#5aa83e", peach="#fcc6a6", eye="#140f0d", shine="#ffffff",
                 thread="#6b3626", blush=(1.0, 0.72, 0.68)),
    eye_rough=0.12,
    head_c=(0, 0, 0.77),
    head=[("ell", (0, 0, 0.77), (0.19, 0.176, 0.175), 2.0, "head"),
          ("ell", (0, -0.012, 0.727), (0.174, 0.158, 0.13), 2.0, "head")],
    torso=[("ell", (0, 0.008, 0.365), (0.142, 0.13, 0.16), 3.0, "torso"),
           ("ell", (0, 0.0, 0.49), (0.116, 0.104, 0.1), 3.0, "torso"),
           ("ball", (0, 0.008, 0.582), 0.056, 3.0, "torso")],
    arm=[("cap", (0.07, 0.0, 0.54), (0.195, 0.004, 0.418), 0.046, 7.0, "arm"),
         ("cap", (0.195, 0.004, 0.418), (0.23, -0.012, 0.31), 0.042, 7.0, "arm")],
    leg=[("cap", (0.068, 0.0, 0.28), (0.07, -0.004, 0.072), 0.055, 6.0, "leg")],
    hand=[("ell", (0.24, -0.018, 0.266), (0.045, 0.041, 0.051), 2.0, "hand"),
          ("ball", (0.218, -0.046, 0.276), 0.021, 2.0, "hand")],
    foot=[("ell", (0.07, -0.028, 0.041), (0.054, 0.078, 0.042), 2.0, "foot"),
          ("ell", (0.071, -0.066, 0.036), (0.049, 0.044, 0.035), 2.0, "foot")],
    joints=dict(shoulder=(0.118, 0.0, 0.535), elbow=(0.195, 0.004, 0.418), wrist=(0.23, -0.012, 0.31),
                hand_c=(0.24, -0.018, 0.266), hip=(0.068, 0.0, 0.28), knee=(0.069, -0.008, 0.172),
                ankle=(0.07, 0.0, 0.066), toe=(0.071, -0.108, 0.034), heel_y=0.045, ball_y=-0.06,
                chain=(0.2, 0.34, 0.455, 0.575, 0.95), hat_z=0.968),
    face=dict(eye_x=0.084, eye_z=0.748, eye_r=0.029, eye_shape=(1.0, 1.06, 0.55),
              catch=[(-0.36, 0.4, 0.27)], hidden_shine=False,
              mouth=dict(z=0.694, hw=0.019, curve=0.007, thick=0.0036),
              cheek=dict(x=0.124, z=0.706, r=0.042, amount=0.5), nose=None),
    hair=dict(cap=hairline(56, 82, 110), cap_thick=(0.006, 0.012), locks=_v1_locks(), tip_clamp=False,
              voxel=0.0042, smooth=2, faces=2400,
              tuft=[dict(path=[(180, 12, 0.0), (170, 4, 0.034), (10, 8, 0.058), (6, 18, 0.062)], w=0.036, th=0.02),
                    dict(path=[(180, 14, 0.0), (-160, 14, 0.03), (-130, 24, 0.04)], w=0.03, th=0.018),
                    dict(path=[(180, 14, 0.0), (160, 16, 0.028), (125, 25, 0.036)], w=0.03, th=0.018)],
              tuft_bone=((0, 0.035, 0.955), (0, 0.0, 1.03)),
              crown_light=(0.84, 0.95), tint=(0.9, 1.06)),
    colors=dict(foot=(0.66, 0.7, 0.84), leg=(0.93, 0.94, 0.97)),
    tris=dict(body=2300, head=1300, hand=240, foot=240),
    squash=0.55,
    walk=dict(D=0.42, duty=0.6, crouch=0.012, bob=0.0055, bob_lag=0.04, lift=0.034, heel=12, toe=16,
              lean=5, roll=1.5, sway=0.004, yaw=5, chest_yaw=6, arm=13, arm_fwd=2, arm_lag=0.05,
              elbow=(12, 12), raise_=4, nod=1.6, head_lag=0.08, sq=0.0),
)


# ---------------------------------------------------------------------------------------------- V2
def _v2_locks():
    """three very broad, soft felt panels: gentle lumps, not a lettuce."""
    hl = hairline(46, 80, 106)
    locks = []
    crown = (180, 10, 0.0)
    for az in (-120, 0, 120):
        a = math.radians(az)
        end = hl(a) + 2
        locks.append(dict(path=[crown, (az, end * 0.5, 0.002), (az + 6, end, -0.004)], w=0.13, th=0.016))
    return locks


V2 = dict(
    key="v2",
    title="V2 Woodland spirit",
    palette=dict(blue="#5d739c", green="#7da35e", peach="#f2c8b0", eye="#1b1613", shine="#ffffff",
                 thread="#5e3a31", blush=(1.0, 0.7, 0.68)),
    eye_rough=0.42,
    head_c=(0, 0, 0.775),
    head=[("ell", (0, 0, 0.775), (0.182, 0.17, 0.168), 2.0, "head"),
          ("ell", (0, -0.01, 0.735), (0.166, 0.154, 0.12), 2.0, "head")],
    torso=[("ell", (0, 0.004, 0.31), (0.132, 0.124, 0.19), 3.0, "torso"),
           ("ell", (0, 0.008, 0.47), (0.1, 0.098, 0.13), 3.0, "torso"),
           ("ball", (0, 0.01, 0.585), 0.06, 3.0, "torso")],
    arm=[("cap", (0.06, 0.0, 0.55), (0.17, 0.008, 0.44), 0.029, 7.0, "arm"),
         ("cap", (0.17, 0.008, 0.44), (0.196, -0.006, 0.335), 0.026, 7.0, "arm")],
    leg=[("cap", (0.058, 0.0, 0.17), (0.06, -0.002, 0.066), 0.046, 6.0, "leg")],
    hand=[("ell", (0.203, -0.012, 0.305), (0.029, 0.027, 0.035), 2.0, "hand"),
          ("ball", (0.189, -0.03, 0.312), 0.013, 2.0, "hand")],
    foot=[("ell", (0.06, -0.024, 0.034), (0.044, 0.062, 0.035), 2.0, "foot"),
          ("ell", (0.06, -0.052, 0.03), (0.04, 0.034, 0.03), 2.0, "foot")],
    joints=dict(shoulder=(0.095, 0.0, 0.535), elbow=(0.17, 0.008, 0.44), wrist=(0.196, -0.006, 0.335),
                hand_c=(0.203, -0.012, 0.305), hip=(0.058, 0.0, 0.19), knee=(0.059, -0.007, 0.128),
                ankle=(0.06, 0.0, 0.062), toe=(0.06, -0.088, 0.028), heel_y=0.035, ball_y=-0.052,
                chain=(0.14, 0.29, 0.44, 0.59, 0.95), hat_z=0.958),
    face=dict(eye_x=0.07, eye_z=0.76, eye_r=0.019, eye_shape=(0.78, 1.22, 0.42),
              catch=[], hidden_shine=True,
              mouth=dict(z=0.707, hw=0.009, curve=0.0032, thick=0.0028),
              cheek=dict(x=0.112, z=0.72, r=0.05, amount=0.55), nose=None),
    hair=dict(cap=hairline(46, 80, 106, fringe=(6, 3.4, -0.3)), cap_thick=(0.016, 0.03), cap_lumps=(0.005, 5),
              locks=[], tip_clamp=False, voxel=0.0045, smooth=6, faces=1400,
              tuft=[dict(path=[(180, 12, 0.0), (170, 2, 0.03), (-4, 14, 0.058), (-10, 32, 0.058), (-15, 46, 0.036)],
                         w=0.056, th=0.026),
                    dict(path=[(180, 14, 0.0), (70, 8, 0.03), (48, 24, 0.042)], w=0.034, th=0.02)],
              tuft_bone=((0, 0.03, 0.948), (0, -0.06, 0.99)),
              crown_light=(0.84, 0.95), tint=(0.92, 1.05)),
    colors=dict(foot=(0.7, 0.72, 0.82), leg=(0.94, 0.95, 0.97)),
    tris=dict(body=2000, head=1200, hand=200, foot=200),
    squash=0.45,
    walk=dict(D=0.28, duty=0.54, crouch=0.012, bob=0.007, bob_lag=0.06, lift=0.045, heel=-10, toe=24,
              lean=13, roll=1.0, sway=0.003, yaw=4, chest_yaw=4, arm=11, arm_fwd=9, arm_lag=0.1,
              elbow=(20, 10), raise_=7, nod=1.6, head_lag=0.12, sq=0.0, head_keep=0.2),
)


# ---------------------------------------------------------------------------------------------- V3
def _v3_locks():
    """a crest swept back from the forehead: parallel bands over the crown (so it stays broad from the
    front), riding highest over the top and flowing out behind the head."""
    locks = []
    for u in (-26, -17, -8.5, 0, 8.5, 17, 26):
        m = 1.0 - abs(u) / 34.0
        locks.append(dict(path=[("s", u, 32, 0.0), ("s", u * 1.02, 58, 0.018 + 0.014 * m),
                                ("s", u * 1.04, 92, 0.034 + 0.03 * m), ("s", u * 1.02, 124, 0.036 + 0.03 * m),
                                ("s", u * 0.96, 148, 0.022 + 0.02 * m), ("s", u * 0.9, 166, 0.008 + 0.006 * m)],
                          w=0.033, th=0.034 + 0.006 * m, round_start=True))
    hl = hairline(52, 90, 118)
    for az in range(70, 300, 32):
        a = math.radians(az)
        locks.append(dict(path=[(az * 0.5 + 90, 26, 0.012), (az, hl(a) * 0.64, 0.006), (az + 4, hl(a) + 2, -0.002)],
                          w=0.056, th=0.026))
    return locks


V3 = dict(
    key="v3",
    title="V3 Classic crafted",
    palette=dict(blue="#2f59c4", green="#4bb33b", peach="#f8c29f", eye="#15100e", shine="#ffffff",
                 thread="#6b3626", blush=(1.0, 0.75, 0.7)),
    eye_rough=0.18,
    head_c=(0, 0, 0.772),
    head=[("ell", (0, 0, 0.772), (0.126, 0.124, 0.124), 2.0, "head"),
          ("ell", (0, -0.012, 0.745), (0.114, 0.11, 0.09), 2.0, "head"),
          ("ell", (0, -0.13, 0.748), (0.036, 0.032, 0.031), 3.0, "head")],
    robe=dict(profile=[(0.0, 0.668), (0.04, 0.665), (0.072, 0.652), (0.096, 0.632), (0.112, 0.604),
                       (0.119, 0.565), (0.121, 0.51), (0.124, 0.45), (0.13, 0.39), (0.139, 0.33),
                       (0.15, 0.27), (0.161, 0.215), (0.167, 0.19), (0.164, 0.174), (0.15, 0.167),
                       (0.11, 0.178), (0.0, 0.2)], depth=0.84, hem_z=0.176),
    torso=[("ell", (0, 0.0, 0.3), (0.15, 0.13, 0.13), 3.0, "torso"),        # ghost: skin weighting only
           ("ell", (0, 0.0, 0.52), (0.11, 0.095, 0.16), 3.0, "torso")],
    arm=[("cap", (0.08, 0.0, 0.59), (0.162, 0.004, 0.482), 0.033, 7.0, "arm"),
         ("cap", (0.162, 0.004, 0.482), (0.186, -0.01, 0.385), 0.03, 7.0, "arm")],
    leg=[("cap", (0.058, 0.0, 0.33), (0.06, -0.002, 0.062), 0.037, 6.0, "leg")],
    hand=[("ell", (0.192, -0.016, 0.352), (0.031, 0.029, 0.037), 2.0, "hand"),
          ("ball", (0.176, -0.036, 0.36), 0.014, 2.0, "hand")],
    foot=[("ell", (0.06, -0.02, 0.032), (0.038, 0.058, 0.032), 2.0, "foot"),
          ("ell", (0.06, -0.048, 0.028), (0.034, 0.031, 0.027), 2.0, "foot")],
    joints=dict(shoulder=(0.1, 0.0, 0.59), elbow=(0.162, 0.004, 0.482), wrist=(0.186, -0.01, 0.385),
                hand_c=(0.192, -0.016, 0.352), hip=(0.058, 0.0, 0.33), knee=(0.059, -0.008, 0.195),
                ankle=(0.06, 0.0, 0.058), toe=(0.06, -0.075, 0.024), heel_y=0.032, ball_y=-0.045,
                chain=(0.22, 0.37, 0.5, 0.648, 0.9), hat_z=0.985),
    face=dict(eye_x=0.05, eye_z=0.784, eye_r=0.018, eye_shape=(0.86, 1.14, 0.5),
              catch=[(-0.32, 0.36, 0.3)], hidden_shine=False,
              mouth=dict(z=0.703, hw=0.019, curve=0.006, thick=0.0033),
              cheek=dict(x=0.084, z=0.738, r=0.03, amount=0.25), nose=True),
    hair=dict(cap=hairline(52, 88, 118), cap_thick=(0.012, 0.02), locks=_v3_locks(), tip_clamp=False,
              voxel=0.0042, smooth=2, faces=2400,
              tuft=[dict(path=[("s", 0, 112, 0.05), ("s", 0, 138, 0.06), ("s", 0, 158, 0.075), ("s", 0, 170, 0.1)],
                         w=0.04, th=0.026),
                    dict(path=[("s", 12, 116, 0.044), ("s", 13, 140, 0.05), ("s", 14, 160, 0.066)], w=0.032, th=0.022),
                    dict(path=[("s", -12, 116, 0.044), ("s", -13, 140, 0.05), ("s", -14, 160, 0.066)], w=0.032, th=0.022)],
              tuft_bone=((0, 0.1, 0.9), (0, 0.19, 0.87)),
              crown_light=(0.82, 0.96), tint=(0.88, 1.08)),
    colors=dict(foot=(0.6, 0.64, 0.78), leg=(0.78, 0.8, 0.9)),
    tris=dict(body=2300, head=1000, hand=180, foot=180, leg=300),
    squash=0.5,
    walk=dict(D=0.4, duty=0.6, crouch=0.01, bob=0.007, bob_lag=0.03, lift=0.03, heel=14, toe=16,
              lean=2.5, roll=1.2, sway=0.004, yaw=6, chest_yaw=7, arm=24, arm_fwd=3, arm_lag=0.04,
              elbow=(8, 14), raise_=3, nod=1.4, head_lag=0.06, sq=0.0),
)

VARIANTS = {"v1": V1, "v2": V2, "v3": V3}
