#!/usr/bin/env bash
# The Godot slice's level files (godot/data/levels, gitignored) and the teaching demos' islands
# (godot/data/demos): Godot can't read outside its project, so they're copied in. The game itself
# falls back to packages/levels3 when run from a checkout.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p godot/data/levels godot/data/demos
cp packages/levels3/levels/*.level.json5 godot/data/levels/
cp packages/levels3/demos/*.demo.json5 godot/data/demos/
