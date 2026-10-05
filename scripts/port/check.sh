#!/usr/bin/env bash
# The port's check (docs/engine-port/PLAN.md §3.4, §4.13): build the C# rules with warnings as
# errors, then run their tests, parity corpus included. Run it before every commit on rules code.
# Regenerate the corpus after a rules change with:
#   apps/api/node_modules/.bin/tsx scripts/port/dump.ts [--terrain]
set -euo pipefail
cd "$(dirname "$0")/../.."
DOTNET="${DOTNET:-dotnet10}"
command -v "$DOTNET" >/dev/null || DOTNET=dotnet
"$DOTNET" build rules/Driftlings.Rules.sln -c Release -warnaserror -nologo -v quiet
"$DOTNET" test rules/Driftlings.Rules.sln -c Release --no-build -nologo -v quiet "$@"
# The Godot slice builds against the same rules (warnings are errors there too).
"$DOTNET" build godot/Driftlings.csproj -nologo -v quiet
