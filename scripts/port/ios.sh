#!/usr/bin/env bash
# The iPad build, made on a Mac (Godot exports C# to iOS only from macOS): builds the game,
# bakes the islands, exports a signed development .ipa with Xcode, and (with --install) puts it on
# an iPad connected by cable or on the same network. See docs/engine-port/IPAD.md for the setup.
#   scripts/port/ios.sh <team id> [--install] [--device <name or id>]
# The team id is the 10 characters Xcode shows under Settings › Accounts › your Apple ID's team
# (a free "Personal Team" works for your own iPad; its builds run for 7 days).
set -euo pipefail
cd "$(dirname "$0")/../.."

TEAM="${1:-}"
[ -n "$TEAM" ] && [ "${TEAM#-}" = "$TEAM" ] || { echo "usage: scripts/port/ios.sh <team id> [--install] [--device <name>]" >&2; exit 2; }
shift
INSTALL=0
DEVICE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --install) INSTALL=1 ;;
    --device) DEVICE="$2"; shift ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
  shift
done

GODOT="${GODOT:-/Applications/Godot_mono.app/Contents/MacOS/Godot}"
TEMPLATES="$HOME/Library/Application Support/Godot/export_templates/4.7.2.stable.mono"

# What it needs, each with what to do if it's missing.
[ "$(uname)" = Darwin ] || { echo "This runs on a Mac." >&2; exit 1; }
xcodebuild -version >/dev/null 2>&1 || { echo "Xcode is missing: install it from the App Store, open it once, then: xcode-select -s /Applications/Xcode.app" >&2; exit 1; }
command -v dotnet >/dev/null || { echo "The .NET 10 SDK is missing: https://dotnet.microsoft.com/download/dotnet/10.0" >&2; exit 1; }
dotnet --list-sdks | grep -q '^10\.' || { echo "The .NET 10 SDK is missing (dotnet --list-sdks)." >&2; exit 1; }
[ -x "$GODOT" ] || { echo "Godot 4.7.2 .NET not found at $GODOT (set GODOT=/path/to/Godot)." >&2; exit 1; }
"$GODOT" --version | grep -q '4.7.2.stable.mono' || { echo "Godot must be 4.7.2 .NET (found: $("$GODOT" --version))." >&2; exit 1; }
[ -f "$TEMPLATES/ios.zip" ] || { echo "The iOS export templates are missing: in Godot, Editor › Manage Export Templates › Download (4.7.2.stable.mono)." >&2; exit 1; }

echo "== The game"
scripts/port/sync-data.sh
dotnet build godot/Driftlings.csproj -nologo -v quiet -warnaserror
"$GODOT" --headless --path godot --import >/dev/null 2>&1 || true
# Every island baked ahead (World/BakedIslands.cs): a level then loads without its bake.
"$GODOT" --headless --path godot -- --bake-islands 2>&1 | grep "\[islands\]"

echo "== The export (team $TEAM)"
mkdir -p build/ios
# The team goes into the preset for this export only.
cp godot/export_presets.cfg build/ios/export_presets.cfg.keep
trap 'cp build/ios/export_presets.cfg.keep godot/export_presets.cfg' EXIT
sed -i '' "s/application\/app_store_team_id=\"[^\"]*\"/application\/app_store_team_id=\"$TEAM\"/" godot/export_presets.cfg
# (Not headless: the shader baker needs the Mac's GPU to bake Metal shaders ahead, so the iPad
# doesn't compile them while playing. A Godot window opens for a moment.)
rm -f build/ios/Driftlings.ipa
"$GODOT" --path godot --export-debug "iOS" ../build/ios/Driftlings.ipa > build/ios/export.log 2>&1 || true
grep -Ei "error|baking_shaders.*(Started|DONE)|savepack.*DONE|ipa" build/ios/export.log | tail -20 || true
[ -f build/ios/Driftlings.ipa ] || { echo "No .ipa came out: open build/ios/Driftlings.xcodeproj in Xcode to see why (often signing: Signing & Capabilities › Team)." >&2; exit 1; }
# Godot still makes an .ipa when the C# fails to build, one that can't start: check it's in.
unzip -l build/ios/Driftlings.ipa | grep "Frameworks/Driftlings" >/dev/null || { echo "The .ipa has no game code: the .NET build failed (build/ios/export.log; try dotnet publish godot/Driftlings.csproj -c ExportDebug -r ios-arm64 -p:GodotTargetPlatform=ios)." >&2; exit 1; }
ls -la build/ios/Driftlings.ipa

if [ "$INSTALL" = 1 ]; then
  echo "== Onto the iPad"
  if [ -z "$DEVICE" ]; then
    xcrun devicectl list devices
    # The identifier by its shape (8-4-… hex): the table's columns shift (an empty hostname, a
    # "Reality" column in newer Xcodes).
    id() { awk -v want="$1" '/iPad/ && $0 ~ want { for (i = 1; i <= NF; i++) if ($i ~ /^[0-9A-Fa-f]{8}-[0-9A-Fa-f-]+$/) { print $i; exit } }'; }
    DEVICE="$(xcrun devicectl list devices 2>/dev/null | id 'available|connected')"
    [ -n "$DEVICE" ] || DEVICE="$(xcrun devicectl list devices 2>/dev/null | id '')"
  fi
  [ -n "$DEVICE" ] || { echo "No iPad found: connect it, unlock it, trust this Mac, and turn on Developer Mode (Settings › Privacy & Security)." >&2; exit 1; }
  if ! xcrun devicectl device install app --device "$DEVICE" build/ios/Driftlings.ipa; then
    # An iPad new to the team isn't in its profile yet (Godot archives for any device): building
    # for this one registers it and renews the profile, and the next export carries it too.
    echo "== Registering the iPad with team $TEAM"
    (cd build/ios && xcodebuild -project Driftlings.xcodeproj -scheme Driftlings -configuration Debug \
      -destination "id=$DEVICE" -allowProvisioningUpdates -derivedDataPath dd build -quiet)
    xcrun devicectl device install app --device "$DEVICE" build/ios/dd/Build/Products/Debug-iphoneos/Driftlings.app
  fi
  echo "Installed. The first time: on the iPad, Settings › General › VPN & Device Management › trust your developer certificate."
fi
