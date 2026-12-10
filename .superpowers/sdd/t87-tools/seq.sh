#!/bin/sh
# seq.sh <port> "<query>" '[x, z, w0, w1, step]' '[cx, cy, cw, ch]' <out.json> [screenshot.mjs args]: the zoom sequence of seq.js.
port=$1; q=$2; args=$3; crop=$4; out=$5; shift 5
dir=$(cd "$(dirname "$0")" && pwd)
code=$(sed -e "s/__ARGS__/$args/" -e "s/__CROP__/$crop/" "$dir/seq.js")
TIMEOUT=900000 PORT=$port node tools/screenshot.mjs "$q" /tmp/t87-seq.png --eval "$code" "$@" 2>&1 | grep '^eval:' | sed 's/^eval: //' > "$out"
