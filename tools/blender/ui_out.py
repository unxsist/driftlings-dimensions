"""Where the UI kit renders go, and how they're packed for the web.

Blender writes full-quality PNGs to tools/blender/.ui_stage/ (not committed); `pack()` turns each
into a WebP in apps/game/public/ui/kit/ (lossy colour, lossless-ish alpha), which is what the game
loads. Keeping the stage lets a piece be re-packed (or post-processed, e.g. the ghost head) without
re-rendering it.
"""
import os
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
STAGE = os.path.join(HERE, ".ui_stage")
KIT = os.path.join(REPO, "apps", "game", "public", "ui", "kit")
os.makedirs(STAGE, exist_ok=True)
os.makedirs(KIT, exist_ok=True)


def staged(name):
    return os.path.join(STAGE, f"{name}.png")


def pack(name, q=86, src=None):
    """Stage PNG -> kit WebP."""
    src = src or staged(name)
    out = os.path.join(KIT, f"{name}.webp")
    subprocess.run(["cwebp", "-quiet", "-q", str(q), "-alpha_q", "100", "-m", "6", "-exact", src, "-o", out], check=True)
    print("PACK", name, os.path.getsize(out) // 1024, "KB", flush=True)
    return out


def magick(*args):
    subprocess.run(["magick", *args], check=True)
