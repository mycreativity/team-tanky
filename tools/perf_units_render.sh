#!/usr/bin/env bash
# Issue #130: the render side of the unit-count measurement (tools/perf_units_page.js) in Chrome, with and
# without tank shadows, on island_03 seen whole. Needs the game server on $PORT (default 8080), e.g.
#   PORT=8191 node server/main.js &  PORT=8191 tools/perf_units_render.sh
# Prints one JSON line per run; pictures go to shots/perf_units*.png.
set -euo pipefail
cd "$(dirname "$0")/.."
for q in "" "&q=shadows:off"; do
  echo "shadows: ${q:+off}${q:-high}"
  TIMEOUT=240000 node tools/screenshot.mjs "sandbox&debug&level=island_03&view=overview$q" "perf_units${q:+_noshadow}.png" 1440,900 --scale 2 \
    --eval "$(cat tools/perf_units_page.js)" | grep '^eval:'
done
