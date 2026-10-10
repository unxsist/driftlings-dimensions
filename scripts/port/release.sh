#!/usr/bin/env bash
# The Godot slice as test builds: Linux, Windows and macOS, zipped with the testing notes, in
# build/. Needs the .NET export templates (~/.local/share/godot/export_templates/4.7.2.stable.mono).
#   scripts/port/release.sh [version]
set -euo pipefail
cd "$(dirname "$0")/../.."
V="${1:-0.3.0}"
# A temp folder of its own: the .NET publish copies the game's assemblies through it, and a shared
# /tmp that's full makes the export fail ("Disk quota exceeded").
export TMPDIR="$HOME/.cache/godot-tmp"
mkdir -p "$TMPDIR"
scripts/port/sync-data.sh
dotnet10 build godot/Driftlings.csproj -nologo -v quiet -warnaserror
godot-net --headless --path godot --import >/dev/null 2>&1 || true
# Every island baked ahead (World/BakedIslands.cs): a level then loads without its bake.
godot-net --headless --path godot -- --bake-islands 2>&1 | grep "\[islands\]"
rm -rf build && mkdir -p build/linux build/windows build/macos
for p in Linux Windows macOS; do
  echo "== $p"
  # (Export from an editor with a display, off-screen, so the shader baker has a GPU device to bake
  # with: a headless one skips it. The build is the release template, not debug.)
  # macOS stays headless: its shaders (Metal) can only be baked on a Mac, and exported from a
  # display here its app comes out with an empty executable.
  # It also splits and re-signs the universal binary under /tmp, several hundred MB: in a shared
  # /tmp that fills up, the app comes out cut short without a word, so it gets a /tmp of its own.
  if [ "$p" = macOS ]; then
    mkdir -p "$HOME/.cache/godot-tmp"
    run=(unshare -rm sh -c 'mount --bind "$HOME/.cache/godot-tmp" /tmp && exec "$0" "$@"' godot-net --headless)
  else run=(godot-shot); fi
  "${run[@]}" --path godot --export-release "$p" 2>&1 | grep -E "ERROR|error|baking_shaders.*(Started|DONE)|savepack.*DONE" | grep -v "^$" | tail -6 || true
done
cp godot/release/TESTING.md build/linux/ && cp godot/release/TESTING.md build/windows/
(cd build/linux && zip -qr "../driftlings-godot-$V-linux.zip" .)
(cd build/windows && zip -qr "../driftlings-godot-$V-windows.zip" .)
# macOS: Godot writes a zip with the .app; add the notes to it.
if [ -f build/macos/Driftlings.zip ]; then
  cp build/macos/Driftlings.zip "build/driftlings-godot-$V-macos.zip"
  (cd godot/release && zip -q "../../build/driftlings-godot-$V-macos.zip" TESTING.md)
fi
# The build's islands all current (a stale one would be baked again at load: slower, never wrong).
(cd build/linux && ./Driftlings.x86_64 --headless -- --check-islands 2>&1 | grep "\[islands\]") || { echo "stale island bakes in the build" >&2; exit 1; }
# A whole macOS app: its universal binary as long as its slices say (a short one won't start).
python3 - "build/driftlings-godot-$V-macos.zip" <<'PY'
import struct, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
exe = next(n for n in z.namelist() if "/Contents/MacOS/" in n and not n.endswith("/"))
data = z.read(exe)
n = struct.unpack(">I", data[4:8])[0]
end = max(sum(struct.unpack(">II", data[16 + i * 20:24 + i * 20])) for i in range(n))
sign = any(n.endswith("_CodeSignature/CodeResources") and z.getinfo(n).file_size > 0 for n in z.namelist())
print(f"macOS: {len(data)} bytes, slices end at {end}, signed: {sign}")
sys.exit(0 if len(data) >= end and sign else 1)
PY
ls -la build/*.zip
