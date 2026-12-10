#!/bin/sh
# fall.sh <port> "<query>" <out.json> [screenshot.mjs args]: the hand-over check of fall.js.
port=$1; q=$2; out=$3; shift 3
dir=$(cd "$(dirname "$0")" && pwd)
TIMEOUT=300000 PORT=$port node tools/screenshot.mjs "$q" /tmp/t87-fall.png --eval "$(cat "$dir/fall.js")" "$@" 2>&1 | grep '^eval:' | sed 's/^eval: //' > "$out"
