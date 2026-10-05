#!/usr/bin/env bash
# The Godot slice's level files (godot/data/levels, gitignored): Godot can't read outside its
# project, so they're copied in. The game itself falls back to packages/levels3/levels when run
# from a checkout.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p godot/data/levels
cp packages/levels3/levels/*.level.json5 godot/data/levels/
