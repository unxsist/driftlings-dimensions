# The website's footage

Everything moving on driftlings.example is the Godot game, rendered frame by frame at a
fixed 30 fps (`godot-shot --fixed-fps 30 … --clip <dir>`; see the options at the top of
`godot/src/Main.cs`: `--clip`, `--clip-frames`, `--orbit`, `--sway`, `--clean`, `--follow`), then
encoded as seamless loops. Frames and logs go to `~/.cache/site2/clips/`.

1. `clips.sh`: the hero (the title island, `--title --clean`), each world and the galaxy.
2. `skills.sh`: the skills' close-ups (the camera on the Driftling doing it; the moments come
   from the levels' own solutions).
3. `encode.sh <frames dir> <out base> <width> [lead frames]`: a loop whose last seconds fade into
   its start, as VP9 WebM and H.264 MP4, plus a poster (`FADE`, `CRF_WEBM`, `CRF_MP4` tune it);
   `encode-rest.sh` runs it for the worlds and the galaxy as they finish.
4. `cards.mjs` (Chromium: the trailer's title cards set in Fredoka) and `trailer.py` (the edit, on
   the game's title theme) make `apps/game/public/site/trailer.*`.

Keep each file under Cloudflare's 25 MiB per-asset limit. Run renders when nothing else needs the
capture lock: on this machine (software Vulkan) a 16 s hero takes about 20 minutes.
