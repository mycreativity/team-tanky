#!/bin/sh
# fall.sh <port> "<query>" <out.json> [screenshot.mjs args]: the hand-over check of fall.js.
# FALL_CROP=0.14 sets the crop size as a share of the canvas height (default 0.07).
port=$1; q=$2; out=$3; shift 3
dir=$(cd "$(dirname "$0")" && pwd)
TIMEOUT=300000 PORT=$port node tools/screenshot.mjs "$q" /tmp/t87-fall.png --eval "window.FALL_CROP = ${FALL_CROP:-0.07}; $(cat "$dir/fall.js")" "$@" 2>&1 | grep '^eval:' | sed 's/^eval: //' > "$out"
