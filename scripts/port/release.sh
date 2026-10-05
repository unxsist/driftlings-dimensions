#!/usr/bin/env bash
# The Godot slice as test builds: Linux, Windows and macOS, zipped with the testing notes, in
# build/. Needs the .NET export templates (~/.local/share/godot/export_templates/4.7.2.stable.mono).
#   scripts/port/release.sh [version]
set -euo pipefail
cd "$(dirname "$0")/../.."
V="${1:-0.1.0}"
scripts/port/sync-data.sh
dotnet10 build godot/Driftlings.csproj -nologo -v quiet -warnaserror
godot-net --headless --path godot --import >/dev/null 2>&1 || true
rm -rf build && mkdir -p build/linux build/windows build/macos
for p in Linux Windows macOS; do
  echo "== $p"
  # (Export from a headless editor; the build is the release template, not debug.)
  godot-net --headless --path godot --export-release "$p" 2>&1 | grep -E "ERROR|error|savepack|Export" | grep -v "^$" | tail -5 || true
done
cp godot/release/TESTING.md build/linux/ && cp godot/release/TESTING.md build/windows/
(cd build/linux && zip -qr "../driftlings-godot-$V-linux.zip" .)
(cd build/windows && zip -qr "../driftlings-godot-$V-windows.zip" .)
# macOS: Godot writes a zip with the .app; add the notes to it.
if [ -f build/macos/Driftlings.zip ]; then
  cp build/macos/Driftlings.zip "build/driftlings-godot-$V-macos.zip"
  (cd godot/release && zip -q "../../build/driftlings-godot-$V-macos.zip" TESTING.md)
fi
ls -la build/*.zip
