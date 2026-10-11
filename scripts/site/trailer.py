#!/usr/bin/env python3
"""The trailer, cut from the game's own footage (the website's clips), on the game's title theme.
Shots cross-dissolve; title cards in Fredoka; the logo at the end. 1600x900, 30 fps."""
import subprocess, os
C = os.path.expanduser("~/.cache/site2/clips")
OUT = "apps/game/public/site/trailer"
FONT = "godot/ui/fonts/Fredoka.ttf"
LOGO = os.path.expanduser("~/.cache/site2/logo.png")
FADE = 0.4
# (clip folder, first frame, frames, card or None)
SHOTS = [
    ("hero", 90, 210, "home"),
    ("skill-builder", 20, 78, "guide"),
    ("skill-climber", 30, 72, None),
    ("skill-floater", 30, 72, None),
    ("skill-kite", 20, 72, None),
    ("skill-basher", 30, 72, None),
    ("skill-digger", 20, 72, None),
    ("meadow", 20, 84, "worlds"),
    ("caverns", 20, 75, None),
    ("cloud", 20, 75, None),
    ("mushroom", 20, 75, None),
    ("cove", 20, 75, None),
    ("galaxy", 20, 96, "galaxy"),
    ("hero", 300, 165, "END"),
]
args, chains = ["ffmpeg", "-loglevel", "error", "-y"], []
for i, (d, start, n, _) in enumerate(SHOTS):
    args += ["-framerate", "30", "-start_number", str(start), "-i", f"{C}/{d}/f%04d.png"]
args += ["-loop", "1", "-framerate", "30", "-i", LOGO, "-i", "godot/assets/audio/music_title.ogg"]
logo_in, music_in = len(SHOTS), len(SHOTS) + 1
CARDS = os.path.expanduser("~/.cache/site2/cards")
card_in = {}
for i, (_, _, n, text) in enumerate(SHOTS):
    if text:
        name = "soon" if text == "END" else text
        card_in[i] = len(SHOTS) + 2 + len(card_in)
        args += ["-loop", "1", "-framerate", "30", "-i", f"{CARDS}/{name}.png"]
def card(text, dur, y="h*0.78", size=64):
    t = text.replace(":", "\\:").replace("'", "’")
    a = f"if(lt(t,0.5),0,if(lt(t,1.1),(t-0.5)/0.6,if(lt(t,{dur-0.7}),1,max(0,({dur-0.1}-t)/0.6))))"
    return (f",drawtext=fontfile={FONT}:text='{t}':fontsize={size}:fontcolor=white:alpha='{a}':x=(w-text_w)/2:y={y}"
            f":shadowcolor=0x14082a@0.7:shadowx=0:shadowy=3")
def fades(dur):
    return f"format=rgba,fade=t=in:st=0.5:d=0.6:alpha=1,fade=t=out:st={dur - 0.7:.2f}:d=0.6:alpha=1"
for i, (d, start, n, text) in enumerate(SHOTS):
    dur = n / 30
    f = f"[{i}]trim=end_frame={n},setpts=PTS-STARTPTS,scale=1600:900:flags=lanczos,setsar=1,fps=30,format=yuv420p"
    if text == "END":
        f += f",eq=brightness=-0.14:saturation=0.85[e{i}];"
        f += f"[{logo_in}]trim=end_frame={n},setpts=PTS-STARTPTS,scale=600:-1,format=rgba,fade=t=in:st=0.6:d=1.0:alpha=1[lg];"
        f += f"[{card_in[i]}]trim=end_frame={n},setpts=PTS-STARTPTS,format=rgba,fade=t=in:st=1.4:d=0.8:alpha=1[c{i}];"
        f += f"[e{i}][lg]overlay=(W-w)/2:90:shortest=1[l{i}];[l{i}][c{i}]overlay=0:H*0.66:shortest=1,format=yuv420p[s{i}]"
    elif text:
        f += f"[b{i}];[{card_in[i]}]trim=end_frame={n},setpts=PTS-STARTPTS,{fades(dur)}[c{i}];[b{i}][c{i}]overlay=0:H*0.68:shortest=1,format=yuv420p[s{i}]"
    else:
        f += f"[s{i}]"
    chains.append(f)
durs = [n / 30 for _, _, n, _ in SHOTS]
prev, t = "s0", durs[0]
for i in range(1, len(SHOTS)):
    off = t - FADE
    chains.append(f"[{prev}][s{i}]xfade=transition=fade:duration={FADE}:offset={off:.3f}[x{i}]")
    prev, t = f"x{i}", off + durs[i]
total = t
chains.append(f"[{prev}]fade=t=in:st=0:d=1.2,fade=t=out:st={total - 1.4:.3f}:d=1.4,format=yuv420p[v]")
chains.append(f"[{music_in}]atrim=0:{total:.3f},afade=t=in:d=1.5,afade=t=out:st={total - 3:.3f}:d=3,volume=0.9[a]")
fc = ";".join(chains)
common = args + ["-filter_complex", fc, "-map", "[v]", "-map", "[a]"]
subprocess.run(common + ["-c:v", "libx264", "-crf", "29", "-preset", "slow", "-profile:v", "high", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", OUT + ".mp4"], check=True)
subprocess.run(common + ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "42", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2", "-c:a", "libopus", "-b:a", "128k", OUT + ".webm"], check=True)
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", "3", "-i", OUT + ".mp4", "-frames:v", "1", "-q:v", "3", OUT + ".jpg"], check=True)
print(f"trailer {total:.1f} s")
