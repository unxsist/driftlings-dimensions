"""Procedural animation definitions for the plush lemming.

Every animation is a function f(ph) -> pose, ph in [0, 1] over the clip.
A pose is {bone: {"r": (x, y, z) deg, "t": (x, y, z), "s": (x, y, z), "ls": (x, y, z)}} where
rotations/translations/scales are given in *armature axes* (Blender: X = lemming's left, Y = back, Z = up)
and converted to bone-local space by the baker:
  +r.x pitches forward (nod / lean forward), +r.y rolls toward the lemming's left, +r.z yaws to its left.
"ls" is a raw local scale (used for the eye/mouth bones: local Z = up).
Loops are written with integer-frequency sin/cos so frame 0 == last frame.
"""
import math

TAU = 2 * math.pi

# variant styling (set by configure(); the defaults reproduce the original v0 clips exactly)
SQUASH = 1.0      # multiplier on every squash & stretch amount
WALK = None       # dict of walk-style parameters -> the IK walk replaces the legacy walk
IKR = None        # rest geometry for the IK walk (see lemming_variant_model.ik_rig)
IK_STATS = {"stretch": 0.0}


def configure(squash=1.0, walk=None, rig=None):
    global SQUASH, WALK, IKR
    SQUASH, WALK, IKR = squash, (dict(walk) if walk else None), rig
    if WALK:
        fit_walk()


def fit_walk(limit=0.985):
    """keep the planted feet reachable: deepen the crouch a little (max 3 cm), then shorten the stride."""
    for _ in range(80):
        IK_STATS["stretch"] = 0.0
        for f in range(30):
            walk_ik(f / 30)
        if IK_STATS["stretch"] <= limit:
            break
        if WALK["crouch"] < 0.03:
            WALK["crouch"] += 0.002
        else:
            WALK["D"] *= 0.97
    print("WALKFIT D=%.3f crouch=%.3f stretch=%.3f" % (WALK["D"], WALK["crouch"], IK_STATS["stretch"]))


def sn(x):
    return math.sin(TAU * x)


def cs(x):
    return math.cos(TAU * x)


def ss(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def bump(ph, c, w):
    """smooth 0..1..0 bump centred at c with half-width w."""
    d = abs(ph - c) / w
    return 0.0 if d >= 1 else 0.5 + 0.5 * math.cos(math.pi * d)


def track(ph, keys):
    """piecewise ease-in-out interpolation through [(t, v), ...]."""
    if ph <= keys[0][0]:
        return keys[0][1]
    for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
        if ph <= t1:
            u = ss((ph - t0) / max(t1 - t0, 1e-6))
            return v0 + (v1 - v0) * u
    return keys[-1][1]


# ---------------------------------------------------------------- pose builders
def add(p, bone, key, v):
    d = p.setdefault(bone, {})
    if key in ("r", "t") and key in d:
        d[key] = tuple(a + b for a, b in zip(d[key], v))
    else:
        d[key] = tuple(v)


def body(p, bob=0.0, sq=1.0, x=0.0, y=0.0, lean=0.0, roll=0.0, yaw=0.0, scale=1.0,
         spine=None, chest=None):
    sq = 1.0 + (sq - 1.0) * SQUASH
    w = scale / math.sqrt(max(sq, 1e-3))
    add(p, "root", "t", (x, y, bob))
    add(p, "root", "s", (w, w, scale * sq))
    add(p, "hips", "r", (lean * 0.3, roll, yaw * 0.5))
    add(p, "spine", "r", (lean * 0.35, roll * 0.25, yaw * 0.25))
    add(p, "chest", "r", (lean * 0.35, roll * 0.1, yaw * 0.25))
    # plush squash lives mostly in the soft body: the head only takes ~40% of it
    if abs(sq - 1.0) > 1e-4:
        hw = w / scale
        add(p, "head", "s", (hw ** -0.6, hw ** -0.6, sq ** -0.6))
    if spine:
        add(p, "spine", "r", spine)
    if chest:
        add(p, "chest", "r", chest)


def head(p, nod=0.0, tilt=0.0, turn=0.0):
    add(p, "head", "r", (nod, tilt, turn))


def arm(p, side, swing=0.0, raise_=0.0, bend=0.0, hand=0.0, twist=0.0, wave=0.0):
    """swing: forward (+) / back (-); raise_: out to the side/up; bend: elbow (+ brings hand forward/up);
    hand: wrist curl; twist: rotate around vertical; wave: forearm side-to-side."""
    s = 1 if side == "L" else -1
    add(p, "upperarm_" + side, "r", (-swing, -raise_ * s, twist * s))
    add(p, "forearm_" + side, "r", (-bend, -wave * s, 0))
    add(p, "hand_" + side, "r", (-hand, 0, 0))


def leg(p, side, swing=0.0, knee=0.0, foot=0.0, spread=0.0):
    """swing forward (+); knee bend (+ = shin back); foot (+ = toes down); spread outward (+)."""
    s = 1 if side == "L" else -1
    add(p, "thigh_" + side, "r", (-swing, -spread * s, 0))
    add(p, "shin_" + side, "r", (knee, 0, 0))
    add(p, "foot_" + side, "r", (foot, 0, 0))


def eyes(p, open_=1.0, wide=1.0):
    for side in ("L", "R"):
        add(p, "eye_" + side, "ls", (wide, 1.0, max(0.06, open_) * wide))


def mouth(p, w=1.0, h=1.0):
    add(p, "mouth", "ls", (w, 1.0, h))


def blink(ph, *centres, w=0.03):
    b = 0.0
    for c in centres:
        b = max(b, bump(ph, c, w))
    return 1.0 - 0.94 * b


# ---------------------------------------------------------------- animations
def walk(ph):
    p = {}
    stride = sn(ph)                 # +1: left leg forward
    liftL = max(0.0, cs(ph)) ** 1.3  # left leg swinging forward -> in the air
    liftR = max(0.0, -cs(ph)) ** 1.3
    bounce = cs(2 * ph)             # +1 passing (high), -1 contact (low)
    sq = 1.0 + 0.05 * cs(2 * ph - 0.07)
    roll = -9.0 * cs(ph)            # rock over the stance leg
    body(p, bob=0.012 + 0.014 * bounce, sq=sq, x=0.012 * (-cs(ph)), lean=9, roll=roll, yaw=-8 * stride,
         chest=(0, 0, 11 * stride))
    head(p, nod=-2 - 3 * cs(2 * ph - 0.12), tilt=-roll * 0.55, turn=-2 * stride)
    leg(p, "L", swing=27 * stride, knee=42 * liftL, foot=-10 * stride + 10 * liftL, spread=-roll * 0.8)
    leg(p, "R", swing=-27 * stride, knee=42 * liftR, foot=10 * stride + 10 * liftR, spread=roll * 0.8)
    arm(p, "L", swing=-30 * stride, raise_=14 + 4 * bounce, bend=22 + 10 * max(0, -stride))
    arm(p, "R", swing=30 * stride, raise_=14 + 4 * bounce, bend=22 + 10 * max(0, stride))
    eyes(p)
    return p


def idle(ph):
    p = {}
    b = sn(ph)
    body(p, sq=1.0 + 0.02 * b, roll=2.2 * sn(ph + 0.15), lean=1.5, chest=(-1.5 * b, 0, 0))
    head(p, nod=1.5 * sn(ph + 0.2), tilt=3.0 * sn(ph + 0.35), turn=2 * sn(ph + 0.6))
    for sd in ("L", "R"):
        arm(p, sd, swing=3 * sn(ph + 0.1), raise_=6 + 3 * b, bend=14)
        leg(p, sd)
    eyes(p, blink(ph, 0.68))
    return p


def idle_look(ph):
    p = {}
    turn = track(ph, [(0, 0), (0.1, 0), (0.22, 40), (0.42, 40), (0.56, -38), (0.76, -38), (0.9, 0), (1, 0)])
    tilt = track(ph, [(0, 0), (0.1, 0), (0.22, 9), (0.42, 9), (0.56, -8), (0.76, -8), (0.9, 0), (1, 0)])
    lean = track(ph, [(0, 1), (0.25, 7), (0.4, 7), (0.6, 7), (0.75, 7), (0.9, 1), (1, 1)])
    body(p, sq=1.0 + 0.012 * sn(ph * 3), lean=lean, yaw=turn * 0.3)
    head(p, nod=2 - lean * 0.4, tilt=tilt, turn=turn * 0.75)
    for sd in ("L", "R"):
        arm(p, sd, raise_=5, bend=16, swing=2)
        leg(p, sd)
    # little curious hands-behind-the-back fidget on the second look
    eyes(p, blink(ph, 0.16, 0.5, 0.93))
    return p


def idle_yawn(ph):
    p = {}
    e = track(ph, [(0, 0), (0.12, 0), (0.35, 1), (0.6, 1), (0.8, 0), (1, 0)])
    shake = math.sin(ph * TAU * 6) * bump(ph, 0.86, 0.08)
    body(p, sq=1.0 + 0.09 * e, lean=-9 * e, chest=(-6 * e, 0, 0))
    head(p, nod=-22 * e, tilt=6 * e, turn=10 * shake)
    for sd in ("L", "R"):
        arm(p, sd, raise_=8 + 104 * e, swing=26 * e, bend=16 + 4 * e, hand=-14 * e)
        leg(p, sd, foot=-6 * e)
    eyes(p, 1.0 - 0.94 * track(ph, [(0, 0), (0.2, 0), (0.3, 1), (0.66, 1), (0.74, 0), (1, 0)]))
    mouth(p, 1 - 0.35 * e, 1 + 2.4 * e)
    return p


def fall(ph):
    p = {}
    body(p, sq=1.05, lean=-4, roll=5 * sn(ph))
    head(p, nod=8, tilt=5 * sn(ph + 0.25))
    arm(p, "L", raise_=98 + 22 * sn(2 * ph), swing=22 + 14 * sn(2 * ph + 0.25), bend=24 + 18 * sn(2 * ph + 0.3))
    arm(p, "R", raise_=98 + 22 * sn(2 * ph + 0.5), swing=22 + 14 * sn(2 * ph + 0.75), bend=24 + 18 * sn(2 * ph + 0.8))
    leg(p, "L", swing=24 * sn(2 * ph), knee=30 + 22 * sn(2 * ph + 0.25), foot=14, spread=6)
    leg(p, "R", swing=24 * sn(2 * ph + 0.5), knee=30 + 22 * sn(2 * ph + 0.75), foot=14, spread=6)
    eyes(p, 1.0, 1.15)
    mouth(p, 0.7, 2.2)
    return p


def float_(ph):
    p = {}
    sway = sn(ph)
    body(p, bob=0.012 * sn(2 * ph), roll=5 * sway, lean=-3, chest=(0, 0, 0))
    head(p, nod=-6 + 2 * sn(ph + 0.3), tilt=-4 - 3 * sway, turn=4 * sn(ph + 0.1))
    arm(p, "R", raise_=116, swing=16, bend=28, hand=0)
    arm(p, "L", raise_=34 + 8 * sn(ph + 0.2), swing=8 * sn(ph + 0.35), bend=20)
    leg(p, "L", swing=10 * sn(ph + 0.25), knee=12 + 8 * sn(ph + 0.5), foot=28)
    leg(p, "R", swing=10 * sn(ph + 0.75), knee=12 + 8 * sn(ph), foot=28)
    eyes(p, blink(ph, 0.4))
    return p


def land(ph):
    p = {}
    sq = track(ph, [(0, 0.8), (0.14, 0.77), (0.38, 1.08), (0.58, 0.96), (0.78, 1.02), (1, 1)])
    k = track(ph, [(0, 1), (0.14, 1), (0.45, 0), (1, 0)])
    body(p, bob=-0.02 * k, sq=sq, lean=8 * k)
    head(p, nod=-4 * k - 4 * bump(ph, 0.45, 0.2))
    for sd in ("L", "R"):
        arm(p, sd, raise_=track(ph, [(0, 70), (0.2, 75), (0.5, 20), (0.75, 5), (1, 0)]), bend=20 * k + 10,
            swing=10 * k)
        leg(p, sd, swing=18 * k, knee=36 * k, foot=-10 * k, spread=5 * k)
    eyes(p, track(ph, [(0, 0.2), (0.2, 0.2), (0.4, 1.1), (0.6, 1), (1, 1)]))
    return p


def dig(ph):
    p = {}
    c = cs(ph)                     # +1 hands up at chest, -1 scooping low
    body(p, bob=-0.03 + 0.01 * c, sq=1.0 - 0.03 * c, lean=15 - 5 * c)
    head(p, nod=-4 - 3 * c, tilt=3 * sn(ph))
    for sd, o in (("L", 0.0), ("R", 0.04)):
        cc = cs(ph - o)
        arm(p, sd, swing=48 - 30 * cc, raise_=10 + 8 * cc, bend=46 + 44 * cc, hand=-15 * cc)
        leg(p, sd, swing=22, knee=40, foot=-14, spread=10)
    eyes(p, 0.9)
    return p


def bash(ph):
    p = {}
    eR = bump(ph, 0.2, 0.2)
    eL = bump(ph, 0.7, 0.2)
    body(p, bob=-0.01, lean=14 + 6 * (eR + eL), yaw=16 * (eR - eL), sq=1.0 - 0.03 * (eR + eL))
    head(p, nod=4, turn=-8 * (eR - eL))
    arm(p, "R", swing=18 + 72 * eR, raise_=12 + 10 * eR, bend=85 * (1 - eR) + 8, hand=-10 * eR)
    arm(p, "L", swing=18 + 72 * eL, raise_=12 + 10 * eL, bend=85 * (1 - eL) + 8, hand=-10 * eL)
    leg(p, "L", swing=14, knee=24, foot=-6, spread=6)
    leg(p, "R", swing=-12, knee=18, foot=4, spread=6)
    eyes(p, 0.85)
    return p


def build(ph):
    p = {}
    # 0-.3 reach to the side for a plank, .3-.62 carry & lay it in front, .62-.82 pat pat, .82-1 straighten
    lean = track(ph, [(0, 3), (0.25, 7), (0.5, 19), (0.62, 20), (0.82, 17), (1, 3)])
    yaw = track(ph, [(0, 0), (0.22, -22), (0.34, -16), (0.5, 0), (1, 0)])
    swing = track(ph, [(0, 10), (0.22, 30), (0.38, 40), (0.52, 68), (0.62, 62), (0.82, 60), (1, 10)])
    bend = track(ph, [(0, 20), (0.22, 40), (0.38, 60), (0.52, 18), (0.62, 20), (0.82, 22), (1, 20)])
    pat = sn(ph * 4) * bump(ph, 0.72, 0.1)
    body(p, bob=-0.02 * ss(lean / 20), lean=lean, yaw=yaw, sq=1.0 - 0.02 * pat)
    head(p, nod=-lean * 0.25, turn=yaw * 0.5, tilt=4 * bump(ph, 0.72, 0.12))
    for sd in ("L", "R"):
        arm(p, sd, swing=swing + 10 * pat, raise_=18 - 6 * ss(lean / 20), bend=bend - 12 * pat)
        leg(p, sd, swing=10 * ss(lean / 20), knee=24 * ss(lean / 20), foot=-8 * ss(lean / 20))
    eyes(p, blink(ph, 0.9) * 0.95)
    return p


def block(ph):
    p = {}
    tap = max(0.0, sn(4 * ph)) ** 2
    body(p, bob=0.004 * tap, lean=-5, chest=(-5, 0, 0), sq=1.0 + 0.012 * sn(2 * ph))
    head(p, nod=7, turn=5 * sn(ph), tilt=2 * sn(2 * ph))
    for sd in ("L", "R"):
        arm(p, sd, raise_=84 + 3 * sn(ph + (0 if sd == "L" else 0.5)), swing=-6, bend=10, hand=-25)
    leg(p, "L", spread=13, knee=4, foot=-2)
    leg(p, "R", spread=13, knee=4, foot=-26 * tap)
    eyes(p, 0.72)
    mouth(p, 0.8, 0.35)
    return p


def climb(ph):
    p = {}
    body(p, bob=0.02 * sn(2 * ph - 0.1), lean=6, roll=4 * sn(ph))
    head(p, nod=-14, tilt=-3 * sn(ph))
    arm(p, "L", swing=112 + 48 * sn(ph), raise_=18, bend=30 - 22 * sn(ph))
    arm(p, "R", swing=112 - 48 * sn(ph), raise_=18, bend=30 + 22 * sn(ph))
    leg(p, "L", swing=34 - 26 * sn(ph), knee=56 - 10 * sn(ph), foot=-6)
    leg(p, "R", swing=34 + 26 * sn(ph), knee=56 + 10 * sn(ph), foot=-6)
    eyes(p, 0.95)
    return p


def cheer(ph):
    p = {}
    sq = track(ph, [(0, 1), (0.14, 0.8), (0.24, 1.18), (0.4, 1.05), (0.56, 1.1), (0.64, 0.78), (0.76, 1.06),
                    (0.88, 0.98), (1, 1)])
    z = track(ph, [(0, 0), (0.16, 0), (0.28, 0.15), (0.4, 0.21), (0.52, 0.15), (0.62, 0), (1, 0)])
    up = track(ph, [(0, 0), (0.12, -0.15), (0.26, 1), (0.66, 1), (0.9, 0), (1, 0)])
    tuck = bump(ph, 0.4, 0.14)
    wave = math.sin(ph * TAU * 5) * bump(ph, 0.42, 0.18)
    body(p, bob=z, sq=sq, lean=track(ph, [(0, 0), (0.14, 12), (0.26, -8), (0.6, -4), (0.66, 10), (0.8, 0), (1, 0)]))
    head(p, nod=-10 * up + 6 * bump(ph, 0.64, 0.06), tilt=6 * wave)
    for sd, o in (("L", 0), ("R", 1)):
        arm(p, sd, raise_=8 + 106 * max(0, up), swing=-22 * max(0, -up) * 6 + 26 * up,
            bend=14 + 10 * up, wave=18 * wave * (1 if o else -1))
        leg(p, sd, swing=26 * tuck + 18 * bump(ph, 0.14, 0.08), knee=60 * tuck + 30 * bump(ph, 0.14, 0.08)
            + 26 * bump(ph, 0.66, 0.06), foot=20 * tuck)
    eyes(p, 1.0 - 0.72 * track(ph, [(0, 0), (0.22, 0), (0.3, 1), (0.8, 1), (0.9, 0), (1, 0)]))
    mouth(p, 1.15, 1.0 + 1.2 * up)
    return p


def wave(ph):
    p = {}
    e = track(ph, [(0, 0), (0.2, 1), (0.8, 1), (1, 0)])
    w = math.sin((ph - 0.2) / 0.6 * TAU * 3) * bump(ph, 0.5, 0.34) if 0.2 < ph < 0.8 else 0.0
    body(p, roll=-4 * e, sq=1.0 + 0.02 * e, lean=-2 * e)
    head(p, tilt=-9 * e, nod=-4 * e, turn=-6 * e)
    arm(p, "R", raise_=104 * e, swing=30 * e, bend=40 * e, wave=28 * w * e)
    arm(p, "L", raise_=6 * e, bend=16 + 10 * e)
    for sd in ("L", "R"):
        leg(p, sd)
    eyes(p, 1.0 - 0.6 * bump(ph, 0.5, 0.25))
    mouth(p, 1.1, 1.0 + 0.5 * e)
    return p


def shrug(ph):
    p = {}
    e = track(ph, [(0, 0), (0.28, 1), (0.64, 1), (1, 0)])
    body(p, sq=1.0 + 0.04 * e, bob=0.008 * e, chest=(-3 * e, 0, 0))
    head(p, tilt=13 * e, nod=-4 * e)
    for sd in ("L", "R"):
        arm(p, sd, raise_=22 * e, swing=18 * e, bend=72 * e, hand=-30 * e, twist=-30 * e)
    eyes(p, 1.0 - 0.9 * bump(ph, 0.45, 0.05))
    mouth(p, 0.9, 0.6)
    return p


def poof(ph):
    p = {}
    sq = track(ph, [(0, 1), (0.3, 0.68), (0.5, 1.28), (0.62, 1.1), (1, 1.0)])
    sc = track(ph, [(0, 1), (0.5, 1.02), (1, 0.02)])
    body(p, sq=sq, scale=sc, bob=0.06 * bump(ph, 0.55, 0.25))
    for sd in ("L", "R"):
        arm(p, sd, raise_=track(ph, [(0, 0), (0.3, 30), (0.5, 105), (1, 112)]), swing=20 * ss(ph * 2), bend=10)
        leg(p, sd, knee=30 * bump(ph, 0.3, 0.2))
    eyes(p, track(ph, [(0, 1), (0.28, 0.1), (0.48, 1.2), (1, 1.2)]), 1.1)
    mouth(p, 0.7, 2.0)
    return p


# ---------------------------------------------------------------- IK walk (variants)
def _foot_track(phi, W):
    """foot path in the (in-place) body frame for one leg. phi 0 = heel strike.
    returns (y offset, lift, pitch deg (+ = toes down)). y: -Y is forward."""
    D, beta = W["D"], W["duty"]
    S = D * beta                                   # stance sweep: body travels D per cycle
    hs, to = W["heel"], W["toe"]
    if phi < beta:
        u = phi / beta
        y = -S / 2 + S * u                         # planted: slides back at exactly the travel speed
        fp = -hs * (1 - ss(u / (0.2 if hs >= 0 else 0.28))) + to * ss((u - 0.62) / 0.38)
        return y, 0.0, fp
    u = (phi - beta) / (1 - beta)
    # ground-frame ease (zero speed at lift-off and touch-down) seen from the moving body
    y = S / 2 + D * (1 - beta) * u - D * ss(u)
    z = W["lift"] * math.sin(math.pi * u ** 0.85)
    fp = to + (-hs - to) * ss(u * 1.1)
    return y, z, fp


def _leg_ik(p, side, W):
    from mathutils import Vector, Euler, Matrix
    R = IKR
    s = 1 if side == "L" else -1
    HIP, KNEE, ANK = (Vector((v[0] * s, v[1], v[2])) for v in (R["hip"], R["knee"], R["ankle"]))
    phi = (p["_ph"] + (0.0 if side == "L" else 0.5)) % 1.0
    y, z, fp = _foot_track(phi, W)
    pivot = Vector((ANK.x, R["heel_y"] if fp < 0 else R["ball_y"], 0.0))
    ank_w = pivot + Vector((0, y, z)) + Matrix.Rotation(math.radians(fp), 3, 'X') @ (ANK - pivot)
    hr = p["hips"]["r"]
    Rh = Euler([math.radians(a) for a in hr], 'XYZ').to_matrix()
    t = Vector(p["root"]["t"])
    sc = p["root"]["s"]
    hh = Vector(R["hips_head"])
    q = ank_w - t
    q = Vector((q.x / sc[0], q.y / sc[1], q.z / sc[2]))
    A = hh + Rh.transposed() @ (q - hh)
    d = A - HIP
    L1, L2 = (KNEE - HIP).length, (ANK - KNEE).length
    dist = math.hypot(d.y, d.z)
    IK_STATS["stretch"] = max(IK_STATS["stretch"], dist / (L1 + L2))
    dist = max(abs(L1 - L2) + 1e-4, min(dist, (L1 + L2) * 0.9995))
    phi_ = math.atan2(d.y, -d.z)
    al = math.acos(max(-1, min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))))
    bk = math.acos(max(-1, min(1, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2))))
    th_t = phi_ - al
    th_s = th_t + (math.pi - bk)
    th_t0 = math.atan2(KNEE.y - HIP.y, -(KNEE.z - HIP.z))
    th_s0 = math.atan2(ANK.y - KNEE.y, -(ANK.z - KNEE.z))
    a = th_t - th_t0
    b = (th_s - th_s0) - a
    c = fp - hr[0] - math.degrees(th_s - th_s0)
    add(p, "thigh_" + side, "r", (math.degrees(a), 0, 0))
    add(p, "shin_" + side, "r", (math.degrees(b), 0, 0))
    add(p, "foot_" + side, "r", (c, 0, 0))


def walk_ik(ph):
    """planted-foot walk: feet stay put on the ground while the body travels W["D"] per cycle.
    Calm pelvis (small bob at mid-stance, tiny weight shift), counter-twisting chest, gentle arm
    swing with a little follow-through, head stabilised so the gaze stays level."""
    W = WALK
    p = {"_ph": ph}
    beta = W["duty"]
    mid = beta / 2
    bob = -W["crouch"] + W["bob"] * cs(2 * (ph - mid - W["bob_lag"]))
    side = cs(ph - mid)                            # +1: weight over the left foot
    yaw = -W["yaw"] * cs(ph)                       # left hip leads while the left foot is forward
    roll = W["roll"] * cs(ph - mid - 0.04)
    body(p, bob=bob, sq=1.0 + W["sq"] * cs(2 * (ph - mid)), x=W["sway"] * side, lean=W["lean"], roll=roll,
         yaw=yaw, chest=(0, 0, W["chest_yaw"] * cs(ph)))
    tot_yaw = yaw + W["chest_yaw"] * cs(ph)
    head(p, nod=-W.get("head_keep", 0.45) * W["lean"] + W["nod"] * cs(2 * (ph - mid - W["head_lag"])),
         tilt=-roll * 0.8, turn=-0.75 * tot_yaw)
    for sd, o in (("L", 0.0), ("R", 0.5)):
        sw = -cs(ph + o - W["arm_lag"])            # left arm forward while the right foot is forward
        e0, e1 = W["elbow"]
        arm(p, sd, swing=W["arm_fwd"] + W["arm"] * sw, raise_=W["raise_"], bend=e0 + e1 * max(0.0, sw),
            hand=4 * max(0.0, sw))
    _leg_ik(p, "L", W)
    _leg_ik(p, "R", W)
    eyes(p)
    del p["_ph"]
    return p


def anim_table():
    """ANIMS with the variant walk swapped in when configure(walk=...) was called."""
    if WALK is None:
        return ANIMS
    t = dict(ANIMS)
    t["walk"] = (walk_ik, 30, True)
    return t


# name: (fn, frames, loop, extras)
ANIMS = {
    "walk": (walk, 30, True),
    "idle": (idle, 60, True),
    "idle_look": (idle_look, 90, True),
    "idle_yawn": (idle_yawn, 75, False),
    "fall": (fall, 20, True),
    "float": (float_, 60, True),
    "land": (land, 18, False),
    "dig": (dig, 30, True),
    "bash": (bash, 24, True),
    "build": (build, 40, True),
    "block": (block, 60, True),
    "climb": (climb, 30, True),
    "cheer": (cheer, 40, False),
    "wave": (wave, 45, False),
    "shrug": (shrug, 36, False),
    "poof": (poof, 20, False),
}


# prop bone orientation overrides (armature-space direction of the tool shaft, or None = follow hand)
def prop_dir(name, ph):
    if name == "float":
        return (0.06 * sn(ph), 0.0, 1.0)            # umbrella stays upright
    if name == "dig":
        a = math.radians(38 + 22 * cs(ph))           # shovel points down & forward
        return (0.0, -math.sin(a), -math.cos(a))
    if name == "bash":
        e = bump(ph, 0.2, 0.2)
        a = math.radians(10 + 95 * e)                # mallet swings from upright to forward
        return (0.0, -math.sin(a), math.cos(a))
    return None


# extra constant force on the tuft spring (armature space), e.g. wind while falling
TUFT_WIND = {"fall": (0.0, 0.0, 60.0), "float": (0.0, 3.0, 8.0)}
